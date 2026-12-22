//! What the readers of PlantUML's kinds read alike (`uml/plantumlReadParts.ts`): the names of
//! things and the ids of ours they get, what follows a name in a declaration, colours and line
//! styles, the texts at the ends of a line and on it, and the board the boxes and lines of one
//! diagram are collected on.

use std::collections::{HashMap, HashSet};

use indexmap::IndexSet;
use serde_json::{Map, Value};

use super::lines::{Tally, bare, breaks, sprite_in_text};
use crate::import::colours::{nearest_fill_colour, nearest_line_colour};
use crate::import::pattern::pattern;
use crate::import::{Fields, is_element_id};
use crate::js::{collapse_spaces, is_space, lower, trim};
use crate::uml_data::tidy_multiplicity;

/// How a name was written: plain, in quotes, or in the brackets of a component, a use case or an actor.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Form {
    Plain,
    Quoted,
    Component,
    UseCase,
    Actor,
}

/// `ReadName`: a name of the file, and what follows it.
pub(super) struct Name<'t> {
    pub(super) name: String,
    pub(super) form: Form,
    pub(super) rest: &'t str,
}

/// `readName`: a name at the start of a text, in any of PlantUML's ways of writing one.
pub(super) fn read_name(text: &str) -> Option<Name<'_>> {
    let at = text.trim_start_matches(is_space);
    let pairs = [
        ('"', '"', Form::Quoted),
        ('[', ']', Form::Component),
        ('(', ')', Form::UseCase),
        (':', ':', Form::Actor),
    ];
    for (open, close, form) in pairs {
        let Some(inside) = at.strip_prefix(open) else {
            continue;
        };
        let (name, rest) = inside.split_once(close)?;
        return Some(Name {
            name: trim(&collapse_spaces(&breaks(name, " "))).to_owned(),
            form,
            rest,
        });
    }
    let plain = pattern!(
        r#"^[\p{L}\p{N}_.$\\/][\p{L}\p{N}_.$\\/'-]*?(?=$|[\s"<>{}:#,()[\]=;|*+^]|-[-.>|*o#x(]|\.[-.>|]|-?\[)"#,
        "u"
    )
    .exec(at)?;
    let rest = &at[plain.end()..];
    // A generic type written onto its name: `List<T>`, not a stereotype `<<…>>`.
    let generic = pattern!(r"^<(?!<)[^<>]*(?:<[^<>]*>[^<>]*)*>").exec(rest);
    let end = plain.end() + generic.map_or(0, |found| found.end());
    Some(Name {
        name: at[..end].to_owned(),
        form: Form::Plain,
        rest: &at[end..],
    })
}

/// `namesOf`: what a declaration shows, and the code the file refers to it by.
pub(super) fn names_of(name: &Name, alias: Option<&(String, Form)>) -> (String, String) {
    match alias {
        None => (name.name.clone(), name.name.clone()),
        Some((alias, Form::Quoted)) if name.form != Form::Quoted => {
            (alias.clone(), name.name.clone())
        }
        Some((alias, _)) => (name.name.clone(), alias.clone()),
    }
}

