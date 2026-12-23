//! Views inside a box (`scope`): what a box's frame holds, what is deployed in a deployment node
//! (J83, J91), the neighbours a view puts around the frame (`withNeighbours`), the boundary of the
//! box around the opened one (J96), System Context views (J95) and the frames an opened view keeps
//! clear, as `packages/model/src/diagram/workspace.ts` has them.
//!
//! UML and SysML are kept out before this module is asked (`plain` in events.rs): no ports stand on
//! a frame, no pin, no notation of a view inside a box.

use std::cell::RefCell;

use crate::boxes::{
    CARD, all_inside, ancestors, card_size, first_free, grid_slot, is_attached, is_deployment_node,
    is_free, is_infrastructure_node, is_placed, object, place, replace_view, without_cards,
};
#[cfg(feature = "canvas")]
use crate::clearance::{KeptClear, at_of};
use crate::event::Applied;
use crate::frames::{Rect, card_box, clear_of, sticky_notes};
use crate::model::{ModelObject, Point, View, Workspace};
use crate::quick::{HashMap, HashSet};

/// Room the frame of an opened box takes around its cards, and the gap to a card outside it.
pub const FRAME_SIDE: f64 = 40.0;
pub const FRAME_TOP: f64 = 72.0;
pub const FRAME_BOTTOM: f64 = 40.0;
pub const FRAME_GAP: f64 = 60.0;
/// From one card around an opened box to the next in its row.
const NEIGHBOUR_STEP: f64 = 320.0;
/// The fewest cards a row around an opened box holds before it wraps.
const NEIGHBOURS_A_ROW: f64 = 3.0;
/// Room the boundary of the box around takes beyond the frame and the cards it holds.
pub(crate) const ENCLOSING_SIDE: f64 = 24.0;
pub(crate) const ENCLOSING_TOP: f64 = 52.0;
pub(crate) const ENCLOSING_BOTTOM: f64 = 24.0;
/// The kinds whose boundary is drawn around the view of a box inside them unless switched off.
const ENCLOSING_KINDS: &[&str] = &["softwareSystem", "container", "component"];
/// Where the box of a System Context view stands the first time.
const CONTEXT_MIDDLE: Point = Point { x: 680.0, y: 260.0 };

/// A workspace with one view in place of the one of its id (`{ ...ws, views: replaceView(ws, view) }`).
pub fn with_view(ws: &Workspace, view: &View) -> Workspace {
    let mut out = ws.clone();
    replace_view(&mut out, view.clone());
    out
}

/// The view that looks inside an object, if it was opened before: its first view (`findViewInside`).
pub fn find_view_inside<'w>(ws: &'w Workspace, id: &str) -> Option<&'w View> {
    crate::work::did(ws.views.len());
    ws.views
        .iter()
        .map(|v| &**v)
        .find(|v| v.scope.as_deref() == Some(id) && v.name.is_none())
}

/// Whether an object is somewhere inside the object a view is about, at any depth (`isWithin`).
pub fn is_within(ws: &Workspace, view: &View, id: &str) -> bool {
    let Some(scope) = &view.scope else {
        return false;
    };
    ancestors(ws, Some(id))
        .iter()
        .skip(1)
        .any(|above| &above.id == scope)
}

/// What is deployed in a deployment node: containers and software systems (UML's artifacts are kept out).
fn is_deployable(object: Option<&ModelObject>) -> bool {
    object.is_some_and(|o| {
        o.kind == "container"
            || o.kind == "softwareSystem"
            || crate::uml::metaclass(o.uml.as_ref()) == Some("Artifact")
    })
}

/// Whether an object is deployed in a deployment node (`deployedIn`).
pub fn deployed_in(ws: &Workspace, node_id: &str, id: &str) -> bool {
    if !is_deployment_node(object(ws, node_id)) {
        return false;
    }
    let Some(inside) = find_view_inside(ws, node_id) else {
        return false;
    };
    if !is_placed(inside, id)
        || !inside
            .deployed
            .as_ref()
            .is_some_and(|d| d.iter().any(|x| x == id))
    {
        return false;
    }
    is_deployable(object(ws, id)) && !ancestors(ws, Some(id)).iter().any(|a| a.id == node_id)
}

/// Whether placing an object on a view deploys it (`deploys`).
pub fn deploys(ws: &Workspace, view: &View, id: &str) -> bool {
    let Some(scope) = &view.scope else {
        return false;
    };
    is_deployment_node(object(ws, scope))
        && view.name.is_none()
        && is_deployable(object(ws, id))
        && !ancestors(ws, Some(id)).iter().any(|a| &a.id == scope)
}

