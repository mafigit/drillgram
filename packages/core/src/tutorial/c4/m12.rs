//! Module 12 of the C4 course, teams, services, queues and devices (`modules/m12.ts`): one battery
//! reading followed from the lock to its readers, and the IoT team's containers moved into a
//! software system of their own.

use serde_json::json;

use super::bike_share::{
    box_id, ensure_box, ensure_line, example, inside, opened, point, put, shown_on, spec,
};
use super::example::{BoxKey, LineKey};
use super::lesson::{part, parts_of, relabel};
use super::m01::speaks;
use super::m05::technology_of;
use super::seeds::message_bus_seed;
use crate::boxes::{ancestors, object, unported};
use crate::event::Applied;
use crate::model::{ModelObject, Point, ViewGroup, Workspace};
use crate::session::checks::parts::keys_in_order;
use crate::tutorial::checks::{Verdict, no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{ObjectMatch, Place, find_connection, find_object, holds};
use crate::tutorial::plan::{Plan, Solution, line_between};

pub(super) fn platform() -> ObjectMatch {
    system(&["Ride Platform", "Rides"])
}

fn telemetry() -> ObjectMatch {
    system(&["Bike Telemetry", "Telemetry", "Bike Telemetry System"])
}

fn fleet() -> ObjectMatch {
    system(&["Fleet Management", "Fleet", "Fleet Manager"])
}

fn system(names: &[&str]) -> ObjectMatch {
    ObjectMatch::kind("softwareSystem").named(names).top()
}

/// A container by the name the example has for it, and others that are right for it, wherever it
/// stands.
fn container(name: &str, others: &[&str]) -> ObjectMatch {
    let names: Vec<&str> = std::iter::once(name)
        .chain(others.iter().copied())
        .collect();
    ObjectMatch::kind("container").named(&names)
}

fn telemetry_api() -> ObjectMatch {
    let name = &example().telemetry_seed.api.name;
    container(name, &["Telemetry Service", "Telemetry Backend"])
}

fn telemetry_store() -> ObjectMatch {
    let name = &example().telemetry_seed.store.name;
    let others = ["Telemetry Database", "Telemetry DB", "Readings Store"];
    container(name, &others)
}

fn smart_lock() -> ObjectMatch {
    let others = ["Lock", "Lock Firmware", "Smart Lock Firmware"];
    container(&spec(BoxKey::SmartLock).name, &others)
}

/// A technology that keeps data: a database, a schema, a store.
const STORE: &[&str] = &[
    "postgres",
    "sql",
    "schema",
    "database",
    "<db>",
    "mongo",
    "redis",
    "store",
    "dynamo",
    "cassandra",
];
/// A technology of a topic or a queue.
const TOPIC: &[&str] = &["topic", "queue", "stream", "channel"];
/// A box that stands for the whole broker: every message through one hub.
const HUB: &[&str] = &["<bus>", "broker", "<hub>", "middleware", "<esb>"];

fn is_container(o: &ModelObject) -> bool {
    o.kind == "container"
}

fn is_topic(o: &ModelObject) -> bool {
    is_container(o) && holds(technology_of(o), TOPIC)
}

fn keeps_data(o: &ModelObject) -> bool {
    holds(technology_of(o), STORE)
}

/// `hubs`: the containers every message goes through.
fn hubs(ws: &Workspace) -> Vec<&ModelObject> {
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| {
        let said = format!("{} {}", o.name, technology_of(o));
        is_container(o) && holds(&said, HUB) && !holds(technology_of(o), TOPIC)
    })
    .collect()
}

/// `readingsTopic`: the topic of the readings, wherever it stands: one the Smart Lock publishes
/// to, else one by its name.
fn readings_topic(ws: &Workspace) -> Option<&ModelObject> {
    let all = || {
        ws.model
            .objects
            .iter()
            .map(|o| &**o)
            .filter(|o| is_topic(o))
    };
    let lock = find_object(ws, &smart_lock());
    let published = lock.and_then(|lock| {
        let mut topics = all();
        topics.find(|o| line_between(ws, &lock.id, &o.id).is_some())
    });
    published.or_else(|| {
        let others = [
            "bike telemetry",
            "telemetry",
            "readings",
            "bike-readings",
            "bike readings",
        ];
        let known = container(&spec(BoxKey::BikeTelemetryTopic).name, &others);
        all().find(|o| known.takes(ws, o))
    })
}

