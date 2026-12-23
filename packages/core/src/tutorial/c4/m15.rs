//! Module 15 of the C4 course, review like a reader (`modules/m15.ts`): Scooter Share's container
//! diagram with the faults of `scooter_seed`. Its boxes are found by their role, not by the names
//! the learner gives them.

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use super::bike_share::{inside, opened, point, put, shown_on};
use super::lesson::remove_boxes;
use super::m05::technology_of;
use super::seeds::scooter_seed;
use crate::boxes::{CARD, object};
use crate::event::Applied;
use crate::js::trim;
use crate::model::{Connection, ModelObject, Point, ROOT_VIEW_ID, Size, Workspace};
use crate::tutorial::checks::{Verdict, no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{
    ObjectMatch, find_object, has_minor_version, holds, is_generic_name, is_vague_label,
    major_versions, same_name,
};
use crate::tutorial::plan::{Plan, Solution, line_between, said, solution, with};

fn platform_of(ws: &Workspace) -> Option<&ModelObject> {
    find_object(
        ws,
        &ObjectMatch::kind("softwareSystem").named(&["Scooter Platform"]),
    )
}

fn gateway_of(ws: &Workspace) -> Option<&ModelObject> {
    find_object(
        ws,
        &ObjectMatch::kind("softwareSystem").named(&["Card Gateway"]),
    )
}

/// `partsOf`: the boxes inside Scooter Platform.
fn parts_of(ws: &Workspace) -> Vec<&ModelObject> {
    let platform = platform_of(ws).map(|o| o.id.as_str());
    super::lesson::parts_of(ws, platform)
}

fn containers_of(ws: &Workspace) -> Vec<&ModelObject> {
    let mut parts = parts_of(ws);
    parts.retain(|o| o.kind == "container");
    parts
}

fn ids_of(parts: &[&ModelObject]) -> HashSet<String> {
    parts.iter().map(|o| o.id.clone()).collect()
}

fn line_of<'w>(
    ws: &'w Workspace,
    from: Option<&ModelObject>,
    to: Option<&ModelObject>,
) -> Option<&'w Connection> {
    line_between(ws, &from?.id, &to?.id)
}

/// `personOf`: the person who uses Scooter Platform: one with a line to a part of it, else the one
/// called User.
fn person_of(ws: &Workspace) -> Option<&ModelObject> {
    let parts = ids_of(&parts_of(ws));
    let mut connected = HashSet::new();
    for line in &ws.model.connections {
        if parts.contains(&line.to) {
            connected.insert(&line.from);
        } else if parts.contains(&line.from) {
            connected.insert(&line.to);
        }
    }
    let mut all = ws.model.objects.iter().map(|o| &**o);
    let known = all.find(|o| o.kind == "person" && connected.contains(&o.id));
    known.or_else(|| find_object(ws, &ObjectMatch::kind("person").named(&["User"])))
}

/// The container with one of these names.
fn named<'w>(ws: &'w Workspace, name: &str) -> Option<&'w ModelObject> {
    let mut all = containers_of(ws).into_iter();
    all.find(|o| same_name(&o.name, &[name]))
}

/// `backendOf`: the container that takes the payments: the one with a line to the Card Gateway,
/// else the one called Backend.
fn backend_of(ws: &Workspace) -> Option<&ModelObject> {
    let gateway = gateway_of(ws);
    let mut all = containers_of(ws).into_iter();
    all.find(|o| line_of(ws, Some(o), gateway).is_some())
        .or_else(|| named(ws, "Backend"))
}

fn app_of(ws: &Workspace) -> Option<&ModelObject> {
    let mut all = containers_of(ws).into_iter();
    all.find(|o| same_name(&o.name, &["Scooter App"]) || holds(technology_of(o), &["react native"]))
}

/// `databaseOf`: the container that keeps the data: a database's technology or shape, else the one
/// called Database.
fn database_of(ws: &Workspace) -> Option<&ModelObject> {
    const KEEPS: &[&str] = &["postgres", "mysql", "sql", "database", "schema"];
    let backend = backend_of(ws).map(|o| &o.id);
    let mut all = containers_of(ws).into_iter();
    all.find(|o| {
        Some(&o.id) != backend
            && (o.shape.as_deref() == Some("cylinder") || holds(technology_of(o), KEEPS))
    })
    .or_else(|| named(ws, "Database"))
}

fn fleet_of(ws: &Workspace) -> Option<&ModelObject> {
    named(ws, "Fleet Service").or_else(|| {
        let mut all = containers_of(ws).into_iter();
        all.find(|o| holds(technology_of(o), &["spring"]))
    })
}

