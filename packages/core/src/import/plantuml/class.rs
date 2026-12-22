//! A class diagram of PlantUML's (`uml/plantumlReadClass.ts`), with its objects and packages: a
//! classifier by its keyword with its members, an object or a map with its slots, a package around
//! what it holds, a line by its ends and its keyword, a lollipop as an interface its class
//! provides, a note stuck on what it is beside, one in braces as an OCL constraint.

use std::sync::OnceLock;

use indexmap::IndexSet;
use serde_json::{Map, Value, json};

use super::lines::{Line, Source, Tally, bare};
use super::links::{CLASS_END, Link, Links, entity_mark, label_with_keyword, line_keyword};
use super::notes::{Note, read_note};
use super::parts::{
    Board, Form, Label, NoteOf, Open, Tail, end_of, fill_of, label_of, names_of, read_name,
    read_tail,
};
use super::{Halt, Made, no_deeper};
use crate::constraint::constraint_name;
use crate::display::notation::classifier_keyword;
use crate::import::Fields;
use crate::import::members::{
    is_operation_text, modifiers_left_out, parse_attribute, parse_operation,
};
use crate::import::pattern::{Pattern, give_up, pattern};
use crate::js::{collapse_spaces, trim};
use crate::scene::key::UML_CLASSIFIERS;
use crate::uml_data::{tidy_slot, tidy_uml_connection, tidy_uml_element};

/// The kinds of diagram the refusals name.
const KIND: &str = "class diagram";
const OBJECT_KIND: &str = "object diagram";

/// A member of a classifier as written, with where it stands.
struct Member {
    text: String,
    line: usize,
    after_separator: bool,
}

/// What a class diagram finds out about a box on the way.
#[derive(Default)]
struct Found {
    members: Vec<Member>,
    /// The names of the interfaces it provides, by its lollipops.
    provided: Vec<String>,
    /// A `map`: its members are entries.
    mapped: bool,
}

/// What an open block is.
#[derive(Clone, Copy, PartialEq)]
enum What {
    Package,
    Together,
    /// A classifier's or an object's body.
    Body,
    Json,
}

struct Block {
    what: What,
    element: Option<usize>,
    line: usize,
    after_separator: bool,
    /// The braces open in a JSON object.
    braces: i64,
    /// The package the lines in it stand in.
    holder: Option<usize>,
}

/// `KEYWORDS`: what each keyword declares.
enum Declared {
    Shape(&'static str),
    Metaclass {
        metaclass: &'static str,
        is_abstract: bool,
        stereotype: Option<&'static str>,
    },
}

fn declared(keyword: &str) -> Declared {
    let keyword = collapse_spaces(&keyword.to_ascii_lowercase());
    let of = |metaclass, stereotype| Declared::Metaclass {
        metaclass,
        is_abstract: false,
        stereotype,
    };
    match keyword.as_str() {
        "circle" => Declared::Shape("circle"),
        "diamond" => Declared::Shape("diamond"),
        "abstract class" | "abstract" => Declared::Metaclass {
            metaclass: "Class",
            is_abstract: true,
            stereotype: None,
        },
        "interface" => of("Interface", None),
        "enum" => of("Enumeration", None),
        "annotation" => of("Class", Some("annotation")),
        "entity" => of("Class", Some("entity")),
        "exception" => of("Class", Some("exception")),
        "struct" => of("Class", Some("struct")),
        "record" => of("Class", Some("record")),
        "dataclass" => of("Class", Some("dataclass")),
        "protocol" => of("Interface", Some("protocol")),
        "metaclass" => of("Metaclass", None),
        "stereotype" => of("Stereotype", None),
        _ => of("Class", None),
    }
}

/// `METACLASS_STEREOTYPE`: a keyword in a stereotype that says the metaclass.
fn metaclass_stereotype(word: &str) -> Option<&'static str> {
    Some(match word {
        "datatype" => "DataType",
        "interface" => "Interface",
        "enumeration" | "enum" => "Enumeration",
        "constructor" | "__proto__" => {
            give_up("a stereotype named like what every object of JavaScript has");
            return None;
        }
        _ => return None,
    })
}

/// `PACKAGE_STYLE`: how a package's stereotype may say how to draw it.
fn package_style(word: &str) -> Option<&'static str> {
    Some(match word {
        "folder" | "rectangle" | "frame" => "folder",
        "node" => "cube",
        "cloud" => "cloud",
        "database" => "cylinder",
        "constructor" | "__proto__" => {
            give_up("a stereotype named like what every object of JavaScript has");
            return None;
        }
        _ => return None,
    })
}