/// `plainText`: a text of the file as it reads, without the markup PlantUML draws it with; a `\n`
/// it writes is a new line where the text may have lines, else a space.
pub(super) fn plain_text(text: &str, lines: bool) -> String {
    let said = sprite_in_text().replace_all(text, |_| " ".to_owned());
    let mut said = pattern!(
        r"<\/?(?:b|i|u|s|w|strike|del|plain|sup|sub|code|wave|font|color|size|back|strong|em|tt)(?:[\s:=#][^<>]*)?>",
        "i"
    )
    .replace_all(&said, |_| String::new());
    // Creole's marks: bold, italic (not a web address's `//`), monospace, underline, wave.
    for pair in [
        pattern!(r"\*\*(?=\S)(.+?)(?<=\S)\*\*"),
        pattern!(r"(?<![:/])\/\/(?=[^\s/])(.+?)(?<=[^\s:/])\/\/"),
        pattern!(r#"""(.+?)"""#),
        pattern!(r"__(?=\S)(.+?)(?<=\S)__"),
        pattern!(r"~~(?=\S)(.+?)(?<=\S)~~"),
    ] {
        said = pair.replace_all(&said, |found| found.or(1).to_owned());
    }
    let said = breaks(&said, if lines { "\n" } else { " " });
    if !lines {
        return trim(&collapse_spaces(&said)).to_owned();
    }
    let parts: Vec<String> = said
        .split('\n')
        .map(|part| trim(&pattern!(r"[ \t]+").replace_all(part, |_| " ".into())).to_owned())
        .collect();
    trim(&parts.join("\n")).to_owned()
}

/// A block opened after a declaration: `{`, `[` (a description over lines); `{…}` opens and closes.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Open {
    Brace,
    Bracket,
    Closed,
}

/// `DeclarationTail`: what follows a name in a declaration.
#[derive(Default)]
pub(super) struct Tail {
    pub(super) alias: Option<(String, Form)>,
    pub(super) stereotypes: Vec<String>,
    /// The colour as written, `#LightBlue`, `#back:pink;line:red`.
    pub(super) colour: Option<String>,
    pub(super) open: Option<Open>,
    pub(super) extends: Vec<String>,
    pub(super) implements: Vec<String>,
    /// What stands after a colon: a state's description.
    pub(super) said: Option<String>,
    /// What a block opened and closed on the same line holds: `{ SMALL, MEDIUM }`.
    pub(super) inline: Option<String>,
    /// How many spots of stereotypes (`<< (S,#FF7700) Singleton >>`) there were.
    pub(super) spots: usize,
    /// What it could not read, for the reader to refuse.
    pub(super) rest: String,
}

/// `readStereotype`: the names in `<<…>>` at the start of a text, whether a spot was with them,
/// and what follows.
fn read_stereotype(text: &str) -> Option<(Vec<String>, bool, &str)> {
    let (inside, rest) = text.strip_prefix("<<")?.split_once(">>")?;
    let inside = trim(inside);
    let spotted = pattern!(r"^\(\s*[^,)]*\s*(?:,\s*[^)]*)?\)\s*(.*)$").exec(inside);
    let names = spotted.as_ref().map_or(inside, |found| trim(found.or(1)));
    let names = pattern!(r"\s*,\s*").split(names);
    let names = names.into_iter().filter(|name| !name.is_empty());
    Some((names.map(str::to_owned).collect(), spotted.is_some(), rest))
}

/// `readTail`: what follows a name in a declaration, read as far as it goes.
pub(super) fn read_tail(text: &str) -> Tail {
    let mut tail = Tail::default();
    let mut rest = trim(text);
    while !rest.is_empty() {
        if tail.alias.is_none()
            && let Some(found) = pattern!(r"^as\s+", "i").exec(rest)
        {
            let Some(alias) = read_name(&rest[found.end()..]) else {
                break;
            };
            tail.alias = Some((alias.name, alias.form));
            rest = trim(alias.rest);
            continue;
        }
        if let Some((names, spot, after)) = read_stereotype(rest) {
            // A sprite in a stereotype is drawn, not applied: the reading of the lines counts it.
            tail.stereotypes
                .extend(names.into_iter().filter(|name| !name.starts_with('$')));
            tail.spots += usize::from(spot);
            rest = trim(after);
            continue;
        }
        if let Some(found) = pattern!(r"^#(?:#\[[^\]]*\])?[^\s{[]*").exec(rest) {
            let colour = found.whole();
            tail.colour = Some(match tail.colour {
                None => colour.to_owned(),
                Some(known) => format!("{known};{colour}"),
            });
            rest = trim(&rest[colour.len()..]);
            continue;
        }
        if let Some(found) = pattern!(
            r"^(extends|implements)\s+([^{]*?)(?=\s+(?:extends|implements)\s|\s*\{|$)",
            "i"
        )
        .exec(rest)
        {
            let names = found.or(2).split(',').map(trim);
            let names = names.filter(|name| !name.is_empty()).map(str::to_owned);
            if found.or(1).eq_ignore_ascii_case("extends") {
                tail.extends.extend(names);
            } else {
                tail.implements.extend(names);
            }
            rest = trim(&rest[found.end()..]);
            continue;
        }
        if rest == "{" || rest == "[" {
            tail.open = Some(if rest == "{" {
                Open::Brace
            } else {
                Open::Bracket
            });
            rest = "";
        } else if let Some(closed) = pattern!(r"^\{(.*)\}$").exec(rest) {
            tail.open = Some(Open::Closed);
            let inline = trim(closed.or(1));
            tail.inline = (!inline.is_empty()).then(|| inline.to_owned());
            rest = "";
        } else if let Some(said) = rest.strip_prefix(':') {
            tail.said = Some(trim(said).to_owned());
            rest = "";
        } else {
            break;
        }
    }
    tail.rest = rest.to_owned();
    tail
}

