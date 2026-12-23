//! The key of a view from the workspace alone (apps/web `export/viewKey.ts`): what the model says
//! is on it, without the canvas. A solution that gives meanings to the key reads this one, as the
//! reference's does; a check reads the key of the open view.

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use super::checks::KeyEntry;
use crate::boxes::{
    ELEMENT_KINDS, FILL_COLOURS, LINE_COLOURS, LINE_STYLES, find_view, is_sticky_note, object,
    open_view,
};
use crate::event::Applied;
use crate::model::{Connection, ModelObject, Workspace};
use crate::session::checks::parts::keys_in_order;

/// `card.uml?.metaclass === 'Actor'`.
fn is_actor(card: &ModelObject) -> bool {
    let metaclass = card.uml.as_ref().and_then(|uml| uml.get("metaclass"));
    metaclass.and_then(Value::as_str) == Some("Actor")
}

/// `viewKey`: its kinds, external boxes, lines, shapes and colours.
fn view_key(ws: &Workspace, view: &str) -> Applied<Value> {
    let opened = open_view(ws, view)?;
    let Some(view) = find_view(&opened, view) else {
        return Ok(json!({ "kinds": [], "external": false, "relationships": false }));
    };
    let left_off = view.left_off.as_deref().unwrap_or_default();
    let cards: Vec<&ModelObject> = keys_in_order(&view.positions)
        .into_iter()
        .filter(|id| !left_off.iter().any(|off| off == id))
        .filter_map(|id| object(&opened, id))
        .collect();
    let plain: Vec<&ModelObject> = cards
        .iter()
        .copied()
        .filter(|card| !is_sticky_note(Some(card)))
        .collect();
    let ids: HashSet<&str> = view.connections.iter().map(String::as_str).collect();
    let lines: Vec<&Connection> = opened
        .model
        .connections
        .iter()
        .map(|c| &**c)
        .filter(|line| ids.contains(line.id.as_str()))
        .collect();
    let drawn = |kind: &str| {
        plain.iter().any(|card| {
            card.kind == kind
                && !(kind == "box" && (card.uml.is_some() || card.sysml.is_some()))
                && !(kind == "person" && is_actor(card))
        })
    };
    let picked = |all: &[&'static str], is: &dyn Fn(&str) -> bool| {
        let picked: Vec<&str> = all.iter().copied().filter(|one| is(one)).collect();
        json!(picked)
    };
    let mut icons: Vec<&String> = Vec::new();
    for icon in cards.iter().flat_map(|card| card.icons.iter().flatten()) {
        if !icons.contains(&icon) {
            icons.push(icon);
        }
    }
    let icons: Vec<Value> = icons
        .into_iter()
        .map(|name| json!({ "name": name, "title": name }))
        .collect();
    let mut shapes: Vec<Value> = Vec::new();
    for card in &plain {
        if let Some(shape) = card.shape.as_ref().filter(|shape| !shape.is_empty())
            && card.uml.is_none()
            && card.sysml.is_none()
        {
            let shape = json!({ "kind": card.kind, "shape": shape });
            if !shapes.contains(&shape) {
                shapes.push(shape);
            }
        }
    }
    let mut key = Map::new();
    key.insert("kinds".into(), picked(ELEMENT_KINDS, &drawn));
    key.insert(
        "external".into(),
        json!(cards.iter().any(|card| card.external == Some(true))),
    );
    key.insert(
        "relationships".into(),
        json!(lines.iter().any(|l| l.uml.is_none() && l.sysml.is_none())),
    );
    key.insert(
        "linked".into(),
        json!(cards.iter().any(|card| card.sources.is_some())),
    );
    key.insert(
        "lineStyles".into(),
        picked(LINE_STYLES, &|style| {
            lines.iter().any(|line| line.line.as_deref() == Some(style))
        }),
    );
    key.insert(
        "lineColours".into(),
        picked(LINE_COLOURS, &|colour| {
            lines.iter().any(|l| l.colour.as_deref() == Some(colour))
        }),
    );
    key.insert(
        "fills".into(),
        picked(FILL_COLOURS, &|colour| {
            cards
                .iter()
                .any(|card| card.fill.as_deref() == Some(colour))
        }),
    );
    key.insert("icons".into(), json!(icons));
    key.insert("shapes".into(), json!(shapes));
    key.insert(
        "notes".into(),
        json!(cards.iter().any(|card| is_sticky_note(Some(card)))),
    );
    Ok(Value::Object(key))
}

/// `tutorialKey`: the entries of the key of a view, by the workspace alone.
pub(crate) fn tutorial_key(ws: &Workspace, view: &str) -> Applied<Vec<KeyEntry>> {
    let entries = crate::display::key::key_list(&view_key(ws, view)?);
    Ok(entries
        .into_iter()
        .map(|entry| KeyEntry {
            id: entry.id,
            words: entry.words,
        })
        .collect())
}