/// `javaOperation`: an operation written as Java writes it, its return type first.
fn java_operation(text: &str) -> Option<Value> {
    let java = pattern!(
        r"^((?:\{[^}]*\}\s*)*)([+\-#~]?)\s*([\p{L}\p{N}_$.<>[\],?\s]+?)\s+([\p{L}_$][\p{L}\p{N}_$]*)\s*(\(.*\))\s*(\{[^}]*\})?$",
        "u"
    )
    .exec(text)?;
    let said = format!(
        "{}{}{}{} : {} {}",
        java.or(1),
        java.or(2),
        java.or(4),
        java.or(5),
        trim(java.or(3)),
        java.or(6)
    );
    parse_operation(trim(&said), true)
}

/// Counts the modifiers of a member that UML data has no place for: all but the one `kept`.
fn modifiers(text: &str, kept: &str, line: usize, left: &mut Tally) {
    let out = modifiers_left_out(text, kept);
    if out > 0 {
        left.more("modifier of a member", "modifiers of members", line, out);
    }
}

/// `featuresOf`: the members of a classifier, read UML's way first, then Java's, into its UML data.
fn features_of(
    metaclass: &str,
    members: Vec<Member>,
    uml: &mut Map<String, Value>,
    left: &mut Tally,
) {
    let mut attributes = Vec::new();
    let mut operations = Vec::new();
    let mut literals = Vec::new();
    let mut slots = Vec::new();
    for member in members {
        let line = member.line;
        let forced = pattern!(r"\{(field|method)\}\s*", "i");
        let is_method = forced
            .exec(&member.text)
            .map(|found| found.or(1).eq_ignore_ascii_case("method"));
        let mut text = forced.replace(&member.text, |_| String::new());
        if metaclass != "InstanceSpecification" {
            // An entity's `* id` marks an attribute that must have a value; a stereotype before or
            // after a member has no place in UML's data of a feature. Both are counted.
            if let Some(mandatory) = pattern!(r"^\*\s*(?=[^\s*])").exec(&text) {
                text = text[mandatory.end()..].to_owned();
                left.count(
                    "mark of a mandatory attribute",
                    "marks of mandatory attributes",
                    line,
                );
            }
            while let Some(found) =
                pattern!(r"^(?:<<[^<>]*>>|«[^«»]*»)\s*|\s*(?:<<[^<>]*>>|«[^«»]*»)$")
                    .exec(&text)
                    .filter(|found| trim(found.whole()) != trim(&text))
            {
                let without = format!("{}{}", &text[..found.start()], &text[found.end()..]);
                text = trim(&without).to_owned();
                left.count("stereotype of a member", "stereotypes of members", line);
            }
        }
        // `+{abstract} name()`: the mark goes before the sign, where UML's text has it.
        let text = pattern!(r"^([+\-#~])\s*(\{(?:static|abstract|classifier)\})\s*", "i")
            .replace(&text, |found| format!("{} {}", found.or(2), found.or(1)));
        let text = trim(&text);
        if metaclass == "InstanceSpecification" {
            // `parseSlot`: `total = 42`, or its feature alone.
            slots.extend(tidy_slot(&match text.split_once('=') {
                None => json!({ "feature": text }),
                Some((feature, value)) => json!({ "feature": feature, "value": value }),
            }));
            continue;
        }
        if metaclass == "Enumeration"
            && is_method.is_none()
            && !member.after_separator
            && pattern!(r"^[\p{L}_$][\p{L}\p{N}_$]*(\s*\(.*\))?\s*[,;]?$", "u").test(text)
        {
            let literal = pattern!(r"\s*[,;]$").replace(text, |_| String::new());
            literals.push(Value::from(literal));
            continue;
        }
        if is_method.unwrap_or_else(|| is_operation_text(text)) {
            let operation = parse_operation(text, false)
                .or_else(|| java_operation(text))
                .or_else(|| parse_operation(text, true));
            if operation.is_some() {
                modifiers(text, "query", line, left);
            }
            operations.push(operation.unwrap_or_else(|| json!({ "name": text })));
        } else {
            let attribute = parse_attribute(text, false).or_else(|| parse_attribute(text, true));
            if attribute.is_some() {
                modifiers(text, "readOnly", line, left);
            }
            attributes.push(attribute.unwrap_or_else(|| json!({ "name": text })));
        }
    }
    uml.insert("attributes".into(), attributes.into());
    uml.insert("operations".into(), operations.into());
    uml.insert("literals".into(), literals.into());
    uml.insert("slots".into(), slots.into());
}

/// A code as a package keeps it: the name itself at the top.
fn key(scope: Option<&str>, name: &str) -> String {
    scope.map_or_else(|| name.to_owned(), |scope| format!("{scope}\0{name}"))
}

/// Where a box a line names is put: its name, and the package it stands in.
struct Placed {
    name: String,
    inside: Option<String>,
}

struct Reader {
    board: Board<Found>,
    open: Vec<Block>,
    separator: Option<String>,
}

impl Reader {
    /// The package the lines stand in.
    fn holder(&self) -> Option<usize> {
        self.open.last().and_then(|block| block.holder)
    }

