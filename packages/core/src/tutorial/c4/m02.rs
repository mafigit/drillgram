//! Module 2 of the C4 course, one vocabulary (`modules/m02.ts`): the mended sketch nested in Ride
//! Platform, and a data store with no components.

use serde_json::json;

use super::bike_share::{
    clear_of_frames, ensure_box, example, inside, move_card, place_on, point, spec,
};
use super::example::BoxKey;
use super::lesson::{part, parts_of, remove_boxes, role};
use super::m01::{SKETCHED_PARTS, ensure_kind_of, sketch_box};
use super::m05::{STORE_TECHNOLOGY, platform, ride_store};
use crate::boxes::object;
use crate::event::Applied;
use crate::model::{ModelObject, Point, ROOT_VIEW_ID, Workspace};
use crate::tutorial::checks::{no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{ObjectMatch, find_object, find_objects, holds};
use crate::tutorial::plan::{Plan, Solution, said};

/// `PARENT_KIND`: what kind of box each kind of box stands in.
fn parent_kind(kind: &str) -> Option<&'static str> {
    match kind {
        "container" => Some("softwareSystem"),
        "component" => Some("container"),
        "code" => Some("component"),
        _ => None,
    }
}

/// `WORD`, and what an unfinished sentence of the reference says for a kind it has no word for.
fn word(kind: &str) -> Option<&'static str> {
    match kind {
        "softwareSystem" => Some("a software system"),
        "container" => Some("a container"),
        "component" => Some("a component"),
        _ => None,
    }
}

/// `isStore`: whether a container keeps data: its shape or its technology says so.
fn is_store(o: &ModelObject) -> bool {
    o.kind == "container"
        && (o.shape.as_deref() == Some("cylinder")
            || holds(
                o.technology.as_deref().unwrap_or_default(),
                STORE_TECHNOLOGY,
            ))
}

const NO_PLATFORM: &str = "There is no software system Ride Platform on the Overview yet";

/// `tablesSeed`, the fault of the fix step: the tables of the Ride Store drawn in it as components.
fn tables_seed() -> Solution {
    part(|plan| {
        let there = find_object(&plan.state, &ride_store()).map(|o| o.id.clone());
        let store = match there {
            Some(there) => Some(there),
            None => ensure_box(plan, BoxKey::RideStore)?,
        };
        let Some(store) = store else {
            return Ok(());
        };
        for table in &example().tables {
            let wanted = ObjectMatch::kind("component").named(&[&table.name]);
            let there = find_objects(&plan.state, &wanted);
            if there.iter().any(|o| o.parent.as_ref() == Some(&store)) {
                continue;
            }
            plan.act(json!({
                "type": "objectAdded", "view": inside(&store), "kind": "component",
                "name": table.name, "at": point(table.at),
                "details": { "technology": "PostgreSQL table", "description": "One row for each one." },
            }))?;
        }
        Ok(())
    })
}

/// `nest`: the sketch's containers moved into Ride Platform, each at its place there, and the
/// Overview tidied around it.
fn nest() -> Solution {
    part(|plan| {
        let Some(into) = ensure_box(plan, BoxKey::RidePlatform)? else {
            return Ok(());
        };
        for key in SKETCHED_PARTS {
            let drawn = find_object(&plan.state, &role(key, &[]));
            let drawn = drawn.or_else(|| sketch_box(&plan.state, key)).cloned();
            let Some(drawn) = drawn else {
                ensure_box(plan, key)?;
                continue;
            };
            ensure_kind_of(plan, &drawn.id, key)?;
            if drawn.parent.as_ref() != Some(&into) {
                plan.act(json!({ "type": "objectMovedInto", "object": drawn.id, "into": into }))?;
            }
        }
        // Each in its place once all are in, and the cards around the frame out of the way: a box
        // moved in takes the first free place among the parts. In rounds, as a card around the
        // frame may stand where a part goes until the parts in their places have grown the frame
        // and moved it clear.
        for _ in 0..3 {
            clear_of_frames(plan)?;
            let parts = SKETCHED_PARTS.map(|key| {
                let id = find_object(&plan.state, &role(key, &[])).map(|o| o.id.clone());
                (id, spec(key).at)
            });
            move_to(plan, &inside(&into), &parts)?;
        }
        // The people and the systems of others on the Overview.
        let around = [
            BoxKey::FleetTechnician,
            BoxKey::SupportAgent,
            BoxKey::PaymentProvider,
            BoxKey::PushSms,
        ]
        .map(|key| {
            let id = sketch_box(&plan.state, key).map(|o| o.id.clone());
            (id, spec(key).at)
        });
        move_to(plan, ROOT_VIEW_ID, &around)
    })
}

