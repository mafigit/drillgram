//! Module 3 of the C4 course, the System Context of Ride Platform (`modules/m03.ts`).

use std::collections::HashSet;

use serde_json::json;

use super::bike_share::{ensure_box, ensure_boxes, ensure_lines, example, spec};
use super::example::{BoxKey, LineKey};
use super::lesson::{name_of, part};
use super::m01::speaks;
use super::m05::platform;
use super::parts::system_context;
use crate::js::trim;
use crate::model::{ModelObject, ROOT_VIEW_ID, View, Workspace};
use crate::tutorial::checks::{looking, no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{ObjectMatch, find_object};
use crate::tutorial::plan::said;

const NO_PLATFORM: &str = "There is no software system Ride Platform on the Overview yet";

/// `within`: every box inside a box, at any depth, and the box itself.
fn within<'w>(ws: &'w Workspace, id: &'w str) -> HashSet<&'w str> {
    let mut found = HashSet::from([id]);
    loop {
        let before = found.len();
        for o in &ws.model.objects {
            if o.parent.as_deref().is_some_and(|p| found.contains(p)) {
                found.insert(&o.id);
            }
        }
        if found.len() == before {
            return found;
        }
    }
}

/// `neighbours`: the boxes at the other end of a line of Ride Platform or of its parts: what its
/// System Context shows.
pub(super) fn neighbours(ws: &Workspace) -> Vec<&ModelObject> {
    let Some(platform) = find_object(ws, &platform()) else {
        return Vec::new();
    };
    let ours = within(ws, &platform.id);
    let lines = ws.model.connections.iter();
    let ends: HashSet<&str> = lines
        .filter_map(|c| {
            let (from, to) = (c.from.as_str(), c.to.as_str());
            match (ours.contains(from), ours.contains(to)) {
                (true, false) => Some(to),
                (false, true) => Some(from),
                _ => None,
            }
        })
        .collect();
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| ends.contains(o.id.as_str())).collect()
}

/// `lineProblem`: what is wrong with the line between a box and Ride Platform or one of its
/// parts: none there, one that points the wrong way, or one that says nothing. `starts`: the box
/// is where the line starts, as a person's line does.
fn line_problem(ws: &Workspace, id: &str, starts: bool) -> Option<String> {
    let Some(platform) = find_object(ws, &platform()) else {
        return Some(NO_PLATFORM.into());
    };
    let ours = within(ws, &platform.id);
    let name = name_of(ws, Some(id));
    let (from, to) = if starts {
        (&name, &platform.name)
    } else {
        (&platform.name, &name)
    };
    let runs = |start: &str, end: &str, starts: bool| {
        if starts {
            start == id && ours.contains(end)
        } else {
            end == id && ours.contains(start)
        }
    };
    let lines = &ws.model.connections;
    let right: Vec<_> = lines
        .iter()
        .filter(|c| runs(&c.from, &c.to, starts))
        .collect();
    if right.iter().any(|c| speaks(c.label.as_ref())) {
        return None;
    }
    if let Some(vague) = right.iter().find(|c| said(c.label.as_ref())) {
        let label = trim(vague.label.as_deref().unwrap_or_default());
        return Some(format!(
            "\"{label}\" tells nothing: say what {from} does with {to}"
        ));
    }
    if lines.iter().any(|c| runs(&c.from, &c.to, !starts)) {
        return Some(format!(
            "The line between {name} and {} points the wrong way: {from} starts it",
            platform.name
        ));
    }
    Some(if right.is_empty() {
        let way = if starts { "to" } else { "from" };
        format!("{name} has no line {way} {} yet", platform.name)
    } else {
        format!("The line from {from} to {to} says nothing yet")
    })
}

/// `contextOf`: the System Context view of Ride Platform, when it has one.
pub(super) fn context_of(ws: &Workspace) -> Option<&View> {
    let platform = find_object(ws, &platform())?;
    let mut views = ws.views.iter().map(|v| &**v);
    views.find(|v| v.context.as_ref() == Some(&platform.id))
}

