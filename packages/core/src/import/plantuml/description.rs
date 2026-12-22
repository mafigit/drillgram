//! PlantUML's use case, component and deployment diagrams (`uml/plantumlReadDescription.ts`), which
//! it reads as one kind: each element by its keyword or its brackets, what one holds in its braces
//! inside it, an interface joined to a component as one it provides or requires, a line by its ends
//! and its keyword. A name used on a line before any declaration is an actor where the diagram has
//! use cases, an interface where it has components, else a box.

use std::collections::HashSet;
use std::sync::OnceLock;

use serde_json::{Map, Value, json};

use super::lines::{Line, Source, bare};
use super::links::{Link, Links, label_with_keyword, line_keyword};
use super::notes::read_note;
use super::parts::{
    Board, Form, Label, NoteOf, Open, end_of, fill_of, label_of, names_of, read_name, read_tail,
};
use super::{Halt, Made, no_deeper};
use crate::display::notation::classifier_keyword;
use crate::import::Fields;
use crate::import::members::{is_operation_text, parse_attribute, parse_operation};
use crate::import::pattern::{Found, pattern};
use crate::js::{collapse_spaces, lower, trim};
use crate::uml_data::{tidy_multiplicity, tidy_uml_connection, tidy_uml_element};

const WHAT: &str = "use case, component or deployment diagram";

/// `END`: the ends a line joins: a lollipop, a name in quotes, in the brackets of a component, a use
/// case or an actor, or a name of its own.
const END: &str = r#"\(\)\s*(?:"[^"]+"|[\p{L}\p{N}_.$]+)|"[^"]+"|\[[^\]]+\]|\((?!\))[^()]+\)|:[^:\s][^:]*:|[\p{L}\p{N}_.$][\p{L}\p{N}_.$]*"#;

/// What a keyword declares: its kind, its shape, its metaclass, a stereotype it says.
#[derive(Default)]
struct Keyword {
    kind: Option<&'static str>,
    shape: Option<&'static str>,
    metaclass: Option<&'static str>,
    stereotype: Option<&'static str>,
}

/// `KEYWORDS`.
fn keyword_of(word: &str) -> Option<Keyword> {
    let of = |metaclass| Keyword {
        metaclass: Some(metaclass),
        ..Keyword::default()
    };
    let drawn = |shape| Keyword {
        shape: Some(shape),
        ..Keyword::default()
    };
    let class = |stereotype| Keyword {
        stereotype: Some(stereotype),
        ..of("Class")
    };
    let person = Keyword {
        kind: Some("person"),
        ..Keyword::default()
    };
    Some(match word {
        "actor" | "actor/" => Keyword {
            metaclass: Some("Actor"),
            ..person
        },
        "person" => person,
        "usecase" | "usecase/" => Keyword {
            shape: Some("circle"),
            ..of("UseCase")
        },
        "component" => of("Component"),
        "interface" => of("Interface"),
        "port" | "portin" | "portout" => of("Port"),
        "node" => Keyword {
            kind: Some("deploymentNode"),
            shape: Some("cube"),
            ..of("Node")
        },
        "artifact" => of("Artifact"),
        "package" => Keyword {
            shape: Some("folder"),
            ..of("Package")
        },
        "class" | "abstract class" => of("Class"),
        "enum" => of("Enumeration"),
        "boundary" => class("boundary"),
        "control" => class("control"),
        "entity" => class("entity"),
        "folder" => drawn("folder"),
        "cloud" => drawn("cloud"),
        "database" => drawn("cylinder"),
        "storage" => drawn("stadium"),
        "queue" => drawn("queue"),
        "file" => drawn("document"),
        "card" => drawn("card"),
        "hexagon" => drawn("hexagon"),
        "collections" => drawn("processes"),
        "circle" => drawn("circle"),
        "label" => drawn("text"),
        "rectangle" | "frame" | "agent" | "stack" | "action" | "process" => Keyword::default(),
        // A fault of the reference kept: `constructor {` names what every object of JavaScript has,
        // so it is taken for a keyword that says nothing of its box.
        "constructor" => Keyword::default(),
        _ => return None,
    })
}

/// `DECLARATION`: the word at the start of a line that declares a box, and what follows it.
fn declaration(text: &str) -> Option<Found<'_>> {
    pattern!(
        r"^(abstract class|collections|component|interface|rectangle|usecase\/|artifact|boundary|database|usecase|portout|package|control|storage|hexagon|process|actor\/|person|portin|entity|folder|circle|action|actor|class|cloud|queue|label|frame|agent|stack|port|node|enum|file|card)\s+(.*)$",
        "i"
    )
    .exec(text)
}