/// `colourValue`: a colour of PlantUML as a value of ours can be read from; a gradient's first colour.
fn colour_value(said: &str) -> String {
    let said = trim(said);
    let said = said.strip_prefix('#').unwrap_or(said);
    let bare = trim(said.split(['-', '|', '\\', '/']).next().unwrap_or(""));
    let hex = matches!(bare.len(), 3 | 4 | 6 | 8) && bare.bytes().all(|b| b.is_ascii_hexdigit());
    if hex && nearest_fill_colour(bare).is_none() {
        format!("#{bare}")
    } else {
        bare.to_owned()
    }
}

/// `fillOf`: the fill a colour of a box gives, and whether it styles the outline or the text too.
pub(super) fn fill_of(colour: Option<&str>) -> (Option<&'static str>, bool) {
    let mut fill = None;
    let mut styled = false;
    for (at, part) in colour.unwrap_or("").split(';').enumerate() {
        let said = trim(part);
        if said.is_empty() {
            continue;
        }
        if said.starts_with("##") {
            styled = true;
        } else if let Some(keyed) =
            pattern!(r"^#?(back|line|text|line\.[a-z]+)(?::(.*))?$", "i").exec(said)
        {
            if keyed.or(1).eq_ignore_ascii_case("back") {
                fill = nearest_fill_colour(&colour_value(keyed.or(2))).or(fill);
            } else {
                styled = true;
            }
        } else if at == 0 || fill.is_none() {
            fill = nearest_fill_colour(&colour_value(said)).or(fill);
        }
    }
    (fill, styled)
}

/// `LinkStyle`: what a line's style in brackets says.
#[derive(Default)]
pub(super) struct LinkStyle {
    pub(super) colour: Option<&'static str>,
    pub(super) line: Option<&'static str>,
    pub(super) hidden: bool,
    pub(super) bold: bool,
}

/// `linkStyleOf`.
pub(super) fn link_style_of(said: &str) -> LinkStyle {
    let mut style = LinkStyle::default();
    for part in said.split([',', ';']) {
        let part = lower(trim(part));
        let part = part.as_str();
        if part.is_empty() {
            continue;
        }
        if part.starts_with('#') && !pattern!(r"^#?(line|text)[:.]").test(part) {
            style.colour = style
                .colour
                .or_else(|| nearest_line_colour(&colour_value(part)));
        } else if let Some(found) = pattern!(r"^#?line:").exec(part) {
            style.colour = style
                .colour
                .or_else(|| nearest_line_colour(&colour_value(&part[found.end()..])));
        } else if part == "hidden" {
            style.hidden = true;
        } else if pattern!(r"^#?(line\.)?dashed$").test(part) {
            style.line = Some("dashed");
        } else if pattern!(r"^#?(line\.)?dotted$").test(part) {
            style.line = Some("dotted");
        } else if pattern!(r"^#?(line\.)?bold$").test(part)
            || pattern!(r"^thickness\s*=\s*([2-9]|\d{2,})").test(part)
        {
            style.bold = true;
        }
    }
    style
}

