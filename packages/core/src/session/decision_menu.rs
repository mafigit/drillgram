//! The panel of a workspace's architecture decisions (J101), for a native editor (#105), as apps/web
//! `session/decisionMenu.ts` has it: the list, one opened with what can be done to it, the form that writes
//! one and what it saves, the badges on the cards, the document they export as. What does it is `about.rs`'s
//! tools, but for the form: a person gives a decision its day and may write more than an agent, so it is
//! an event of the editor's own (`session_event`).

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::{Map, Value, json};

use super::about::number_json;
use super::editor::offer;
use super::shape_menus::said;
use super::{Fault, Session};
use crate::boxes::object;
use crate::decisions::next_decision_number;
use crate::describe::adr_name;
use crate::js;
use crate::model::{Connection, Decision, View, Workspace};
use crate::scene::frames::kind_label;

/// `DECISION_STATUS_LABEL`, in the order they are offered.
const STATUSES: [(&str, &str); 4] = [
    ("proposed", "Proposed"),
    ("accepted", "Accepted"),
    ("deprecated", "Deprecated"),
    ("superseded", "Superseded"),
];
const NOT_WRITTEN: &str = "Not written yet";

/// `statusText`.
fn status_says(d: &Decision) -> String {
    match d.superseded_by {
        Some(by) => format!("Superseded by {}", adr_name(by)),
        None => (STATUSES.iter())
            .find(|(status, _)| *status == d.status)
            .map_or_else(|| d.status.clone(), |(_, says)| says.to_string()),
    }
}

fn counted(n: usize) -> String {
    format!("{n} {}", if n == 1 { "decision" } else { "decisions" })
}

fn headed(d: &Decision) -> String {
    format!("{}: {}", adr_name(d.number), d.title)
}

fn box_name(ws: &Workspace, id: &str) -> String {
    object(ws, id).map_or_else(|| id.to_string(), |o| o.name.clone())
}

/// What the connections say, by their ends, their labels and technologies.
struct Lines<'w>(&'w Workspace, HashMap<&'w str, &'w Connection>);

impl<'w> Lines<'w> {
    fn of(ws: &'w Workspace) -> Self {
        let each = ws.model.connections.iter().map(|c| (c.id.as_str(), &**c));
        Lines(ws, each.collect())
    }

    fn says(&self, id: &str) -> String {
        let line = self.1.get(id).map(|c| offer(self.0, c));
        line.as_ref()
            .and_then(|offered| offered["says"].as_str())
            .unwrap_or(id)
            .to_string()
    }
}

fn decisions(ws: &Workspace) -> &[Decision] {
    ws.decisions.as_deref().unwrap_or_default()
}