/// What a description diagram finds out about a box on the way.
#[derive(Default)]
struct Told {
    /// An interface drawn as a lollipop: no box when it is only that.
    lollipop: bool,
    /// Made by a line before any declaration: what it is is said at the end.
    pending: bool,
    /// The stereotypes a name was given alone before it is known what it is.
    given: Vec<String>,
    provided: Vec<String>,
    required: Vec<String>,
}

struct Joined {
    read: Link,
    from: usize,
    to: usize,
    line: usize,
}

/// `typedOf`: a name with its type and multiplicity, as a part or a port says them.
fn typed_of(name: &str) -> (String, Option<String>, Option<String>) {
    let typed = pattern!(r"^(.*?)\s*:\s*([^[\]]*?)\s*(?:\[([^\]]+)\])?$").exec(name);
    match typed {
        Some(typed) if !trim(typed.or(1)).is_empty() => {
            let kind = trim(typed.or(2));
            (
                trim(typed.or(1)).to_owned(),
                (!kind.is_empty()).then(|| kind.to_owned()),
                typed
                    .get(3)
                    .and_then(|said| tidy_multiplicity(Some(&said.into()))),
            )
        }
        _ => (name.to_owned(), None, None),
    }
}

fn quotes(text: &str) -> usize {
    text.matches('"').count()
}

struct Reader<'s> {
    board: Board<Told>,
    lines: &'s [Line],
    open: Vec<(usize, usize)>,
    links: Vec<Joined>,
    unnamed: usize,
}

