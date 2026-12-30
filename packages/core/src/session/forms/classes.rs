//! What a class says in the form of its box (J89), as apps/web `canvas/umlForm.ts` has it: a class
//! diagram's kinds, each feature a line of text as UML writes it, a row each. The rows of what is there
//! keep what they were made from while nobody changes them. The other kinds of UML are not known here yet.

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use super::super::Fault;
use super::super::read::profiles_of;
use super::{STYLE, field, text_in};
use crate::display::notation::{print_attribute, print_operation};
use crate::import::members::{is_operation_text, parse_attribute, parse_operation};
use crate::js::trim;
use crate::model::Workspace;
use crate::uml_data::{element_has, tidy_tagged_values};

/// The kinds whose form is known here: those of a class diagram.
const KNOWN: [&str; 4] = ["Class", "Interface", "Enumeration", "DataType"];

pub(super) fn is_known(kind: &str) -> bool {
    KNOWN.contains(&kind)
}

/// Whether the workspace has stereotypes of a profile: a box in UML is offered them and asked for the
/// values of their tags (UML 15/15), which the form does not know yet.
pub(super) fn is_profiled(ws: &Workspace) -> bool {
    (profiles_of(ws).iter()).any(|profile| !profile.stereotypes.is_empty())
}

/// What the fields of a class hold, as `UmlForm` has it: features as lines of text.
#[derive(Default)]
pub(super) struct ClassForm {
    is_abstract: bool,
    stereotypes: String,
    literals: Vec<String>,
    attributes: Vec<String>,
    operations: Vec<String>,
    provided: String,
    required: String,
    /// The fields asked once: they stay in the form while another kind is tried.
    held: Vec<&'static str>,
}

const ABSTRACT: &str = "uml.isAbstract";
const STEREOTYPES: &str = "uml.stereotypes";
const LITERALS: &str = "uml.literals";
const ATTRIBUTES: &str = "uml.attributes";
const OPERATIONS: &str = "uml.operations";
const PROVIDED: &str = "uml.provided";
const REQUIRED: &str = "uml.required";
/// In the order the form holds them.
const IDS: [&str; 7] = [
    ABSTRACT,
    STEREOTYPES,
    LITERALS,
    ATTRIBUTES,
    OPERATIONS,
    PROVIDED,
    REQUIRED,
];

/// The fields a kind asks.
fn asks(kind: &str) -> impl Fn(&str) -> bool + '_ {
    let interfaces = element_has(kind, "provided");
    move |id| match id {
        LITERALS => kind == "Enumeration",
        PROVIDED | REQUIRED => interfaces,
        _ => true,
    }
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

/// The rows that say something.
fn said(rows: &[String]) -> impl Iterator<Item = &str> {
    rows.iter()
        .map(|row| trim(row))
        .filter(|row| !row.is_empty())
}

impl ClassForm {
    /// `umlFormOf`.
    pub fn of(uml: Option<&Value>) -> Self {
        let printed = |part, print: fn(&Value) -> String| listed(uml, part).iter().map(print);
        Self {
            is_abstract: uml.is_some_and(|uml| uml["isAbstract"] == true),
            stereotypes: texts(listed(uml, "stereotypes")).join(", "),
            literals: texts(listed(uml, "literals"))
                .into_iter()
                .map(String::from)
                .collect(),
            attributes: printed("attributes", attribute_row).collect(),
            operations: printed("operations", operation_row).collect(),
            provided: texts(listed(uml, "provided")).join(", "),
            required: texts(listed(uml, "required")).join(", "),
            held: Vec::new(),
        }
    }

    pub fn typed(&mut self, form: &Map<String, Value>) {
        for id in IDS {
            let Some(now) = form.get(id) else { continue };
            self.held.push(id);
            let text = || text_in(form, id).unwrap_or_default();
            let rows = || {
                let rows = now.as_array().into_iter().flatten();
                rows.map(|row| row.as_str().unwrap_or_default().to_string())
                    .collect()
            };
            match id {
                ABSTRACT => self.is_abstract = now == true,
                STEREOTYPES => self.stereotypes = text(),
                LITERALS => self.literals = rows(),
                ATTRIBUTES => self.attributes = rows(),
                OPERATIONS => self.operations = rows(),
                PROVIDED => self.provided = text(),
                _ => self.required = text(),
            }
        }
    }

