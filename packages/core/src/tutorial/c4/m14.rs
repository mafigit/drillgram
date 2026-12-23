//! Module 14 of the C4 course, working at scale (`modules/m14.ts`): the container most others need,
//! a view for the payments squad, a decision record, where riders' personal data is kept, and a
//! misleading name changed once.

use serde_json::{Value, json};

use super::bike_share::{box_id, ensure_box, example, inside, opened, shown_on, spec};
use super::example::{BoxKey, DecisionKey};
use super::parts::{
    components, hanging_on, paying, paying_view, personal_data, personal_data_group, push_decision,
    tagged_in,
};
use crate::boxes::object;
use crate::event::Applied;
use crate::model::{Decision, ModelObject, Workspace};
use crate::tutorial::checks::{Verdict, action, no, state};
use crate::tutorial::course::{Way, Written, pick, work};
use crate::tutorial::matching::same_name;
use crate::tutorial::plan::{Solution, said, solution, with};

/// `STAFF_CONSOLE`: the console's new name, and what else will do for it.
const STAFF_CONSOLE: [&str; 4] = ["Staff Console", "Staff Portal", "Staff App", "Staff Tool"];

/// `containersOfPlatform`; without a Ride Platform, those that stand in no box.
fn containers_of_platform(ws: &Workspace) -> Vec<&ModelObject> {
    let platform = box_id(ws, BoxKey::RidePlatform);
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| o.kind == "container" && o.parent == platform)
        .collect()
}

fn renamed_console(ws: &Workspace) -> Option<&ModelObject> {
    let mut all = containers_of_platform(ws).into_iter();
    all.find(|o| same_name(&o.name, &STAFF_CONSOLE))
}

fn ops_console(ws: &Workspace) -> Option<&ModelObject> {
    let name = &spec(BoxKey::OpsConsole).name;
    let mut all = containers_of_platform(ws).into_iter();
    all.find(|o| same_name(&o.name, &[name]))
}

/// `linesInto`: how many lines end at each container of Ride Platform.
fn lines_into(ws: &Workspace) -> Vec<(&ModelObject, usize)> {
    let count = |id: &str| {
        let lines = ws.model.connections.iter();
        lines.filter(|c| c.to == id).count()
    };
    let all = containers_of_platform(ws).into_iter();
    all.map(|o| (o, count(&o.id))).collect()
}

/// What is said of a box picked as the one most lines point at.
fn why_hub(ws: &Workspace, id: &str) -> String {
    let counts = lines_into(ws);
    let name = object(ws, id).map_or("This box", |o| &o.name);
    let Some((_, n)) = counts.iter().find(|(o, _)| o.id == id) else {
        return format!(
            "{name} is not one of Ride Platform's containers: those are the cards inside its frame, on its own view."
        );
    };
    let most = counts.iter().map(|(_, n)| *n).max().unwrap_or(0);
    let points = if *n == 1 {
        "line points"
    } else {
        "lines point"
    };
    let lines = format!("{n} {points} at {name}");
    if *n == most {
        return format!(
            "{lines}, more than at any other container. When it stops, the most boxes stop with it: watch it first, and warn the teams behind those lines before you change it."
        );
    }
    let top = counts.iter().filter(|(_, count)| *count == most);
    let top: Vec<&str> = top.map(|(o, _)| o.name.as_str()).collect();
    format!(
        "{lines}; {} has {most}. The matrix counts them for you, one row a box.",
        top.join(" and ")
    )
}

/// The decisions linked to a box that may not be there.
fn linked_to<'w>(ws: &'w Workspace, id: Option<&String>) -> Vec<&'w Decision> {
    let all = ws.decisions.iter().flatten();
    all.filter(|d| id.is_some_and(|id| d.boxes.iter().flatten().any(|b| b == id)))
        .collect()
}

/// `gatewayDecision`: why the decision the step asks for is not there yet; none when it is.
fn gateway_decision(ws: &Workspace) -> Option<String> {
    let gateway = box_id(ws, BoxKey::LockGateway);
    let linked = linked_to(ws, gateway.as_ref());
    if linked.is_empty() {
        return Some("No decision is linked to the Lock Gateway yet".into());
    }
    let mut told = linked.iter().filter(|d| said(d.context.as_ref()));
    let Some(first) = told.next() else {
        return Some("Say what the situation was: the context of the decision".into());
    };
    let decided = |d: &Decision| said(d.decision.as_ref());
    (!decided(first) && !told.any(|d| decided(d))).then(|| "Say what was decided".into())
}

