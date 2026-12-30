//! What a box says in UML in its form (J89, J105, J109, J110, J111, J113, J116), as apps/web `canvas/umlForm.ts`
//! and `session/boxFormMenu.ts` have it: each kind its own parts, a feature or a slot a line of text as UML
//! writes it, a row each. The rows of what is there keep what they were made from while nobody changes them.
//! The stereotypes of the workspace's profiles are offered, and each asks for the values of its tags.

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use super::super::Fault;
use super::super::diagram::{applied_at, specializes};
use super::super::read::{Stereotype, profiles_of};
use super::choices::{choice, pseudostates};
use super::{STYLE, field, text_in};
use crate::display::notation::{print_attribute, print_operation, print_slot};
use crate::import::members::{is_operation_text, parse_attribute, parse_operation};
use crate::imported_interactions::named_interactions;
use crate::js::trim;
use crate::model::Workspace;
use crate::ocl::objects::{generalization_chain, is_classifier, metaclass};
use crate::ocl::{Unread, parse_document};
use crate::uml::uml_shape;
use crate::uml_data::{element_has, tidy_slot, tidy_tagged_values};

#[derive(Clone, Copy, PartialEq)]
enum As {
    Flag,
    Text,
    /// Names with commas between them.
    Names,
    Rows,
}
use As::{Flag, Names, Rows, Text};

/// The parts a form asks for, in the order it holds them.
const PARTS: [(&str, As); 15] = [
    ("isAbstract", Flag),
    ("kind", Text),
    ("stereotypes", Names),
    ("applied", Flag),
    ("literals", Rows),
    ("classifier", Text),
    ("slots", Rows),
    ("attributes", Rows),
    ("operations", Rows),
    ("type", Text),
    ("multiplicity", Text),
    ("interaction", Text),
    ("provided", Names),
    ("required", Names),
    ("specification", Text),
];

/// What the id of a tag's value starts with; its stereotype and its name follow, as JSON.
const TAGGED: &str = "uml.taggedValues";

/// The stereotypes of the workspace's profiles (UML 15/15), each with whether its profile is applied at a box
/// (`stereotypesOffered`).
pub(super) fn stereotypes_at(ws: &Workspace, at: &str) -> Vec<(Stereotype, bool)> {
    let of = |profile: super::super::read::Profile| {
        let applied = applied_at(ws, &profile, at);
        let all = profile.stereotypes.into_iter();
        all.map(move |stereotype| (stereotype, applied))
    };
    profiles_of(ws).into_iter().flat_map(of).collect()
}

fn fits(stereotype: &Stereotype, kind: &str) -> bool {
    let mut extends = stereotype.extends.iter();
    extends.any(|(general, _)| specializes(kind, general))
}

/// `hasCompartments`: a use case diagram shows none, and a metaclass is its name alone.
fn has_compartments(kind: &str) -> bool {
    is_classifier(Some(kind)) && !matches!(kind, "Actor" | "UseCase" | "Metaclass")
}

/// Whether the form of a kind asks for a part.
fn asks(kind: &str, part: &str) -> bool {
    match part {
        "stereotypes" => true,
        "isAbstract" => is_classifier(Some(kind)),
        "literals" => kind == "Enumeration",
        "attributes" | "operations" => has_compartments(kind),
        _ => element_has(kind, part),
    }
}

/// The outline a kind picked in UML gives its box (`umlMade`), `''` for most; none for a vertex of a state
/// machine, which keeps the one that says what it is.
pub(super) fn outline(kind: &str) -> Option<&'static str> {
    match kind {
        "" | "State" | "FinalState" | "Pseudostate" => None,
        "UseCase" => Some("circle"),
        _ => Some(uml_shape(Some(&json!({ "metaclass": kind }))).unwrap_or_default()),
    }
}

/// `classesOffered`: the classes an object can be of (J110), each with its attributes and those it inherits.
fn classes(ws: &Workspace) -> impl Iterator<Item = (&str, Vec<&str>)> {
    let kind = |uml| metaclass(uml).filter(|kind| !matches!(*kind, "Actor" | "UseCase"));
    let all = ws.model.objects.iter();
    let classes = all.filter(move |one| is_classifier(kind(one.uml.as_ref())));
    classes.map(|one| {
        let chain = generalization_chain(ws, &one.id);
        let all = (chain.into_iter()).flat_map(|of| listed(of.uml.as_ref(), "attributes"));
        (&*one.name, all.filter_map(|a| a["name"].as_str()).collect())
    })
}

