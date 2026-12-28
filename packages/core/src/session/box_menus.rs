//! What a card's actions offer to pick from for its box, and the words of their dialogs, for a native
//! editor (#105): the places of "Move into…" (J121), as apps/web `session/boxMenus.ts` has them. The
//! tools that do it are `edit.rs`'s, whose refusals are an agent's.

use serde_json::{Value, json};

use super::Fault;
use super::offers::{by_id, stands_in};
use crate::boxes::is_sticky_note;
use crate::model::{ModelObject, Workspace};
use crate::scene::frames::kind_label;
use crate::uml::is_port;

/// The box asked about, by its id.
pub(super) fn box_asked<'w>(ws: &'w Workspace, asked: &Value) -> Result<&'w ModelObject, Fault> {
    let Some(id) = asked["box"].as_str() else {
        return Err(Fault::Refused("This is asked with box, its id.".into()));
    };
    crate::boxes::object(ws, id).ok_or_else(|| Fault::Refused(format!("There is no box {id}.")))
}

/// `moveMenu`: what "Move into…" shows for a box: the top where it stands in one, then every box it
/// may go into (`moveTargets`), in the model's order. `null` for a sticky note and a port.
pub(super) fn move_into(ws: &Workspace, asked: &Value) -> Result<Value, Fault> {
    let found = box_asked(ws, asked)?;
    if is_sticky_note(Some(found)) || is_port(Some(found)) {
        return Ok(Value::Null);
    }
    // `canMoveInto` of every box, the model looked up once: not where it stands, itself or inside it.
    let boxes = by_id(ws);
    let places: Vec<Value> = (ws.model.objects.iter())
        .filter(|o| !is_sticky_note(Some(o)) && !is_port(Some(o)))
        .filter(|o| found.parent.as_deref() != Some(&o.id))
        .filter_map(|o| {
            let around = stands_in(&boxes, o);
            if o.id == found.id || around.iter().any(|above| above.id == found.id) {
                return None;
            }
            let within: Vec<&str> = around.iter().map(|above| above.name.as_str()).collect();
            let says = if within.is_empty() {
                o.name.clone()
            } else {
                format!("{}, in {}", o.name, within.join(" / "))
            };
            Some(json!({
                "id": o.id,
                "name": o.name,
                "kind": o.kind,
                "within": within,
                "says": says,
                "about": kind_label(&o.kind),
            }))
        })
        .collect();
    let mut menu = json!({
        "title": format!("Move \"{}\" into", found.name),
        "says": "Pick the box it goes into. It keeps its parts and connections; undo takes the move back.",
    });
    if found.parent.is_some() {
        menu["top"] = json!({ "name": "The top", "says": "The top: on the Overview", "about": "On the Overview" });
    }
    menu["places"] = places.into();
    menu["words"] =
        json!({ "search": "Find a box", "list": "Places to move it to", "none": "No box found." });
    Ok(menu)
}
