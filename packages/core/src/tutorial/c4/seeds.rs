//! The faults the fix steps of the C4 course begin with (apps/web `tutorials/c4/seeds.ts`). Each
//! seed is a solution: it makes what it needs of Bike Share when the learner has not, and puts its
//! faults beside it.

use serde_json::{Value, json};

use super::bike_share::{
    at, ensure_box, example, inside, move_card, place_on, point, put, shown_on, spec,
};
use super::example::{BoxKey, Faulty};
use super::lesson::part;
use crate::boxes::find_view;
use crate::event::Applied;
use crate::model::{Point, ROOT_VIEW_ID};
use crate::tutorial::matching::{ObjectMatch, find_objects};
use crate::tutorial::plan::{Plan, Solution, with};

/// `seedBox`: a box a seed puts on a view, when there is none of its kind and name standing where
/// it goes.
fn seed_box(
    plan: &mut Plan,
    view: &str,
    (kind, name): (&str, &str),
    place: Point,
    details: Value,
    parent: Option<&str>,
) -> Applied<Option<String>> {
    let wanted = ObjectMatch::kind(kind).named(&[name]);
    let found = find_objects(&plan.state, &wanted);
    let found = found.iter().find(|o| o.parent.as_deref() == parent);
    if let Some(found) = found.map(|o| o.id.clone()) {
        if !shown_on(&plan.state, view, &found)? {
            put(plan, view, &found, Some(place))?;
        }
        return Ok(Some(found));
    }
    let made = plan.add(json!({
        "type": "objectAdded", "view": view, "kind": kind, "name": name, "details": details,
        "at": point(place),
    }))?;
    // Put where it is wanted when the model put it elsewhere, as it does when that place was taken.
    if let Some(made) = &made
        && let Some(now) = place_on(&plan.state, view, made)?
        && now != place
    {
        move_card(plan, view, made, place)?;
    }
    Ok(made)
}

/// The details a box of a fault says of itself.
fn details_of(of: &Faulty) -> Value {
    let details = with(json!({}), "technology", of.technology.as_deref());
    let details = with(details, "description", of.description.as_deref());
    with(details, "shape", of.shape.as_deref())
}

/// `seedLine`: a line a seed draws, when there is none between its ends that way round; its id.
fn seed_line(
    plan: &mut Plan,
    view: &str,
    from: Option<&str>,
    to: Option<&str>,
    label: &str,
    technology: Option<&str>,
) -> Applied<Option<String>> {
    let (Some(from), Some(to)) = (from, to) else {
        return Ok(None);
    };
    if let Some(there) = plan.line(from, to) {
        return Ok(Some(there.id.clone()));
    }
    for end in [from, to] {
        if !shown_on(&plan.state, view, end)? {
            put(plan, view, end, None)?;
        }
    }
    let drawn = json!({ "type": "connected", "view": view, "from": from, "to": to });
    let drawn = with(
        drawn,
        "label",
        Some(label).filter(|label| !label.is_empty()),
    );
    plan.act(with(drawn, "technology", technology))?;
    Ok(plan.line(from, to).map(|line| line.id.clone()))
}

/// `sketchSeed`, module 1's fault: the first sketch, beside the Rider on the Overview.
pub(crate) fn sketch_seed() -> Solution {
    part(|plan| {
        let rider = spec(BoxKey::Rider);
        let wanted = ObjectMatch::kind("person").named(&[&rider.name]);
        let there = find_objects(&plan.state, &wanted);
        let there = there.first().map(|o| o.id.clone());
        let there = match there {
            Some(there) => Some(there),
            None => {
                let of = ("person", rider.name.as_str());
                seed_box(plan, ROOT_VIEW_ID, of, rider.at, json!({}), None)?
            }
        };
        let example = example();
        // By the names of the sketch, the last of one name.
        let mut ids = vec![("Rider", there)];
        for one in &example.sketch {
            let of = ("box", one.name.as_str());
            let made = seed_box(plan, ROOT_VIEW_ID, of, one.at, json!({}), None)?;
            ids.push((&one.name, made));
        }
        let id = |name: &str| {
            let found = ids.iter().rfind(|(of, _)| *of == name);
            found.and_then(|(_, id)| id.as_deref())
        };
        for line in &example.sketch_lines {
            let (from, to) = (id(&line.from), id(&line.to));
            seed_line(plan, ROOT_VIEW_ID, from, to, &line.label, None)?;
        }
        Ok(())
    })
}

