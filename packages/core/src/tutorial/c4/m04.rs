//! Module 4 of the C4 course, boxes and arrows that explain themselves (`modules/m04.ts`).

use std::collections::HashSet;

use serde_json::json;

use super::bike_share::{box_id, ensure_box, ensure_boxes, ensure_line, example, label_of, spec};
use super::example::{BoxKey, LineKey};
use super::lesson::{name_of, part, parts_of, relabel, remove_lines, words_lacking};
use super::m01::SKETCHED_PARTS;
use super::m02::way_inside;
use super::m03::{context_of, to_context};
use super::m05::platform;
use crate::event::Applied;
use crate::js::trim;
use crate::model::{Connection, ROOT_VIEW_ID, Workspace};
use crate::tutorial::checks::{looking, no, state};
use crate::tutorial::course::{Written, work};
use crate::tutorial::matching::{ends_in_preposition, find_object, is_vague_label};
use crate::tutorial::plan::{Plan, Solution, said};
use crate::tutorial::view_key::tutorial_key;

/// `CONTEXT_LINES`: the lines of the System Context.
const CONTEXT_LINES: [LineKey; 7] = [
    LineKey::RiderRents,
    LineKey::TechnicianChecks,
    LineKey::AgentLooksUp,
    LineKey::PlatformCharges,
    LineKey::PlatformMaps,
    LineKey::PlatformNotifies,
    LineKey::PlannerReads,
];

/// `RIGHT_WAY`: the two arrows the step turns round, from where the action starts to where it goes.
const RIGHT_WAY: [(BoxKey, BoxKey); 2] = [
    (BoxKey::RidePlatform, BoxKey::MapService),
    (BoxKey::JourneyPlanner, BoxKey::RidePlatform),
];

/// `contextLines`: the lines between Ride Platform and the boxes around it on the Overview.
fn context_lines(ws: &Workspace) -> Vec<&Connection> {
    let Some(platform) = find_object(ws, &platform()) else {
        return Vec::new();
    };
    let tops = ws.model.objects.iter().filter(|o| o.parent.is_none());
    let top: HashSet<&str> = tops.map(|o| o.id.as_str()).collect();
    let lines = ws.model.connections.iter().map(|c| &**c);
    lines
        .filter(|c| {
            (c.from == platform.id && top.contains(c.to.as_str()))
                || (c.to == platform.id && top.contains(c.from.as_str()))
        })
        .collect()
}

/// `MEANINGS`: the meanings Bike Share's key gives the entries of the System Context.
fn meaning_of(entry: &str) -> Option<&'static str> {
    match entry {
        "kind:person" => Some(
            "Somebody who uses the software on the view: a role, such as every rider, not one named person",
        ),
        "kind:softwareSystem" => {
            Some("Software that gives its users something on its own, built and owned by one team")
        }
        "external" => Some("Built and run by another company or the city, and only used here"),
        "relationship" => {
            Some("Read it from the box it starts at, through its label, to the box it points at")
        }
        "lifted" => Some("Stands for the lines of the parts inside, one level down"),
        _ => None,
    }
}

/// Whether there is a line from one box to another.
fn runs(ws: &Workspace, from: &str, to: &str) -> bool {
    crate::tutorial::plan::line_between(ws, from, to).is_some()
}

/// `sayLine`: a line of the example, there and saying what it should: its label ends in a
/// preposition.
fn say_line(plan: &mut Plan, key: LineKey) -> Applied<()> {
    let id = ensure_line(plan, key)?;
    let mut lines = plan.state.model.connections.iter();
    let line = lines.find(|c| Some(&c.id) == id.as_ref());
    match line {
        Some(line) if !ends_in_preposition(line.label.as_deref().unwrap_or_default()) => {
            let id = line.id.clone();
            relabel(plan, &id, &label_of(key))
        }
        _ => Ok(()),
    }
}

/// A line on the Overview that says only its label.
fn draw(plan: &mut Plan, from: &str, to: &str, label: &str) -> Applied<()> {
    plan.act(json!({
        "type": "connected", "view": ROOT_VIEW_ID, "from": from, "to": to, "label": label,
    }))
}

/// `turned`: the line from one box to another, turned round: the one there taken away, one the
/// other way drawn with its label.
fn turned(plan: &mut Plan, from: &str, to: &str, label: &str) -> Applied<()> {
    remove_lines(plan, |c| c.from == from && c.to == to)?;
    if runs(&plan.state, to, from) {
        return Ok(());
    }
    draw(plan, to, from, label)
}

