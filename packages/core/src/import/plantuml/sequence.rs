//! A sequence diagram of PlantUML's (`uml/plantumlReadSequence.ts`): each participant a lifeline,
//! in the order declared or first used, each message by its arrow, `alt` and the like as combined
//! fragments, `ref over` as a ref, a note stuck on its lifeline.

use std::collections::HashSet;

use serde_json::{Value, json};

use super::lines::{Line, Source, breaks};
use super::notes::{Note, read_note};
use super::parts::{Board, NoteOf, Open, fill_of, names_of, read_name, read_tail};
use super::{Halt, Made};
use crate::import::Fields;
use crate::import::pattern::pattern;
use crate::js::trim;
use crate::uml_data::tidy_uml_element;

const WHAT: &str = "sequence diagram";

/// How deep fragments may stand in one another: what reads them calls itself for each.
const DEEPEST_FRAGMENT: usize = 100;

/// `PARTICIPANTS`: the kind of a participant by its keyword, its shape, a stereotype it says.
fn participant(keyword: &str) -> (&'static str, Option<&'static str>, Option<&'static str>) {
    match keyword {
        "actor" => ("person", None, None),
        "boundary" => ("box", None, Some("boundary")),
        "control" => ("box", None, Some("control")),
        "entity" => ("box", None, Some("entity")),
        "database" => ("box", Some("cylinder"), None),
        "collections" => ("box", Some("processes"), None),
        "queue" => ("box", Some("queue"), None),
        _ => ("box", None, None),
    }
}

/// What a sequence diagram finds out about a box on the way.
#[derive(Default)]
struct Told {
    order: Option<f64>,
    declared: bool,
}

struct Operand {
    guard: Option<String>,
    /// What it holds, by their places in `Reader::steps`.
    steps: Vec<usize>,
}

/// A message or a fragment of the interaction, in the order the file has them.
enum Step {
    Message {
        id: String,
        kind: &'static str,
        from: usize,
        to: usize,
        text: String,
    },
    /// A ref, as the interaction has it.
    Ref(Value),
    Fragment {
        id: String,
        operator: &'static str,
        operands: Vec<Operand>,
    },
}

/// An open group: its fragment, none for a `group`.
struct Group {
    operator: String,
    fragment: Option<usize>,
    line: usize,
    /// The fragment its lines go into the last operand of: its own, or the one around a `group`.
    into: Option<usize>,
    /// How many fragments are open with it.
    depth: usize,
}

/// A message as its line writes it (`MESSAGE`).
struct Arrow<'t> {
    from: &'t str,
    left: &'t str,
    body: &'t str,
    right: &'t str,
    slant: bool,
    to: &'t str,
    alias: Option<&'t str>,
    marks: &'t str,
    colour: bool,
    said: Option<&'t str>,
}

/// `MESSAGE`: its ends (`[` and `]`, `?` outside; none written, outside too), its arrow (its style
/// may stand first), a slant, the receiver's alias, the marks of activation after it, its text.
/// None for a line whose arrow has a head at neither end (`A - B`), or that has no end.
fn arrow_of(text: &str) -> Option<Arrow<'_>> {
    let found = pattern!(
        r#"^(?<from>"[^"]+"|[\p{L}\p{N}_.$]+|\[|\?)?\s*(?<left>(?:(?<![\p{L}\p{N}_])[xo])?(?:<<|<|\/\/|\\\\|\/|\\)?)(?<body>-*\[[^\]]*\]-+|-+(?:\[[^\]]*\])?-*)(?<right>(?:>>|>|\/\/|\\\\|\/|\\)?(?:[xo](?![\p{L}\p{N}_]))?)(?:\((?<slant>\d+)\))?\s*(?<to>"[^"]+"|[\p{L}\p{N}_.$]+|\]|\?)?(?:\s+as\s+(?<alias>"[^"]+"|[\p{L}\p{N}_.$]+))?\s*(?<marks>(?:\s*(?:\+\+|--|\*\*|!!))*)\s*(?<colour>#\S+)?\s*(?::\s*(?<said>.*))?$"#,
        "u"
    )
    .exec(text)?;
    let (from, to) = (found.get(1), found.get(6));
    let (left, right) = (found.or(2), found.or(4));
    ((from.is_some() || to.is_some()) && !(left.is_empty() && right.is_empty())).then(|| Arrow {
        from: from.unwrap_or("["),
        left,
        body: found.or(3),
        right,
        slant: found.get(5).is_some(),
        to: to.unwrap_or("]"),
        alias: found.get(7),
        marks: found.or(8),
        colour: found.get(9).is_some(),
        said: found.get(10),
    })
}