/// `iotParts`: the IoT team's three containers, those of them there are.
fn iot_parts(ws: &Workspace) -> Vec<&ModelObject> {
    [
        find_object(ws, &telemetry_api()),
        find_object(ws, &telemetry_store()),
        readings_topic(ws),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// The containers right inside a system a match describes.
fn containers_of<'w>(ws: &'w Workspace, of: &ObjectMatch) -> Vec<&'w ModelObject> {
    let of = find_object(ws, of);
    let mut parts = parts_of(ws, of.map(|o| o.id.as_str()));
    parts.retain(|o| is_container(o));
    parts
}

/// `lineOn`: a line from one box to another, made on a view when there is none, labelled when it
/// says nothing.
fn line_on(
    plan: &mut Plan,
    view: &str,
    from: Option<String>,
    to: &str,
    label: &str,
) -> Applied<()> {
    let Some(from) = from else {
        return Ok(());
    };
    match plan.line(&from, to) {
        None => plan.act(json!({
            "type": "connected", "view": view, "from": from, "to": to, "label": label,
            "technology": "MQTT",
        })),
        Some(found) if speaks(found.label.as_ref()) => Ok(()),
        Some(found) => {
            let id = found.id.clone();
            relabel(plan, &id, label)
        }
    }
}

/// `topics`: the hub away, a topic for the readings in its place, its readers subscribed.
fn topics() -> Solution {
    part(|plan| {
        let Some(platform) = box_id(&plan.state, BoxKey::RidePlatform) else {
            return Ok(());
        };
        let gone: Vec<String> = hubs(&plan.state).iter().map(|o| o.id.clone()).collect();
        for hub in gone {
            plan.act(json!({ "type": "objectsRemoved", "objects": [hub] }))?;
        }
        if readings_topic(&plan.state).is_none() {
            let of = spec(BoxKey::BikeTelemetryTopic);
            plan.act(json!({
                "type": "objectAdded", "view": inside(&platform), "kind": "container",
                "name": of.name,
                "details": {
                    "technology": of.technology, "description": of.description, "shape": of.shape,
                },
                "at": point(example().telemetry_seed.bus.at),
            }))?;
        }
        let topic = readings_topic(&plan.state)
            .ok_or_else(|| unported("a topic that could not be made"))?;
        let view = inside(topic.parent.as_ref().unwrap_or(&platform));
        let topic = topic.id.clone();
        let id_of = |plan: &Plan, of: &ObjectMatch| {
            let found = find_object(&plan.state, of);
            found.map(|o| o.id.clone())
        };
        let lock = id_of(plan, &smart_lock());
        line_on(
            plan,
            &view,
            lock,
            &topic,
            "Publishes battery and position to",
        )?;
        let api = id_of(plan, &telemetry_api());
        line_on(plan, &view, api, &topic, "Subscribes to readings on")?;
        let rides = box_id(&plan.state, BoxKey::RideApi);
        line_on(
            plan,
            &view,
            rides,
            &topic,
            "Subscribes to low battery alerts on",
        )
    })
}

/// A topic as the end of a line: a container of its name.
fn called(o: &ModelObject) -> ObjectMatch {
    container(&o.name, &[])
}

/// `subscribes`: why a reader does not yet subscribe to the readings.
fn subscribes(
    ws: &Workspace,
    reader: &ObjectMatch,
    name: &str,
    topic: &ModelObject,
) -> Option<String> {
    let Some(line) = find_connection(ws, reader, &called(topic)) else {
        return Some(format!(
            "{name} does not subscribe to {0} yet: draw the arrow from {name} to the topic",
            topic.name
        ));
    };
    const READS: &[&str] = &["subscri", "listen", "consum", "reads"];
    let label = line.label.as_deref().unwrap_or_default();
    if speaks(line.label.as_ref()) && holds(label, READS) {
        return None;
    }
    Some(format!(
        "Say on the line that {name} subscribes to {}",
        topic.name
    ))
}

