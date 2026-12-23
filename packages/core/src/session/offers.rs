//! What "Add existing object" offers on the open view (J48, apps/web session/offers.ts): the boxes
//! of the model it can take (`placeableObjects`, `boxes::placeable_object`), each with where it
//! stands (`boxesAround`): "Overview", or "Inside Web Shop › API", the outermost first. The
//! Overview's come first, then the others, each in the model's order. `session_look`'s `placeable`.

use std::collections::HashMap;

use serde::Serialize;

use crate::boxes::placeable_object;
use crate::model::{ModelObject, View, Workspace};

/// A box a view can take, and where it stands.
#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Offer {
    pub id: String,
    pub name: String,
    pub kind: String,
    #[serde(rename = "where")]
    pub place: String,
}

/// `boxesAround` by names: the boxes an object stands inside, the outermost first; the model looked
/// up once, by id, as `objectById` finds an id: the first object that has it.
fn around(by_id: &HashMap<&str, &ModelObject>, object: &ModelObject) -> Vec<String> {
    let mut chain: Vec<&ModelObject> = vec![object];
    let mut at = object.parent.as_deref();
    while let Some(id) = at {
        let Some(found) = by_id.get(id).copied() else {
            break;
        };
        // A loop is refused by `validateWorkspace`; here it only ends the walk.
        if chain.iter().any(|o| std::ptr::eq(*o, found)) {
            break;
        }
        chain.push(found);
        at = found.parent.as_deref();
    }
    chain.iter().skip(1).rev().map(|o| o.name.clone()).collect()
}

/// `placeableOffers`: every box of the model the view can take, the Overview's first.
pub(crate) fn placeable(ws: &Workspace, view: &View) -> Vec<Offer> {
    let mut by_id: HashMap<&str, &ModelObject> = HashMap::new();
    for object in &ws.model.objects {
        by_id.entry(object.id.as_str()).or_insert(object);
    }
    let offers: Vec<Offer> = (ws.model.objects.iter())
        .filter(|object| placeable_object(ws, view, object))
        .map(|object| {
            let around = around(&by_id, object);
            Offer {
                id: object.id.clone(),
                name: object.name.clone(),
                kind: object.kind.clone(),
                place: if around.is_empty() {
                    "Overview".to_string()
                } else {
                    format!("Inside {}", around.join(" › "))
                },
            }
        })
        .collect();
    let (top, inside): (Vec<Offer>, Vec<Offer>) = offers
        .into_iter()
        .partition(|offer| offer.place == "Overview");
    top.into_iter().chain(inside).collect()
}
