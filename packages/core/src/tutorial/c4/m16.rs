//! Module 16 of the C4 course, your turn (`modules/m16.ts`): the learner's own system, in a
//! workspace of its own. Its checks look at the shape of the diagram only, never at what it is
//! about; "Do it for me" draws a city library's loans.

use std::collections::HashSet;

use serde_json::json;

use super::bike_share::{clear_of_frames, example, inside, point, put, shown_on};
use super::example::Shelved;
use super::lesson::relabel;
use super::m01::speaks;
use crate::boxes::object;
use crate::event::Applied;
use crate::model::{Connection, ModelObject, ROOT_VIEW_ID, Workspace};
use crate::tutorial::checks::{Verdict, no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::plan::{Plan, said, solution, with};

/// `ownSystems`: the software systems not marked external that stand in no box.
fn own_systems(ws: &Workspace) -> Vec<&ModelObject> {
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| o.kind == "softwareSystem" && o.parent.is_none() && o.external != Some(true))
        .collect()
}

/// `focusOf`: the system in focus: the one software system not marked external.
fn focus_of(ws: &Workspace) -> Option<&ModelObject> {
    match own_systems(ws)[..] {
        [one] => Some(one),
        _ => None,
    }
}

fn people(ws: &Workspace) -> Vec<&ModelObject> {
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| o.kind == "person").collect()
}

fn externals(ws: &Workspace) -> Vec<&ModelObject> {
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| o.kind == "softwareSystem" && o.external == Some(true))
        .collect()
}

/// `[...people(ws), ...externals(ws)]`.
fn around(ws: &Workspace) -> Vec<&ModelObject> {
    let mut all = people(ws);
    all.extend(externals(ws));
    all
}

fn described(o: &ModelObject) -> bool {
    said(o.description.as_ref())
}

fn says_something(line: &Connection) -> bool {
    speaks(line.label.as_ref())
}

/// `noFocus`: why there is no one system in focus; none when there is.
fn no_focus(ws: &Workspace) -> Option<String> {
    match own_systems(ws).len() {
        0 => Some("There is no software system yet: add the one this diagram is about".into()),
        1 => None,
        own => Some(format!(
            "{own} software systems are not marked external: one is in focus, mark the others external"
        )),
    }
}

/// The containers right inside a box.
fn containers_in<'w>(ws: &'w Workspace, focus: &str) -> Vec<&'w ModelObject> {
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| o.kind == "container" && o.parent.as_deref() == Some(focus))
        .collect()
}

fn ids_of(parts: &[&ModelObject]) -> HashSet<String> {
    parts.iter().map(|o| o.id.clone()).collect()
}

/// Whether a line runs between a box and one of these, either way round.
fn joins(line: &Connection, id: &str, others: &HashSet<String>) -> bool {
    (line.from == id && others.contains(&line.to)) || (line.to == id && others.contains(&line.from))
}

/// `reachesOne`: whether a line that says something runs between a box and one of the given
/// containers.
fn reaches_one(ws: &Workspace, id: &str, parts: &HashSet<String>) -> bool {
    let mut lines = ws.model.connections.iter();
    lines.any(|c| says_something(c) && joins(c, id, parts))
}

/// `toTheFrame`: the line between a box and the system in focus itself, which stops at its frame
/// on the view inside it.
fn to_the_frame<'w>(ws: &'w Workspace, id: &str, focus: &str) -> Option<&'w Connection> {
    let mut lines = ws.model.connections.iter().map(|c| &**c);
    lines.find(|c| (c.from == id && c.to == focus) || (c.to == id && c.from == focus))
}

/// `stoppingAtTheFrame`: the people and outside systems whose line to the system in focus stops at
/// its frame, until one of them goes on to a container.
fn stopping_at_the_frame<'w>(ws: &'w Workspace, focus: &str) -> Vec<&'w ModelObject> {
    let parts = ids_of(&containers_in(ws, focus));
    let mut all = around(ws);
    all.retain(|o| to_the_frame(ws, &o.id, focus).is_some() && !reaches_one(ws, &o.id, &parts));
    all
}

/// `linesToFocus`: the lines between a box and the system in focus or anything right inside it.
fn lines_to_focus<'w>(ws: &'w Workspace, id: &str) -> Vec<&'w Connection> {
    let Some(focus) = focus_of(ws) else {
        return Vec::new();
    };
    let all = ws.model.objects.iter();
    let inner = all.filter(|o| o.parent.as_ref() == Some(&focus.id));
    let mut ends: HashSet<String> = inner.map(|o| o.id.clone()).collect();
    ends.insert(focus.id.clone());
    let lines = ws.model.connections.iter().map(|c| &**c);
    lines.filter(|c| joins(c, id, &ends)).collect()
}