/// The Smart Lock publishes to the topic, and its readers subscribe.
fn subscribed(ws: &Workspace) -> Verdict {
    let Some(topic) = readings_topic(ws) else {
        return no("There is no topic of the readings yet");
    };
    if find_connection(ws, &smart_lock(), &called(topic)).is_none() {
        return no(format!(
            "The Smart Lock does not publish to {} yet",
            topic.name
        ));
    }
    let api = container(&spec(BoxKey::RideApi).name, &[]);
    Ok(subscribes(ws, &telemetry_api(), "the Telemetry API", topic)
        .or_else(|| subscribes(ws, &api, "the Ride API", topic)))
}

// The owners.

const IOT_TEAM: &str = "IoT team";

/// `TEAM_OF`: the team each system's containers belong to.
const TEAM_OF: [(BoxKey, &str); 3] = [
    (BoxKey::RidePlatform, "Ride team"),
    (BoxKey::BikeTelemetry, IOT_TEAM),
    (BoxKey::FleetManagement, "Fleet team"),
];

/// `ownerOf`: the tag a box has in the group of owners, when it has one.
fn owner_of<'w>(ws: &'w Workspace, o: &ModelObject) -> Option<&'w str> {
    let groups = ws.tags.iter().flatten();
    let groups = groups.filter(|g| holds(&g.name, &["owner", "team"]));
    let has = |id: &String| o.tags.iter().flatten().any(|tag| tag == id);
    let mut tags = groups.flat_map(|g| &g.tags);
    tags.find(|tag| has(&tag.id)).map(|tag| tag.name.as_str())
}

/// `owners`: a team for every container that has none.
fn owners() -> Solution {
    part(|plan| {
        let iot: Vec<String> = iot_parts(&plan.state)
            .iter()
            .map(|o| o.id.clone())
            .collect();
        for (system, team) in TEAM_OF {
            let system = box_id(&plan.state, system);
            let mut parts: Vec<ModelObject> = parts_of(&plan.state, system.as_deref())
                .into_iter()
                .cloned()
                .collect();
            parts.retain(is_container);
            for one in parts {
                if owner_of(&plan.state, &one).is_none() {
                    let tag = if iot.contains(&one.id) {
                        IOT_TEAM
                    } else {
                        team
                    };
                    plan.act(json!({
                        "type": "objectTagged", "object": one.id, "group": example().owner,
                        "tag": tag,
                    }))?;
                }
            }
        }
        Ok(())
    })
}

/// `iotOwned`: why the IoT team's parts do not yet say they share an owner apart from the Ride
/// API's.
fn iot_owned(ws: &Workspace) -> Option<String> {
    let parts = iot_parts(ws);
    if parts.len() < 3 {
        return Some("The Telemetry API, its store or bike-telemetry is missing".into());
    }
    if let Some(loose) = parts.iter().find(|o| owner_of(ws, o).is_none()) {
        return Some(format!("{} has no owner yet", loose.name));
    }
    let owner = owner_of(ws, parts[0]);
    if parts.iter().any(|o| owner_of(ws, o) != owner) {
        let names: Vec<&str> = parts.iter().map(|o| o.name.as_str()).collect();
        return Some(format!(
            "{} are one team's work: give them one owner",
            names.join(", ")
        ));
    }
    let ride = box_id(ws, BoxKey::RideApi).and_then(|id| object(ws, &id))?;
    (owner_of(ws, ride) == owner).then(|| {
        "The telemetry parts and the Ride API have one owner: telemetry is the IoT team's".into()
    })
}

// The frame.