/// Where everything of a workspace is deployed (`deployments`), worked out once per question.
pub struct Deployments<'w> {
    ws: &'w Workspace,
    /// The deployment nodes each object is deployed in, in the model's order of the nodes.
    nodes_of: HashMap<String, Vec<String>>,
    environments: RefCell<HashMap<String, String>>,
}

impl<'w> Deployments<'w> {
    pub fn of(ws: &'w Workspace) -> Self {
        let mut nodes_of: HashMap<String, Vec<String>> = HashMap::default();
        for node in &ws.model.objects {
            if !is_deployment_node(Some(node)) {
                continue;
            }
            let Some(inside) = find_view_inside(ws, &node.id) else {
                continue;
            };
            for id in inside.deployed.iter().flatten() {
                if deployed_in(ws, &node.id, id) {
                    nodes_of
                        .entry(id.clone())
                        .or_default()
                        .push(node.id.clone());
                }
            }
        }
        Deployments {
            ws,
            nodes_of,
            environments: RefCell::new(HashMap::default()),
        }
    }

    /// The deployment nodes an object is deployed in (`deploymentsOf`), in the model's order of
    /// the nodes; empty for what is deployed nowhere.
    pub fn nodes_of(&self, object: &str) -> &[String] {
        self.nodes_of.get(object).map_or(&[], Vec::as_slice)
    }

    /// The environment a deployment node belongs to (`environmentOf`).
    pub fn environment(&self, node: &str) -> String {
        if let Some(found) = self.environments.borrow().get(node) {
            return found.clone();
        }
        let found = environment_of(self.ws, node);
        self.environments
            .borrow_mut()
            .insert(node.to_string(), found.clone());
        found
    }

    /// The environment of a deployment node or of what stands in one (`environmentOfObject`).
    pub(crate) fn environment_of_object(&self, id: Option<&str>) -> Option<String> {
        let node = ancestors(self.ws, id)
            .into_iter()
            .find(|o| is_deployment_node(Some(o)))?;
        Some(self.environment(&node.id))
    }

    /// The instances an object runs as (`instancesOf`): the nodes the nearest of it and the boxes
    /// it stands in that is deployed anywhere is deployed in.
    pub(crate) fn instances_of(&self, id: &str) -> Option<(&'w ModelObject, &[String])> {
        for object in ancestors(self.ws, Some(id)) {
            if let Some(nodes) = self.nodes_of.get(&object.id)
                && !nodes.is_empty()
            {
                return Some((object, nodes));
            }
        }
        None
    }
}

/// The deployment environment of a deployment node (`environmentOf`, J91).
fn environment_of(ws: &Workspace, node: &str) -> String {
    let mut top: Option<&ModelObject> = None;
    for object in ancestors(ws, Some(node)) {
        if !is_deployment_node(Some(object)) {
            break;
        }
        top = Some(object);
    }
    let Some(top) = top else {
        return format!("node:{node}");
    };
    let drawn_on: Vec<&View> = ws
        .views
        .iter()
        .map(|v| &**v)
        .filter(|v| {
            v.flow.is_none()
                && is_placed(v, &top.id)
                && !ancestors(ws, v.scope.as_deref())
                    .iter()
                    .any(|o| is_deployment_node(Some(o)))
        })
        .collect();
    let view = drawn_on
        .iter()
        .find(|v| v.name.is_some())
        .or(drawn_on.first());
    match view {
        Some(v) => format!("view:{}", v.id),
        None => format!("node:{}", top.id),
    }
}

/// Whether the frame of the box a view is inside holds a card (`holds`).
pub fn holds(ws: &Workspace, view: &View, id: &str) -> bool {
    let Some(scope) = &view.scope else {
        return false;
    };
    is_within(ws, view, id) || deployed_in(ws, scope, id)
}

/// Whether a connection's end may be drawn at a card that holds it (`reachesCard`).
pub fn reaches_card(ws: &Workspace, end: &str, card: &str) -> bool {
    let chain = ancestors(ws, Some(end));
    for (index, object) in chain.iter().enumerate() {
        if object.id == card {
            return true;
        }
        if is_infrastructure_node(Some(object))
            && !is_deployment_node(chain.get(index + 1).copied())
        {
            return false;
        }
    }
    true
}

/// Whether a view may show an object (`canShow`): on the view inside an object never that object
/// nor what it is inside.
pub fn can_show(ws: &Workspace, view: &View, id: &str) -> bool {
    match &view.scope {
        None => true,
        Some(scope) => !ancestors(ws, Some(scope)).iter().any(|a| a.id == id),
    }
}

