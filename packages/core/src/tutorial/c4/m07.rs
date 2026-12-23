//! Module 7 of the C4 course, the components of the Ride API (`modules/m07.ts`).

use std::collections::HashSet;

use serde_json::json;

use super::bike_share::{box_id, ensure_boxes, ensure_line, ensure_lines, example, inside};
use super::example::{BoxKey, LineKey};
use super::lesson::{in_turn, name_of, part, parts_of, role, words_lacking};
use super::m01::speaks;
use super::m05::ride_api;
use crate::boxes::object;
use crate::model::{Connection, Workspace};
use crate::tutorial::checks::{looking, no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{ObjectMatch, find_object};
use crate::tutorial::plan::{Solution, line_between, said};

/// A component of the Ride API, by its role and the other names that are right for it.
fn component(key: BoxKey) -> ObjectMatch {
    let names: &[&str] = match key {
        BoxKey::RideHandlers => &[
            "Handlers",
            "HTTP Handlers",
            "API Handlers",
            "Ride Controller",
            "Controllers",
        ],
        BoxKey::UnlockService => &["Unlocking", "Unlocker", "Unlock"],
        BoxKey::Accounts => &["Account Service", "Rider Accounts", "Accounts Service"],
        BoxKey::Pricing => &["Pricing Service", "Prices", "Price Calculator"],
        BoxKey::PaymentAdapter => &[
            "Payments Adapter",
            "Payment Client",
            "Payment Gateway Adapter",
            "Payments",
        ],
        BoxKey::Notifier => &[
            "Notification Adapter",
            "Notifications",
            "Notification Service",
        ],
        BoxKey::AuditLog => &["Audit", "Audit Trail", "Audit Logger"],
        _ => &[],
    };
    role(key, names)
}

fn missing(of: &ObjectMatch) -> String {
    let name = of.name().unwrap_or_default();
    format!("There is no component {name} in the Ride API yet")
}

/// `components`: the components of the boxes asked for, each with its words; why not.
fn components(ws: &Workspace, keys: &[BoxKey]) -> Option<String> {
    keys.iter().find_map(|key| {
        let wanted = component(*key);
        find_object(ws, &wanted).map_or_else(|| Some(missing(&wanted)), words_lacking)
    })
}

/// `calls`: a labelled line from one component to another; why not.
fn calls(ws: &Workspace, from: BoxKey, to: BoxKey) -> Option<String> {
    let (from, to) = (component(from), component(to));
    let Some(a) = find_object(ws, &from) else {
        return Some(missing(&from));
    };
    let Some(b) = find_object(ws, &to) else {
        return Some(missing(&to));
    };
    let (start, end) = (&a.name, &b.name);
    match line_between(ws, &a.id, &b.id) {
        None => Some(format!("There is no line from {start} to {end} yet")),
        Some(line) if speaks(line.label.as_ref()) => None,
        Some(_) => Some(format!(
            "The line from {start} to {end} does not say what it is for yet"
        )),
    }
}

/// `protocolsInside`: the lines between two components of one container that say a technology.
fn protocols_inside(ws: &Workspace) -> Vec<&Connection> {
    let inside_one = |c: &Connection| {
        let (Some(a), Some(b)) = (object(ws, &c.from), object(ws, &c.to)) else {
            return false;
        };
        a.kind == "component" && b.kind == "component" && a.parent == b.parent
    };
    let lines = ws.model.connections.iter().map(|c| &**c);
    lines
        .filter(|c| said(c.technology.as_ref()) && inside_one(c))
        .collect()
}

/// The first line that says a protocol inside one program, in words.
fn protocol_inside(ws: &Workspace) -> Option<String> {
    let lines = protocols_inside(ws);
    let line = lines.first()?;
    Some(format!(
        "The line from {} to {} says {}",
        name_of(ws, Some(&line.from)),
        name_of(ws, Some(&line.to)),
        line.technology.as_deref().unwrap_or_default()
    ))
}

const NO_API: &str = "There is no container Ride API yet";

/// `outward`: every line of the Ride API on the container view goes on to one of its components,
/// with its protocol.
fn outward(ws: &Workspace) -> Option<String> {
    let Some(api) = find_object(ws, &ride_api()) else {
        return Some(NO_API.into());
    };
    let parts: HashSet<&str> = parts_of(ws, Some(&api.id))
        .into_iter()
        .filter(|o| o.kind == "component")
        .map(|o| o.id.as_str())
        .collect();
    if parts.is_empty() {
        return Some("The Ride API has no components yet".into());
    }
    let mut seen: HashSet<&str> = HashSet::new();
    for c in &ws.model.connections {
        let id = if c.from == api.id {
            c.to.as_str()
        } else if c.to == api.id {
            c.from.as_str()
        } else {
            continue;
        };
        if parts.contains(id) || !seen.insert(id) {
            continue;
        }
        let lines = ws.model.connections.iter();
        let lines: Vec<_> = lines
            .filter(|c| {
                (c.from == id && parts.contains(c.to.as_str()))
                    || (c.to == id && parts.contains(c.from.as_str()))
            })
            .collect();
        if lines.is_empty() {
            return Some(format!(
                "{} talks to the Ride API, but to none of its components yet",
                name_of(ws, Some(id))
            ));
        }
        if let Some(bare) = lines.iter().find(|c| !said(c.technology.as_ref())) {
            return Some(format!(
                "The line between {} and {} leaves the Ride API: give it its protocol",
                name_of(ws, Some(&bare.from)),
                name_of(ws, Some(&bare.to))
            ));
        }
    }
    None
}

/// `protocolsSeed`, the fault of the fix step: protocols on two lines inside the Ride API.
fn protocols_seed() -> Solution {
    part(|plan| {
        for (key, technology) in &example().protocols_inside {
            let id = ensure_line(plan, *key)?;
            let mut lines = plan.state.model.connections.iter();
            let line = lines.find(|c| Some(&c.id) == id.as_ref());
            if let Some(line) = line.filter(|c| c.technology.as_ref() != Some(technology)) {
                let change = json!({
                    "type": "connectionLabelled", "connection": line.id,
                    "label": line.label.as_deref().unwrap_or_default(), "technology": technology,
                });
                plan.act(change)?;
            }
        }
        Ok(())
    })
}

/// `plainCalls`: the calls inside one program with their technology taken off.
fn plain_calls() -> Solution {
    part(|plan| {
        let lines = protocols_inside(&plan.state);
        let changes: Vec<_> = lines
            .into_iter()
            .map(|line| {
                json!({
                    "type": "connectionLabelled", "connection": line.id,
                    "label": line.label.as_deref().unwrap_or_default(), "technology": "",
                })
            })
            .collect();
        for change in changes {
            plan.act(change)?;
        }
        Ok(())
    })
}

pub(super) fn steps() -> Vec<Written> {
    use BoxKey::*;
    vec![
        work("components-core")
            .check(
                "opened",
                looking(|look| match find_object(look.ws, &ride_api()) {
                    None => no(NO_API),
                    Some(api) if look.nav.view == inside(&api.id) => Ok(None),
                    Some(_) => no(
                        "The Ride API is not open yet: open it from its card on the container view",
                    ),
                }),
            )
            .check(
                "core",
                state(|ws| {
                    let wanted = [RideHandlers, UnlockService, Accounts, Pricing];
                    Ok(components(ws, &wanted))
                }),
            )
            .solve(part(|plan| {
                ensure_boxes(plan, &[RideHandlers, UnlockService, Accounts, Pricing])
            }))
            .nav(|ws| {
                let api = box_id(ws, RideApi).unwrap_or_default();
                Ok(Way::view(inside(&api)))
            }),
        work("components-adapters")
            .check(
                "adapters",
                state(|ws| Ok(components(ws, &[PaymentAdapter, Notifier, AuditLog]))),
            )
            .check(
                "in-process",
                state(|ws| {
                    let on = [UnlockService, Accounts, Pricing, PaymentAdapter, Notifier];
                    let recorded = [UnlockService, Accounts, PaymentAdapter];
                    let hands = on.into_iter().map(|to| (RideHandlers, to));
                    let records = recorded.into_iter().map(|from| (from, AuditLog));
                    let lacks = hands
                        .chain(records)
                        .find_map(|(from, to)| calls(ws, from, to));
                    Ok(lacks.or_else(|| {
                        let says = protocol_inside(ws)?;
                        Some(format!(
                            "{says}: a call inside one program takes no technology, so empty it"
                        ))
                    }))
                }),
            )
            .solve(in_turn([
                part(|plan| {
                    let keys = [
                        LineKey::HandlersUnlock,
                        LineKey::HandlersAccounts,
                        LineKey::HandlersPrice,
                        LineKey::HandlersPay,
                        LineKey::HandlersNotify,
                        LineKey::UnlockAudits,
                        LineKey::AccountsAudit,
                        LineKey::PaymentsAudit,
                    ];
                    ensure_lines(plan, &keys)
                }),
                plain_calls(),
            ])),
        work("components-outward")
            .check("outward", state(|ws| Ok(outward(ws))))
            .solve(part(|plan| {
                let keys = [
                    LineKey::AppCallsHandlers,
                    LineKey::ConsoleCallsHandlers,
                    LineKey::PlannerReadsHandlers,
                    LineKey::HandlersArchive,
                    LineKey::UnlockPublishes,
                    LineKey::UnlockStores,
                    LineKey::AccountsRead,
                    LineKey::PricingReads,
                    LineKey::AdapterCharges,
                    LineKey::NotifierSends,
                ];
                ensure_lines(plan, &keys)
            })),
        work("components-protocols")
            .seed(protocols_seed())
            .check(
                "no-protocol-inside",
                state(|ws| {
                    let says = protocol_inside(ws);
                    Ok(says.map(|says| format!("{says}, but it is a call inside one process")))
                }),
            )
            .solve(plain_calls()),
    ]
}
