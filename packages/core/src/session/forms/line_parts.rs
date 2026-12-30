//! What a line says beside its label, its kinds and its ends, in the fields of its form: the parts of a
//! transition, a flow of an activity, an extend and a link in UML (J104, J105, J106, J110), and in SysML the
//! item, type and chains of a line and the flows it carries (J143, J145, J147), as apps/web's
//! `session/lineFormMenu.ts` and `canvas/sysmlLineForm.ts` have them.

use serde_json::{Map, Value, json};

use super::choices::choice;
use super::{STYLE, field};
use crate::sysml_data::{is_behaviour_line, line_parts, tidy_connection};
use crate::uml_data::same_uml;

pub(super) const FLOWS: &str = "sysml.flows";

/// The parts a form can hold, by the id of their field: what a transition says, a SysML one, a succession
/// and a flow of an activity too.
const SHARED: [&str; 3] = ["trigger", "guard", "effect"];
/// What a kind of UML says of its own.
const IN_UML: [&str; 3] = ["uml.interrupting", "uml.extensionPoint", "uml.association"];
/// `SYSML_LINE_FIELDS` with their words (`SYSML_LINE_FIELD`): the label, what an empty one shows, and its title.
const IN_SYSML: [(&str, &str, &str, &str); 5] = [
    (
        "sysml.item",
        "Item",
        "Fuel",
        "What flows, as SysML writes it after \"of\": Fuel, fuel : Fuel",
    ),
    (
        "sysml.type",
        "Type",
        "FuelLine",
        "What it is typed by: a connection, interface or flow definition",
    ),
    (
        "sysml.sourceChain",
        "Source chain",
        "tank.fuelOut",
        "Its first end as SysML writes it, a feature chain from where the line is written",
    ),
    (
        "sysml.targetChain",
        "Target chain",
        "engine.fuelIn",
        "Its second end, the same way",
    ),
    (
        "sysml.multiplicity",
        "End multiplicity",
        "1",
        "How many at this end of the connection, as SysML writes it in brackets before the end: 1, 0..1",
    ),
];

/// The name of a part in the model's data, of the id of its field.
fn key(id: &str) -> &str {
    id.rsplit('.').next().unwrap_or(id)
}

/// Where a part stands in the form: before the kind of UML, after it, or after the kind of SysML.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Place {
    First,
    Uml,
    Sysml,
}

struct Part {
    id: &'static str,
    place: Place,
    says: Value,
    /// It was asked for once: it stays in the form while the line is another kind.
    held: bool,
}

pub(super) struct Parts(Vec<Part>);

impl Parts {
    /// What the line says: `endsFormOf` without the ends, and `sysmlLineFormOf`.
    pub(super) fn of(uml: Option<&Value>, sysml: Option<&Value>) -> Self {
        // A SysML succession or transition says its parts in the fields of a transition.
        let behaves = uml.is_none() && is_behaviour_line(metaclass(sysml));
        let said = |of: Option<&Value>, id: &str| {
            let says = of.map_or(&Value::Null, |of| &of[key(id)]);
            json!(says.as_str().unwrap_or_default())
        };
        let part = |id, place, says| Part {
            id,
            place,
            says,
            held: false,
        };
        let shared = if behaves { sysml } else { uml };
        let mut all: Vec<Part> = Vec::new();
        all.extend(SHARED.map(|id| part(id, Place::First, said(shared, id))));
        all.extend(IN_UML.map(|id| {
            let says = match id {
                "uml.interrupting" => json!(uml.is_some_and(|uml| uml["interrupting"] == true)),
                _ => said(uml, id),
            };
            part(id, Place::Uml, says)
        }));
        all.extend(IN_SYSML.map(|(id, ..)| part(id, Place::Sysml, said(sysml, id))));
        all.push(part(FLOWS, Place::Sysml, rows_of(sysml)));
        Self(all)
    }

    pub(super) fn typed(&mut self, form: &Map<String, Value>) {
        for part in &mut self.0 {
            let Some(typed) = form.get(part.id) else {
                continue;
            };
            part.held = true;
            part.says = match &part.says {
                Value::Bool(_) => json!(typed == &Value::Bool(true)),
                Value::Array(_) => json!(typed.as_array().cloned().unwrap_or_default()),
                _ => json!(typed.as_str().unwrap_or_default()),
            };
        }
    }