/// A line between two boxes that says exactly this.
fn says_only(plan: &mut Plan, from: &str, to: &str, label: &str) -> Applied<()> {
    let there = plan.line(from, to).map(|c| (c.id.clone(), c.label.clone()));
    match there {
        None => draw(plan, from, to, label),
        Some((_, Some(says))) if says == label => Ok(()),
        Some((id, _)) => relabel(plan, &id, label),
    }
}

/// `turnedSeed`, the fault of the first fix step: two arrows turned round, and a line that only
/// says "uses".
fn turned_seed() -> Solution {
    part(|plan| {
        let platform = ensure_box(plan, BoxKey::RidePlatform)?;
        let map = ensure_box(plan, BoxKey::MapService)?;
        let planner = ensure_box(plan, BoxKey::JourneyPlanner)?;
        let technician = ensure_box(plan, BoxKey::FleetTechnician)?;
        let (Some(platform), Some(map), Some(planner), Some(technician)) =
            (platform, map, planner, technician)
        else {
            return Ok(());
        };
        turned(plan, &platform, &map, &label_of(LineKey::PlatformMaps))?;
        turned(plan, &planner, &platform, &label_of(LineKey::PlannerReads))?;
        says_only(plan, &technician, &platform, "uses")
    })
}

/// `apiSeed`, the fault of the second fix step: a call to the Payment Provider and its answer, two
/// lines that both say "API".
fn api_seed() -> Solution {
    part(|plan| {
        let platform = ensure_box(plan, BoxKey::RidePlatform)?;
        let payment = ensure_box(plan, BoxKey::PaymentProvider)?;
        let (Some(platform), Some(payment)) = (platform, payment) else {
            return Ok(());
        };
        says_only(plan, &platform, &payment, "API")?;
        if runs(&plan.state, &payment, &platform) {
            return Ok(());
        }
        draw(plan, &payment, &platform, "API")
    })
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("arrows-flip")
            .seed(turned_seed())
            .check(
                "sentences",
                state(|ws| {
                    for line in context_lines(ws) {
                        let from = name_of(ws, Some(&line.from));
                        let to = name_of(ws, Some(&line.to));
                        let label = trim(line.label.as_deref().unwrap_or_default());
                        if label.is_empty() {
                            return no(format!("The line from {from} to {to} says nothing yet"));
                        }
                        if is_vague_label(label) {
                            return no(format!(
                                "\"{label}\" tells nothing: say what {from} does with {to}"
                            ));
                        }
                        if !ends_in_preposition(label) {
                            return no(format!(
                                "\"{label}\" on the line from {from} to {to} does not run on into {to}: end it on the small word that leads into {to}"
                            ));
                        }
                    }
                    Ok(None)
                }),
            )
            .check(
                "directions",
                state(|ws| {
                    for (start, end) in RIGHT_WAY {
                        let (from, to) = (box_id(ws, start), box_id(ws, end));
                        let (Some(from), Some(to)) = (&from, &to) else {
                            let lacks = if from.is_none() { start } else { end };
                            return no(format!(
                                "There is no {} on the Overview yet",
                                spec(lacks).name
                            ));
                        };
                        let mut lines = ws.model.connections.iter();
                        let says = lines
                            .any(|c| c.from == *from && c.to == *to && said(c.label.as_ref()));
                        if !says && !runs(ws, to, from) {
                            return no(format!(
                                "There is no line from {} to {} yet",
                                name_of(ws, Some(from)),
                                name_of(ws, Some(to))
                            ));
                        }
                    }
                    // Any line of the view turned round, though its label still reads as the old
                    // sentence.
                    let example = example();
                    for line in CONTEXT_LINES.iter().filter_map(|key| example.lines.get(key)) {
                        if let (Some(from), Some(to)) = (box_id(ws, line.from), box_id(ws, line.to))
                            && runs(ws, &to, &from)
                        {
                            let start = name_of(ws, Some(&from));
                            return no(format!(
                                "The arrow between {start} and {} points the wrong way: {start} starts it",
                                name_of(ws, Some(&to))
                            ));
                        }
                    }
                    Ok(None)
                }),
            )
            .solve(part(|plan| {
                let [platform, map, planner] = [
                    BoxKey::RidePlatform,
                    BoxKey::MapService,
                    BoxKey::JourneyPlanner,
                ]
                .map(|key| box_id(&plan.state, key));
                let is = |end: &str, of: &Option<String>| of.as_deref() == Some(end);
                remove_lines(plan, |c| {
                    (is(&c.from, &map) && is(&c.to, &platform))
                        || (is(&c.from, &platform) && is(&c.to, &planner))
                })?;
                for key in CONTEXT_LINES {
                    say_line(plan, key)?;
                }
                Ok(())
            }))
            .nav(|ws| Ok(to_context(ws))),
        work("arrows-merge")
            .seed(api_seed())
            .check(
                "one-line",
                state(|ws| {
                    let platform = box_id(ws, BoxKey::RidePlatform);
                    let payment = box_id(ws, BoxKey::PaymentProvider);
                    let (Some(platform), Some(payment)) = (platform, payment) else {
                        return no("Ride Platform or the Payment Provider is not on the Overview");
                    };
                    let between = super::lesson::lines_between(ws, &platform, &payment);
                    let line = match between[..] {
                        [] => {
                            return no(
                                "There is no line between Ride Platform and the Payment Provider",
                            );
                        }
                        [line] => line,
                        _ => {
                            return no(
                                "There are still two lines between Ride Platform and the Payment Provider: the answer comes back on the same line",
                            );
                        }
                    };
                    if line.from != platform {
                        return no(
                            "The line starts at the Payment Provider, but Ride Platform is the one that asks",
                        );
                    }
                    let label = trim(line.label.as_deref().unwrap_or_default());
                    if label.is_empty() || is_vague_label(label) || !ends_in_preposition(label) {
                        return no(format!(
                            "\"{label}\" does not say what Ride Platform does with the Payment Provider yet"
                        ));
                    }
                    Ok(None)
                }),
            )
            .solve(part(|plan| {
                let platform = box_id(&plan.state, BoxKey::RidePlatform);
                let payment = box_id(&plan.state, BoxKey::PaymentProvider);
                remove_lines(plan, |c| {
                    Some(&c.from) == payment.as_ref() && Some(&c.to) == platform.as_ref()
                })?;
                say_line(plan, LineKey::PlatformCharges)
            }))
            .nav(|ws| Ok(to_context(ws))),
        work("arrows-key")
            .check(
                "key-meanings",
                looking(|look| {
                    let Some(view) = context_of(look.ws) else {
                        return no("Ride Platform has no System Context view yet");
                    };
                    if look.nav.view != view.id {
                        return no(
                            "Open the System Context of Ride Platform: its key is the one to explain",
                        );
                    }
                    let key = look.key()?;
                    if key.is_empty() {
                        return no("The key of the System Context lists nothing yet");
                    }
                    let meanings = look.ws.key.as_ref().map(|key| &key.meanings);
                    let means =
                        |id: &str| said(meanings.and_then(|meanings| meanings.get(id)));
                    let open = key.iter().find(|entry| !means(&entry.id));
                    Ok(open.map(|open| {
                        format!(
                            "\"{}\" in the key does not say what it means yet: press it in the key",
                            open.words
                        )
                    }))
                }),
            )
            .solve(part(|plan| {
                let Some(view) = context_of(&plan.state).map(|v| v.id.clone()) else {
                    return Ok(());
                };
                for entry in tutorial_key(&plan.state, &view)? {
                    let key = plan.state.key.as_ref();
                    if said(key.and_then(|key| key.meanings.get(&entry.id))) {
                        continue;
                    }
                    let meaning = meaning_of(&entry.id).map_or_else(
                        || format!("{}, as Bike Share draws it", entry.words),
                        str::to_string,
                    );
                    plan.act(json!({
                        "type": "keyMeaningSet", "entry": entry.id, "label": entry.words,
                        "meaning": meaning,
                    }))?;
                }
                Ok(())
            }))
            .nav(|ws| Ok(to_context(ws))),
        work("arrows-elements")
            .check(
                "element-words",
                state(|ws| {
                    let Some(platform) = find_object(ws, &platform()) else {
                        return no("There is no software system Ride Platform yet");
                    };
                    let mut parts = parts_of(ws, Some(&platform.id));
                    parts.retain(|o| o.kind == "container");
                    if parts.is_empty() {
                        return no("Ride Platform has no containers yet");
                    }
                    Ok(parts.into_iter().find_map(words_lacking))
                }),
            )
            .solve(part(|plan| ensure_boxes(plan, &SKETCHED_PARTS)))
            .nav(|ws| way_inside(ws, &platform())),
    ]
}
