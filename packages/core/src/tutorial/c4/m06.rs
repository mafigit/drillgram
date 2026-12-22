//! Module 6 of the C4 course, is it one container? (`modules/m06.ts`).

use serde_json::json;

use super::bike_share::{
    box_id, ensure_box, ensure_line, example, label_of, line_id, match_of, spec,
};
use super::example::{BoxKey, LineKey};
use super::lesson::{name_of, part, parts_of, relabel, remove_boxes, remove_lines, words_lacking};
use super::m02::way_inside;
use super::m05::{STORE_TECHNOLOGY, TOPIC_TECHNOLOGY, technology_of};
use super::seeds::fleet_features_seed;
use crate::model::{ModelObject, Workspace};
use crate::tutorial::checks::{no, state};
use crate::tutorial::course::{Written, work};
use crate::tutorial::matching::{ObjectMatch, find_object, holds, same_name};
use crate::tutorial::plan::{line_between, said};

/// `isStore`: a container that keeps data: a database schema, files.
fn is_store(o: &ModelObject) -> bool {
    holds(technology_of(o), STORE_TECHNOLOGY)
        || matches!(o.shape.as_deref(), Some("cylinder" | "bucket"))
}

/// `isTopic`: a container that carries messages: a topic, a queue.
fn is_topic(o: &ModelObject) -> bool {
    holds(technology_of(o), TOPIC_TECHNOLOGY) || o.shape.as_deref() == Some("queue")
}

/// `isProgram`: a container that neither keeps data nor carries messages.
pub(super) fn is_program(o: &ModelObject) -> bool {
    o.kind == "container" && !is_store(o) && !is_topic(o)
}

fn fleet() -> ObjectMatch {
    match_of(BoxKey::FleetManagement)
}

/// `fleetParts`: the containers of Fleet Management.
fn fleet_parts(ws: &Workspace) -> Vec<&ModelObject> {
    let fleet = find_object(ws, &fleet());
    let mut parts = parts_of(ws, fleet.map(|o| o.id.as_str()));
    parts.retain(|o| o.kind == "container");
    parts
}

/// `listed`: names in a row: "A, B and C".
pub(super) fn listed(names: &[&str]) -> String {
    match names {
        [before @ .., last] if !before.is_empty() => format!("{} and {last}", before.join(", ")),
        _ => names.join(""),
    }
}

const NO_FLEET: &str = "There is no software system Fleet Management yet";

/// `fleetSplit`: Fleet Management holds a program and a store for its data, the program writing to
/// the store with a protocol.
fn fleet_split(ws: &Workspace) -> Option<String> {
    if find_object(ws, &fleet()).is_none() {
        return Some(NO_FLEET.into());
    }
    let parts = fleet_parts(ws);
    let Some(store) = parts.iter().find(|o| is_store(o)) else {
        return Some("Fleet Management has no container for its data yet".into());
    };
    let Some(program) = parts.iter().find(|o| is_program(o)) else {
        return Some("Fleet Management has no container for its program yet".into());
    };
    if let Some(lacks) = words_lacking(program).or_else(|| words_lacking(store)) {
        return Some(lacks);
    }
    let there = line_between(ws, &program.id, &store.id);
    let back = line_between(ws, &store.id, &program.id);
    let (a, b) = (&program.name, &store.name);
    if there.is_none() && back.is_some() {
        return Some(format!(
            "The line between {a} and {b} points the wrong way: {a} is the one that keeps its data in {b}, so delete it and draw it from the other end"
        ));
    }
    let Some(there) = there.filter(|there| said(there.label.as_ref())) else {
        return Some(format!("There is no labelled line from {a} to {b} yet"));
    };
    if said(there.technology.as_ref()) {
        return None;
    }
    Some(format!(
        "The line from {a} to {} says no protocol yet",
        name_of(ws, Some(&store.id))
    ))
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("one-container-split")
            .seed(fleet_features_seed())
            .check(
                "one-program",
                state(|ws| {
                    if find_object(ws, &fleet()).is_none() {
                        return no(NO_FLEET);
                    }
                    let mut programs = fleet_parts(ws);
                    programs.retain(|o| is_program(o));
                    if programs.len() <= 1 {
                        return Ok(None);
                    }
                    let names: Vec<&str> = programs.iter().map(|o| o.name.as_str()).collect();
                    no(format!(
                        "{} are built and released as one program: make them one container",
                        listed(&names)
                    ))
                }),
            )
            .check("fleet-split", state(|ws| Ok(fleet_split(ws))))
            .solve(part(|plan| {
                if ensure_box(plan, BoxKey::FleetManagement)?.is_none() {
                    return Ok(());
                }
                let api = spec(BoxKey::FleetApi);
                let example = example();
                let mut programs = fleet_parts(&plan.state);
                programs.retain(|o| is_program(o));
                let called = |name: &str| programs.iter().find(|o| same_name(&o.name, &[name]));
                let first = example.fleet_features.first();
                let kept = called(&api.name)
                    .or_else(|| first.and_then(|first| called(&first.name)))
                    .or(programs.first())
                    .map(|o| ModelObject::clone(o));
                if let Some(kept) = kept {
                    let others = programs.iter().filter(|o| o.id != kept.id);
                    let others = others.map(|o| o.id.clone()).collect();
                    let name = if same_name(&kept.name, &[&api.name]) {
                        &kept.name
                    } else {
                        &api.name
                    };
                    if *name != kept.name
                        || kept.technology != api.technology
                        || kept.description.as_ref() != Some(&api.description)
                    {
                        plan.act(json!({
                            "type": "objectEdited", "object": kept.id, "name": name,
                            "details": {
                                "technology": api.technology, "description": api.description,
                            },
                        }))?;
                    }
                    remove_boxes(plan, others)?;
                }
                let store = ensure_box(plan, BoxKey::FleetStore)?;
                // A line drawn from the store to the program points the wrong way: it goes, and
                // the right one comes.
                let program = box_id(&plan.state, BoxKey::FleetApi);
                remove_lines(plan, |c| {
                    Some(&c.from) == store.as_ref() && Some(&c.to) == program.as_ref()
                })?;
                // The merged program plans moves too, which the line from the fault's Repairs left
                // out.
                if let Some(plans) = line_id(&plan.state, LineKey::TechnicianPlans) {
                    let mut lines = plan.state.model.connections.iter();
                    let says = lines.find(|c| c.id == plans).and_then(|c| c.label.as_ref());
                    if says == Some(&example.repairs_line) {
                        relabel(plan, &plans, &label_of(LineKey::TechnicianPlans))?;
                    }
                }
                ensure_line(plan, LineKey::TechnicianPlans)?;
                ensure_line(plan, LineKey::FleetStores).map(drop)
            }))
            .nav(|ws| way_inside(ws, &fleet())),
    ]
}