/// The card that stands for an object outside the box a view is inside (`outsideCard`).
fn outside_card(ws: &Workspace, view: &View, chain: &[&ModelObject]) -> Option<String> {
    let scope = view.scope.as_deref()?;
    let around: HashSet<&str> = ancestors(ws, Some(scope))
        .iter()
        .map(|o| o.id.as_str())
        .collect();
    let shared = chain.iter().position(|o| around.contains(o.id.as_str()));
    if shared == Some(0) || chain.iter().any(|o| o.id == scope) {
        return None;
    }
    match shared {
        None => chain.last().map(|o| o.id.clone()),
        Some(index) => chain.get(index - 1).map(|o| o.id.clone()),
    }
}

/// An object and the boxes it stands in, nearest first, as the diagram inside a box sees it (`chainsFor`).
fn chains_for<'w>(
    ws: &'w Workspace,
    deployments: &Deployments<'w>,
    view: &View,
    id: &str,
) -> Vec<Vec<&'w ModelObject>> {
    let own = ancestors(ws, Some(id));
    let scope = view.scope.as_deref();
    if !is_deployment_node(scope.and_then(|s| object(ws, s))) {
        return vec![own];
    }
    let Some((_, nodes)) = deployments.instances_of(id) else {
        return vec![own];
    };
    let Some(first) = own.first().copied() else {
        return vec![own];
    };
    let within = deployments.environment_of_object(scope);
    nodes
        .iter()
        .filter(|node| Some(deployments.environment(node)) == within)
        .map(|node| {
            let mut chain = vec![first];
            chain.extend(ancestors(ws, Some(node)));
            chain
        })
        .collect()
}