    /// What the fields asked now, and what says something, is held from now on.
    pub(super) fn hold(&mut self, asked: &[Value]) {
        for part in &mut self.0 {
            part.held |= asked.iter().any(|field| field["id"] == part.id);
            part.held |= match &part.says {
                Value::Bool(yes) => *yes,
                Value::Array(rows) => !rows.is_empty(),
                says => says != "",
            };
        }
    }

    pub(super) fn held(&self, place: Place) -> impl Iterator<Item = (String, Value)> + '_ {
        let held = self.0.iter();
        held.filter(move |part| part.held && part.place == place)
            .map(|part| (part.id.to_string(), part.says.clone()))
    }

    fn says(&self, id: &str) -> &Value {
        let part = self.0.iter().find(|part| part.id == id);
        part.map_or(&Value::Null, |part| &part.says)
    }

    /// A text of its own, without the space around it; none for nothing.
    pub(super) fn text(&self, id: &str) -> Option<&str> {
        let said = crate::js::trim(self.says(id).as_str().unwrap_or_default());
        (!said.is_empty()).then_some(said)
    }

    /// What it says in UML beside its ends, to tell whether another says the same.
    pub(super) fn in_uml(&self) -> Vec<&Value> {
        let ids = SHARED.iter().chain(&IN_UML);
        ids.map(|id| self.says(id)).collect()
    }

    /// `{metaclass, trigger, guard, effect, interrupting}`: a kind that has no ends, not tidied.
    pub(super) fn made(&self, metaclass: &str) -> Value {
        let mut made = json!({ "metaclass": metaclass });
        for id in SHARED {
            made[id] = self.says(id).clone();
        }
        made["interrupting"] = self.says("uml.interrupting").clone();
        made
    }

    /// `partsOfLabel`: without parts said, what the line said as its label, read as a transition's; of a
    /// succession its guard alone.
    pub(super) fn read_label(&mut self, label: &str, guard_alone: bool) {
        if SHARED.iter().any(|id| self.says(id) != "") {
            return;
        }
        let read = crate::import::transition_of(Some(label));
        for part in &mut self.0 {
            if SHARED.contains(&part.id) && (!guard_alone || part.id == "guard") {
                part.says = json!(read[part.id].as_str().unwrap_or_default());
            }
        }
    }

    /// `sysmlOfLineForm`: the line as the form says it, the rest of what it said as it was.
    pub(super) fn in_sysml(&self, before: &Value) -> Value {
        let mut now = before.clone();
        let has = line_parts(metaclass(Some(before)));
        if let Some(now) = now.as_object_mut() {
            for (id, ..) in IN_SYSML {
                now.remove(key(id));
                if has.contains(&key(id)) {
                    now.insert(key(id).into(), self.says(id).clone());
                }
            }
            if has.contains(&"flows") {
                let were = before["flows"].as_array().map_or(&[][..], Vec::as_slice);
                let rows = self.says(FLOWS).as_array().into_iter().flatten();
                let flows = rows.map(|row| flow_of(row, were)).collect();
                now.insert("flows".into(), Value::Array(flows));
            }
        }
        tidy_connection(Some(&now)).unwrap_or_else(|| before.clone())
    }
}

pub(super) fn metaclass(of: Option<&Value>) -> Option<&str> {
    of.and_then(|of| of["metaclass"].as_str())
}

/// The flows a line carries, a row each: a text for each thing it says, and `from`, its place among them.
fn rows_of(sysml: Option<&Value>) -> Value {
    let flows = sysml.and_then(|sysml| sysml["flows"].as_array());
    let rows = flows.into_iter().flatten().enumerate();
    rows.map(|(at, flow)| {
        let says = |part: &str| flow[part].as_str().unwrap_or_default();
        let runs = if flow["isReversed"] == true { "back" } else { "forward" };
        json!({ "kind": says("kind"), "name": says("name"), "type": says("type"), "item": says("item"), "runs": runs, "from": at })
    })
    .collect()
}