fn is_queue(o: &ModelObject) -> bool {
    const QUEUE: &[&str] = &["queue", "amqp", "rabbit", "kafka", "topic", "<mq>", "sqs"];
    o.kind == "container" && (o.shape.as_deref() == Some("queue") || holds(technology_of(o), QUEUE))
}

fn is_class(o: &ModelObject) -> bool {
    holds(technology_of(o), &["<class>"]) || same_name(&o.name, &["Ride Repository"])
}

fn is_weather(o: &ModelObject) -> bool {
    holds(&o.name, &["weather"])
}

/// `missing`: a box of the review that is to be there is not.
fn missing(what: &str) -> Verdict {
    no(format!("There is no {what} in Scooter Platform any more"))
}

/// `says`: why a line does not say what it is for; none when it does.
fn says(line: Option<&Connection>, from: &str, to: &str) -> Option<String> {
    let Some(line) = line else {
        return Some(format!("There is no line from {from} to {to}"));
    };
    let label = trim(line.label.as_deref().unwrap_or_default());
    if label.is_empty() {
        return Some(format!("The line from {from} to {to} says nothing yet"));
    }
    is_vague_label(label)
        .then(|| format!("\"{label}\" tells nothing: say what {from} does with {to}"))
}

/// `cardOf`: the size of a box's card inside Scooter Platform.
fn card_of(ws: &Workspace, id: &str) -> Applied<Size> {
    let Some(platform) = platform_of(ws) else {
        return Ok(CARD);
    };
    let sizes = opened(ws, &inside(&platform.id))?.and_then(|view| view.sizes);
    Ok(sizes
        .and_then(|sizes| sizes.get(id).copied())
        .unwrap_or(CARD))
}

/// `redLines`: the red lines of Scooter Platform's parts.
fn red_lines(ws: &Workspace) -> Vec<&Connection> {
    let parts = ids_of(&parts_of(ws));
    let all = ws.model.connections.iter().map(|c| &**c);
    all.filter(|c| {
        c.colour.as_deref() == Some("red") && (parts.contains(&c.from) || parts.contains(&c.to))
    })
    .collect()
}

/// `edit`: a box's change of name and words, as one change; nothing when nothing changes.
fn edit(plan: &mut Plan, id: Option<String>, name: &str, details: Value) -> Applied<()> {
    let Some(now) = id.and_then(|id| object(&plan.state, &id)) else {
        return Ok(());
    };
    let mut lacking = Map::new();
    for (key, value) in details.as_object().into_iter().flatten() {
        let has = match key.as_str() {
            "description" => json!(now.description),
            "technology" => json!(now.technology),
            _ => json!(now.external),
        };
        if has != *value {
            lacking.insert(key.clone(), value.clone());
        }
    }
    if now.name == name && lacking.is_empty() {
        return Ok(());
    }
    let id = now.id.clone();
    plan.act(json!({ "type": "objectEdited", "object": id, "name": name, "details": lacking }))
}

fn id(of: Option<&ModelObject>) -> Option<String> {
    of.map(|o| o.id.clone())
}

type Find = fn(&Workspace) -> Option<&ModelObject>;

/// `mendLine`: a line labelled as it should be, keeping what it says that will do; drawn inside
/// Scooter Platform when it is not there.
fn mend_line(
    plan: &mut Plan,
    from: Find,
    to: Find,
    label: &str,
    technology: Option<&str>,
) -> Applied<()> {
    let ws = &plan.state;
    let (Some(from), Some(to), Some(platform)) = (from(ws), to(ws), platform_of(ws)) else {
        return Ok(());
    };
    let change = if let Some(line) = line_between(ws, &from.id, &to.id) {
        let kept = line.label.as_deref();
        let kept = kept.filter(|_| says(Some(line), &from.name, &to.name).is_none());
        let lacks = technology.filter(|_| !said(line.technology.as_ref()));
        if kept.is_some() && lacks.is_none() {
            return Ok(());
        }
        let label = kept.unwrap_or(label);
        with(
            json!({ "type": "connectionLabelled", "connection": line.id, "label": label }),
            "technology",
            lacks,
        )
    } else {
        with(
            json!({
                "type": "connected", "view": inside(&platform.id), "from": from.id, "to": to.id,
                "label": label,
            }),
            "technology",
            technology,
        )
    };
    plan.act(change)
}