/// `withNeighbours`: the view inside an object with what that object and its parts are connected
/// to around its frame, each as the card that stands for it there. `None`: nothing changes.
pub fn with_neighbours(ws: &Workspace, view: &View) -> Applied<Option<View>> {
    let Some(scope) = view.scope.as_deref() else {
        return Ok(None);
    };
    let deployments = Deployments::of(ws);
    // Inside a deployment node also what is deployed in it or in a node inside it (J83).
    let deployment = is_deployment_node(object(ws, scope));
    let is_in = |chain: &[&ModelObject]| chain.iter().any(|o| o.id == scope);
    let within = if deployment || object(ws, scope).is_none() {
        HashSet::default()
    } else {
        all_inside(ws, [scope.to_string()])
    };
    let inside = |id: &str| {
        if !deployment {
            return within.contains(id);
        }
        chains_for(ws, &deployments, view, id)
            .iter()
            .any(|c| is_in(c))
    };
    let mut above: Vec<String> = Vec::new();
    let mut below: Vec<String> = Vec::new();
    let mut wanted: HashSet<String> = HashSet::default();
    // The card that stands for an end inside the box: the end, or a box of it that is placed; the box itself.
    let own_card = |id: &str| -> String {
        chains_for(ws, &deployments, view, id)
            .iter()
            .find(|c| is_in(c))
            .and_then(|c| c.iter().find(|o| o.id == scope || is_placed(view, &o.id)))
            .map_or_else(|| scope.to_string(), |o| o.id.clone())
    };
    for connection in &ws.model.connections {
        let (end, other, to_above) = if inside(&connection.to) {
            (&connection.to, &connection.from, true)
        } else if inside(&connection.from) {
            (&connection.from, &connection.to, false)
        } else {
            continue;
        };
        // On a node's diagram a box made of parts that is deployed nowhere itself brings no neighbour.
        if deployment
            && ws
                .model
                .objects
                .iter()
                .any(|o| o.parent.as_deref() == Some(other.as_str()))
            && deployments.instances_of(other).is_none()
        {
            continue;
        }
        // An infrastructure node inside the box that is not on this view brings nothing (J82).
        if !reaches_card(ws, end, &own_card(end)) {
            continue;
        }
        for chain in chains_for(ws, &deployments, view, other) {
            if is_in(&chain) {
                continue;
            }
            let Some(shown) = outside_card(ws, view, &chain) else {
                continue;
            };
            let up_to_index = chain
                .iter()
                .position(|o| o.id == shown)
                .map_or(0, |i| i + 1);
            let up_to = &chain[..up_to_index];
            let skip = if deployment {
                !reaches_card(ws, other, &shown)
            } else {
                up_to
                    .iter()
                    .any(|o| is_infrastructure_node(Some(o)) || is_deployment_node(Some(o)))
            };
            if skip {
                continue;
            }
            // A port stands for nothing (none come up here: UML is kept out).
            // A port stands for nothing: it is on its box, the card that stands there (J109).
            let standing = up_to
                .iter()
                .find(|o| is_placed(view, &o.id) && !crate::uml::is_port(Some(o)));
            // A card the view leaves off it never brings again (J94).
            if standing.is_none() && view.left_off.as_ref().is_some_and(|l| l.contains(&shown)) {
                continue;
            }
            wanted.insert(standing.map_or_else(|| shown.clone(), |o| o.id.clone()));
            if standing.is_some() {
                continue;
            }
            if !above.contains(&shown) && !below.contains(&shown) {
                if to_above {
                    above.push(shown);
                } else {
                    below.push(shown);
                }
            }
        }
    }
    // What the view put there itself and nothing brings any more goes (a card put there by hand stays).
    let stale: HashSet<String> = view
        .around
        .iter()
        .flatten()
        .filter(|id| !wanted.contains(*id) && is_placed(view, id) && !holds(ws, view, id))
        .cloned()
        .collect();
    if above.is_empty() && below.is_empty() && stale.is_empty() {
        return Ok(None);
    }
    let kept: HashSet<String> = view
        .connections
        .iter()
        .filter(|id| {
            ws.model
                .connections
                .iter()
                .find(|c| &c.id == *id)
                .is_some_and(|c| !stale.contains(&c.from) && !stale.contains(&c.to))
        })
        .cloned()
        .collect();
    let cleaned = if stale.is_empty() {
        view.clone()
    } else {
        without_cards(view, &stale, &kept)
    };
    if above.is_empty() && below.is_empty() {
        return Ok(Some(cleaned));
    }
    // The cards of the object itself; with none yet, the place the first one will take. The
    // ports on the frame stand on it, not in it (J109).
    let own: Vec<Rect> = view
        .positions
        .keys()
        .filter(|id| inside(id) && !crate::uml::on_frame(view, object(ws, id)))
        .map(|id| card_box(view, id))
        .collect();
    let boxes = if own.is_empty() {
        let slot = grid_slot(0);
        vec![Rect {
            x: slot.x,
            y: slot.y,
            width: CARD.width,
            height: CARD.height,
        }]
    } else {
        own
    };
    let left = boxes.iter().map(|b| b.x).fold(f64::INFINITY, f64::min);
    let top = boxes.iter().map(|b| b.y).fold(f64::INFINITY, f64::min)
        - FRAME_TOP
        - FRAME_GAP
        - CARD.height;
    let bottom = boxes
        .iter()
        .map(|b| b.y + b.height)
        .fold(f64::NEG_INFINITY, f64::max)
        + FRAME_BOTTOM
        + FRAME_GAP;
    let right = boxes
        .iter()
        .map(|b| b.x + b.width)
        .fold(f64::NEG_INFINITY, f64::max)
        + FRAME_SIDE;
    let columns =
        NEIGHBOURS_A_ROW.max(((right - left - CARD.width) / NEIGHBOUR_STEP).floor() + 1.0);
    let lines = |count: usize| 1f64.max((count as f64 / columns).ceil());
    let further = CARD.height + FRAME_GAP;
    let mut synced = cleaned;
    // With the box around drawn as a boundary (J96) its other parts come first in a row, next to
    // the frame, and every other card where the boundary does not run over it.
    let enclosing = enclosing_switch(ws, view);
    let shown = enclosing.is_some_and(|(_, shown)| shown);
    let sibling = |id: &str| {
        enclosing.is_some_and(|(b, shown)| {
            shown && ancestors(ws, Some(id)).iter().skip(1).any(|o| o.id == b.id)
        })
    };
    let clear = |on: &View, id: &str, at: Point| -> Applied<bool> {
        if !shown {
            return Ok(true);
        }
        let before = in_the_enclosings_way(&with_view(ws, on), on);
        let trial = place(on, id, Some(at), None)?;
        Ok(in_the_enclosings_way(&with_view(ws, &trial), &trial)
            .iter()
            .all(|card| before.contains(card)))
    };
    let others =
        |ids: &[String]| -> Vec<String> { ids.iter().filter(|id| !sibling(id)).cloned().collect() };
    let siblings_above: Vec<String> = above.iter().filter(|id| sibling(id)).cloned().collect();
    let siblings_below: Vec<String> = below.iter().filter(|id| sibling(id)).cloned().collect();
    let rows: Vec<(Vec<String>, f64, f64)> = if shown {
        let further_above = if siblings_above.is_empty() {
            top + further
        } else {
            top - (lines(siblings_above.len()) - 1.0) * further
        };
        let further_below = if siblings_below.is_empty() {
            bottom - FRAME_GAP
        } else {
            bottom + (lines(siblings_below.len()) - 1.0) * further + CARD.height
        };
        vec![
            (siblings_above.clone(), top, -1.0),
            (siblings_below.clone(), bottom, 1.0),
            (
                others(&above),
                further_above - ENCLOSING_TOP - FRAME_GAP - CARD.height,
                -1.0,
            ),
            (
                others(&below),
                further_below + ENCLOSING_BOTTOM + FRAME_GAP,
                1.0,
            ),
        ]
    } else {
        vec![(above.clone(), top, -1.0), (below.clone(), bottom, 1.0)]
    };
    for (ids, y, way) in rows {
        for id in ids {
            let wanted = |index: usize| Point {
                x: left + (index as f64 % columns) * NEIGHBOUR_STEP,
                y: y + way * (index as f64 / columns).floor() * further,
            };
            let mut at: Option<Point> = None;
            for index in 0..200 {
                let spot = wanted(index);
                if is_free(&synced, spot, None, None) && clear(&synced, &id, spot)? {
                    at = Some(spot);
                    break;
                }
            }
            let spot = match at {
                Some(spot) => spot,
                None => first_free(&synced, wanted, 0, None)?,
            };
            synced = place(&synced, &id, Some(spot), None)?;
        }
    }
    let mut around = synced.around.clone().unwrap_or_default();
    around.extend(above);
    around.extend(below);
    synced.around = Some(around);
    Ok(Some(synced))
}