fn listed<'a>(uml: Option<&'a Value>, part: &str) -> &'a [Value] {
    let list = uml.and_then(|uml| uml.get(part)).and_then(Value::as_array);
    list.map_or(&[], Vec::as_slice)
}

fn texts(list: &[Value]) -> Vec<&str> {
    list.iter().filter_map(Value::as_str).collect()
}

/// Names with commas between them, as typed, each once trimmed.
fn names(said: &str) -> Vec<&str> {
    let all = said.split(',').map(trim);
    all.filter(|name| !name.is_empty()).collect()
}

/// `parseSlot`: `total = 42`, or a feature alone.
fn parse_slot(line: &str) -> Option<Value> {
    tidy_slot(&match line.split_once('=') {
        Some((feature, value)) => json!({ "feature": feature, "value": value }),
        None => json!({ "feature": line }),
    })
}

/// The marks before a feature that its card shows by its style.
fn marked(feature: &Value, marks: &[(&str, &str)], said: String) -> String {
    let marks = marks.iter().filter(|(key, _)| feature[*key] == true);
    let marks: String = marks.map(|(_, mark)| *mark).collect();
    marks + &said
}

/// `printAttribute`.
fn attribute_row(attribute: &Value) -> String {
    let marks = [("isStatic", "{static} ")];
    marked(attribute, &marks, print_attribute(attribute))
}

/// `printOperation`.
fn operation_row(operation: &Value) -> String {
    let marks = [("isStatic", "{static} "), ("isAbstract", "{abstract} ")];
    marked(operation, &marks, print_operation(operation))
}

/// How a row of a part is written.
fn printer(part: &str) -> fn(&Value) -> String {
    match part {
        "attributes" => attribute_row,
        "operations" => operation_row,
        "slots" => print_slot,
        _ => |said| said.as_str().unwrap_or_default().to_string(),
    }
}

/// What the fields of a box in UML hold, as `UmlForm` has it: features as lines of text.
#[derive(Default)]
pub(super) struct UmlForm {
    said: HashMap<&'static str, Value>,
    /// The parts asked for once: they stay in the form while another kind is tried.
    held: Vec<&'static str>,
    /// The values of its tags as it came, and those asked for once: the stereotype, the tag, what it says.
    tagged: Map<String, Value>,
    tags: Vec<(String, String, String)>,
}

impl UmlForm {
    /// `umlFormOf`.
    pub fn of(uml: Option<&Value>) -> Self {
        let says = |(part, shown): (&'static str, As)| {
            let says = match (part, shown) {
                // Of a profile alone: another that is made one is applied (`umlMade`).
                ("applied", _) => (uml.filter(|uml| uml["metaclass"] == "Profile"))
                    .map_or(Value::Null, |uml| json!(uml[part] == true)),
                (_, Flag) => json!(uml.is_some_and(|uml| uml[part] == true)),
                (_, Text) => {
                    let said = uml.and_then(|uml| uml[part].as_str());
                    json!(said.unwrap_or_default())
                }
                (_, Names) => json!(texts(listed(uml, part)).join(", ")),
                (_, Rows) => listed(uml, part).iter().map(printer(part)).collect(),
            };
            (part, says)
        };
        Self {
            said: PARTS.into_iter().map(says).collect(),
            held: Vec::new(),
            tagged: (uml.and_then(|uml| uml["taggedValues"].as_object()))
                .cloned()
                .unwrap_or_default(),
            tags: Vec::new(),
        }
    }

    pub fn typed(&mut self, form: &Map<String, Value>) {
        for (part, shown) in PARTS {
            let id = format!("uml.{part}");
            let Some(now) = form.get(&id) else { continue };
            let says = match shown {
                Flag => json!(now == true),
                Text | Names => json!(text_in(form, &id)),
                Rows => {
                    let rows = now.as_array().into_iter().flatten();
                    rows.map(|row| row.as_str().unwrap_or_default()).collect()
                }
            };
            self.said.insert(part, says);
            self.held.push(part);
        }
        for (id, now) in form {
            let of = id.strip_prefix(TAGGED).map(serde_json::from_str);
            if let Some(Ok((stereotype, tag))) = of {
                let says = now.as_str().unwrap_or_default().to_string();
                self.tags.push((stereotype, tag, says));
            }
        }
    }