/// The name an end of a message writes.
fn name_at(end: &str) -> String {
    read_name(end).map_or_else(String::new, |name| name.name)
}

/// A guard as written, in brackets or not; none when it says nothing.
fn guard_of(said: &str) -> Option<String> {
    let said = trim(said);
    let said = pattern!(r"^\[(.*)\]$")
        .exec(said)
        .map_or(said, |found| found.or(1));
    Some(trim(said).to_owned()).filter(|said| !said.is_empty())
}

struct Reader<'s> {
    board: Board<Told>,
    lines: &'s [Line],
    lifelines: Vec<usize>,
    steps: Vec<Step>,
    root: Vec<usize>,
    open: Vec<Group>,
    messages: usize,
    fragments: usize,
    /// The last message, by its place in `steps`.
    last: Option<usize>,
    creating: HashSet<usize>,
    /// The activations open: whose, and who called it.
    active: Vec<(usize, Option<usize>)>,
    autoactivate: bool,
}

impl Reader<'_> {
    fn lifeline(&mut self, name: &str, line: usize) -> usize {
        self.board
            .find(name)
            .unwrap_or_else(|| self.join(name, name, &[], line))
    }

    /// A lifeline named and given its alias on a message's line, found by that alias.
    fn aliased(&mut self, shown: &str, code: &str, line: usize) -> usize {
        self.board
            .code(code)
            .unwrap_or_else(|| self.join(shown, code, &[shown], line))
    }

    fn join(&mut self, name: &str, code: &str, shown: &[&str], line: usize) -> usize {
        let fields = Fields::default().set("kind", "box").set("name", name);
        let at = self.board.add(code, &[code], shown, fields, line);
        self.lifelines.push(at);
        at
    }

    fn put(&mut self, step: Step) -> usize {
        let at = self.steps.len();
        self.steps.push(step);
        let into = self.open.last().and_then(|group| group.into);
        match into.map(|into| &mut self.steps[into]) {
            Some(Step::Fragment { operands, .. }) => {
                if let Some(operand) = operands.last_mut() {
                    operand.steps.push(at);
                }
            }
            _ => self.root.push(at),
        }
        at
    }

    /// `declare`: a participant; its box, and the last line it takes.
    fn declare(
        &mut self,
        keyword: &str,
        rest: &str,
        line: &Line,
        at: usize,
    ) -> Result<(usize, usize), Halt> {
        let refuse = || Halt::unread(WHAT, line);
        let (kind, shape, stereotype) = participant(&keyword.to_ascii_lowercase());
        let ordered = pattern!(r"\s+order\s+(-?\d+)\b", "i");
        let order = ordered
            .exec(rest)
            .and_then(|found| found.or(1).parse::<f64>().ok());
        let text = ordered.replace(rest, |_| String::new());
        let name = read_name(&text).ok_or_else(refuse)?;
        let tail = read_tail(name.rest);
        if !tail.rest.is_empty()
            || matches!(tail.open, Some(Open::Brace | Open::Closed))
            || tail.said.is_some()
        {
            return Err(refuse());
        }
        let (shown, code) = names_of(&name, tail.alias.as_ref());
        let element = self
            .board
            .code(&code)
            .unwrap_or_else(|| self.join(&shown, &code, &[&shown], line.line));
        // Declared again (in a box, say), a participant stays what it was declared as first.
        let boxed = &mut self.board.elements[element];
        let again = std::mem::replace(&mut boxed.own.declared, true);
        if !again {
            let other = boxed.name() != shown;
            boxed.set("name", shown.as_str());
            boxed.set("kind", kind);
            if let Some(shape) = shape {
                boxed.set("shape", shape);
            }
            let mut stereotypes: Vec<String> = stereotype.map(str::to_owned).into_iter().collect();
            stereotypes.extend(tail.stereotypes);
            if !stereotypes.is_empty() {
                let metaclass = if kind == "person" { "Actor" } else { "Class" };
                boxed.set(
                    "uml",
                    json!({ "metaclass": metaclass, "stereotypes": stereotypes }),
                );
            }
            if other {
                self.board.show(&shown, element);
            }
        }
        let boxed = &mut self.board.elements[element];
        boxed.own.order = order.or(boxed.own.order);
        let (fill, styled) = fill_of(tail.colour.as_deref());
        if let Some(fill) = fill
            && !(again && boxed.fields.contains_key("fill"))
        {
            boxed.set("fill", fill);
        }
        if styled {
            self.board.left.count(
                "box outline or text style",
                "box outline and text styles",
                line.line,
            );
        }
        if tail.spots > 0 {
            self.board
                .left
                .more("stereotype spot", "stereotype spots", line.line, tail.spots);
        }
        if tail.open != Some(Open::Bracket) {
            return Ok((element, at));
        }
        // A participant's text over lines, up to the `]` that closes it: its description.
        let after = &self.lines[at + 1..];
        let Some(length) = after.iter().position(|line| line.text == "]") else {
            return Err(Halt::at(
                format!("The text of {shown} is not closed with ]"),
                line.line,
            ));
        };
        let body: Vec<&str> = after[..length]
            .iter()
            .map(|line| line.text.as_str())
            .collect();
        let body = body.join("\n");
        if !trim(&body).is_empty() {
            self.board.elements[element].set("description", trim(&body));
        }
        Ok((element, at + 1 + length))
    }

    fn send(
        &mut self,
        kind: &'static str,
        from: usize,
        to: usize,
        said: Option<&str>,
    ) -> &'static str {
        // A message has words here: one without is called "message", which is no loss to say.
        let said = breaks(said.unwrap_or(""), "\n");
        let text = match trim(&said) {
            "" => "message",
            said => said,
        };
        let kind = if self.creating.remove(&to) {
            "create"
        } else {
            kind
        };
        self.messages += 1;
        let step = Step::Message {
            id: format!("m{}", self.messages),
            kind,
            from,
            to,
            text: text.to_owned(),
        };
        self.last = Some(self.put(step));
        kind
    }

    /// The ends of the last message.
    fn last_ends(&self) -> Option<(usize, usize)> {
        match self.steps[self.last?] {
            Step::Message { from, to, .. } => Some((from, to)),
            _ => None,
        }
    }

    fn activation(&mut self, line: usize) {
        self.board.left.count(
            "activation, drawn from the messages",
            "activations, drawn from the messages",
            line,
        );
    }

    /// Ends the last activation of a lifeline.
    fn deactivate(&mut self, lifeline: usize) {
        if let Some(at) = self.active.iter().rposition(|(of, _)| *of == lifeline) {
            self.active.remove(at);
        }
    }

    fn note(&mut self, note: &Note) {
        let target = match note.targets.as_slice() {
            [one] if !note.on_link && note.position.as_deref() != Some("across") => {
                Some(self.lifeline(one, note.line))
            }
            _ => None,
        };
        let on = target.filter(|at| self.board.elements[*at].text("shape") != Some("stickyNote"));
        let of = NoteOf {
            alias: note.alias.as_deref(),
            colour: note.colour.as_deref(),
            attached_to: on.map(|at| self.board.id(at)),
            inside: None,
        };
        self.board.note(&note.text, note.line, of);
    }

    /// What only says how the diagram looks or is drawn from the messages; whether the line was such.
    fn is_look(&mut self, text: &str, line: usize) -> bool {
        let (one, many) = if pattern!(r"^==.*==$").test(text) {
            ("divider", "dividers")
        } else if pattern!(r"^\.\.\..*$").test(text) {
            ("delay", "delays")
        } else if pattern!(r"^\|\|(\||\d+\|\|)$").test(text) {
            ("space", "spaces")
        } else if pattern!(r"^box\b", "i").test(text) {
            ("participant box", "participant boxes")
        } else if pattern!(r"^end\s*box$", "i").test(text) {
            return true;
        } else if let Some(auto) = pattern!(r"^autoactivate\s+(on|off)$", "i").exec(text) {
            self.autoactivate = auto.or(1).eq_ignore_ascii_case("on");
            ("setting", "settings")
        } else {
            return false;
        };
        self.board.left.count(one, many, line);
        true
    }

    /// Reads the thing that starts at a line; the index of the line after it.
    fn step(&mut self, at: usize) -> Result<usize, Halt> {
        let lines = self.lines;
        if let Some((note, next)) = read_note(lines, at)? {
            self.note(&note);
            return Ok(next);
        }
        let line = &lines[at];
        let refuse = || Halt::unread(WHAT, line);
        let mut text = line.text.as_str();
        // A message sent at once with the one before (`& Till -> Bank`) is drawn after it.
        if let Some(parallel) = pattern!(r"^&\s*").exec(text) {
            self.board.left.count(
                "message sent with the one before, drawn after it",
                "messages sent with the one before, drawn after them",
                line.line,
            );
            text = &text[parallel.end()..];
        }
        // A line that reads as a message is one, though its sender is named like a keyword.
        let arrow = arrow_of(text);
        if arrow.is_none()
            && let Some(declared) = pattern!(
                r"^(create\s+)?(participant|actor|boundary|control|entity|database|collections|queue)\s+(.*)$",
                "i"
            )
            .exec(text)
        {
            let (element, last) = self.declare(declared.or(2), declared.or(3), line, at)?;
            if declared.get(1).is_some() {
                self.creating.insert(element);
            }
            return Ok(last + 1);
        }
        let whole_name = |text| {
            read_name(text)
                .filter(|name| trim(name.rest).is_empty())
                .map(|name| name.name)
                .ok_or_else(refuse)
        };
        if let Some(create) = pattern!(r"^create\s+(.+)$", "i").exec(text) {
            let name = whole_name(create.or(1))?;
            let lifeline = self.lifeline(&name, line.line);
            self.creating.insert(lifeline);
            return Ok(at + 1);
        }
        if self.is_look(text, line.line) {
            return Ok(at + 1);
        }
        if let Some(activate) =
            pattern!(r"^(activate|deactivate|destroy)\s+(.+?)(?:\s+#\S+)?$", "i").exec(text)
        {
            let name = whole_name(activate.or(2))?;
            let target = self.lifeline(&name, line.line);
            self.activate(&activate.or(1).to_ascii_lowercase(), target, line.line);
            return Ok(at + 1);
        }
        if let Some(back) = pattern!(r"^return\b\s*(.*)$", "i").exec(text) {
            // With no activation open, the last message turned back, a reply too.
            let call = match self.active.pop() {
                Some((lifeline, Some(caller))) => Some((lifeline, caller)),
                _ => self.last_ends().map(|(from, to)| (to, from)),
            };
            let Some((from, to)) = call else {
                return Err(Halt::at(
                    "Nowhere to return to: this return has no message before it",
                    line.line,
                ));
            };
            self.send("reply", from, to, back.get(1));
            return Ok(at + 1);
        }
        if let Some(found) =
            pattern!(r"^ref(?:#\S+)?\s+over\s+(.+?)(?:\s*:\s*(.*))?$", "i").exec(text)
        {
            return self.reference(found.or(1), found.get(2), line, at);
        }
        if let Some(group) = pattern!(
            r"^(alt|opt|loop|par2|par|break|critical|group)\b(#\S+)?(?:\s+(#\S+))?\s*(.*)$",
            "i"
        )
        .exec(text)
        {
            if group.get(2).or(group.get(3)).is_some() {
                self.board.left.count(
                    "colour of a combined fragment",
                    "colours of combined fragments",
                    line.line,
                );
            }
            self.group(group.or(1).to_ascii_lowercase(), group.or(4), line)?;
            return Ok(at + 1);
        }
        if let Some(otherwise) = pattern!(r"^else\b\s*(.*)$", "i").exec(text) {
            let block = self.open.last().ok_or_else(refuse)?;
            // A group is no fragment of UML's: its branches are read on, the else left out with it.
            let Some(fragment) = block.fragment else {
                self.board
                    .left
                    .count("branch of a group", "branches of groups", line.line);
                return Ok(at + 1);
            };
            if let Step::Fragment { operands, .. } = &mut self.steps[fragment] {
                operands.push(Operand {
                    guard: guard_of(otherwise.or(1)),
                    steps: Vec::new(),
                });
            }
            return Ok(at + 1);
        }
        if pattern!(r"^end(?:\s*group)?$", "i").test(text) {
            self.open.pop().ok_or_else(refuse)?;
            return Ok(at + 1);
        }
        self.message(&arrow.ok_or_else(refuse)?, line)?;
        Ok(at + 1)
    }

    fn activate(&mut self, word: &str, target: usize, line: usize) {
        let caller = self
            .last_ends()
            .filter(|(_, to)| *to == target)
            .map(|(from, _)| from);
        match word {
            "activate" => {
                self.activation(line);
                self.active.push((target, caller));
            }
            "deactivate" => self.deactivate(target),
            _ => {
                if caller.is_some()
                    && let Some(last) = self.last
                    && let Step::Message { kind, .. } = &mut self.steps[last]
                    && matches!(*kind, "sync" | "async")
                {
                    *kind = "destroy";
                } else {
                    self.board.left.count("destroy mark", "destroy marks", line);
                }
            }
        }
    }

    /// A ref over its lifelines, its text after a colon or up to `end ref`; the index of the line after it.
    fn reference(
        &mut self,
        over: &str,
        said: Option<&str>,
        line: &Line,
        at: usize,
    ) -> Result<usize, Halt> {
        let mut covers = Vec::new();
        for one in over.split(',') {
            let name = read_name(trim(one))
                .filter(|name| trim(name.rest).is_empty())
                .ok_or_else(|| Halt::unread(WHAT, line))?;
            let lifeline = self.lifeline(&name.name, line.line);
            covers.push(Value::from(self.board.id(lifeline)));
        }
        let (said, next) = if let Some(said) = said {
            (said.to_owned(), at + 1)
        } else {
            let after = &self.lines[at + 1..];
            let ends = |line: &Line| pattern!(r"^end\s*ref$", "i").test(&line.text);
            let Some(length) = after.iter().position(ends) else {
                return Err(Halt::at("This ref is not closed with end ref", line.line));
            };
            let body: Vec<&str> = after[..length]
                .iter()
                .map(|line| line.text.as_str())
                .collect();
            (body.join("\n"), at + length + 2)
        };
        let said = breaks(&said, "\n");
        let said = trim(&said);
        if said.is_empty() {
            return Err(Halt::at(
                "This ref does not say what it refers to",
                line.line,
            ));
        }
        self.fragments += 1;
        self.put(Step::Ref(json!({
            "id": format!("f{}", self.fragments),
            "operator": "ref",
            "operands": [],
            "text": said,
            "covers": covers,
        })));
        Ok(next)
    }

    fn group(&mut self, word: String, guard: &str, line: &Line) -> Result<(), Halt> {
        let operator = match word.as_str() {
            "alt" => "alt",
            "opt" => "opt",
            "loop" => "loop",
            "par" | "par2" => "par",
            "break" => "break",
            "critical" => "critical",
            _ => "group",
        };
        let around = self.open.last();
        let into = around.and_then(|group| group.into);
        let depth = around.map_or(0, |group| group.depth);
        let mut group = Group {
            operator: word,
            fragment: None,
            line: line.line,
            into,
            depth,
        };
        if operator == "group" {
            self.board.left.count("group", "groups", line.line);
        } else {
            if depth == DEEPEST_FRAGMENT {
                return Err(Halt::Left("fragments too deep in one another".into()));
            }
            self.fragments += 1;
            let fragment = self.put(Step::Fragment {
                id: format!("f{}", self.fragments),
                operator,
                operands: vec![Operand {
                    guard: guard_of(guard),
                    steps: Vec::new(),
                }],
            });
            group.fragment = Some(fragment);
            group.into = Some(fragment);
            group.depth = depth + 1;
        }
        self.open.push(group);
        Ok(())
    }

    fn message(&mut self, arrow: &Arrow, line: &Line) -> Result<(), Halt> {
        let at = line.line;
        let left = &mut self.board.left;
        if arrow.slant {
            left.count(
                "slanted message, drawn straight",
                "slanted messages, drawn straight",
                at,
            );
        }
        if arrow.colour || pattern!(r"\[[^\]]*#").test(arrow.body) {
            left.count("message colour", "message colours", at);
        }
        let crossed = |mark: &str| mark.contains(['x', 'o']);
        if crossed(arrow.left) || crossed(arrow.right) {
            left.count(
                "line end Drillgram does not draw",
                "line ends Drillgram does not draw",
                at,
            );
        }
        let before = arrow.left.replace(['x', 'o'], "");
        let after = arrow.right.replace(['x', 'o'], "");
        let reversed = !before.is_empty() && after.is_empty();
        if !before.is_empty() && !after.is_empty() {
            left.count(
                "arrow head at the sender of a message both ways",
                "arrow heads at the senders of messages both ways",
                at,
            );
        }
        let (sender, receiver) = if reversed {
            (arrow.to, arrow.from)
        } else {
            (arrow.from, arrow.to)
        };
        // The receiver may be named and given its alias on the line: `-> "Cash register" as Till`.
        let alias = arrow.alias.map(name_at);
        let named = |this: &mut Self, end: &str, alias: Option<&String>| match alias {
            Some(alias) => this.aliased(&name_at(end), alias, at),
            None => this.lifeline(&name_at(end), at),
        };
        let outside = |end: &str| matches!(end, "[" | "]" | "?");
        if outside(sender) || outside(receiver) {
            if !outside(sender) {
                named(self, sender, None);
                self.board
                    .left
                    .count("message to outside", "messages to outside", at);
            } else if !outside(receiver) {
                named(self, receiver, alias.as_ref());
                self.board
                    .left
                    .count("message from outside", "messages from outside", at);
            } else {
                return Err(Halt::unread(WHAT, line));
            }
            return Ok(());
        }
        let alias_of = |end: &str| alias.as_ref().filter(|_| end == arrow.to);
        let from = named(self, sender, alias_of(sender));
        let to = named(self, receiver, alias_of(receiver));
        let head = if reversed { before } else { after };
        let dashes = pattern!(r"\[[^\]]*\]").replace(arrow.body, |_| String::new());
        let kind = if arrow.marks.contains("!!") {
            "destroy"
        } else if arrow.marks.contains("**") {
            "create"
        } else if dashes.len() >= 2 {
            "reply"
        } else if matches!(head.as_str(), "<<" | ">>" | "//" | r"\\") {
            "async"
        } else {
            "sync"
        };
        let kind = self.send(kind, from, to, arrow.said);
        let activates = arrow.marks.contains("++");
        if activates {
            self.activation(at);
        }
        if activates || (self.autoactivate && kind == "sync") {
            self.active.push((to, Some(from)));
        }
        if arrow.marks.contains("--") || (self.autoactivate && kind == "reply") {
            self.deactivate(from);
        }
        Ok(())
    }

    /// The fragments as the interaction has them: each holds only what came after it.
    fn written(&mut self) -> Vec<Value> {
        let mut written: Vec<Value> = vec![Value::Null; self.steps.len()];
        let take = |written: &mut Vec<Value>, places: Vec<usize>| -> Vec<Value> {
            places.into_iter().map(|at| written[at].take()).collect()
        };
        for (at, step) in std::mem::take(&mut self.steps)
            .into_iter()
            .enumerate()
            .rev()
        {
            written[at] = match step {
                Step::Message {
                    id,
                    kind,
                    from,
                    to,
                    text,
                } => json!({
                    "id": id,
                    "kind": kind,
                    "from": self.board.id(from),
                    "to": self.board.id(to),
                    "text": text,
                }),
                Step::Ref(value) => value,
                Step::Fragment {
                    id,
                    operator,
                    operands,
                } => {
                    let operands: Vec<Value> = operands
                        .into_iter()
                        .map(|operand| {
                            Fields::default()
                                .maybe("guard", operand.guard)
                                .set("fragments", take(&mut written, operand.steps))
                                .done()
                        })
                        .collect();
                    json!({ "id": id, "operator": operator, "operands": operands })
                }
            };
        }
        let root = std::mem::take(&mut self.root);
        take(&mut written, root)
    }
}