/// The view inside an object made when it was never opened (`ensureViewInside`).
pub fn ensure_view_inside(ws: &mut Workspace, id: &str) {
    if object(ws, id).is_none() || find_view_inside(ws, id).is_some() {
        return;
    }
    let mut view = View::new(&format!("inside-{id}"));
    view.scope = Some(id.to_string());
    // A box opens onto the notation its metaclass says (`notationInside`): a state onto its states.
    // A SysML element onto a general view of what it owns, an action or a state onto its
    // behaviour's view (SysML 6/10); from an interconnection view, a part onto one (SysML 4/10).
    let found = object(ws, id);
    let inside = crate::sysml_data::notation_inside(found.and_then(|o| o.sysml.as_ref()));
    view.notation = crate::uml::notation_inside(found.and_then(|o| o.uml.as_ref()))
        .or_else(|| match inside {
            Some("sysmlGeneral")
                if found.is_some_and(|o| crate::sysml::stands_on_interconnection(ws, o)) =>
            {
                Some("sysmlInterconnection")
            }
            other => other,
        })
        .map(str::to_string);
    ws.views.push(view.into());
}

// ---------------------------------------------------------------------------------------------
// System Context views (J95).

pub const CONTEXT_VIEW_NAME: &str = "System Context";

/// Whether a box can have a System Context view: one that stands on the Overview by itself (`contextable`).
pub(crate) fn contextable(object: Option<&ModelObject>) -> bool {
    object.is_some_and(|o| {
        o.parent.is_none()
            && !is_infrastructure_node(Some(o))
            && !is_deployment_node(Some(o))
            && o.shape.as_deref() != Some("stickyNote")
    })
}

/// `withContext`: a System Context view brought up to date. `None`: nothing changes.
pub fn with_context(ws: &Workspace, view: &View) -> Applied<Option<View>> {
    let Some(focus) = view.context.as_deref().and_then(|id| object(ws, id)) else {
        return Ok(None);
    };
    let inside = |id: &str| ancestors(ws, Some(id)).iter().any(|o| o.id == focus.id);
    let mut above: Vec<String> = Vec::new();
    let mut below: Vec<String> = Vec::new();
    let mut wanted: HashSet<String> = HashSet::from_iter([focus.id.clone()]);
    for connection in &ws.model.connections {
        let (end, other, to_above) = if inside(&connection.to) && !inside(&connection.from) {
            (&connection.to, &connection.from, true)
        } else if inside(&connection.from) && !inside(&connection.to) {
            (&connection.from, &connection.to, false)
        } else {
            continue;
        };
        if !reaches_card(ws, end, &focus.id) {
            continue;
        }
        let chain = ancestors(ws, Some(other));
        if chain.is_empty()
            || chain
                .iter()
                .any(|o| is_infrastructure_node(Some(o)) || is_deployment_node(Some(o)))
        {
            continue;
        }
        let standing = chain.iter().find(|o| is_placed(view, &o.id));
        let top = chain.last().map(|o| o.id.clone()).unwrap_or_default();
        // A card the view leaves off it never brings again (J94).
        if standing.is_none() && view.left_off.as_ref().is_some_and(|l| l.contains(&top)) {
            continue;
        }
        wanted.insert(standing.map_or_else(|| top.clone(), |o| o.id.clone()));
        if standing.is_none() && !above.contains(&top) && !below.contains(&top) {
            if to_above {
                above.push(top);
            } else {
                below.push(top);
            }
        }
    }
    let stale: HashSet<String> = view
        .around
        .iter()
        .flatten()
        .filter(|id| !wanted.contains(*id) && is_placed(view, id))
        .cloned()
        .collect();
    if above.is_empty() && below.is_empty() && stale.is_empty() && is_placed(view, &focus.id) {
        return Ok(None);
    }
    let kept: HashSet<String> = view
        .connections
        .iter()
        .filter(|id| {
            ws.model
                .connections
                .iter()
                .find(|c| &c.id == *id)
                .is_some_and(|c| !stale.contains(&c.from) && !stale.contains(&c.to))
        })
        .cloned()
        .collect();
    let mut synced = if stale.is_empty() {
        view.clone()
    } else {
        without_cards(view, &stale, &kept)
    };
    if !is_placed(&synced, &focus.id) {
        let spot = first_free(
            &synced,
            |i| Point {
                x: CONTEXT_MIDDLE.x + i as f64 * 320.0,
                y: CONTEXT_MIDDLE.y,
            },
            0,
            None,
        )?;
        synced = place(&synced, &focus.id, Some(spot), None)?;
    }
    let middle = synced.positions[focus.id.as_str()];
    // Each row centred over and under the box: straight above it first, then to either side.
    let along = |index: usize| {
        (index as f64 / 2.0).ceil() * 320.0 * if index % 2 == 1 { 1.0 } else { -1.0 }
    };
    let rows = [
        (above.clone(), middle.y - CARD.height - 140.0),
        (
            below.clone(),
            middle.y + card_size(&synced, &focus.id).height + 140.0,
        ),
    ];
    for (ids, y) in rows {
        for id in ids {
            let spot = first_free(
                &synced,
                |index| Point {
                    x: middle.x + along(index),
                    y,
                },
                0,
                None,
            )?;
            synced = place(&synced, &id, Some(spot), None)?;
        }
    }
    let mut around = synced.around.clone().unwrap_or_default();
    around.extend(above);
    around.extend(below);
    synced.around = (!around.is_empty()).then_some(around);
    Ok(Some(synced))
}

