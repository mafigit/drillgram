//! Module 10 of the C4 course, where it runs (`modules/m10.ts`): one deployment view per
//! environment, nodes inside nodes, infrastructure nodes, instances, a count, an outside system
//! placed whole, a device the key explains, and the decision behind the lock simulator.

use serde_json::json;

use super::bike_share::{
    as_device, at, box_id, deploy, ensure_box, ensure_boxes, ensure_decision, ensure_line,
    ensure_lines, ensure_named_view, example, spec,
};
use super::example::{BoxKey, DecisionKey, LineKey};
use super::lesson::part;
use super::m05::technology_of;
use crate::boxes::{ancestors, is_deployment_node, is_infrastructure_node, object};
use crate::event::Applied;
use crate::model::{ModelObject, ROOT_VIEW_ID, View, Workspace};
use crate::opened::Deployments;
use crate::tutorial::checks::{Test, no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{holds, same_name};
use crate::tutorial::plan::said;

/// `DEVELOPMENT_NAMES` and `LIVE_NAMES`: what an environment's view may be called, loosely, its
/// own name first.
#[derive(Clone, Copy)]
pub(super) enum Environment {
    Development,
    Live,
}

impl Environment {
    fn name(self) -> String {
        match self {
            Environment::Development => example().development.clone(),
            Environment::Live => example().live.clone(),
        }
    }

    /// `environmentView`: the added view of the Overview for an environment, by any of its names.
    pub(super) fn view(self, ws: &Workspace) -> Option<&View> {
        let others: &[&str] = match self {
            Environment::Development => &["Dev", "Local", "Local development"],
            Environment::Live => &["Production", "Prod"],
        };
        let own = self.name();
        ws.views.iter().map(|v| &**v).find(|v| {
            v.scope.is_none()
                && v.flow.is_none()
                && v.context.is_none()
                && v.interaction.is_none()
                && v.name
                    .as_ref()
                    .is_some_and(|name| same_name(name, &[&own]) || same_name(name, others))
        })
    }

    /// Where "Do it for me" goes: to the environment's view, else to the Overview.
    fn way(self, ws: &Workspace) -> Applied<Way> {
        let view = self.view(ws);
        Ok(Way::view(view.map_or(ROOT_VIEW_ID, |view| &view.id)))
    }

    /// `inEnvironment`: a check of an environment's view, or why there is none.
    fn check(self, test: impl Fn(&Workspace, &View) -> Option<String> + 'static) -> Test {
        state(move |ws| match self.view(ws) {
            Some(view) => Ok(test(ws, view)),
            None => no(format!(
                "There is no view \"{}\" on the Overview yet",
                self.name()
            )),
        })
    }
}

fn is_node(o: &ModelObject) -> bool {
    is_deployment_node(Some(o)) || is_infrastructure_node(Some(o))
}

/// `environmentOfNode`: the view of the environment a node belongs to: the added view its
/// outermost node stands on. None for a node on no environment's view.
fn environment_of_node<'w>(ws: &'w Workspace, node: &str) -> Option<&'w str> {
    let chain = ancestors(ws, Some(node));
    let top = chain.last().filter(|top| is_node(top))?;
    let mut views = ws.views.iter();
    let on = views.find(|v| {
        v.scope.is_none()
            && v.name.is_some()
            && v.flow.is_none()
            && v.positions.contains_key(&top.id)
    });
    on.map(|on| on.id.as_str())
}

/// `nodesOf`: the nodes of an environment, at any depth.
fn nodes_of<'w>(ws: &'w Workspace, view: &View) -> Vec<&'w ModelObject> {
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| is_node(o) && environment_of_node(ws, &o.id) == Some(&view.id))
        .collect()
}

/// `runsIn`: whether a container or system runs in an environment: deployed in one of its nodes.
fn runs_in(ws: &Workspace, all: &Deployments, id: &str, view: &View) -> bool {
    let mut nodes = all.nodes_of(id).iter();
    nodes.any(|node| environment_of_node(ws, node) == Some(&view.id))
}

/// `depthOf`: how many deployment nodes deep the deepest node of an environment stands.
fn depth_of(ws: &Workspace, view: &View) -> usize {
    let nodes = nodes_of(ws, view).into_iter();
    nodes
        .filter(|o| is_deployment_node(Some(o)))
        .map(|node| {
            let around = ancestors(ws, Some(&node.id));
            let nodes = around.iter().filter(|o| is_deployment_node(Some(o)));
            nodes.count()
        })
        .max()
        .unwrap_or(0)
}