/// `readSequenceDiagram`.
pub(super) fn read(source: &Source) -> Result<Made, Halt> {
    let mut reader = Reader {
        board: Board::default(),
        lines: &source.lines,
        lifelines: Vec::new(),
        steps: Vec::new(),
        root: Vec::new(),
        open: Vec::new(),
        messages: 0,
        fragments: 0,
        last: None,
        creating: HashSet::new(),
        active: Vec::new(),
        autoactivate: false,
    };
    let mut at = 0;
    while at < source.lines.len() {
        at = reader.step(at)?;
    }
    if let Some(unclosed) = reader.open.first() {
        return Err(Halt::at(
            format!("This {} is not closed with end", unclosed.operator),
            unclosed.line,
        ));
    }
    if reader.lifelines.is_empty() {
        return Err(Halt::at(
            "This is no sequence diagram: it has no participant",
            source.start,
        ));
    }
    let fragments = reader.written();
    let Reader {
        mut board,
        mut lifelines,
        ..
    } = reader;
    // `-0` stands where `0` does.
    let order = |at: usize| board.elements[at].own.order.unwrap_or(0.0) + 0.0;
    lifelines.sort_by(|a, b| order(*a).total_cmp(&order(*b)));
    let lifelines: Vec<Value> = lifelines
        .into_iter()
        .map(|at| json!({ "object": board.id(at) }))
        .collect();
    for element in &mut board.elements {
        if element.fields.contains_key("uml") {
            match tidy_uml_element(element.fields.get("uml")) {
                Some(uml) => element.set("uml", uml),
                None => element.unset("uml"),
            }
        }
    }
    let diagram = Fields::default()
        .set("level", "context")
        .set("elements", board.boxes())
        .set("relationships", Vec::<Value>::new())
        .set("notation", "umlSequence")
        .set(
            "interaction",
            json!({ "lifelines": lifelines, "fragments": fragments }),
        );
    Ok((diagram.done(), board.left))
}