/// `addContextView`: the System Context view of a box on the Overview, filled by itself.
pub fn add_context_view(ws: &Workspace, id: &str) -> Applied<Option<Workspace>> {
    if !contextable(object(ws, id)) || ws.views.iter().any(|v| v.context.as_deref() == Some(id)) {
        return Ok(None);
    }
    // A System Context view is C4's own diagram: it starts in C4.
    let mut view = View::new(&crate::boxes::next_view_id(ws)?);
    view.name = Some(CONTEXT_VIEW_NAME.to_string());
    view.context = Some(id.to_string());
    view.notation = Some("c4".to_string());
    let id = view.id.clone();
    let mut out = ws.clone();
    out.views.push(view.into());
    Ok(Some(crate::boxes::sync_view(&out, &id)?.into_owned()))
}

// ---------------------------------------------------------------------------------------------
// The boundary of the box around the opened one (J96).

/// The box around the opened box of a view, which can be drawn as a boundary (`enclosingBox`).
fn enclosing_box<'w>(ws: &'w Workspace, view: &View) -> Option<&'w ModelObject> {
    let scope = object(ws, view.scope.as_deref()?)?;
    let parent = scope.parent.as_deref()?;
    let found = object(ws, parent)?;
    (!is_deployment_node(Some(scope)) && !is_deployment_node(Some(found))).then_some(found)
}

/// Whether the view inside a box draws the box around it as a boundary, and which box (`enclosingSwitch`).
pub fn enclosing_switch<'w>(ws: &'w Workspace, view: &View) -> Option<(&'w ModelObject, bool)> {
    let found = enclosing_box(ws, view)?;
    Some((
        found,
        view.enclosing
            .unwrap_or_else(|| ENCLOSING_KINDS.contains(&found.kind.as_str())),
    ))
}

/// The boundary when it is drawn: the box, and the cards of its other parts it holds (`enclosingOf`).
pub(crate) fn enclosing_of<'w>(
    ws: &'w Workspace,
    view: &View,
) -> Option<(&'w ModelObject, Vec<String>)> {
    let (found, shown) = enclosing_switch(ws, view)?;
    if !shown {
        return None;
    }
    let members = view
        .positions
        .keys()
        .filter(|id| {
            !is_attached(view, id)
                && !holds(ws, view, id)
                && ancestors(ws, Some(id))
                    .iter()
                    .skip(1)
                    .any(|o| o.id == found.id)
        })
        .cloned()
        .collect();
    Some((found, members))
}

/// `setViewEnclosing`: draw the box around as a boundary, or not; `None` (left out): as its kind says.
pub fn set_view_enclosing(ws: &Workspace, view: &View, shown: Option<bool>) -> Option<View> {
    let found = enclosing_box(ws, view)?;
    let by_kind = ENCLOSING_KINDS.contains(&found.kind.as_str());
    let kept = match shown {
        Some(s) if s != by_kind => Some(s),
        _ => None,
    };
    if kept == view.enclosing {
        return None;
    }
    let mut out = view.clone();
    out.enclosing = kept;
    Some(out)
}