    fn here(&self) -> Option<String> {
        self.holder().map(|at| self.board.id(at))
    }

    fn open(&mut self, what: What, element: Option<usize>, line: usize) {
        self.open.push(Block {
            what,
            element,
            line,
            after_separator: false,
            braces: 1,
            holder: if what == What::Package {
                element
            } else {
                self.holder()
            },
        });
    }

    fn metaclass(&self, at: usize) -> Option<&str> {
        self.board.elements[at].metaclass()
    }

    /// `lookup`: the box a name of a line stands for, from the package the line stands in.
    fn lookup(&self, name: &str) -> Option<usize> {
        let mut scope = self.holder();
        while let Some(at) = scope {
            let element = &self.board.elements[at];
            if let Some(found) = self.board.code(&key(Some(element.id()), name)) {
                return Some(found);
            }
            scope = element
                .text("inside")
                .and_then(|inside| self.board.by_id(inside));
        }
        self.board.find(name)
    }

    /// `packagesOf`: a package for each part of a dotted name before its last, nested.
    fn packages_of(&mut self, name: &str, line: usize) -> Result<Placed, Halt> {
        let here = self.here();
        let separator = self.separator.clone().filter(|said| !said.is_empty());
        let parts: Vec<&str> = match &separator {
            Some(separator) => name.split(separator.as_str()).collect(),
            None => vec![name],
        };
        let last = parts.len() - 1;
        if last == 0 || parts.contains(&"") {
            return Ok(Placed {
                name: name.to_owned(),
                inside: here,
            });
        }
        no_deeper(parts.len())?;
        let mut inside = here.clone();
        let mut end = 0;
        for part in &parts[..last] {
            end += part.len();
            let path = &name[..end];
            end += separator.as_deref().map_or(0, str::len);
            let (own, by_path) = (key(inside.as_deref(), part), key(here.as_deref(), path));
            let known = self.board.code(&own).or_else(|| self.board.code(&by_path));
            let at = known.unwrap_or_else(|| {
                let fields = Fields::default()
                    .set("kind", "box")
                    .set("name", *part)
                    .set("shape", "folder")
                    .set("uml", json!({ "metaclass": "Package" }))
                    .maybe("inside", inside.take());
                self.board
                    .add(path, &[&own, &by_path], &[path], fields, line)
            });
            inside = Some(self.board.id(at));
        }
        Ok(Placed {
            name: parts[last].to_owned(),
            inside,
        })
    }

    /// `ensure`: the box a name stands for, made as a class where it is new.
    fn ensure(&mut self, name: &str, line: usize) -> Result<usize, Halt> {
        if let Some(known) = self.lookup(name) {
            return Ok(known);
        }
        let Placed { name: own, inside } = self.packages_of(name, line)?;
        let codes = [
            key(self.here().as_deref(), name),
            key(inside.as_deref(), &own),
        ];
        let fields = Fields::default()
            .set("kind", "box")
            .set("name", own.as_str())
            .maybe("inside", inside)
            .set("uml", json!({ "metaclass": "Class" }));
        let codes = [codes[0].as_str(), codes[1].as_str()];
        Ok(self.board.add(name, &codes, &[name, &own], fields, line))
    }

