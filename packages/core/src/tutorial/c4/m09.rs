//! Module 9 of the C4 course, one feature at runtime (`modules/m09.ts`): the flow "Unlock a bike"
//! inside Ride Platform, with its replies, drawn as a sequence and back.

use serde_json::{Value, json};

use super::bike_share::{ensure_box, ensure_line, example, inside, opened, show};
use super::example::BoxKey;
use super::lesson::{name_of, part};
use super::m05::{
    TOPIC_TECHNOLOGY, lock_gateway, platform, ride_api, ride_store, rider_app, smart_lock,
    technology_of,
};
use crate::boxes::{find_view, object};
use crate::event::Applied;
use crate::flow_lines::flow_style;
use crate::model::{FlowStep, View, Workspace};
use crate::session::checks::parts::keys_in_order;
use crate::tutorial::checks::{Verdict, action, no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{ObjectMatch, find_object, holds, same_name};
use crate::tutorial::plan::{Plan, Solution, with};

const NO_FLOW: &str =
    "There is no flow \"Unlock a bike\" in Ride Platform yet: start one with New flow";

/// `unlockFlow`: the flow of Ride Platform that tells unlocking, by its name loosely.
fn unlock_flow(ws: &Workspace) -> Option<&View> {
    const NAMES: [&str; 4] = [
        "Unlock bike",
        "Unlocking a bike",
        "Unlock the bike",
        "Unlock",
    ];
    let platform = find_object(ws, &platform())?;
    let example = example();
    ws.views.iter().map(|v| &**v).find(|v| {
        let name = v.name.as_deref().unwrap_or_default();
        v.flow.is_some()
            && v.scope.as_ref() == Some(&platform.id)
            && (same_name(name, &[&example.unlock_flow.name]) || same_name(name, &NAMES))
    })
}

fn is_sequence(flow: &View) -> bool {
    flow_style(Some(flow)) == Some("sequence")
}

/// A step of a flow with the boxes it goes from and to, as it is read.
struct Told<'w> {
    step: &'w FlowStep,
    from: &'w str,
    to: &'w str,
}

impl Told<'_> {
    fn replies(&self) -> bool {
        self.step.reverse == Some(true)
    }
}

/// `stepsOf`: each step of a flow with its ends: a reply the other way round.
fn steps_of<'w>(ws: &'w Workspace, flow: &'w View) -> Vec<Told<'w>> {
    let steps = flow.flow.iter().flat_map(|flow| &flow.steps);
    steps
        .filter_map(|step| {
            let mut lines = ws.model.connections.iter();
            let line = lines.find(|c| c.id == step.connection)?;
            let (mut from, mut to) = (line.from.as_str(), line.to.as_str());
            if step.reverse == Some(true) {
                std::mem::swap(&mut from, &mut to);
            }
            Some(Told { step, from, to })
        })
        .collect()
}

fn id_of<'w>(ws: &'w Workspace, of: &ObjectMatch) -> Option<&'w str> {
    find_object(ws, of).map(|o| o.id.as_str())
}

/// `told`: the unlock in five steps, in the order the text gives.
fn told(ws: &Workspace) -> Verdict {
    let Some(flow) = unlock_flow(ws) else {
        return no(NO_FLOW);
    };
    let steps = steps_of(ws, flow);
    let app = id_of(ws, &rider_app());
    let api = id_of(ws, &ride_api());
    let store = id_of(ws, &ride_store());
    let gateway = id_of(ws, &lock_gateway());
    let lock = id_of(ws, &smart_lock());
    let is_topic = |id: &str| {
        let of = object(ws, id);
        of.is_some_and(|of| holds(technology_of(of), TOPIC_TECHNOLOGY))
    };
    // Each step as the text asks for it: between which boxes, read from where to where.
    const WANTED: [&str; 5] = [
        "the Rider App asking the Ride API to unlock the bike",
        "the Ride API recording the start of the ride in the Ride Store",
        "the Ride API publishing the unlock request to lock-events",
        "the Lock Gateway taking the request from lock-events, along its line to the topic",
        "the Lock Gateway telling the Smart Lock to open",
    ];
    let fits = |at: usize, s: &Told| {
        let (from, to) = (Some(s.from), Some(s.to));
        match at {
            0 => from == app && to == api,
            1 => from == api && to == store,
            2 => from == api && is_topic(s.to),
            3 => from == gateway && is_topic(s.to),
            _ => from == gateway && to == lock,
        }
    };
    for (at, says) in WANTED.iter().enumerate() {
        let told = steps.get(at);
        if !told.is_some_and(|step| !step.replies() && fits(at, step)) {
            return no(format!("Step {} is {says}", at + 1));
        }
    }
    Ok(None)
}

/// `oneScope`: only what takes part stands on the flow, all at the level of containers.
fn one_scope(ws: &Workspace) -> Verdict {
    let Some(flow) = unlock_flow(ws) else {
        return no(NO_FLOW);
    };
    let steps = steps_of(ws, flow);
    if steps.is_empty() {
        return no("The flow has no steps yet, so nothing on it takes part");
    }
    let ends: Vec<&str> = steps.iter().flat_map(|s| [s.from, s.to]).collect();
    if let Some(on) = opened(ws, &flow.id)? {
        let cards = keys_in_order(&on.positions);
        if let Some(idle) = cards.iter().find(|id| !ends.contains(id)) {
            return no(format!(
                "{} stands on the flow but takes part in no step: take it off",
                name_of(ws, Some(idle))
            ));
        }
    }
    let mut boxes = ends.iter().filter_map(|id| object(ws, id));
    let deep = boxes.find(|o| o.kind == "component" || o.kind == "code");
    Ok(deep.map(|deep| {
        format!(
            "{} is a part inside a container: this flow stays at the level of containers",
            deep.name
        )
    }))
}

