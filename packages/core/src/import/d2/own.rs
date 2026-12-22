//! D2 as Drillgram's own export writes it (`parse` of `diagram/d2.ts`): line by line, exactly.
//!
//! The reader of any D2 (`mod.rs`) asks this one first where a text looks like ours, and goes on
//! without a word where it refuses: so a refusal here is `None`, without the reason. What the core
//! cannot tell gives the whole reading up (`give_up`).

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use super::super::colours::nearest_line_colour;
use super::super::members::{is_operation_text, parse_attribute, parse_operation};
use super::super::mermaid::transition_of;
use super::super::pattern::{give_up, pattern};
use super::super::{Fields, is_element_id, outline, parse_json};
use crate::boxes::{VIEW_NOTATIONS, can_have_shape};
use crate::display::notation::{
    classifier_keyword, constraint_text, guillemets, print_slot, typed_name,
};
use crate::display::signs::uml_dashed;
use crate::frames::GROUP_STYLES;
use crate::imported;
use crate::js::{is_space, trim};
use crate::line_labels::uml_line_keyword;
use crate::sysml_data::is_metaclass;
use crate::uml_data::{
    UML_METACLASSES, is_connection_metaclass, tidy_attribute, tidy_uml_connection, tidy_uml_element,
};

const TITLE_KEY: &str = "diagram-title";
/// The comment of a block that D2 draws only for the eye.
const DRAWN_ONLY: &str = "# UML drawn only";
/// The comment of an assembly written from its target to its source.
const DRAWN_BACK: &str = "# UML drawn back";
/// The dash of a line dashed for what it is in UML; up to `DOTTED_UP_TO` a dash is dotted.
const UML_DASH: f64 = 5.0;
const DOTTED_UP_TO: f64 = 3.0;

type Json = Map<String, Value>;

/// The rest of a text after the spaces at its start.
fn trim_start(text: &str) -> &str {
    text.trim_start_matches(is_space)
}

/// One line of text, for what a label draws of a part that could span lines.
fn one_line(text: &str) -> String {
    pattern!(r"\s*[\r\n]+\s*").replace_all(text, |_| " ".to_owned())
}

/// A string in double quotes at the start of a text: its value and what follows it.
fn read_string(text: &str) -> Option<(String, &str)> {
    let inside = text.strip_prefix('"')?;
    let mut value = String::new();
    let mut chars = inside.char_indices();
    while let Some((at, c)) = chars.next() {
        match c {
            '"' => return Some((value, &inside[at + 1..])),
            '\\' => value.push(match chars.next()?.1 {
                'n' => '\n',
                't' => '\t',
                same @ ('"' | '\\') => same,
                _ => return None,
            }),
            _ => value.push(c),
        }
    }
    None
}

/// A path of quoted keys, `"a"` or `"a"."b"`, at the start of a text.
fn read_path(text: &str) -> Option<(Vec<String>, &str)> {
    let mut keys = Vec::new();
    let mut rest = text;
    loop {
        let (key, after) = read_string(rest)?;
        keys.push(key);
        match after.strip_prefix('.') {
            Some(more) => rest = more,
            None => return Some((keys, after)),
        }
    }
}

fn parse_id(id: &str) -> Option<String> {
    is_element_id(id).then(|| id.to_owned())
}

/// The parts of a block in one line, `{a: 1; b: 2}`; none for no block; refused for anything else.
fn block_parts(said: &str) -> Option<Vec<&str>> {
    if said.is_empty() {
        return Some(Vec::new());
    }
    let block = pattern!(r"^\{(.*)\}$").exec(said)?;
    let parts = block.or(1).split(';').map(trim);
    Some(parts.filter(|part| !part.is_empty()).collect())
}

/// `style.stroke: "#dc2626"` as our nearest colour, which may be none.
fn stroke_of(said: &str) -> Option<Option<&'static str>> {
    let found = pattern!(r#"^style\.stroke\s*:\s*"?([^"}\s]+)"?$"#).exec(said)?;
    Some(nearest_line_colour(found.or(1)))
}

fn dash_of(said: &str) -> Option<f64> {
    let found = pattern!(r"^style\.stroke-dash\s*:\s*(\d+(?:\.\d+)?)$").exec(said)?;
    found.or(1).parse().ok()
}

fn line_style(dash: f64) -> Option<&'static str> {
    if dash == 0.0 {
        None
    } else if dash <= DOTTED_UP_TO {
        Some("dotted")
    } else {
        Some("dashed")
    }
}

/// What the comments of a block say of its UML.
#[derive(Default)]
struct UmlSaid {
    metaclass: Option<String>,
    parts: Option<Json>,
    port_of: Option<String>,
    /// That it is a sticky note, and the box it is stuck on.
    note: Option<Option<String>>,
    /// That its label begins with its SysML keyword.
    sysml: bool,
}

