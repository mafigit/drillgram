//! What a box says in SysML v2 in its form (J140, J176), as apps/web `canvas/sysmlForm.ts` and
//! `session/boxFormMenu.ts` have it: each kind its own parts (`sysml_data.rs`), a feature, a constraint, a
//! stakeholder a row of text as SysML writes it. A row nobody changed keeps what it was made from; how a
//! typed one is read stands in `sysml_rows.rs`.

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use super::choices::choice;
use super::sysml_rows::{
    parse_constraint, parse_feature, print_feature, print_stakeholder, stakeholder,
};
use super::{field, text_in};
use crate::display::notation::{print_frame, print_sysml_constraint};
use crate::js::trim;
use crate::sysml_data::{element_has, shape, tidy_element};

#[derive(Clone, Copy, PartialEq)]
enum As {
    Flag,
    Text,
    Rows,
}
use As::{Flag, Rows, Text};

/// The parts a form asks for, in its order. The rest of a box's data comes from an import or the model.
const PARTS: [(&str, As); 26] = [
    ("isAbstract", Flag),
    ("isParallel", Flag),
    ("type", Text),
    ("multiplicity", Text),
    ("direction", Text),
    ("isParameter", Flag),
    ("attributes", Rows),
    ("ports", Rows),
    ("subject", Text),
    ("require", Rows),
    ("assume", Rows),
    ("stakeholders", Rows),
    ("concerns", Rows),
    ("frames", Rows),
    ("expression", Text),
    ("parameters", Rows),
    ("entry", Text),
    ("do", Text),
    ("exit", Text),
    ("payload", Text),
    ("via", Text),
    ("receiver", Text),
    ("performs", Text),
    ("objective", Text),
    ("shortName", Text),
    ("doc", Text),
];

/// Whether the form of a kind asks for a part: a usage's type with how many and which way, a state's
/// three actions together, what is sent with the way it goes; any its short name and its doc.
fn asks(kind: &str, part: &str) -> bool {
    let with = match part {
        "shortName" | "doc" => return true,
        "multiplicity" | "direction" => "type",
        "do" | "exit" => "entry",
        "via" => "payload",
        _ => part,
    };
    element_has(kind, with)
}

fn listed<'v>(sysml: Option<&'v Value>, part: &str) -> &'v [Value] {
    let list = sysml
        .and_then(|sysml| sysml.get(part))
        .and_then(Value::as_array);
    list.map_or(&[], Vec::as_slice)
}

/// How a row of a compartment is written.
fn printer(part: &str) -> fn(&Value) -> String {
    match part {
        "require" | "assume" => print_sysml_constraint,
        "stakeholders" | "concerns" => print_stakeholder,
        "frames" => print_frame,
        _ => print_feature,
    }
}

/// The outline a kind is drawn with, `''` for most (`sysmlShape`).
pub(super) fn outline(kind: &str) -> &'static str {
    shape(Some(&json!({ "metaclass": kind }))).unwrap_or_default()
}

/// What the fields of a SysML box hold, as `SysmlForm` has it: rows as lines of text.
#[derive(Default)]
pub(super) struct SysmlForm {
    said: HashMap<&'static str, Value>,
    /// The parts asked for once: they stay in the form while another kind is tried.
    held: Vec<&'static str>,
}

impl SysmlForm {
    /// `sysmlFormOf`.
    pub fn of(sysml: Option<&Value>) -> Self {
        let text = |part| sysml.and_then(|sysml| sysml[part].as_str());
        let says = |(part, shown): (&'static str, As)| {
            let says = match (part, shown) {
                (_, Flag) => json!(sysml.is_some_and(|sysml| sysml[part] == true)),
                (_, Rows) => listed(sysml, part).iter().map(printer(part)).collect(),
                ("type", _) => {
                    let conjugated = sysml.is_some_and(|sysml| sysml["isConjugated"] == true);
                    let sign = if conjugated { "~" } else { "" };
                    json!(text(part).map_or(String::new(), |said| format!("{sign}{said}")))
                }
                ("subject", _) => {
                    let subject = sysml.and_then(|sysml| sysml.get(part));
                    json!(subject.map(print_feature).unwrap_or_default())
                }
                _ => json!(text(part).unwrap_or_default()),
            };
            (part, says)
        };
        Self {
            said: PARTS.into_iter().map(says).collect(),
            held: Vec::new(),
        }
    }

