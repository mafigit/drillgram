//! A state diagram of PlantUML's (`uml/plantumlReadState.ts`): states, composites with their
//! regions, pseudostates by `[*]`, `[H]` and by stereotypes, transitions, notes. A composite holds
//! the names of its states: `Oven.Cold` is the state Cold of Oven, and a bare name is looked for in
//! the composite it is written in, then in each around it, then at the top, then as any state so called.

use std::collections::HashMap;
use std::sync::OnceLock;

use serde_json::{Value, json};

use super::lines::{Line, Source, bare, breaks};
use super::links::{Link, Links};
use super::notes::{Note, read_note};
use super::parts::{Board, NoteOf, Open, fill_of, names_of, plain_text, read_name, read_tail};
use super::{DEEPEST, Halt, Made, no_deeper};
use crate::import::Fields;
use crate::import::mermaid::transition_of;
use crate::import::pattern::{give_up, pattern};
use crate::js::{lower, trim};
use crate::uml::uml_shape;
use crate::uml_data::{tidy_uml_connection, tidy_uml_element};

const WHAT: &str = "state diagram";

/// `END`: the ends a transition joins: `[*]`, a history, a name in quotes or of its own.
const END: &str = r#"\[\*\]|\[H\*?\]|"[^"]+"|[\p{L}\p{N}_.$]+(?:\[H\*?\])?"#;

/// `PSEUDOSTATE`: what a stereotype of a state says it is, beyond a state, as UML data.
fn pseudostate(word: &str) -> Option<Value> {
    let kind = match word {
        "choice" => "choice",
        "fork" => "fork",
        "join" => "join",
        "history" => "shallowHistory",
        "history*" => "deepHistory",
        "entrypoint" => "entryPoint",
        "exitpoint" => "exitPoint",
        "start" => "initial",
        "end" => return Some(json!({ "metaclass": "FinalState" })),
        "terminate" => "terminate",
        "constructor" | "__proto__" => {
            give_up("a stereotype named like what every object of JavaScript has");
            return None;
        }
        _ => return None,
    };
    Some(json!({ "metaclass": "Pseudostate", "kind": kind }))
}

/// What a state diagram finds out about a box on the way.
#[derive(Default)]
struct Told {
    /// Which region of the composite it stands in.
    region: Option<usize>,
    /// Its description, line by line.
    said: Vec<String>,
}

/// A composite state's block, or that of a box around states, with its region so far.
struct Composite {
    element: usize,
    line: usize,
    region: usize,
}

/// Where a state is put: the composite, and which of its regions.
type Place = Option<(String, usize)>;

struct Reader {
    board: Board<Told>,
    open: Vec<Composite>,
    /// How many regions each composite state has: more than one, they are named.
    regions: HashMap<String, usize>,
    /// The initial and final pseudostates of each region, and each composite's histories.
    made: HashMap<String, usize>,
    /// The first state made of each name, wherever it stands.
    first: HashMap<String, usize>,
    states_said: bool,
}

/// A code as a composite keeps it: the name itself at the top.
fn key(scope: Option<&str>, name: &str) -> String {
    scope.map_or_else(|| name.to_owned(), |scope| format!("{scope}\0{name}"))
}

/// A name with what it is qualified by (`Oven.Cold`), told apart at its last dot.
fn parted(code: &str) -> Option<(&str, &str)> {
    let (scope, name) = code.rsplit_once('.')?;
    (!scope.is_empty() && !name.is_empty()).then_some((scope, name))
}

impl Reader {
    fn here(&self) -> Option<usize> {
        self.open.last().map(|block| block.element)
    }

    fn placed(&self) -> Place {
        let block = self.open.last()?;
        Some((self.board.id(block.element), block.region))
    }

    fn put(&mut self, at: usize, place: Place) {
        if let Some((inside, region)) = place {
            self.board.elements[at].set("inside", inside);
            self.board.elements[at].own.region = Some(region);
        }
    }

    /// The state of a code that no composite qualifies.
    fn plain(&self, code: &str, declared: bool) -> Option<usize> {
        let mut scope = self.here();
        while let Some(at) = scope {
            let element = &self.board.elements[at];
            if let Some(found) = self.board.code(&key(Some(element.id()), code)) {
                return Some(found);
            }
            scope = element
                .text("inside")
                .and_then(|inside| self.board.by_id(inside));
        }
        self.board
            .code(code)
            .or_else(|| self.first.get(code).copied())
            .or_else(|| self.board.shown_by(code).filter(|_| !declared))
    }