    /// The tags asked for: of each stereotype it has, by the one that extends its kind, else any of that name.
    fn tags_of<'s>(
        &self,
        kind: &str,
        stereotypes: &'s [(Stereotype, bool)],
    ) -> Vec<(&'s str, &'s Value)> {
        let mut has = names(self.text("stereotypes"));
        let mut tags: Vec<(&str, &Value)> = Vec::new();
        while !has.is_empty() {
            let name = has.remove(0);
            has.retain(|one| *one != name);
            let named = || (stereotypes.iter().map(|(one, _)| one)).filter(|one| one.name == name);
            let of = named()
                .find(|one| fits(one, kind))
                .or_else(|| named().next());
            for tag in of.and_then(|of| of.tags.as_array()).into_iter().flatten() {
                match tags
                    .iter_mut()
                    .find(|(of, one)| *of == name && one["name"] == tag["name"])
                {
                    // One named twice is one field, as the later one says it.
                    Some(one) => one.1 = tag,
                    None => tags.push((&of.expect("its tags").name, tag)),
                }
            }
        }
        tags
    }

    /// The box is of this kind: its fields are in the form, its compartments with a row to type into, a
    /// pseudostate is an initial one, and a new profile is applied to the workspace (`umlMade`).
    pub fn made(&mut self, kind: &str, stereotypes: &[(Stereotype, bool)]) {
        let asked = PARTS.iter().map(|(part, _)| *part);
        self.held.extend(asked.filter(|part| asks(kind, part)));
        for part in ["literals", "attributes", "operations"] {
            if asks(kind, part) && self.rows(part).next().is_none() {
                self.said.insert(part, json!([""]));
            }
        }
        if asks(kind, "kind") && self.text("kind").is_empty() {
            self.said.insert("kind", json!("initial"));
        }
        if asks(kind, "applied") && self.said["applied"].is_null() {
            self.said.insert("applied", json!(true));
        }
        for (stereotype, tag) in self.tags_of(kind, stereotypes) {
            let name = tag["name"].as_str().unwrap_or_default();
            if (self.tags.iter()).any(|(of, one, _)| of == stereotype && one == name) {
                continue;
            }
            let had = self.tagged.get(stereotype).and_then(|of| of.get(name));
            let says = had.and_then(Value::as_str).unwrap_or_default().to_string();
            (self.tags).push((stereotype.to_string(), name.to_string(), says));
        }
    }

    /// `slotsToFill`: once the class of an object is one of the workspace's, each attribute that has no slot
    /// yet gets a row to fill in, `total = `. Those another class gave and nobody filled go again: of one whose
    /// name was typed on the way, and of the one it was of as its form opened, whose empty slot is `total`.
    pub fn fill_slots(&mut self, ws: &Workspace, kind: &str, before: Option<&Value>) {
        if !element_has(kind, "slots") {
            return;
        }
        let classes: Vec<(&str, Vec<&str>)> = classes(ws).collect();
        let attributes_of = |of: &str| {
            let class = classes.iter().find(|(name, _)| *name == trim(of));
            class.map_or(&[][..], |(_, attributes)| attributes)
        };
        let own = attributes_of(self.text("classifier"));
        let was = attributes_of(
            before
                .and_then(|uml| uml["classifier"].as_str())
                .unwrap_or(""),
        );
        let is_left = |row: &str| {
            let Some(slot) = parse_slot(row).filter(|slot| slot.get("value").is_none()) else {
                return false;
            };
            let gave = |of: &[&str]| of.iter().any(|name| slot["feature"] == *name);
            let gave_it = match row.contains('=') {
                true => classes.iter().any(|(_, attributes)| gave(attributes)),
                false => gave(was),
            };
            gave_it && !gave(own)
        };
        let had = self.rows("slots").count();
        let said: Vec<&str> = self.rows("slots").filter(|row| !is_left(row)).collect();
        let filled: Vec<Value> = said.iter().copied().filter_map(parse_slot).collect();
        // One of its general class's that it has itself too is one slot.
        let mut missing: Vec<String> = Vec::new();
        for name in own {
            let row = format!("{name} = ");
            if !missing.contains(&row) && !filled.iter().any(|slot| slot["feature"] == *name) {
                missing.push(row);
            }
        }
        if said.len() < had || !missing.is_empty() {
            let said = said.into_iter().filter(|row| !trim(row).is_empty());
            let rows: Value = said.chain(missing.iter().map(String::as_str)).collect();
            self.said.insert("slots", rows);
        }
    }

    /// `saysOcl`: a constraint is its OCL (J113); where that does not parse is a hint, not a refusal.
    pub fn ocl(&self) -> Value {
        let mut more = json!({ "hint": "inv: self.age >= 0" });
        if let Some(problem) = problem_in(self.text("specification")) {
            more["problem"] = json!(problem);
        }
        more["asks"] = json!("form");
        field("uml.specification", "lines", "Constraint", more)
    }

    /// What its fields say, by their ids.
    pub fn held(&self) -> impl Iterator<Item = (String, Value)> + '_ {
        let held = PARTS.iter().filter(|(part, _)| self.held.contains(part));
        let parts = held.map(|(part, _)| (format!("uml.{part}"), self.said[part].clone()));
        let tags = self.tags.iter();
        parts.chain(tags.map(|(of, tag, says)| (tag_id(of, tag), json!(says))))
    }

    /// The values of its tags: those it came with, and over them what the form says.
    fn tags_said(&self) -> Value {
        let mut all = self.tagged.clone();
        for (stereotype, tag, says) in &self.tags {
            let of = all.entry(stereotype.as_str()).or_insert_with(|| json!({}));
            of[tag] = json!(says);
        }
        Value::Object(all)
    }

    pub(super) fn text(&self, part: &str) -> &str {
        let said = self.said.get(part).and_then(Value::as_str);
        said.unwrap_or_default()
    }

    fn rows(&self, part: &str) -> impl Iterator<Item = &str> {
        let rows = self.said.get(part).and_then(Value::as_array);
        rows.into_iter().flatten().filter_map(Value::as_str)
    }

    fn is(&self, part: &str) -> bool {
        self.said.get(part) == Some(&Value::Bool(true))
    }

    /// `umlOfForm`: what the form says a box of this kind is in UML, each part where the web has it. What it
    /// has no field for stays while the kind does.
    pub fn said(&self, kind: &str, before: Option<&Value>) -> Value {
        let mut uml = Map::from_iter([("metaclass".to_string(), json!(kind))]);
        let mut put = |part: &str, said: Value| uml.insert(part.to_string(), said);
        let had = |part| before.and_then(|before| before.get(part));
        let stereotypes: Vec<Value> = (names(self.text("stereotypes")).into_iter())
            .map(Value::from)
            .collect();
        let tagged = tidy_tagged_values(Some(&self.tags_said()), &stereotypes);

        let is_class = is_classifier(Some(kind));
        if is_class {
            if self.is("isAbstract") {
                put("isAbstract", json!(true));
            }
            put("stereotypes", Value::Array(stereotypes));
            for part in ["attributes", "operations", "literals"] {
                put(part, self.rows_said(part, before));
            }
        } else {
            let same = before.is_some_and(|before| before["metaclass"] == kind);
            for part in [
                "visibility",
                "isAbstract",
                "attributes",
                "operations",
                "literals",
            ] {
                if let Some(said) = had(part).filter(|_| same) {
                    put(part, said.clone());
                }
            }
            if asks(kind, "kind") {
                // The form's, else the one it had, else an initial one (J105).
                let picked = Some(json!(self.text("kind"))).filter(|kind| kind != "");
                let which = picked.or_else(|| had("kind").cloned());
                put("kind", which.unwrap_or_else(|| json!("initial")));
            }
            put("stereotypes", Value::Array(stereotypes));
        }
        // What is typed stays with the box only where its kind has it (`tidy_uml_element`).
        let own: &[&str] = if asks(kind, "slots") {
            &["classifier", "slots"]
        } else if asks(kind, "specification") {
            &["specification"]
        } else {
            &[
                "type",
                "multiplicity",
                "provided",
                "required",
                "interaction",
            ]
        };
        for part in own {
            let said = match *part {
                "slots" => self.rows_said(part, before),
                "provided" | "required" => json!(names(self.text(part))),
                "interaction" if !asks(kind, part) => continue,
                _ => json!(trim(self.text(part))),
            };
            if said != "" && said != json!([]) {
                put(part, said);
            }
        }
        // A constraint keeps the connection it constrains (#42).
        if let Some(connection) = had("connection").filter(|_| asks(kind, "specification")) {
            put("connection", connection.clone());
        }
        if let Some(visibility) = had("visibility").filter(|_| is_class) {
            put("visibility", visibility.clone());
        }
        if let Some(tagged) = tagged {
            put("taggedValues", tagged);
        }
        if asks(kind, "applied") && self.is("applied") {
            put("applied", json!(true));
        }
        Value::Object(uml)
    }

    /// The rows of a part that say something, one as it was what it was made from; one that reads as no
    /// feature is kept as its name.
    fn rows_said(&self, part: &str, before: Option<&Value>) -> Value {
        let print = printer(part);
        let was: HashMap<String, &Value> = (listed(before, part).iter())
            .map(|feature| (print(feature), feature))
            .collect();
        let read = |row: &str| {
            let row = trim(row);
            if row.is_empty() {
                return None;
            }
            if let Some(was) = was.get(row) {
                return Some((*was).clone());
            }
            let named = || json!({ "name": row });
            match part {
                "literals" => Some(json!(row)),
                "slots" => parse_slot(row),
                "attributes" if is_operation_text(row) => Some(named()),
                "attributes" => Some(parse_attribute(row, false).unwrap_or_else(named)),
                _ => {
                    let read = parse_operation(row, false);
                    let read = read.or_else(|| parse_operation(&format!("{row}()"), false));
                    Some(read.unwrap_or_else(named))
                }
            }
        };
        self.rows(part).filter_map(read).collect()
    }
}

