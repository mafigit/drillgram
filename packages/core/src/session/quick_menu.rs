//! What the quick menu offers (J34), for a native editor (#105), as apps/web `session/quickMenu.ts`
//! has it: on the empty canvas the shapes the reader picked last and "Add existing object", on a card
//! what the bar over a selected card does, and Delete. What a shape makes is `shape_menus.rs`'s.

use std::rc::Rc;

use serde_json::{Value, json};

use super::look::cards_seen;
use super::shape_menus::{icons_given, libraries};
use super::shape_table::LIBRARIES;
use super::{Fault, Opened, Session};
use crate::boxes::placeable_object;
use crate::js;

/// So many shapes the ring offers.
const OFFERED: usize = 6;

/// A shape picked is kept by these two names.
fn picked(asked: &Value) -> Vec<(&str, &str)> {
    let list = asked["recent"].as_array().into_iter().flatten();
    list.filter_map(|one| Some((one["library"].as_str()?, one["label"].as_str()?)))
        .collect()
}

/// `canvasQuickMenu` of `ringShapes`: the first six shapes picked that a library still has, the plain box
/// where there is none, then "Add existing object".
fn on_canvas(opened: &Opened, asked: &Value) -> Result<Vec<Value>, Fault> {
    let picked = picked(asked);
    // The clouds' libraries are made of the app's icons, wanted only where one of theirs was picked.
    let ours = |name: &str| LIBRARIES.iter().any(|(library, ..)| *library == name);
    let icons = if picked.iter().all(|(library, _)| ours(library)) {
        Rc::default()
    } else {
        icons_given()?
    };
    let libraries = libraries(&icons);
    let find = |(name, label): &(&str, &str)| {
        let library = libraries.iter().find(|library| library.name == *name)?;
        let shapes = &library.shapes;
        // `shapeNamed`: by its name, else by that of a thing of its language ("Rust trait").
        if let Some(shape) = shapes.iter().find(|shape| shape.label == *label) {
            return Some((library.name, shape, None));
        }
        let mut variants = shapes.iter().map(|shape| (shape, shape.variant(label)));
        let (shape, variant) = variants.find(|(_, variant)| variant.is_some())?;
        Some((library.name, shape, variant))
    };
    let mut shapes: Vec<_> = picked.iter().filter_map(find).take(OFFERED).collect();
    if shapes.is_empty() {
        let basic = libraries.first();
        shapes.extend(basic.map(|basic| (basic.name, &basic.shapes[0], None)));
    }
    let mut items: Vec<Value> = (shapes.into_iter().enumerate())
        .map(|(at, (library, shape, variant))| {
            // In sentence case, as a menu says it (J154); a product and a language keep their names.
            let name = match &variant {
                Some(variant) => variant.clone(),
                None if shape.icon.is_some() || !shape.constructs.is_empty() => shape.label.into(),
                None => js::lower(shape.label),
            };
            let mut told = match &variant {
                Some(variant) => shape.told_as(variant),
                None => shape.told(true),
            };
            told.insert("library".into(), json!(library));
            told.insert("add".into(), shape.add(variant));
            json!({ "key": at.to_string(), "says": format!("Add {name}"), "shape": told })
        })
        .collect();
    let (ws, view) = (&opened.workspace, opened.view());
    let existing = (ws.model.objects.iter()).any(|object| placeable_object(ws, view, object));
    items.push(json!({ "key": "existing", "says": "Add existing object", "disabled": !existing }));
    Ok(items)
}

/// `cardQuickMenu`: nothing for a card that is not on the view.
fn on_card(session: &Session, opened: &Opened, id: &str) -> Result<Vec<Value>, Fault> {
    let cards = cards_seen(session, opened)?;
    let Some(card) = cards.into_iter().find(|card| card.id == id) else {
        return Ok(Vec::new());
    };
    let mut items = Vec::new();
    if card.data.opens {
        items.push(json!({ "key": "open", "says": "Open" }));
    }
    if !session.locked {
        items.push(json!({ "key": "edit", "says": "Edit" }));
        if card.data.shape.as_deref() != Some("stickyNote") {
            items.push(json!({ "key": "icons", "says": "Icons" }));
        }
        items.push(json!({ "key": "connect", "says": "Connect to…" }));
        items.push(json!({ "key": "delete", "says": "Delete", "destructive": true }));
    }
    Ok(items)
}

/// The ring on a `card`, else on the empty canvas, where it offers nothing while locked.
pub(super) fn quick_menu(
    session: &Session,
    opened: &Opened,
    asked: &Value,
) -> Result<Value, Fault> {
    let items = match asked["card"].as_str() {
        Some(id) => on_card(session, opened, id)?,
        None if session.locked => Vec::new(),
        None => on_canvas(opened, asked)?,
    };
    Ok(json!({ "items": items }))
}