impl Reader<'_> {
    fn here(&self) -> Option<String> {
        self.open.last().map(|(at, _)| self.board.id(*at))
    }

    fn metaclass(&self, at: usize) -> Option<&str> {
        self.board.elements[at].metaclass()
    }

    /// `ensure`: the box a name of a line's end stands for, made as its brackets say where it is new.
    fn ensure(&mut self, written: &str, line: usize) -> usize {
        let inside = self.here();
        // An interface written as a lollipop at the end of a line: `() "Payments" --> [Till]`.
        if let Some(lollipop) = pattern!(r"^\(\)\s*(.*)$").exec(written) {
            let named = bare(lollipop.or(1));
            return self.board.find(named).unwrap_or_else(|| {
                let fields = Fields::default()
                    .set("kind", "box")
                    .set("name", named)
                    .set("uml", json!({ "metaclass": "Interface" }))
                    .maybe("inside", inside);
                let at = self.board.add(named, &[named], &[], fields, line);
                self.board.elements[at].own.lollipop = true;
                at
            });
        }
        let (name, form) = match read_name(written) {
            Some(name) if trim(name.rest).is_empty() => (name.name, name.form),
            _ => (written.to_owned(), Form::Plain),
        };
        if let Some(known) = self.board.find(&name) {
            return known;
        }
        let kind = if form == Form::Actor { "person" } else { "box" };
        let metaclass = match form {
            Form::Component => Some("Component"),
            Form::UseCase => Some("UseCase"),
            Form::Actor => Some("Actor"),
            Form::Plain | Form::Quoted => None,
        };
        let fields = Fields::default()
            .set("kind", kind)
            .set("name", name.as_str())
            .maybe("shape", (form == Form::UseCase).then_some("circle"))
            .maybe("uml", metaclass.map(|said| json!({ "metaclass": said })))
            .maybe("inside", inside);
        let at = self.board.add(&name, &[&name], &[], fields, line);
        self.board.elements[at].own.pending = metaclass.is_none();
        at
    }

    fn business(&mut self, line: usize) {
        self.board.left.count(
            "business actor or use case, drawn as a plain one",
            "business actors and use cases, drawn as plain ones",
            line,
        );
    }

    /// The fill a colour gives a box; what it says of its outline and text is counted.
    fn colour(&mut self, at: usize, colour: Option<&str>, line: usize) {
        let (fill, styled) = fill_of(colour);
        if let Some(fill) = fill {
            self.board.elements[at].set("fill", fill);
        }
        if styled {
            self.board.left.count(
                "box outline or text style",
                "box outline and text styles",
                line,
            );
        }
    }

    /// `declare`: a box by its keyword; the index of the last line it takes.
    fn declare(
        &mut self,
        keyword: &str,
        rest: &str,
        line: &Line,
        at: usize,
    ) -> Result<usize, Halt> {
        let refuse = || Halt::unread(WHAT, line);
        let lollipop = keyword == "()";
        let said = if lollipop {
            keyword_of("interface")
        } else {
            keyword_of(&collapse_spaces(&keyword.to_ascii_lowercase()))
        }
        .unwrap_or_default();
        if keyword.ends_with('/') {
            self.business(line.line);
        }
        let mut name = read_name(rest).ok_or_else(refuse)?;
        // A business actor or use case (`:Clerk:/`, `(Restock)/`) is drawn as a plain one.
        if !matches!(name.form, Form::Plain | Form::Quoted)
            && let Some(rest) = name.rest.strip_prefix('/')
        {
            name.rest = rest;
            self.business(line.line);
        }
        let tail = read_tail(name.rest);
        if !tail.rest.is_empty() || tail.said.is_some() || tail.inline.is_some() {
            return Err(refuse());
        }
        let (shown, code) = names_of(&name, tail.alias.as_ref());
        let around = self.open.last().map(|(at, _)| *at);
        let mut metaclass = said.metaclass;
        let mut stereotypes: Vec<String> = said.stereotype.map(str::to_owned).into_iter().collect();
        for stereotype in tail.stereotypes {
            let word = lower(&stereotype);
            if metaclass == Some("Node") && word == "executionenvironment" {
                metaclass = Some("ExecutionEnvironment");
            } else if metaclass.is_none() && word == "port" {
                metaclass = Some("Port");
            } else if classifier_keyword(metaclass).is_none_or(|keyword| lower(keyword) != word) {
                stereotypes.push(stereotype);
            }
        }
        // A rectangle in a component, or in a part, is a part of it.
        let in_part = around
            .and_then(|at| self.metaclass(at))
            .is_some_and(|around| matches!(around, "Component" | "Property"));
        if metaclass.is_none() && in_part && keyword.eq_ignore_ascii_case("rectangle") {
            metaclass = Some("Property");
        }
        let (own, kind, multiplicity) = if matches!(metaclass, Some("Port" | "Property")) {
            typed_of(&shown)
        } else {
            (shown.clone(), None, None)
        };
        let port_of = around.filter(|_| metaclass == Some("Port"));
        // What a block around it is called is the block's: a thing of that name inside it is another.
        let known = self
            .board
            .code(&code)
            .filter(|known| !self.open.iter().any(|(at, _)| at == known));
        let element = if let Some(known) = known {
            if self.board.elements[known].name() != own {
                self.board.show(&own, known);
            }
            known
        } else {
            let fields = Fields::default()
                .set("kind", "box")
                .set("name", own.as_str());
            self.board
                .add(&code, &[&code], &[&shown, &own], fields, line.line)
        };
        let boxed = &mut self.board.elements[element];
        boxed.own.pending = false;
        boxed.set("name", own);
        boxed.set("kind", said.kind.unwrap_or("box"));
        match said.shape {
            Some(shape) => boxed.set("shape", shape),
            None => boxed.unset("shape"),
        }
        if let Some(around) = port_of {
            self.board.stick(element, around, line.line);
        } else {
            // A port the file goes on to call another thing is that thing, in the box the port was on.
            if metaclass.is_some_and(|metaclass| metaclass != "Port")
                && let Some(on) = self.board.elements[element]
                    .text("attachedTo")
                    .map(str::to_owned)
            {
                self.board.elements[element].unset("attachedTo");
                self.board.place(element, Some(&on), line.line);
            }
            let inside = around.map(|around| self.board.id(around));
            self.board.place(element, inside.as_deref(), line.line);
        }
        if let Some(metaclass) = metaclass {
            let boxed = &mut self.board.elements[element];
            let mut given = std::mem::take(&mut boxed.own.given);
            given.retain(|one| !stereotypes.contains(one));
            stereotypes.extend(given);
            let uml = Fields::default()
                .set("metaclass", metaclass)
                .maybe(
                    "stereotypes",
                    (!stereotypes.is_empty()).then_some(stereotypes),
                )
                .maybe("type", kind)
                .maybe("multiplicity", multiplicity);
            boxed.set("uml", uml.done());
        } else if !stereotypes.is_empty() {
            self.no_element(line.line, stereotypes.len());
        }
        self.board.elements[element].own.lollipop |= lollipop;
        self.colour(element, tail.colour.as_deref(), line.line);
        if tail.spots > 0 {
            self.board
                .left
                .more("stereotype spot", "stereotype spots", line.line, tail.spots);
        }
        match tail.open {
            Some(Open::Brace) if matches!(metaclass, Some("Class" | "Enumeration")) => {
                self.members(element, at, line)
            }
            Some(Open::Brace) => {
                self.open.push((element, line.line));
                Ok(at)
            }
            Some(Open::Bracket) => self.described(element, at, line),
            Some(Open::Closed) | None => Ok(at),
        }
    }

    fn no_element(&mut self, line: usize, n: usize) {
        self.board.left.more(
            "stereotype of a box that is no UML element",
            "stereotypes of boxes that are no UML element",
            line,
            n,
        );
    }

    /// A description over lines, up to the `]` that closes it; the index of that line.
    fn described(&mut self, element: usize, at: usize, line: &Line) -> Result<usize, Halt> {
        let after = &self.lines[at + 1..];
        let boxed = &mut self.board.elements[element];
        let Some(length) = after.iter().position(|line| line.text == "]") else {
            return Err(Halt::at(
                format!("The description of {} is not closed with ]", boxed.name()),
                line.line,
            ));
        };
        let body: Vec<&str> = after[..length]
            .iter()
            .map(|line| line.text.as_str())
            .collect();
        let body = body.join("\n");
        if !trim(&body).is_empty() {
            boxed.set("description", trim(&body));
        }
        Ok(at + 1 + length)
    }

    /// A class's members in its braces, up to the `}` that closes them; the index of that line.
    fn members(&mut self, element: usize, at: usize, line: &Line) -> Result<usize, Halt> {
        let boxed = &mut self.board.elements[element];
        let literals = boxed.metaclass() == Some("Enumeration");
        for next in at + 1..self.lines.len() {
            let said = self.lines[next].text.as_str();
            if said == "}" {
                return Ok(next);
            }
            if ["--", "..", "==", "__"]
                .iter()
                .any(|sign| said.starts_with(sign))
            {
                continue;
            }
            let unread = || json!({ "name": said });
            let (part, value) = if literals {
                let literal = pattern!(r"\s*[,;]$").replace(said, |_| String::new());
                ("literals", literal.into())
            } else if is_operation_text(said) {
                let read = parse_operation(said, false).or_else(|| parse_operation(said, true));
                ("operations", read.unwrap_or_else(unread))
            } else {
                let read = parse_attribute(said, false).or_else(|| parse_attribute(said, true));
                ("attributes", read.unwrap_or_else(unread))
            };
            let values = boxed.uml().entry(part).or_insert_with(|| json!([]));
            if let Some(values) = values.as_array_mut() {
                values.push(value);
            }
        }
        Err(Halt::at(
            format!("The body of {} is not closed with }}", boxed.name()),
            line.line,
        ))
    }

    /// `declareBare`: a name declared without a keyword: by its alias alone or given a stereotype.
    fn declare_bare(&mut self, line: &Line, at: usize) -> Result<usize, Halt> {
        let refuse = || Halt::unread(WHAT, line);
        let name = read_name(&line.text).ok_or_else(refuse)?;
        let tail = read_tail(name.rest);
        if !tail.rest.is_empty()
            || tail.said.is_some()
            || tail.inline.is_some()
            || tail.open.is_some()
        {
            return Err(refuse());
        }
        // Brackets on the name or its alias say what it is: `"Bake bread" as (Bake)` is a use case.
        let forms = [tail.alias.as_ref().map(|(_, form)| *form), Some(name.form)];
        let bracketed = forms.into_iter().flatten().find_map(|form| match form {
            Form::Component => Some("component"),
            Form::UseCase => Some("usecase"),
            Form::Actor => Some("actor"),
            Form::Plain | Form::Quoted => None,
        });
        if let Some(bracketed) = bracketed {
            return self.declare(bracketed, &line.text, line, at);
        }
        let (shown, code) = names_of(&name, tail.alias.as_ref());
        let element = if let Some(known) = self.board.code(&code) {
            if tail.alias.is_some() {
                self.board.elements[known].set("name", shown.as_str());
                self.board.show(&shown, known);
            }
            known
        } else {
            let fields = Fields::default()
                .set("kind", "box")
                .set("name", shown.as_str())
                .maybe("inside", self.here());
            let made = self
                .board
                .add(&code, &[&code], &[&shown], fields, line.line);
            self.board.elements[made].own.pending = true;
            made
        };
        if !tail.stereotypes.is_empty() {
            let boxed = &mut self.board.elements[element];
            if boxed.fields.contains_key("uml") {
                let known = boxed
                    .uml()
                    .entry("stereotypes")
                    .or_insert_with(|| json!([]));
                if let Some(known) = known.as_array_mut() {
                    known.extend(tail.stereotypes.into_iter().map(Value::from));
                }
            } else {
                boxed.own.given.extend(tail.stereotypes);
            }
        }
        self.colour(element, tail.colour.as_deref(), line.line);
        Ok(at)
    }

    /// Reads the thing that starts at a line; the index of the line after it.
    fn step(&mut self, mut at: usize) -> Result<usize, Halt> {
        let mut line = self.lines[at].clone();
        // A name in quotes may run over lines: `usecase UC1 as "Bake the` and `bread at night"`.
        let mut open = quotes(&line.text);
        if open % 2 == 1 && declaration(&line.text).is_some() {
            let mut joined = line.text.clone();
            let mut next = at + 1;
            while next < self.lines.len() && open % 2 == 1 {
                open += quotes(&self.lines[next].text);
                joined.push(' ');
                joined.push_str(&self.lines[next].text);
                next += 1;
            }
            if open.is_multiple_of(2) {
                line.text = joined;
                at = next - 1;
            }
        }
        // As in the reference, whose joined line is a note only where its last one is.
        if let Some((note, next)) = read_note(self.lines, at)? {
            let target = match note.targets.as_slice() {
                [one] if !note.on_link => Some(self.ensure(one, note.line)),
                _ => None,
            };
            let inside = match target {
                Some(target) => self.board.elements[target]
                    .text("inside")
                    .map(str::to_owned),
                None => self.here(),
            };
            let on =
                target.filter(|at| self.board.elements[*at].text("shape") != Some("stickyNote"));
            let of = NoteOf {
                alias: note.alias.as_deref(),
                colour: note.colour.as_deref(),
                attached_to: on.map(|at| self.board.id(at)),
                inside,
            };
            self.board.note(&note.text, note.line, of);
            return Ok(next);
        }
        let text = line.text.as_str();
        if text == "}" {
            return match self.open.pop() {
                Some(_) => Ok(at + 1),
                None => Err(Halt::at("Unexpected }", line.line)),
            };
        }
        // A line is read before the keywords: a thing may be named like one (`Stack --> [Till]`).
        if let Some(read) = links().read(text) {
            let from = self.ensure(&read.from, line.line);
            let to = self.ensure(&read.to, line.line);
            self.links.push(Joined {
                read,
                from,
                to,
                line: line.line,
            });
            return Ok(at + 1);
        }
        // A box with no name (`cloud {`) is named by its keyword.
        if let Some(unnamed) = pattern!(r"^([a-z]+)\s*\{$", "i").exec(text) {
            let word = unnamed.or(1).to_ascii_lowercase();
            if keyword_of(&word).is_some() {
                self.board.left.count(
                    "box without a name, named by its keyword",
                    "boxes without a name, named by their keyword",
                    line.line,
                );
                self.unnamed += 1;
                let rest = format!("\"{word}\" as $unnamed{} {{", self.unnamed);
                return Ok(self.declare(&word, &rest, &line, at)? + 1);
            }
        }
        let last = if let Some(declared) = declaration(text) {
            self.declare(declared.or(1), declared.or(2), &line, at)?
        } else if let Some(bracketed) =
            pattern!(r"^(\[[^\]]+\]|\((?!\))[^()]+\)|:[^:\s][^:]*:|\(\)\s*.+)(.*)$").exec(text)
        {
            let opens = bracketed.or(1);
            if opens.starts_with("()") {
                self.declare("()", trim(&text[2..]), &line, at)?
            } else {
                let form = match opens.as_bytes()[0] {
                    b'[' => "component",
                    b'(' => "usecase",
                    _ => "actor",
                };
                self.declare(form, text, &line, at)?
            }
        } else if pattern!(r#"^("[^"]+"|[\p{L}\p{N}_.$]+)\s*(?:as\s|<<|#)"#, "u").test(text) {
            self.declare_bare(&line, at)?
        } else {
            return Err(Halt::unread(WHAT, &line));
        };
        Ok(last + 1)
    }

    /// What a name made by a line is, as PlantUML says: an actor among use cases, an interface
    /// among components.
    fn settle(&mut self) {
        let has = |metaclasses: &[&str]| {
            let known = self.board.elements.iter().filter(|one| !one.own.pending);
            known
                .filter_map(|one| one.metaclass())
                .any(|metaclass| metaclasses.contains(&metaclass))
        };
        let use_cases = has(&["UseCase"]);
        let components = has(&["Component", "Port", "Interface"]);
        for at in 0..self.board.elements.len() {
            let element = &mut self.board.elements[at];
            if !std::mem::take(&mut element.own.pending) {
                continue;
            }
            let given = std::mem::take(&mut element.own.given);
            if !use_cases && !components {
                let line = element.line;
                if !given.is_empty() {
                    self.no_element(line, given.len());
                }
                continue;
            }
            let metaclass = if use_cases { "Actor" } else { "Interface" };
            let uml = Fields::default()
                .set("metaclass", metaclass)
                .maybe("stereotypes", (!given.is_empty()).then_some(given));
            if use_cases {
                element.set("kind", "person");
            } else {
                element.own.lollipop = true;
            }
            element.set("uml", uml.done());
        }
    }

    fn relate(&mut self, from: usize, to: usize, uml: Option<Value>, more: Fields) {
        let mut made = Fields::default()
            .set("from", self.board.id(from))
            .set("to", self.board.id(to));
        made.0.extend(more.0);
        let uml = uml.and_then(|uml| tidy_uml_connection(Some(&uml)));
        self.board.relationships.push(made.maybe("uml", uml).0);
    }

    fn undrawn(&mut self, line: usize, n: usize) {
        self.board.left.more(
            "line end Drillgram does not draw",
            "line ends Drillgram does not draw",
            line,
            n,
        );
    }

    /// `plain`: a line that is no UML line, from its tail to its arrow. One with no arrow, or with
    /// one at each end, is said; so is a mark that is not drawn.
    fn plain(&mut self, read: &Link, from: usize, to: usize, line: usize, more: Fields) {
        let back = matches!(read.head.as_str(), "<" | "<<");
        let ahead = matches!(read.tail.as_str(), ">" | ">>");
        if !back && !ahead {
            self.board.left.count(
                "line without an arrow head, drawn with one",
                "lines without arrow heads, drawn with one",
                line,
            );
        }
        if back && ahead {
            self.board.left.count(
                "line with arrow heads at both ends, drawn with one",
                "lines with arrow heads at both ends, drawn with one",
                line,
            );
        }
        let marks = [&read.head, &read.tail]
            .iter()
            .filter(|mark| !mark.is_empty() && !is_arrow(mark))
            .count();
        if marks > 0 {
            self.undrawn(line, marks);
        }
        let (from, to) = if back && !ahead {
            (to, from)
        } else {
            (from, to)
        };
        self.relate(from, to, None, more);
    }

    /// The marks at an end of an association, with the texts beside it.
    fn marks(&mut self, mark: &str, said: Option<&str>, line: usize) -> Map<String, Value> {
        let mut end = end_of(said);
        match mark {
            "" => {}
            "*" => {
                end.insert("aggregation".into(), "composite".into());
            }
            "o" => {
                end.insert("aggregation".into(), "shared".into());
            }
            "<" | ">" => {
                end.insert("navigable".into(), true.into());
            }
            "x" => {
                end.insert("navigable".into(), false.into());
            }
            _ => self.undrawn(line, 1),
        }
        end
    }

    /// Whether a line only says that a box provides or requires an interface, by a lollipop or a
    /// socket: then the box has its name, and the interface is offered.
    fn offered(&mut self, read: &Link, from: usize, to: usize) -> Option<usize> {
        let is_interface = |at| self.metaclass(at) == Some("Interface");
        let toward = is_interface(to);
        if toward == is_interface(from) {
            return None;
        }
        let (contract, owner) = if toward { (to, from) } else { (from, to) };
        let (head, tail) = (read.head.as_str(), read.tail.as_str());
        let socket = tail == "(" || head == ")";
        let arrow = if toward {
            tail == ">" && head.is_empty()
        } else {
            head == "<" && tail.is_empty()
        };
        let plain = head.is_empty() && tail.is_empty() && read.middle.is_empty() && !read.dotted;
        let offers = matches!(self.metaclass(owner), Some("Class" | "Component" | "Port"));
        let lollipop = self.board.elements[contract].own.lollipop;
        if !(offers && (socket || plain || (arrow && lollipop))) {
            return None;
        }
        let name = self.board.elements[contract].name().to_owned();
        let own = &mut self.board.elements[owner].own;
        if plain {
            own.provided.push(name);
        } else {
            own.required.push(name);
        }
        Some(contract)
    }

    /// A line between two boxes; the interface it only offers, if that is all it says.
    fn connect(&mut self, joined: &Joined) -> Option<usize> {
        let Joined {
            read,
            from,
            to,
            line,
        } = joined;
        let (from, to, line) = (*from, *to, *line);
        if read.style.hidden {
            self.board.left.count("hidden link", "hidden links", line);
            return None;
        }
        let is_note = |at: usize| self.board.elements[at].text("shape") == Some("stickyNote");
        if is_note(from) || is_note(to) {
            let (sticky, other) = if is_note(from) {
                (from, to)
            } else {
                (to, from)
            };
            if self.board.elements[sticky].text("attachedTo").is_none() && !is_note(other) {
                let other = self.board.id(other);
                self.board.elements[sticky].set("attachedTo", other);
            } else {
                self.relate(from, to, None, Fields::default().set("line", "dashed"));
            }
            return None;
        }
        let Label {
            keyword,
            label,
            technology,
        } = label_of(read.said.as_deref());
        let style = read.style.line;
        if read.style.bold {
            self.board.left.count("bold line", "bold lines", line);
        }
        if read.qualifiers > 0 {
            self.board.left.more(
                "qualifier of an association end",
                "qualifiers of association ends",
                line,
                read.qualifiers,
            );
        }
        let more = Fields::default()
            .maybe("technology", technology)
            .maybe("colour", read.style.colour);
        let words = label_with_keyword(keyword.as_deref(), label.as_deref());

        if keyword.is_none()
            && label.is_none()
            && let Some(contract) = self.offered(read, from, to)
        {
            return Some(contract);
        }
        let (head, tail) = (read.head.as_str(), read.tail.as_str());
        // A ball and socket: an assembly, from the one that requires to the one that provides.
        if read.middle.contains('0') && read.middle.contains(['(', ')']) {
            let (from, to) = if read.middle == "0)" {
                (to, from)
            } else {
                (from, to)
            };
            let uml = json!({ "metaclass": "Connector", "kind": "assembly" });
            self.relate(
                from,
                to,
                Some(uml),
                more.maybe("label", words).maybe("line", style),
            );
            return None;
        }
        if !read.middle.is_empty() {
            self.undrawn(line, 1);
        }
        let swap = tail.is_empty() && matches!(head, "<" | "<<" | "<|" | "^");
        let (source, target) = if swap { (to, from) } else { (from, to) };
        let use_cases = [source, target]
            .iter()
            .all(|at| self.metaclass(*at) == Some("UseCase"));
        // The words alone say it between two use cases: `(Pay) ..> (Check) : include`.
        let alone = (keyword.is_none() && read.dotted && use_cases)
            .then(|| {
                pattern!(r"^(include|extends?)\b\s*(.*)$", "i").exec(label.as_deref().unwrap_or(""))
            })
            .flatten();
        let word = keyword
            .as_deref()
            .or(alone.as_ref().map(|found| found.or(1)));
        let without_dashes = style.filter(|style| *style != "dashed");
        if let Some(mut uml) = word.and_then(|word| line_keyword(&lower(word))) {
            let mut said = alone
                .as_ref()
                .map_or(label.as_deref().unwrap_or(""), |found| trim(found.or(2)));
            if uml["metaclass"] == "Extend"
                && let Some(point) = pattern!(r"^\(([^)]*)\)\s*(.*)$").exec(said)
            {
                if !trim(point.or(1)).is_empty() {
                    uml["extensionPoint"] = trim(point.or(1)).into();
                }
                said = trim(point.or(2));
            }
            let more = more
                .maybe("label", (!said.is_empty()).then_some(said))
                .maybe("line", without_dashes);
            self.relate(source, target, Some(uml), more);
            return None;
        }
        let labelled = more.maybe("label", words);
        if matches!(head, "<|" | "^") || matches!(tail, "|>" | "^") {
            let metaclass = if read.dotted {
                "Realization"
            } else {
                "Generalization"
            };
            let uml = json!({ "metaclass": metaclass });
            self.relate(source, target, Some(uml), labelled.maybe("line", style));
            return None;
        }
        if read.dotted {
            if is_arrow(head) || is_arrow(tail) {
                let uml = json!({ "metaclass": "Dependency" });
                self.relate(
                    source,
                    target,
                    Some(uml),
                    labelled.maybe("line", without_dashes),
                );
            } else {
                let more = labelled.set("line", style.unwrap_or("dashed"));
                self.plain(read, from, to, line, more);
            }
            return None;
        }
        let styled = labelled.maybe("line", style);
        let (one, other) = (self.metaclass(from), self.metaclass(to));
        let (Some(one), Some(other)) = (one, other) else {
            self.plain(read, from, to, line, styled);
            return None;
        };
        if one == "Package" || other == "Package" {
            self.plain(read, from, to, line, styled);
            return None;
        }
        let is_node = |of| matches!(of, "Node" | "ExecutionEnvironment");
        let is_part = |of| matches!(of, "Port" | "Property");
        let metaclass = if is_node(one) && is_node(other) {
            "CommunicationPath"
        } else if is_part(one) || is_part(other) {
            "Connector"
        } else {
            "Association"
        };
        let mut end = |mark: &str, said: Option<&str>| {
            let end = if metaclass == "Association" {
                self.marks(mark, said, line)
            } else {
                end_of(said)
            };
            (!end.is_empty()).then_some(Value::Object(end))
        };
        let uml = Fields::default()
            .set("metaclass", metaclass)
            .maybe("source", end(head, read.from_end.as_deref()))
            .maybe("target", end(tail, read.to_end.as_deref()));
        self.relate(from, to, Some(uml.done()), styled);
        None
    }
}