/// The id of a tag's value (`tagField`): any text can be in the names of both.
fn tag_id(stereotype: &str, tag: &str) -> String {
    format!("{TAGGED}{}", json!([stereotype, tag]))
}

/// `constraintProblem`: where OCL does not parse, in a sentence; nothing while it parses or says nothing.
fn problem_in(specification: &str) -> Option<String> {
    if trim(specification).is_empty() {
        return None;
    }
    match parse_document(specification) {
        Err(Unread::Problem(at)) => Some(format!(
            "Does not parse at line {}, column {}: {}",
            at.line, at.column, at.message
        )),
        // What the core does not read it says once it is saved.
        Ok(_) | Err(Unread::Stop(_)) => None,
    }
}

/// `stereotypesIn`: the field of its stereotypes with those a press gives it, and the tags of those it has.
fn stereotypes_in(form: &UmlForm, kind: &str, stereotypes: &[(Stereotype, bool)]) -> Vec<Value> {
    let has = names(form.text("stereotypes"));
    let mut more = json!({ "hint": "Stereotypes, e.g. entity, remote" });
    let mut offered: Vec<&str> = Vec::new();
    for (stereotype, applied) in stereotypes {
        let name = stereotype.name.as_str();
        if *applied && fits(stereotype, kind) && !has.contains(&name) && !offered.contains(&name) {
            offered.push(name);
        }
    }
    if !offered.is_empty() {
        let offer = |name: &&str| {
            let all = [&has[..], &[*name]].concat();
            json!({
                "value": all.join(", "),
                "label": format!("«{name}»"),
                "title": format!("Give it the stereotype «{name}»"),
                "says": format!("Apply «{name}»"),
            })
        };
        more["offers"] = offered.iter().map(offer).collect();
    }
    // Another stereotype has other tags.
    if !stereotypes.is_empty() {
        more["asks"] = json!("form");
    }
    let mut all = vec![field("uml.stereotypes", "text", "Stereotypes", more)];
    for (stereotype, tag) in form.tags_of(kind, stereotypes) {
        let (of_type, default) = (tag["type"].as_str(), tag["defaultValue"].as_str());
        let mut more = Map::new();
        if let Some(hint) = default.or(of_type).filter(|hint| !hint.is_empty()) {
            more.insert("hint".into(), json!(hint));
        }
        let default = default.map(|default| format!("default {default}"));
        let title: Vec<&str> = (of_type.into_iter().chain(default.as_deref()))
            .filter(|said| !said.is_empty())
            .collect();
        if !title.is_empty() {
            more.insert("title".into(), json!(title.join(", ")));
        }
        let group = json!({ "label": format!("«{stereotype}»"), "says": format!("Tagged values of «{stereotype}»") });
        more.insert("group".into(), group);
        let name = tag["name"].as_str().unwrap_or_default();
        let id = tag_id(stereotype, name);
        all.push(field(&id, "text", name, Value::Object(more)));
    }
    all
}