/// `moveTo`: cards moved to their places on a view, those that stand elsewhere there. A card is not
/// moved onto another, and one may stand where another goes until that one moves: so in rounds,
/// while any moves.
fn move_to(plan: &mut Plan, view: &str, places: &[(Option<String>, Point)]) -> Applied<()> {
    let away = |plan: &Plan| -> Applied<Vec<(String, Point)>> {
        let mut away = Vec::new();
        for (id, to) in places {
            if let Some(id) = id
                && let Some(now) = place_on(&plan.state, view, id)?
                && now != *to
            {
                away.push((id.clone(), *to));
            }
        }
        Ok(away)
    };
    let mut left = away(plan)?;
    let mut before = usize::MAX;
    while !left.is_empty() && left.len() < before {
        for (id, to) in &left {
            move_card(plan, view, id, *to)?;
        }
        before = left.len();
        left = away(plan)?;
    }
    Ok(())
}

/// The view inside a box a match describes, as the reference's `nav` says it: of no box, none's.
pub(super) fn way_inside(ws: &Workspace, of: &ObjectMatch) -> Applied<Way> {
    let id = find_object(ws, of).map_or("", |o| o.id.as_str());
    Ok(Way::view(inside(id)))
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("vocab-platform")
            .check(
                "platform",
                state(|ws| match find_object(ws, &platform()) {
                    None => no(NO_PLATFORM),
                    Some(found) if said(found.description.as_ref()) => Ok(None),
                    Some(_) => no("Ride Platform does not say what it does yet"),
                }),
            )
            .solve(part(|plan| {
                ensure_box(plan, BoxKey::RidePlatform).map(drop)
            })),
        work("vocab-nest")
            .check(
                "nested",
                state(|ws| {
                    if find_object(ws, &platform()).is_none() {
                        return no(NO_PLATFORM);
                    }
                    for key in SKETCHED_PARTS {
                        if find_object(ws, &role(key, &[])).is_some() {
                            continue;
                        }
                        return no(match sketch_box(ws, key) {
                            Some(drawn) => format!(
                                "{} is not inside Ride Platform yet: Move into… in its More actions puts it there",
                                drawn.name
                            ),
                            None => format!("There is no {} in Ride Platform yet", spec(key).name),
                        });
                    }
                    Ok(None)
                }),
            )
            .check(
                "parents",
                state(|ws| {
                    for o in &ws.model.objects {
                        let Some(wanted) = parent_kind(&o.kind) else {
                            continue;
                        };
                        let parent = o.parent.as_deref().and_then(|id| object(ws, id));
                        if parent.is_some_and(|parent| parent.kind == wanted) {
                            continue;
                        }
                        let not_in = parent
                            .map(|parent| format!(", not in {}", parent.name))
                            .unwrap_or_default();
                        return no(format!(
                            "{} is {}, so it belongs inside {}{not_in}",
                            o.name,
                            word(&o.kind).unwrap_or("undefined"),
                            word(wanted).unwrap_or("undefined"),
                        ));
                    }
                    Ok(None)
                }),
            )
            .solve(nest())
            .nav(|ws| way_inside(ws, &platform())),
        work("vocab-store")
            .seed(tables_seed())
            .check(
                "no-store-parts",
                state(|ws| {
                    for store in ws.model.objects.iter().filter(|o| is_store(o)) {
                        if let Some(part) = parts_of(ws, Some(&store.id)).first() {
                            return no(format!(
                                "{} is {} inside {}, which only keeps data",
                                part.name,
                                word(&part.kind).unwrap_or("a box"),
                                store.name
                            ));
                        }
                    }
                    Ok(None)
                }),
            )
            .solve(part(|plan| {
                let all = &plan.state.model.objects;
                let stores: Vec<&String> =
                    all.iter().filter(|o| is_store(o)).map(|o| &o.id).collect();
                let extra = all
                    .iter()
                    .filter(|o| o.parent.as_ref().is_some_and(|p| stores.contains(&p)))
                    .map(|o| o.id.clone())
                    .collect();
                remove_boxes(plan, extra)
            }))
            .nav(|ws| way_inside(ws, &ride_store())),
    ]
}
