//! What the modules of the C4 course add to Bike Share's model (apps/web `tutorials/c4/parts.ts`):
//! its answer, as solutions. A module's steps take theirs from these, split as the steps need
//! them; the boxes and lines themselves are the example's.

use std::collections::HashSet;

use serde_json::json;

use super::bike_share::{
    box_id, ensure_box, ensure_boxes, ensure_decision, ensure_lines, example, inside, opened, put,
    show, shown_on, spec,
};
use super::example::{BoxKey, DecisionKey, LineKey};
use super::lesson::part;
use crate::boxes::{object, unported};
use crate::event::Applied;
use crate::model::{TagGroup, View, Workspace};
use crate::session::checks::parts::keys_in_order;
use crate::tutorial::matching::same_name;
use crate::tutorial::plan::Solution;

/// Module 3, the System Context: the people and the systems around Ride Platform, and its view.
pub(crate) fn system_context() -> Solution {
    use BoxKey::*;
    part(|plan| {
        ensure_boxes(
            plan,
            &[
                Rider,
                FleetTechnician,
                SupportAgent,
                RidePlatform,
                PaymentProvider,
                MapService,
                PushSms,
                JourneyPlanner,
            ],
        )?;
        ensure_lines(
            plan,
            &[
                LineKey::RiderRents,
                LineKey::TechnicianChecks,
                LineKey::AgentLooksUp,
                LineKey::PlatformCharges,
                LineKey::PlatformMaps,
                LineKey::PlatformNotifies,
                LineKey::PlannerReads,
            ],
        )?;
        if let Some(platform) = box_id(&plan.state, RidePlatform) {
            plan.act(json!({ "type": "contextViewAdded", "object": platform }))?;
        }
        Ok(())
    })
}

/// Module 7: the Ride API's components.
pub(crate) fn components() -> Solution {
    part(|plan| {
        ensure_boxes(
            plan,
            &[
                BoxKey::RideHandlers,
                BoxKey::Accounts,
                BoxKey::UnlockService,
                BoxKey::Pricing,
                BoxKey::PaymentAdapter,
                BoxKey::AuditLog,
                BoxKey::Notifier,
            ],
        )?;
        ensure_lines(
            plan,
            &[
                LineKey::HandlersUnlock,
                LineKey::HandlersAccounts,
                LineKey::HandlersPrice,
                LineKey::HandlersPay,
                LineKey::HandlersNotify,
                LineKey::UnlockAudits,
                LineKey::AccountsAudit,
                LineKey::PaymentsAudit,
                LineKey::AppCallsHandlers,
                LineKey::ConsoleCallsHandlers,
                LineKey::UnlockPublishes,
                LineKey::UnlockStores,
                LineKey::AccountsRead,
                LineKey::PricingReads,
                LineKey::AdapterCharges,
                LineKey::NotifierSends,
                LineKey::PlannerReadsHandlers,
                LineKey::HandlersArchive,
            ],
        )
    })
}

/// `personalDataGroup`: the tag group that says where personal data is kept, by its name loosely.
pub(crate) fn personal_data_group(ws: &Workspace) -> Option<&TagGroup> {
    let names = &example().personal_data_names;
    let mut groups = ws.tags.iter().flatten();
    groups.find(|g| same_name(&g.name, names))
}

/// `taggedIn`: whether a box has a tag of a group.
pub(crate) fn tagged_in(ws: &Workspace, id: &str, group: Option<&TagGroup>) -> bool {
    let tags = object(ws, id).and_then(|o| o.tags.as_ref());
    let (Some(tags), Some(group)) = (tags, group) else {
        return false;
    };
    group.tags.iter().any(|tag| tags.contains(&tag.id))
}

/// `payingView`: the payments squad's view of the Ride API, by its name loosely.
pub(crate) fn paying_view(ws: &Workspace) -> Option<&View> {
    let api = box_id(ws, BoxKey::RideApi)?;
    let names = &example().paying_names;
    ws.views.iter().map(|v| &**v).find(|v| {
        v.scope.as_ref() == Some(&api)
            && v.flow.is_none()
            && v.interaction.is_none()
            && v.name.as_ref().is_some_and(|name| same_name(name, names))
    })
}

