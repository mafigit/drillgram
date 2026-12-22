//! A sequence diagram of Mermaid's (`uml/mermaidSequence.ts`): its participants boxes and the
//! lifelines of an interaction, its messages and blocks what happens in it. Other arrows,
//! activations, boxes, menus and notes are taken, and what of them has no place is counted.

use indexmap::{IndexMap, IndexSet};
use serde_json::{Value, json};

use super::front_matter::unquoted;
use super::text::{ends_in_code, label as plain, without_directives};
use super::{DEEPEST_FRAGMENT, Made, checked, no_deeper};
use crate::import::pattern::{give_up, pattern};
use crate::import::report::{Accessible, became, counted, left_out};
use crate::import::{Fields, Stop, Taken, is_element_id, parse_json};
use crate::js::{inherited, is_space, lower, trim};

/// `ARROWS`: Mermaid's arrows, longest first, the kind of message each is read as, and what of it is lost.
#[derive(Clone, Copy, PartialEq)]
enum Loss {
    Both,
    Cross,
    Open,
    DottedAsync,
}
const ARROWS: &[(&str, &str, Option<Loss>)] = &[
    ("<<-->>", "reply", Some(Loss::Both)),
    ("<<->>", "sync", Some(Loss::Both)),
    ("-->>", "reply", None),
    ("--)", "reply", Some(Loss::DottedAsync)),
    ("--x", "reply", Some(Loss::Cross)),
    ("-->", "reply", Some(Loss::Open)),
    ("->>", "sync", None),
    ("-)", "async", None),
    ("-x", "sync", Some(Loss::Cross)),
    ("->", "sync", Some(Loss::Open)),
];

/// `arrowIn`: the first arrow in the head of a message, after its first character: what stands
/// before it, the arrow, and what follows.
fn arrow_in(head: &str) -> Option<(&str, &'static str, Option<Loss>, &str)> {
    head.char_indices().skip(1).find_map(|(at, _)| {
        let (sign, kind, loss) = ARROWS
            .iter()
            .find(|(sign, _, _)| head[at..].starts_with(sign))?;
        Some((&head[..at], *kind, *loss, &head[at + sign.len()..]))
    })
}

/// `split(/(?<!#\w+);/)`: the statements of a line, a `;` of a character's code (`#59;`) none.
fn pieces(line: &str) -> Vec<&str> {
    let mut found = Vec::new();
    let mut start = 0;
    for (at, _) in line.match_indices(';') {
        if !ends_in_code(&line[..at]) {
            found.push(&line[start..at]);
            start = at + 1;
        }
    }
    found.push(&line[start..]);
    found
}

/// `plainText`: a text without its markup, trimmed.
fn plain_text(text: &str) -> String {
    trim(&plain(text)).to_owned()
}

struct Participant {
    id: String,
    name: String,
    person: bool,
    shape: Option<&'static str>,
}

/// What happens in the interaction: a message as it is written, or a fragment around others.
enum Item {
    Message(Value),
    Fragment(usize),
}

struct Fragment {
    id: String,
    operator: String,
    operands: Vec<Operand>,
    /// The name of a ref and the lifelines it covers.
    refers: Option<(String, Vec<String>)>,
}

struct Operand {
    guard: Option<String>,
    items: Vec<Item>,
}