/// The cards of a view that the frame of the opened box is drawn around: its own, but for notes and
/// what stands on it (`cardsOfFrame`).
fn cards_of_frame<'v>(ws: &Workspace, view: &'v View) -> Vec<&'v String> {
    let notes = sticky_notes(ws);
    crate::work::did(view.positions.len());
    (view.positions.keys())
        .filter(|id| {
            !is_attached(view, id)
                && !notes.contains(*id)
                && holds(ws, view, id)
                && !crate::uml::on_frame(view, object(ws, id))
        })
        .collect()
}

/// Where the boundary of the box around is on a view (`enclosingFrame`).
fn enclosing_frame(ws: &Workspace, view: &View, members: &[String]) -> Rect {
    let own = cards_of_frame(ws, view);
    boundary_around(
        own.iter().map(|id| card_box(view, id)).collect(),
        members.iter().map(|id| card_box(view, id)),
    )
}

/// The boundary around the frame of the opened box, which is around its cards (`own`) or where the
/// first will be, and the cards it holds besides (`boundaryAround`).
fn boundary_around(mut own: Vec<Rect>, members: impl Iterator<Item = Rect>) -> Rect {
    if own.is_empty() {
        own.push(Rect {
            x: 40.0,
            y: 40.0,
            width: CARD.width,
            height: CARD.height,
        });
    }
    let frame = Rect::around(&own, FRAME_SIDE, FRAME_TOP, FRAME_BOTTOM);
    let mut boxes = vec![frame];
    boxes.extend(members);
    Rect::around(&boxes, ENCLOSING_SIDE, ENCLOSING_TOP, ENCLOSING_BOTTOM)
}

/// What the boundary of the box around asks of one card at many places (`enclosingKeptClear`).
#[cfg(feature = "canvas")]
pub(crate) fn enclosing_kept_clear<'a>(
    ws: &Workspace,
    view: &View,
    id: &str,
) -> Vec<KeptClear<'a>> {
    let Some((_, members)) = enclosing_of(ws, view) else {
        return Vec::new();
    };
    if !view.positions.contains_key(id) {
        return Vec::new();
    }
    let was = enclosing_frame(ws, view, &members);
    let clear: Vec<&String> = (view.positions.keys())
        .filter(|card| {
            clear_of(card_box(view, card), was)
                && !members.contains(card)
                && !is_attached(view, card)
                && !holds(ws, view, card)
        })
        .collect();
    let size = card_size(view, id);
    if clear.iter().any(|card| *card == id) {
        return vec![KeptClear::card(size, vec![was.into()])];
    }
    let own = cards_of_frame(ws, view);
    // Those of some cards that reach furthest, and whether the card is one of them.
    let with_it = |ids: &[&String]| {
        let still = ids.iter().filter(|card| **card != id);
        let still = still.map(|card| card_box(view, card)).collect();
        (
            crate::frames::outermost(still),
            ids.iter().any(|card| *card == id),
        )
    };
    let (own, members) = (with_it(&own), with_it(&members.iter().collect::<Vec<_>>()));
    if !own.1 && !members.1 {
        return Vec::new();
    }
    let others = clear.iter().map(|card| card_box(view, card).into());
    let others = others.collect();
    let sides = Box::new(move |at| {
        let card = at_of(at, size);
        let with = |(still, holds): &(Vec<Rect>, bool)| {
            let mut boxes = still.clone();
            boxes.extend(holds.then_some(card));
            boxes
        };
        boundary_around(with(&own), with(&members).into_iter()).into()
    });
    vec![KeptClear { sides, others }]
}

/// The cards in the way of the boundary of the box around (`inTheEnclosingsWay`), in the order of the view.
pub fn in_the_enclosings_way(ws: &Workspace, view: &View) -> Vec<String> {
    let Some((_, members)) = enclosing_of(ws, view) else {
        return Vec::new();
    };
    let frame = enclosing_frame(ws, view, &members);
    crate::work::did(view.positions.len());
    view.positions
        .keys()
        .filter(|id| {
            // The cheap test first: most cards are far away.
            !clear_of(card_box(view, id), frame)
                && !members.contains(*id)
                && !is_attached(view, id)
                && !holds(ws, view, id)
        })
        .cloned()
        .collect()
}

/// Where a new card goes on a view so that the boundary of the box around runs over no card it
/// does not hold (`clearOfEnclosing`). `ws` has the object and the view as they are before.
pub fn clear_of_enclosing(
    ws: &Workspace,
    view: &View,
    id: &str,
    at: Point,
    size: Option<crate::model::Size>,
) -> Applied<Point> {
    if enclosing_of(ws, view).is_none() {
        return Ok(at);
    }
    let before: HashSet<String> = in_the_enclosings_way(ws, view).into_iter().collect();
    let clear = |spot: Point| -> Applied<bool> {
        let trial = place(view, id, Some(spot), size)?;
        Ok(in_the_enclosings_way(&with_view(ws, &trial), &trial)
            .iter()
            .all(|card| before.contains(card)))
    };
    if clear(at)? {
        return Ok(at);
    }
    for index in 0..400 {
        let spot = grid_slot(index);
        if is_free(view, spot, None, size) && clear(spot)? {
            return Ok(spot);
        }
    }
    Ok(at)
}