    pub fn typed(&mut self, form: &Map<String, Value>) {
        for (part, shown) in PARTS {
            let id = format!("sysml.{part}");
            let Some(now) = form.get(&id) else { continue };
            let says = match shown {
                Flag => json!(now == true),
                Text => json!(text_in(form, &id)),
                Rows => {
                    let rows = now.as_array().into_iter().flatten();
                    rows.map(|row| row.as_str().unwrap_or_default()).collect()
                }
            };
            self.said.insert(part, says);
            self.held.push(part);
        }
    }

    /// The box is of this kind: its fields are in the form, with a row to type into where it has
    /// features, constraints or parameters (`sysmlMade`).
    pub fn made(&mut self, kind: &str) {
        let asked = PARTS.iter().map(|(part, _)| *part);
        self.held.extend(asked.filter(|part| asks(kind, part)));
        for part in ["attributes", "ports", "require", "parameters"] {
            if asks(kind, part) && self.rows(part).next().is_none() {
                self.said.insert(part, json!([""]));
            }
        }
    }

    /// What its fields say, by their ids.
    pub fn held(&self) -> impl Iterator<Item = (String, Value)> + '_ {
        let held = PARTS.iter().filter(|(part, _)| self.held.contains(part));
        held.map(|(part, _)| (format!("sysml.{part}"), self.said[part].clone()))
    }

    fn rows(&self, part: &str) -> impl Iterator<Item = &str> {
        let rows = self.said.get(part).and_then(Value::as_array);
        rows.into_iter().flatten().filter_map(Value::as_str)
    }

    /// `sysmlOfForm`: what the form says a box of this kind is in SysML, `before` what it was. Each kind
    /// keeps its own parts (`tidy_element`).
    pub fn said(&self, kind: &str, before: Option<&Value>) -> Value {
        let mut sysml = json!({ "metaclass": kind });
        for (part, shown) in PARTS {
            sysml[part] = match (part, shown) {
                (_, Rows) => self.rows_said(part, before),
                ("subject", _) => {
                    let said = self.said[part].as_str().unwrap_or_default();
                    if trim(said).is_empty() {
                        continue;
                    }
                    parse_feature(said).unwrap_or_else(|| json!({ "name": said }))
                }
                _ => self.said[part].clone(),
            };
        }
        // No field shows the flows of a connection of three ends: they stay while it is one.
        if let Some(before) = before.filter(|before| before["metaclass"] == kind)
            && let Some(flows) = before.get("flows")
        {
            sysml["flows"] = flows.clone();
        }
        tidy_element(Some(&sysml)).unwrap_or(Value::Null)
    }

    /// The rows of a compartment that say something, one as it was what it was made from.
    fn rows_said(&self, part: &str, before: Option<&Value>) -> Value {
        let print = printer(part);
        let was: HashMap<String, &Value> = listed(before, part)
            .iter()
            .map(|row| (print(row), row))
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
                "require" | "assume" => parse_constraint(row),
                "stakeholders" | "concerns" => {
                    Some(stakeholder(parse_feature(row).unwrap_or_else(named)))
                }
                "frames" => Some(json!(row)),
                _ => Some(parse_feature(row).unwrap_or_else(named)),
            }
        };
        self.rows(part).filter_map(read).collect()
    }
}