    /// What a declaration's colour and spots say, set on its box or counted.
    fn dress(&mut self, at: usize, tail: &Tail, line: usize) {
        let (fill, styled) = fill_of(tail.colour.as_deref());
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

    fn declare(&mut self, keyword: &str, rest: &str, line: &Line) -> Result<(), Halt> {
        let refuse = || Halt::unread(KIND, line);
        let name = read_name(rest).ok_or_else(refuse)?;
        let tail = read_tail(name.rest);
        if !tail.rest.is_empty() || tail.open == Some(Open::Bracket) {
            return Err(refuse());
        }
        let (shown, code) = names_of(&name, tail.alias.as_ref());
        // A generic class is referred to by its name without its parameters too.
        let mut codes = vec![code.clone()];
        if pattern!(r"^[^<]+<.*>$").test(&code) {
            codes.push(pattern!(r"<.*$").replace(&code, |_| String::new()));
        }
        let here = self.here();
        let keys: Vec<String> = codes.iter().map(|one| key(here.as_deref(), one)).collect();
        let at = if let Some(at) = keys.iter().find_map(|one| self.board.code(one)) {
            for one in &keys {
                self.board.alias(one, at);
            }
            if tail.alias.is_some() {
                self.board.elements[at].set("name", shown.as_str());
                self.board.show(&shown, at);
            }
            at
        } else {
            let placed = if name.form == Form::Plain && tail.alias.is_none() {
                self.packages_of(&shown, line.line)?
            } else {
                Placed {
                    name: shown.clone(),
                    inside: here,
                }
            };
            let own = (placed.name != shown).then(|| key(placed.inside.as_deref(), &placed.name));
            let all: Vec<&str> = keys.iter().chain(&own).map(String::as_str).collect();
            let mut names = vec![shown.as_str(), placed.name.as_str()];
            names.extend(codes.iter().map(String::as_str));
            let fields = Fields::default()
                .set("kind", "box")
                .set("name", placed.name.as_str())
                .maybe("inside", placed.inside);
            self.board.add(&code, &all, &names, fields, line.line)
        };
        match declared(keyword) {
            Declared::Shape(shape) => {
                self.board.elements[at].set("shape", shape);
                self.board.elements[at].unset("uml");
            }
            Declared::Metaclass {
                mut metaclass,
                mut is_abstract,
                stereotype,
            } => {
                let mut stereotypes: Vec<&str> = stereotype.into_iter().collect();
                for stereotype in &tail.stereotypes {
                    let word = crate::js::lower(stereotype);
                    if classifier_keyword(Some(metaclass))
                        .is_some_and(|keyword| crate::js::lower(keyword) == word)
                    {
                        continue;
                    }
                    if metaclass == "Class"
                        && let Some(said) = metaclass_stereotype(&word)
                    {
                        metaclass = said;
                    } else if word == "abstract" {
                        is_abstract = true;
                    } else {
                        stereotypes.push(stereotype);
                    }
                }
                let uml = Fields::default()
                    .set("metaclass", metaclass)
                    .maybe("isAbstract", is_abstract.then_some(true))
                    .maybe(
                        "stereotypes",
                        (!stereotypes.is_empty()).then_some(stereotypes),
                    );
                self.board.elements[at].set("uml", uml.done());
            }
        }
        self.dress(at, &tail, line.line);
        if tail.spots > 0 {
            self.board
                .left
                .more("stereotype spot", "stereotype spots", line.line, tail.spots);
        }
        for (names, metaclass) in [
            (&tail.extends, "Generalization"),
            (&tail.implements, "Realization"),
        ] {
            for name in names {
                let to = self.ensure(name, line.line)?;
                let uml = json!({ "metaclass": metaclass });
                self.relate(at, to, Some(uml), Fields::default());
            }
        }
        if tail.open == Some(Open::Brace) {
            self.open(What::Body, Some(at), line.line);
        }
        // A body on the line of its declaration: literals between commas, else members between semicolons.
        if let Some(inline) = &tail.inline {
            let parts = if self.metaclass(at) == Some("Enumeration") {
                pattern!(r"\s*,\s*").split(inline)
            } else {
                pattern!(r"\s*;\s*").split(inline)
            };
            for part in parts.into_iter().filter(|part| !part.is_empty()) {
                self.member(at, part, line.line, false);
            }
        }
        Ok(())
    }

    /// `relate`: a line from a box to a box, with what `more` says of it, and its UML data.
    fn relate(&mut self, from: usize, to: usize, uml: Option<Value>, more: Fields) {
        let mut made = Fields::default()
            .set("from", self.board.id(from))
            .set("to", self.board.id(to));
        made.0.extend(more.0);
        let uml = uml.and_then(|uml| tidy_uml_connection(Some(&uml)));
        self.board.relationships.push(made.maybe("uml", uml).0);
    }

    fn declare_object(&mut self, keyword: &str, rest: &str, line: &Line) -> Result<(), Halt> {
        let refuse = || Halt::unread(OBJECT_KIND, line);
        let name = read_name(rest).ok_or_else(refuse)?;
        let tail = read_tail(name.rest);
        if !tail.rest.is_empty() || tail.open == Some(Open::Bracket) {
            return Err(refuse());
        }
        let (shown, code) = names_of(&name, tail.alias.as_ref());
        let titled = pattern!(r"^(.*?)\s*:\s*(.+)$").exec(&shown);
        let own = titled
            .as_ref()
            .map(|titled| trim(titled.or(1)))
            .filter(|own| !own.is_empty())
            .unwrap_or(&shown);
        let here = self.here();
        let codes = if tail.alias.is_some() {
            vec![code.as_str()]
        } else {
            vec![own, &code]
        };
        let keys: Vec<String> = codes.iter().map(|one| key(here.as_deref(), one)).collect();
        let at = if let Some(at) = keys.iter().find_map(|one| self.board.code(one)) {
            self.board.elements[at].set("name", own);
            at
        } else {
            let keys: Vec<&str> = keys.iter().map(String::as_str).collect();
            let mut names = vec![own];
            names.extend(&codes);
            let fields = Fields::default()
                .set("kind", "box")
                .set("name", own)
                .maybe("inside", here);
            self.board.add(codes[0], &keys, &names, fields, line.line)
        };
        let stereotypes = (!tail.stereotypes.is_empty()).then(|| tail.stereotypes.clone());
        let uml = Fields::default()
            .set("metaclass", "InstanceSpecification")
            .maybe(
                "classifier",
                titled.as_ref().map(|titled| trim(titled.or(2))),
            )
            .maybe("stereotypes", stereotypes);
        self.board.elements[at].set("uml", uml.done());
        self.dress(at, &tail, line.line);
        let mapped = keyword.eq_ignore_ascii_case("map");
        if tail.open == Some(Open::Brace) {
            self.board.elements[at].own.mapped = mapped;
            self.open(What::Body, Some(at), line.line);
        }
        if let Some(inline) = &tail.inline {
            self.board.elements[at].own.mapped = mapped;
            let parts = pattern!(r"\s*;\s*").split(inline).into_iter();
            for part in parts.filter(|part| !part.is_empty()) {
                self.member(at, part, line.line, false);
            }
        }
        Ok(())
    }

    fn declare_package(&mut self, rest: &str, line: &Line) -> Result<(), Halt> {
        let refuse = || Halt::unread(KIND, line);
        let name = read_name(rest).ok_or_else(refuse)?;
        let tail = read_tail(name.rest);
        if !tail.rest.is_empty() || tail.open == Some(Open::Bracket) || tail.inline.is_some() {
            return Err(refuse());
        }
        let (shown, code) = names_of(&name, tail.alias.as_ref());
        let mut shape = "folder";
        let mut stereotypes: Vec<&str> = Vec::new();
        for stereotype in &tail.stereotypes {
            match package_style(&crate::js::lower(stereotype)) {
                Some(style) => shape = style,
                None => stereotypes.push(stereotype),
            }
        }
        let here = self.here();
        let own = key(here.as_deref(), &code);
        let at = if let Some(known) = self.board.code(&own) {
            known
        } else {
            let placed = if name.form == Form::Plain && tail.alias.is_none() {
                self.packages_of(&shown, line.line)?
            } else {
                Placed {
                    name: shown.clone(),
                    inside: here,
                }
            };
            let last = (placed.name != shown).then(|| key(placed.inside.as_deref(), &placed.name));
            let known = last.as_ref().and_then(|last| self.board.code(last));
            known.unwrap_or_else(|| {
                let codes: Vec<&str> = std::iter::once(&own)
                    .chain(&last)
                    .map(String::as_str)
                    .collect();
                let fields = Fields::default()
                    .set("kind", "box")
                    .set("name", placed.name.as_str())
                    .maybe("inside", placed.inside.clone());
                let names = [shown.as_str(), &placed.name, &code];
                self.board.add(&code, &codes, &names, fields, line.line)
            })
        };
        let uml = Fields::default().set("metaclass", "Package").maybe(
            "stereotypes",
            (!stereotypes.is_empty()).then_some(stereotypes),
        );
        self.board.elements[at].set("shape", shape);
        self.board.elements[at].set("uml", uml.done());
        self.dress(at, &tail, line.line);
        if tail.open == Some(Open::Brace) {
            self.open(What::Package, Some(at), line.line);
        }
        Ok(())
    }

    fn member(&mut self, at: usize, text: &str, line: usize, after_separator: bool) {
        let own = &mut self.board.elements[at].own;
        let entry = own
            .mapped
            .then(|| pattern!(r"^(.*?)\s*(?:=>|\*-+>)\s*(.*)$").exec(text))
            .flatten()
            .map(|entry| format!("{} = {}", trim(entry.or(1)), trim(entry.or(2))));
        own.members.push(Member {
            text: entry.unwrap_or_else(|| text.to_owned()),
            line,
            after_separator,
        });
    }

    /// The name at an end of a line, and whether it names a member of it (`Order::id`).
    fn end_name(&self, name: &str) -> (String, bool) {
        if let Some(member) = pattern!(r"^(.*?)::[^:]+$").exec(name)
            && self.lookup(name).is_none()
        {
            return (bare(member.or(1)).to_owned(), true);
        }
        (bare(name).to_owned(), false)
    }

    /// `link`: what a line is in UML by its ends and keyword, or the note it ties.
    fn link(&mut self, read: &Link, line: usize) -> Result<(), Halt> {
        let (from_name, from_member) = self.end_name(&read.from);
        let (to_name, to_member) = self.end_name(&read.to);
        if read.style.hidden {
            // A hidden line only helps the layout; the boxes it joins are made all the same.
            self.ensure(&from_name, line)?;
            self.ensure(&to_name, line)?;
            self.board.left.count("hidden link", "hidden links", line);
            return Ok(());
        }
        if from_member || to_member {
            self.board.left.count(
                "member a line was drawn to, the line drawn to its class",
                "members lines were drawn to, the lines drawn to their classes",
                line,
            );
        }
        // A lollipop: the interface at the ball, provided by the class at the other end.
        let ball = |mark: &str| matches!(mark, "()" | "0");
        if ball(&read.tail) || ball(&read.head) {
            let (provider, contract) = if ball(&read.tail) {
                (&from_name, &to_name)
            } else {
                (&to_name, &from_name)
            };
            let owner = self.ensure(provider, line)?;
            if self.metaclass(owner) == Some("Class") {
                let provided = self.lookup(contract).map_or_else(
                    || contract.clone(),
                    |at| self.board.elements[at].name().to_owned(),
                );
                self.board.elements[owner].own.provided.push(provided);
                return Ok(());
            }
        }
        let from = self.ensure(&from_name, line)?;
        let to = self.ensure(&to_name, line)?;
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
            return Ok(());
        }
        self.connect(read, from, to, line);
        Ok(())
    }