    /// `find`: the state a code stands for, if it is made; a declaration finds it by its code only,
    /// a line by the name it shows too.
    fn find(&self, code: &str, declared: bool) -> Option<usize> {
        // The composites that may qualify it, `a.b` of `a.b.c` before `a`, asked from the first on.
        let mut names = Vec::new();
        let mut scope = code;
        while let Some((outer, name)) = parted(scope) {
            names.push((scope, name));
            scope = outer;
        }
        if names.len() > DEEPEST {
            give_up("a name of more parts than the core follows");
            return None;
        }
        let mut found = self.plain(scope, declared);
        for (code, name) in names.into_iter().rev() {
            found = match found {
                Some(scope) => self
                    .board
                    .code(&key(Some(self.board.elements[scope].id()), name)),
                None => self.plain(code, declared),
            };
        }
        found
    }

    /// `qualified`: the composite a name is qualified by, when it is known, and the name in it.
    fn qualified<'c>(&self, code: &'c str, declared: bool) -> Option<(usize, &'c str)> {
        let (scope, name) = parted(code)?;
        Some((self.find(scope, declared)?, name))
    }

    /// `display`: what a state shows: the name written, without the composite that qualifies it.
    fn display<'c>(&self, code: &str, shown: &'c str) -> &'c str {
        if shown != code {
            return shown;
        }
        self.qualified(shown, true).map_or(shown, |(_, name)| name)
    }

    /// `state`: the state of a code, made where it is new, in the composite that qualifies it or
    /// else the one it is written in.
    fn state(&mut self, code: &str, shown: &str, line: usize, declared: bool) -> usize {
        if let Some(known) = self.find(code, declared) {
            return known;
        }
        let of = self.qualified(code, declared);
        let name = of.map_or(code, |(_, name)| name);
        let place = match of {
            Some((scope, _)) if Some(scope) != self.here() => Some((self.board.id(scope), 1)),
            _ => self.placed(),
        };
        let showing = if shown == code { name } else { shown };
        let own = key(place.as_ref().map(|(inside, _)| inside.as_str()), name);
        let fields = Fields::default()
            .set("kind", "box")
            .set("name", showing)
            .set("uml", json!({ "metaclass": "State" }));
        let at = self.board.add(code, &[&own], &[showing], fields, line);
        self.first.entry(name.to_owned()).or_insert(at);
        self.put(at, place);
        at
    }

    /// `vertex`: a pseudostate made by the file's marks, one of each where it stands.
    fn vertex(&mut self, key: String, name: &str, uml: Value, line: usize, place: Place) -> usize {
        if let Some(known) = self.made.get(&key) {
            return *known;
        }
        let shape = uml_shape(Some(&uml));
        let fields = Fields::default()
            .set("kind", "box")
            .set("name", name)
            .set("uml", uml)
            .maybe("shape", shape);
        let at = self.board.add(name, &[], &[], fields, line);
        self.put(at, place);
        self.made.insert(key, at);
        at
    }

    fn history(&mut self, deep: bool, of: Option<usize>, line: usize) -> usize {
        let of = of.map(|of| self.board.id(of));
        let (mark, name, kind) = if deep {
            ("H*", "Deep history", "deepHistory")
        } else {
            ("H", "History", "shallowHistory")
        };
        let key = format!("{mark}:{}", of.as_deref().unwrap_or(""));
        let uml = json!({ "metaclass": "Pseudostate", "kind": kind });
        self.vertex(key, name, uml, line, of.map(|of| (of, 1)))
    }

    /// `end`: the state an end of a transition stands for: `[*]` the region's initial or final one.
    fn end(&mut self, written: &str, start: bool, line: usize) -> Result<usize, Halt> {
        // The histories of histories a note may name, `Busy[H][H*]`, from the last inwards.
        let mut histories = Vec::new();
        let mut written = written;
        let mut at = loop {
            if written == "[*]" {
                let place = self.placed();
                let region = place.as_ref().map_or_else(
                    || ":0".to_owned(),
                    |(inside, region)| format!("{inside}:{region}"),
                );
                break if start {
                    let uml = json!({ "metaclass": "Pseudostate", "kind": "initial" });
                    self.vertex(format!("initial:{region}"), "Initial", uml, line, place)
                } else {
                    let uml = json!({ "metaclass": "FinalState" });
                    self.vertex(format!("final:{region}"), "Final", uml, line, place)
                };
            }
            if matches!(written, "[H]" | "[H*]") {
                break self.history(written == "[H*]", self.here(), line);
            }
            let Some(of) = pattern!(r"^(.*)\[(H\*?)\]$").exec(written) else {
                let name = bare(written);
                break self.state(name, name, line, false);
            };
            histories.push(of.or(2) == "H*");
            written = of.or(1);
            if histories.len() > DEEPEST {
                return Err(Halt::Left(
                    "more histories of histories than the core follows".into(),
                ));
            }
        };
        for deep in histories.into_iter().rev() {
            at = self.history(deep, Some(at), line);
        }
        Ok(at)
    }

    fn describe(&mut self, at: usize, said: &str) {
        if !said.is_empty() {
            self.board.elements[at].own.said.push(breaks(said, "\n"));
        }
    }

    fn declare(&mut self, rest: &str, line: &Line) -> Result<(), Halt> {
        let refuse = || Halt::unread(WHAT, line);
        let name = read_name(rest).ok_or_else(refuse)?;
        let tail = read_tail(name.rest);
        if !tail.rest.is_empty() || tail.open == Some(Open::Bracket) || tail.inline.is_some() {
            return Err(refuse());
        }
        let (shown, code) = names_of(&name, tail.alias.as_ref());
        let at = self.state(&code, &shown, line.line, true);
        let showing = self.display(&code, &shown).to_owned();
        if self.board.elements[at].name() != showing {
            self.board.show(&showing, at);
        }
        let element = &mut self.board.elements[at];
        element.set("name", showing);
        let mut stereotypes = Vec::new();
        for stereotype in tail.stereotypes {
            match pseudostate(&lower(&stereotype)) {
                Some(uml) => element.set("uml", uml),
                None => stereotypes.push(stereotype),
            }
        }
        if !stereotypes.is_empty() {
            element
                .uml()
                .insert("stereotypes".into(), stereotypes.into());
        }
        if let Some(shape) = uml_shape(element.fields.get("uml")) {
            element.set("shape", shape);
        }
        let (fill, styled) = fill_of(tail.colour.as_deref());
        if let Some(fill) = fill {
            element.set("fill", fill);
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
        self.describe(at, tail.said.as_deref().unwrap_or(""));
        if tail.open == Some(Open::Brace) {
            self.open.push(Composite {
                element: at,
                line: line.line,
                region: 1,
            });
            self.regions.entry(self.board.id(at)).or_insert(1);
        }
        Ok(())
    }

    /// A frame, a package or the like around states: a box that holds them, no state.
    fn group(&mut self, keyword: &str, rest: &str, line: &Line) -> Result<(), Halt> {
        let refuse = || Halt::unread(WHAT, line);
        let name = read_name(rest).ok_or_else(refuse)?;
        let tail = read_tail(name.rest);
        if !tail.rest.is_empty() || tail.open.is_some() {
            return Err(refuse());
        }
        let (shown, code) = names_of(&name, tail.alias.as_ref());
        let shape = match keyword.to_ascii_lowercase().as_str() {
            "package" | "folder" => Some("folder"),
            "node" => Some("cube"),
            "cloud" => Some("cloud"),
            "database" => Some("cylinder"),
            _ => None,
        };
        let fields = Fields::default()
            .set("kind", "box")
            .set("name", shown.as_str())
            .maybe("shape", shape);
        let at = self
            .board
            .add(&code, &[&code], &[&shown], fields, line.line);
        self.put(at, self.placed());
        if let (Some(fill), _) = fill_of(tail.colour.as_deref()) {
            self.board.elements[at].set("fill", fill);
        }
        if !tail.stereotypes.is_empty() {
            self.board.left.more(
                "stereotype of a box that is no UML element",
                "stereotypes of boxes that are no UML element",
                line.line,
                tail.stereotypes.len(),
            );
        }
        self.open.push(Composite {
            element: at,
            line: line.line,
            region: 1,
        });
        Ok(())
    }

    fn transition(&mut self, read: &Link, line: &Line) -> Result<(), Halt> {
        let back = read.head == "<";
        let ends = if back {
            (&read.to, &read.from)
        } else {
            (&read.from, &read.to)
        };
        if read.style.hidden {
            // A hidden line only helps the layout; the states it joins are made all the same.
            self.end(ends.0, true, line.line)?;
            self.end(ends.1, false, line.line)?;
            self.board
                .left
                .count("hidden link", "hidden links", line.line);
            return Ok(());
        }
        if read.style.bold {
            self.board.left.count("bold line", "bold lines", line.line);
        }
        let ahead = read.tail == ">";
        if read.qualifiers > 0
            || !read.middle.is_empty()
            || !(back || read.head.is_empty())
            || !(ahead || read.tail.is_empty())
            || (back && ahead)
        {
            return Err(Halt::unread(WHAT, line));
        }
        let from = self.end(ends.0, true, line.line)?;
        let to = self.end(ends.1, false, line.line)?;
        // The markup comes off first: `//morning//` is a trigger in italics, no effect after a slash.
        let label = read.said.as_deref().map(|said| {
            let plain = plain_text(said, false);
            if plain.is_empty() {
                trim(said).to_owned()
            } else {
                plain
            }
        });
        let label = label.filter(|label| !label.is_empty());
        let uml = tidy_uml_connection(Some(&transition_of(label.as_deref())));
        let style = read.style.line.or(read.dotted.then_some("dashed"));
        let made = Fields::default()
            .set("from", self.board.id(from))
            .set("to", self.board.id(to))
            .maybe("label", label)
            .maybe("colour", read.style.colour)
            .maybe("line", style)
            .maybe("uml", uml);
        self.board.relationships.push(made.0);
        Ok(())
    }

    fn note(&mut self, note: &Note) -> Result<(), Halt> {
        let target = match note.targets.as_slice() {
            [one] if !note.on_link => Some(self.end(one, false, note.line)?),
            _ => None,
        };
        let inside = match target {
            Some(target) => self.board.elements[target]
                .text("inside")
                .map(str::to_owned),
            None => self.here().map(|at| self.board.id(at)),
        };
        let on = target.filter(|at| self.board.elements[*at].text("shape") != Some("stickyNote"));
        let of = NoteOf {
            alias: note.alias.as_deref(),
            colour: note.colour.as_deref(),
            attached_to: on.map(|at| self.board.id(at)),
            inside,
        };
        self.board.note(&note.text, note.line, of);
        Ok(())
    }

    /// A line that is no note.
    fn line(&mut self, line: &Line) -> Result<(), Halt> {
        let text = line.text.as_str();
        if text == "}" {
            return match self.open.pop() {
                Some(_) => Ok(()),
                None => Err(Halt::at("Unexpected }", line.line)),
            };
        }
        if pattern!(r"^(-{2,}|\|{2,})$").test(text) {
            let block = self
                .open
                .last_mut()
                .ok_or_else(|| Halt::unread(WHAT, line))?;
            block.region += 1;
            let region = block.region;
            let known = self
                .regions
                .entry(self.board.id(block.element))
                .or_insert(1);
            *known = region.max(*known);
            return Ok(());
        }
        if self.states_said
            && let Some(group) = pattern!(
                r"^(frame|rectangle|card|package|folder|node|cloud|database)\s+(.*?)\s*\{$",
                "i"
            )
            .exec(text)
        {
            return self.group(group.or(1), group.or(2), line);
        }
        // A line is read before the keyword: a state may be named like it (`State --> Open`).
        if let Some(read) = links().read(text) {
            return self.transition(&read, line);
        }
        if let Some(declared) = pattern!(r"^state\s+(.*)$", "i").exec(text) {
            return self.declare(declared.or(1), line);
        }
        let Some(described) =
            pattern!(r#"^("[^"]+"|[\p{L}\p{N}_.$]+)\s*:\s*(.*)$"#, "u").exec(text)
        else {
            return Err(Halt::unread(WHAT, line));
        };
        let name = bare(described.or(1));
        let at = self.state(name, name, line.line, false);
        self.describe(at, trim(described.or(2)));
        Ok(())
    }
}

fn links() -> &'static Links {
    static LINKS: OnceLock<Links> = OnceLock::new();
    LINKS.get_or_init(|| Links::new(END))
}