/// `exampleBox`: a box of the example, unless one of its kind and name is there; its id.
fn example_box(
    plan: &mut Plan,
    view: &str,
    kind: &str,
    of: &Shelved,
    external: bool,
) -> Applied<Option<String>> {
    let mut all = plan.state.model.objects.iter();
    if let Some(found) = all.find(|o| o.kind == kind && o.name == of.name) {
        return Ok(Some(found.id.clone()));
    }
    let details = json!({ "description": of.description });
    let details = with(details, "technology", of.technology.as_deref());
    let details = with(details, "external", external.then_some(true));
    plan.add(json!({
        "type": "objectAdded", "view": view, "kind": kind, "name": of.name, "details": details,
        "at": point(of.at),
    }))
}

/// `exampleLine`: a line of the example, unless there is one between its ends; its ends are put on
/// the view first.
fn example_line(
    plan: &mut Plan,
    view: &str,
    from: Option<String>,
    to: Option<String>,
    label: &str,
    technology: Option<&str>,
) -> Applied<()> {
    let (Some(from), Some(to)) = (from, to) else {
        return Ok(());
    };
    if plan.line(&from, &to).is_some() {
        return Ok(());
    }
    for end in [&from, &to] {
        if !shown_on(&plan.state, view, end)? {
            put(plan, view, end, None)?;
        }
    }
    plan.act(with(
        json!({ "type": "connected", "view": view, "from": from, "to": to, "label": label }),
        "technology",
        technology,
    ))
}

/// `ensureFocus`: the system in focus, the learner's or the example's.
fn ensure_focus(plan: &mut Plan) -> Applied<Option<String>> {
    if let Some(focus) = focus_of(&plan.state) {
        return Ok(Some(focus.id.clone()));
    }
    if own_systems(&plan.state).len() > 1 {
        return Ok(None);
    }
    let example = example();
    let of = &example.library.focus;
    example_box(plan, ROOT_VIEW_ID, "softwareSystem", of, false)
}

/// Gives a box the description it lacks.
fn describe(plan: &mut Plan, one: &ModelObject, says: &str) -> Applied<()> {
    if described(one) {
        return Ok(());
    }
    plan.act(json!({
        "type": "objectEdited", "object": one.id, "name": one.name,
        "details": { "description": says },
    }))
}

const NOBODY: &str = "There is no person yet";
const USES: &str = "Does their work with";

/// The people, each with a line to the system in focus that says what they do.
fn draw_people(plan: &mut Plan) -> Applied<()> {
    let Some(focus) = ensure_focus(plan)? else {
        return Ok(());
    };
    let example = example();
    let known = &example.library.people;
    if people(&plan.state).is_empty() {
        for person in known {
            example_box(plan, ROOT_VIEW_ID, "person", person, false)?;
        }
    }
    let all: Vec<ModelObject> = people(&plan.state).into_iter().cloned().collect();
    for person in all {
        describe(plan, &person, "Uses the system in focus.")?;
        let label = known.iter().find(|one| one.name == person.name);
        let label = label.and_then(|one| one.label.as_deref()).unwrap_or(USES);
        let lines = lines_to_focus(&plan.state, &person.id);
        let Some(first) = lines.first().map(|c| c.id.clone()) else {
            let (from, to) = (Some(person.id), Some(focus.clone()));
            example_line(plan, ROOT_VIEW_ID, from, to, label, None)?;
            continue;
        };
        if !lines.into_iter().any(says_something) {
            relabel(plan, &first, label)?;
        }
    }
    Ok(())
}

/// An external system the system in focus talks to.
fn draw_outside(plan: &mut Plan) -> Applied<()> {
    let Some(focus) = ensure_focus(plan)? else {
        return Ok(());
    };
    let example = example();
    let of = &example.library.outside;
    let label = of.label.as_deref().unwrap_or_default();
    let there = externals(&plan.state);
    let linked = |o: &&ModelObject| !lines_to_focus(&plan.state, &o.id).is_empty();
    if !there.iter().any(linked) {
        let outside = match there.first().map(|o| o.id.clone()) {
            Some(first) => Some(first),
            None => example_box(plan, ROOT_VIEW_ID, "softwareSystem", of, true)?,
        };
        example_line(plan, ROOT_VIEW_ID, Some(focus), outside, label, None)?;
    }
    let all: Vec<ModelObject> = externals(&plan.state).into_iter().cloned().collect();
    for system in all {
        describe(plan, &system, "A system of another team or company.")?;
        let lines = lines_to_focus(&plan.state, &system.id);
        let first = lines.first().map(|c| c.id.clone());
        if let Some(first) = first.filter(|_| !lines.into_iter().any(says_something)) {
            relabel(plan, &first, label)?;
        }
    }
    Ok(())
}