impl UmlSaid {
    /// Reads a comment `# UML …` of a box's block; false when it is no such comment.
    fn read(&mut self, content: &str) -> Option<bool> {
        if let Some(sysml) = pattern!(r"^#\s*SysML\s+(.*)$").exec(content) {
            if !is_metaclass(trim(sysml.or(1))) {
                return None;
            }
            self.sysml = true;
            return Some(true);
        }
        let Some(comment) = pattern!(r"^#\s*UML\s+(.*)$").exec(content) else {
            return Some(false);
        };
        let comment = trim(comment.or(1));
        if comment.starts_with('{') {
            let Some(Value::Object(parts)) = parse_json(comment) else {
                return None;
            };
            self.parts = Some(parts);
        } else if let Some(note) = pattern!(r"^note(?: on (\S+))?$").exec(comment) {
            self.note = Some(match note.get(1) {
                Some(on) => Some(parse_id(on)?),
                None => None,
            });
        } else if let Some(port) = pattern!(r"^port of (\S+)$").exec(comment) {
            self.port_of = Some(parse_id(port.or(1))?);
        } else if UML_METACLASSES.contains(&comment) {
            self.metaclass = Some(comment.to_owned());
        } else {
            return None;
        }
        Some(true)
    }

    /// What the comments in the block opened on a line say: they stand among its own lines.
    fn of_block(lines: &[&str], index: usize) -> Option<UmlSaid> {
        let mut said = UmlSaid::default();
        for line in lines[index + 1..].iter().map(|line| trim(line)) {
            if line == "}" {
                break;
            }
            said.read(line)?;
        }
        Some(said)
    }

    /// The UML the comments say.
    fn uml(&self) -> Option<Value> {
        let mut uml = self.parts.clone().unwrap_or_default();
        if let Some(metaclass) = &self.metaclass {
            uml.insert("metaclass".into(), metaclass.as_str().into());
        }
        tidy_uml_element(Some(&Value::Object(uml)))
    }
}

/// What a label draws of a box's UML: a line over its name, text after it, lines under it.
#[derive(Default)]
struct Drawn {
    over: Option<String>,
    after: String,
    under: Vec<String>,
}

impl Drawn {
    fn of(uml: &Value) -> Drawn {
        let metaclass = uml.get("metaclass").and_then(Value::as_str);
        // An actor and a use case say what they are by their look: a person, an oval.
        let keyword =
            classifier_keyword(metaclass).filter(|word| !matches!(*word, "actor" | "useCase"));
        let texts = |key: &str| uml.get(key).and_then(Value::as_array).into_iter().flatten();
        let stereotypes = texts("stereotypes").filter_map(Value::as_str);
        let keywords: Vec<String> = keyword
            .into_iter()
            .chain(stereotypes)
            .map(str::to_owned)
            .collect();
        let classifier = uml.get("classifier").and_then(Value::as_str);
        let after = match (metaclass, classifier) {
            (Some("Port" | "Property"), _) => typed_name("", Some(uml)),
            (Some("InstanceSpecification"), Some(of)) => format!(" : {of}"),
            _ => String::new(),
        };
        let mut under: Vec<String> = texts("slots")
            .map(|slot| one_line(&print_slot(slot)))
            .collect();
        if let Some(constraint) = constraint_text(Some(uml)) {
            under.extend(constraint.split('\n').map(str::to_owned));
        }
        Drawn {
            over: (!keywords.is_empty()).then(|| one_line(&guillemets(&keywords))),
            after: one_line(&after),
            under,
        }
    }

    /// A label without what it draws of UML: what is not there as drawn is left as it stands.
    fn off(&self, label: &str) -> String {
        let mut lines: Vec<&str> = label.split('\n').collect();
        if lines.len() > 1 && self.over.as_deref() == Some(lines[0]) {
            lines.remove(0);
        }
        if let Some(name) = lines[0].strip_suffix(self.after.as_str())
            && !name.is_empty()
        {
            lines[0] = name;
        }
        let is_there = |(i, line): (usize, &String)| lines.get(i + 1) == Some(&line.as_str());
        if self.under.iter().enumerate().all(is_there) {
            lines.drain(1..=self.under.len());
        }
        lines.join("\n")
    }
}

const KINDS: [(&str, &str); 7] = [
    ("Person", "person"),
    ("Software System", "softwareSystem"),
    ("Container", "container"),
    ("Component", "component"),
    ("Code", "code"),
    ("Infrastructure Node", "infrastructureNode"),
    ("Deployment Node", "deploymentNode"),
];

/// The bracket under a C4 element's name: `[External Container: Go] x4`.
struct Bracket {
    external: bool,
    kind: &'static str,
    technology: Option<String>,
    instances: Option<String>,
}

fn bracket_of(said: &str) -> Option<Bracket> {
    let found = pattern!(
        r"^\[(External )?(Person|Software System|Container|Component|Code|Infrastructure Node|Deployment Node)(?:: (.*))?\](?: x([^\]\r\n]+))?$",
        "s"
    )
    .exec(said)?;
    Some(Bracket {
        external: found.get(1).is_some(),
        kind: KINDS.iter().find(|(words, _)| *words == found.or(2))?.1,
        technology: found.get(3).map(str::to_owned),
        instances: found.get(4).map(str::to_owned),
    })
}