/// `readStateDiagram`.
pub(super) fn read(source: &Source) -> Result<Made, Halt> {
    let lines = &source.lines;
    // Only where the text says a state is a frame around them one of a state diagram.
    let says_state =
        |line: &Line| pattern!(r"^state\s", "i").test(&line.text) || line.text.contains("[*]");
    let mut reader = Reader {
        board: Board::default(),
        open: Vec::new(),
        regions: HashMap::new(),
        made: HashMap::new(),
        first: HashMap::new(),
        states_said: lines.iter().any(says_state),
    };
    let mut at = 0;
    while let Some(line) = lines.get(at) {
        if let Some((note, next)) = read_note(lines, at)? {
            reader.note(&note)?;
            at = next;
        } else {
            reader.line(line)?;
            no_deeper(reader.open.len())?;
            at += 1;
        }
    }
    let Reader {
        mut board,
        open,
        regions,
        ..
    } = reader;
    if let Some(unclosed) = open.first() {
        let name = board.elements[unclosed.element].name();
        return Err(Halt::at(
            format!("The state {name} is not closed with }}"),
            unclosed.line,
        ));
    }
    for element in &mut board.elements {
        let own = std::mem::take(&mut element.own);
        if !own.said.is_empty() {
            element.set("description", own.said.join("\n"));
        }
        let named = element
            .text("inside")
            .is_some_and(|inside| regions.get(inside).is_some_and(|many| *many > 1));
        if named {
            element.set("region", format!("Region {}", own.region.unwrap_or(1)));
        }
        if let Some(uml) = tidy_uml_element(element.fields.get("uml")) {
            element.set("uml", uml);
        }
    }
    let diagram = Fields::default()
        .set("level", "context")
        .set("elements", board.boxes())
        .set("relationships", board.lines())
        .set("notation", "umlState");
    Ok((diagram.done(), board.left))
}