/// The containers, and each line of the context on to the one it reaches.
fn draw_containers(plan: &mut Plan) -> Applied<()> {
    let Some(focus) = ensure_focus(plan)? else {
        return Ok(());
    };
    let view = inside(&focus);
    let library = example();
    let library = &library.library;
    if containers_in(&plan.state, &focus).len() < 2 {
        for one in &library.containers {
            example_box(plan, &view, "container", one, false)?;
        }
    }
    let parts = containers_in(&plan.state, &focus).into_iter().cloned();
    for one in parts.collect::<Vec<ModelObject>>() {
        let bare = (!said(one.technology.as_ref())).then_some("Say its technology");
        let lacking = with(json!({}), "technology", bare);
        let bare = (!described(&one)).then_some("Say what it does");
        let lacking = with(lacking, "description", bare);
        if lacking.as_object().is_some_and(|said| !said.is_empty()) {
            plan.act(json!({
                "type": "objectEdited", "object": one.id, "name": one.name, "details": lacking,
            }))?;
        }
    }
    let parts: Vec<(String, String)> = containers_in(&plan.state, &focus)
        .into_iter()
        .map(|o| (o.id.clone(), o.name.clone()))
        .collect();
    let part = |at: usize| {
        let wanted = &library.containers.get(at)?.name;
        let found = parts.iter().find(|(_, name)| name == wanted);
        found.map(|(id, _)| id.clone())
    };
    let (web, api, store) = (part(0), part(1), part(2));
    let says = "Asks for loans and renewals at";
    example_line(plan, &view, web, api.clone(), says, Some("HTTPS/JSON"))?;
    let says = "Reads and writes loans in";
    example_line(plan, &view, api, store, says, Some("SQL"))?;
    // The example's lines of the context go on to the container each reaches.
    for line in &library.reaches {
        let id_of = |name: &str| {
            let mut all = plan.state.model.objects.iter();
            all.find(|o| o.name == name).map(|o| o.id.clone())
        };
        let (from, to) = (id_of(&line.from), id_of(&line.to));
        example_line(plan, &view, from, to, &line.label, Some(&line.technology))?;
    }
    // A learner's own: each line of the context that still stops at the frame goes on to the first
    // container, the way it runs.
    let ids: HashSet<String> = parts.iter().map(|(id, _)| id.clone()).collect();
    let first = parts.first().map(|(id, _)| id.clone());
    let stopping = stopping_at_the_frame(&plan.state, &focus).into_iter();
    for one in stopping.map(|o| o.id.clone()).collect::<Vec<_>>() {
        let Some(line) = to_the_frame(&plan.state, &one, &focus) else {
            continue;
        };
        let outward = line.from == one;
        let label = line.label.as_ref().filter(|_| says_something(line));
        let label = label.map_or_else(|| USES.to_string(), Clone::clone);
        // A line to a container that says nothing yet gets the words; else a new one goes to the
        // first container.
        let mut lines = plan.state.model.connections.iter();
        let silent = lines.find(|c| joins(c, &one, &ids)).map(|c| c.id.clone());
        if let Some(silent) = silent {
            relabel(plan, &silent, &label)?;
            continue;
        }
        let (from, to) = if outward {
            (Some(one), first.clone())
        } else {
            (first.clone(), Some(one))
        };
        example_line(plan, &view, from, to, &label, Some("HTTPS"))?;
    }
    // And one line at least, when no person or outside system has a line to the system yet.
    let all = around(&plan.state);
    if !all.iter().any(|o| reaches_one(&plan.state, &o.id, &ids)) {
        let someone = all.iter().find(|o| o.kind == "person").or(all.first());
        let someone = someone.map(|o| o.id.clone());
        example_line(plan, &view, someone, first, USES, Some("HTTPS"))?;
    }
    clear_of_frames(plan)
}

/// Every person has a line to the system in focus that says what they do.
fn people_lined(ws: &Workspace) -> Verdict {
    if people(ws).is_empty() {
        return no(NOBODY);
    }
    let Some(focus) = focus_of(ws) else {
        return Ok(no_focus(ws));
    };
    for person in people(ws) {
        let lines = lines_to_focus(ws, &person.id);
        if lines.is_empty() {
            return no(format!("{} has no line to {}", person.name, focus.name));
        }
        if !lines.into_iter().any(says_something) {
            return no(format!(
                "The line from {} does not say what they do",
                person.name
            ));
        }
    }
    Ok(None)
}