fn parse_element(id: &str, label: &str) -> Option<Fields> {
    let rows: Vec<&str> = label.split('\n').collect();
    let name = rows[0];
    if name.is_empty() {
        return None;
    }
    let made = Fields::default().set("id", id);
    let description = rows.get(3..).unwrap_or(&[]).join("\n");
    let said = rows.get(1).copied().unwrap_or("");
    if said.is_empty() {
        // A plain box: its name, then after an empty line its description.
        if rows.len() == 2 {
            return None;
        }
        return Some(
            made.set("kind", "box")
                .set("name", name)
                .maybe("description", rows.get(2..).map(|rest| rest.join("\n"))),
        );
    }
    let bracket = bracket_of(said)?;
    if rows.len() == 3 || rows.get(2).is_some_and(|gap| !gap.is_empty()) {
        return None;
    }
    if bracket.instances.is_some() && bracket.kind != "deploymentNode" {
        return None;
    }
    Some(
        made.set("kind", bracket.kind)
            .set("name", name)
            .maybe("description", (rows.len() > 3).then_some(description))
            .maybe("technology", bracket.technology)
            .maybe("instances", bracket.instances)
            .maybe("external", bracket.external.then_some(true)),
    )
}

/// A box that is no class: its UML is what its comments say, and its label without what it draws of
/// that is the label of any box.
fn parse_uml_element(id: &str, label: &str, said: &UmlSaid) -> Option<Json> {
    if said.metaclass.is_none() {
        if said.parts.is_some() || said.port_of.is_some() {
            return None;
        }
        // A SysML box: its keyword over its name is no part of its name.
        let over = pattern!(r"^«[^»\n]*»(?=\n)").exec(label);
        let drawn = Drawn {
            over: over
                .filter(|_| said.sysml)
                .map(|word| word.whole().to_owned()),
            ..Drawn::default()
        };
        return Some(parse_element(id, &drawn.off(label))?.0);
    }
    let uml = said.uml()?;
    let made = parse_element(id, &Drawn::of(&uml).off(label))?;
    Some(
        made.maybe("attachedTo", said.port_of.clone())
            .set("uml", uml)
            .0,
    )
}

/// A class's label: its keywords, its name, `{abstract}`, its C4 kind.
fn parse_class(id: &str, label: &str, said: &UmlSaid) -> Option<Json> {
    let mut rows = label.split('\n').peekable();
    let mut keywords: Vec<String> = Vec::new();
    if let Some(row) = rows.next_if(|row| pattern!(r"^«.*»$").test(row)) {
        let found = pattern!(r"«([^»]*)»").find_all(row);
        keywords.extend(found.iter().map(|word| trim(word.or(1)).to_owned()));
    }
    let name = rows.next().filter(|name| !name.is_empty())?;
    let is_abstract = rows.next_if(|row| *row == "{abstract}").is_some();
    let bracket = match rows.next() {
        Some(row) => Some(bracket_of(row)?),
        None => None,
    };
    if rows.next().is_some() {
        return None;
    }
    // Its metaclass's own keyword comes first; the others are its stereotypes.
    let first = keywords.first().cloned();
    let says = |metaclass: &&&str| {
        first.is_some() && classifier_keyword(Some(metaclass)) == first.as_deref()
    };
    let metaclass = said.metaclass.clone().unwrap_or_else(|| {
        let found = UML_METACLASSES.iter().find(says);
        (*found.unwrap_or(&"Class")).to_owned()
    });
    if first.is_some() && classifier_keyword(Some(&metaclass)) == first.as_deref() {
        keywords.remove(0);
    }
    let mut uml = said.parts.clone().unwrap_or_default();
    uml.insert("metaclass".into(), metaclass.into());
    if is_abstract {
        uml.insert("isAbstract".into(), true.into());
    }
    uml.insert("stereotypes".into(), keywords.into());
    let kind = bracket.as_ref().map_or("box", |bracket| bracket.kind);
    let external = bracket.as_ref().is_some_and(|bracket| bracket.external);
    let (technology, instances) = bracket
        .map(|bracket| (bracket.technology, bracket.instances))
        .unwrap_or_default();
    Some(
        Fields::default()
            .set("id", id)
            .set("kind", kind)
            .set("name", name)
            .maybe("technology", technology)
            .maybe("instances", instances)
            .maybe("external", external.then_some(true))
            .maybe("attachedTo", said.port_of.clone())
            .set("uml", uml)
            .0,
    )
}

/// `uml[key] = [...(uml[key] ?? []), value]`: refused where what is there is no list.
fn add_to(uml: &mut Json, key: &str, value: Value) -> Option<()> {
    let list = uml.entry(key).or_insert(Value::Null);
    if let Value::String(said) = list {
        // JavaScript spreads a text into its characters.
        *list = said.chars().map(|c| Value::from(c.to_string())).collect();
    } else if list.is_null() {
        *list = json!([]);
    }
    list.as_array_mut()?.push(value);
    Some(())
}

/// A field or method of a class: a literal alone, else an attribute or an operation, its type after
/// the colon.
fn read_feature(uml: &mut Json, content: &str) -> Option<()> {
    let (key, after) = read_string(content)?;
    let after = trim(after);
    if after.is_empty() && !is_operation_text(&key) {
        return add_to(uml, "literals", key.into());
    }
    let mut of = String::new();
    if !after.is_empty() {
        let (value, rest) = read_string(trim_start(after.strip_prefix(':')?))?;
        if !trim(rest).is_empty() {
            return None;
        }
        of = value;
    }
    // The modifiers stand at the end of the key: the type goes before them. A key of more lines
    // has none of them, and the reference fails on it.
    let found = pattern!(r"^(.*?)\s*(\{[^{}]*\})?$").exec(&key)?;
    let (bare, modifiers) = (found.or(1), found.or(2));
    if is_operation_text(bare) {
        let mut text = bare.to_owned();
        for (before, said) in [(": ", of.as_str()), (" ", modifiers)] {
            if !said.is_empty() {
                text.push_str(before);
                text.push_str(said);
            }
        }
        let operation = parse_operation(&text, false);
        return add_to(
            uml,
            "operations",
            operation.unwrap_or_else(|| json!({ "name": text })),
        );
    }
    let mut attribute = parse_attribute(&key, false).unwrap_or_else(|| json!({ "name": key }));
    attribute["type"] = of.into();
    // `[…, tidyAttribute(…)!]`: one without a name is nothing in the list.
    add_to(
        uml,
        "attributes",
        tidy_attribute(&attribute).unwrap_or(Value::Null),
    )
}