/// `hangingOn`: the cards on a view inside a box that reach only its frame now: a part of the box
/// has a line to them, but none of the parts on this view.
pub(crate) fn hanging_on(ws: &Workspace, view: &str, scope: &str) -> Applied<Vec<String>> {
    let Some(view) = opened(ws, view)? else {
        return Ok(Vec::new());
    };
    let objects = ws.model.objects.iter();
    let parts: HashSet<&str> = objects
        .filter(|o| o.parent.as_deref() == Some(scope))
        .map(|o| o.id.as_str())
        .collect();
    // An end as the view shows it: itself, or the box it stands in that has a card here.
    let shown_as = |id: &str| {
        let mut at = id.to_string();
        while !view.positions.contains_key(&at) {
            at = object(ws, &at)?.parent.clone()?;
        }
        Some(at)
    };
    let mut hanging = Vec::new();
    for card in keys_in_order(&view.positions) {
        if parts.contains(card) || card == scope {
            continue;
        }
        let lines = ws.model.connections.iter();
        let reaching: Vec<&str> = lines
            .filter_map(|c| {
                if parts.contains(c.from.as_str()) && shown_as(&c.to).as_deref() == Some(card) {
                    Some(c.from.as_str())
                } else if parts.contains(c.to.as_str())
                    && shown_as(&c.from).as_deref() == Some(card)
                {
                    Some(c.to.as_str())
                } else {
                    None
                }
            })
            .collect();
        if !reaching.is_empty() && !reaching.iter().any(|p| view.positions.contains_key(*p)) {
            hanging.push(card.to_string());
        }
    }
    Ok(hanging)
}

/// Module 14: where riders' personal data is kept, as tags of a group of its own (a perspective).
pub(crate) fn personal_data() -> Solution {
    part(|plan| {
        let personal = &example().personal_data;
        for key in &personal.boxes {
            let id = ensure_box(plan, *key)?;
            let group = personal_data_group(&plan.state);
            if let Some(id) = id
                && !tagged_in(&plan.state, &id, group)
            {
                let group = group.map_or(&personal.group, |g| &g.name).clone();
                plan.act(json!({
                    "type": "objectTagged", "object": id, "group": group, "tag": personal.tag,
                }))?;
            }
        }
        Ok(())
    })
}

/// Module 14: the payments squad's view of the Ride API, a copy of its first with Unlock Service
/// left off, and what only it reached there.
pub(crate) fn paying() -> Solution {
    part(|plan| {
        let Some(api) = ensure_box(plan, BoxKey::RideApi)? else {
            return Ok(());
        };
        let example = example();
        if paying_view(&plan.state).is_none() {
            let name = example.paying_names.first();
            plan.act(json!({
                "type": "viewAdded", "view": inside(&api), "name": name, "copy": true,
            }))?;
        }
        let view = paying_view(&plan.state)
            .map(|v| v.id.clone())
            .ok_or_else(|| unported("a view that could not be made"))?;
        for key in &example.paying_parts {
            show(plan, &view, *key, spec(*key).at)?;
        }
        // Unlock Service is named in the view's note: a view built from empty shows it first, to
        // leave it off.
        if let Some(unlock) = ensure_box(plan, BoxKey::UnlockService)? {
            let noted = opened(&plan.state, &view)?
                .and_then(|v| v.left_off)
                .is_some_and(|off| off.contains(&unlock));
            if !noted {
                if !shown_on(&plan.state, &view, &unlock)? {
                    put(plan, &view, &unlock, Some(spec(BoxKey::UnlockService).at))?;
                }
                plan.act(json!({ "type": "cardsLeftOff", "view": view, "objects": [unlock] }))?;
            }
        }
        let hanging = hanging_on(&plan.state, &view, &api)?;
        if !hanging.is_empty() {
            plan.act(json!({ "type": "cardsLeftOff", "view": view, "objects": hanging }))?;
        }
        Ok(())
    })
}

/// Module 14: why the locks get their commands pushed, as a decision record linked to the Lock
/// Gateway.
pub(crate) fn push_decision() -> Solution {
    part(|plan| {
        if let Some(gateway) = box_id(&plan.state, BoxKey::LockGateway) {
            let mut decided = plan.state.decisions.iter().flatten();
            if decided.any(|d| d.boxes.iter().flatten().any(|id| *id == gateway)) {
                return Ok(());
            }
        }
        ensure_decision(plan, DecisionKey::LockPush)
    })
}