/// `replied`: the lock answers, and the answer reaches the Rider App.
fn replied(ws: &Workspace) -> Verdict {
    let Some(flow) = unlock_flow(ws) else {
        return no(NO_FLOW);
    };
    let steps = steps_of(ws, flow);
    let app = id_of(ws, &rider_app());
    let gateway = id_of(ws, &lock_gateway());
    let lock = id_of(ws, &smart_lock());
    let mut answers = steps
        .iter()
        .filter(|s| Some(s.from) == lock && Some(s.to) == gateway)
        .peekable();
    if answers.peek().is_none() {
        return no(
            "The Smart Lock does not answer the Lock Gateway yet: add a reply back along the line Sends open commands to",
        );
    }
    if !answers.any(Told::replies) {
        return no(
            "The lock's answer goes along its own line, which reports that it is shut: the answer belongs on the line of the command, Sends open commands to, marked as a reply",
        );
    }
    match steps.last() {
        Some(last) if last.replies() && Some(last.to) == app => Ok(None),
        _ => no("The flow does not end with a reply that reaches the Rider App yet"),
    }
}

/// `ensureFlow`: the flow, made with its cards where the example has them when it is not there; its
/// id.
fn ensure_flow(plan: &mut Plan) -> Applied<Option<String>> {
    let Some(platform) = ensure_box(plan, BoxKey::RidePlatform)? else {
        return Ok(None);
    };
    let example = example();
    if unlock_flow(&plan.state).is_none() {
        let name = &example.unlock_flow.name;
        plan.act(json!({ "type": "flowAdded", "view": inside(&platform), "name": name }))?;
    }
    let Some(flow) = unlock_flow(&plan.state).map(|flow| flow.id.clone()) else {
        return Ok(None);
    };
    for (key, place) in &example.unlock_flow.places {
        show(plan, &flow, *key, *place)?;
    }
    Ok(Some(flow))
}

/// `tell`: the first `count` steps of the flow, in their order: a step that is there elsewhere
/// moved to its place, a missing one added there. Steps the learner added besides stay after them.
fn tell(plan: &mut Plan, count: usize) -> Applied<()> {
    let Some(flow) = ensure_flow(plan)? else {
        return Ok(());
    };
    for (at, wanted) in example().unlock_flow.steps.iter().take(count).enumerate() {
        let Some(connection) = ensure_line(plan, wanted.line)? else {
            continue;
        };
        let reverse = wanted.reverse == Some(true);
        let fits =
            |s: &FlowStep| s.connection == connection && (s.reverse == Some(true)) == reverse;
        let now = find_view(&plan.state, &flow).and_then(|v| v.flow.as_ref());
        let now = now.map_or(&[][..], |flow| &flow.steps);
        if now.get(at).is_some_and(fits) {
            continue;
        }
        if let Some(later) = now.iter().skip(at + 1).find(|s| fits(s)) {
            let change = json!({
                "type": "flowStepMoved", "view": flow, "step": later.id, "position": at,
            });
            plan.act(change)?;
            continue;
        }
        let added = json!({
            "type": "flowStepAdded", "view": flow, "connection": connection, "text": wanted.text,
        });
        let added = with(added, "technology", wanted.technology.as_deref());
        let added = with(added, "reverse", reverse.then_some(true));
        plan.act(with(added, "position", Some(at)))?;
    }
    Ok(())
}

/// `style`: the flow, told to its end when it is not there, drawn in a style.
fn style(to: &'static str) -> Solution {
    part(move |plan| {
        if unlock_flow(&plan.state).is_none() {
            tell(plan, usize::MAX)?;
        }
        let Some(flow) = unlock_flow(&plan.state).map(|flow| flow.id.clone()) else {
            return Ok(());
        };
        plan.act(json!({ "type": "flowStyleSet", "view": flow, "style": to }))
    })
}

fn to_flow(ws: &Workspace) -> Applied<Way> {
    Ok(Way::view(unlock_flow(ws).map_or("", |flow| &flow.id)))
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("runtime-flow")
            .check("story", state(told))
            .check("one-scope", state(one_scope))
            .solve(part(|plan| tell(plan, 5)))
            .nav(to_flow),
        work("runtime-reply")
            .check("replies", state(replied))
            .solve(part(|plan| tell(plan, usize::MAX)))
            .nav(to_flow),
        work("runtime-sequence")
            .check(
                "sequence",
                state(|ws| match unlock_flow(ws) {
                    None => no(NO_FLOW),
                    Some(flow) if is_sequence(flow) => Ok(None),
                    Some(_) => no(
                        "The flow is still drawn as a collaboration: pick Sequence under Flow style",
                    ),
                }),
            )
            .solve(style("sequence"))
            .nav(to_flow),
        work("runtime-back")
            .check(
                "switched-back",
                action(|actions, ws| {
                    let Some(flow) = unlock_flow(ws) else {
                        return no(NO_FLOW);
                    };
                    let is = |event: &Value, key: &str, said: &str| {
                        event.get(key).and_then(Value::as_str) == Some(said)
                    };
                    let back = actions.iter().any(|event| {
                        is(event, "type", "flowStyleSet")
                            && is(event, "view", &flow.id)
                            && is(event, "style", "collaboration")
                    });
                    if back && !is_sequence(flow) {
                        return Ok(None);
                    }
                    no("The flow has not been switched back to Collaboration yet")
                }),
            )
            .solve(style("collaboration"))
            .nav(to_flow),
    ]
}