/// `pollingSeed`, module 5's fault: the Smart Lock asking the Ride API for its commands.
pub(crate) fn polling_seed() -> Solution {
    part(|plan| {
        let platform = ensure_box(plan, BoxKey::RidePlatform)?;
        let lock = ensure_box(plan, BoxKey::SmartLock)?;
        let api = ensure_box(plan, BoxKey::RideApi)?;
        let (Some(platform), Some(lock), Some(api)) = (platform, lock, api) else {
            return Ok(());
        };
        let polls = &example().polling_line;
        let (label, technology) = (&polls.label, &polls.technology);
        if let Some(there) = plan.line(&lock, &api) {
            if there.label.as_ref() == Some(label) && there.technology.as_ref() == Some(technology)
            {
                return Ok(());
            }
            let id = there.id.clone();
            return plan.act(json!({
                "type": "connectionLabelled", "connection": id, "label": label,
                "technology": technology,
            }));
        }
        plan.act(json!({
            "type": "connected", "view": inside(&platform), "from": lock, "to": api,
            "label": label, "technology": technology,
        }))
    })
}

/// `fleetFeaturesSeed`, module 6's fault: Fleet Management with three containers that are one
/// program, and no store.
pub(crate) fn fleet_features_seed() -> Solution {
    part(|plan| {
        let fleet = ensure_box(plan, BoxKey::FleetManagement)?;
        let technician = ensure_box(plan, BoxKey::FleetTechnician)?;
        let Some(fleet) = fleet else {
            return Ok(());
        };
        let view = inside(&fleet);
        let example = example();
        let mut made = Vec::new();
        for of in &example.fleet_features {
            let is = ("container", of.name.as_str());
            made.push(seed_box(
                plan,
                &view,
                is,
                of.at,
                details_of(of),
                Some(&fleet),
            )?);
        }
        let feature = |at: usize| made.get(at).and_then(Option::as_deref);
        let (repairs, moves, parts) = (feature(0), feature(1), feature(2));
        let technician = technician.as_deref();
        let web = Some("HTTPS");
        seed_line(plan, &view, technician, repairs, &example.repairs_line, web)?;
        seed_line(plan, &view, technician, moves, "Plans moves with", web)?;
        let says = "Keeps parts for a repair with";
        seed_line(plan, &view, repairs, parts, says, Some("Go function call"))?;
        Ok(())
    })
}

/// `messageBusSeed`, module 12's fault: Telemetry API and Telemetry Store inside Ride Platform,
/// and a hub box between everybody.
pub(crate) fn message_bus_seed() -> Solution {
    part(|plan| {
        let platform = ensure_box(plan, BoxKey::RidePlatform)?;
        let lock = ensure_box(plan, BoxKey::SmartLock)?;
        let ride_api = ensure_box(plan, BoxKey::RideApi)?;
        let Some(platform) = platform else {
            return Ok(());
        };
        let view = inside(&platform);
        let example = example();
        let mut made = |of: &Faulty| {
            let is = ("container", of.name.as_str());
            seed_box(plan, &view, is, of.at, details_of(of), Some(&platform))
        };
        let bus = made(&example.telemetry_seed.bus)?;
        let api = made(&example.telemetry_seed.api)?;
        let store = made(&example.telemetry_seed.store)?;
        let [lock, bus, api, ride_api, store] =
            [&lock, &bus, &api, &ride_api, &store].map(Option::as_deref);
        let (mqtt, sql) = (Some("MQTT"), Some("SQL"));
        seed_line(
            plan,
            &view,
            lock,
            bus,
            "Sends battery and position to",
            mqtt,
        )?;
        seed_line(plan, &view, bus, api, "Pushes readings to", mqtt)?;
        seed_line(
            plan,
            &view,
            bus,
            ride_api,
            "Pushes low battery alerts to",
            mqtt,
        )?;
        seed_line(plan, &view, api, store, "Keeps readings in", sql)?;
        Ok(())
    })
}

/// Where Scooter Share stands on the Overview: a row under Bike Share's vendors.
const SCOOTER_ROW: f64 = 1640.0;