/// `platformFrames`: the frames on Ride Platform's view, as it is drawn.
fn platform_frames(ws: &Workspace, platform: &str) -> Applied<Vec<ViewGroup>> {
    let view = opened(ws, &inside(platform))?;
    Ok(view.map_or_else(Vec::new, |v| v.groups().to_vec()))
}

/// `framed`: the IoT team's parts in a frame.
fn framed() -> Solution {
    part(|plan| {
        let Some(platform) = box_id(&plan.state, BoxKey::RidePlatform) else {
            return Ok(());
        };
        let parts = iot_parts(&plan.state);
        if parts.len() < 3 || parts.iter().any(|o| o.parent.as_ref() != Some(&platform)) {
            return Ok(());
        }
        let ids: Vec<String> = parts.iter().map(|o| o.id.clone()).collect();
        let frames = platform_frames(&plan.state, &platform)?;
        if frames
            .iter()
            .any(|g| ids.iter().all(|id| g.members.contains(id)))
        {
            return Ok(());
        }
        plan.act(json!({
            "type": "cardsGrouped", "view": inside(&platform), "objects": ids,
            "name": "Telemetry", "what": IOT_TEAM,
        }))
    })
}

/// `framedTogether`: why no frame on Ride Platform's view holds the IoT team's parts.
fn framed_together(ws: &Workspace) -> Verdict {
    let Some(platform) = find_object(ws, &platform()) else {
        return no("There is no Ride Platform");
    };
    let frames = platform_frames(ws, &platform.id)?;
    if frames.is_empty() {
        return no("Ride Platform's view has no frame yet");
    }
    let has = |g: &ViewGroup, is: &dyn Fn(&ModelObject) -> bool| {
        let mut members = g.members.iter().filter_map(|id| object(ws, id));
        members.any(|o| is_container(o) && is(o))
    };
    let program = |o: &ModelObject| !keeps_data(o) && !is_topic(o) && !holds(&o.name, HUB);
    let holding = frames
        .iter()
        .find(|g| has(g, &keeps_data) && has(g, &program));
    let Some(holding) = holding else {
        return no("No frame holds both the Telemetry API and the Telemetry Store");
    };
    let topic = readings_topic(ws).filter(|topic| !holding.members.contains(&topic.id));
    Ok(topic.map(|topic| format!("{} is the IoT team's too: put it in the frame", topic.name)))
}

// The move.

/// `moved`: the IoT team's containers in a system of their own, where the example has them.
fn moved() -> Solution {
    part(|plan| {
        let Some(into) = ensure_box(plan, BoxKey::BikeTelemetry)? else {
            return Ok(());
        };
        // The topic first: the first free place inside is the one the example gives it.
        let parts: Vec<String> = iot_parts(&plan.state)
            .into_iter()
            .rev()
            .filter(|o| o.parent.as_ref() != Some(&into))
            .map(|o| o.id.clone())
            .collect();
        for id in parts {
            plan.act(json!({ "type": "objectMovedInto", "object": id, "into": into }))?;
        }
        let api = ensure_box(plan, BoxKey::TelemetryApi)?;
        let store = ensure_box(plan, BoxKey::TelemetryStore)?;
        let topic = ensure_box(plan, BoxKey::BikeTelemetryTopic)?;
        ensure_line(plan, LineKey::TelemetryStores)?;
        if box_id(&plan.state, BoxKey::FleetApi).is_some() {
            ensure_line(plan, LineKey::FleetAsksTelemetry)?;
        }
        // Moved in where the first free places were: to where the example has them, so no line
        // runs round a card.
        let Some(view) = opened(&plan.state, &inside(&into))? else {
            return Ok(());
        };
        let mut moves = Vec::new();
        for (id, key) in [
            (topic, BoxKey::BikeTelemetryTopic),
            (store, BoxKey::TelemetryStore),
            (api, BoxKey::TelemetryApi),
        ] {
            let to = spec(key).at;
            let now = id.as_ref().and_then(|id| view.positions.get(id));
            if now.is_some_and(|now| *now != to) {
                moves.push(json!({ "object": id, "to": point(to) }));
            }
        }
        if moves.is_empty() {
            return Ok(());
        }
        plan.act(json!({ "type": "objectsMoved", "view": inside(&into), "moves": moves }))
    })
}