/// `besideItsKind`: whether it is abstract, and a state's whether its states run side by side.
pub(super) fn flags(kind: &str) -> impl Iterator<Item = Value> {
    let all = [
        ("isAbstract", "Abstract", "SysML abstract"),
        ("isParallel", "Parallel", "SysML parallel"),
    ];
    let asked = all
        .into_iter()
        .filter(move |(part, ..)| element_has(kind, part));
    asked.map(|(part, label, title)| {
        field(
            &format!("sysml.{part}"),
            "check",
            label,
            json!({ "title": title }),
        )
    })
}

/// `saysInSysml`: what a kind asks beside its name, before what it is for.
pub(super) fn fields(kind: &str) -> Vec<Value> {
    let has = |part| element_has(kind, part);
    let action = "e.g. action ignite";
    let directions = [
        ("", "None"),
        ("in", "in"),
        ("out", "out"),
        ("inout", "inout"),
    ]
    .map(|(value, label)| choice(value, label, None));
    let hinted = |hint: &str| json!({ "hint": hint });
    let rows = |row: &str, hint: &str| json!({ "row": row, "hint": hint });
    let all = [
        (
            "type",
            "text",
            "Type",
            hinted(if has("isConjugated") {
                "e.g. FuelPort or ~FuelPort"
            } else {
                "e.g. Engine"
            }),
        ),
        ("multiplicity", "text", "Multiplicity", hinted("1..*")),
        (
            "direction",
            "choice",
            "Direction",
            json!({ "choices": directions }),
        ),
        (
            "isParameter",
            "check",
            "Parameter: a pin on its action",
            json!({}),
        ),
        (
            "attributes",
            "rows",
            "attributes",
            rows("Attribute", "mass : Real"),
        ),
        (
            "ports",
            "rows",
            "ports",
            rows("Port", "in fuel : ~FuelPort"),
        ),
        ("subject", "text", "Subject", hinted("e.g. v : Vehicle")),
        (
            "require",
            "rows",
            "require constraints",
            rows("Require constraint", "{ v.mass <= 2000 }"),
        ),
        (
            "assume",
            "rows",
            "assume constraints",
            rows("Assume constraint", "{ v.fuel > 0 }"),
        ),
        (
            "stakeholders",
            "rows",
            "stakeholders",
            rows("Stakeholder", "se : 'Systems Engineer'"),
        ),
        (
            "concerns",
            "rows",
            "concerns",
            rows("Concern", "noise : Noise"),
        ),
        (
            "frames",
            "rows",
            "frames",
            rows("Frame", "A concern it frames, e.g. modularity"),
        ),
        (
            "expression",
            "lines",
            "Expression",
            hinted("e.g. mass <= 2000"),
        ),
        (
            "parameters",
            "rows",
            "parameters",
            rows("Parameter", "in fuel : Fuel"),
        ),
        ("entry", "text", "Entry action", hinted(action)),
        ("do", "text", "Do action", hinted(action)),
        ("exit", "text", "Exit action", hinted(action)),
        (
            "payload",
            "text",
            "Payload",
            hinted(if has("receiver") {
                "What it sends, e.g. Stop()"
            } else {
                "What it accepts, e.g. sig : Signal"
            }),
        ),
        ("via", "text", "Via", hinted("A port, e.g. p")),
        ("receiver", "text", "Receiver", hinted("e.g. driver")),
        (
            "performs",
            "text",
            "Performs",
            hinted("The action it performs, e.g. steer"),
        ),
        (
            "objective",
            "lines",
            "Objective",
            hinted("What the case is for"),
        ),
        ("shortName", "text", "Short name", hinted("e.g. V1")),
        (
            "doc",
            "lines",
            "Doc",
            hinted("What it is, as its doc comment says"),
        ),
    ];
    all.into_iter()
        .filter(|(part, ..)| asks(kind, part))
        .map(|(part, shown, label, more)| field(&format!("sysml.{part}"), shown, label, more))
        .collect()
}