/// What an arrowhead says: its label, its shape, whether it is filled.
#[derive(Clone, Default)]
struct Head {
    label: Option<String>,
    shape: Option<String>,
    filled: bool,
}

/// What the block of a UML relationship has said so far; ends are source, then target.
#[derive(Default)]
struct EdgeRead {
    from: String,
    to: String,
    /// Its label as written: what it draws of its UML over its own label and technology.
    label: Option<String>,
    metaclass: Option<String>,
    parts: Option<Json>,
    /// The ends said not to be navigable in its comment.
    deaf: [bool; 2],
    extension_point: Option<String>,
    heads: [Head; 2],
    colour: Option<&'static str>,
    dash: Option<f64>,
    constraints: Option<Vec<String>>,
    /// Written from its target to its source, its ends turned.
    back: bool,
}

impl EdgeRead {
    /// A line of the block.
    fn read(&mut self, content: &str) -> Option<()> {
        if content.is_empty() {
            return Some(());
        }
        if content == DRAWN_BACK {
            self.back = true;
            return Some(());
        }
        if let Some(by) = pattern!(r"^#\s*UML\s+constrained by\s+(.+)$").exec(content) {
            let ids = by.or(1).split(',').map(|id| parse_id(trim(id)));
            self.constraints = Some(ids.collect::<Option<_>>()?);
            return Some(());
        }
        let said = pattern!(
            r"^# UML (\w+)(?:, (source|target|source and target) not navigable)?(?:, extension point (.+))?$"
        )
        .exec(content);
        if let Some(said) = said.filter(|said| is_connection_metaclass(said.or(1))) {
            self.metaclass = Some(said.or(1).to_owned());
            self.deaf = ["source", "target"].map(|side| said.or(2).contains(side));
            self.extension_point = said.get(3).map(str::to_owned);
            return Some(());
        }
        if let Some(parts) = pattern!(r"^#\s*UML\s+(\{.*\})$").exec(content) {
            let Some(Value::Object(parts)) = parse_json(parts.or(1)) else {
                return None;
            };
            self.parts = Some(parts);
            return Some(());
        }
        if content.starts_with('#') {
            return Some(());
        }
        if let Some(head) = pattern!(r"^(source|target)-arrowhead\s*:\s*(.*)$").exec(content) {
            let mut read = Head::default();
            let mut rest = trim(head.or(2));
            if rest.starts_with('"') {
                let (label, after) = read_string(rest)?;
                read.label = Some(label);
                rest = trim(after);
            }
            for part in block_parts(rest)? {
                if let Some(shape) = pattern!(r"^shape\s*:\s*([\w-]+)$").exec(part) {
                    read.shape = Some(shape.or(1).to_owned());
                } else {
                    let filled = pattern!(r"^style\.filled\s*:\s*(true|false)$").exec(part)?;
                    read.filled = filled.or(1) == "true";
                }
            }
            self.heads[usize::from(head.or(1) == "target")] = read;
            return Some(());
        }
        if let Some(colour) = stroke_of(content) {
            self.colour = colour;
        } else if let Some(dash) = dash_of(content) {
            self.dash = Some(dash);
        } else if !pattern!(r"^style\.opacity\s*:\s*0$").test(content) {
            // An assembly's own line is not drawn: what it is, it says all the same.
            return None;
        }
        Some(())
    }

    /// A block written from its target, as if written from its source.
    fn turn(&mut self) {
        std::mem::swap(&mut self.from, &mut self.to);
        self.deaf.swap(0, 1);
        self.heads.swap(0, 1);
        if let Some(parts) = &mut self.parts {
            let (source, target) = (parts.shift_remove("source"), parts.shift_remove("target"));
            for (side, end) in [("source", target), ("target", source)] {
                if let Some(end) = end {
                    parts.insert(side.into(), end);
                }
            }
        }
    }

    fn end(&self, side: usize) -> Value {
        let head = &self.heads[side];
        let mut rows = head.label.iter().flat_map(|label| label.split('\n'));
        let (first, second) = (rows.next(), rows.next());
        let association = self.metaclass.as_deref() == Some("Association");
        let shape = head.shape.as_deref().filter(|_| association);
        let navigable = match shape {
            _ if association && self.deaf[side] => Some(false),
            Some("arrow") => Some(true),
            Some("cross") => Some(false),
            _ => None,
        };
        let aggregation = if head.filled { "composite" } else { "shared" };
        Fields::default()
            .maybe("role", first.filter(|_| second.is_some()))
            .maybe("multiplicity", second.or(first))
            .maybe(
                "aggregation",
                (shape == Some("diamond")).then_some(aggregation),
            )
            .maybe("navigable", navigable)
            .done()
    }