/// The decision of the push recorded and linked, or the one that is linked finished.
fn decided() -> Solution {
    solution(|plan| {
        if gateway_decision(&plan.state).is_none() {
            return Ok(());
        }
        let example = example();
        let of = &example.decisions[&DecisionKey::LockPush];
        let gateway = box_id(&plan.state, BoxKey::LockGateway);
        let linked = linked_to(&plan.state, gateway.as_ref());
        if let Some(linked) = linked.first() {
            let lacks = |now: Option<&String>, words: &str| (!said(now)).then(|| words.to_string());
            let change = json!({ "type": "decisionEdited", "number": linked.number });
            let change = with(
                change,
                "context",
                lacks(linked.context.as_ref(), &of.context),
            );
            let decision = lacks(linked.decision.as_ref(), &of.decision);
            return plan.act(with(change, "decision", decision));
        }
        plan.play(&push_decision())?;
        let mut all = plan.state.decisions.iter().flatten();
        let titled = all.find(|d| d.title == of.title).cloned();
        let id = ensure_box(plan, BoxKey::LockGateway)?;
        match (titled, id) {
            (Some(titled), Some(id)) if !titled.boxes.iter().flatten().any(|b| *b == id) => plan
                .act(json!({
                    "type": "decisionLinked", "number": titled.number, "boxes": [id],
                })),
            _ => Ok(()),
        }
    })
}

const NO_PAYING: &str = "There is no view Paying inside the Ride API yet";

/// `toPaying`: the payments squad's view, or the Ride API's first while there is none.
fn to_paying(ws: &Workspace) -> Applied<Way> {
    if let Some(view) = paying_view(ws) {
        return Ok(Way::view(&view.id));
    }
    let api = box_id(ws, BoxKey::RideApi);
    Ok(api.map_or_else(Way::default, |api| Way::view(inside(&api))))
}

/// Unlock Service is off the view, so that its note names it.
fn noted(ws: &Workspace) -> Verdict {
    let Some(view) = paying_view(ws) else {
        return no(NO_PAYING);
    };
    let Some(unlock) = box_id(ws, BoxKey::UnlockService) else {
        return no(
            "Unlock Service is gone from the model: undo, and leave it off instead of deleting it",
        );
    };
    let left_off = opened(ws, &view.id)?.and_then(|v| v.left_off);
    if left_off.is_some_and(|off| off.contains(&unlock)) {
        return Ok(None);
    }
    let name = view.name.as_deref().unwrap_or("undefined");
    no(if shown_on(ws, &view.id, &unlock)? {
        format!("Unlock Service is still on {name}")
    } else {
        format!(
            "Unlock Service is not on {name}, but its note does not name it: show it again and leave it off"
        )
    })
}

/// What a payment goes through is on the view.
fn shows_payment(ws: &Workspace) -> Verdict {
    let Some(view) = paying_view(ws) else {
        return no(NO_PAYING);
    };
    for key in [
        BoxKey::RideHandlers,
        BoxKey::Pricing,
        BoxKey::PaymentAdapter,
    ] {
        let name = &spec(key).name;
        let Some(id) = box_id(ws, key) else {
            return no(format!(
                "{name} is gone from the model: undo, and leave it on"
            ));
        };
        if !shown_on(ws, &view.id, &id)? {
            return no(format!(
                "{name} is not on {}, but a payment goes through it",
                view.name.as_deref().unwrap_or("undefined")
            ));
        }
    }
    Ok(None)
}

/// Nothing on the view reaches only its frame.
fn none_hanging(ws: &Workspace) -> Verdict {
    let (Some(view), Some(api)) = (paying_view(ws), box_id(ws, BoxKey::RideApi)) else {
        return no(NO_PAYING);
    };
    let hanging = hanging_on(ws, &view.id, &api)?;
    Ok(hanging.first().map(|id| {
        let name = object(ws, id).map_or("undefined", |o| &o.name);
        format!(
            "{name} reaches only the frame of {}: no part on it uses {name}, so leave it off too",
            view.name.as_deref().unwrap_or("undefined")
        )
    }))
}