/// `most`: the highest number a count of instances says: "2..6" is 6.
fn most(count: Option<&String>) -> f64 {
    let numbers = count.map(String::as_str).unwrap_or_default();
    numbers
        .split(|c: char| !c.is_ascii_digit())
        .filter_map(|said| said.parse().ok())
        .fold(0.0, f64::max)
}

/// The boxes of these that run in no node of an environment, in words; none when all do.
fn missing_in(
    ws: &Workspace,
    all: &Deployments,
    view: &View,
    keys: &[BoxKey],
    where_: &str,
) -> Option<String> {
    let names: Vec<String> = keys
        .iter()
        .filter_map(|key| {
            let id = box_id(ws, *key);
            if id.as_ref().is_some_and(|id| runs_in(ws, all, id, view)) {
                return None;
            }
            let there = id.and_then(|id| object(ws, &id));
            Some(there.map_or_else(|| spec(*key).name.clone(), |o| o.name.clone()))
        })
        .collect();
    let run = if names.len() == 1 { "runs" } else { "run" };
    (!names.is_empty()).then(|| format!("{} {run} in no node of {where_} yet", names.join(", ")))
}

/// `nodeLike`: the nodes of an environment by their name or their technology.
fn node_like<'w>(ws: &'w Workspace, view: &View, patterns: &[&str]) -> Vec<&'w ModelObject> {
    let mut nodes = nodes_of(ws, view);
    nodes.retain(|o| holds(&o.name, patterns) || holds(technology_of(o), patterns));
    nodes
}

const SIMULATOR: &[&str] = &["simulat", "fake lock", "mock lock"];
/// A node that passes messages on: the broker of an environment.
const BROKER: &[&str] = &["broker", "mqtt", "mosquitto"];

/// `simulatorWired`: why Development has no lock simulator the step asks for: a node somewhere in
/// its nodes that talks to the broker. A container in its place is said to be the wrong kind.
fn simulator_wired(ws: &Workspace, view: &View) -> Option<String> {
    let all = Deployments::of(ws);
    let boxes = ws.model.objects.iter().map(|o| &**o);
    let found: Vec<&ModelObject> = boxes
        .filter(|o| {
            holds(&o.name, SIMULATOR)
                && (environment_of_node(ws, &o.id) == Some(&view.id)
                    || runs_in(ws, &all, &o.id, view))
        })
        .collect();
    let Some(first) = found.first() else {
        return Some("Development has no lock simulator yet".into());
    };
    let Some(sim) = found.iter().find(|o| is_node(o)) else {
        let kind = if first.kind == "container" {
            "container"
        } else {
            "box of another kind"
        };
        return Some(format!(
            "{} is drawn as a {kind}: no release of Ride Platform ships it, so change its kind to an infrastructure node (Change kind… in the card's More actions)",
            first.name
        ));
    };
    let brokers = node_like(ws, view, BROKER);
    let is_broker = |id: &str| brokers.iter().any(|o| o.id == id);
    let mut lines = ws.model.connections.iter();
    let talks = lines
        .any(|c| (c.from == sim.id && is_broker(&c.to)) || (c.to == sim.id && is_broker(&c.from)));
    (!talks).then(|| {
        format!(
            "{} does not talk to the broker yet: connect them, saying what it does",
            sim.name
        )
    })
}

/// The containers each environment runs: the lock firmware only on bikes, so not in Development.
const RUNS_IN_DEVELOPMENT: &[BoxKey] = &[
    BoxKey::RideApi,
    BoxKey::LockGateway,
    BoxKey::RideStore,
    BoxKey::LockEvents,
    BoxKey::RiderApp,
    BoxKey::OpsConsole,
];
const RUNS_IN_LIVE: &[BoxKey] = &[
    BoxKey::RiderApp,
    BoxKey::OpsConsole,
    BoxKey::RideApi,
    BoxKey::LockGateway,
    BoxKey::RideStore,
    BoxKey::LockEvents,
    BoxKey::TripArchive,
    BoxKey::SmartLock,
];

/// Each container that runs in Development is placed, and neither the firmware nor the payments.
fn development_placed(ws: &Workspace, view: &View) -> Option<String> {
    let all = Deployments::of(ws);
    let missing = missing_in(ws, &all, view, RUNS_IN_DEVELOPMENT, "Development");
    if missing.is_some() {
        return missing;
    }
    let runs = |key| box_id(ws, key).is_some_and(|id| runs_in(ws, &all, &id, view));
    if runs(BoxKey::SmartLock) {
        return Some(
            "The Smart Lock firmware runs on bikes, and no bike is part of Development".into(),
        );
    }
    runs(BoxKey::PaymentProvider).then(|| {
        "Development books every test ride as paid: the Payment Provider runs nowhere there".into()
    })
}