/// `notMoved`: why the IoT team's containers are not yet in a system of their own.
fn not_moved(ws: &Workspace) -> Option<String> {
    let iot = iot_parts(ws);
    let platform = find_object(ws, &platform());
    let parts = parts_of(ws, platform.map(|o| o.id.as_str()));
    let left = parts
        .iter()
        .find(|o| iot.iter().any(|one| one.id == o.id) || holds(&o.name, &["telemetry"]));
    if let Some(left) = left {
        return Some(format!("{} is still inside Ride Platform", left.name));
    }
    let Some(system) = find_object(ws, &telemetry()) else {
        return Some("There is no software system Bike Telemetry on the Overview".into());
    };
    let parts = containers_of(ws, &telemetry());
    let store = parts.iter().find(|o| keeps_data(o));
    let api = parts.iter().find(|o| !keeps_data(o) && !is_topic(o));
    let (Some(api), Some(store)) = (api, store) else {
        return Some(format!(
            "{} does not hold the Telemetry API and its store yet",
            system.name
        ));
    };
    if !parts.iter().any(|o| is_topic(o)) {
        return Some(format!(
            "{} does not hold bike-telemetry yet: the topic goes with the team that owns it",
            system.name
        ));
    }
    let of = |o: &ModelObject| ObjectMatch {
        parent: Some(Place::In(Box::new(telemetry()))),
        ..ObjectMatch::default().named(&[&o.name])
    };
    if find_connection(ws, &of(api), &of(store)).is_some() {
        return None;
    }
    Some(format!(
        "{} no longer keeps its readings in {}: move the boxes, so their lines go with them",
        api.name, store.name
    ))
}

// Another system's container on our view.

/// `systemOf`: the software system a box belongs to: the outermost box around it.
fn system_of<'w>(ws: &'w Workspace, id: &str) -> Option<&'w ModelObject> {
    let chain = ancestors(ws, Some(id));
    chain.into_iter().skip(1).last()
}

/// `foreignCards`: the cards on Ride Platform's view of containers and components of another
/// system.
fn foreign_cards(ws: &Workspace) -> Applied<Vec<&ModelObject>> {
    let Some(platform) = find_object(ws, &platform()) else {
        return Ok(Vec::new());
    };
    let Some(view) = opened(ws, &inside(&platform.id))? else {
        return Ok(Vec::new());
    };
    let off = view.left_off.as_deref().unwrap_or_default();
    let cards = keys_in_order(&view.positions).into_iter();
    Ok(cards
        .filter_map(|id| object(ws, id))
        .filter(|o| {
            !off.contains(&o.id)
                && matches!(o.kind.as_str(), "container" | "component")
                && system_of(ws, &o.id).map(|system| &system.id) != Some(&platform.id)
        })
        .collect())
}

/// `peekSeed`, the last fault: the Telemetry API put back on Ride Platform's view.
fn peek_seed() -> Solution {
    part(|plan| {
        let platform = ensure_box(plan, BoxKey::RidePlatform)?;
        let api = find_object(&plan.state, &telemetry_api());
        let (Some(platform), Some(api)) = (platform, api) else {
            return Ok(());
        };
        let view = inside(&platform);
        if api.parent.as_ref() == Some(&platform) || shown_on(&plan.state, &view, &api.id)? {
            return Ok(());
        }
        let api = api.id.clone();
        let place = Point {
            x: 1400.0,
            y: 640.0,
        };
        put(plan, &view, &api, Some(place))
    })
}