/// Where a box goes on a view of Scooter Platform: the queue where Queue stood, Weather Service
/// under the frame and on the Overview's row of Scooter Share.
const MOVES_AT: Point = Point { x: 720.0, y: 640.0 };
const WEATHER_INSIDE: Point = Point { x: 380.0, y: 900.0 };
const WEATHER_OVERVIEW: Point = Point {
    x: 1400.0,
    y: 1640.0,
};

fn to_platform(ws: &Workspace) -> Applied<Way> {
    let platform = platform_of(ws);
    Ok(platform.map_or_else(Way::default, |o| Way::view(inside(&o.id))))
}

/// Every box says who or what it is.
fn mended_boxes() -> Solution {
    solution(|plan| {
        let person = person_of(&plan.state).map(|o| (o.id.clone(), o.name.clone()));
        if let Some((person, name)) = person {
            let says = "Rents an electric scooter for a short trip across town.";
            edit(plan, Some(person), &name, json!({ "description": says }))?;
        }
        let platform = id(platform_of(&plan.state));
        let says = "Lets riders find, unlock and pay for an electric scooter.";
        edit(
            plan,
            platform,
            "Scooter Platform",
            json!({ "description": says }),
        )?;
        let gateway = id(gateway_of(&plan.state));
        edit(plan, gateway, "Card Gateway", json!({ "external": true }))?;
        if let Some(backend) = backend_of(&plan.state) {
            let name = if is_generic_name(&backend.name) {
                "Rental API".to_string()
            } else {
                backend.name.clone()
            };
            let lacks = !said(backend.technology.as_ref());
            let details = with(json!({}), "technology", lacks.then_some("Go"));
            edit(plan, Some(backend.id.clone()), &name, details)?;
        }
        let store = database_of(&plan.state).filter(|store| is_generic_name(&store.name));
        edit(plan, id(store), "Rental Store", json!({}))
    })
}

/// The plain box a queue, versions cut, red lines drawn plain and the large card as the others.
fn mended_notation() -> Solution {
    solution(|plan| {
        let Some(platform) = id(platform_of(&plan.state)) else {
            return Ok(());
        };
        let view = inside(&platform);
        let plain = parts_of(&plan.state)
            .into_iter()
            .filter(|o| o.kind == "box");
        let plain = plain.map(|o| o.id.clone()).collect();
        remove_boxes(plan, plain)?;
        let fleet = id(fleet_of(&plan.state));
        let mut queues = containers_of(&plan.state).into_iter();
        let queue = match id(queues.find(|o| is_queue(o))) {
            Some(there) => Some(there),
            None => plan.add(json!({
                "type": "objectAdded", "view": view, "kind": "container", "name": "Scooter Moves",
                "details": {
                    "technology": "RabbitMQ queue", "shape": "queue",
                    "description": "Carries the moves of scooters to the night crew.",
                },
                "at": point(MOVES_AT),
            }))?,
        };
        if let (Some(fleet), Some(queue)) = (&fleet, &queue)
            && plan.line(fleet, queue).is_none()
        {
            plan.act(json!({
                "type": "connected", "view": view, "from": fleet, "to": queue,
                "label": "Publishes scooter moves to", "technology": "AMQP",
            }))?;
        }
        let stale: Vec<ModelObject> = containers_of(&plan.state)
            .into_iter()
            .filter(|o| has_minor_version(technology_of(o)))
            .cloned()
            .collect();
        for one in stale {
            let majors = major_versions(technology_of(&one));
            edit(
                plan,
                Some(one.id),
                &one.name,
                json!({ "technology": majors }),
            )?;
        }
        let red: Vec<String> = red_lines(&plan.state)
            .iter()
            .map(|c| c.id.clone())
            .collect();
        for line in red {
            plan.act(json!({ "type": "connectionColoured", "connection": line }))?;
        }
        let Some(fleet) = fleet else {
            return Ok(());
        };
        if card_of(&plan.state, &fleet)? != CARD && shown_on(&plan.state, &view, &fleet)? {
            plan.act(json!({
                "type": "cardResized", "view": view, "object": fleet,
                "size": { "width": CARD.width, "height": CARD.height },
            }))?;
        }
        Ok(())
    })
}