/// DNS and the load balancer are infrastructure nodes that hold nothing.
fn live_infrastructure(ws: &Workspace, view: &View) -> Option<String> {
    let wanted: [(&str, &[&str]); 2] = [
        ("DNS", &["<dns>"]),
        ("load balancer", &["load ?balancer", "<lb>"]),
    ];
    for (what, patterns) in wanted {
        let found = node_like(ws, view, patterns);
        if found.is_empty() {
            return Some(format!("Live has no {what} yet"));
        }
        if let Some(wrong) = found.iter().find(|o| !is_infrastructure_node(Some(o))) {
            return Some(format!(
                "{} is a service you use, not a place you deploy to: make it an infrastructure node",
                wrong.name
            ));
        }
        let boxes = &ws.model.objects;
        let holds_one = |o: &ModelObject| boxes.iter().any(|b| b.parent.as_ref() == Some(&o.id));
        if let Some(holding) = found.iter().find(|o| holds_one(o)) {
            return Some(format!(
                "{} holds something; an infrastructure node holds nothing",
                holding.name
            ));
        }
    }
    None
}

/// Each container that runs in Live is placed, the firmware only on the bikes.
fn live_placed(ws: &Workspace, view: &View) -> Option<String> {
    let all = Deployments::of(ws);
    let missing = missing_in(ws, &all, view, RUNS_IN_LIVE, "Live");
    if missing.is_some() {
        return missing;
    }
    let provider = box_id(ws, BoxKey::PaymentProvider);
    let Some(provider) = provider.filter(|id| runs_in(ws, &all, id, view)) else {
        return Some("The Payment Provider runs in no node of Live yet".into());
    };
    // Its parts that run in a node of any environment: none when it is placed whole.
    let mut boxes = ws.model.objects.iter();
    let inside =
        boxes.find(|o| o.parent.as_ref() == Some(&provider) && !all.nodes_of(&o.id).is_empty());
    if let Some(inside) = inside {
        return Some(format!(
            "{} is a part of the Payment Provider: put the provider in whole, as one instance",
            inside.name
        ));
    }
    let lock = box_id(ws, BoxKey::SmartLock)?;
    let mut nodes = all.nodes_of(&lock).iter().filter_map(|id| object(ws, id));
    let elsewhere = nodes.find(|node| !holds(&node.name, &["bike", "lock"]))?;
    Some(format!(
        "The Smart Lock firmware runs on the bikes alone, not in {}",
        elsewhere.name
    ))
}

/// The bikes are drawn as a device, and the key says what that shape means.
fn bike_device(ws: &Workspace, view: &View) -> Option<String> {
    let bikes = node_like(ws, view, &["<bikes?>"]);
    let Some(bike) = bikes.iter().find(|o| is_deployment_node(Some(o))) else {
        return Some("Live has no node for the bikes yet".into());
    };
    if bike.shape.as_deref() != Some("device") {
        return Some(format!(
            "{} looks like every other node: give it the Device shape",
            bike.name
        ));
    }
    let entry = format!("shape:{}:device", bike.kind);
    let key = ws.key.as_ref();
    let means = said(key.and_then(|key| key.meanings.get(&entry)));
    (!means).then(|| "The key does not say yet what the Device shape means".into())
}