/// Where a step on Ride Platform's view, or another system's, goes.
pub(super) fn way_in(ws: &Workspace, key: BoxKey) -> Applied<Way> {
    let id = box_id(ws, key).unwrap_or_default();
    Ok(Way::view(inside(&id)))
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("teams-device")
            .check(
                "teams-device",
                state(|ws| match find_object(ws, &smart_lock()) {
                    None => no("There is no Smart Lock"),
                    Some(lock) if lock.shape.as_deref() == Some("device") => Ok(None),
                    Some(lock) => no(format!(
                        "{} looks like any server-side container: give it the Device shape",
                        lock.name
                    )),
                }),
            )
            .solve(part(|plan| {
                let lock = find_object(&plan.state, &smart_lock());
                let Some(lock) = lock.filter(|lock| lock.shape.as_deref() != Some("device")) else {
                    return Ok(());
                };
                let change = json!({
                    "type": "objectEdited", "object": lock.id, "name": lock.name,
                    "details": { "shape": "device" },
                });
                plan.act(change)
            }))
            .nav(|ws| way_in(ws, BoxKey::RidePlatform)),
        work("teams-topics")
            .seed(message_bus_seed())
            .check(
                "teams-no-hub",
                state(|ws| {
                    Ok(hubs(ws).first().map(|hub| {
                        format!(
                            "{} is still there: the topics on it are the containers, not the broker",
                            hub.name
                        )
                    }))
                }),
            )
            .check(
                "teams-topic",
                state(|ws| match readings_topic(ws) {
                    Some(_) => Ok(None),
                    None => no(
                        "There is no container for the readings with the technology of a topic yet",
                    ),
                }),
            )
            .check("teams-subscribe", state(subscribed))
            .solve(topics())
            .nav(|ws| way_in(ws, BoxKey::RidePlatform)),
        work("teams-owner")
            .check(
                "teams-topic-owner",
                state(|ws| {
                    let mut topics = containers_of(ws, &platform());
                    topics.extend(containers_of(ws, &telemetry()));
                    topics.retain(|o| is_topic(o));
                    if topics.is_empty() {
                        return no("There is no topic yet");
                    }
                    let loose = topics.iter().find(|o| owner_of(ws, o).is_none());
                    Ok(loose.map(|loose| format!("{} has no owner yet", loose.name)))
                }),
            )
            .check("teams-iot-owner", state(|ws| Ok(iot_owned(ws))))
            .check(
                "teams-all-owned",
                state(|ws| {
                    let systems = [platform(), telemetry(), fleet()];
                    let mut owned = systems.iter().flat_map(|system| containers_of(ws, system));
                    let loose = owned.find(|o| owner_of(ws, o).is_none());
                    Ok(loose.map(|loose| format!("{} has no owner yet", loose.name)))
                }),
            )
            .solve(owners()),
        work("teams-frame")
            .check("teams-framed", state(framed_together))
            .solve(framed())
            .nav(|ws| way_in(ws, BoxKey::RidePlatform)),
        work("teams-move")
            .check("teams-moved", state(|ws| Ok(not_moved(ws))))
            .solve(moved())
            .nav(|ws| way_in(ws, BoxKey::BikeTelemetry)),
        work("teams-peek")
            .seed(peek_seed())
            .check(
                "teams-no-peeking",
                state(|ws| {
                    let foreign = foreign_cards(ws)?;
                    Ok(foreign.first().map(|foreign| {
                        let system = system_of(ws, &foreign.id);
                        format!(
                            "{} belongs to {}: take its card off Ride Platform's view",
                            foreign.name,
                            system.map_or("another system", |system| &system.name)
                        )
                    }))
                }),
            )
            .solve(part(|plan| {
                let platform = box_id(&plan.state, BoxKey::RidePlatform);
                let foreign = foreign_cards(&plan.state)?;
                let foreign: Vec<String> = foreign.iter().map(|o| o.id.clone()).collect();
                match platform {
                    Some(platform) if !foreign.is_empty() => plan.act(json!({
                        "type": "cardsLeftOff", "view": inside(&platform), "objects": foreign,
                    })),
                    _ => Ok(()),
                }
            }))
            .nav(|ws| way_in(ws, BoxKey::RidePlatform)),
    ]
}