/// The class away, and the weather office's system outside.
fn mended_content() -> Solution {
    solution(|plan| {
        let Some(platform) = id(platform_of(&plan.state)) else {
            return Ok(());
        };
        let view = inside(&platform);
        let mut wrong = parts_of(&plan.state);
        wrong.retain(|o| (o.kind == "container" && is_class(o)) || is_weather(o));
        let wrong = wrong.iter().map(|o| o.id.clone()).collect();
        remove_boxes(plan, wrong)?;
        let mut all = plan.state.model.objects.iter().map(|o| &**o);
        let weather = match id(all.find(|o| o.kind == "softwareSystem" && is_weather(o))) {
            Some(there) => Some(there),
            None => plan.add(json!({
                "type": "objectAdded", "view": ROOT_VIEW_ID, "kind": "softwareSystem",
                "name": "Weather Service",
                "details": {
                    "description": "The national weather office's forecasts, as a paid feed.",
                    "external": true,
                },
                "at": point(WEATHER_OVERVIEW),
            }))?,
        };
        let Some(weather) = weather.and_then(|id| object(&plan.state, &id)).cloned() else {
            return Ok(());
        };
        edit(
            plan,
            Some(weather.id.clone()),
            &weather.name,
            json!({ "external": true }),
        )?;
        let Some(backend) = id(backend_of(&plan.state)) else {
            return Ok(());
        };
        let parts = ids_of(&parts_of(&plan.state));
        let mut lines = plan.state.model.connections.iter();
        if lines.any(|c| c.to == weather.id && parts.contains(&c.from)) {
            return Ok(());
        }
        if !shown_on(&plan.state, &view, &weather.id)? {
            put(plan, &view, &weather.id, Some(WEATHER_INSIDE))?;
        }
        plan.act(json!({
            "type": "connected", "view": view, "from": backend, "to": weather.id,
            "label": "Gets the forecast from", "technology": "HTTPS/JSON",
        }))
    })
}

/// Fleet Service's card is no larger than its neighbours'.
fn even_size(ws: &Workspace) -> Verdict {
    let Some(fleet) = fleet_of(ws) else {
        return missing("Fleet Service");
    };
    let mut widest = CARD;
    for other in containers_of(ws) {
        if other.id != fleet.id {
            let size = card_of(ws, &other.id)?;
            widest.width = widest.width.max(size.width);
            widest.height = widest.height.max(size.height);
        }
    }
    let size = card_of(ws, &fleet.id)?;
    if size.width > widest.width * 1.1 || size.height > widest.height * 1.1 {
        return no(format!(
            "The card of {} is larger than the others, for no reason the key gives: readers will hunt for one",
            fleet.name
        ));
    }
    Ok(None)
}

/// The weather office's system is drawn outside, and a part of Scooter Platform asks it.
fn weather_outside(ws: &Workspace) -> Verdict {
    let parts = parts_of(ws);
    if let Some(inner) = parts.iter().find(|o| is_weather(o)) {
        return no(format!(
            "{} is the weather office's system, drawn inside Scooter Platform",
            inner.name
        ));
    }
    let parts = ids_of(&parts);
    let systems = ws
        .model
        .objects
        .iter()
        .map(|o| &**o)
        .filter(|o| o.kind == "softwareSystem" && o.external == Some(true) && is_weather(o));
    let systems: Vec<&ModelObject> = systems.collect();
    let asked = |o: &ModelObject| {
        let mut lines = ws.model.connections.iter();
        lines.any(|c| c.to == o.id && parts.contains(&c.from))
    };
    let Some(first) = systems.first() else {
        return no("There is no external software system for the forecasts yet");
    };
    if systems.iter().any(|o| asked(o)) {
        return Ok(None);
    }
    no(format!(
        "No container of Scooter Platform has a line to {} yet: draw it from {}",
        first.name,
        backend_of(ws).map_or("the one that asks for the forecast", |o| &o.name)
    ))
}