    /// The marks at an end of an association, with the texts beside it.
    fn marks(&mut self, mark: &str, said: Option<&str>, line: usize) -> Option<Value> {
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
            mark => match entity_mark(mark) {
                Some(many) => {
                    end.entry("multiplicity").or_insert_with(|| many.into());
                }
                None => self.board.left.count(
                    "line end Drillgram does not draw",
                    "line ends Drillgram does not draw",
                    line,
                ),
            },
        }
        (!end.is_empty()).then_some(Value::Object(end))
    }

    /// A line between two boxes that are no notes.
    fn connect(&mut self, read: &Link, from: usize, to: usize, line: usize) {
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
        let (head, tail) = (read.head.as_str(), read.tail.as_str());
        let words = label_with_keyword(keyword.as_deref(), label.as_deref());
        let points_back = matches!(head, "<|" | "^");
        if points_back || matches!(tail, "|>" | "^") {
            let (from, to) = if points_back { (to, from) } else { (from, to) };
            let metaclass = if read.dotted {
                "Realization"
            } else {
                "Generalization"
            };
            let more = more.maybe("label", words).maybe("line", style);
            self.relate(from, to, Some(json!({ "metaclass": metaclass })), more);
            return;
        }
        let depends_back = head == "<" && tail.is_empty();
        let ends = if depends_back { (to, from) } else { (from, to) };
        let known = keyword
            .as_deref()
            .and_then(|keyword| line_keyword(&crate::js::lower(keyword)));
        if let Some(mut uml) = known {
            let mut said = label;
            if uml["metaclass"] == "Extend"
                && let Some(point) =
                    pattern!(r"^\(([^)]*)\)\s*(.*)$").exec(said.as_deref().unwrap_or(""))
            {
                if !trim(point.or(1)).is_empty() {
                    uml["extensionPoint"] = trim(point.or(1)).into();
                }
                let rest = trim(point.or(2)).to_owned();
                said = Some(rest).filter(|rest| !rest.is_empty());
            }
            let more = more.maybe("label", said).maybe("line", style);
            self.relate(ends.0, ends.1, Some(uml), more);
            return;
        }
        let is_instance = |at| self.metaclass(at) == Some("InstanceSpecification");
        let instances = is_instance(from) && is_instance(to);
        if read.dotted && !instances {
            if matches!(tail, ">" | ">>") || matches!(head, "<" | "<<") {
                let more = more
                    .maybe("label", words)
                    .maybe("line", style.filter(|style| *style != "dashed"));
                let uml = json!({ "metaclass": "Dependency" });
                self.relate(ends.0, ends.1, Some(uml), more);
                return;
            }
            if head.is_empty() && tail.is_empty() {
                self.board.left.count(
                    "line without an arrow head, drawn with one",
                    "lines without arrow heads, drawn with one",
                    line,
                );
                let more = more
                    .maybe("label", words)
                    .set("line", style.unwrap_or("dashed"));
                self.relate(from, to, None, more);
                return;
            }
        }
        let source = self.marks(head, read.from_end.as_deref(), line);
        let target = self.marks(tail, read.to_end.as_deref(), line);
        let style = style.or(read.dotted.then_some("dashed"));
        let uml = |metaclass: &str| {
            Fields::default()
                .set("metaclass", metaclass)
                .maybe("source", source)
                .maybe("target", target)
        };
        if instances {
            let uml = uml("Link").maybe("association", label);
            let more = more
                .maybe("label", keyword.map(|keyword| format!("<<{keyword}>>")))
                .maybe("line", style);
            self.relate(from, to, Some(uml.done()), more);
            return;
        }
        let more = more.maybe("label", words).maybe("line", style);
        self.relate(from, to, Some(uml("Association").done()), more);
    }

    /// A note, or the constraint one in braces says.
    fn note(&mut self, note: &Note) -> Result<(), Halt> {
        let specification = pattern!(r"^\{([\s\S]*)\}$")
            .exec(&note.text)
            .map(|found| trim(found.or(1)))
            .filter(|said| !said.is_empty());
        let target = match note.targets.as_slice() {
            [one] if !note.on_link => {
                let name = pattern!(r"::.*$").replace(one, |_| String::new());
                Some(self.ensure(&name, note.line)?)
            }
            _ => None,
        };
        let last = self.board.relationships.len().checked_sub(1);
        let inside = self.here();
        let alias = note.alias.as_deref().filter(|_| !note.on_link);
        if let Some(specification) = specification
            && (!note.on_link || last.is_some())
        {
            let name = constraint_name(specification).unwrap_or_else(|_| {
                give_up("a name cut in two halves of a character");
                String::new()
            });
            let uml = json!({ "metaclass": "Constraint", "specification": specification });
            let fields = Fields::default()
                .set("kind", "box")
                .set("name", name.as_str())
                .set("shape", "stickyNote")
                .set("uml", uml)
                .maybe("attachedTo", target.map(|target| self.board.id(target)))
                .maybe("inside", inside);
            let codes: Vec<&str> = alias.into_iter().collect();
            let made = self
                .board
                .add(alias.unwrap_or(&name), &codes, &[], fields, note.line);
            if let (true, Some(last)) = (note.on_link, last) {
                let id = Value::from(self.board.id(made));
                let constraints = self.board.relationships[last]
                    .entry("constraints")
                    .or_insert_with(|| json!([]));
                if let Some(constraints) = constraints.as_array_mut() {
                    constraints.push(id);
                }
            }
            return Ok(());
        }
        let on = target.filter(|at| self.board.elements[*at].text("shape") != Some("stickyNote"));
        let of = NoteOf {
            alias,
            colour: note.colour.as_deref(),
            attached_to: on.map(|at| self.board.id(at)),
            inside,
        };
        self.board.note(&note.text, note.line, of);
        Ok(())
    }

    /// A line in the body of a classifier or an object, or in a JSON object.
    fn inside_block(&mut self, line: &Line) -> bool {
        let text = line.text.as_str();
        let Some(block) = self.open.last_mut() else {
            return false;
        };
        match (block.what, block.element) {
            (What::Json, _) => {
                block.braces += text.matches('{').count() as i64;
                block.braces -= text.matches('}').count() as i64;
                if block.braces <= 0 {
                    self.open.pop();
                }
            }
            (What::Body, _) if text == "}" => {
                self.open.pop();
            }
            (What::Body, Some(element)) => {
                if let Some(separated) =
                    pattern!(r"^(--|\.\.|==|__)(.*?)(--|\.\.|==|__)?$").exec(text)
                {
                    block.after_separator = true;
                    if !trim(separated.or(2)).is_empty() {
                        self.board
                            .left
                            .count("compartment title", "compartment titles", line.line);
                    }
                } else {
                    let after_separator = block.after_separator;
                    self.member(element, text, line.line, after_separator);
                }
            }
            _ => return false,
        }
        true
    }

    /// A line that is no note and stands in no body.
    fn line(&mut self, line: &Line) -> Result<(), Halt> {
        let text = line.text.as_str();
        if text == "}" {
            return match self.open.pop() {
                Some(_) => Ok(()),
                None => Err(Halt::at("Unexpected }", line.line)),
            };
        }
        if let Some(space) =
            pattern!(r"^set\s+(namespaceSeparator|separator)\s+(\S+)$", "i").exec(text)
        {
            let said = space.or(2);
            self.separator = (crate::js::lower(said) != "none").then(|| said.to_owned());
            return Ok(());
        }
        if pattern!(r"^together\s*\{$", "i").test(text) {
            self.board
                .left
                .count("together group", "together groups", line.line);
            self.open(What::Together, None, line.line);
            return Ok(());
        }
        if let Some(package) = pattern!(r"^(package|namespace)\s+(.*)$", "i").exec(text) {
            return self.declare_package(package.or(2), line);
        }
        // An association class: `(Buyer, Apple) .. Purchase`, or the other way round.
        if let Some(pair) = association_class().exec(text) {
            let [a, b, c] = if pair.get(1).is_some() {
                [1, 2, 3]
            } else {
                [5, 6, 4]
            }
            .map(|group| bare(pair.or(group)));
            let from = self.ensure(a, line.line)?;
            let to = self.ensure(b, line.line)?;
            let uml = json!({ "metaclass": "Association" });
            self.relate(from, to, Some(uml), Fields::default());
            self.ensure(c, line.line)?;
            self.board.left.count(
                "association class, drawn as a class beside its association",
                "association classes, drawn as classes beside their associations",
                line.line,
            );
            return Ok(());
        }
        if let Some(diamond) = pattern!(r"^<>\s+(.*)$").exec(text) {
            return self.declare("diamond", diamond.or(1), line);
        }
        if pattern!(r"^json\s+.*\{$", "i").test(text) {
            self.board
                .left
                .count("JSON object", "JSON objects", line.line);
            self.open(What::Json, None, line.line);
            return Ok(());
        }
        // A line is read before the keywords: a class may be named like one (`Object <|-- Crate`).
        if let Some(read) = class_links().read(text) {
            return self.link(&read, line.line);
        }
        if let Some(object) = pattern!(r"^(object|map)\s+(.*)$", "i").exec(text) {
            return self.declare_object(object.or(1), object.or(2), line);
        }
        if let Some(declared) = pattern!(
            r"^(abstract\s+class|abstract|class|interface|enum|annotation|entity|exception|struct|protocol|metaclass|stereotype|record|dataclass|circle|diamond)\s+(.*)$",
            "i"
        )
        .exec(text)
        {
            return self.declare(declared.or(1), declared.or(2), line);
        }
        let Some(outside) = pattern!(r#"^("[^"]+"|[\p{L}\p{N}_.$]+)\s*:\s*(.+)$"#, "u").exec(text)
        else {
            return Err(Halt::unread(KIND, line));
        };
        let at = self.ensure(bare(outside.or(1)), line.line)?;
        let said = trim(outside.or(2));
        let stereotype = pattern!(r"^<<\s*(.+?)\s*>>$").exec(said);
        if let Some(stereotype) = stereotype
            && self.board.elements[at].fields.contains_key("uml")
        {
            let stereotypes = self.board.elements[at]
                .uml()
                .entry("stereotypes")
                .or_insert_with(|| json!([]));
            if let Some(stereotypes) = stereotypes.as_array_mut() {
                stereotypes.push(stereotype.or(1).into());
            }
        } else {
            self.member(at, said, line.line, false);
        }
        Ok(())
    }
}