/// How a participant is declared: its type a shape of ours, a person, or neither.
#[derive(Clone, Copy, PartialEq)]
enum Look {
    Shape(&'static str),
    Person,
    Plain,
}

#[derive(Default)]
struct Left {
    notes: usize,
    boxes: usize,
    rects: usize,
    autonumber: bool,
    activations: usize,
    menus: usize,
    central: usize,
    accessible: Accessible,
    settings: bool,
    both: usize,
    cross: usize,
    open: usize,
    dotted_async: usize,
    destroyed_sending: usize,
    types: Vec<String>,
}

#[derive(Default)]
struct Reader {
    /// The participants by their names in the file.
    participants: IndexMap<String, Participant>,
    taken: Taken,
    root: Vec<Item>,
    fragments: Vec<Fragment>,
    /// The open blocks, innermost last: the fragment, or a box or rect that only groups; and its line.
    open: Vec<(Option<usize>, usize)>,
    messages: usize,
    creating: Option<String>,
    destroying: Option<String>,
    left: Left,
    title: Option<String>,
    in_description: bool,
}

impl Reader {
    /// `participant`: the id of the box of a participant, made when it first comes.
    fn participant(&mut self, raw: &str, name: Option<String>, look: Option<Look>) -> String {
        if !self.participants.contains_key(raw) {
            // Each unit an id cannot have as `_`, one before a digit at the start, a word for nothing.
            let mut base: String = raw
                .chars()
                .flat_map(|c| {
                    if c.is_ascii_alphanumeric() || c == '_' {
                        vec![c]
                    } else {
                        vec!['_'; c.len_utf16()]
                    }
                })
                .collect();
            if base.starts_with(|c: char| c.is_ascii_digit()) {
                base.insert(0, '_');
            }
            if base.is_empty() {
                base = "participant".into();
            }
            debug_assert!(is_element_id(&base));
            let id = self.taken.free(&base, "");
            self.participants.insert(
                raw.to_owned(),
                Participant {
                    id,
                    name: raw.to_owned(),
                    person: false,
                    shape: None,
                },
            );
        }
        let one = &mut self.participants[raw];
        if let Some(name) = name.filter(|name| !name.is_empty()) {
            one.name = name;
        }
        match look {
            Some(Look::Person) => {
                one.person = true;
                one.shape = None;
            }
            Some(Look::Shape(shape)) => one.shape = Some(shape),
            Some(Look::Plain) | None => {}
        }
        one.id.clone()
    }

    /// `into().push(item)`: into the last operand of the innermost fragment that is open.
    fn push(&mut self, item: Item) {
        let around = self.open.iter().rev().find_map(|(fragment, _)| *fragment);
        match around.and_then(|at| self.fragments[at].operands.last_mut()) {
            Some(operand) => operand.items.push(item),
            None => self.root.push(item),
        }
    }

    fn fragment(
        &mut self,
        operator: &str,
        operands: Vec<Operand>,
        refers: Option<(String, Vec<String>)>,
    ) -> usize {
        let at = self.fragments.len();
        self.fragments.push(Fragment {
            id: format!("f{}", at + 1),
            operator: operator.to_owned(),
            operands,
            refers,
        });
        self.push(Item::Fragment(at));
        at
    }

    fn open(&mut self, fragment: Option<usize>, line: usize) -> Result<(), Stop> {
        self.open.push((fragment, line));
        no_deeper(
            self.open.len(),
            DEEPEST_FRAGMENT,
            "blocks of an interaction",
        )
    }

