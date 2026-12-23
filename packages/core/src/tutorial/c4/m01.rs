//! Module 1 of the C4 course, why diagrams confuse (`modules/m01.ts`): the learner mends the first
//! sketch of Bike Share. The boxes of the sketch keep their ids from here on, so each is known by
//! its name, the sketch's or the example's, whatever kind it is by then.

use serde_json::json;

use super::bike_share::{example, label_of, move_card, place_on, point, spec};
use super::example::{BoxKey, LineKey};
use super::lesson::{name_of, part, relabel};
use super::seeds::sketch_seed;
use crate::boxes::object;
use crate::event::Applied;
use crate::js::trim;
use crate::model::{ModelObject, Point, ROOT_VIEW_ID, Workspace};
use crate::tutorial::checks::{no, state};
use crate::tutorial::course::{Written, work};
use crate::tutorial::matching::{is_generic_name, is_vague_label, same_name};
use crate::tutorial::plan::{Plan, Solution, ensure_kind, said};

/// `sketchKey`: which box of the example a box of the sketch is, by its name then or now.
pub(super) fn sketch_key(object: &ModelObject) -> Option<BoxKey> {
    let example = example();
    let mut drawn = example.sketch.iter();
    if let Some(drawn) = drawn.find(|one| same_name(&object.name, &[&one.name])) {
        return drawn.becomes.first().copied();
    }
    let mut names = example.names.iter();
    let found = names.find(|(_, names)| same_name(&object.name, names));
    found.map(|(key, _)| *key)
}

/// `sketchBox`: the box of the sketch that is a box of the example, wherever it stands now.
pub(super) fn sketch_box(ws: &Workspace, key: BoxKey) -> Option<&ModelObject> {
    let mut all = ws.model.objects.iter().map(|o| &**o);
    all.find(|o| sketch_key(o) == Some(key))
}

/// `SKETCHED_PARTS`: the parts of Ride Platform the sketch drew as boxes of their own.
pub(super) const SKETCHED_PARTS: [BoxKey; 5] = [
    BoxKey::RiderApp,
    BoxKey::OpsConsole,
    BoxKey::RideApi,
    BoxKey::RideStore,
    BoxKey::SmartLock,
];

/// `KINDS`: what each box of the sketch is, as a kind of box, and the shape that comes with it.
fn kind_of(key: BoxKey) -> Option<(&'static str, Option<&'static str>)> {
    match key {
        BoxKey::FleetTechnician => Some(("person", None)),
        BoxKey::RideStore => Some(("container", Some("cylinder"))),
        BoxKey::RiderApp | BoxKey::OpsConsole | BoxKey::RideApi | BoxKey::SmartLock => {
            Some(("container", None))
        }
        BoxKey::PaymentProvider | BoxKey::PushSms => Some(("softwareSystem", None)),
        _ => None,
    }
}

/// A box of the sketch made the kind it is.
pub(super) fn ensure_kind_of(plan: &mut Plan, id: &str, key: BoxKey) -> Applied<()> {
    match kind_of(key) {
        Some((kind, shape)) => ensure_kind(plan, Some(id), kind, None, shape),
        None => Ok(()),
    }
}

/// `LABELS`: what each line of the sketch says once mended, by the boxes at its ends.
fn mended_label(from: BoxKey, to: BoxKey) -> Option<String> {
    let line = match (from, to) {
        (BoxKey::Rider, BoxKey::RiderApp) => LineKey::RiderUsesApp,
        (BoxKey::FleetTechnician, BoxKey::OpsConsole) => LineKey::TechnicianUsesConsole,
        (BoxKey::RiderApp, BoxKey::RideApi) => LineKey::AppCallsApi,
        (BoxKey::OpsConsole, BoxKey::RideApi) => LineKey::ConsoleCallsApi,
        (BoxKey::RideApi, BoxKey::RideStore) => LineKey::ApiStores,
        (BoxKey::SmartLock, BoxKey::RideApi) => return Some(example().polling_line.label.clone()),
        (BoxKey::RideApi, BoxKey::PaymentProvider) => LineKey::ApiCharges,
        (BoxKey::RideApi, BoxKey::PushSms) => LineKey::ApiNotifies,
        _ => return None,
    };
    Some(label_of(line))
}