fn sections(d: &Decision) -> [(&'static str, Option<&str>); 3] {
    [
        ("Context", d.context.as_deref()),
        ("Decision", d.decision.as_deref()),
        ("Consequences", d.consequences.as_deref()),
    ]
}

/// `decisionsMenu`: every decision by number, of one `status`, `about` one box.
fn list(ws: &Workspace, asked: &Value, locked: bool) -> Value {
    let (about, status) = (asked["about"].as_str(), asked["status"].as_str());
    let all = decisions(ws);
    let shown: Vec<Value> = (all.iter())
        .filter(|d| status.is_none_or(|status| d.status == status))
        .filter(|d| about.is_none_or(|id| d.boxes.iter().flatten().any(|one| one == id)))
        .map(|d| {
            json!({
                "number": number_json(d.number),
                "adr": adr_name(d.number),
                "title": d.title,
                "status": d.status,
                "says": status_says(d),
            })
        })
        .collect();
    let mut filters = vec![json!({ "says": "Every status", "picked": status.is_none() })];
    filters.extend(
        STATUSES.map(
            |(one, says)| json!({ "status": one, "says": says, "picked": status == Some(one) }),
        ),
    );
    let none = match (shown.is_empty(), all.len()) {
        (false, _) => None,
        (true, 0) => {
            Some("No decisions yet. A decision records why the boxes are as they are.".to_string())
        }
        (true, n) => Some(format!("None of the {} here.", counted(n))),
    };
    let about = about.map(|id| {
        json!({
            "box": id,
            "says": format!("About {}", box_name(ws, id)),
            "all": "All boxes",
            "allSays": "The decisions about every box",
        })
    });
    Value::Object(said([
        ("title", Some(json!("Decisions"))),
        ("filters", Some(filters.into())),
        ("about", about),
        ("decisions", Some(shown.into())),
        ("none", none.map(Value::from)),
        ("add", (!locked).then(|| json!({ "says": "New decision" }))),
        (
            "export",
            Some(json!({
                "says": "Export as Markdown",
                "about": "Every decision as one Markdown document of ADRs",
                "ready": !all.is_empty(),
            })),
        ),
        (
            "words",
            Some(json!({ "filter": "Filter by status", "list": "Decision records" })),
        ),
    ]))
}

/// The decision asked about, by its number; none where it is gone.
fn asked_number(asked: &Value) -> Result<f64, Fault> {
    asked["number"]
        .as_f64()
        .ok_or_else(|| Fault::Refused("This is asked with number, a decision’s.".into()))
}

fn found(ws: &Workspace, number: f64) -> Option<&Decision> {
    decisions(ws).iter().find(|d| d.number == number)
}

/// `boxOpens`: the open view where the box stands on it, else the first that has it; else why it opens nowhere.
fn opens(ws: &Workspace, open: &View, id: &str, name: &str) -> (&'static str, String) {
    let stands = |view: &&View| view.positions.contains_key(id);
    let first = || ws.views.iter().map(|view| &**view).find(stands);
    match Some(open).filter(stands).or_else(first) {
        Some(view) => ("view", view.id.clone()),
        None => (
            "nowhere",
            format!(
                "\"{name}\" stands on no view yet: add it to one with \"Add existing object\"."
            ),
        ),
    }
}

fn unlinks(says: &str, what: &str) -> Value {
    json!({ "says": format!("Unlink {says}"), "about": format!("Not about this {what}") })
}

/// What a decision is not about yet; none where it is about everything.
fn linkable(ws: &Workspace, lines: &Lines, d: &Decision) -> Option<Value> {
    let had: HashSet<&String> = d.boxes.iter().flatten().collect();
    let joined: HashSet<&String> = d.connections.iter().flatten().collect();
    let boxes: Vec<Value> = (ws.model.objects.iter())
        .filter(|o| !had.contains(&o.id))
        .map(|o| json!({ "id": o.id, "name": o.name }))
        .collect();
    let connections: Vec<Value> = (ws.model.connections.iter())
        .filter(|c| !joined.contains(&c.id))
        .map(|c| json!({ "id": c.id, "says": lines.says(&c.id) }))
        .collect();
    (!boxes.is_empty() || !connections.is_empty()).then(|| {
        json!({
            "label": "Link a box",
            "asks": "Link a box or connection…",
            "boxes": boxes,
            "connections": connections,
        })
    })
}

/// `decisionMenu`: one decision, opened, with what can be done to it while the session is not locked.
fn one(ws: &Workspace, view: &View, asked: &Value, locked: bool) -> Result<Value, Fault> {
    let number = asked_number(asked)?;
    let Some(d) = found(ws, number) else {
        return Ok(Value::Null);
    };
    let lines = Lines::of(ws);
    let others = || decisions(ws).iter().filter(|other| other.number != number);
    let free = |menu: Value| (!locked).then_some(menu);
    let statuses = STATUSES.map(|(status, says)| {
        let can = status != "superseded" || others().next().is_some();
        json!({ "status": status, "says": says, "picked": d.status == status, "can": can })
    });
    let by: Vec<Value> = others()
        .map(|other| {
            json!({
                "number": number_json(other.number),
                "says": headed(other),
                "picked": d.superseded_by == Some(other.number),
            })
        })
        .collect();
    let supersedes: Vec<Value> = (decisions(ws).iter())
        .filter(|other| other.superseded_by == Some(number))
        .map(|other| {
            let says = format!("Supersedes {}", adr_name(other.number));
            json!({ "number": number_json(other.number), "says": says })
        })
        .collect();
    let sections = sections(d).map(|(heading, text)| match text {
        Some(text) => json!({ "heading": heading, "text": text }),
        None => json!({ "heading": heading, "none": format!("{NOT_WRITTEN}.") }),
    });
    let boxes: Vec<Value> = (d.boxes.iter().flatten())
        .map(|id| {
            let name = box_name(ws, id);
            let (key, there) = opens(ws, view, id, &name);
            Value::Object(said([
                ("id", Some(json!(id))),
                ("name", Some(json!(name))),
                ("says", Some(json!(format!("Open where {name} stands")))),
                ("unlink", free(unlinks(&name, "box"))),
                (key, Some(there.into())),
            ]))
        })
        .collect();
    let connections: Vec<Value> = (d.connections.iter().flatten())
        .map(|id| {
            let says = lines.says(id);
            let unlink = free(unlinks(&says, "connection"));
            Value::Object(said([
                ("id", Some(json!(id))),
                ("says", Some(says.into())),
                ("unlink", unlink),
            ]))
        })
        .collect();
    let none = boxes.is_empty() && connections.is_empty();
    Ok(Value::Object(said([
        ("number", Some(number_json(number))),
        ("adr", Some(adr_name(number).into())),
        ("title", Some(json!(d.title))),
        ("says", Some(headed(d).into())),
        ("status", Some(json!(d.status))),
        ("statusSays", Some(status_says(d).into())),
        ("date", Some(json!(d.date))),
        ("statuses", free(json!(statuses))),
        (
            "by",
            free(json!({ "label": "Superseded by", "asks": "By…", "choices": by })),
        ),
        (
            "supersededBy",
            d.superseded_by
                .map(|by| json!({ "number": number_json(by), "says": status_says(d) })),
        ),
        ("supersedes", Some(supersedes.into())),
        ("sections", Some(json!(sections))),
        ("boxes", Some(boxes.into())),
        ("connections", Some(connections.into())),
        ("none", none.then(|| json!("About no box yet."))),
        ("link", (!locked).then(|| linkable(ws, &lines, d)).flatten()),
        ("edit", free(json!({ "says": "Edit" }))),
        ("remove", free(json!({ "says": "Delete" }))),
        (
            "words",
            Some(json!({
                "back": "All decisions",
                "about": "About",
                "boxes": "Boxes",
                "connections": "Connections",
            })),
        ),
    ])))
}

/// Today where the client's clock is, as it gives it.
fn today(asked: &Value) -> Result<&str, Fault> {
    asked["day"]
        .as_str()
        .ok_or_else(|| Fault::Refused("This is asked with day, today: 2026-01-01.".into()))
}

/// `decisionForm`: a new decision, about the `boxes` given, else those selected, else the one the list is
/// `about`; or the one of `number`. `null` while locked, and where that one is gone.
fn form(ws: &Workspace, selected: &[String], asked: &Value, locked: bool) -> Result<Value, Fault> {
    let day = today(asked)?;
    let text = |title: &str, date: &str, sections: [&str; 3]| {
        let [context, decision, consequences] = sections;
        json!({ "title": title, "date": date, "context": context, "decision": decision, "consequences": consequences })
    };
    let fields = json!([
        { "field": "title", "label": "Title", "placeholder": "Use PostgreSQL for orders" },
        { "field": "date", "label": "Date" },
        { "field": "context", "label": "Context" },
        { "field": "decision", "label": "Decision" },
        { "field": "consequences", "label": "Consequences" },
    ]);
    if locked {
        return Ok(Value::Null);
    }
    if !asked["number"].is_null() {
        let Some(d) = found(ws, asked_number(asked)?) else {
            return Ok(Value::Null);
        };
        let written = sections(d).map(|(_, text)| text.unwrap_or_default());
        return Ok(json!({
            "text": text(&d.title, &d.date, written),
            "fields": fields,
            "save": "Save",
            "cancel": "Cancel",
        }));
    }
    let there = |id: &&str| object(ws, id).is_some();
    let mut boxes: Vec<&str> = match asked["boxes"].as_array() {
        Some(given) => given
            .iter()
            .filter_map(Value::as_str)
            .filter(there)
            .collect(),
        None => selected.iter().map(String::as_str).filter(there).collect(),
    };
    if boxes.is_empty() {
        boxes.extend(asked["about"].as_str());
    }
    let about = if boxes.is_empty() {
        "About no box yet: select cards first, or link boxes afterwards.".to_string()
    } else {
        let names: Vec<String> = boxes.iter().map(|id| box_name(ws, id)).collect();
        format!("About: {}", names.join(", "))
    };
    Ok(json!({
        "text": text("", day, [""; 3]),
        "boxes": boxes,
        "about": about,
        "fields": fields,
        "save": "Add",
        "cancel": "Cancel",
    }))
}

/// `decisionSaved`: the change a form makes, for `session_event`, and the decision it then opens; `null`
/// while the title is blank.
fn saved(ws: &Workspace, asked: &Value) -> Result<Value, Fault> {
    let day = today(asked)?;
    let Some(written) = asked["written"].as_object() else {
        return Err(Fault::Refused(
            "This is asked with written, what the form says.".into(),
        ));
    };
    let text = |key: &str| written.get(key).and_then(Value::as_str).unwrap_or_default();
    if js::trim(text("title")).is_empty() {
        return Ok(Value::Null);
    }
    let number = (!asked["number"].is_null())
        .then(|| asked_number(asked))
        .transpose()?;
    let mut event = Map::new();
    let kind = if number.is_some() {
        "decisionEdited"
    } else {
        "decisionAdded"
    };
    event.insert("type".into(), json!(kind));
    if let Some(number) = number {
        event.insert("number".into(), number_json(number));
    }
    let date = Some(text("date")).filter(|date| !date.is_empty());
    event.insert("title".into(), json!(text("title")));
    event.insert("date".into(), json!(date.unwrap_or(day)));
    for section in ["context", "decision", "consequences"] {
        event.insert(section.into(), json!(text(section)));
    }
    let boxes = asked["boxes"].as_array().filter(|boxes| !boxes.is_empty());
    if let (None, Some(boxes)) = (number, boxes) {
        event.insert("boxes".into(), json!(boxes));
    }
    let opens = number.unwrap_or_else(|| next_decision_number(ws));
    Ok(json!({ "event": event, "opens": number_json(opens) }))
}

/// `decisionBadges`: how many decisions are about each box that has one, as its card says it.
fn badges(ws: &Workspace) -> Value {
    let mut counts: IndexMap<&str, usize> = IndexMap::new();
    for id in decisions(ws).iter().flat_map(|d| d.boxes.iter().flatten()) {
        *counts.entry(id).or_default() += 1;
    }
    let badges: Vec<Value> = (counts.into_iter())
        .map(|(id, count)| {
            let about = format!("Decisions about {}: why it is so", box_name(ws, id));
            json!({ "box": id, "count": count, "says": counted(count), "about": about })
        })
        .collect();
    json!({ "badges": badges })
}

/// `decisionsFile`: every decision as one Markdown document of ADRs (`decisionsMarkdown`).
fn file(ws: &Workspace) -> Value {
    let lines = Lines::of(ws);
    let boxed = |id: &String| match object(ws, id) {
        Some(o) => format!("{} ({})", o.name, kind_label(&o.kind).unwrap_or(&o.kind)),
        None => id.clone(),
    };
    let mut text = String::from("# Architecture decisions\n");
    for d in decisions(ws) {
        text.push_str(&format!(
            "\n## {}\n\n- Status: {}\n",
            headed(d),
            status_says(d)
        ));
        let supersedes: Vec<String> = (decisions(ws).iter())
            .filter(|other| other.superseded_by == Some(d.number))
            .map(|other| adr_name(other.number))
            .collect();
        if !supersedes.is_empty() {
            text.push_str(&format!("- Supersedes: {}\n", supersedes.join(", ")));
        }
        text.push_str(&format!("- Date: {}\n", d.date));
        let about: Vec<String> = (d.boxes.iter().flatten().map(boxed))
            .chain(d.connections.iter().flatten().map(|id| lines.says(id)))
            .collect();
        if !about.is_empty() {
            text.push_str(&format!("- About: {}\n", about.join(", ")));
        }
        for (heading, written) in sections(d) {
            match written {
                Some(written) => text.push_str(&format!("\n### {heading}\n\n{written}\n")),
                None => text.push_str(&format!("\n### {heading}\n\n_{NOT_WRITTEN}._\n")),
            }
        }
    }
    if decisions(ws).is_empty() {
        text.push_str("\nNo decisions yet.\n");
    }
    json!({ "name": "decisions.md", "text": text })
}

/// What the panel of decisions asks, by its `do`; none of another question.
pub(super) fn answered(
    session: &Session,
    ws: &Workspace,
    view: &View,
    asked: &Value,
) -> Option<Result<Value, Fault>> {
    let locked = session.locked;
    Some(match asked["do"].as_str()? {
        "decisions" => Ok(list(ws, asked, locked)),
        "decision" => one(ws, view, asked, locked),
        "decisionForm" => form(ws, session.look.selection.cards(), asked, locked),
        "decisionSaved" => saved(ws, asked),
        "decisionBadges" => Ok(badges(ws)),
        "decisionsFile" => Ok(file(ws)),
        _ => return None,
    })
}
