//! What a native editor asks of a session beside its canvas, and does on it that is no agent's
//! tool (#105), as the web's editor has it in its menus and panels: the notations "Notation" offers
//! and the connections "Add step" offers (apps/web `session/menus.ts`), the comments of the open
//! diagram with their pins' places (`session/commentsHere.ts`), a person's comment, and "Restore
//! this version" (J149). In the full build alone: the web app has these in its own code.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::{Fault, Session, error, with};
use crate::boxes::{VIEW_NOTATIONS, find_view, is_placed, object};
use crate::describe::notation_label;
use crate::event::truthy;
use crate::from_text::from_text;
use crate::interactions::INTERACTION_NOTATIONS;
use crate::model::{Connection, View, Workspace};
use crate::opened::can_show;
use crate::sysml::nearest_notation;

/// `connectionOffer`: a connection by its ends, its label and its technology.
fn offer(ws: &Workspace, c: &Connection) -> Value {
    let name = |id: &str| object(ws, id).map_or_else(|| id.to_string(), |o| o.name.clone());
    let mut says = format!("{} to {}", name(&c.from), name(&c.to));
    if let Some(label) = c.label.as_deref().filter(|l| !l.is_empty()) {
        says.push_str(&format!(": {label}"));
    }
    if let Some(technology) = c.technology.as_deref().filter(|t| !t.is_empty()) {
        says.push_str(&format!(" [{technology}]"));
    }
    json!({ "id": c.id, "says": says })
}

/// `stepOffers`: the connections a step of the open flow is offered along (`flowAtHand`: those drawn
/// on a diagram of the same box, and those whose ends both stand on the flow), and the rest it can
/// go along (`flowSteppable`: both its ends can stand on the flow). None on a view that is no flow.
fn steps(ws: &Workspace, view: &View) -> Value {
    let (mut along, mut elsewhere) = (Vec::new(), Vec::new());
    if view.flow.is_some() {
        let drawn: HashSet<&str> = ws
            .views
            .iter()
            .filter(|v| v.scope == view.scope && v.flow.is_none())
            .flat_map(|v| v.connections.iter().map(String::as_str))
            .collect();
        // What an end answers is asked once: many lines end at one box.
        let mut shown: HashMap<&str, bool> = HashMap::new();
        let mut shows = |id| -> bool {
            *shown
                .entry(id)
                .or_insert_with(|| object(ws, id).is_some() && can_show(ws, view, id))
        };
        for c in ws.model.connections.iter() {
            if !(shows(&c.from) && shows(&c.to)) {
                continue;
            }
            let at_hand = drawn.contains(c.id.as_str())
                || (is_placed(view, &c.from) && is_placed(view, &c.to));
            let list = if at_hand { &mut along } else { &mut elsewhere };
            list.push(offer(ws, c));
        }
    }
    // By their ids, as the reference tells them apart.
    let ids: HashSet<Value> = along.iter().map(|o: &Value| o["id"].clone()).collect();
    elsewhere.retain(|o| !ids.contains(&o["id"]));
    json!({ "along": along, "elsewhere": elsewhere })
}

fn is_uml(notation: &str) -> bool {
    notation.starts_with("uml")
}

fn is_sysml(notation: &str) -> bool {
    notation.starts_with("sysml")
}

/// `usesUml`, `usesSysml`: whether the workspace has a view, a box or a line of the language.
fn uses(ws: &Workspace, uml: bool) -> bool {
    let of = if uml { is_uml } else { is_sysml };
    ws.views
        .iter()
        .any(|v| v.notation.as_deref().is_some_and(of) || (uml && v.interaction.is_some()))
        || (ws.model.objects.iter()).any(|o| (if uml { &o.uml } else { &o.sysml }).is_some())
        || (ws.model.connections.iter()).any(|c| (if uml { &c.uml } else { &c.sysml }).is_some())
}

/// `notationMenu`: what "Notation" offers (J89): any shapes or as the view around it is drawn, C4,
/// then UML's and SysML's in groups (J117, J140), unfolded where the workspace uses the language.
/// `null` on a flow, a sequence and a communication diagram.
fn notations(ws: &Workspace, view: &View) -> Value {
    let drawing = crate::overview::interaction_notation(view);
    if view.flow.is_some() || matches!(drawing, Some("umlSequence" | "umlCommunication")) {
        return Value::Null;
    }
    let own = view.notation.as_deref();
    let drawn_in = nearest_notation(ws, view);
    let bare = own.map(|_| {
        let mut bare = ws.clone();
        for one in bare.views.iter_mut().filter(|v| v.id == view.id) {
            let mut without = (**one).clone();
            without.notation = None;
            *one = without.into();
        }
        bare
    });
    let around = match &bare {
        None => drawn_in,
        Some(bare) => find_view(bare, &view.id).and_then(|v| nearest_notation(bare, v)),
    };
    let choice = |notation: &str| json!({ "notation": notation, "label": notation_label(notation), "picked": own == Some(notation) });
    let group = |title: &str, uml: bool, sequence: Value| {
        let of = |n: &&&str| {
            if uml {
                is_uml(n) && !INTERACTION_NOTATIONS.contains(*n)
            } else {
                is_sysml(n) && **n != "sysmlSequence"
            }
        };
        let choices: Vec<Value> = (VIEW_NOTATIONS.iter().filter(of).map(|n| choice(n))).collect();
        json!({ "title": title, "used": uses(ws, uml), "choices": choices, "sequence": sequence })
    };
    let mut menu = Map::new();
    if let Some(own) = own {
        menu.insert("own".into(), json!(own));
    }
    if let Some(drawn_in) = drawn_in {
        menu.insert("drawnIn".into(), json!(drawn_in));
    }
    let none = around.map_or_else(
        || "Any shapes".to_string(),
        |n| format!("As around it: {}", notation_label(n)),
    );
    menu.insert(
        "choices".into(),
        json!([{ "label": none, "picked": own.is_none() }, choice("c4")]),
    );
    menu.insert(
        "groups".into(),
        json!([
            group(
                "UML",
                true,
                json!({ "notation": "umlSequence", "label": "New sequence diagram…" })
            ),
            group(
                "SysML",
                false,
                json!({ "notation": "sysmlSequence", "label": "New SysML sequence view…" })
            ),
        ]),
    );
    Value::Object(menu)
}