/// `saysInUml`: what a kind asks beside its name and a constraint's OCL, before what it is for.
pub(super) fn fields(
    ws: &Workspace,
    form: &UmlForm,
    kind: &str,
    stereotypes: &[(Stereotype, bool)],
) -> Vec<Value> {
    let hinted = |hint: &str| json!({ "hint": hint });
    let rows = |row: &str, hint: &str| json!({ "row": row, "hint": hint });
    let mut all = Vec::new();
    all.extend(stereotypes_in(form, kind, stereotypes));
    let mut ask = |part: &str, shown, label, more: &dyn Fn() -> Value| {
        if asks(kind, part) {
            all.push(field(&format!("uml.{part}"), shown, label, more()));
        }
    };
    ask(
        "applied",
        "check",
        "Applied to the workspace",
        &|| json!({}),
    );
    ask("literals", "rows", "Literals", &|| rows("Literal", "RED"));
    ask("classifier", "text", "Instance of", &|| {
        let mut suggests: Vec<&str> = Vec::new();
        for (name, _) in classes(ws) {
            if !suggests.contains(&name) {
                suggests.push(name);
            }
        }
        json!({ "hint": "Instance of, e.g. Order", "suggests": suggests, "asks": "form" })
    });
    ask("slots", "rows", "Slots", &|| rows("Slot", "total = 42"));
    ask("attributes", "rows", "Attributes", &|| {
        rows("Attribute", "-id: UUID [0..1]")
    });
    ask("operations", "rows", "Operations", &|| {
        rows("Operation", "+place(items: Item [*]): Order")
    });
    ask("type", "text", "Type", &|| hinted("Type, e.g. Engine"));
    ask("multiplicity", "text", "Multiplicity", &|| hinted("1..*"));
    ask("interaction", "choice", "Interaction", &|| {
        let new = choice("", "A new one, made when it is opened", None);
        let named = named_interactions(ws).map(|(id, name)| choice(id, name, None));
        json!({ "choices": std::iter::once(new).chain(named).collect::<Vec<_>>() })
    });
    ask("provided", "text", "Provided interfaces", &|| {
        hinted("Provided interfaces, e.g. IOrders")
    });
    ask("required", "text", "Required interfaces", &|| {
        hinted("Required interfaces, e.g. IPayments")
    });
    all
}