    /// The relationship the block said: its ends from the labels and arrowheads, its style.
    fn relationship(mut self) -> Value {
        if self.back {
            self.turn();
        }
        // What its arrowheads and comments say; its JSON comment says the rest, and the ends they do
        // not say whole.
        let said = self.metaclass.as_ref().and_then(|metaclass| {
            let mut uml = Fields::default()
                .set("metaclass", metaclass.as_str())
                .set("source", self.end(0))
                .set("target", self.end(1))
                .maybe("extensionPoint", self.extension_point.clone())
                .0;
            uml.extend(self.parts.clone().unwrap_or_default());
            tidy_uml_connection(Some(&Value::Object(uml)))
        });
        // Its label without what it draws of that (its keyword, a flow's guard), then its own label
        // and technology; `"technology":null` in its comment: the brackets at its end are its label's.
        let mut label = self.label;
        if let (Some(uml), Some(whole)) = (&said, &label) {
            let mut rows: Vec<&str> = whole.split('\n').collect();
            for drawn in drawn_on_line(uml) {
                if rows.first() == Some(&drawn.as_str()) {
                    rows.remove(0);
                }
            }
            label = (!rows.is_empty()).then(|| rows.join("\n"));
        }
        let brackets_are_label = self
            .parts
            .as_ref()
            .is_some_and(|parts| parts.get("technology").is_some_and(Value::is_null));
        let mut made =
            parse_relationship(self.from, self.to, label.as_deref(), !brackets_are_label);
        let mut uml = said;
        if let (Some("Transition"), Some(Value::Object(said))) = (self.metaclass.as_deref(), &uml) {
            // A transition has no ends: its parts are what its label says.
            let mut said = said.clone();
            let label = made.0.get("label").and_then(Value::as_str).unwrap_or("");
            if let Value::Object(parts) = transition_of(Some(label)) {
                said.extend(parts.into_iter().filter(|(key, _)| key != "metaclass"));
            }
            uml = tidy_uml_connection(Some(&Value::Object(said)));
        } else if let Some(said) = &uml {
            uml = tidy_uml_connection(Some(said));
        }
        // A realization, a dependency, an include and an extend are dashed of themselves: the usual
        // dash says nothing more.
        let implied = self.dash == Some(UML_DASH)
            && self
                .metaclass
                .is_some_and(|metaclass| uml_dashed(Some(&json!({ "metaclass": metaclass }))));
        let dash = self.dash.filter(|_| !implied).and_then(line_style);
        made = made
            .maybe("colour", self.colour)
            .maybe("line", dash)
            .maybe("uml", uml)
            .maybe("constraints", self.constraints);
        made.done()
    }
}

/// What a line's label draws of its UML over its own label: UML's lightning, its keyword, an
/// activity's guard in brackets.
fn drawn_on_line(uml: &Value) -> Vec<String> {
    let text = |key: &str| uml.get(key).and_then(Value::as_str);
    let is_flow = matches!(text("metaclass"), Some("ControlFlow" | "ObjectFlow"));
    let interrupts = is_flow && uml.get("interrupting") == Some(&Value::Bool(true));
    let guard = text("guard").filter(|_| is_flow);
    [
        interrupts.then(|| "⚡".to_owned()),
        uml_line_keyword(Some(uml)),
        guard.map(|guard| format!("[{guard}]")),
    ]
    .into_iter()
    .flatten()
    .map(|said| one_line(&said))
    .collect()
}

/// A line from its label: its last line in brackets is its technology, unless its comment says no.
fn parse_relationship(
    from: String,
    to: String,
    label: Option<&str>,
    technology_last: bool,
) -> Fields {
    let made = Fields::default().set("from", from).set("to", to);
    let Some(label) = label else {
        return made;
    };
    let (before, last) = match label.rsplit_once('\n') {
        Some((before, last)) => (before, last),
        None => ("", label),
    };
    let technology = last
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .filter(|_| technology_last);
    let text = if technology.is_some() { before } else { label };
    made.maybe("label", (!text.is_empty()).then_some(text))
        .maybe("technology", technology)
}

/// What the open braces belong to.
#[derive(Clone, Copy, PartialEq)]
enum Open {
    Vars,
    Title,
    Boundary,
    Frame,
    Element,
    Edge,
    Drawn,
}

/// Lines of a block that only style or shape what it opens, and say nothing of the model.
fn is_style_line(content: &str) -> bool {
    pattern!(r"^(shape|near|style(\.[\w-]+)?|direction)\s*:").test(content)
}

/// Whether the block opened on a line is drawn only for the eye: it says so itself, not in a block
/// inside it.
fn is_drawn_only(lines: &[&str], index: usize) -> bool {
    let mut depth = 0usize;
    for content in lines[index + 1..].iter().map(|line| trim(line)) {
        if depth == 0 && content == DRAWN_ONLY {
            return true;
        }
        if content == "}" {
            if depth == 0 {
                return false;
            }
            depth -= 1;
        } else if content.ends_with('{') {
            depth += 1;
        }
    }
    false
}