/// `threadPlace`: where a thread's pin is: on its card, where that card is now; else where it was placed.
fn place(ws: &Workspace, thread: &Value) -> Value {
    let on = thread.get("card").and_then(|card| {
        let view = find_view(ws, thread.get("view")?.as_str()?)?;
        let at = view.positions.get(card.get("object")?.as_str()?)?;
        let offset = |axis: &str| card["offset"][axis].as_f64();
        Some(json!({ "x": at.x + offset("x")?, "y": at.y + offset("y")? }))
    });
    on.unwrap_or_else(|| thread["at"].clone())
}

/// `commentsHere`: the open threads of the view, each with its pin's `place`, and the resolved.
fn comments(threads: &[Value], ws: &Workspace, view: &View) -> Value {
    let here = |t: &&Value| t.get("view").and_then(Value::as_str) == Some(&view.id);
    let (resolved, open): (Vec<&Value>, Vec<&Value>) =
        (threads.iter().filter(here)).partition(|t| truthy(t.get("resolved")));
    let pins: Vec<Value> = open
        .into_iter()
        .map(|thread| {
            let mut pin = thread.clone();
            pin["place"] = place(ws, thread);
            pin
        })
        .collect();
    json!({ "pins": pins, "resolved": resolved })
}

/// A comment event as useComments.ts makes it of what a person did: a thread is started on the
/// open view, `card` (the box's id) with where on it the place is; a card not on the view is none.
fn placed(view: &View, event: &Value) -> Value {
    let Some(asked) = event.as_object() else {
        return event.clone();
    };
    if event.get("type").and_then(Value::as_str) != Some("started") {
        return event.clone();
    }
    let on = asked.get("card").and_then(Value::as_str).and_then(|card| {
        let (at, stands) = (&event["at"], view.positions.get(card)?);
        let offset =
            json!({ "x": at["x"].as_f64()? - stands.x, "y": at["y"].as_f64()? - stands.y });
        Some(json!({ "object": card, "offset": offset }))
    });
    let mut made = Map::new();
    for (key, said) in asked {
        match key.as_str() {
            "card" | "view" => {}
            _ => {
                made.insert(key.clone(), said.clone());
            }
        }
    }
    made.insert("view".into(), json!(view.id));
    if let Some(on) = on {
        made.insert("card".into(), on);
    }
    Value::Object(made)
}

fn answered(session: &mut Session, asked: &Value) -> Result<Value, Fault> {
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    Ok(match asked["do"].as_str() {
        Some("notations") => notations(ws, view),
        Some("steps") => steps(ws, view),
        Some("comments") => comments(session.history.comments(), ws, view),
        // Also while the workspace is locked, as on the web: it is looked at, and talked about.
        Some("comment") => {
            let Some(at) = asked["at"].as_str() else {
                return Err(Fault::Refused("A comment needs its time.".into()));
            };
            let event = placed(view, &asked["event"]);
            json!({ "changed": session.history.comment(&event, at) })
        }
        // What comes after the change viewed is dropped for good: only where something does.
        Some("restore") => {
            let cursor = session.history.cursor();
            let changed = !session.locked
                && cursor < session.history.log().len()
                && session.history.restore(cursor as f64);
            session.settle();
            json!({ "changed": changed })
        }
        _ => {
            return Err(Fault::Refused(format!(
                "An editor does no {}.",
                asked["do"]
            )));
        }
    })
}

/// `{handle, do: "notations" | "steps" | "comments" | "comment" | "restore", …}` → what it offers,
/// shows or changed. `comment`: `{event, at}`, an event of a comment as the web's `CommentEvent`,
/// `view` the open one and `card` the id of the box it is placed on; `{changed}`. `{refused}` in
/// words, `{unported}` where the core does not open the view.
pub fn editor_json(input: &str) -> String {
    let asked: Value = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("nothing an editor asks: {why}")),
    };
    let Some(handle) = asked["handle"].as_u64() else {
        return error("no handle");
    };
    with(handle as usize, |session| match answered(session, &asked) {
        Ok(answer) => answer.to_string(),
        Err(Fault::Refused(words)) => json!({ "refused": words }).to_string(),
        Err(Fault::Unported(why)) => json!({ "unported": why }).to_string(),
        Err(fault) => error(format!("{fault:?}")),
    })
    .unwrap_or_else(|| error(format!("no session {handle}")))
}