fn class_links() -> &'static Links {
    static LINKS: OnceLock<Links> = OnceLock::new();
    LINKS.get_or_init(|| Links::new(CLASS_END))
}

fn association_class() -> &'static Pattern {
    static PATTERN: OnceLock<Pattern> = OnceLock::new();
    PATTERN.get_or_init(|| {
        let end = r#"("[^"]+"|[\p{L}\p{N}_.$]+)"#;
        let source = format!(
            r"^\(\s*{end}\s*,\s*{end}\s*\)\s*[-.]+\s*{end}$|^{end}\s*[-.]+\s*\(\s*{end}\s*,\s*{end}\s*\)$"
        );
        Pattern::new(&source, "u")
    })
}

/// `readClassDiagram`.
pub(super) fn read(source: &Source) -> Result<Made, Halt> {
    let mut reader = Reader {
        board: Board::default(),
        open: Vec::new(),
        separator: Some(".".into()),
    };
    let lines = &source.lines;
    let mut at = 0;
    while let Some(line) = lines.get(at) {
        if reader.inside_block(line) {
            at += 1;
        } else if let Some((note, next)) = read_note(lines, at)? {
            reader.note(&note)?;
            at = next;
        } else {
            reader.line(line)?;
            no_deeper(reader.open.len())?;
            at += 1;
        }
    }
    let Reader {
        mut board, open, ..
    } = reader;
    if let Some(unclosed) = open.first() {
        let name = unclosed.element.map_or("", |at| board.elements[at].name());
        let what = match unclosed.what {
            What::Package => format!("The package {name}"),
            What::Body => format!("The body of {name}"),
            What::Json => "This JSON object".into(),
            What::Together => "This together group".into(),
        };
        return Err(Halt::at(
            format!("{what} is not closed with }}"),
            unclosed.line,
        ));
    }
    for element in &mut board.elements {
        let Some(Value::Object(mut uml)) = element.fields.get("uml").cloned() else {
            continue;
        };
        let own = std::mem::take(&mut element.own);
        let metaclass = element.metaclass().unwrap_or("").to_owned();
        if !own.members.is_empty() {
            features_of(&metaclass, own.members, &mut uml, &mut board.left);
        }
        if !own.provided.is_empty() {
            uml.insert("provided".into(), own.provided.into());
        }
        if let Some(tidy) = tidy_uml_element(Some(&Value::Object(uml))) {
            element.set("uml", tidy);
        }
    }
    let count = |is: &dyn Fn(&str) -> bool| {
        let metaclasses = board.elements.iter().filter_map(|one| one.metaclass());
        metaclasses.filter(|metaclass| is(metaclass)).count()
    };
    let instances = count(&|metaclass| metaclass == "InstanceSpecification");
    let classifiers = count(&|metaclass| UML_CLASSIFIERS.contains(&metaclass));
    let packages: IndexSet<&str> = board
        .elements
        .iter()
        .filter(|one| one.metaclass() == Some("Package"))
        .map(|one| one.id())
        .collect();
    let of_package = |line: &Map<String, Value>| {
        ["from", "to"]
            .iter()
            .any(|end| line[*end].as_str().is_some_and(|id| packages.contains(id)))
    };
    let notation = if instances > 0 && instances >= classifiers {
        "umlObject"
    } else if !packages.is_empty()
        && (classifiers == 0 || board.relationships.iter().any(of_package))
    {
        "umlPackage"
    } else {
        "umlClass"
    };
    let diagram = Fields::default()
        .set("level", "context")
        .set("elements", board.boxes())
        .set("relationships", board.lines())
        .set("notation", notation);
    Ok((diagram.done(), board.left))
}
