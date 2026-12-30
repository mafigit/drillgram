//! What a card's actions offer to pick from for its box, and the words of their dialogs, for a native
//! editor (#105): the places of "Move into…" (J121), and where "Add port" and "Add constraint" are
//! offered (J109, J113, #42), as apps/web `session/boxMenus.ts` has them. The
//! tools that do it are `edit.rs`'s, whose refusals are an agent's.

use serde_json::{Value, json};

use super::look::cards_seen;
use super::offers::{by_id, stands_in};
use super::{Fault, Opened, Session};
use crate::boxes::is_sticky_note;
use crate::flow_lines::flow_style;
use crate::model::{ModelObject, Workspace};
use crate::scene::frames::{framed_of, kind_label};
use crate::sysml::nearest_notation;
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

/// "Add port": the form a press opens, of a port on the border of this box.
fn port_on(id: &str) -> Value {
    json!({
        "key": "port",
        "says": "Add port",
        "opens": { "new": { "kind": "box", "uml": { "metaclass": "Port" } }, "portOn": id },
    })
}

/// The form "Add constraint" opens, of an OCL constraint on a box or a line.
fn constraint_form(on: &Value) -> Value {
    json!({
        "new": { "kind": "box", "shape": "stickyNote", "uml": { "metaclass": "Constraint" } },
        "constraintOn": on,
    })
}

/// `cardAdds`: a port on any box but a sticky note and a port, a constraint on any but a sticky note, where UML is
/// in use (J117), on the view or on the box.
fn card_adds(found: &ModelObject, uml_view: bool) -> Vec<Value> {
    if is_sticky_note(Some(found)) || !(uml_view || found.uml.is_some()) {
        return Vec::new();
    }
    let port = (!is_port(Some(found))).then(|| port_on(&found.id));
    let constraint = json!({
        "key": "constraint",
        "says": "Add constraint",
        "opens": constraint_form(&json!({ "object": found.id })),
    });
    port.into_iter().chain([constraint]).collect()
}

/// `lineAdds`: what the form of a line offers where UML is in use at it.
pub(super) fn line_adds(id: &str, in_uml: bool, locked: bool) -> Vec<Value> {
    if !in_uml || locked {
        return Vec::new();
    }
    vec![json!({
        "key": "constraint",
        "says": "Add constraint",
        "about": "Add an OCL constraint on this relationship",
        "opens": constraint_form(&json!({ "connection": id })),
    })]
}

/// `{box}` or `{frame: true}` → `{adds}`: what the card of that box on the open view offers to put on it, or the frame
/// of the opened box (`frameAdds`): a port alone, and none round lifelines. Nothing for a box without a card there.
pub(super) fn adds(session: &Session, opened: &Opened, asked: &Value) -> Result<Value, Fault> {
    let (ws, view) = (&opened.workspace, opened.view());
    let on_frame = asked["frame"] == true;
    let Some(id) = asked["box"].as_str().or(on_frame.then_some("")) else {
        let why = "This is asked with box, its id, or with frame.";
        return Err(Fault::Refused(why.into()));
    };
    if session.locked {
        return Ok(json!({ "adds": [] }));
    }
    let uml_view = nearest_notation(ws, view).is_some_and(|drawn_in| drawn_in.starts_with("uml"));
    let adds = if on_frame {
        let lifelines = view.interaction.is_some() || flow_style(Some(view)) == Some("sequence");
        let about = framed_of(ws, view).filter(|_| !lifelines);
        let mut adds = about.map_or_else(Vec::new, |about| card_adds(about, uml_view));
        adds.retain(|add| add["key"] == "port");
        adds
    } else if cards_seen(session, opened)?
        .iter()
        .any(|card| card.id == id)
    {
        crate::boxes::object(ws, id).map_or_else(Vec::new, |found| card_adds(found, uml_view))
    } else {
        Vec::new()
    };
    Ok(json!({ "adds": adds }))
}