/// `toContext`: where "Do it for me" goes: the System Context, else the Overview.
pub(super) fn to_context(ws: &Workspace) -> Way {
    Way::view(context_of(ws).map_or(ROOT_VIEW_ID, |view| view.id.as_str()))
}

const PEOPLE: [BoxKey; 3] = [BoxKey::Rider, BoxKey::FleetTechnician, BoxKey::SupportAgent];

/// The two systems the step adds: their names, and whether their line starts at them.
const OTHERS: [([&str; 4], bool); 2] = [
    (
        ["Map Service", "Maps", "Map Provider", "Street Maps"],
        false,
    ),
    (
        [
            "Journey Planner",
            "City Journey Planner",
            "Trip Planner",
            "City Planner",
        ],
        true,
    ),
];

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("context-open")
            .check(
                "context-open",
                looking(|look| {
                    if find_object(look.ws, &platform()).is_none() {
                        return no(NO_PLATFORM);
                    }
                    match context_of(look.ws) {
                        None => no(
                            "Ride Platform has no System Context view yet: \"Open System Context view\" is in the More actions of its card",
                        ),
                        Some(view) if look.nav.view == view.id => Ok(None),
                        Some(_) => no(
                            "The System Context view is not open yet: its tab is beside the Overview",
                        ),
                    }
                }),
            )
            .solve(part(|plan| {
                let Some(platform) = ensure_box(plan, BoxKey::RidePlatform)? else {
                    return Ok(());
                };
                plan.act(json!({ "type": "contextViewAdded", "object": platform }))
            }))
            .nav(|ws| Ok(to_context(ws))),
        work("context-people")
            .check(
                "people-described",
                state(|ws| {
                    let mut all = ws.model.objects.iter();
                    let quiet =
                        all.find(|o| o.kind == "person" && !said(o.description.as_ref()));
                    Ok(quiet.map(|quiet| format!("{} does not say who they are yet", quiet.name)))
                }),
            )
            .check(
                "people-lines",
                state(|ws| {
                    for key in PEOPLE {
                        let names = example().names.get(&key).cloned().unwrap_or_default();
                        let wanted = ObjectMatch::kind("person").named(&names);
                        let Some(person) = find_object(ws, &wanted) else {
                            return no(format!("There is no person {} yet", spec(key).name));
                        };
                        if let Some(problem) = line_problem(ws, &person.id, true) {
                            return no(problem);
                        }
                    }
                    Ok(None)
                }),
            )
            .solve(part(|plan| {
                ensure_boxes(plan, &PEOPLE)?;
                let lines = [
                    LineKey::RiderRents,
                    LineKey::TechnicianChecks,
                    LineKey::AgentLooksUp,
                ];
                ensure_lines(plan, &lines)
            }))
            .nav(|ws| Ok(to_context(ws))),
        work("context-systems")
            .check(
                "outside-external",
                state(|ws| {
                    for other in neighbours(ws) {
                        if other.kind != "softwareSystem" {
                            continue;
                        }
                        if other.external != Some(true) {
                            return no(format!(
                                "{} belongs to another company, but is not marked external yet",
                                other.name
                            ));
                        }
                        if !said(other.description.as_ref()) {
                            return no(format!("{} does not say what it does yet", other.name));
                        }
                    }
                    Ok(None)
                }),
            )
            .check(
                "neighbours",
                state(|ws| {
                    for (names, starts) in OTHERS {
                        let wanted = ObjectMatch::kind("softwareSystem").named(&names).top();
                        let Some(found) = find_object(ws, &wanted) else {
                            return no(format!("There is no software system {} yet", names[0]));
                        };
                        if let Some(problem) = line_problem(ws, &found.id, starts) {
                            return no(problem);
                        }
                    }
                    Ok(None)
                }),
            )
            .solve(system_context())
            .nav(|ws| Ok(to_context(ws))),
    ]
}