/// `scooterSeed`, module 15's fault: Scooter Share's platform, its user and card gateway, and its
/// containers.
pub(crate) fn scooter_seed() -> Solution {
    part(|plan| {
        let on = |x: f64| Point { x, y: SCOOTER_ROW };
        let root = ROOT_VIEW_ID;
        let user = seed_box(plan, root, ("person", "User"), on(380.0), json!({}), None)?;
        let system = ("softwareSystem", "Scooter Platform");
        let platform = seed_box(plan, root, system, on(720.0), json!({}), None)?;
        let takes = json!({ "description": "Takes card payments for shops and apps." });
        let system = ("softwareSystem", "Card Gateway");
        let gateway = seed_box(plan, root, system, on(1060.0), takes, None)?;
        let Some(platform) = platform else {
            return Ok(());
        };
        let framed = find_view(&plan.state, root)
            .and_then(|v| v.groups.as_ref())
            .is_some_and(|groups| groups.iter().any(|g| g.name == "Scooter Share"));
        if !framed {
            plan.act(json!({
                "type": "cardsGrouped", "view": root, "objects": [platform],
                "name": "Scooter Share", "what": "Organisation",
            }))?;
        }
        let view = inside(&platform);
        let mut made = |kind: &str, name: &str, place: Point, details: Value| {
            seed_box(plan, &view, (kind, name), place, details, Some(&platform))
        };
        let app = made(
            "container",
            "Scooter App",
            at(1.0, 0.0),
            json!({ "technology": "React Native", "description": "Finds a scooter near the rider and unlocks it." }),
        )?;
        let backend = made(
            "container",
            "Backend",
            at(1.0, 1.0),
            json!({ "description": "Rents scooters out and takes the payments." }),
        )?;
        let fleet = made(
            "container",
            "Fleet Service",
            at(2.0, 1.0),
            json!({ "technology": "Java 17.0.9, Spring Boot 3.2.1", "description": "Knows where every scooter is and which ones are charged." }),
        )?;
        let weather = made(
            "container",
            "Weather Feed",
            at(0.0, 1.0),
            json!({ "technology": "HTTPS/JSON", "description": "Forecasts from the national weather office." }),
        )?;
        let database = made(
            "container",
            "Database",
            at(0.0, 2.0),
            json!({ "technology": "PostgreSQL", "description": "Riders, scooters and rides.", "shape": "cylinder" }),
        )?;
        let repository = made(
            "container",
            "Ride Repository",
            at(1.0, 2.0),
            json!({ "technology": "Java class", "description": "Loads and saves rides." }),
        )?;
        let queue = made(
            "box",
            "Queue",
            at(2.0, 2.0),
            json!({ "description": "Moves of scooters, for the night crew." }),
        )?;
        // The two from outside, above and under the frame, out of the way of the lines inside it.
        let outside = [
            (
                &user,
                Point {
                    x: 380.0,
                    y: -200.0,
                },
            ),
            (&gateway, Point { x: 40.0, y: 900.0 }),
        ];
        for (id, place) in outside {
            if let Some(id) = id
                && !shown_on(&plan.state, &view, id)?
            {
                put(plan, &view, id, Some(place))?;
            }
        }
        let mut line = |from: &Option<String>, to: &Option<String>, label, technology| {
            let (from, to) = (from.as_deref(), to.as_deref());
            seed_line(plan, &view, from, to, label, technology)
        };
        let web = Some("HTTPS/JSON");
        line(&user, &app, "", None)?;
        line(&app, &backend, "uses", Some("HTTPS"))?;
        line(&backend, &database, "Reads and writes rides in", None)?;
        line(
            &backend,
            &fleet,
            "Asks for charged scooters at",
            Some("gRPC"),
        )?;
        line(&backend, &gateway, "Charges riders through", web)?;
        line(
            &backend,
            &repository,
            "Saves rides with",
            Some("Java method call"),
        )?;
        line(&backend, &weather, "Gets the forecast from", web)?;
        let red = line(&fleet, &queue, "Publishes scooter moves to", Some("AMQP"))?;
        if let Some(red) = red {
            let mut lines = plan.state.model.connections.iter();
            let now = lines.find(|c| c.id == red);
            if now.and_then(|c| c.colour.as_deref()) != Some("red") {
                plan.act(json!({
                    "type": "connectionColoured", "connection": red, "colour": "red",
                }))?;
            }
        }
        if let Some(fleet) = fleet {
            let now = find_view(&plan.state, &view)
                .and_then(|v| v.sizes.as_ref())
                .and_then(|sizes| sizes.get(&fleet));
            if now.is_none_or(|now| now.width != 300.0 || now.height != 170.0) {
                plan.act(json!({
                    "type": "cardResized", "view": view, "object": fleet,
                    "size": { "width": 300, "height": 170 },
                }))?;
            }
        }
        Ok(())
    })
}