pub(super) fn steps() -> Vec<Written> {
    use BoxKey::*;
    use Environment::{Development, Live};
    vec![
        work("where-dev-nodes")
            .check("dev-view", Development.check(|_, _| None))
            .check(
                "dev-depth",
                Development.check(|ws, view| match depth_of(ws, view) {
                    0 => Some("Development has no deployment node yet".into()),
                    depth if depth < 3 => Some(format!(
                        "The nodes of Development stand {depth} deep; a server inside Docker inside the machine is three"
                    )),
                    _ => None,
                }),
            )
            .solve(part(|plan| {
                ensure_named_view(plan, &example().development)?;
                let nodes = [
                    DevWorkstation,
                    Docker,
                    TestPhone,
                    WorkshopTablet,
                    DevPostgres,
                    DevBroker,
                ];
                ensure_boxes(plan, &nodes)
            }))
            .nav(|ws| Development.way(ws)),
        work("where-dev-instances")
            .check("dev-placed", Development.check(development_placed))
            .solve(part(|plan| {
                deploy(plan, Docker, RideApi, Some(at(0.0, 0.0)))?;
                deploy(plan, Docker, LockGateway, Some(at(2.0, 0.0)))?;
                deploy(plan, DevPostgres, RideStore, None)?;
                deploy(plan, DevBroker, LockEvents, None)?;
                deploy(plan, TestPhone, RiderApp, None)?;
                deploy(plan, WorkshopTablet, OpsConsole, None)
            })),
        work("where-simulator")
            .check("simulator", Development.check(simulator_wired))
            .check(
                "simulator-decision",
                state(|ws| {
                    let is_sim =
                        |id: &String| object(ws, id).is_some_and(|o| holds(&o.name, SIMULATOR));
                    let mut decided = ws.decisions.iter().flatten();
                    let Some(decision) = decided.find(|d| d.boxes.iter().flatten().any(is_sim))
                    else {
                        return no("No decision is linked to the lock simulator yet");
                    };
                    if said(decision.context.as_ref()) && said(decision.decision.as_ref()) {
                        return Ok(None);
                    }
                    no(format!(
                        "\"{}\" says nothing yet of why or what was decided",
                        decision.title
                    ))
                }),
            )
            .solve(part(|plan| {
                let sim = ensure_box(plan, LockSimulator)?;
                ensure_line(plan, LineKey::SimulatorAnswers)?;
                ensure_decision(plan, DecisionKey::LockSimulator)?;
                // Recorded before the simulator was there, it is linked to nothing yet.
                let title = example().decisions.get(&DecisionKey::LockSimulator).cloned();
                let mut decided = plan.state.decisions.iter().flatten();
                let recorded =
                    decided.find(|d| title.as_ref().is_some_and(|said| d.title == said.title));
                if let (Some(sim), Some(recorded)) = (sim, recorded)
                    && !recorded.boxes.iter().flatten().any(|id| *id == sim)
                {
                    let number = recorded.number;
                    plan.act(json!({
                        "type": "decisionLinked", "number": number, "boxes": [sim],
                    }))?;
                }
                Ok(())
            }))
            .nav(|_| Ok(Way::panel("decisions"))),
        work("where-live-nodes")
            .check("live-view", Live.check(|_, _| None))
            .check("live-infrastructure", Live.check(live_infrastructure))
            .check(
                "live-count",
                Live.check(|ws, view| {
                    let nodes = nodes_of(ws, view);
                    let several = nodes.iter().any(|o| {
                        is_deployment_node(Some(o)) && most(o.instances.as_ref()) > 1.0
                    });
                    (!several).then(|| "No node of Live says it runs more than once".into())
                }),
            )
            .check(
                "live-depth",
                Live.check(|ws, view| {
                    let depth = depth_of(ws, view);
                    (depth < 3).then(|| {
                        format!(
                            "The nodes of Live stand {depth} deep; a pod inside a cluster inside the region is three"
                        )
                    })
                }),
            )
            .solve(part(|plan| {
                ensure_named_view(plan, &example().live)?;
                let nodes = [
                    RidersPhone,
                    CloudRegion,
                    Bike,
                    PaymentNetwork,
                    Dns,
                    LoadBalancer,
                    Cdn,
                    Kubernetes,
                    LivePostgres,
                    LiveBroker,
                    ObjectStorage,
                    RideApiPod,
                    LockGatewayPod,
                ];
                ensure_boxes(plan, &nodes)?;
                ensure_lines(plan, &[LineKey::DnsPoints, LineKey::BalancerForwards])
            }))
            .nav(|ws| Live.way(ws)),
        work("where-live-instances")
            .check("live-placed", Live.check(live_placed))
            .check("bike-device", Live.check(bike_device))
            .solve(part(|plan| {
                for (node, key) in [
                    (RidersPhone, RiderApp),
                    (Cdn, OpsConsole),
                    (RideApiPod, RideApi),
                    (LockGatewayPod, LockGateway),
                    (LivePostgres, RideStore),
                    (LiveBroker, LockEvents),
                    (ObjectStorage, TripArchive),
                    (Bike, SmartLock),
                    (PaymentNetwork, PaymentProvider),
                ] {
                    deploy(plan, node, key, None)?;
                }
                as_device(plan, Bike)?;
                let device = &example().device_node;
                let key = plan.state.key.as_ref();
                if said(key.and_then(|key| key.meanings.get(&device.entry))) {
                    return Ok(());
                }
                plan.act(json!({
                    "type": "keyMeaningSet", "entry": device.entry, "label": device.label,
                    "meaning": device.meaning,
                }))
            })),
    ]
}