    /// `participant A@{ "type": "database" } as Orders`; `created` where `create` stands before it.
    fn declared(
        &mut self,
        declared: &str,
        created: bool,
        whole: &str,
        line: usize,
    ) -> Result<(), Stop> {
        let Some(found) =
            pattern!(r"^(participant|actor)\s+(.+?)\s*(?:@\{(.*)\})?(?:\s+as\s+(.+))?$")
                .exec(declared)
        else {
            return Err(Stop::at(
                format!("Cannot read this participant: {whole}"),
                line,
            ));
        };
        // Its type: our shape where we have one, else said.
        let config = found.get(3);
        let kind = config
            .and_then(|config| pattern!(r#"["']?type["']?\s*:\s*["']?([\w-]+)"#).exec(config))
            .map(|kind| lower(kind.or(1)));
        let given = match kind.as_deref() {
            Some("participant") => Some(Look::Plain),
            Some("actor") => Some(Look::Person),
            Some("database") => Some(Look::Shape("cylinder")),
            Some("queue") => Some(Look::Shape("queue")),
            Some("collections") => Some(Look::Shape("processes")),
            _ => None,
        };
        if let Some(kind) = kind.filter(|_| given.is_none()) {
            if inherited(&kind) {
                give_up(
                    "a participant of a type by the name of what every object of JavaScript has",
                );
            }
            self.left.types.push(kind);
        }
        // An alias in quotes (`as "Head cook"`) is the name without them.
        let name = match found.get(4) {
            Some(alias) => Some(unquoted(trim(alias), '"').to_owned()),
            None => config
                .and_then(|config| pattern!(r#"["']?alias["']?\s*:\s*"([^"]*)""#).exec(config))
                .map(|alias| alias.or(1).to_owned()),
        };
        let look = if found.or(1) == "actor" {
            Some(Look::Person)
        } else {
            given
        };
        let name = name
            .filter(|name| !name.is_empty())
            .map(|name| plain_text(&name));
        let id = self.participant(trim(found.or(2)), name, look);
        if created {
            self.creating = Some(id);
        }
        Ok(())
    }

    /// A statement after the header, trimmed.
    fn statement(&mut self, line: &str, at: usize) -> Result<(), Stop> {
        if let Some(found) = pattern!(r"^acc(Title|Descr)\s*(\{)?").exec(line) {
            if found.or(1) == "Title" {
                self.left.accessible.title = true;
            } else {
                self.left.accessible.description = true;
            }
            self.in_description = found.get(2).is_some() && !line.ends_with('}');
            return Ok(());
        }
        let word = line.split(is_space).next().unwrap_or("");
        let tail = trim(&line[word.len()..]);
        let declares =
            |text: &str| matches!(text.split(is_space).next(), Some("participant" | "actor"));
        let guard = || (!tail.is_empty()).then(|| plain_text(tail));
        match word {
            "title" => self.title = Some(tail.to_owned()),
            "autonumber" => self.left.autonumber = true,
            "activate" | "deactivate" => self.left.activations += 1,
            "link" | "links" | "properties" | "details" => self.left.menus += 1,
            "participant" | "actor" => self.declared(line, false, line, at)?,
            "create" if declares(tail) => self.declared(tail, true, line, at)?,
            "destroy" => self.destroying = Some(self.participant(tail, None, None)),
            "box" => {
                self.left.boxes += 1;
                self.open(None, at)?;
            }
            "rect" => {
                self.left.rects += 1;
                self.open(None, at)?;
            }
            "end" => {
                if self.open.pop().is_none() {
                    return Err(Stop::at("An end without a block", at));
                }
            }
            // The reference asks whether the word is `in` an object, which knows the names every
            // object of JavaScript has too: they open a block of an operator that is none.
            word if matches!(word, "alt" | "opt" | "loop" | "par" | "break" | "critical")
                || inherited(word) =>
            {
                let fragment = self.fragment(
                    word,
                    vec![Operand {
                        guard: guard(),
                        items: Vec::new(),
                    }],
                    None,
                );
                self.open(Some(fragment), at)?;
            }
            "else" | "and" | "option" => {
                let Some((Some(fragment), _)) = self.open.last() else {
                    return Err(Stop::at(format!("An {word} outside a block"), at));
                };
                self.fragments[*fragment].operands.push(Operand {
                    guard: guard(),
                    items: Vec::new(),
                });
            }
            word if word.eq_ignore_ascii_case("note") => {
                match pattern!(r"^note\s+over\s+([^:]+):\s*ref\s+(.+)$", "i").exec(line) {
                    Some(found) => {
                        let covers: IndexSet<String> = found
                            .or(1)
                            .split(',')
                            .map(|one| self.participant(trim(one), None, None))
                            .collect();
                        self.fragment(
                            "ref",
                            Vec::new(),
                            Some((plain_text(found.or(2)), covers.into_iter().collect())),
                        );
                    }
                    None => self.left.notes += 1,
                }
            }
            _ => self.message(line, at)?,
        }
        Ok(())
    }

    fn message(&mut self, line: &str, at: usize) -> Result<(), Stop> {
        let (head, text) = line
            .split_once(':')
            .map_or((line, None), |(head, text)| (head, Some(text)));
        let Some((sender, kind, loss, after)) = arrow_in(head) else {
            return Err(Stop::at(
                format!("Cannot read this line of a sequence diagram: {line}"),
                at,
            ));
        };
        let (mut sender, mut after) = (trim(sender), trim(after));
        // `()` beside the arrow, a central connection: the message is drawn as a plain one.
        if let Some(central) = sender.strip_suffix("()") {
            self.left.central += 1;
            sender = trim(central);
        }
        if let Some(central) = after.strip_prefix("()") {
            self.left.central += 1;
            after = trim(central);
        }
        // `+` and `-` before the receiver activate and deactivate: drawn as the messages give them.
        if let Some(receiver) = after.strip_prefix(['+', '-']) {
            self.left.activations += 1;
            after = receiver;
        }
        if sender.is_empty() || after.is_empty() {
            return Err(Stop::at(
                format!("A message without its two ends: {line}"),
                at,
            ));
        }
        let from = self.participant(sender, None, None);
        let to = self.participant(after, None, None);
        let text = text.map(plain_text).unwrap_or_default();
        let creating = self.creating.take();
        let destroying = self.destroying.take();
        let kind = if creating.as_ref() == Some(&to) {
            "create"
        } else if destroying.as_ref() == Some(&to) {
            "destroy"
        } else {
            kind
        };
        // What the arrow says that the message has no place for; a cross is a destroy's own arrow.
        match loss {
            Some(Loss::Both) => self.left.both += 1,
            Some(Loss::Cross) if kind != "destroy" => self.left.cross += 1,
            Some(Loss::Open) => self.left.open += 1,
            Some(Loss::DottedAsync) => self.left.dotted_async += 1,
            Some(Loss::Cross) | None => {}
        }
        // A destroy goes with the next message the lifeline takes part in: received, it is kept;
        // sent, it is said; with a message of others, it waits.
        match destroying {
            Some(id) if id == to => {}
            Some(id) if id == from => self.left.destroyed_sending += 1,
            waiting => self.destroying = waiting,
        }
        self.messages += 1;
        let text = match text.as_str() {
            "" if kind == "create" => "create",
            "" => "message",
            text => text,
        };
        let message = json!({ "id": format!("m{}", self.messages), "kind": kind, "from": from, "to": to, "text": text });
        self.push(Item::Message(message));
        Ok(())
    }

    /// What happens, as the model keeps it.
    fn written(&self, items: &[Item]) -> Value {
        items
            .iter()
            .map(|item| match item {
                Item::Message(message) => message.clone(),
                Item::Fragment(at) => {
                    let one = &self.fragments[*at];
                    let operands: Vec<Value> = one
                        .operands
                        .iter()
                        .map(|operand| {
                            Fields::default()
                                .maybe("guard", operand.guard.as_deref())
                                .set("fragments", self.written(&operand.items))
                                .done()
                        })
                        .collect();
                    let fields = Fields::default()
                        .set("id", one.id.as_str())
                        .set("operator", one.operator.as_str())
                        .set("operands", operands);
                    match &one.refers {
                        Some((text, covers)) => fields
                            .set("text", text.as_str())
                            .set("covers", covers.clone()),
                        None => fields,
                    }
                    .done()
                }
            })
            .collect()
    }
}

/// `readMermaidSequence`.
pub(super) fn read(source: &str) -> Result<Made, Stop> {
    let (body, directives) = without_directives(source);
    // At `\r?\n` in the reference: the `\r` goes where each statement is trimmed.
    let lines: Vec<&str> = body.split('\n').collect();
    let mut reader = Reader::default();
    let mut at = 0;
    let line_at = |at: usize| lines.get(at).copied();
    // A front matter with the title.
    while line_at(at).is_some_and(|line| trim(line).is_empty()) {
        at += 1;
    }
    if line_at(at).is_some_and(|line| trim(line) == "---") {
        at += 1;
        while let Some(line) = line_at(at).map(trim).filter(|line| *line != "---") {
            if let Some(found) = pattern!(r"^title:\s*(.*)$").exec(line) {
                let said = found.or(1);
                reader.title = if said.starts_with('"') {
                    let read = parse_json(said)
                        .as_ref()
                        .and_then(Value::as_str)
                        .map(str::to_owned);
                    if read.is_none() {
                        give_up("a title that JavaScript cannot read, said in its own words");
                    }
                    read
                } else {
                    Some(said.to_owned())
                };
            } else if !line.is_empty() && !line.starts_with('#') {
                reader.left.settings = true;
            }
            at += 1;
        }
        at += 1;
    }
    while line_at(at)
        .map(trim)
        .is_some_and(|line| line.is_empty() || line.starts_with("%%") || line.starts_with("```"))
    {
        at += 1;
    }
    let first = pieces(line_at(at).unwrap_or(""));
    if trim(first[0]) != "sequenceDiagram" {
        return Err(Stop::at(
            "Not a Mermaid sequence diagram: it starts with sequenceDiagram",
            at + 1,
        ));
    }
    let after = lines
        .iter()
        .enumerate()
        .skip(at + 1)
        .flat_map(|(at, line)| pieces(line).into_iter().map(move |piece| (piece, at + 1)));
    for (raw, line) in first[1..].iter().map(|piece| (*piece, at + 1)).chain(after) {
        let content = trim(raw);
        if content.is_empty() || content.starts_with("%%") {
            continue;
        }
        if reader.in_description {
            reader.in_description = !content.ends_with('}');
            continue;
        }
        reader.statement(content, line)?;
    }
    if let Some((_, line)) = reader.open.last() {
        return Err(Stop::at("A block without its end", *line));
    }
    reader.left.destroyed_sending += usize::from(reader.destroying.is_some());

    let elements: Vec<Value> = reader
        .participants
        .values()
        .map(|one| {
            let kind = if one.person { "person" } else { "box" };
            Fields::default()
                .set("id", one.id.as_str())
                .set("kind", kind)
                .set("name", one.name.as_str())
                .maybe("shape", one.shape)
                .done()
        })
        .collect();
    let lifelines: Vec<Value> = reader
        .participants
        .values()
        .map(|one| json!({ "object": one.id }))
        .collect();
    let diagram = Fields::default()
        .set("level", "context")
        .maybe("title", reader.title.as_deref())
        .set("elements", elements)
        .set("relationships", Vec::<Value>::new())
        .set("notation", "umlSequence")
        .set(
            "interaction",
            json!({ "lifelines": lifelines, "fragments": reader.written(&reader.root) }),
        );
    let left = reader.left;
    let one = |n: usize, one: &'static str, many: &'static str| if n == 1 { one } else { many };
    let types: IndexSet<&str> = left.types.iter().map(String::as_str).collect();
    let said = vec![
        left_out(left.notes, "note", "notes"),
        left_out(
            left.boxes,
            "box round participants",
            "boxes round participants",
        ),
        left_out(
            left.rects,
            "highlighted stretch (rect)",
            "highlighted stretches (rect)",
        ),
        left.autonumber
            .then(|| "the numbers of the messages (autonumber)".to_owned()),
        became(
            left.activations,
            "activation",
            "activations",
            "drawn as the messages give them",
        ),
        left_out(left.menus, "menu of a participant", "menus of participants"),
        became(
            left.both,
            "message with a head at both ends",
            "messages with a head at both ends",
            "drawn with one",
        ),
        became(
            left.cross,
            "message ending in a cross",
            "messages ending in a cross",
            "drawn with an arrowhead",
        ),
        became(
            left.dotted_async,
            "dotted asynchronous message",
            "dotted asynchronous messages",
            one(left.dotted_async, "read as a reply", "read as replies"),
        ),
        became(
            left.open,
            "message without an arrowhead",
            "messages without an arrowhead",
            "drawn with one",
        ),
        became(
            left.central,
            "central connection",
            "central connections",
            one(
                left.central,
                "drawn as a plain message",
                "drawn as plain messages",
            ),
        ),
        left_out(left.destroyed_sending, "lifeline", "lifelines").map(|said| {
            format!(
                "{said} destroyed as {}",
                one(left.destroyed_sending, "it sends", "they send")
            )
        }),
        (!left.types.is_empty()).then(|| {
            let said = counted(
                left.types.len(),
                "type of participant it has no place for",
                "types of participants it has no place for",
            );
            format!(
                "{said} ({})",
                types.into_iter().collect::<Vec<_>>().join(", ")
            )
        }),
        left.accessible.said(),
        left_out(directives, "setting of Mermaid's", "settings of Mermaid's"),
        left.settings
            .then(|| "the settings of its front matter".to_owned()),
    ];
    checked(diagram.done(), said)
}