const TAKES_PAYMENTS: &str = "container that takes the payments";

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("review-boxes")
            .seed(scooter_seed())
            .check(
                "user-undescribed",
                state(|ws| match person_of(ws) {
                    None => no("There is no person who uses Scooter Platform"),
                    Some(person) if said(person.description.as_ref()) => Ok(None),
                    Some(person) => no(format!("{} says nothing about who they are", person.name)),
                }),
            )
            .check(
                "card-gateway-not-external",
                state(|ws| match gateway_of(ws) {
                    None => no("There is no Card Gateway"),
                    Some(gateway) if gateway.external == Some(true) => Ok(None),
                    Some(_) => no("Card Gateway belongs to a bank, but is not marked external"),
                }),
            )
            .check(
                "platform-undescribed",
                state(|ws| match platform_of(ws) {
                    None => no("There is no Scooter Platform"),
                    Some(platform) if said(platform.description.as_ref()) => Ok(None),
                    Some(_) => no("Scooter Platform has no description yet"),
                }),
            )
            .check(
                "backend-generic",
                state(|ws| match backend_of(ws) {
                    None => missing(TAKES_PAYMENTS),
                    Some(backend) if is_generic_name(&backend.name) => no(format!(
                        "\"{}\" says what it is made of, not what it does",
                        backend.name
                    )),
                    Some(_) => Ok(None),
                }),
            )
            .check(
                "backend-no-technology",
                state(|ws| match backend_of(ws) {
                    None => missing(TAKES_PAYMENTS),
                    Some(backend) if said(backend.technology.as_ref()) => Ok(None),
                    Some(backend) => no(format!("{} has no technology yet", backend.name)),
                }),
            )
            .check(
                "database-generic",
                state(|ws| match database_of(ws) {
                    None => missing("container that keeps the rides"),
                    Some(store) if is_generic_name(&store.name) => no(format!(
                        "\"{}\" says what it is made of, not what it keeps",
                        store.name
                    )),
                    Some(_) => Ok(None),
                }),
            )
            .solve(mended_boxes())
            .nav(to_platform),
        work("review-lines")
            .check(
                "app-line-unlabelled",
                state(|ws| {
                    let person = person_of(ws);
                    let name = person.map_or("the person", |o| &o.name);
                    Ok(says(line_of(ws, person, app_of(ws)), name, "Scooter App"))
                }),
            )
            .check(
                "uses-label",
                state(|ws| {
                    let backend = backend_of(ws);
                    let name = backend.map_or("the Backend", |o| &o.name);
                    Ok(says(line_of(ws, app_of(ws), backend), "Scooter App", name))
                }),
            )
            .check(
                "store-line-no-technology",
                state(|ws| {
                    let (backend, store) = (backend_of(ws), database_of(ws));
                    let from = backend.map_or("the Backend", |o| &o.name);
                    let to = store.map_or("its data", |o| &o.name);
                    match line_of(ws, backend, store) {
                        None => no(format!("There is no line from {from} to {to}")),
                        Some(line) if said(line.technology.as_ref()) => Ok(None),
                        Some(_) => no(format!("The line from {from} to {to} has no technology")),
                    }
                }),
            )
            .solve(solution(|plan| {
                let says = "Finds and unlocks scooters with";
                mend_line(plan, person_of, app_of, says, None)?;
                let says = "Rents scooters and pays for rides through";
                mend_line(plan, app_of, backend_of, says, Some("HTTPS"))?;
                let says = "Reads and writes rides in";
                mend_line(plan, backend_of, database_of, says, Some("SQL"))
            }))
            .nav(to_platform),
        work("review-notation")
            .check(
                "queue-plain-box",
                state(|ws| {
                    let parts = parts_of(ws);
                    if let Some(plain) = parts.iter().find(|o| o.kind == "box") {
                        return no(format!(
                            "\"{}\" is a plain box: a C4 diagram holds C4 elements only",
                            plain.name
                        ));
                    }
                    let fleet = fleet_of(ws);
                    let mut all = containers_of(ws).into_iter();
                    if all.any(|o| is_queue(o) && line_of(ws, fleet, Some(o)).is_some()) {
                        return Ok(None);
                    }
                    no("Fleet Service publishes its moves to no queue yet")
                }),
            )
            .check(
                "minor-versions",
                state(|ws| {
                    let mut all = containers_of(ws).into_iter();
                    let stale = all.find(|o| has_minor_version(technology_of(o)));
                    Ok(stale.map(|stale| {
                        format!(
                            "{} says \"{}\"; a patch number is soon wrong, so keep the major version",
                            stale.name,
                            technology_of(stale)
                        )
                    }))
                }),
            )
            .check(
                "red-line",
                state(|ws| {
                    let name = |id: &str| object(ws, id).map_or("undefined", |o| &o.name);
                    Ok(red_lines(ws).first().map(|red| {
                        format!(
                            "The line from {} to {} is red, and nothing in Scooter's diagram says what red means",
                            name(&red.from),
                            name(&red.to)
                        )
                    }))
                }),
            )
            .check("uneven-size", state(even_size))
            .solve(mended_notation())
            .nav(to_platform),
        work("review-content")
            .check(
                "wrong-level",
                state(|ws| {
                    let mut all = containers_of(ws).into_iter();
                    Ok(all.find(|o| is_class(o)).map(|code| {
                        format!("{} is a class in the code, drawn as a container", code.name)
                    }))
                }),
            )
            .check("wrong-scope", state(weather_outside))
            .solve(mended_content())
            .nav(to_platform),
    ]
}