    /// The box is of this kind: its fields are in the form, its compartments with a row to type into
    /// (`umlMade`).
    pub fn made(&mut self, kind: &str) {
        let asks = asks(kind);
        self.held.extend(IDS.iter().filter(|id| asks(id)));
        for (id, rows) in [
            (LITERALS, &mut self.literals),
            (ATTRIBUTES, &mut self.attributes),
            (OPERATIONS, &mut self.operations),
        ] {
            if asks(id) && rows.is_empty() {
                rows.push(String::new());
            }
        }
    }

    /// What its fields say, by their ids.
    pub fn held(&self) -> impl Iterator<Item = (&'static str, Value)> + '_ {
        IDS.iter().filter(|id| self.held.contains(id)).map(|id| {
            let says = match *id {
                ABSTRACT => json!(self.is_abstract),
                STEREOTYPES => json!(self.stereotypes),
                LITERALS => json!(self.literals),
                ATTRIBUTES => json!(self.attributes),
                OPERATIONS => json!(self.operations),
                PROVIDED => json!(self.provided),
                _ => json!(self.required),
            };
            (*id, says)
        })
    }

    /// `umlOfForm`: what the form says a box of this kind is in UML. A row that is as it was keeps the
    /// feature it was made from (`before`); one that reads as no feature is kept as its name.
    pub fn said(&self, kind: &str, before: Option<&Value>) -> Value {
        let kept = |part, print: fn(&Value) -> String| -> HashMap<String, Value> {
            let all = listed(before, part).iter();
            all.map(|feature| (print(feature), feature.clone()))
                .collect()
        };
        let named = |line: &str| json!({ "name": line });
        let (attributes, operations) = (
            kept("attributes", attribute_row),
            kept("operations", operation_row),
        );
        let attribute = |line: &str| {
            let was = attributes.get(line).cloned();
            was.or_else(|| {
                (!is_operation_text(line))
                    .then(|| parse_attribute(line, false))
                    .flatten()
            })
            .unwrap_or_else(|| named(line))
        };
        let operation = |line: &str| {
            let was = operations.get(line).cloned();
            was.or_else(|| parse_operation(line, false))
                .or_else(|| parse_operation(&format!("{line}()"), false))
                .unwrap_or_else(|| named(line))
        };
        let stereotypes: Vec<Value> = names(&self.stereotypes)
            .into_iter()
            .map(Value::from)
            .collect();
        let tagged = before.and_then(|uml| uml.get("taggedValues"));
        let tagged = tidy_tagged_values(tagged, &stereotypes);

        let mut uml = json!({ "metaclass": kind });
        if self.is_abstract {
            uml["isAbstract"] = json!(true);
        }
        uml["stereotypes"] = Value::Array(stereotypes);
        uml["attributes"] = said(&self.attributes).map(attribute).collect();
        uml["operations"] = said(&self.operations).map(operation).collect();
        uml["literals"] = json!(said(&self.literals).collect::<Vec<_>>());
        for (part, typed) in [("provided", &self.provided), ("required", &self.required)] {
            let names = names(typed);
            if !names.is_empty() {
                uml[part] = json!(names);
            }
        }
        if let Some(visibility) = before.and_then(|uml| uml.get("visibility")) {
            uml["visibility"] = visibility.clone();
        }
        if let Some(tagged) = tagged {
            uml["taggedValues"] = tagged;
        }
        uml
    }
}

/// `saysInUml`: what a kind asks beside its name, before what it is for.
pub(super) fn fields(kind: &str) -> Vec<Value> {
    let asks = asks(kind);
    let all = [
        (
            STEREOTYPES,
            "text",
            "Stereotypes",
            json!({ "hint": "Stereotypes, e.g. entity, remote" }),
        ),
        (
            LITERALS,
            "rows",
            "Literals",
            json!({ "row": "Literal", "hint": "RED" }),
        ),
        (
            ATTRIBUTES,
            "rows",
            "Attributes",
            json!({ "row": "Attribute", "hint": "-id: UUID [0..1]" }),
        ),
        (
            OPERATIONS,
            "rows",
            "Operations",
            json!({ "row": "Operation", "hint": "+place(items: Item [*]): Order" }),
        ),
        (
            PROVIDED,
            "text",
            "Provided interfaces",
            json!({ "hint": "Provided interfaces, e.g. IOrders" }),
        ),
        (
            REQUIRED,
            "text",
            "Required interfaces",
            json!({ "hint": "Required interfaces, e.g. IPayments" }),
        ),
    ];
    all.into_iter()
        .filter(|(id, ..)| asks(id))
        .map(|(id, shown, label, more)| field(id, shown, label, more))
        .collect()
}

pub(super) fn abstract_field() -> Value {
    field(ABSTRACT, "check", "Abstract", json!({ "under": STYLE }))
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