/// `AGENT_AT`: where the Support Agent stands on the Overview while the sketch is there.
const AGENT_AT: Point = Point { x: 1400.0, y: 40.0 };

/// `staff`: the persons who are not the Rider.
fn staff(ws: &Workspace) -> Vec<&ModelObject> {
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| o.kind == "person" && sketch_key(o) != Some(BoxKey::Rider))
        .collect()
}

/// `andMore`: how many more there are to do after the one a check names.
fn and_more(left: usize, what: &str) -> String {
    if left > 1 {
        format!(" (and {} more {what})", left - 1)
    } else {
        String::new()
    }
}

fn kind_word(kind: &str) -> String {
    match kind {
        "box" => "a plain box".into(),
        "softwareSystem" => "a software system".into(),
        other => format!("a {other}"),
    }
}

/// `kinded`: each box of the sketch made the kind it is, and the second person the staff were.
fn kinded() -> Solution {
    part(|plan| {
        for object in plan.state.model.objects.clone() {
            if let Some(key) = sketch_key(&object) {
                ensure_kind_of(plan, &object.id, key)?;
            }
        }
        if staff(&plan.state).len() >= 2 || sketch_box(&plan.state, BoxKey::SupportAgent).is_some()
        {
            return Ok(());
        }
        // Moved to its place when the model put it elsewhere.
        let made = plan.add(json!({
            "type": "objectAdded", "view": ROOT_VIEW_ID, "kind": "person",
            "name": spec(BoxKey::SupportAgent).name, "at": point(AGENT_AT),
        }))?;
        if let Some(made) = made
            && let Some(now) = place_on(&plan.state, ROOT_VIEW_ID, &made)?
            && now != AGENT_AT
        {
            move_card(plan, ROOT_VIEW_ID, &made, AGENT_AT)?;
        }
        Ok(())
    })
}

/// `labelled`: every line of the sketch says what it is for.
fn labelled() -> Solution {
    part(|plan| {
        let key_of = |ws: &Workspace, id: &str| object(ws, id).and_then(sketch_key);
        for line in plan.state.model.connections.clone() {
            if speaks(line.label.as_ref()) {
                continue;
            }
            let from = key_of(&plan.state, &line.from);
            let to = key_of(&plan.state, &line.to);
            if let (Some(from), Some(to)) = (from, to)
                && let Some(label) = mended_label(from, to)
            {
                relabel(plan, &line.id, &label)?;
            }
        }
        Ok(())
    })
}

/// Whether a label says something, and is no vague word.
pub(super) fn speaks(label: Option<&String>) -> bool {
    said(label) && !label.is_some_and(|label| is_vague_label(label))
}

/// `built`: every container of the sketch says its technology.
fn built() -> Solution {
    part(|plan| {
        for object in plan.state.model.objects.clone() {
            if object.kind != "container" || said(object.technology.as_ref()) {
                continue;
            }
            if let Some(technology) = sketch_key(&object).and_then(|k| spec(k).technology.clone()) {
                plan.act(json!({
                    "type": "objectEdited", "object": object.id, "name": object.name,
                    "details": { "technology": technology },
                }))?;
            }
        }
        Ok(())
    })
}