/// An external system has a line to the system in focus that says what for.
fn outside_lined(ws: &Workspace) -> Verdict {
    let Some(focus) = focus_of(ws) else {
        return Ok(no_focus(ws));
    };
    let all = externals(ws);
    let lines: Vec<Vec<&Connection>> = all
        .iter()
        .map(|o| lines_to_focus(ws, &o.id))
        .filter(|lines| !lines.is_empty())
        .collect();
    if lines.is_empty() {
        return no(if all.is_empty() {
            "There is no external system yet".to_string()
        } else {
            format!("No external system has a line to {} yet", focus.name)
        });
    }
    if lines.into_iter().flatten().any(says_something) {
        return Ok(None);
    }
    no("The line to the external system does not say what it is for")
}

/// The first line from a person or a neighbour that does not go on to a container.
fn lines_go_on(ws: &Workspace) -> Verdict {
    let Some(focus) = focus_of(ws) else {
        return Ok(no_focus(ws));
    };
    let parts = ids_of(&containers_in(ws, &focus.id));
    if parts.is_empty() {
        return no(format!("{} has no containers yet", focus.name));
    }
    if let Some(stops) = stopping_at_the_frame(ws, &focus.id).first() {
        return no(format!(
            "The line between {} and {} stops at the frame, drawn red there: draw it on to the container it really reaches",
            stops.name, focus.name
        ));
    }
    if around(ws).iter().any(|o| reaches_one(ws, &o.id, &parts)) {
        return Ok(None);
    }
    no("No line from a person or an outside system reaches a container yet")
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("own-focus")
            .check("one-focus", state(|ws| Ok(no_focus(ws))))
            .check(
                "focus-described",
                state(|ws| match focus_of(ws) {
                    None => Ok(no_focus(ws)),
                    Some(focus) if described(focus) => Ok(None),
                    Some(focus) => no(format!("{} has no description yet", focus.name)),
                }),
            )
            .solve(solution(|plan| {
                let id = ensure_focus(plan)?;
                let focus = id.and_then(|id| object(&plan.state, &id)).cloned();
                match focus {
                    Some(focus) => describe(plan, &focus, &example().library.focus.description),
                    None => Ok(()),
                }
            })),
        work("own-people")
            .check(
                "people",
                state(|ws| {
                    if people(ws).is_empty() {
                        no(NOBODY)
                    } else {
                        Ok(None)
                    }
                }),
            )
            .check(
                "people-described",
                state(|ws| {
                    let all = people(ws);
                    if all.is_empty() {
                        return no(NOBODY);
                    }
                    let bare = all.into_iter().find(|o| !described(o));
                    Ok(bare.map(|bare| format!("{} says nothing about who they are", bare.name)))
                }),
            )
            .check("people-lines", state(people_lined))
            .solve(solution(draw_people)),
        work("own-outside")
            .check("outside-system", state(outside_lined))
            .check(
                "outside-described",
                state(|ws| {
                    let all = externals(ws);
                    if all.is_empty() {
                        return no("There is no external system yet");
                    }
                    let bare = all.into_iter().find(|o| !described(o));
                    Ok(bare.map(|bare| format!("{} has no description yet", bare.name)))
                }),
            )
            .solve(solution(draw_outside)),
        work("own-containers")
            .check(
                "containers",
                state(|ws| {
                    let Some(focus) = focus_of(ws) else {
                        return Ok(no_focus(ws));
                    };
                    match containers_in(ws, &focus.id).len() {
                        0 => no(format!("{} has no containers yet", focus.name)),
                        1 => no(format!(
                            "{} has one container: a system of one container is rare, look again",
                            focus.name
                        )),
                        _ => Ok(None),
                    }
                }),
            )
            .check(
                "containers-worded",
                state(|ws| {
                    let Some(focus) = focus_of(ws) else {
                        return Ok(no_focus(ws));
                    };
                    let parts = containers_in(ws, &focus.id);
                    if parts.is_empty() {
                        return no(format!("{} has no containers yet", focus.name));
                    }
                    let mut parts = parts.into_iter();
                    let bare = parts.find(|o| !said(o.technology.as_ref()) || !described(o));
                    Ok(bare.map(|bare| {
                        let lacks = if said(bare.technology.as_ref()) {
                            "a description"
                        } else {
                            "a technology"
                        };
                        format!("{} needs {lacks}", bare.name)
                    }))
                }),
            )
            .check("containers-lines", state(lines_go_on))
            .solve(solution(draw_containers))
            .nav(|ws| {
                let focus = focus_of(ws);
                Ok(focus.map_or_else(Way::default, |o| Way::view(inside(&o.id))))
            }),
    ]
}