/// `OUR_SHAPE`: our name of a shape the export writes.
fn our_shape(shape: &str) -> Option<&'static str> {
    Some(match shape {
        "cylinder" => "cylinder",
        "queue" => "queue",
        "document" => "document",
        "hexagon" => "hexagon",
        "diamond" => "diamond",
        "circle" => "circle",
        "oval" => "stadium",
        "parallelogram" => "parallelogram",
        "cloud" => "cloud",
        "page" => "page",
        "package" => "folder",
        "step" => "step",
        "callout" => "callout",
        "stored_data" => "storedData",
        "text" => "text",
        "sql_table" => "table",
        _ => return None,
    })
}

struct Frame {
    id: String,
    name: String,
    style: Option<String>,
    parent: Option<usize>,
    members: Vec<String>,
    depth: usize,
}

struct Boundary {
    id: String,
    kind: &'static str,
    name: String,
    members: Vec<String>,
    uml: Option<Value>,
    said: UmlSaid,
}

impl Boundary {
    fn done(self) -> Value {
        Fields::default()
            .set("id", self.id)
            .set("kind", self.kind)
            .set("name", self.name)
            .set("members", self.members)
            .maybe("uml", self.uml)
            .done()
    }
}

#[derive(Default)]
struct Reader<'t> {
    lines: Vec<&'t str>,
    level: Option<String>,
    title: Option<String>,
    notation: Option<String>,
    elements: Vec<Json>,
    relationships: Vec<Value>,
    /// The boundaries, the one around the other first; those whose blocks are open.
    boundaries: Vec<Boundary>,
    opened: Vec<usize>,
    frames: Vec<Frame>,
    frame_ids: HashMap<String, usize>,
    open_frames: Vec<usize>,
    open: Vec<Open>,
    edge: EdgeRead,
    /// Whether the element whose block is open is a class: its lines are its features.
    open_class: bool,
    /// What the comments of the element whose block is open say of it as a note.
    open_note: Option<Option<String>>,
    outline: Option<(&'t str, usize)>,
}

/// The diagram of a text the export wrote; none where the reference refuses it.
pub(super) fn read(text: &str) -> Option<Value> {
    let mut reader = Reader {
        lines: text.split('\n').collect(),
        ..Reader::default()
    };
    for index in 0..reader.lines.len() {
        reader.line(index)?;
    }
    let diagram = reader.done()?;
    match imported::read_file(&diagram) {
        Ok(read) => imported::is_valid(&read).then_some(())?,
        Err(_) => give_up("a diagram of our own export that the core does not read"),
    }
    Some(diagram)
}

impl<'t> Reader<'t> {
    fn line(&mut self, index: usize) -> Option<()> {
        let content = trim(self.lines[index]);
        let within = self.open.last().copied();
        if within == Some(Open::Edge) {
            if content == "}" {
                self.open.pop();
                let edge = std::mem::take(&mut self.edge);
                self.relationships.push(edge.relationship());
                return Some(());
            }
            return self.edge.read(content);
        }
        // What is drawn only for the eye: its block says nothing of the model.
        if within == Some(Open::Drawn) {
            if content == "}" {
                self.open.pop();
            }
            return Some(());
        }
        if within == Some(Open::Boundary)
            && let Some(at) = self.opened.last()
            && self.boundaries[*at].said.read(content)?
        {
            return Some(());
        }
        if let Some(comment) = content.strip_prefix('#') {
            // A communication diagram's interaction beyond its lines, in a comment at the top.
            if within.is_none()
                && let Some(json) = outline::of_comment(comment)
            {
                self.outline = Some((json, index + 1));
            }
            return Some(());
        }
        if content.is_empty() {
            return Some(());
        }
        if content == "}" {
            return self.close();
        }
        if within == Some(Open::Vars) {
            return self.variable(content);
        }
        if within == Some(Open::Element) {
            let element = self.elements.last_mut()?;
            // A feature of the class whose block this is, and its description.
            if self.open_class {
                if let Some(tooltip) = pattern!(r"^tooltip\s*:\s*(.*)$").exec(content) {
                    let (description, rest) = read_string(tooltip.or(1))?;
                    if !trim(rest).is_empty() {
                        return None;
                    }
                    element.insert("description".into(), description.into());
                    return Some(());
                }
                if content.starts_with('"') {
                    return read_feature(element.get_mut("uml")?.as_object_mut()?, content);
                }
            }
            let is_table = element.get("shape").and_then(Value::as_str) == Some("table");
            if is_table && content.starts_with('"') {
                return read_column(element, content);
            }
        }
        let is_style = is_style_line(content);
        if matches!(within, Some(Open::Title | Open::Element)) || within.is_some() && is_style {
            if !is_style {
                return None;
            }
            // The shape of the element whose block this is, when it is one of ours.
            if within == Some(Open::Element)
                && let Some(shape) = pattern!(r"^shape\s*:\s*([\w-]+)").exec(content)
                && let Some(shape) = our_shape(shape.or(1))
            {
                let element = self.elements.last_mut()?;
                if can_have_shape(element["kind"].as_str().unwrap_or("")) {
                    element.insert("shape".into(), shape.into());
                }
            }
            return Some(());
        }
        if within.is_none() {
            if content == "vars: {" {
                self.open.push(Open::Vars);
                return Some(());
            }
            if is_style {
                return Some(());
            }
            let title = content
                .strip_prefix(TITLE_KEY)
                .and_then(|rest| rest.strip_prefix(':'));
            if let Some(said) = title {
                let (title, rest) = read_string(trim_start(said))?;
                if self.title.replace(title).is_some() {
                    return None;
                }
                match trim(rest) {
                    "{" => self.open.push(Open::Title),
                    "" => {}
                    _ => return None,
                }
                return Some(());
            }
        }
        if content.ends_with('{') && is_drawn_only(&self.lines, index) {
            self.open.push(Open::Drawn);
            return Some(());
        }
        let (keys, rest) = read_path(content)?;
        let rest = trim_start(rest);
        let operator = ["<->", "<-", "->", "--"]
            .into_iter()
            .find(|operator| rest.starts_with(operator));
        if let Some(operator) = operator {
            if within.is_some() {
                return None;
            }
            let (to, after) = read_path(trim_start(&rest[operator.len()..]))?;
            return self.connection(&keys, &to, trim(after), operator);
        }
        // A box: an element, or the boundary when it holds elements or is dashed.
        let [key] = keys.as_slice() else {
            return None;
        };
        let (label, rest) = read_string(trim_start(rest.strip_prefix(':')?))?;
        if trim(rest) != "{" {
            return None;
        }
        self.block(key, label, index)
    }