/// `endOf`: the texts at an end of a line: its multiplicity and its role.
pub(super) fn end_of(said: Option<&str>) -> Map<String, Value> {
    let mut end = Map::new();
    let said = breaks(said.unwrap_or(""), "\n");
    for part in said.split('\n').map(trim).filter(|part| !part.is_empty()) {
        if !end.contains_key("multiplicity")
            && pattern!(r"^(\*|\d+|[nNmM]|(\d+|\*)\s*\.\.\s*(\d+|\*|[nNmM]))$").test(part)
        {
            let multiplicity = tidy_multiplicity(Some(&part.into())).unwrap_or_default();
            end.insert("multiplicity".into(), multiplicity.into());
        } else {
            let role = match end.get("role").and_then(Value::as_str) {
                Some(role) => format!("{role} {part}"),
                None => part.to_owned(),
            };
            end.insert("role".into(), role.into());
        }
    }
    end
}

/// What a line says after its colon: a keyword in `<<…>>`, the label, a technology in brackets.
#[derive(Default)]
pub(super) struct Label {
    pub(super) keyword: Option<String>,
    pub(super) label: Option<String>,
    pub(super) technology: Option<String>,
}

/// `labelOf`.
pub(super) fn label_of(said: Option<&str>) -> Label {
    let said = breaks(said.unwrap_or(""), " ");
    let text = trim(bare(trim(&said)));
    // The small arrow a label may have at either end says which way to read it, not what it is.
    let text = &text[pattern!(r"^[<>]\s+")
        .exec(text)
        .map_or(0, |found| found.end())..];
    let text = &text[..pattern!(r"\s+[<>]$")
        .exec(text)
        .map_or(text.len(), |found| found.start())];
    let mut text = trim(if matches!(text, "<" | ">") { "" } else { text });
    let some = |said: &str| (!said.is_empty()).then(|| said.to_owned());
    let mut label = Label::default();
    if let Some(found) = pattern!(r"^<<\s*([^>]*?)\s*>>\s*(.*)$").exec(text) {
        label.keyword = some(found.or(1));
        text = trim(found.or(2));
    }
    if let Some(found) = pattern!(r"^(.*?)\s*\[([^\]]*)\]$").exec(text) {
        label.technology = some(trim(found.or(2)));
        if label.technology.is_some() {
            text = trim(found.or(1));
        }
    }
    label.label = some(text);
    label
}

/// A box as it is read (`ReadElement`), with what its reader finds out about it on the way.
pub(super) struct Boxed<E> {
    pub(super) fields: Map<String, Value>,
    pub(super) line: usize,
    pub(super) own: E,
}

impl<E> Boxed<E> {
    pub(super) fn text(&self, key: &str) -> Option<&str> {
        self.fields.get(key).and_then(Value::as_str)
    }

    pub(super) fn id(&self) -> &str {
        self.text("id").unwrap_or("")
    }

    pub(super) fn name(&self) -> &str {
        self.text("name").unwrap_or("")
    }

    pub(super) fn metaclass(&self) -> Option<&str> {
        self.fields.get("uml")?.get("metaclass")?.as_str()
    }

    /// Sets a value: a key that is there keeps its place.
    pub(super) fn set(&mut self, key: &str, value: impl Into<Value>) {
        self.fields.insert(key.to_owned(), value.into());
    }

    pub(super) fn unset(&mut self, key: &str) {
        self.fields.shift_remove(key);
    }

    /// Its UML data, to change; made when there is none.
    pub(super) fn uml(&mut self) -> &mut Map<String, Value> {
        let uml = self
            .fields
            .entry("uml")
            .or_insert_with(|| Value::Object(Map::new()));
        if !uml.is_object() {
            *uml = Value::Object(Map::new());
        }
        uml.as_object_mut().expect("made an object above")
    }
}

