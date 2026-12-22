//! Module 5 of the C4 course, the containers of Ride Platform (`modules/m05.ts`).

use std::collections::HashSet;

use serde_json::{Value, json};

use super::bike_share::{
    box_id, ensure_box, ensure_lines, example, inside, match_of, move_card, point, put, shown_on,
};
use super::example::{BoxKey, Faulty, LineKey};
use super::lesson::{
    in_turn, lines_between, name_of, part, parts_of, remove_boxes, remove_lines, role,
    words_lacking,
};
use super::m01::speaks;
use super::parts::system_context;
use super::seeds::polling_seed;
use crate::boxes::{find_view, object};
use crate::event::Applied;
use crate::model::{ModelObject, Workspace};
use crate::session::checks::parts::Hint;
use crate::tutorial::checks::{looking, no, rule_hints, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{ObjectMatch, find_object, find_objects, holds, same_name};
use crate::tutorial::plan::{Plan, Solution, line_between, said, with};

// The boxes of the module, by their role and the names that are right for them.

pub(super) fn platform() -> ObjectMatch {
    match_of(BoxKey::RidePlatform)
}

/// A box of the sketch, by the names module 1 takes for it: this module's (`NAMES`).
fn sketched(key: BoxKey) -> ObjectMatch {
    let mut known = match_of(key);
    known.names = example().names.get(&key).cloned();
    known
}

pub(super) fn rider_app() -> ObjectMatch {
    sketched(BoxKey::RiderApp)
}

pub(super) fn ops_console() -> ObjectMatch {
    sketched(BoxKey::OpsConsole)
}

pub(super) fn ride_api() -> ObjectMatch {
    sketched(BoxKey::RideApi)
}

pub(super) fn ride_store() -> ObjectMatch {
    sketched(BoxKey::RideStore)
}

pub(super) fn smart_lock() -> ObjectMatch {
    sketched(BoxKey::SmartLock)
}

pub(super) fn lock_gateway() -> ObjectMatch {
    role(
        BoxKey::LockGateway,
        &["Gateway", "Lock Service", "Lock Bridge", "Lock Hub"],
    )
}

fn rider() -> ObjectMatch {
    role(BoxKey::Rider, &["Riders"])
}

fn technician() -> ObjectMatch {
    role(
        BoxKey::FleetTechnician,
        &["Technician", "Mechanic", "Fleet Technicians"],
    )
}

fn agent() -> ObjectMatch {
    role(
        BoxKey::SupportAgent,
        &["Support", "Agent", "Customer Support", "Support Agents"],
    )
}

/// A technology of a data store: a database, a schema.
pub(super) const STORE_TECHNOLOGY: &[&str] = &[
    "sql",
    "postgres",
    "mysql",
    "maria",
    "mongo",
    "database",
    "schema",
    "redis",
    "sqlite",
    "oracle",
    "dynamo",
    "cassandra",
];
/// A technology of a topic or queue.
pub(super) const TOPIC_TECHNOLOGY: &[&str] = &[
    "<topic>", "<queue>", "kafka", "amqp", "nats", "jms", "pub/?sub",
];
/// Words of where things run, not of what runs: they belong on a deployment view.
pub(super) const MACHINE: &[&str] = &[
    "load ?balanc",
    "kubernetes",
    "<k8s>",
    "<cluster>",
    "<pods?>",
    "firewall",
    "virtual machine",
    "<vms?>",
    "ingress",
    "api gateway",
    "<cdn>",
    "<dns>",
    "nginx",
    "haproxy",
];

/// What a box says of its technology, as the patterns are asked of it.
pub(super) fn technology_of(o: &ModelObject) -> &str {
    o.technology.as_deref().unwrap_or_default()
}

/// `platformParts`: the boxes right inside Ride Platform.
pub(super) fn platform_parts(ws: &Workspace) -> Vec<&ModelObject> {
    let platform = find_object(ws, &platform());
    parts_of(ws, platform.map(|o| o.id.as_str()))
}

/// `tripArchive`: a container of Ride Platform called so, or one whose technology is a bucket of
/// files.
fn trip_archive(ws: &Workspace) -> Option<&ModelObject> {
    const NAMES: [&str; 4] = ["Trip Archive", "Trips Archive", "Ride Archive", "Archive"];
    const BUCKET: [&str; 4] = ["bucket", "object storag", "parquet", "<s3>"];
    platform_parts(ws).into_iter().find(|o| {
        o.kind == "container" && (same_name(&o.name, &NAMES) || holds(technology_of(o), &BUCKET))
    })
}

/// `lockTopic`: the topic the unlock requests go through: a container of Ride Platform with a
/// topic's technology or shape.
fn lock_topic(ws: &Workspace) -> Option<&ModelObject> {
    platform_parts(ws).into_iter().find(|o| {
        o.kind == "container"
            && (holds(technology_of(o), TOPIC_TECHNOLOGY)
                || o.shape.as_deref() == Some("queue")
                || same_name(&o.name, &["lock-events"]))
    })
}

/// `missing`: a box that is not there, by the first of its names.
pub(super) fn missing(of: &ObjectMatch) -> String {
    format!("There is no {} yet", of.name().unwrap_or("box"))
}

/// `line`: a labelled line from one box to the other; with `protocol`, one that also says its
/// technology.
fn line(ws: &Workspace, from: &str, to: Option<&str>, protocol: bool) -> Option<String> {
    let (a, b) = (name_of(ws, Some(from)), name_of(ws, to));
    let Some(there) = to.and_then(|to| line_between(ws, from, to)) else {
        return Some(format!("There is no line from {a} to {b} yet"));
    };
    if !speaks(there.label.as_ref()) {
        return Some(format!(
            "The line from {a} to {b} does not say what it is for yet"
        ));
    }
    if protocol && !said(there.technology.as_ref()) {
        return Some(format!("The line from {a} to {b} says no protocol yet"));
    }
    None
}

/// `lineOf`: a line between two boxes of the module, found by their roles.
fn line_of(ws: &Workspace, from: &ObjectMatch, to: &ObjectMatch, protocol: bool) -> Option<String> {
    let Some(a) = find_object(ws, from) else {
        return Some(missing(from));
    };
    let Some(b) = find_object(ws, to) else {
        return Some(missing(to));
    };
    line(ws, &a.id, Some(&b.id), protocol)
}

/// `withWords`: a box found by its role, with a technology and a description.
fn with_words(ws: &Workspace, of: &ObjectMatch) -> Option<String> {
    find_object(ws, of).map_or_else(|| Some(missing(of)), words_lacking)
}

/// `copiesOf`: the containers of Ride Platform whose name one before them has, loosely.
fn copies_of(ws: &Workspace) -> Vec<&ModelObject> {
    let mut parts = platform_parts(ws);
    parts.retain(|o| o.kind == "container");
    let copied = |at: &usize| {
        let mut before = parts[..*at].iter();
        before.any(|other| same_name(&other.name, &[&parts[*at].name]))
    };
    (0..parts.len())
        .filter(copied)
        .map(|at| parts[at])
        .collect()
}

/// `copied`: why a container drawn twice in Ride Platform is not done.
fn copied(ws: &Workspace) -> Option<String> {
    let copies = copies_of(ws);
    let copy = copies.first()?;
    Some(format!(
        "There are two boxes called {} in Ride Platform: one was there already, so delete the copy",
        copy.name
    ))
}

/// `withoutCopies`: "Do it for me" of a step that asks for lines: the copies go first.
fn without_copies(keys: &'static [LineKey]) -> Solution {
    part(|plan| {
        let copies = copies_of(&plan.state);
        let copies = copies.into_iter().map(|o| o.id.clone()).collect();
        remove_boxes(plan, copies)?;
        ensure_lines(plan, keys)
    })
}

/// Whether a box of the container view says where things run, by its name or its technology.
fn is_machine(o: &ModelObject) -> bool {
    holds(&o.name, MACHINE) || holds(technology_of(o), MACHINE)
}

fn is_node(o: &ModelObject) -> bool {
    o.kind == "deploymentNode" || o.kind == "infrastructureNode"
}

/// The hints about nodes on the container view of Ride Platform.
fn node_hints(ws: &Workspace, platform: &str) -> Vec<Hint> {
    let mut hints = rule_hints(ws, "c4.deployment-only");
    let view = inside(platform);
    hints.retain(|hint| hint.view.as_ref() == Some(&view));
    hints
}

/// `seedPart`: a container a seed adds inside a box, at a place, unless one of its name is there;
/// its id.
fn seed_part(plan: &mut Plan, parent: &str, of: &Faulty) -> Applied<Option<String>> {
    let view = inside(parent);
    let wanted = ObjectMatch::kind("container").named(&[&of.name]);
    let there = find_objects(&plan.state, &wanted);
    let there = there.iter().find(|o| o.parent.as_deref() == Some(parent));
    if let Some(there) = there.map(|o| o.id.clone()) {
        if !shown_on(&plan.state, &view, &there)? {
            put(plan, &view, &there, Some(of.at))?;
        }
        return Ok(Some(there));
    }
    let details = with(json!({}), "technology", of.technology.as_deref());
    let made = plan.add(json!({
        "type": "objectAdded", "view": view, "kind": "container", "name": of.name,
        "details": with(details, "description", of.description.as_deref()), "at": point(of.at),
    }))?;
    if let Some(made) = &made {
        let on = find_view(&plan.state, &view);
        let now = on.and_then(|v| v.positions.get(made).copied());
        if now.is_some_and(|now| now != of.at) {
            move_card(plan, &view, made, of.at)?;
        }
    }
    Ok(made)
}

/// `machinesSeed`, the fault of the last fix step: a load balancer and a cluster drawn as
/// containers of Ride Platform.
fn machines_seed() -> Solution {
    part(|plan| {
        let platform = ensure_box(plan, BoxKey::RidePlatform)?;
        let app = ensure_box(plan, BoxKey::RiderApp)?;
        let api = ensure_box(plan, BoxKey::RideApi)?;
        let Some(platform) = platform else {
            return Ok(());
        };
        let mut made = Vec::new();
        for machine in &example().machines {
            made.push(seed_part(plan, &platform, machine)?);
        }
        let machine = |at: usize| made.get(at).cloned().flatten();
        let (balancer, cluster) = (machine(0), machine(1));
        let mut connect = |from: &Option<String>, to: &Option<String>, label, technology| {
            let (Some(from), Some(to)) = (from, to) else {
                return Ok(());
            };
            if plan.line(from, to).is_some() {
                return Ok(());
            }
            let drawn: Value = json!({
                "type": "connected", "view": inside(&platform), "from": from, "to": to,
                "label": label, "technology": technology,
            });
            plan.act(drawn)
        };
        connect(&app, &balancer, "Sends its requests through", "HTTPS")?;
        connect(&balancer, &api, "Forwards requests to", "HTTPS")?;
        connect(&cluster, &api, "Runs copies of", "Kubernetes API")
    })
}

const NO_PLATFORM: &str = "There is no software system Ride Platform yet";
const NO_GATEWAY: &str = "There is no Lock Gateway in Ride Platform yet";

/// `continues`: every line of the System Context goes on to a container of Ride Platform.
fn continues(ws: &Workspace) -> Option<String> {
    let Some(platform) = find_object(ws, &platform()) else {
        return Some(NO_PLATFORM.into());
    };
    let parts: HashSet<&str> = platform_parts(ws).iter().map(|o| o.id.as_str()).collect();
    let mut outside: Vec<&str> = Vec::new();
    for c in &ws.model.connections {
        let end = if c.from == platform.id {
            c.to.as_str()
        } else if c.to == platform.id {
            c.from.as_str()
        } else {
            continue;
        };
        if !parts.contains(end) && !outside.contains(&end) {
            outside.push(end);
        }
    }
    if outside.is_empty() {
        return Some("Ride Platform has no lines to people or other systems yet: its System Context comes first".into());
    }
    for id in outside {
        let lines = ws.model.connections.iter();
        let there: Vec<_> = lines
            .filter(|c| {
                (c.from == id && parts.contains(c.to.as_str()))
                    || (c.to == id && parts.contains(c.from.as_str()))
            })
            .collect();
        if there.is_empty() {
            return Some(format!(
                "{} is connected to Ride Platform, but to none of its containers yet",
                name_of(ws, Some(id))
            ));
        }
        if object(ws, id).is_some_and(|o| o.kind == "person") {
            continue;
        }
        if let Some(bare) = there.iter().find(|c| !said(c.technology.as_ref())) {
            return Some(format!(
                "The line from {} to {} says no protocol yet: every line to another system crosses a network",
                name_of(ws, Some(&bare.from)),
                name_of(ws, Some(&bare.to))
            ));
        }
    }
    None
}

/// `gatewayBetween`: the locks talk only to a Lock Gateway, both ways, and it records their state.
fn gateway_between(ws: &Workspace) -> Option<String> {
    let Some(gateway) = find_object(ws, &lock_gateway()) else {
        return Some(NO_GATEWAY.into());
    };
    let Some(lock) = find_object(ws, &smart_lock()) else {
        return Some(missing(&smart_lock()));
    };
    let mut lines = ws.model.connections.iter();
    let other = lines.find(|c| {
        (c.from == lock.id || c.to == lock.id) && c.from != gateway.id && c.to != gateway.id
    });
    if let Some(other) = other {
        let end = if other.from == lock.id {
            &other.to
        } else {
            &other.from
        };
        return Some(format!(
            "{} still talks to the Smart Lock itself: only the Lock Gateway should",
            name_of(ws, Some(end))
        ));
    }
    words_lacking(gateway)
        .or_else(|| line(ws, &gateway.id, Some(&lock.id), true))
        .or_else(|| line(ws, &lock.id, Some(&gateway.id), true))
        .or_else(|| line_of(ws, &lock_gateway(), &ride_store(), true))
}

/// `throughTopic`: unlock requests go through a topic: the Ride API publishes, the gateway
/// subscribes.
fn through_topic(ws: &Workspace) -> Option<String> {
    let Some(topic) = lock_topic(ws) else {
        return Some("There is no topic for the unlock requests in Ride Platform yet".into());
    };
    let Some(api) = find_object(ws, &ride_api()) else {
        return Some(missing(&ride_api()));
    };
    let Some(gateway) = find_object(ws, &lock_gateway()) else {
        return Some(NO_GATEWAY.into());
    };
    words_lacking(topic)
        .or_else(|| line(ws, &api.id, Some(&topic.id), true))
        .or_else(|| {
            // Either way round will do; the words are of the second.
            line(ws, &gateway.id, Some(&topic.id), true)?;
            line(ws, &topic.id, Some(&gateway.id), true)
        })
}

/// `noMachines`: no load balancer, cluster or server among the containers.
fn no_machines(ws: &Workspace) -> Option<String> {
    let Some(platform) = find_object(ws, &platform()) else {
        return Some(NO_PLATFORM.into());
    };
    for part in parts_of(ws, Some(&platform.id)) {
        if is_node(part) {
            return Some(format!(
                "{} is a node: it belongs on a deployment view",
                part.name
            ));
        }
        if is_machine(part) {
            return Some(format!(
                "{} says where things run, not what runs: keep it for the deployment view",
                part.name
            ));
        }
    }
    let nodes = node_hints(ws, &platform.id);
    nodes.into_iter().next().map(|hint| hint.message)
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("containers-open")
            .check(
                "opened",
                looking(|look| match find_object(look.ws, &platform()) {
                    None => no(NO_PLATFORM),
                    Some(platform) if look.nav.view == inside(&platform.id) => Ok(None),
                    Some(_) => no("Ride Platform is not open yet: open it from its card"),
                }),
            )
            .check(
                "people-use-apps",
                state(|ws| {
                    Ok(copied(ws)
                        .or_else(|| line_of(ws, &rider(), &rider_app(), false))
                        .or_else(|| line_of(ws, &technician(), &ops_console(), false))
                        .or_else(|| line_of(ws, &agent(), &ops_console(), false)))
                }),
            )
            .solve(without_copies(&[
                LineKey::RiderUsesApp,
                LineKey::TechnicianUsesConsole,
                LineKey::AgentUsesConsole,
            ]))
            .nav(|ws| {
                let platform = box_id(ws, BoxKey::RidePlatform);
                Ok(Way::view(inside(&platform.unwrap_or_default())))
            }),
        work("containers-apps")
            .check(
                "apps-call-api",
                state(|ws| {
                    Ok(copied(ws)
                        .or_else(|| line_of(ws, &rider_app(), &ride_api(), true))
                        .or_else(|| line_of(ws, &ops_console(), &ride_api(), true))
                        .or_else(|| with_words(ws, &rider_app()))
                        .or_else(|| with_words(ws, &ops_console()))
                        .or_else(|| with_words(ws, &ride_api())))
                }),
            )
            .solve(without_copies(&[
                LineKey::AppCallsApi,
                LineKey::ConsoleCallsApi,
            ])),
        work("containers-data")
            .check(
                "archive-inside",
                state(|ws| {
                    let Some(archive) = trip_archive(ws) else {
                        return no("There is no Trip Archive in Ride Platform yet");
                    };
                    Ok(copied(ws)
                        .or_else(|| words_lacking(archive))
                        .or_else(|| with_words(ws, &ride_store())))
                }),
            )
            .check(
                "api-writes-data",
                state(|ws| {
                    let Some(api) = find_object(ws, &ride_api()) else {
                        return no(missing(&ride_api()));
                    };
                    Ok(line_of(ws, &ride_api(), &ride_store(), true).or_else(|| {
                        let archive = trip_archive(ws).map(|o| o.id.as_str());
                        line(ws, &api.id, archive, true)
                    }))
                }),
            )
            .solve(without_copies(&[LineKey::ApiStores, LineKey::ApiArchives])),
        work("containers-neighbours")
            .check("continues", state(|ws| Ok(continues(ws))))
            .solve(in_turn([
                system_context(),
                part(|plan| {
                    let keys = [
                        LineKey::AppDrawsMap,
                        LineKey::ApiCharges,
                        LineKey::ApiNotifies,
                        LineKey::PlannerReadsApi,
                    ];
                    ensure_lines(plan, &keys)
                }),
            ])),
        work("containers-polling")
            .seed(polling_seed())
            .check(
                "no-polling",
                state(|ws| {
                    let Some(lock) = find_object(ws, &smart_lock()) else {
                        return no(missing(&smart_lock()));
                    };
                    let Some(api) = find_object(ws, &ride_api()) else {
                        return no(missing(&ride_api()));
                    };
                    if lines_between(ws, &lock.id, &api.id).is_empty() {
                        return Ok(None);
                    }
                    no(format!(
                        "The Smart Lock still has a line to {}: asking every 2 seconds from 1500 bikes is 750 requests a second",
                        api.name
                    ))
                }),
            )
            .check("gateway", state(|ws| Ok(gateway_between(ws))))
            .check("topic", state(|ws| Ok(through_topic(ws))))
            .solve(part(|plan| {
                let lock = ensure_box(plan, BoxKey::SmartLock)?;
                let gateway = ensure_box(plan, BoxKey::LockGateway)?;
                let is = |end: &str, of: &Option<String>| of.as_deref() == Some(end);
                remove_lines(plan, |c| {
                    (is(&c.from, &lock) || is(&c.to, &lock))
                        && !is(&c.from, &gateway)
                        && !is(&c.to, &gateway)
                })?;
                let keys = [
                    LineKey::ApiPublishes,
                    LineKey::GatewaySubscribes,
                    LineKey::GatewayCommands,
                    LineKey::LockReports,
                    LineKey::GatewayRecords,
                ];
                ensure_lines(plan, &keys)
            })),
        work("containers-machines")
            .seed(machines_seed())
            .check("no-machines", state(|ws| Ok(no_machines(ws))))
            .solve(part(|plan| {
                let Some(platform) = box_id(&plan.state, BoxKey::RidePlatform) else {
                    return Ok(());
                };
                let mut machines = parts_of(&plan.state, Some(&platform));
                machines.retain(|o| is_node(o) || is_machine(o));
                let machines = machines.into_iter().map(|o| o.id.clone()).collect();
                remove_boxes(plan, machines)?;
                let nodes = node_hints(&plan.state, &platform);
                if nodes.is_empty() {
                    return Ok(());
                }
                let nodes: Vec<String> = nodes.into_iter().map(|hint| hint.id).collect();
                plan.act(json!({
                    "type": "cardsRemoved", "view": inside(&platform), "objects": nodes,
                }))
            })),
    ]
}