// ---------------------------------------------------------------------------------------------
// The frame of an opened box.

/// The frame of the box a view is inside (`frameOf`): around the cards it holds, with `FRAME`'s
/// room; while it holds none, where the first card goes.
pub fn frame_of(ws: &Workspace, view: &View) -> Rect {
    // Not the ports on the frame (J109), nor what is stuck on them, however far: the frame is
    // placed around the cards, those on it around the frame.
    let on_frame_after_all = |id: &str| {
        let mut seen: Vec<&str> = Vec::new();
        let mut at = id;
        loop {
            if crate::uml::on_frame(view, crate::boxes::object(ws, at)) {
                return true;
            }
            let Some(on) = view.attached.as_ref().and_then(|a| a.get(at)) else {
                return false;
            };
            if seen.contains(&at) {
                return false;
            }
            seen.push(at);
            at = on;
        }
    };
    let ids: Vec<&String> = view
        .positions
        .keys()
        .filter(|id| holds(ws, view, id) && !on_frame_after_all(id))
        .collect();
    let mut own: Vec<Rect> = ids.iter().map(|id| card_box(view, id)).collect();
    // The names of their ports that stand outside them too (`portNameBoxes`, SysML's).
    if !ids.is_empty() {
        own.extend(
            crate::sysml::port_name_boxes(ws, view)
                .into_iter()
                .filter(|(port, _)| ids.contains(&port))
                .map(|(_, name)| name),
        );
    }
    let cards = if own.is_empty() {
        vec![Rect {
            x: 40.0,
            y: 40.0,
            width: CARD.width,
            height: CARD.height,
        }]
    } else {
        own
    };
    Rect::around(&cards, FRAME_SIDE, FRAME_TOP, FRAME_BOTTOM)
}

/// The cards a view's frame runs over though its box does not hold them (`inTheFramesWay`), in the
/// order of the view.
pub fn in_the_frames_way(ws: &Workspace, view: &View) -> Vec<String> {
    let notes = sticky_notes(ws);
    let ids: Vec<&String> = view
        .positions
        .keys()
        .filter(|id| !notes.contains(*id) && !is_attached(view, id))
        .collect();
    if !ids.iter().any(|id| holds(ws, view, id)) {
        return Vec::new();
    }
    let frame = frame_of(ws, view);
    ids.into_iter()
        .filter(|id| !holds(ws, view, id) && !clear_of(card_box(view, id), frame))
        .cloned()
        .collect()
}

/// The frames of an opened box a card must keep out of (the first part of `framesBut`): the frame
/// unless it holds the card, the boundary around unless it holds the card.
pub fn opened_frames_but(ws: &Workspace, view: &View, id: &str) -> Vec<Rect> {
    let mut blocked = Vec::new();
    if view.scope.is_none() {
        return blocked;
    }
    if !holds(ws, view, id) && view.positions.keys().any(|card| holds(ws, view, card)) {
        blocked.push(frame_of(ws, view));
    }
    if let Some((_, members)) = enclosing_of(ws, view)
        && !members.iter().any(|m| m == id)
        && !holds(ws, view, id)
    {
        blocked.push(enclosing_frame(ws, view, &members));
    }
    blocked
}

/// The frame or the boundary of an opened box, with the cards it comes over (the first part of
/// `clearedFrames`): `boundary` false for the frame.
pub fn opened_out(ws: &Workspace, view: &View, boundary: bool) -> Option<(Vec<String>, Rect)> {
    if boundary {
        let (_, members) = enclosing_of(ws, view)?;
        Some((
            in_the_enclosings_way(ws, view),
            enclosing_frame(ws, view, &members),
        ))
    } else {
        Some((in_the_frames_way(ws, view), frame_of(ws, view)))
    }
}

/// Whether two places are the same point.
pub fn same_place(a: Point, b: Point) -> bool {
    a.x == b.x && a.y == b.y
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_its_cards_with_room_for_its_name() {
        let frame = Rect::around(
            &[Rect {
                x: 40.0,
                y: 40.0,
                width: 220.0,
                height: 120.0,
            }],
            FRAME_SIDE,
            FRAME_TOP,
            FRAME_BOTTOM,
        );
        assert_eq!(
            frame,
            Rect {
                x: 0.0,
                y: -32.0,
                width: 300.0,
                height: 232.0
            }
        );
    }
}