/// The console that is there was renamed, and no new one drawn.
fn renamed_once(actions: &[Value], ws: &Workspace) -> Verdict {
    let is =
        |event: &Value, key: &str, said: &str| event.get(key).and_then(Value::as_str) == Some(said);
    let named = |event: &Value| {
        let name = event.get("name").and_then(Value::as_str);
        name.is_some_and(|name| same_name(name, &STAFF_CONSOLE))
    };
    let drawn = |a: &Value| is(a, "type", "objectAdded") && is(a, "kind", "container") && named(a);
    if actions.iter().any(drawn) {
        return no(
            "A new container was drawn with the new name: undo it and rename the one there is, so that every view follows",
        );
    }
    let done = renamed_console(ws).is_some_and(|renamed| {
        actions.iter().any(|a| {
            (is(a, "type", "objectRenamed") || is(a, "type", "objectEdited"))
                && is(a, "object", &renamed.id)
                && named(a)
        })
    });
    if done {
        Ok(None)
    } else {
        no("Not renamed yet")
    }
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        pick(
            "scale-hub",
            |ws| {
                let counts = lines_into(ws);
                let most = counts.iter().map(|(_, n)| *n).max().unwrap_or(0);
                let top = counts.iter().filter(|(_, n)| *n == most && most > 0);
                Ok(top.map(|(o, _)| o.id.clone()).collect())
            },
            |ws, id| Ok(why_hub(ws, id)),
        ),
        work("scale-feature-view")
            .check(
                "paying-view",
                state(|ws| match paying_view(ws) {
                    Some(_) => Ok(None),
                    None => no(NO_PAYING),
                }),
            )
            .check("paying-note", state(noted))
            .check("paying-shows", state(shows_payment))
            .check("paying-hanging", state(none_hanging))
            .solve(solution(|plan| {
                // The Ride API's components as an earlier module draws them.
                plan.play(&components())?;
                plan.play(&paying())
            }))
            .nav(to_paying),
        work("scale-adr")
            .check("gateway-adr", state(|ws| Ok(gateway_decision(ws))))
            .solve(decided())
            .nav(|_| Ok(Way::panel("decisions"))),
        work("scale-perspective")
            .check(
                "personal-data",
                state(|ws| {
                    let Some(group) = personal_data_group(ws) else {
                        return no("There is no tag group Personal data yet");
                    };
                    for key in &example().personal_data.boxes {
                        let name = &spec(*key).name;
                        let Some(id) = box_id(ws, *key) else {
                            return no(format!("There is no {name} in Ride Platform any more"));
                        };
                        if !tagged_in(ws, &id, Some(group)) {
                            return no(format!(
                                "{name} keeps riders' data, but has no tag of {} yet",
                                group.name
                            ));
                        }
                    }
                    Ok(None)
                }),
            )
            .solve(personal_data())
            .nav(|ws| {
                Ok(Way {
                    view: box_id(ws, BoxKey::RidePlatform).map(|id| inside(&id)),
                    ..Way::panel("tags")
                })
            }),
        work("scale-rename")
            .check(
                "renamed",
                state(|ws| {
                    let old = ops_console(ws).is_some();
                    match (renamed_console(ws), old) {
                        (Some(_), false) => Ok(None),
                        (Some(_), true) => no(
                            "Ops Console is still there beside Staff Console: one console, one box",
                        ),
                        (None, true) => no("The console is still called Ops Console"),
                        (None, false) => {
                            no("There is no container Staff Console in Ride Platform yet")
                        }
                    }
                }),
            )
            .check("renamed-once", action(renamed_once))
            .solve(solution(|plan| {
                if renamed_console(&plan.state).is_some() {
                    return Ok(());
                }
                let staff = match ops_console(&plan.state).map(|o| o.id.clone()) {
                    Some(there) => Some(there),
                    None => ensure_box(plan, BoxKey::OpsConsole)?,
                };
                let Some(staff) = staff else {
                    return Ok(());
                };
                plan.act(json!({
                    "type": "objectRenamed", "object": staff, "name": STAFF_CONSOLE[0],
                }))
            }))
            .nav(|ws| {
                let platform = box_id(ws, BoxKey::RidePlatform);
                Ok(platform.map_or_else(Way::default, |id| Way::view(inside(&id))))
            }),
    ]
}