fn is_arrow(mark: &str) -> bool {
    matches!(mark, "<" | "<<" | ">" | ">>")
}

fn links() -> &'static Links {
    static LINKS: OnceLock<Links> = OnceLock::new();
    LINKS.get_or_init(|| Links::new(END))
}

/// The notation of the diagram by what its boxes are.
fn notation_of(boxes: &[Value]) -> Option<&'static str> {
    let metaclasses: HashSet<&str> = boxes
        .iter()
        .filter_map(|one| one.get("uml")?.get("metaclass")?.as_str())
        .collect();
    let any = |names: &[&str]| names.iter().any(|name| metaclasses.contains(name));
    // Nodes around components are a component diagram's boxes; with artifacts, or alone, a deployment's.
    if any(&["UseCase"]) {
        Some("umlUseCase")
    } else if any(&["Artifact", "ExecutionEnvironment"]) || (any(&["Node"]) && !any(&["Component"]))
    {
        Some("umlDeployment")
    } else if any(&["Component", "Interface", "Port", "Property"]) {
        Some("umlComponent")
    } else if any(&["Actor"]) {
        Some("umlUseCase")
    } else if any(&["Package", "Class"]) {
        Some("umlPackage")
    } else {
        None
    }
}

/// `readDescriptionDiagram`.
pub(super) fn read(source: &Source) -> Result<Made, Halt> {
    let mut reader = Reader {
        board: Board::default(),
        lines: &source.lines,
        open: Vec::new(),
        links: Vec::new(),
        unnamed: 0,
    };
    let mut at = 0;
    while at < source.lines.len() {
        at = reader.step(at)?;
        no_deeper(reader.open.len())?;
    }
    if let Some((element, line)) = reader.open.first() {
        let name = reader.board.elements[*element].name();
        return Err(Halt::at(
            format!("The block of {name} is not closed with }}"),
            *line,
        ));
    }
    reader.settle();
    let mut offered = HashSet::new();
    for joined in std::mem::take(&mut reader.links) {
        offered.extend(reader.connect(&joined));
    }
    // A lollipop that is only a lollipop is no box: the interface is named on what provides or
    // requires it. One named on nothing and joined to nothing stays a box, or it would be lost.
    let mut board = reader.board;
    let lines = board.relationships.iter();
    let mut used: HashSet<String> = lines
        .flat_map(|line| [&line["from"], &line["to"]])
        .filter_map(|id| id.as_str().map(str::to_owned))
        .collect();
    for element in &board.elements {
        for key in ["attachedTo", "inside"] {
            used.extend(element.text(key).map(str::to_owned));
        }
    }
    let mut boxes = Vec::new();
    for (at, mut element) in std::mem::take(&mut board.elements).into_iter().enumerate() {
        if element.own.lollipop && offered.contains(&at) && !used.contains(element.id()) {
            continue;
        }
        if element.fields.contains_key("uml") {
            let own = std::mem::take(&mut element.own);
            let uml = element.uml();
            for (part, names) in [("provided", own.provided), ("required", own.required)] {
                if !names.is_empty() {
                    uml.insert(part.into(), names.into());
                }
            }
            if let Some(tidy) = tidy_uml_element(element.fields.get("uml")) {
                element.set("uml", tidy);
            }
        }
        boxes.push(Value::Object(element.fields));
    }
    let notation = notation_of(&boxes);
    let level = if notation == Some("umlDeployment") {
        "deployment"
    } else {
        "context"
    };
    let diagram = Fields::default()
        .set("level", level)
        .set("elements", boxes)
        .set("relationships", board.lines())
        .maybe("notation", notation);
    Ok((diagram.done(), board.left))
}