/// What a new note has besides its text.
#[derive(Default)]
pub(super) struct NoteOf<'t> {
    pub(super) alias: Option<&'t str>,
    pub(super) colour: Option<&'t str>,
    pub(super) attached_to: Option<String>,
    pub(super) inside: Option<String>,
}

/// `Board`: the boxes and lines of one diagram as they are read. A box is its place in `elements`.
///
/// A box is known by its code: the alias the file gives it, else the name it was declared or first
/// used by. A name it shows finds it only where no code is that name and that box alone shows it.
#[derive(Default)]
pub(super) struct Board<E> {
    pub(super) elements: Vec<Boxed<E>>,
    /// Each line, with the place of the source's it was read from where a reader keeps it.
    pub(super) relationships: Vec<Map<String, Value>>,
    pub(super) left: Tally,
    by_code: HashMap<String, usize>,
    by_shown: HashMap<String, IndexSet<usize>>,
    by_id: HashMap<String, usize>,
    /// The ids given, in lower case.
    taken: HashSet<String>,
    /// The next suffix to try for each base of an id.
    suffixes: HashMap<String, usize>,
    notes: usize,
}

impl<E: Default> Board<E> {
    /// `idFor`: an id of ours for a name of the file.
    pub(super) fn id_for(&mut self, name: &str) -> String {
        let name = pattern!(r"<.*$").replace(name, |_| String::new());
        let mut base = String::with_capacity(name.len());
        for c in name.chars() {
            if c.is_ascii_alphanumeric() || c == '_' {
                base.push(c);
            } else if !base.ends_with('\0') {
                base.push('\0');
            }
        }
        let base = base.replace('\0', "_");
        let base = match base.trim_matches('_') {
            "" => "box".to_owned(),
            base if is_element_id(base) => base.to_owned(),
            base => format!("_{base}"),
        };
        // Each base counts on from the suffix it gave last.
        let mut id = base.clone();
        let next = self.suffixes.entry(lower(&base)).or_insert(2);
        while self.taken.contains(&lower(&id)) {
            id = format!("{base}_{next}");
            *next += 1;
        }
        self.taken.insert(lower(&id));
        id
    }

    /// `find`: the box of that code, else the one box that shows that name.
    pub(super) fn find(&self, name: &str) -> Option<usize> {
        self.code(name).or_else(|| self.shown_by(name))
    }

    /// The box of a code only, as a declaration finds what it declares again.
    pub(super) fn code(&self, name: &str) -> Option<usize> {
        self.by_code.get(name).copied()
    }

    /// The one box that shows a name; none when no box or more than one shows it.
    pub(super) fn shown_by(&self, name: &str) -> Option<usize> {
        let all = self.by_shown.get(name)?;
        all.first().copied().filter(|_| all.len() == 1)
    }

    pub(super) fn by_id(&self, id: &str) -> Option<usize> {
        self.by_id.get(id).copied()
    }

    /// The id of a box.
    pub(super) fn id(&self, at: usize) -> String {
        self.elements[at].id().to_owned()
    }

    fn put(&mut self, fields: Fields, line: usize) -> usize {
        let at = self.elements.len();
        let boxed = Boxed {
            fields: fields.0,
            line,
            own: E::default(),
        };
        self.by_id.insert(boxed.id().to_owned(), at);
        self.elements.push(boxed);
        at
    }

    /// `add`: a new box, known by its codes and by the names it shows; its id is made of `id_from`.
    /// `fields` are those of the box after its id.
    pub(super) fn add(
        &mut self,
        id_from: &str,
        codes: &[&str],
        shown: &[&str],
        fields: Fields,
        line: usize,
    ) -> usize {
        let mut made = Fields::default().set("id", self.id_for(id_from));
        made.0.extend(fields.0);
        let at = self.put(made, line);
        for code in codes {
            self.alias(code, at);
        }
        for name in shown {
            self.show(name, at);
        }
        at
    }