/// `flowOfRow`: the line's flow the row shows where it says the same, with the text it was read from; else
/// one of the row's parts alone.
fn flow_of(row: &Value, before: &[Value]) -> Value {
    let mut fresh = json!({ "kind": row["kind"], "name": row["name"], "type": row["type"], "item": row["item"] });
    if row["runs"] == "back" {
        fresh["isReversed"] = json!(true);
    }
    let one = json!({ "metaclass": "ConnectionUsage", "flows": [fresh] });
    let tidy = tidy_connection(Some(&one)).and_then(|line| line["flows"].get(0).cloned());
    let tidy = tidy.unwrap_or_else(|| json!({ "kind": row["kind"] }));
    let at = row["from"].as_u64().and_then(|at| usize::try_from(at).ok());
    let was = at.and_then(|at| before.get(at)).filter(|was| {
        let mut parts = (*was).clone();
        if let Some(parts) = parts.as_object_mut() {
            parts.shift_remove("text");
        }
        same_uml(Some(&parts), Some(&tidy))
    });
    was.cloned().unwrap_or(tidy)
}

fn text(id: &str, label: &str, hint: &str, title: &str) -> Value {
    field(id, "text", label, json!({ "hint": hint, "title": title }))
}

fn under_style(mut field: Value) -> Value {
    field["under"] = json!(STYLE);
    field
}

/// A transition's trigger, guard and effect (J105), a SysML one's too.
pub(super) fn transition() -> Vec<Value> {
    vec![
        text("trigger", "Trigger", "e.g. tick", "The event that fires it"),
        text("guard", "Guard", "[Guard]", "What must hold for it to fire"),
        text("effect", "Effect", "/ Effect", "What it does when it fires"),
    ]
}

/// A SysML succession's guard, all it says.
pub(super) fn succession() -> Vec<Value> {
    let title = "What must hold for it to be taken";
    vec![text("guard", "Guard", "[Guard]", title)]
}

/// `umlParts` without the ends: what a kind of UML says of its own.
pub(super) fn of_uml(kind: &str) -> Vec<Value> {
    let own = |id: &str, label: &str, title: &str| vec![under_style(text(id, label, label, title))];
    match kind {
        "Link" => own(
            "uml.association",
            "Association",
            "The association it is an instance of, e.g. places",
        ),
        "Extend" => own(
            "uml.extensionPoint",
            "Extension point",
            "Where it extends the use case, e.g. Discount",
        ),
        "ControlFlow" | "ObjectFlow" => {
            let title = "The guard: when the flow is taken";
            let stops = json!({ "title": "It stops what runs in the region it leaves" });
            vec![
                under_style(text("guard", "Guard", "[guard]", title)),
                under_style(field("uml.interrupting", "check", "Interrupting", stops)),
            ]
        }
        _ => Vec::new(),
    }
}

/// `sysmlParts`: what a kind of SysML says beside its name, and what it carries.
pub(super) fn of_sysml(kind: Option<&str>) -> Vec<Value> {
    let has = line_parts(kind);
    let asked = IN_SYSML.iter().filter(|(id, ..)| has.contains(&key(id)));
    let mut all: Vec<Value> = asked
        .map(|(id, label, hint, title)| under_style(text(id, label, hint, title)))
        .collect();
    if has.contains(&"flows") {
        all.push(flows());
    }
    all
}

/// The flows and messages a connection or an interface carries, as SysML declares them in its body.
fn flows() -> Value {
    let pick = |id: &str, title: &str, offered: [(&str, &str); 2]| {
        let choices = offered.map(|(value, label)| choice(value, label, None));
        field(
            id,
            "choice",
            id,
            json!({ "title": title, "choices": choices }),
        )
    };
    let kinds = [("flow", "Flow"), ("message", "Message")];
    let ways = [("forward", "source → target"), ("back", "target → source")];
    let parts = [
        pick("kind", "A flow of items, or a message", kinds),
        text("name", "name", "name", "Its name, if it has one"),
        text(
            "type",
            "type",
            "FlowDef",
            "What it is typed by: a flow definition",
        ),
        text(
            "item",
            "item",
            "Item",
            "What it carries, as SysML writes it after \"of\": Fuel",
        ),
        pick("runs", "The way it runs along the line", ways),
    ];
    let entry = json!({ "kind": "flow", "name": "", "type": "", "item": "", "runs": "forward" });
    let more = json!({
        "row": "Flow",
        "parts": parts,
        "adds": { "label": "Add flow", "title": "Add a flow or a message this line carries", "entry": entry, "focus": "item" },
        "removes": { "label": "Remove flow", "title": "Take this flow off the line" },
        "under": STYLE,
    });
    field(FLOWS, "entries", "Flows it carries", more)
}
