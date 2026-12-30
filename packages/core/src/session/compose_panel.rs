//! "Compare with Docker Compose" on a box (J100) for a native editor (#105), as apps/web
//! `session/composeCompared.ts` has it: what the panel says of a file and the containers of the box, and the
//! events "Add" and "Update" give `session_event`. An agent has `compare_with_compose` (`compose_tool.rs`).

use serde_json::{Map, Value, json};

use super::Fault;
use super::shape_menus::said;
use crate::boxes::object;
use crate::import::NotRead;
use crate::import::compose_drift::compose_drift;
use crate::model::Workspace;
use crate::opened::find_view_inside;

const LISTS: [(&str, &str); 3] = [
    ("missing", "Not in the model"),
    ("differing", "Different"),
    ("extra", "Not in the file"),
];

/// `composeCompared`; `asked`: the `box`, and the `text` once there is one.
pub(super) fn compared(ws: &Workspace, asked: &Value, locked: bool) -> Result<Value, Fault> {
    let id = asked["box"].as_str().unwrap_or_default();
    let Some(of) = object(ws, id) else {
        return Ok(Value::Null);
    };
    let panel = |problem: Option<String>, none: Option<&str>, lists: Vec<Value>| {
        json!(said([
            (
                "title",
                Some(json!(format!("Compare with Docker Compose: {}", of.name)))
            ),
            ("problem", problem.map(Value::String)),
            ("none", none.map(|none| json!(none))),
            ("lists", Some(json!(lists))),
        ]))
    };
    let Some(text) = asked["text"].as_str() else {
        return Ok(panel(None, None, Vec::new()));
    };
    let found = match compose_drift(ws, id, text) {
        Ok(found) => found,
        Err(NotRead::Refused(problem)) => return Ok(panel(Some(problem), None, Vec::new())),
        Err(NotRead::Unported(why)) => return Err(Fault::Unported(why)),
    };
    let view = find_view_inside(ws, id).map_or_else(|| format!("inside-{id}"), |v| v.id.clone());
    let lists = LISTS.iter().filter_map(|(kind, title)| {
        let of_kind = found.iter().filter(|entry| entry["kind"] == *kind);
        let entries: Vec<Map<String, Value>> =
            of_kind.map(|entry| line(entry, &view, locked)).collect();
        (!entries.is_empty()).then(|| json!({ "title": title, "entries": entries }))
    });
    let none = found.is_empty().then_some("The file and the model agree.");
    Ok(panel(None, none, lists.collect()))
}

/// An entry of `composeDrift` as a line of its list.
fn line(entry: &Value, view: &str, locked: bool) -> Map<String, Value> {
    let text = |key: &str| entry[key].as_str();
    let technology = entry.get("technology").cloned();
    let fix = |key: &str, says: &str, name: &str, event: Value| {
        let fix =
            json!({ "key": key, "says": says, "about": format!("{says} {name}"), "event": event });
        (!locked).then_some(fix)
    };
    if let Some(service) = text("service") {
        let details = said([
            ("technology", technology.clone()),
            ("description", entry.get("description").cloned()),
        ]);
        let event = json!({ "type": "objectAdded", "view": view, "kind": "container", "name": service, "details": details });
        return said([
            ("key", Some(json!(service))),
            ("says", Some(json!(service))),
            ("technology", technology),
            ("fix", fix("add", "Add", service, event)),
        ]);
    }
    let (id, name) = (&entry["box"], text("name").unwrap_or_default());
    let update = (entry["kind"] == "differing").then(|| {
        let file = text("file");
        let about = format!(
            "{} in the model, {} in the file",
            text("model").unwrap_or("nothing"),
            file.unwrap_or("nothing")
        );
        let event = json!({ "type": "objectEdited", "object": id, "name": name, "details": { "technology": file.unwrap_or("") } });
        (about, event)
    });
    let (about, event) = update.unzip();
    said([
        ("key", Some(id.clone())),
        ("says", Some(json!(name))),
        ("technology", technology),
        ("about", about.map(Value::String)),
        ("shows", Some(json!({ "view": view, "card": id }))),
        (
            "fix",
            event.and_then(|event| fix("update", "Update", name, event)),
        ),
    ])
}