    /// The line after one, without the spaces around it.
    fn after(&self, index: usize) -> &'t str {
        self.lines.get(index + 1).map_or("", |line| trim(line))
    }

    fn close(&mut self) -> Option<()> {
        match self.open.pop()? {
            Open::Boundary => {
                let boundary = &mut self.boundaries[self.opened.pop()?];
                if boundary.said.metaclass.is_some() {
                    boundary.uml = Some(boundary.said.uml()?);
                }
            }
            Open::Frame => {
                self.open_frames.pop();
            }
            Open::Element => {
                let element = self.elements.last_mut()?;
                // A class's features as the model keeps them; one its comment says to be what needs more
                // (a pseudostate without its kind) is no UML then.
                if let Some(tidy) = element.get("uml").map(|uml| tidy_uml_element(Some(uml))) {
                    match tidy {
                        Some(uml) => element.insert("uml".into(), uml),
                        None => element.shift_remove("uml"),
                    };
                }
                // A note: a page drawn, a sticky note kept, stuck where its comment says.
                if let Some(on) = self.open_note.take() {
                    element.insert("shape".into(), "stickyNote".into());
                    if let Some(on) = on {
                        element.insert("attachedTo".into(), on.into());
                    }
                }
            }
            _ => {}
        }
        Some(())
    }

    fn variable(&mut self, content: &str) -> Option<()> {
        if let Some(said) = pattern!(r"^notation\s*:\s*(\w+)$").exec(content) {
            if !VIEW_NOTATIONS.contains(&said.or(1)) {
                return None;
            }
            self.notation = Some(said.or(1).to_owned());
            return Some(());
        }
        let level = pattern!(r"^c4-level\s*:\s*(\w+)$").exec(content)?;
        if !["context", "container", "component", "code"].contains(&level.or(1)) {
            return None;
        }
        self.level = Some(level.or(1).to_owned());
        Some(())
    }

    /// The box at an end of a line: inside the boundaries, frames, one step further down each.
    fn end(&self, keys: &[String]) -> Option<String> {
        let is_container = |key: &String| {
            self.boundaries.iter().any(|boundary| boundary.id == *key)
                || key
                    .strip_prefix("frame-")
                    .is_some_and(|id| self.frame_ids.contains_key(id))
        };
        let (last, before) = keys.split_last()?;
        before.iter().all(is_container).then(|| parse_id(last))?
    }

    fn connection(
        &mut self,
        from: &[String],
        to: &[String],
        after: &str,
        operator: &str,
    ) -> Option<()> {
        // Arrowheads at both ends, or none, are a UML relationship's: in a block.
        if operator != "->" && !after.ends_with('{') {
            return None;
        }
        let (mut label, mut colour, mut line) = (None, None, None);
        if !after.is_empty() {
            let mut said = trim_start(after.strip_prefix(':')?);
            if !said.starts_with('{') {
                let (value, rest) = read_string(said)?;
                label = Some(value);
                said = trim(rest);
            }
            // A UML relationship: a block of its own, read line by line.
            if said == "{" {
                self.edge = EdgeRead {
                    from: self.end(from)?,
                    to: self.end(to)?,
                    label,
                    ..EdgeRead::default()
                };
                self.open.push(Open::Edge);
                return Some(());
            }
            // The stroke of the line, as the export writes it: the nearest of our colours; its dash.
            for part in block_parts(said)? {
                if let Some(stroke) = stroke_of(part) {
                    colour = stroke;
                } else {
                    line = line_style(dash_of(part)?);
                }
            }
        }
        let (from, to) = (self.end(from)?, self.end(to)?);
        let made = parse_relationship(from, to, label.as_deref(), true)
            .maybe("colour", colour)
            .maybe("line", line);
        self.relationships.push(made.done());
        Some(())
    }

    /// The block of a frame, a boundary or an element, which opens on a line.
    fn block(&mut self, key: &str, label: String, index: usize) -> Option<()> {
        let within = self.open.last().copied();
        // A frame of the view: its first line says so, and its style.
        let frame = pattern!(r"^#\s*UML frame(?:\s+(\S+))?$").exec(self.after(index));
        if let (Some(said), Some(id)) = (frame, key.strip_prefix("frame-")) {
            let style = said.get(1).map(str::to_owned);
            let is_known = |style: &String| GROUP_STYLES.contains(&style.as_str());
            if !style.as_ref().is_none_or(is_known)
                || id.is_empty()
                || self.frame_ids.contains_key(id)
            {
                return None;
            }
            let parent = self.open_frames.last().copied();
            let at = self.frames.len();
            self.frame_ids.insert(id.to_owned(), at);
            self.frames.push(Frame {
                id: id.to_owned(),
                name: label,
                style,
                parent,
                members: Vec::new(),
                depth: parent.map_or(0, |parent| self.frames[parent].depth + 1),
            });
            self.open_frames.push(at);
            self.open.push(Open::Frame);
            return Some(());
        }
        let id = parse_id(key)?;
        // Whether the block is drawn dashed: the boundary's own style line.
        let is_dashed = pattern!(r"^style\s*:.*stroke-dash").test(self.after(index));
        if within != Some(Open::Frame) && is_dashed {
            // One boundary, or one inside another.
            if self.boundaries.len() > usize::from(within.is_some()) {
                return None;
            }
            let (name, said) = label.split_once('\n')?;
            let kind = pattern!(r"^\[(Software System|Container)\]$").exec(said)?;
            if name.is_empty() {
                return None;
            }
            self.opened.push(self.boundaries.len());
            self.boundaries.push(Boundary {
                id,
                kind: KINDS.iter().find(|(words, _)| *words == kind.or(1))?.1,
                name: name.to_owned(),
                members: Vec::new(),
                uml: None,
                said: UmlSaid::default(),
            });
            self.open.push(Open::Boundary);
            return Some(());
        }
        // What its comments say of it in UML, which its label and fields draw.
        let said = UmlSaid::of_block(&self.lines, index)?;
        self.open_class = pattern!(r"^shape\s*:\s*class$").test(self.after(index));
        self.elements.push(if self.open_class {
            parse_class(&id, &label, &said)?
        } else {
            parse_uml_element(&id, &label, &said)?
        });
        self.open_note = said.note;
        // A member of the boundary whose block it is in, through any frames, and of the frame it
        // stands in.
        if let Some(at) = self.opened.last() {
            self.boundaries[*at].members.push(id.clone());
        }
        if within == Some(Open::Frame) {
            let frame = *self.open_frames.last()?;
            self.frames[frame].members.push(id);
        }
        self.open.push(Open::Element);
        Some(())
    }

    fn done(self) -> Option<Value> {
        if !self.open.is_empty() {
            return None;
        }
        let mut interaction = None;
        if let Some((json, line)) = self.outline {
            let links: Vec<outline::Link> = self.relationships.iter().map(link_of).collect();
            let ids = self.elements.iter().filter_map(|one| one["id"].as_str());
            interaction = Some(outline::interaction(json, &links, &ids.collect(), line).ok()?);
        }
        // Outer frames first.
        let ids: Vec<String> = self.frames.iter().map(|frame| frame.id.clone()).collect();
        let mut frames = self.frames;
        frames.sort_by_key(|frame| frame.depth);
        let frames: Vec<Value> = frames
            .into_iter()
            .map(|frame| {
                Fields::default()
                    .set("id", frame.id)
                    .set("name", frame.name)
                    .maybe("style", frame.style)
                    .maybe("parent", frame.parent.map(|parent| ids[parent].clone()))
                    .set("members", frame.members)
                    .done()
            })
            .collect();
        let mut boundaries = self.boundaries;
        let boundary = boundaries.pop().map(Boundary::done);
        Some(
            Fields::default()
                .set("level", self.level?)
                .maybe("title", self.title)
                .set("elements", self.elements)
                .set("relationships", self.relationships)
                .maybe("boundary", boundary)
                .maybe("enclosing", boundaries.pop().map(Boundary::done))
                .maybe("notation", self.notation)
                .maybe("frames", (!frames.is_empty()).then_some(frames))
                .maybe("interaction", interaction)
                .done(),
        )
    }
}