/// `renamed`: the boxes of the sketch called after their role in the domain.
fn renamed() -> Solution {
    part(|plan| {
        for one in &example().sketch {
            let mut all = plan.state.model.objects.iter();
            let drawn = all.find(|o| o.parent.is_none() && same_name(&o.name, &[&one.name]));
            if let (Some(drawn), Some(key)) = (drawn, one.becomes.first()) {
                let id = drawn.id.clone();
                plan.act(
                    json!({ "type": "objectRenamed", "object": id, "name": spec(*key).name }),
                )?;
            }
        }
        Ok(())
    })
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("why-lines")
            .seed(sketch_seed())
            .check(
                "lines-say",
                state(|ws| {
                    let lines = ws.model.connections.iter();
                    let silent: Vec<_> = lines.filter(|l| !speaks(l.label.as_ref())).collect();
                    let Some(line) = silent.first() else {
                        return Ok(None);
                    };
                    let from = name_of(ws, Some(&line.from));
                    let to = name_of(ws, Some(&line.to));
                    let more = and_more(silent.len(), "lines");
                    let label = trim(line.label.as_deref().unwrap_or_default());
                    if label.is_empty() {
                        return no(format!("The line from {from} to {to} says nothing yet{more}"));
                    }
                    no(format!(
                        "\"{label}\" tells nothing: say what {from} does with {to}{more}"
                    ))
                }),
            )
            .solve(labelled()),
        work("why-kinds")
            .check(
                "right-kinds",
                state(|ws| {
                    let mut wrong = Vec::new();
                    for o in &ws.model.objects {
                        match sketch_key(o).and_then(kind_of) {
                            Some((kind, _)) if o.kind != kind => wrong.push(format!(
                                "{} is {}, but it is {}: Change kind… in its More actions",
                                o.name,
                                kind_word(&o.kind),
                                kind_word(kind)
                            )),
                            None if o.kind == "box" => wrong.push(format!(
                                "{} is still a plain box: Change kind… in its More actions says what it is",
                                o.name
                            )),
                            _ => {}
                        }
                    }
                    let more = and_more(wrong.len(), "to change");
                    Ok(wrong.first().map(|first| format!("{first}{more}")))
                }),
            )
            .check(
                "store-shape",
                state(|ws| match sketch_box(ws, BoxKey::RideStore) {
                    None => no("The box that keeps the data is not on the diagram"),
                    Some(store) if store.shape.as_deref() == Some("cylinder") => Ok(None),
                    Some(store) => no(format!(
                        "{} keeps data, but its card is no cylinder: in its form, set Shape to Database",
                        store.name
                    )),
                }),
            )
            .check(
                "two-people",
                state(|ws| match staff(ws)[..] {
                    [] => no("There is nobody who works at Bike Share on the diagram yet"),
                    [one] => no(format!(
                        "{} stands for two jobs: add a person for the other one, the Support Agent",
                        one.name
                    )),
                    _ => Ok(None),
                }),
            )
            .solve(kinded()),
        work("why-technology")
            .check(
                "technology",
                state(|ws| {
                    let mut all = ws.model.objects.iter();
                    let bare =
                        all.find(|o| o.kind == "container" && !said(o.technology.as_ref()));
                    Ok(bare.map(|bare| {
                        format!("{} says nothing of what it is built with yet", bare.name)
                    }))
                }),
            )
            .solve(built()),
        work("why-names")
            .check(
                "domain-names",
                state(|ws| {
                    let example = example();
                    let sketched: Vec<&str> =
                        example.sketch.iter().map(|one| one.name.as_str()).collect();
                    let all = ws.model.objects.iter();
                    let vague: Vec<_> = all
                        .filter(|o| same_name(&o.name, &sketched) || is_generic_name(&o.name))
                        .collect();
                    let Some(first) = vague.first() else {
                        return Ok(None);
                    };
                    let more = and_more(vague.len(), "to rename");
                    if same_name(&first.name, &["Staff"]) {
                        return no(format!(
                            "\"Staff\" is a crowd, not a role: call it after the job, such as Fleet Technician{more}"
                        ));
                    }
                    no(format!(
                        "\"{}\" is a word from the whiteboard: say what the box is for Bike Share{more}",
                        first.name
                    ))
                }),
            )
            .solve(renamed()),
    ]
}