    /// One more code the file knows a box by.
    pub(super) fn alias(&mut self, name: &str, at: usize) {
        self.by_code.entry(name.to_owned()).or_insert(at);
    }

    /// One more name a box shows.
    pub(super) fn show(&mut self, name: &str, at: usize) {
        self.by_shown.entry(name.to_owned()).or_default().insert(at);
    }

    /// `place`: puts a box inside another, unless that would put it inside itself or inside a box it
    /// holds: then it stays where it stood first, and that is said.
    pub(super) fn place(&mut self, element: usize, inside: Option<&str>, line: usize) {
        let Some(inside) = inside else {
            return;
        };
        if self.elements[element].text("inside") == Some(inside) {
            return;
        }
        if self.holds(element, inside) {
            self.left.count(
                "box inside a box it holds, kept where it stood first",
                "boxes inside boxes they hold, kept where they stood first",
                line,
            );
        } else {
            self.elements[element].set("inside", inside);
        }
    }

    /// `stick`: puts a port on a box, unless the box stands in or on that port: then it stays where
    /// it is. The port is a part of that box and stands in no other.
    pub(super) fn stick(&mut self, port: usize, on: usize, line: usize) {
        let on_id = self.id(on);
        if self.holds(port, &on_id) {
            self.left.count(
                "port on a box it holds, kept where it stood first",
                "ports on boxes they hold, kept where they stood first",
                line,
            );
            return;
        }
        self.elements[port].unset("inside");
        self.elements[port].set("attachedTo", on_id);
    }

    /// `around`: the box a thing stands in: for a port on a box, the one that box stands in.
    pub(super) fn around(&self, element: usize) -> Option<String> {
        let mut at = &self.elements[element];
        while at.text("shape") != Some("stickyNote")
            && let Some(on) = at.text("attachedTo").and_then(|id| self.by_id(id))
        {
            at = &self.elements[on];
        }
        at.text("inside").map(str::to_owned)
    }

    /// `holds`: whether the box of an id is this one, or stands in it or on it, however far out.
    fn holds(&self, element: usize, id: &str) -> bool {
        let mut passed = HashSet::new();
        let mut ways = vec![id];
        while let Some(at) = ways.pop().and_then(|id| self.by_id(id)) {
            if at == element {
                return true;
            }
            if passed.insert(at) {
                let boxed = &self.elements[at];
                ways.extend(boxed.text("inside"));
                ways.extend(boxed.text("attachedTo"));
            }
        }
        false
    }

    /// `note`: a sticky note with a text, its name the text's first line.
    pub(super) fn note(&mut self, text: &str, line: usize, of: NoteOf) -> usize {
        let said = trim(text);
        let first = said.split('\n').map(trim).find(|part| !part.is_empty());
        let (fill, _) = fill_of(of.colour);
        let id = match of.alias {
            Some(alias) => self.id_for(alias),
            None => loop {
                self.notes += 1;
                let id = format!("note{}", self.notes);
                if self.taken.insert(id.clone()) {
                    break id;
                }
            },
        };
        let fields = Fields::default()
            .set("id", id)
            .set("kind", "box")
            .set("name", first.unwrap_or("Note"))
            .set("shape", "stickyNote")
            .maybe("description", (!said.is_empty()).then_some(said))
            .maybe("fill", fill)
            .maybe("attachedTo", of.attached_to)
            .maybe("inside", of.inside);
        let at = self.put(fields, line);
        if let Some(alias) = of.alias {
            self.by_code.insert(alias.to_owned(), at);
        }
        at
    }

    /// The boxes as the diagram has them, without what only the reading needed.
    pub(super) fn boxes(&mut self) -> Vec<Value> {
        let elements = std::mem::take(&mut self.elements).into_iter();
        elements.map(|boxed| Value::Object(boxed.fields)).collect()
    }

    /// The lines as the diagram has them.
    pub(super) fn lines(&mut self) -> Vec<Value> {
        let lines = std::mem::take(&mut self.relationships).into_iter();
        lines.map(Value::Object).collect()
    }
}