/// A line of a communication diagram, its label and its technology in rows.
fn link_of(relationship: &Value) -> outline::Link {
    let text = |key: &str| relationship.get(key).and_then(Value::as_str);
    let mut rows = Vec::new();
    if let Some(label) = text("label") {
        rows.extend(label.split('\n').map(str::to_owned));
    }
    if let Some(technology) = text("technology") {
        rows.extend(format!("[{technology}]").split('\n').map(str::to_owned));
    }
    outline::Link {
        from: text("from").unwrap_or("").to_owned(),
        to: text("to").unwrap_or("").to_owned(),
        rows,
    }
}

/// A column of a table: `"id": "uuid" {constraint: primary_key}`.
fn read_column(table: &mut Json, content: &str) -> Option<()> {
    let (name, rest) = read_string(content)?;
    let (of, rest) = read_string(trim_start(trim_start(rest).strip_prefix(':')?))?;
    let said = trim(rest);
    let mut key = None;
    if !said.is_empty() {
        let constraint = pattern!(r"^\{\s*constraint\s*:\s*([\w-]+)\s*\}$").exec(said)?;
        key = match constraint.or(1) {
            "primary_key" => Some("primary"),
            "foreign_key" => Some("foreign"),
            "unique" => Some("unique"),
            _ => None,
        };
    }
    let column = Fields::default()
        .set("name", name)
        .maybe("type", (!of.is_empty()).then_some(of))
        .maybe("key", key)
        .done();
    add_to(table, "columns", column)
}