/// What stands beside its kind: which vertex of a state machine it is (J105), and whether it is abstract.
pub(super) fn beside_its_kind(kind: &str) -> Vec<Value> {
    let mut all = Vec::new();
    if asks(kind, "kind") {
        let more = json!({ "choices": pseudostates(), "under": STYLE });
        all.push(field("uml.kind", "choice", "Pseudostate kind", more));
    }
    if asks(kind, "isAbstract") {
        let more = json!({ "under": STYLE });
        all.push(field("uml.isAbstract", "check", "Abstract", more));
    }
    all
}

/// `rowsPasted`: `{text, at, rows}`, several lines pasted into the row `at` of a compartment → the rows
/// then and the one that gets the cursor, `null` where the field takes the text itself.
pub(in super::super) fn rows_pasted(asked: &Value) -> Result<Value, Fault> {
    let rows = asked["rows"].as_array().map_or(&[][..], Vec::as_slice);
    let at = asked["at"].as_u64().map(|at| at as usize);
    let Some((at, row)) = at.and_then(|at| Some((at, rows.get(at)?))) else {
        return Err(Fault::Refused(format!(
            "The form has no row {}.",
            asked["at"]
        )));
    };
    let text = asked["text"].as_str().unwrap_or("");
    let lines: Vec<Value> = lines_of(text).map(Value::from).collect();
    if lines.len() < 2 {
        return Ok(Value::Null);
    }
    let from = if row == "" { at } else { at + 1 };
    let focus = from + lines.len() - 1;
    let rows = [&rows[..from], &lines, &rows[at + 1..]].concat();
    Ok(json!({ "rows": rows, "focus": focus }))
}

fn lines_of(text: &str) -> impl Iterator<Item = &str> {
    text.split('\n').map(trim).filter(|line| !line.is_empty())
}
