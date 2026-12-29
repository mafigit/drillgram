//! Boxes, connections and the cards of views: `packages/model/src/diagram/workspace.ts`.
//!
//! What views inside a box add (what a frame holds, deployments, neighbours, boundaries, System
//! Context views) is `opened.rs`; frames of groups are `frames.rs`. UML and SysML data are kept
//! out before this module is asked (`plain` in events.rs), so ports, pins, nested parts and the
//! sizes UML gives a card never come up here.

use std::borrow::Cow;

use serde_json::{Map, Value};

use crate::by_place::ByPlace;
use crate::event::{Applied, NotApplied};
use crate::frames;
use crate::icons::is_icon_part;
use crate::js::{length, trim};
use crate::model::{
    Connection, FlowStep, ModelObject, Point, ROOT_VIEW_ID, Record, Size, TableColumn, View,
    ViewGroup, Workspace,
};
use crate::opened::{self, holds};
use crate::quick::{HashSet, InStep};
use crate::shared::Shared;

pub const CARD: Size = Size {
    width: 220.0,
    height: 120.0,
};
pub const CARD_GAP: f64 = 20.0;
pub const STICKY_NOTE: Size = Size {
    width: 160.0,
    height: 160.0,
};
const COLUMNS: usize = 4;
const NOTE_REACH: i32 = 20;
/// How far a card looks whose place was taken while its side was apart (`together/`).
#[cfg(feature = "together")]
const CARD_REACH: i32 = 100;
const MAX_ICONS: usize = 1;
const MAX_ICON_NAME: usize = 80;
const MAX_INSTANCES: usize = 20;

pub const ELEMENT_KINDS: &[&str] = &[
    "box",
    "person",
    "softwareSystem",
    "container",
    "component",
    "code",
    "infrastructureNode",
    "deploymentNode",
];
pub(crate) const LINE_COLOURS: &[&str] = &[
    "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink",
];
pub(crate) const LINE_STYLES: &[&str] = &["dashed", "dotted"];
pub(crate) const FILL_COLOURS: &[&str] = &[
    "yellow", "orange", "red", "pink", "purple", "blue", "teal", "green", "grey",
];
pub(crate) const COLUMN_KEYS: &[&str] = &["primary", "foreign", "unique"];
pub(crate) const BOX_SHAPES: &[&str] = &[
    "cylinder",
    "queue",
    "document",
    "hexagon",
    "diamond",
    "circle",
    "stadium",
    "parallelogram",
    "cloud",
    "subroutine",
    "page",
    "folder",
    "step",
    "callout",
    "storedData",
    "text",
    "leanLeft",
    "trapezoid",
    "invTrapezoid",
    "odd",
    "doubleCircle",
    "card",
    "delay",
    "disk",
    "display",
    "divided",
    "triangle",
    "flippedTriangle",
    "internalStorage",
    "linedDocument",
    "linedProcess",
    "loopLimit",
    "manualInput",
    "documents",
    "processes",
    "paperTape",
    "taggedDocument",
    "taggedProcess",
    "brace",
    "braceRight",
    "braces",
    "bang",
    "browser",
    "bucket",
    "console",
    "dataStore",
    "star",
    "pentagon",
    "octagon",
    "cross",
    "arrowRight",
    "arrowLeft",
    "arrowBoth",
    "tag",
    "circlePlus",
    "circleCross",
    "filledCircle",
    "offPage",
    "hourglass",
    "bolt",
    "magneticTape",
    "bracket",
    "speechBubble",
    "table",
    "stickyNote",
    "router",
    "switch",
    "layer3Switch",
    "firewall",
    "server",
    "loadBalancer",
    "networkStorage",
    "accessPoint",
    "antenna",
    "workstation",
    "laptop",
    "mobile",
    "printer",
    "icon",
    "finalState",
    "bar",
    "shallowHistory",
    "deepHistory",
    "entryPoint",
    "exitPoint",
    "terminate",
    "cube",
    "device",
];

pub(crate) fn among(list: &[&str], value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_str)
        .is_some_and(|text| list.contains(&text))
}

pub(crate) fn unported(what: &str) -> NotApplied {
    NotApplied::Unported(what.to_string())
}

// ---------------------------------------------------------------------------------------------
// What an event says, read as the TypeScript code reads it.

/// A place an event gives (`at`, `to`): left out or falsy, a place, or something that is none.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PointArg {
    /// Left out, `null`, or another falsy value: `!to` holds.
    None,
    /// An object with finite `x` and `y`.
    At(Point),
    /// Truthy but no place: `Number.isFinite(to.x)` fails.
    Bad,
}

pub fn point_arg(value: Option<&Value>) -> PointArg {
    if !crate::event::truthy(value) {
        return PointArg::None;
    }
    let finite = |key: &str| {
        value
            .and_then(|v| v.get(key))
            .and_then(Value::as_f64)
            .filter(|n| n.is_finite())
    };
    match (finite("x"), finite("y")) {
        (Some(x), Some(y)) => PointArg::At(Point { x, y }),
        _ => PointArg::Bad,
    }
}

/// `isSize`: an object with finite `width` and `height` above zero.
pub fn size_arg(value: Option<&Value>) -> Option<Size> {
    let get = |key: &str| {
        value
            .and_then(|v| v.get(key))
            .and_then(Value::as_f64)
            .filter(|n| n.is_finite() && *n > 0.0)
    };
    Some(Size {
        width: get("width")?,
        height: get("height")?,
    })
}

/// The fields of `details` as `details.x` reads them: `null` throws, anything but an object has none.
fn details_of(value: Option<&Value>) -> Applied<Option<&Map<String, Value>>> {
    match value {
        Some(Value::Null) => Err(NotApplied::Odd("details is null".into())),
        Some(Value::Object(map)) => Ok(Some(map)),
        _ => Ok(None),
    }
}

fn field<'v>(details: Option<&'v Map<String, Value>>, key: &str) -> Option<&'v Value> {
    details.and_then(|d| d.get(key))
}

/// `value?.trim()`: none for `undefined` and `null`; text trimmed; anything else throws.
pub(crate) fn trimmed_maybe(value: Option<&Value>) -> Applied<Option<String>> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) => Ok(Some(trim(text).to_string())),
        Some(_) => Err(NotApplied::Odd("trim of what is no text".into())),
    }
}

/// `value.trim()` where only `undefined` is spared: `null` and the rest throw.
fn trimmed_said(value: Option<&Value>) -> Applied<Option<String>> {
    match value {
        None => Ok(None),
        Some(Value::String(text)) => Ok(Some(trim(text).to_string())),
        Some(_) => Err(NotApplied::Odd("trim of what is no text".into())),
    }
}

fn some_text(text: Option<String>) -> Option<String> {
    text.filter(|t| !t.is_empty())
}

/// A list of ids an event gives; anything but a list of texts is odd.
pub fn ids(value: Option<&Value>) -> Applied<Vec<String>> {
    let Some(Value::Array(items)) = value else {
        return Err(NotApplied::Odd("no list of ids".into()));
    };
    items
        .iter()
        .map(|item| {
            item.as_str()
                .map(str::to_string)
                // JavaScript would look such an id up as the text it makes of it.
                .ok_or_else(|| unported("an id that is no text"))
        })
        .collect()
}

fn unique(ids: &[String]) -> Vec<String> {
    let mut seen = HashSet::default();
    ids.iter()
        .filter(|id| seen.insert(id.as_str()))
        .cloned()
        .collect()
}

// ---------------------------------------------------------------------------------------------
// Views and cards.

pub fn find_view<'w>(ws: &'w Workspace, id: &str) -> Option<&'w View> {
    crate::work::did(ws.views.len());
    ws.views.iter().map(|v| &**v).find(|v| v.id == id)
}

fn view_index(ws: &Workspace, id: &str) -> Option<usize> {
    ws.views.iter().position(|v| v.id == id)
}

pub(crate) fn object<'w>(ws: &'w Workspace, id: &str) -> Option<&'w ModelObject> {
    ws.model.object(id)
}

pub fn is_placed(view: &View, id: &str) -> bool {
    view.positions.contains_key(id)
}

pub(crate) fn is_attached(view: &View, id: &str) -> bool {
    view.attached.as_ref().is_some_and(|a| a.contains_key(id))
}

pub fn card_size(view: &View, id: &str) -> Size {
    view.sizes
        .as_ref()
        .and_then(|s| s.get(id))
        .copied()
        .unwrap_or(CARD)
}

/// Whether two cards neither overlap nor come closer than `CARD_GAP`.
pub fn apart(a: Point, a_size: Size, b: Point, b_size: Size) -> bool {
    a.x >= b.x + b_size.width + CARD_GAP
        || a.x + a_size.width + CARD_GAP <= b.x
        || a.y >= b.y + b_size.height + CARD_GAP
        || a.y + a_size.height + CARD_GAP <= b.y
}

pub(crate) fn is_free_of(view: &View, at: Point, size: Size, except: &[&str]) -> bool {
    view.positions.iter().all(|(id, other)| {
        // The cheap test first: most cards are far away.
        apart(at, size, *other, card_size(view, id))
            || except.contains(&id.as_str())
            || is_attached(view, id)
    })
}

pub(crate) fn is_free(view: &View, at: Point, except: Option<&str>, of_size: Option<Size>) -> bool {
    if let Some(id) = except
        && is_attached(view, id)
    {
        return true;
    }
    let size = of_size.unwrap_or_else(|| except.map_or(CARD, |id| card_size(view, id)));
    is_free_of(view, at, size, except.as_slice())
}

pub(crate) fn grid_slot(index: usize) -> Point {
    Point {
        x: 40.0 + ((index % COLUMNS) * 320) as f64,
        y: 40.0 + ((index / COLUMNS) * 180) as f64,
    }
}

/// The first of the wanted places, from `start` on, that is free on the view.
pub(crate) fn first_free(
    view: &View,
    wanted: impl Fn(usize) -> Point,
    start: usize,
    size: Option<Size>,
) -> Applied<Point> {
    // Clear of its cards and of the frames of its groups (J79), sticky notes counted.
    let frames = frames::frames_to_keep_clear(view);
    let card = size.unwrap_or(CARD);
    let mut index = start;
    loop {
        let at = wanted(index);
        if is_free(view, at, None, size)
            && frames
                .iter()
                .all(|frame| apart(at, card, frame.at(), frame.size()))
        {
            return Ok(at);
        }
        index += 1;
    }
}

/// The place a new card is wanted at, if it is a place and free.
fn wanted_place(view: &View, at: PointArg, size: Option<Size>) -> Option<Point> {
    match at {
        PointArg::At(p) if is_free(view, p, None, size) => Some(p),
        _ => None,
    }
}

/// A view with the size of one card set: kept only when it is not `CARD`.
fn with_size(mut view: View, id: &str, size: Size) -> View {
    let mut sizes = view.sizes.take().unwrap_or_default();
    if size == CARD {
        sizes.shift_remove(id);
    } else {
        sizes.insert(id.to_string(), size);
    }
    view.sizes = (!sizes.is_empty()).then_some(sizes);
    view
}

/// Put an object on a view: where given, else on the first free slot of the grid.
pub(crate) fn place(view: &View, id: &str, at: Option<Point>, size: Option<Size>) -> Applied<View> {
    let free = match at {
        Some(p) => p,
        None => first_free(view, grid_slot, view.positions.len(), size)?,
    };
    let mut placed = view.clone();
    placed.positions.insert(id.to_string(), free);
    Ok(match size {
        Some(size) => with_size(placed, id, size),
        None => placed,
    })
}

pub(crate) fn replace_view(ws: &mut Workspace, view: View) {
    if let Some(slot) = ws.views.iter_mut().find(|v| v.id == view.id) {
        *slot = view.into();
    }
}

/// An object and the objects it lives inside, nearest first.
pub(crate) fn ancestors<'w>(ws: &'w Workspace, id: Option<&str>) -> Vec<&'w ModelObject> {
    let mut chain: Vec<&ModelObject> = Vec::new();
    let mut at = id;
    while let Some(id) = at {
        let Some(found) = object(ws, id) else { break };
        // A loop is refused by `validateWorkspace`; here it only ends the walk.
        if chain.iter().any(|o| o.id == found.id) {
            break;
        }
        chain.push(found);
        at = found.parent.as_deref();
    }
    chain
}

/// The ids given and those of every object that stands in one of them, however deep.
pub(crate) fn all_inside(ws: &Workspace, of: impl IntoIterator<Item = String>) -> HashSet<String> {
    let mut found: HashSet<String> = of.into_iter().collect();
    // Mostly one look finds the parts of a few boxes and the next one theirs, where asking for each
    // object what it stands in would look at all there is again for each of them.
    let mut had = usize::MAX;
    while found.len() != had && !found.is_empty() {
        had = found.len();
        crate::work::did(ws.model.objects.len());
        for object in &ws.model.objects {
            if let Some(parent) = &object.parent
                && found.contains(parent)
                && !found.contains(&object.id)
            {
                found.insert(object.id.clone());
            }
        }
    }
    found
}

/// `uniqueId`: the name without what is no letter, digit or `_`, numbered when taken.
fn unique_id(name: &str, taken: impl Fn(&str) -> bool) -> String {
    let mut base: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .collect();
    if base.is_empty() {
        base = "element".into();
    }
    if base.starts_with(|c: char| c.is_ascii_digit()) {
        base = format!("_{base}");
    }
    let mut id = base.clone();
    let mut n = 2;
    while taken(&id) || id == "__proto__" {
        id = format!("{base}{n}");
        n += 1;
    }
    id
}

pub(crate) fn is_sticky_note(object: Option<&ModelObject>) -> bool {
    object.is_some_and(|o| o.shape.as_deref() == Some("stickyNote"))
}

pub(crate) fn is_infrastructure_node(object: Option<&ModelObject>) -> bool {
    object.is_some_and(|o| o.kind == "infrastructureNode")
}

pub(crate) fn is_deployment_node(object: Option<&ModelObject>) -> bool {
    object.is_some_and(|o| o.kind == "deploymentNode")
}

pub(crate) fn has_technology(kind: &str) -> bool {
    matches!(
        kind,
        "container" | "component" | "code" | "infrastructureNode" | "deploymentNode"
    )
}

pub(crate) fn can_be_external(kind: &str) -> bool {
    kind == "person" || kind == "softwareSystem"
}

pub(crate) fn can_have_shape(kind: &str) -> bool {
    kind != "person" && kind != "code"
}

/// `tidyInstances`.
pub(crate) fn tidy_instances(value: Option<&Value>) -> Option<String> {
    let text = trim(value?.as_str()?);
    (!text.is_empty() && length(text) <= MAX_INSTANCES && !text.contains(['\r', '\n', '[', ']']))
        .then(|| text.to_string())
}

/// `tidyColumns`: `null` or `undefined` for none; a list; each row as its form has it.
pub(crate) fn tidy_columns(value: Option<&Value>) -> Applied<Vec<TableColumn>> {
    let rows = match value {
        None | Some(Value::Null) => return Ok(Vec::new()),
        Some(Value::Array(rows)) => rows,
        Some(_) => return Err(NotApplied::Odd("columns are no list".into())),
    };
    let mut out = Vec::new();
    for row in rows {
        if row.is_null() {
            return Err(NotApplied::Odd("a column is null".into()));
        }
        let name = row
            .get("name")
            .and_then(Value::as_str)
            .map(trim)
            .unwrap_or("");
        if name.is_empty() {
            continue;
        }
        let column_type = row
            .get("type")
            .and_then(Value::as_str)
            .map(trim)
            .unwrap_or("");
        let key = row
            .get("key")
            .and_then(Value::as_str)
            .filter(|k| COLUMN_KEYS.contains(k));
        out.push(TableColumn {
            name: name.to_string(),
            column_type: (!column_type.is_empty()).then(|| column_type.to_string()),
            key: key.map(str::to_string),
        });
    }
    Ok(out)
}

/// `isIconName`.
fn is_icon_name(name: &str) -> bool {
    let parts: Vec<&str> = name.split(':').collect();
    parts.len() <= 2
        && parts
            .iter()
            .all(|part| is_icon_part(part) && part.len() <= MAX_ICON_NAME)
}

/// `mayCarryIcon`: any of the app's icons, or a custom one the workspace holds.
fn may_carry_icon(ws: &Workspace, name: &str) -> bool {
    if !is_icon_name(name) {
        return false;
    }
    let Some(colon) = name.find(':') else {
        return true;
    };
    let (prefix, icon) = (&name[..colon], &name[colon + 1..]);
    ws.icon_sets
        .as_ref()
        .and_then(|sets| sets.iter().find(|set| set.prefix == prefix))
        .is_some_and(|set| set.icons.contains_key(icon))
}

/// `validIcons`: a list of icon names, each once, at most `MAX_ICONS`, each one it may carry.
pub(crate) fn valid_icons(ws: &Workspace, icons: Option<&Value>) -> Option<Vec<String>> {
    let Some(Value::Array(items)) = icons else {
        return None;
    };
    let names: Vec<&str> = items.iter().map(Value::as_str).collect::<Option<_>>()?;
    let distinct: HashSet<&str> = names.iter().copied().collect();
    (names.len() <= MAX_ICONS
        && distinct.len() == names.len()
        && names.iter().all(|name| may_carry_icon(ws, name)))
    .then(|| names.iter().map(|n| n.to_string()).collect())
}

// ---------------------------------------------------------------------------------------------
// What stays true after a change.

pub(crate) fn notes_on(view: &View, id: &str) -> Vec<String> {
    view.attached
        .iter()
        .flatten()
        .filter(|(_, on)| on.as_str() == id)
        .map(|(note, _)| note.clone())
        .collect()
}

/// `freePlaceNear`: the free place on a view nearest to a wanted one, for a card of a size; none
/// anywhere near.
#[cfg(feature = "together")]
pub(crate) fn free_place_near(
    ws: &Workspace,
    view: &View,
    id: &str,
    wanted: Point,
    size: Size,
) -> Option<Point> {
    if is_attached(view, id) {
        return Some(wanted);
    }
    let nested = crate::nesting::nested_with(ws, view, id);
    let mut except: Vec<&str> = vec![id];
    except.extend(nested.iter().map(String::as_str));
    nearest_free_of(view, wanted, size, &except, CARD_REACH)
}

fn nearest_free(view: &View, id: &str, wanted: Point) -> Option<Point> {
    nearest_free_of(view, wanted, card_size(view, id), &[id], NOTE_REACH)
}

/// `nearestFree`: the free place nearest to a wanted one, on a grid of `CARD_GAP` around it.
fn nearest_free_of(
    view: &View,
    wanted: Point,
    size: Size,
    except: &[&str],
    reach: i32,
) -> Option<Point> {
    let fits = |at: Point| is_free_of(view, at, size, except);
    if fits(wanted) {
        return Some(wanted);
    }
    for ring in 1..=reach {
        let mut around: Vec<Point> = Vec::new();
        for dy in -ring..=ring {
            for dx in -ring..=ring {
                if dx.abs().max(dy.abs()) == ring {
                    around.push(Point {
                        x: wanted.x + f64::from(dx) * CARD_GAP,
                        y: wanted.y + f64::from(dy) * CARD_GAP,
                    });
                }
            }
        }
        let distance = |at: &Point| (at.x - wanted.x).powi(2) + (at.y - wanted.y).powi(2);
        let nearest = around.into_iter().filter(|at| fits(*at)).min_by(|a, b| {
            (distance(a) - distance(b))
                .partial_cmp(&0.0)
                .unwrap()
                .then((a.y - b.y).partial_cmp(&0.0).unwrap())
                .then((a.x - b.x).partial_cmp(&0.0).unwrap())
        });
        if nearest.is_some() {
            return nearest;
        }
    }
    None
}

pub(crate) fn with_attached(mut view: View, attached: impl Into<Shared<Record<String>>>) -> View {
    let attached = attached.into();
    view.attached = (!attached.is_empty()).then_some(attached);
    view
}

/// Whether a card may be stuck on another: a sticky note on a card that is none, a port on its box.
fn sticks_on(card: Option<&ModelObject>, on: Option<&ModelObject>) -> bool {
    crate::uml::sticks_on(card, on)
}

/// Every view without the notes stuck where they may no longer be (`keptAttached`).
fn kept_attached(ws: Cow<'_, Workspace>) -> Cow<'_, Workspace> {
    let mut views: Vec<Option<View>> = Vec::new();
    let mut changed = false;
    for view in &ws.views {
        let Some(attached) = &view.attached else {
            views.push(None);
            continue;
        };
        let kept: Record<String> = attached
            .iter()
            .filter(|(note, on)| {
                is_placed(view, note)
                    && is_placed(view, on)
                    && sticks_on(object(&ws, note), object(&ws, on))
            })
            .map(|(n, o)| (n.clone(), o.clone()))
            .collect();
        if kept.len() == attached.len() {
            views.push(None);
            continue;
        }
        changed = true;
        let mut loose = with_attached((**view).clone(), kept);
        for note in attached.keys() {
            if is_attached(&loose, note) || !is_placed(&loose, note) {
                continue;
            }
            let at = loose.positions[note.as_str()];
            let free = nearest_free(&loose, note, at).unwrap_or(at);
            loose.positions.insert(note.clone(), free);
        }
        views.push(Some(loose));
    }
    if !changed {
        return ws;
    }
    let mut out = ws.into_owned();
    for (slot, view) in out.views.iter_mut().zip(views) {
        if let Some(view) = view {
            *slot = view.into();
        }
    }
    Cow::Owned(out)
}

pub(crate) fn step_ends(ws: &Workspace, step: &FlowStep) -> Option<(String, String)> {
    let c = ws
        .model
        .connections
        .iter()
        .find(|c| c.id == step.connection)?;
    Some(if step.reverse == Some(true) {
        (c.to.clone(), c.from.clone())
    } else {
        (c.from.clone(), c.to.clone())
    })
}

/// Every flow without the steps whose ends are gone from it (`keptSteps`).
fn kept_steps(ws: Cow<'_, Workspace>) -> Cow<'_, Workspace> {
    let mut kept_all: Vec<Option<Vec<FlowStep>>> = Vec::new();
    for view in &ws.views {
        let Some(flow) = &view.flow else {
            kept_all.push(None);
            continue;
        };
        let kept: Vec<FlowStep> = flow
            .steps
            .iter()
            .filter(|step| {
                step_ends(&ws, step)
                    .is_some_and(|(from, to)| is_placed(view, &from) && is_placed(view, &to))
            })
            .cloned()
            .collect();
        kept_all.push((kept.len() != flow.steps.len()).then_some(kept));
    }
    if kept_all.iter().all(Option::is_none) {
        return ws;
    }
    let mut out = ws.into_owned();
    for (view, kept) in out.views.iter_mut().zip(kept_all) {
        if let Some(kept) = kept
            && let Some(flow) = view.flow.as_mut()
        {
            flow.steps = kept;
        }
    }
    Cow::Owned(out)
}

/// A view without some cards: their places, sizes and places in frames, with the connections of `kept` only.
pub(crate) fn without_cards(view: &View, gone: &HashSet<String>, kept: &HashSet<String>) -> View {
    let keep = |list: &Option<Vec<String>>| {
        let left: Vec<String> = list
            .iter()
            .flatten()
            .filter(|id| !gone.contains(*id))
            .cloned()
            .collect();
        (!left.is_empty()).then_some(left)
    };
    let mut out = view.clone();
    out.positions.retain(|id, _| !gone.contains(id));
    out.connections.retain(|id| kept.contains(id));
    out.sizes = view.sizes.as_ref().and_then(|sizes| {
        let left: Shared<Record<Size>> = sizes
            .iter()
            .filter(|(id, _)| !gone.contains(*id))
            .map(|(id, s)| (id.clone(), *s))
            .collect();
        (!left.is_empty()).then_some(left)
    });
    out.deployed = keep(&view.deployed);
    out.around = keep(&view.around);
    out.left_off = keep(&view.left_off);
    let groups: Vec<ViewGroup> = view
        .groups
        .iter()
        .flatten()
        .map(|g| ViewGroup {
            members: g
                .members
                .iter()
                .filter(|id| !gone.contains(*id))
                .cloned()
                .collect(),
            ..g.clone()
        })
        .collect();
    let groups = frames::pruned(groups);
    out.groups = (!groups.is_empty()).then(|| groups.into());
    out
}

/// `without_cards` for one of many views: most have none of the cards and stay the part they are.
fn cleared(view: &Shared<View>, gone: &HashSet<String>, kept: &HashSet<String>) -> Shared<View> {
    let stays = view.connections.iter().all(|id| kept.contains(id))
        && !view.positions.keys().any(|id| gone.contains(id));
    let lists_none = view.sizes.is_none()
        && view.groups.is_none()
        && [&view.deployed, &view.around, &view.left_off]
            .iter()
            .all(|list| list.is_none());
    if stays && lists_none {
        return view.clone();
    }
    let left = without_cards(view, gone, kept);
    if left == **view {
        view.clone()
    } else {
        left.into()
    }
}

/// The workspace without what views say they leave off but show after all, or what is gone (`keptLeftOff`).
pub fn kept_left_off(ws: Cow<'_, Workspace>) -> Cow<'_, Workspace> {
    if ws.views.iter().all(|view| view.left_off.is_none()) {
        return ws;
    }
    let known: HashSet<&str> = ws.model.objects.iter().map(|o| o.id.as_str()).collect();
    let mut next: Vec<Option<Option<Vec<String>>>> = Vec::new();
    for view in &ws.views {
        let Some(left_off) = &view.left_off else {
            next.push(None);
            continue;
        };
        let kept: Vec<String> = left_off
            .iter()
            .filter(|id| known.contains(id.as_str()) && !is_placed(view, id))
            .cloned()
            .collect();
        if kept.len() == left_off.len() && view.flow.is_none() {
            next.push(None);
            continue;
        }
        next.push(Some(
            (!kept.is_empty() && view.flow.is_none()).then_some(kept),
        ));
    }
    if next.iter().all(Option::is_none) {
        return ws;
    }
    let mut out = ws.into_owned();
    for (view, left_off) in out.views.iter_mut().zip(next) {
        if let Some(left_off) = left_off {
            view.left_off = left_off;
        }
    }
    Cow::Owned(out)
}

// ---------------------------------------------------------------------------------------------
// Opening a view.

/// A list asked for ids that mostly come in its own order, as the lines of the model do of the
/// largest view: written down as a set only once they part.
struct Listed<'a> {
    list: &'a [String],
    next: usize,
    all: Option<HashSet<&'a str>>,
}

impl<'a> Listed<'a> {
    fn of(list: &'a [String]) -> Listed<'a> {
        Listed {
            list,
            next: 0,
            all: None,
        }
    }

    fn has(&mut self, id: &str) -> bool {
        crate::work::did(1);
        if self.list.get(self.next).is_some_and(|next| next == id) {
            self.next += 1;
            return true;
        }
        let list = self.list;
        let all = self
            .all
            .get_or_insert_with(|| list.iter().map(String::as_str).collect());
        all.contains(id)
    }
}

/// A view brought up to date with the model (`syncView`). Only adds; what is there keeps its place.
pub fn sync_view<'a>(ws: &'a Workspace, view_id: &str) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    if view.flow.is_some() || view.interaction.is_some() {
        return Ok(Cow::Borrowed(ws));
    }
    let mut synced = Cow::Borrowed(view);
    if view.context.is_some() {
        // A System Context view (J95) fills itself, around its box.
        if let Some(filled) = opened::with_context(ws, view)? {
            synced = Cow::Owned(filled);
        }
    } else if view.name.is_some() {
        // Nothing is put there.
    } else if view.scope.is_none() {
        crate::work::did(ws.model.objects.len());
        let mut shown = InStep::of(&view.positions);
        for o in &ws.model.objects {
            let left_off = || view.left_off.as_ref().is_some_and(|l| l.contains(&o.id));
            if o.parent.is_none()
                && !is_infrastructure_node(Some(o))
                && !is_deployment_node(Some(o))
                && !shown.has(&o.id)
                && !left_off()
            {
                synced = Cow::Owned(place(&synced, &o.id, None, None)?);
            }
        }
    } else if let Some(around) = opened::with_neighbours(ws, view)? {
        synced = Cow::Owned(around);
    }
    // The ports of its boxes come with them, and those of the box it is inside onto its frame (J109).
    if let Some(ported) =
        crate::uml::with_ports(ws, &synced, &|_| None, &crate::uml::ports_by_box(ws))?
    {
        synced = Cow::Owned(ported);
    }
    // On the view inside a box, the connections with an end inside it.
    let own = |id: &str| view.scope.is_none() || holds(ws, view, id);
    let mut shown = Listed::of(&synced.connections);
    let missing: Vec<String> = ws
        .model
        .connections
        .iter()
        .filter(|c| {
            !shown.has(&c.id)
                && is_placed(&synced, &c.from)
                && is_placed(&synced, &c.to)
                && (own(&c.from) || own(&c.to))
        })
        .map(|c| c.id.clone())
        .collect();
    if matches!(synced, Cow::Borrowed(_)) && missing.is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    let mut view = synced.into_owned();
    view.connections.extend(missing);
    let mut out = ws.clone();
    replace_view(&mut out, view);
    Ok(Cow::Owned(out))
}

/// A view as it is when it is opened (`openView`): one that is there, brought up to date.
pub fn open_view<'a>(ws: &'a Workspace, view_id: &str) -> Applied<Cow<'a, Workspace>> {
    if find_view(ws, view_id).is_some() {
        return sync_view(ws, view_id);
    }
    // `/^inside-(.*)$/`: `.` takes no line terminator.
    let Some(object_id) = view_id
        .strip_prefix("inside-")
        .filter(|rest| !rest.contains(['\n', '\r', '\u{2028}', '\u{2029}']))
    else {
        return Ok(Cow::Borrowed(ws));
    };
    // The views on the way down to it come along, the outermost first, for the breadcrumb.
    let chain: Vec<String> = ancestors(ws, Some(object_id))
        .iter()
        .map(|o| o.id.clone())
        .collect();
    let mut made = ws.clone();
    for id in chain.iter().rev() {
        opened::ensure_view_inside(&mut made, id);
    }
    if made.views.len() == ws.views.len() {
        return sync_view(ws, view_id);
    }
    Ok(Cow::Owned(sync_view(&made, view_id)?.into_owned()))
}

// ---------------------------------------------------------------------------------------------
// Changes of the model.

fn with_object(ws: &Workspace, index: usize, changed: impl Into<Shared<ModelObject>>) -> Workspace {
    let mut out = ws.clone();
    out.model.objects[index] = changed.into();
    out
}

fn with_connection(
    ws: &Workspace,
    index: usize,
    changed: impl Into<Shared<Connection>>,
) -> Workspace {
    let mut out = ws.clone();
    out.model.connections[index] = changed.into();
    out
}

fn object_index(ws: &Workspace, id: &str) -> Option<usize> {
    ws.model.place(id)
}

fn connection_index(ws: &Workspace, id: &str) -> Option<usize> {
    ws.model.connections.iter().position(|c| c.id == id)
}

/// `fillObject`.
pub fn fill_object<'a>(ws: &'a Workspace, id: &str, colour: Option<&Value>) -> Cow<'a, Workspace> {
    let Some(index) = object_index(ws, id) else {
        return Cow::Borrowed(ws);
    };
    if colour.is_some() && !among(FILL_COLOURS, colour) {
        return Cow::Borrowed(ws);
    }
    let object = &ws.model.objects[index];
    let colour = colour.and_then(Value::as_str);
    let wanted = if colour == Some("yellow") && is_sticky_note(Some(object)) {
        None
    } else {
        colour
    };
    if object.fill.as_deref() == wanted {
        return Cow::Borrowed(ws);
    }
    let mut changed = object.clone();
    changed.fill = wanted.map(str::to_string);
    Cow::Owned(with_object(ws, index, changed))
}

/// `renameObject`.
pub fn rename_object<'a>(ws: &'a Workspace, id: &str, name: &str) -> Cow<'a, Workspace> {
    let trimmed = trim(name);
    let Some(index) = object_index(ws, id) else {
        return Cow::Borrowed(ws);
    };
    let object = &ws.model.objects[index];
    if trimmed.is_empty() || trimmed == object.name || object.sources.is_some() {
        return Cow::Borrowed(ws);
    }
    let mut changed = object.clone();
    changed.name = trimmed.to_string();
    Cow::Owned(with_object(ws, index, changed))
}

/// `editObject`: its name and details in one go.
pub fn edit_object<'a>(
    ws: &'a Workspace,
    id: &str,
    name: Option<&Value>,
    details: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let index = object_index(ws, id);
    if let Some(index) = index
        && let Some(sources) = &ws.model.objects[index].sources
    {
        // A gathered box says its name, description and external as its sources do.
        let free: Option<Map<String, Value>> = details_of(details)?.map(|d| {
            d.iter()
                .filter(|(k, _)| !matches!(k.as_str(), "description" | "external" | "technology"))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect()
        });
        let free = free.map(Value::Object);
        let mut bare = ws.clone();
        bare.model.objects[index].sources = None;
        let own_name = Value::String(bare.model.objects[index].name.clone());
        let edited = edit_object(
            &bare,
            id,
            Some(&own_name),
            Some(free.as_ref().unwrap_or(&Value::Object(Map::new()))),
        )?;
        let Cow::Owned(mut edited) = edited else {
            return Ok(Cow::Borrowed(ws));
        };
        for o in &mut edited.model.objects {
            if o.id == id {
                o.sources = Some(sources.clone());
            }
        }
        return Ok(Cow::Owned(edited));
    }
    let name = match name {
        Some(Value::String(n)) => n,
        _ => return Err(NotApplied::Odd("name is no text".into())),
    };
    let trimmed = trim(name);
    let Some(index) = index else {
        return Ok(Cow::Borrowed(ws));
    };
    if trimmed.is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    let details = details_of(details)?;
    let object = &ws.model.objects[index];
    let kind = object.kind.as_str();
    let description = match field(details, "description") {
        None => object.description.clone(),
        said => trimmed_said(said)?,
    };
    let technology = match field(details, "technology") {
        None => object.technology.clone(),
        _ if !has_technology(kind) => object.technology.clone(),
        said => trimmed_said(said)?,
    };
    let external_said = field(details, "external");
    let external = if external_said.is_none() || !can_be_external(kind) {
        object.external == Some(true)
    } else {
        external_said == Some(&Value::Bool(true))
    };
    let instances = if kind != "deploymentNode" {
        None
    } else {
        match field(details, "instances") {
            None => object.instances.clone(),
            said => tidy_instances(said),
        }
    };
    let shape_said = field(details, "shape");
    let shape = if shape_said.and_then(Value::as_str) == Some("") {
        None
    } else if among(BOX_SHAPES, shape_said) && can_have_shape(kind) {
        shape_said.and_then(Value::as_str).map(str::to_string)
    } else {
        object.shape.clone()
    };
    let columns = if shape.as_deref() != Some("table") {
        Vec::new()
    } else {
        match field(details, "columns") {
            None => object.columns.clone().unwrap_or_default(),
            said => tidy_columns(said)?,
        }
    };
    // Said, what it is in UML now (`null`: nothing); not said, as it was.
    let uml = match field(details, "uml") {
        None => object.uml.clone(),
        said => crate::uml_data::tidy_uml_element(said),
    };
    // So in SysML v2: said, what it is now (`null`: nothing); not said, as it was. What it keeps of
    // the text it was imported from stays, unless said (SysML 2/10).
    let sysml = match field(details, "sysml") {
        None => object.sysml.clone(),
        said => crate::sysml_data::kept_source(
            crate::sysml_data::tidy_element(said),
            object.sysml.as_ref(),
        ),
    };
    let fill = match &object.fill {
        Some(fill) => Some(fill.clone()),
        None if is_sticky_note(Some(object)) && shape.as_deref() != Some("stickyNote") => {
            Some("yellow".to_string())
        }
        None => None,
    };
    let mut changed = object.clone();
    changed.name = trimmed.to_string();
    changed.description = some_text(description);
    changed.technology = some_text(technology);
    changed.instances = instances;
    changed.external = external.then_some(true);
    changed.shape = shape;
    changed.columns = (!columns.is_empty()).then_some(columns);
    changed.fill = fill;
    changed.uml = uml;
    changed.sysml = sysml;
    let same = changed.fill == object.fill
        && crate::uml_data::same_uml(changed.uml.as_ref(), object.uml.as_ref())
        && crate::uml_data::same_uml(changed.sysml.as_ref(), object.sysml.as_ref())
        && changed.columns.clone().unwrap_or_default()
            == object.columns.clone().unwrap_or_default()
        && changed.shape == object.shape
        && changed.name == object.name
        && changed.description == object.description
        && changed.technology == object.technology
        && changed.instances == object.instances
        && (changed.external == Some(true)) == (object.external == Some(true));
    if same {
        return Ok(Cow::Borrowed(ws));
    }
    Ok(Cow::Owned(
        kept_attached(Cow::Owned(with_object(ws, index, changed))).into_owned(),
    ))
}

/// `setObjectIcons`.
pub fn set_object_icons<'a>(
    ws: &'a Workspace,
    id: &str,
    icons: Option<&Value>,
) -> Cow<'a, Workspace> {
    let Some(index) = object_index(ws, id) else {
        return Cow::Borrowed(ws);
    };
    let object = &ws.model.objects[index];
    if is_sticky_note(Some(object)) {
        return Cow::Borrowed(ws);
    }
    let Some(icons) = valid_icons(ws, icons) else {
        return Cow::Borrowed(ws);
    };
    if object.icons.clone().unwrap_or_default() == icons {
        return Cow::Borrowed(ws);
    }
    let mut changed = object.clone();
    changed.icons = (!icons.is_empty()).then_some(icons);
    Cow::Owned(with_object(ws, index, changed))
}

/// `setConnectionLabel`: `technology` left out keeps the one it has.
pub fn set_connection_label<'a>(
    ws: &'a Workspace,
    id: &str,
    label: Option<&Value>,
    technology: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(index) = connection_index(ws, id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let old = &ws.model.connections[index];
    let mut changed = old.clone();
    changed.label = some_text(trimmed_maybe(label)?);
    if technology.is_some() {
        changed.technology = some_text(trimmed_said(technology)?);
    }
    if changed.label == old.label && changed.technology == old.technology {
        return Ok(Cow::Borrowed(ws));
    }
    Ok(Cow::Owned(with_connection(ws, index, changed)))
}

/// `setConnectionUml`: what a connection is in UML, tidied; none, nothing in UML any more. A
/// transition's line says its parts (J105); another kind keeps the words its line has.
pub fn set_connection_uml<'a>(
    ws: &'a Workspace,
    id: &str,
    uml: Option<&Value>,
) -> Cow<'a, Workspace> {
    let Some(index) = connection_index(ws, id) else {
        return Cow::Borrowed(ws);
    };
    let old = &ws.model.connections[index];
    let typed = crate::uml_data::tidy_uml_connection(uml);
    if crate::uml_data::same_uml(typed.as_ref(), old.uml.as_ref()) {
        return Cow::Borrowed(ws);
    }
    let mut changed = old.clone();
    if crate::uml::metaclass(typed.as_ref()) == Some("Transition") {
        changed.label = some_text(
            crate::uml_data::transition_label(typed.as_ref()).map(|l| trim(&l).to_string()),
        );
    }
    changed.uml = typed;
    Cow::Owned(with_connection(ws, index, changed))
}

/// `setConnectionSysml`: what a connection is in SysML v2, as `tidySysmlConnection` keeps it;
/// `null`, nothing in SysML any more. A succession's or a transition's line says its parts; what it
/// is in UML stays as it is.
pub fn set_connection_sysml<'a>(
    ws: &'a Workspace,
    id: &str,
    sysml: Option<&Value>,
) -> Cow<'a, Workspace> {
    let Some(index) = connection_index(ws, id) else {
        return Cow::Borrowed(ws);
    };
    let old = &ws.model.connections[index];
    let typed = crate::sysml_data::tidy_connection(sysml);
    if crate::uml_data::same_uml(typed.as_ref(), old.sysml.as_ref()) {
        return Cow::Borrowed(ws);
    }
    let mut changed = old.clone();
    if crate::sysml_data::is_behaviour_line(crate::sysml_data::metaclass(typed.as_ref())) {
        changed.label =
            some_text(crate::sysml_data::line_label(typed.as_ref()).map(|l| trim(&l).to_string()));
    }
    changed.sysml = typed;
    Cow::Owned(with_connection(ws, index, changed))
}

/// `setConnectionColour` and `setConnectionLine`: one of a list, or none.
pub fn set_connection_look<'a>(
    ws: &'a Workspace,
    id: &str,
    value: Option<&Value>,
    line: bool,
) -> Cow<'a, Workspace> {
    let Some(index) = connection_index(ws, id) else {
        return Cow::Borrowed(ws);
    };
    let old = &ws.model.connections[index];
    let had = if line { &old.line } else { &old.colour };
    let wanted = value.and_then(Value::as_str);
    if value.is_none() && had.is_none()
        || value.is_some() && had.as_deref() == wanted && wanted.is_some()
    {
        return Cow::Borrowed(ws);
    }
    if value.is_some() && !among(if line { LINE_STYLES } else { LINE_COLOURS }, value) {
        return Cow::Borrowed(ws);
    }
    let mut changed = old.clone();
    let slot = if line {
        &mut changed.line
    } else {
        &mut changed.colour
    };
    *slot = wanted.map(str::to_string);
    Cow::Owned(with_connection(ws, index, changed))
}

/// `renameView`: an added view only.
pub fn rename_view<'a>(ws: &'a Workspace, id: &str, name: &str) -> Cow<'a, Workspace> {
    let Some(index) = view_index(ws, id) else {
        return Cow::Borrowed(ws);
    };
    let view = &ws.views[index];
    let trimmed = trim(name);
    if view.name.is_none()
        || view.context.is_some()
        || trimmed.is_empty()
        || view.name.as_deref() == Some(trimmed)
    {
        return Cow::Borrowed(ws);
    }
    let mut out = ws.clone();
    out.views[index].name = Some(trimmed.to_string());
    Cow::Owned(out)
}

/// `removeView`: an added view only.
pub fn remove_view<'a>(ws: &'a Workspace, id: &str) -> Cow<'a, Workspace> {
    match view_index(ws, id) {
        Some(index) if ws.views[index].name.is_some() => {
            let mut out = ws.clone();
            out.views.remove(index);
            Cow::Owned(out)
        }
        _ => Cow::Borrowed(ws),
    }
}

/// `removeConnections`: from the model and every view.
pub fn remove_connections<'a>(ws: &'a Workspace, ids: &[String]) -> Cow<'a, Workspace> {
    let gone: HashSet<String> = ws
        .model
        .connections
        .iter()
        .filter(|c| ids.contains(&c.id))
        .map(|c| c.id.clone())
        .collect();
    if gone.is_empty() {
        return Cow::Borrowed(ws);
    }
    let mut out = ws.clone();
    out.model.connections.retain(|c| !gone.contains(&c.id));
    for view in &mut out.views {
        if view.connections.iter().any(|id| gone.contains(id)) {
            view.connections.retain(|id| !gone.contains(id));
        }
    }
    let out = kept_steps(Cow::Owned(out)).into_owned();
    Cow::Owned(without_orphaned_constraints(out))
}

/// `withoutOrphanedConstraints`: a constraint on a connection that is gone goes with it (#42).
fn without_orphaned_constraints(ws: Workspace) -> Workspace {
    let connections: HashSet<&str> = ws.model.connections.iter().map(|c| c.id.as_str()).collect();
    let orphans: Vec<String> = ws
        .model
        .objects
        .iter()
        .filter(|o| {
            let uml = o.uml.as_ref();
            crate::uml::metaclass(uml) == Some("Constraint")
                && uml
                    .and_then(|u| u.get("connection"))
                    .and_then(Value::as_str)
                    .is_some_and(|c| !connections.contains(c))
        })
        .map(|o| o.id.clone())
        .collect();
    if orphans.is_empty() {
        return ws;
    }
    remove_objects(&ws, &orphans).into_owned()
}

/// `removeObjects`: with what is inside them, their connections and the views about them.
pub fn remove_objects<'a>(ws: &'a Workspace, ids: &[String]) -> Cow<'a, Workspace> {
    let gone: HashSet<String> = ws
        .model
        .objects
        .iter()
        .filter(|o| {
            ancestors(ws, Some(&o.id))
                .iter()
                .any(|a| ids.contains(&a.id))
        })
        .map(|o| o.id.clone())
        .collect();
    if gone.is_empty() {
        return Cow::Borrowed(ws);
    }
    let connections: Vec<Shared<Connection>> = ws
        .model
        .connections
        .iter()
        .filter(|c| !gone.contains(&c.from) && !gone.contains(&c.to))
        .cloned()
        .collect();
    let kept: HashSet<String> = connections.iter().map(|c| c.id.clone()).collect();
    let views: Vec<Shared<View>> = ws
        .views
        .iter()
        .filter(|v| {
            v.scope.as_ref().is_none_or(|s| !gone.contains(s))
                && v.context.as_ref().is_none_or(|c| !gone.contains(c))
        })
        .map(|v| cleared(v, &gone, &kept))
        .collect();
    let mut out = ws.clone();
    out.model.objects.retain(|o| !gone.contains(&o.id));
    out.model.connections = connections.into();
    out.views = views;
    let out = kept_steps(kept_attached(Cow::Owned(out))).into_owned();
    Cow::Owned(without_orphaned_constraints(out))
}

// ---------------------------------------------------------------------------------------------
// Changes of a view (each after `openView`, see `on_view` in events.rs).

fn with_view(ws: &Workspace, view: View) -> Workspace {
    let mut out = ws.clone();
    replace_view(&mut out, view);
    out
}

/// `addObject` on a view of no box.
#[allow(clippy::too_many_arguments)]
pub fn add_object<'a>(
    ws: &'a Workspace,
    view_id: &str,
    kind: Option<&Value>,
    name: Option<&Value>,
    details: Option<&Value>,
    at: PointArg,
    size: Option<Size>,
) -> Applied<Cow<'a, Workspace>> {
    let view = find_view(ws, view_id);
    let name = match name {
        Some(Value::String(n)) => trim(n),
        _ => return Err(NotApplied::Odd("name is no text".into())),
    };
    let Some(view) = view else {
        return Ok(Cow::Borrowed(ws));
    };
    if name.is_empty() || !among(ELEMENT_KINDS, kind) {
        return Ok(Cow::Borrowed(ws));
    }
    let parent = view.scope.clone();
    let kind = kind.and_then(Value::as_str).unwrap_or_default();
    let details = match details {
        None => None,
        given => details_of(given)?,
    };
    let id = unique_id(name, |id| object(ws, id).is_some());
    let description = trimmed_maybe(field(details, "description"))?;
    let technology = if has_technology(kind) {
        trimmed_maybe(field(details, "technology"))?
    } else {
        None
    };
    let instances = (kind == "deploymentNode")
        .then(|| tidy_instances(field(details, "instances")))
        .flatten();
    let uml = crate::uml_data::tidy_uml_element(field(details, "uml"));
    let sysml = crate::sysml_data::tidy_element(field(details, "sysml"));
    // A pseudostate or a final state (J105), a node or a package (J110) is drawn as UML draws it, a
    // SysML package as a folder (SysML 1/10), unless another outline was asked for.
    let shape_said = field(details, "shape");
    let asked = if among(BOX_SHAPES, shape_said) {
        shape_said.and_then(Value::as_str).map(str::to_string)
    } else {
        crate::uml::uml_shape(uml.as_ref())
            .or_else(|| crate::sysml_data::shape(sysml.as_ref()))
            .map(str::to_string)
    };
    let shape = asked.filter(|_| can_have_shape(kind));
    let port = crate::uml::metaclass(uml.as_ref()) == Some("Port")
        || crate::sysml_data::metaclass(sysml.as_ref()) == Some("PortUsage")
        || crate::sysml_data::is_pin(sysml.as_ref());
    let room =
        size.or_else(|| crate::uml::own_size(shape.as_deref(), uml.as_ref(), sysml.as_ref(), port));
    let columns = if shape.as_deref() == Some("table") {
        tidy_columns(field(details, "columns"))?
    } else {
        Vec::new()
    };
    let icons = if shape.as_deref() != Some("stickyNote") {
        valid_icons(ws, field(details, "icons")).unwrap_or_default()
    } else {
        Vec::new()
    };
    let object = ModelObject {
        id: id.clone(),
        kind: kind.to_string(),
        name: name.to_string(),
        description: some_text(description),
        technology: some_text(technology),
        external: (can_be_external(kind) && field(details, "external") == Some(&Value::Bool(true)))
            .then_some(true),
        shape,
        columns: (!columns.is_empty()).then_some(columns),
        inside: None,
        region: None,
        fill: None,
        icons: (!icons.is_empty()).then_some(icons),
        instances,
        uml,
        sysml,
        view_enclosing: None,
        svg: None,
        drawn_text: None,
        parent: parent.clone(),
        tags: None,
        sources: None,
    };
    // On the view inside an object, its parts fill the grid by themselves: the neighbours that
    // stand around the frame take no place in it.
    let usual = match parent {
        Some(_) => {
            let own = view.positions.keys().filter(|p| holds(ws, view, p)).count();
            Some(first_free(view, grid_slot, own, room)?)
        }
        None => None,
    };
    let mut out = ws.clone();
    out.model.objects.push(object.into());
    // A SysML parameter's pin (#103) on the frame by its direction, as an imported one: in on the
    // left, out on the right, wherever it was asked for.
    let pin = match parent {
        Some(_) => pin_on_frame(&out, view, &id, room.unwrap_or(crate::uml::PORT_SIZE)),
        None => None,
    };
    if let Some(pin) = pin {
        replace_view(&mut out, place(view, &id, Some(pin), room)?);
        return Ok(Cow::Owned(out));
    }
    let position = match wanted_place(view, at, room).or(usual) {
        Some(p) => p,
        None => first_free(view, grid_slot, view.positions.len(), room)?,
    };
    let clear = opened::clear_of_enclosing(&out, view, &id, position, room)?;
    replace_view(&mut out, place(view, &id, Some(clear), room)?);
    Ok(Cow::Owned(out))
}

/// `pinOnFrame`: where a new pin of the box a view is inside stands on its frame, after the pins on
/// the side its direction gives it (`pinSide`); none for another box.
fn pin_on_frame(ws: &Workspace, view: &View, id: &str, size: Size) -> Option<Point> {
    let made = object(ws, id)?;
    let side = crate::sysml::pin_side(made)?;
    let frame = opened::frame_of(ws, view);
    let on_side = ws
        .model
        .objects
        .iter()
        .filter(|other| {
            other.id != made.id
                && other.parent == made.parent
                && crate::uml::is_port(Some(other))
                && is_placed(view, &other.id)
                && crate::uml::port_side(frame, crate::frames::card_box(view, &other.id)) == side
        })
        .count();
    Some(crate::sysml::next_pin_place(frame, size, side, on_side))
}

/// `copyObject`: one more object like one on the view, named as its copy, in the same box; where
/// wanted when that is free, else on the next free place to the right of the first.
pub fn copy_object<'a>(
    ws: &'a Workspace,
    view_id: &str,
    id: &str,
    at: PointArg,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(found) = object(ws, id) else {
        return Ok(Cow::Borrowed(ws));
    };
    if !is_placed(view, id) {
        return Ok(Cow::Borrowed(ws));
    }
    let name = format!("{} copy", found.name);
    let copy_id = unique_id(&name, |id| object(ws, id).is_some());
    let mut copy = found.clone();
    copy.id = copy_id.clone();
    copy.name = name;
    copy.sources = None;
    let size = card_size(view, id);
    let from = view.positions[id];
    let step = 320f64.max(size.width + 100.0);
    let position = match wanted_place(view, at, Some(size)) {
        Some(p) => p,
        None => first_free(
            view,
            |index| Point {
                x: from.x + (index + 1) as f64 * step,
                y: from.y,
            },
            0,
            Some(size),
        )?,
    };
    let placed = place(view, &copy_id, Some(position), Some(size))?;
    let mut out = with_view(ws, placed);
    out.model.objects.push(copy.into());
    Ok(Cow::Owned(out))
}

/// `placeableObjects` for one object: one of the model not on the view yet that the view may
/// show; inside a deployment node also a card around its frame that can be deployed there.
pub(crate) fn placeable(ws: &Workspace, view: &View, id: &str) -> bool {
    object(ws, id).is_some_and(|o| placeable_object(ws, view, o))
}

/// `placeable` of an object at hand: the rule `placeableObjects` filters the model by.
pub(crate) fn placeable_object(ws: &Workspace, view: &View, o: &ModelObject) -> bool {
    let id = o.id.as_str();
    // A port comes with its box (J109), never by itself.
    let port = crate::uml::is_port(Some(o)) && o.parent.is_some();
    (!is_placed(view, id) && opened::can_show(ws, view, id) && !port)
        || (is_placed(view, id)
            && !view
                .deployed
                .as_ref()
                .is_some_and(|d| d.iter().any(|x| x == id))
            && opened::deploys(ws, view, id))
}

/// `placeObject`: an object of the model shown on a view. What is inside the view's box goes
/// among its parts, what is deployed in a deployment node is written down as deployed (J83).
pub fn place_object<'a>(
    ws: &'a Workspace,
    view_id: &str,
    id: &str,
    at: PointArg,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    if !placeable(ws, view, id) {
        return Ok(Cow::Borrowed(ws));
    }
    let size = crate::uml::own_size_of(object(ws, id));
    let deployed = opened::deploys(ws, view, id);
    // A card around the frame that is deployed now leaves its place there.
    let mut from = view.clone();
    from.positions.shift_remove(id);
    let usual = if opened::is_within(ws, view, id) || deployed {
        let own = from
            .positions
            .keys()
            .filter(|p| holds(ws, &from, p))
            .count();
        Some(first_free(&from, grid_slot, own, size)?)
    } else {
        None
    };
    let spot = match wanted_place(&from, at, size).or(usual) {
        Some(p) => p,
        None => first_free(&from, grid_slot, from.positions.len(), size)?,
    };
    let clear = opened::clear_of_enclosing(&opened::with_view(ws, &from), &from, id, spot, size)?;
    let mut placed = place(&from, id, Some(clear), size)?;
    if deployed {
        // Put in by hand now: no longer a card the view put around the frame by itself.
        let around: Vec<String> = placed
            .around
            .iter()
            .flatten()
            .filter(|x| *x != id)
            .cloned()
            .collect();
        placed.around = (!around.is_empty()).then_some(around);
        let mut list = view.deployed.clone().unwrap_or_default();
        list.push(id.to_string());
        placed.deployed = Some(list);
    }
    Ok(Cow::Owned(with_view(ws, placed)))
}

/// `moveObjects`: one drag; a note moved itself does not also go along with its card.
pub fn move_objects<'a>(
    ws: &'a Workspace,
    view_id: &str,
    moves: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(Value::Array(moves)) = moves else {
        return Err(NotApplied::Odd("moves are no list".into()));
    };
    let mut alone: Vec<&str> = Vec::new();
    for m in moves {
        match m.get("object") {
            Some(Value::String(id)) => alone.push(id),
            _ if m.is_null() => return Err(NotApplied::Odd("a move is null".into())),
            _ => return Err(NotApplied::Odd("a move's object is no text".into())),
        }
    }
    let mut moved = Cow::Borrowed(ws);
    for (m, id) in moves.iter().zip(&alone) {
        let next = move_object(&moved, view_id, id, m.get("to"), &alone)?;
        if let Cow::Owned(next) = next {
            moved = Cow::Owned(next);
        }
    }
    Ok(moved)
}

pub(crate) fn move_object<'a>(
    ws: &'a Workspace,
    view_id: &str,
    id: &str,
    to: Option<&Value>,
    alone: &[&str],
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(&old) = view.positions.get(id) else {
        return Ok(Cow::Borrowed(ws));
    };
    // `old.x === to.x` throws for none; what is some other value JavaScript compares by coercion.
    let position = match (to, point_arg(to)) {
        (None | Some(Value::Null), _) => return Err(NotApplied::Odd("a move to no place".into())),
        (_, PointArg::At(position)) => position,
        _ => return Err(unported("a move to what is no place")),
    };
    if old.x == position.x && old.y == position.y {
        return Ok(Cow::Borrowed(ws));
    }
    let notes: Vec<String> = notes_on(view, id)
        .into_iter()
        .filter(|n| !alone.contains(&n.as_str()))
        .collect();
    let stuck = is_attached(view, id);
    // A part in its owner's card on an interconnection view (SysML 4/10) is in neither's way.
    let nested = crate::nesting::nested_with(ws, view, id);
    let mut except: Vec<&str> = vec![id];
    except.extend(nested.iter().map(String::as_str));
    if !stuck && !is_free_of(view, position, card_size(view, id), &except) {
        return Ok(Cow::Borrowed(ws));
    }
    let mut next = view.clone();
    next.positions.insert(id.to_string(), position);
    for note in notes {
        let was = next.positions[note.as_str()];
        next.positions.insert(
            note,
            Point {
                x: was.x + position.x - old.x,
                y: was.y + position.y - old.y,
            },
        );
    }
    Ok(Cow::Owned(with_view(ws, next)))
}

/// `notePlaced`: the view with a note put at a place (when it must be free, if it is); none when it cannot go there.
fn note_placed<'v>(
    view: &'v View,
    note: &str,
    to: PointArg,
    free: bool,
) -> Applied<Option<Cow<'v, View>>> {
    let at = match to {
        PointArg::None => return Ok(Some(Cow::Borrowed(view))),
        PointArg::Bad => return Ok(None),
        PointArg::At(at) => at,
    };
    if free && !is_free(view, at, Some(note), None) {
        return Ok(None);
    }
    let Some(old) = view.positions.get(note) else {
        return Err(NotApplied::Odd("a note that is not on the view".into()));
    };
    if old.x == at.x && old.y == at.y {
        return Ok(Some(Cow::Borrowed(view)));
    }
    let mut out = view.clone();
    out.positions.insert(note.to_string(), at);
    Ok(Some(Cow::Owned(out)))
}

/// `attachNote`: a sticky note stuck on another card of a view.
pub fn attach_note<'a>(
    ws: &'a Workspace,
    view_id: &str,
    note: &str,
    on: &str,
    to: PointArg,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    if note == on || !is_placed(view, note) || !is_placed(view, on) {
        return Ok(Cow::Borrowed(ws));
    }
    if !is_sticky_note(object(ws, note)) || is_sticky_note(object(ws, on)) {
        return Ok(Cow::Borrowed(ws));
    }
    let Some(placed) = note_placed(view, note, to, false)? else {
        return Ok(Cow::Borrowed(ws));
    };
    let already = view
        .attached
        .as_ref()
        .and_then(|a| a.get(note))
        .map(String::as_str)
        == Some(on);
    if matches!(placed, Cow::Borrowed(_)) && already {
        return Ok(Cow::Borrowed(ws));
    }
    let placed = placed.into_owned();
    let mut attached = placed.attached.clone().unwrap_or_default();
    attached.insert(note.to_string(), on.to_string());
    Ok(Cow::Owned(with_view(ws, with_attached(placed, attached))))
}

/// `detachNote`: a sticky note taken off its card, at `to` or where it lies, clear of other cards.
pub fn detach_note<'a>(
    ws: &'a Workspace,
    view_id: &str,
    note: &str,
    to: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(attached) = view.attached.as_ref().filter(|a| a.contains_key(note)) else {
        return Ok(Cow::Borrowed(ws));
    };
    let mut rest = attached.clone();
    rest.shift_remove(note);
    let loose = with_attached(view.clone(), rest);
    let Some(&at) = view.positions.get(note) else {
        return Err(NotApplied::Odd(
            "a stuck note that is not on the view".into(),
        ));
    };
    // `to ?? nearest ?? at`: only `null` and a left-out `to` fall back; `to !== undefined` asks a free place.
    let target = match to {
        None | Some(Value::Null) => PointArg::At(nearest_free(&loose, note, at).unwrap_or(at)),
        given => point_arg(given),
    };
    let Some(placed) = note_placed(&loose, note, target, to.is_some())? else {
        return Ok(Cow::Borrowed(ws));
    };
    let placed = placed.into_owned();
    Ok(Cow::Owned(with_view(ws, placed)))
}

/// `canLeaveOff` on a view of no box.
pub(crate) fn can_leave_off(ws: &Workspace, view: &View, id: &str) -> Applied<bool> {
    let Some(found) = object(ws, id) else {
        return Ok(false);
    };
    if view.flow.is_some() || view.interaction.is_some() || !is_placed(view, id) {
        return Ok(false);
    }
    if let Some(context) = &view.context {
        return Ok(id != context);
    }
    if view.scope.is_some() {
        // A card from outside the frame; a part of the opened box only on an added view of it,
        // and never a port, which stands on its box's border wherever the box is (J109).
        return Ok(
            !holds(ws, view, id) || (view.name.is_some() && !crate::uml::is_port(Some(found)))
        );
    }
    Ok(view.name.is_none()
        && found.parent.is_none()
        && !is_infrastructure_node(Some(found))
        && !is_deployment_node(Some(found)))
}

/// `leaveOff`: cards left off a view, which writes them down so as not to bring them back.
pub fn leave_off<'a>(
    ws: &'a Workspace,
    view_id: &str,
    ids: &[String],
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let mut off = Vec::new();
    for id in unique(ids) {
        if can_leave_off(ws, view, &id)? {
            off.push(id);
        }
    }
    if off.is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    let gone: HashSet<String> = off.iter().cloned().collect();
    let kept: HashSet<String> = ws
        .model
        .connections
        .iter()
        .filter(|c| !gone.contains(&c.from) && !gone.contains(&c.to))
        .map(|c| c.id.clone())
        .collect();
    let mut left = without_cards(view, &gone, &kept);
    let mut left_off = view.left_off.clone().unwrap_or_default();
    left_off.extend(off);
    left.left_off = Some(left_off);
    Ok(Cow::Owned(
        kept_attached(Cow::Owned(with_view(ws, left))).into_owned(),
    ))
}

/// `showAgain`: a card left off a view shown there again.
pub fn show_again<'a>(ws: &'a Workspace, view_id: &str, id: &str) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(old) = view.left_off.as_ref().filter(|l| l.iter().any(|x| x == id)) else {
        return Ok(Cow::Borrowed(ws));
    };
    let left_off: Vec<String> = old.iter().filter(|x| *x != id).cloned().collect();
    let mut changed = view.clone();
    changed.left_off = (!left_off.is_empty()).then_some(left_off);
    let fresh = with_view(ws, changed);
    let back = sync_view(&fresh, view_id)?.into_owned();
    match find_view(&back, view_id) {
        Some(now) if !is_placed(now, id) => {
            let placed = place_object(&back, view_id, id, PointArg::None)?.into_owned();
            Ok(Cow::Owned(placed))
        }
        _ => Ok(Cow::Owned(back)),
    }
}

/// `removeCards`, "Delete" on cards of a view of no box.
pub fn remove_cards<'a>(
    ws: &'a Workspace,
    view_id: &str,
    ids: &[String],
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let index = view_index(ws, view_id).unwrap_or_default();
    // On a flow (J13) any card comes off: what it holds are the ends of its steps.
    let cards: Vec<String> = unique(ids)
        .into_iter()
        .filter(|id| {
            is_placed(view, id)
                && (view.scope.is_none()
                    || view.flow.is_some()
                    || view.interaction.is_some()
                    || holds(ws, view, id)
                    || is_infrastructure_node(object(ws, id)))
        })
        .collect();
    // The first Overview shows every box that stands in no other, also before it was opened again.
    let elsewhere = |id: &str| {
        view.scope.is_none()
            || ws
                .views
                .iter()
                .enumerate()
                .any(|(i, v)| i != index && v.scope == view.scope && is_placed(v, id))
    };
    let deleted: Vec<String> = cards
        .iter()
        .filter(|id| {
            let found = object(ws, id);
            // A port is a point of its box's border, on every view its box is on (J109): deleted.
            let bordering = crate::uml::is_port(found)
                && found.is_some_and(|o| {
                    let parent = o.parent.as_deref().unwrap_or("");
                    is_placed(view, parent) || o.parent == view.scope
                });
            if is_infrastructure_node(found) {
                !ws.views
                    .iter()
                    .enumerate()
                    .any(|(i, v)| i != index && is_placed(v, id))
            } else {
                // `objectOf(id)?.parent === view.scope`: an unknown card counts as standing in no box.
                bordering
                    || (found.and_then(|o| o.parent.as_ref()) == view.scope.as_ref()
                        && (view.name.is_none() || !elsewhere(id)))
            }
        })
        .cloned()
        .collect();
    let pruned = remove_objects(ws, &deleted);
    let Some(left) = find_view(&pruned, view_id) else {
        return Ok(pruned);
    };
    let off: HashSet<String> = cards
        .iter()
        .filter(|id| is_placed(left, id))
        .cloned()
        .collect();
    if off.is_empty() {
        return Ok(pruned);
    }
    let kept: HashSet<String> = pruned
        .model
        .connections
        .iter()
        .filter(|c| !off.contains(&c.from) && !off.contains(&c.to))
        .map(|c| c.id.clone())
        .collect();
    let left = without_cards(left, &off, &kept);
    let out = with_view(&pruned, left);
    Ok(Cow::Owned(
        kept_steps(kept_attached(Cow::Owned(out))).into_owned(),
    ))
}

/// `takeCardsOff`: cards taken off a view and nothing else: their places, sizes, frames and
/// connections, a note stuck on one. The boxes stay in the model. For what keeps a view to
/// something else (the cards of a view of an interaction to its lifelines), not for "Delete".
pub(crate) fn take_cards_off<'a>(
    ws: &'a Workspace,
    view_id: &str,
    ids: &[String],
) -> Cow<'a, Workspace> {
    let Some(view) = find_view(ws, view_id) else {
        return Cow::Borrowed(ws);
    };
    let gone: HashSet<String> = ids
        .iter()
        .filter(|id| is_placed(view, id))
        .cloned()
        .collect();
    if gone.is_empty() {
        return Cow::Borrowed(ws);
    }
    let kept: HashSet<String> = ws
        .model
        .connections
        .iter()
        .filter(|c| !gone.contains(&c.from) && !gone.contains(&c.to))
        .map(|c| c.id.clone())
        .collect();
    let out = with_view(ws, without_cards(view, &gone, &kept));
    Cow::Owned(kept_attached(Cow::Owned(out)).into_owned())
}

/// `resizeCard`: another size for one card, and another place with it; refused where it would not be free.
pub fn resize_card<'a>(
    ws: &'a Workspace,
    view_id: &str,
    id: &str,
    size: Option<&Value>,
    to: PointArg,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(&old) = view.positions.get(id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(size) = size_arg(size) else {
        return Ok(Cow::Borrowed(ws));
    };
    let position = match to {
        PointArg::At(p) => p,
        _ => old,
    };
    let before = card_size(view, id);
    let same = before.width == size.width
        && before.height == size.height
        && old.x == position.x
        && old.y == position.y;
    if same || !is_free(view, position, Some(id), Some(size)) {
        return Ok(Cow::Borrowed(ws));
    }
    let mut moved = view.clone();
    moved.positions.insert(id.to_string(), position);
    Ok(Cow::Owned(with_view(ws, with_size(moved, id, size))))
}

// ---------------------------------------------------------------------------------------------
// Added views, flows and connections.

/// The number of `prefix<digits>` (`view-3`, `s2`) as `Number(/^prefix(\d+)$/.exec(id)?.[1] ?? 0)`;
/// a number too large to count exactly is not ported.
pub(crate) fn numbered(id: &str, prefix: &str) -> Applied<f64> {
    let Some(digits) = id.strip_prefix(prefix) else {
        return Ok(0.0);
    };
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Ok(0.0);
    }
    let n: f64 = digits.parse().unwrap_or(f64::INFINITY);
    if n >= 1e15 {
        return Err(unported("an id numbered past what counts exactly"));
    }
    Ok(n)
}

fn next_number(ids: impl Iterator<Item = Applied<f64>>) -> Applied<String> {
    let mut highest = 0.0_f64;
    for n in ids {
        highest = highest.max(n?);
    }
    Ok(format!("{}", highest as u64 + 1))
}

/// The id of a view to add (`nextViewId`): past every number a view has.
pub(crate) fn next_view_id(ws: &Workspace) -> Applied<String> {
    Ok(format!(
        "view-{}",
        next_number(ws.views.iter().map(|v| numbered(&v.id, "view-")))?
    ))
}

/// `addView`: one more view of the box a view is about, empty or a copy of it.
pub fn add_view<'a>(
    ws: &'a Workspace,
    like_id: &str,
    name: &str,
    copy: bool,
) -> Applied<Cow<'a, Workspace>> {
    let Some(like) = find_view(ws, like_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let trimmed = trim(name);
    if trimmed.is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    let mut view = View::new(&next_view_id(ws)?);
    view.name = Some(trimmed.to_string());
    view.scope = like.scope.clone();
    if copy {
        view.positions = like.positions.clone();
        view.connections = like.connections.clone();
        view.sizes = like.sizes.clone();
        view.groups = like.groups.clone();
        view.attached = like.attached.clone();
        view.notation = like.notation.clone();
    }
    let mut out = ws.clone();
    out.views.push(view.into());
    Ok(Cow::Owned(out))
}

/// `addFlow`: an added view that is a flow, with no steps.
pub fn add_flow<'a>(ws: &'a Workspace, like_id: &str, name: &str) -> Applied<Cow<'a, Workspace>> {
    let Cow::Owned(mut added) = add_view(ws, like_id, name, false)? else {
        return Ok(Cow::Borrowed(ws));
    };
    if let Some(made) = added.views.last_mut() {
        made.flow = Some(crate::model::Flow {
            steps: Vec::new(),
            style: None,
        });
    }
    Ok(Cow::Owned(added))
}

/// `withStepDetails`: a step with a text and details, tidied.
fn with_step_details(
    step: &FlowStep,
    text: &str,
    technology: Option<&Value>,
    reverse: Option<&Value>,
) -> Applied<FlowStep> {
    let technology = match technology {
        None => step.technology.clone(),
        said => trimmed_said(said)?,
    };
    let reverse = match reverse {
        None => step.reverse == Some(true),
        said => crate::event::truthy(said),
    };
    Ok(FlowStep {
        id: step.id.clone(),
        connection: step.connection.clone(),
        text: trim(text).to_string(),
        technology: some_text(technology),
        reverse: reverse.then_some(true),
    })
}

fn with_steps(ws: &Workspace, view: &View, steps: Vec<FlowStep>) -> Workspace {
    let mut changed = view.clone();
    if let Some(flow) = changed.flow.as_mut() {
        flow.steps = steps;
    }
    with_view(ws, changed)
}

/// `setFlowStyle`: collaboration or sequence.
pub fn set_flow_style<'a>(
    ws: &'a Workspace,
    view_id: &str,
    style: Option<&Value>,
) -> Cow<'a, Workspace> {
    let Some(view) = find_view(ws, view_id) else {
        return Cow::Borrowed(ws);
    };
    let Some(flow) = &view.flow else {
        return Cow::Borrowed(ws);
    };
    let Some(style) = style
        .and_then(Value::as_str)
        .filter(|s| *s == "collaboration" || *s == "sequence")
    else {
        return Cow::Borrowed(ws);
    };
    if flow.style.as_deref().unwrap_or("collaboration") == style {
        return Cow::Borrowed(ws);
    }
    let mut changed = view.clone();
    if let Some(flow) = changed.flow.as_mut() {
        flow.style = (style == "sequence").then(|| style.to_string());
    }
    Cow::Owned(with_view(ws, changed))
}

/// The place in the order a step is put at: `Math.floor` of a finite number, between the bounds.
fn step_place(position: Option<&Value>, len: usize, last: usize) -> Option<usize> {
    let n = position.and_then(Value::as_f64).filter(|n| n.is_finite())?;
    Some(n.floor().max(0.0).min(last as f64) as usize).map(|at| at.min(len))
}

/// `addFlowStep`: a step along a connection whose ends can both stand on the flow; its ends come onto it.
#[allow(clippy::too_many_arguments)]
pub fn add_flow_step<'a>(
    ws: &'a Workspace,
    view_id: &str,
    connection: &str,
    text: &str,
    technology: Option<&Value>,
    reverse: Option<&Value>,
    position: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(flow) = &view.flow else {
        return Ok(Cow::Borrowed(ws));
    };
    // `flowSteppable`: on a flow inside a box neither end may be that box or what it stands in.
    let shows = |id: &str| object(ws, id).is_some() && opened::can_show(ws, view, id);
    let steppable = ws
        .model
        .connections
        .iter()
        .any(|c| c.id == connection && shows(&c.from) && shows(&c.to));
    if trim(text).is_empty() || !steppable {
        return Ok(Cow::Borrowed(ws));
    }
    let id = format!(
        "s{}",
        next_number(flow.steps.iter().map(|s| numbered(&s.id, "s")))?
    );
    let bare = FlowStep {
        id,
        connection: connection.to_string(),
        text: text.to_string(),
        technology: None,
        reverse: None,
    };
    let step = with_step_details(&bare, text, technology, reverse)?;
    let (from, to) = step_ends(ws, &step).expect("a steppable connection is there");
    let mut placed = Cow::Borrowed(ws);
    for end in [from, to] {
        let on = find_view(&placed, view_id).is_some_and(|v| is_placed(v, &end));
        if !on && let Cow::Owned(next) = place_object(&placed, view_id, &end, PointArg::None)? {
            placed = Cow::Owned(next);
        }
    }
    let steps = &flow.steps;
    let at = step_place(position, steps.len(), steps.len()).unwrap_or(steps.len());
    let mut next: Vec<FlowStep> = steps[..at].to_vec();
    next.push(step);
    next.extend_from_slice(&steps[at..]);
    let now = find_view(&placed, view_id)
        .expect("the flow is there")
        .clone();
    Ok(Cow::Owned(with_steps(&placed, &now, next)))
}

/// `editFlowStep`: a step's text, technology or way round.
pub fn edit_flow_step<'a>(
    ws: &'a Workspace,
    view_id: &str,
    step_id: &str,
    text: &str,
    technology: Option<&Value>,
    reverse: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(flow) = &view.flow else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(old) = flow.steps.iter().find(|s| s.id == step_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    if trim(text).is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    let changed = with_step_details(old, text, technology, reverse)?;
    if changed.text == old.text
        && changed.technology == old.technology
        && changed.reverse == old.reverse
    {
        return Ok(Cow::Borrowed(ws));
    }
    let steps = flow
        .steps
        .iter()
        .map(|s| {
            if s.id == step_id {
                changed.clone()
            } else {
                s.clone()
            }
        })
        .collect();
    Ok(Cow::Owned(with_steps(ws, view, steps)))
}

/// `moveFlowStep`: a step at another place in the order.
pub fn move_flow_step<'a>(
    ws: &'a Workspace,
    view_id: &str,
    step_id: &str,
    position: Option<&Value>,
) -> Cow<'a, Workspace> {
    let Some(view) = find_view(ws, view_id) else {
        return Cow::Borrowed(ws);
    };
    let steps = view
        .flow
        .as_ref()
        .map(|f| f.steps.as_slice())
        .unwrap_or_default();
    let Some(from) = steps.iter().position(|s| s.id == step_id) else {
        return Cow::Borrowed(ws);
    };
    let Some(to) = step_place(position, steps.len(), steps.len() - 1) else {
        return Cow::Borrowed(ws);
    };
    if to == from {
        return Cow::Borrowed(ws);
    }
    let mut rest: Vec<FlowStep> = steps.to_vec();
    let moved = rest.remove(from);
    rest.insert(to, moved);
    Cow::Owned(with_steps(ws, view, rest))
}

/// `removeFlowStep`: a step, and its cards no other step of the flow goes through.
pub fn remove_flow_step<'a>(
    ws: &'a Workspace,
    view_id: &str,
    step_id: &str,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let steps = view
        .flow
        .as_ref()
        .map(|f| f.steps.as_slice())
        .unwrap_or_default();
    let Some(step) = steps.iter().find(|s| s.id == step_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    // `stepOnlyEnds`: its ends that no other step goes through.
    let alone: Vec<String> = match step_ends(ws, step) {
        None => Vec::new(),
        Some((from, to)) => {
            let others: HashSet<String> = steps
                .iter()
                .filter(|s| s.id != step.id)
                .filter_map(|s| step_ends(ws, s))
                .flat_map(|(a, b)| [a, b])
                .collect();
            unique(&[from, to])
                .into_iter()
                .filter(|id| !others.contains(id))
                .collect()
        }
    };
    let left: Vec<FlowStep> = steps.iter().filter(|s| s.id != step_id).cloned().collect();
    let without = with_steps(ws, view, left);
    // `takeCardsOff`.
    let now = find_view(&without, view_id).expect("the flow is there");
    let gone: HashSet<String> = alone.into_iter().filter(|id| is_placed(now, id)).collect();
    if gone.is_empty() {
        return Ok(Cow::Owned(without));
    }
    let kept: HashSet<String> = without
        .model
        .connections
        .iter()
        .filter(|c| !gone.contains(&c.from) && !gone.contains(&c.to))
        .map(|c| c.id.clone())
        .collect();
    let off = without_cards(now, &gone, &kept);
    Ok(Cow::Owned(
        kept_attached(Cow::Owned(with_view(&without, off))).into_owned(),
    ))
}

/// The id of a new line: `c` and how many there are with it, or the next that none has.
fn next_line_id(lines: &[Shared<Connection>]) -> String {
    let mut n = lines.len() + 1;
    let first = format!("c{n}");
    crate::work::did(lines.len());
    if !lines.iter().any(|line| line.id == first) {
        return first;
    }
    let taken: HashSet<&str> = lines.iter().map(|line| line.id.as_str()).collect();
    while taken.contains(format!("c{n}").as_str()) {
        n += 1;
    }
    format!("c{n}")
}

/// `connect`: a connection between two cards of a view, drawn on it.
pub fn connect<'a>(
    ws: &'a Workspace,
    view_id: &str,
    from: &str,
    to: &str,
    label: Option<&Value>,
    uml: Option<&Value>,
    sysml: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    // `connectable`: on the view inside a box one end at least has to be inside that box.
    if view.flow.is_some()
        || view.interaction.is_some()
        || !is_placed(view, from)
        || !is_placed(view, to)
        || !(view.scope.is_none() || holds(ws, view, from) || holds(ws, view, to))
    {
        return Ok(Cow::Borrowed(ws));
    }
    let id = next_line_id(&ws.model.connections);
    let typed = crate::uml_data::tidy_uml_connection(uml);
    let system = crate::sysml_data::tidy_connection(sysml);
    // A transition's line says its parts (J105), whatever label was given; a SysML succession or
    // transition too (SysML 6/10).
    let said = if crate::uml::metaclass(typed.as_ref()) == Some("Transition") {
        crate::uml_data::transition_label(typed.as_ref())
    } else if crate::sysml_data::is_behaviour_line(crate::sysml_data::metaclass(system.as_ref())) {
        crate::sysml_data::line_label(system.as_ref())
    } else {
        trimmed_maybe(label)?
    };
    let connection = Connection {
        id,
        from: from.to_string(),
        to: to.to_string(),
        label: some_text(said.map(|s| trim(&s).to_string())),
        technology: None,
        colour: None,
        line: None,
        uml: typed,
        sysml: system,
        constraints: None,
        messages: None,
        sources: None,
    };
    let mut drawn = view.clone();
    drawn.connections.push(connection.id.clone());
    let mut out = with_view(ws, drawn);
    out.model.connections.push(connection.into());
    Ok(Cow::Owned(out))
}

// ---------------------------------------------------------------------------------------------
// Moving a box into another (J121), changing its kind (#58, J122), arranging a view.

/// A view after a box moved or changed its kind (`afterMove`): without the cards it may no longer
/// show and without `take_off`, its frames holding only what is inside its box, its node
/// deploying only what it may.
fn after_move(ws: &Workspace, view: &Shared<View>, take_off: Option<&str>) -> Shared<View> {
    let gone: HashSet<String> = view
        .positions
        .keys()
        .filter(|id| Some(id.as_str()) == take_off || !opened::can_show(ws, view, id))
        .cloned()
        .collect();
    // Asked of every view, of which a box that moves leaves few: the connections are gone through
    // for those alone.
    let kept = || -> HashSet<String> {
        crate::work::did(ws.model.connections.len());
        let left = ws.model.connections.iter();
        left.filter(|c| !gone.contains(&c.from) && !gone.contains(&c.to))
            .map(|c| c.id.clone())
            .collect()
    };
    let mut after = if gone.is_empty() {
        view.clone()
    } else {
        without_cards(view, &gone, &kept()).into()
    };
    if after.scope.is_some()
        && let Some(groups) = &after.groups
    {
        let outside: HashSet<String> = groups
            .iter()
            .flat_map(|g| g.members.iter())
            .filter(|id| !holds(ws, &after, id))
            .cloned()
            .collect();
        if !outside.is_empty() {
            let left = frames::without(groups, &outside);
            after.groups = (!left.is_empty()).then(|| left.into());
        }
    }
    if let Some(deployed) = &after.deployed
        && !deployed.iter().all(|id| opened::deploys(ws, &after, id))
    {
        let left: Vec<String> = deployed
            .iter()
            .filter(|id| opened::deploys(ws, &after, id))
            .cloned()
            .collect();
        after.deployed = (!left.is_empty()).then_some(left);
    }
    after
}

/// `canMoveInto`: both are there, it is not there already, and `into` is neither the box nor inside it.
pub(crate) fn can_move_into(ws: &Workspace, id: &str, into: Option<&str>) -> bool {
    let Some(found) = object(ws, id) else {
        return false;
    };
    if found.parent.as_deref() == into {
        return false;
    }
    let Some(into) = into else {
        return true;
    };
    object(ws, into).is_some() && !ancestors(ws, Some(into)).iter().any(|a| a.id == id)
}

/// `moveInto`: a box moved into another (`into`), or out to the top; it keeps its id, parts and connections.
pub fn move_into<'a>(
    ws: &'a Workspace,
    id: &str,
    into: Option<&str>,
) -> Applied<Cow<'a, Workspace>> {
    if !can_move_into(ws, id, into) {
        return Ok(Cow::Borrowed(ws));
    }
    let from = object(ws, id).and_then(|o| o.parent.clone());
    let mut moved = ws.clone();
    if let Some(index) = object_index(&moved, id) {
        moved.model.objects[index].parent = into.map(str::to_string);
    }
    // The first view of the box it stood in: no longer its home.
    let home = |w: &Workspace, scope: Option<&str>| -> Option<String> {
        match scope {
            None => find_view(w, ROOT_VIEW_ID).map(|v| v.id.clone()),
            Some(scope) => opened::find_view_inside(w, scope).map(|v| v.id.clone()),
        }
    };
    let left = home(&moved, from.as_deref());
    let views: Vec<Shared<View>> = moved
        .views
        .iter()
        .map(|view| {
            let take_off = (Some(&view.id) == left.as_ref()).then_some(id);
            after_move(&moved, view, take_off)
        })
        .collect();
    moved.views = views;
    // The first view of the box it goes into: placed among the parts, as one made there is.
    if let Some(into) = into {
        opened::ensure_view_inside(&mut moved, into);
        let arrived = opened::find_view_inside(&moved, into)
            .expect("the view inside was just made")
            .clone();
        if is_placed(&arrived, id) {
            let taken = after_move(&moved, &arrived.clone().into(), Some(id));
            replace_view(&mut moved, taken.into_inner());
        }
        if let Cow::Owned(placed) = place_object(&moved, &arrived.id, id, PointArg::None)? {
            moved = placed;
        }
    }
    for view_id in [left, home(&moved, into)].into_iter().flatten() {
        if let Cow::Owned(synced) = sync_view(&moved, &view_id)? {
            moved = synced;
        }
    }
    Ok(Cow::Owned(
        kept_steps(kept_attached(Cow::Owned(moved))).into_owned(),
    ))
}

/// What an `objectKindChanged` names: its kind and what it says with it (`kindOf`).
pub struct BoxKind<'e> {
    pub kind: Option<&'e Value>,
    pub shape: Option<&'e Value>,
    pub pseudostate: Option<&'e Value>,
    pub technology: Option<&'e Value>,
    pub icon: Option<&'e Value>,
    /// Its UML metaclass (J105 to J116).
    pub uml: Option<&'e Value>,
    /// Its SysML metaclass (SysML 1/10).
    pub sysml: Option<&'e Value>,
}

/// `words` of `kindInWords`: "softwareSystem" as "software system".
fn camel_words(name: &str) -> String {
    let chars: Vec<char> = name.chars().collect();
    let mut out = String::with_capacity(name.len() + 4);
    let mut i = 0;
    while i < chars.len() {
        if chars[i].is_ascii_lowercase()
            && chars
                .get(i + 1)
                .is_some_and(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
        {
            out.push(chars[i]);
            out.push(' ');
            out.push(chars[i + 1]);
            i += 2;
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }
    crate::js::lower(&out)
}

/// What a kind is called in words (`KIND` of `kindInWords`); one that is none `undefined`.
fn kind_named(kind: &str) -> &'static str {
    match kind {
        "box" => "box",
        "person" => "person",
        "softwareSystem" => "software system",
        "container" => "container",
        "component" => "component",
        "code" => "code element",
        "infrastructureNode" => "infrastructure node",
        "deploymentNode" => "deployment node",
        _ => "undefined",
    }
}

/// A metaclass or a kind as a text, for `words`: what is no text the core does not say.
fn said_text<'v>(value: Option<&'v Value>, what: &str) -> Applied<Option<&'v str>> {
    match value {
        None => Ok(None),
        Some(Value::String(text)) => Ok(Some(text)),
        Some(_) => Err(unported(&format!("{what} that is no text, in words"))),
    }
}

/// `kindInWords`: what a box is, in words, with its article: "a software system", "an
/// infrastructure node", "a container drawn as a cylinder", "a UML initial pseudostate".
pub(crate) fn kind_in_words(
    kind: &str,
    shape: Option<&str>,
    uml: Option<&Value>,
    sysml: Option<&Value>,
    drawn: bool,
) -> Applied<String> {
    if drawn {
        return Ok("a drawing".into());
    }
    let said = if let Some(uml) = uml {
        let metaclass = said_text(uml.get("metaclass"), "a UML metaclass")?;
        let kind = match uml.get("kind") {
            None | Some(Value::Null) => None,
            Some(Value::String(k)) if k.is_empty() => None,
            other => said_text(other, "a pseudostate's kind")?,
        };
        let metaclass =
            metaclass.ok_or_else(|| unported("a UML box without its metaclass, in words"))?;
        format!(
            "UML {}{}",
            kind.map(|k| format!("{} ", camel_words(k)))
                .unwrap_or_default(),
            camel_words(metaclass)
        )
    } else if let Some(sysml) = sysml {
        let metaclass = said_text(sysml.get("metaclass"), "a SysML metaclass")?
            .ok_or_else(|| unported("a SysML box without its metaclass, in words"))?;
        format!("SysML {}", camel_words(metaclass))
    } else {
        match shape {
            None => kind_named(kind).to_string(),
            Some(shape) if kind == "box" => camel_words(shape),
            Some(shape) => format!("{} drawn as a {}", kind_named(kind), camel_words(shape)),
        }
    };
    let vowel = said
        .chars()
        .next()
        .is_some_and(|c| matches!(c.to_ascii_lowercase(), 'a' | 'e' | 'i' | 'o' | 'u'));
    let article = if vowel && !said.starts_with("UML") {
        "an"
    } else {
        "a"
    };
    Ok(format!("{article} {said}"))
}

/// `kindInWords` of a box of the model.
pub(crate) fn object_kind_in_words(o: &ModelObject) -> Applied<String> {
    kind_in_words(
        &o.kind,
        o.shape.as_deref(),
        o.uml.as_ref(),
        o.sysml.as_ref(),
        o.svg.is_some(),
    )
}

/// `capital`: its first letter upper case (`charAt(0).toUpperCase()`).
fn capital(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

/// `kindChangeProblem`: why a box cannot become that kind, in the model's words; none when it can.
pub(crate) fn kind_change_problem(
    ws: &Workspace,
    id: &str,
    to: &BoxKind,
) -> Applied<Option<String>> {
    kind_change_problem_said(ws, id, to, true)
}

/// `kindChangeProblem`, said in words only where `say`: the reducer asks only whether there is one,
/// and the words of a box (`kindInWords`) can be what the core does not say.
fn kind_change_problem_said(
    ws: &Workspace,
    id: &str,
    to: &BoxKind,
    say: bool,
) -> Applied<Option<String>> {
    let Some(found) = object(ws, id) else {
        return Ok(Some(format!("There is no box {id}.")));
    };
    if !among(ELEMENT_KINDS, to.kind) {
        let said = to
            .kind
            .map_or("undefined".to_string(), crate::js::value_string);
        return Ok(Some(format!("There is no kind {said}.")));
    }
    let kind = to.kind.and_then(Value::as_str).unwrap_or_default();
    let kind_alone =
        || -> Applied<String> { Ok(capital(&kind_in_words(kind, None, None, None, false)?)) };
    if let Some(shape) = to.shape
        && !among(BOX_SHAPES, Some(shape))
    {
        return Ok(Some(format!(
            "There is no outline {}.",
            crate::js::value_string(shape)
        )));
    }
    if to.shape.is_some() && !can_have_shape(kind) {
        return Ok(Some(format!(
            "{} has no outline of its own.",
            kind_alone()?
        )));
    }
    let technology = trimmed_said(to.technology)?;
    if technology.as_deref().is_some_and(|t| !t.is_empty()) && !has_technology(kind) {
        return Ok(Some(format!("{} has no technology.", kind_alone()?)));
    }
    let metaclass = to.uml.map(|u| u.as_str());
    if let Some(said) = metaclass
        && !said.is_some_and(|m| crate::uml_data::UML_METACLASSES.contains(&m))
    {
        let said = crate::js::value_string(to.uml.expect("a metaclass given"));
        return Ok(Some(format!("There is no UML metaclass {said}.")));
    }
    let pseudostate = metaclass == Some(Some("Pseudostate"));
    let kind_said = to.pseudostate.and_then(Value::as_str);
    if pseudostate && !kind_said.is_some_and(|k| crate::uml_data::PSEUDOSTATE_KINDS.contains(&k)) {
        return Ok(Some(
            "A pseudostate needs its kind: initial, choice, fork, join and so on.".into(),
        ));
    }
    // `to.uml !== 'Pseudostate' && to.pseudostate !== undefined`: a kind only a pseudostate has.
    if !pseudostate && to.pseudostate.is_some() {
        return Ok(Some("Only a pseudostate has a kind.".into()));
    }
    let system = to.sysml.map(|s| s.as_str());
    if let Some(said) = system
        && !said.is_some_and(crate::sysml_data::is_metaclass)
    {
        let said = crate::js::value_string(to.sysml.expect("a metaclass given"));
        return Ok(Some(format!("There is no SysML metaclass {said}.")));
    }
    // `sameKind`: the box is that kind already.
    let icon_same = match to.icon {
        None => true,
        Some(icon) => found
            .icons
            .as_ref()
            .and_then(|i| i.first())
            .is_some_and(|first| icon.as_str() == Some(first.as_str())),
    };
    let technology_same = technology
        .as_deref()
        .is_none_or(|t| found.technology.as_deref().unwrap_or("") == t);
    if found.svg.is_none()
        && found.kind == kind
        && found.shape.as_deref() == to.shape.and_then(Value::as_str)
        && crate::uml::metaclass(found.uml.as_ref()) == metaclass.flatten()
        && (found.uml.is_some() || metaclass.is_none())
        && found
            .uml
            .as_ref()
            .and_then(|u| u.get("kind"))
            .and_then(Value::as_str)
            == kind_said
        && (found.uml.as_ref().is_some_and(|u| u.get("kind").is_some()) || to.pseudostate.is_none())
        && crate::sysml_data::metaclass(found.sysml.as_ref()) == system.flatten()
        && icon_same
        && technology_same
    {
        if !say {
            return Ok(Some(String::new()));
        }
        return Ok(Some(format!(
            "\"{}\" is {} already.",
            found.name,
            object_kind_in_words(found)?
        )));
    }
    if let Some(sources) = &found.sources {
        if !say {
            return Ok(Some(String::new()));
        }
        let Some(first) = sources.first() else {
            return Err(NotApplied::Odd("a box gathered from no source".into()));
        };
        return Ok(Some(format!(
            "\"{}\" is gathered from \"{}\": its kind is what its source says.",
            found.name, first.workspace_name
        )));
    }
    // A port stands on the border of a box: not on one that stands in none (J109).
    let port = metaclass == Some(Some("Port")) || system == Some(Some("PortUsage"));
    if port && found.parent.is_none() {
        return Ok(Some(format!(
            "A port stands on the border of a box, and \"{}\" stands in none.",
            found.name
        )));
    }
    let parts = ws
        .model
        .objects
        .iter()
        .filter(|o| o.parent.as_deref() == Some(id))
        .count();
    // A sticky note and a port hold nothing.
    let holds_nothing = if to.shape.and_then(Value::as_str) == Some("stickyNote") {
        Some("a sticky note")
    } else if port {
        Some("a port")
    } else {
        None
    };
    if let Some(nothing) = holds_nothing
        && parts > 0
    {
        return Ok(Some(format!(
            "\"{}\" holds {parts} {}, and {nothing} holds none.",
            found.name,
            if parts == 1 { "box" } else { "boxes" }
        )));
    }
    Ok(None)
}

/// `droppedByKindChange`: what a box lost when it became another kind, in words.
pub(crate) fn dropped_by_kind_change(before: &ModelObject, after: &ModelObject) -> Vec<String> {
    let mut dropped = Vec::new();
    if let (Some(technology), None) = (&before.technology, &after.technology) {
        dropped.push(format!("its technology \"{technology}\""));
    }
    if before.external == Some(true) && after.external != Some(true) {
        dropped.push("\"external\"".into());
    }
    if let (Some(instances), None) = (&before.instances, &after.instances) {
        dropped.push(format!("its instances \"{instances}\""));
    }
    if before.columns.is_some() && after.columns.is_none() {
        dropped.push("its columns".into());
    }
    // The keys of its data but those that say what it is.
    let kept = |data: Option<&Value>, what: &[&str]| -> Vec<String> {
        data.and_then(Value::as_object)
            .map(|fields| {
                fields
                    .keys()
                    .filter(|key| !what.contains(&key.as_str()))
                    .cloned()
                    .collect()
            })
            .unwrap_or_default()
    };
    for (was, now, said) in [
        (before.uml.as_ref(), after.uml.as_ref(), "UML"),
        (before.sysml.as_ref(), after.sysml.as_ref(), "SysML"),
    ] {
        let Some(was) = was else { continue };
        let what: &[&str] = if said == "UML" {
            &["metaclass", "kind"]
        } else {
            &["metaclass"]
        };
        let had = kept(Some(was), what);
        let has = kept(now, what);
        let lost = had.iter().any(|key| !has.contains(key));
        if now.is_none() && !had.is_empty() {
            dropped.push(format!("its {said} data"));
        } else if lost {
            dropped.push(format!("some of its {said} data"));
        }
    }
    dropped
}

/// `changeKind`: a box made another kind; what the new kind cannot carry goes.
pub fn change_kind<'a>(ws: &'a Workspace, id: &str, to: &BoxKind) -> Applied<Cow<'a, Workspace>> {
    if kind_change_problem_said(ws, id, to, false)?.is_some() {
        return Ok(Cow::Borrowed(ws));
    }
    if to.icon.is_some_and(|i| !i.is_string()) {
        return Err(unported("an icon that is no text"));
    }
    let index = object_index(ws, id).expect("a box that is there");
    let found = &ws.model.objects[index];
    let kind = to.kind.and_then(Value::as_str).unwrap_or_default();
    let said = trimmed_said(to.technology)?.filter(|t| !t.is_empty());
    let mut changed = found.clone();
    changed.kind = kind.to_string();
    changed.technology = if !has_technology(kind) {
        None
    } else {
        said.or_else(|| found.technology.clone())
    };
    changed.external = (found.external == Some(true) && can_be_external(kind)).then_some(true);
    changed.shape = if can_have_shape(kind) {
        to.shape.and_then(Value::as_str).map(str::to_string)
    } else {
        None
    };
    changed.columns = if changed.shape.as_deref() == Some("table") {
        found.columns.clone()
    } else {
        None
    };
    changed.instances = if kind == "deploymentNode" {
        found.instances.clone()
    } else {
        None
    };
    // Its UML: the parts the new metaclass has too stay (`tidyUmlElement`).
    changed.uml = to.uml.and_then(|metaclass| {
        let mut said = found
            .uml
            .as_ref()
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        said.insert("metaclass".into(), metaclass.clone());
        match to.pseudostate {
            Some(kind) => said.insert("kind".into(), kind.clone()),
            None => said.shift_remove("kind"),
        };
        crate::uml_data::tidy_uml_element(Some(&Value::Object(said)))
    });
    // So its SysML (`tidySysmlElement`).
    changed.sysml = to.sysml.and_then(|metaclass| {
        let mut said = found
            .sysml
            .as_ref()
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        said.insert("metaclass".into(), metaclass.clone());
        crate::sysml_data::tidy_element(Some(&Value::Object(said)))
    });
    changed.svg = None;
    changed.icons = match to.icon.and_then(Value::as_str) {
        Some(icon) => Some(vec![icon.to_string()]),
        None => found.icons.clone(),
    };
    let mut after = ws.clone();
    after.model.objects[index] = changed;
    let views: Vec<Shared<View>> = after
        .views
        .iter()
        .map(|view| after_move(&after, view, None))
        .collect();
    after.views = views;
    let home = match &found.parent {
        None => find_view(&after, ROOT_VIEW_ID).map(|v| v.id.clone()),
        Some(parent) => opened::find_view_inside(&after, parent).map(|v| v.id.clone()),
    };
    let own = opened::find_view_inside(&after, id).map(|v| v.id.clone());
    for view_id in [home, own].into_iter().flatten() {
        if let Cow::Owned(synced) = sync_view(&after, &view_id)? {
            after = synced;
        }
    }
    Ok(Cow::Owned(
        kept_steps(kept_attached(Cow::Owned(after))).into_owned(),
    ))
}

/// `arrangeView`: cards of a view at new places with new sizes, all in one change; refused whole
/// when one is not on the view, is listed twice, has no place or size, or two cards come too close;
/// a part and the owner's card it stands in on an interconnection view lie on each other by design.
pub fn arrange_view<'a>(
    ws: &'a Workspace,
    view_id: &str,
    cards: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let cards = match cards {
        Some(Value::Array(cards)) => cards,
        // JavaScript walks a text letter by letter.
        Some(Value::String(_)) => return Err(unported("cards that are a text")),
        _ => return Err(NotApplied::Odd("cards are no list".into())),
    };
    let mut listed: HashSet<&str> = HashSet::default();
    let mut arranged = view.clone();
    let mut sizes = view.sizes.clone().unwrap_or_default();
    let mut changed = false;
    for card in cards {
        if card.is_null() {
            return Err(NotApplied::Odd("a card that is null".into()));
        }
        let Some(id) = card.get("object").and_then(Value::as_str) else {
            return Err(unported("a card that is named by no text"));
        };
        if !is_placed(view, id) || listed.contains(id) {
            return Ok(Cow::Borrowed(ws));
        }
        let to = match card.get("to") {
            None | Some(Value::Null) => return Err(NotApplied::Odd("a card to no place".into())),
            Some(to) => to,
        };
        let (Some(x), Some(y)) = (
            to.get("x").and_then(Value::as_f64),
            to.get("y").and_then(Value::as_f64),
        ) else {
            return Ok(Cow::Borrowed(ws));
        };
        let Some(size) = size_arg(card.get("size")) else {
            return Ok(Cow::Borrowed(ws));
        };
        listed.insert(id);
        let old = arranged.positions[id];
        let old_size = card_size(view, id);
        if old.x != x || old.y != y || old_size != size {
            changed = true;
        }
        arranged.positions.insert(id.to_string(), Point { x, y });
        if size == CARD {
            sizes.shift_remove(id);
        } else {
            sizes.insert(id.to_string(), size);
        }
    }
    if !changed {
        return Ok(Cow::Borrowed(ws));
    }
    arranged.sizes = (!sizes.is_empty()).then_some(sizes);
    // A note stuck on a card may lie over any card.
    let ids: Vec<&String> = arranged
        .positions
        .keys()
        .filter(|id| !is_attached(&arranged, id))
        .collect();
    let nested = crate::nesting::nested_cards(ws, &arranged);
    let boxes: Vec<frames::Rect> = ids
        .iter()
        .map(|id| frames::card_box(&arranged, id))
        .collect();
    let mut places = ByPlace::default();
    for (i, card) in boxes.iter().enumerate() {
        places.put(*card, i);
    }
    let place = |card: &frames::Rect| {
        let (x, y) = (card.x, card.y);
        let size = Size {
            width: card.width,
            height: card.height,
        };
        (Point { x, y }, size)
    };
    for (i, a) in boxes.iter().enumerate() {
        for (b, j) in places.near(&[*a], CARD_GAP) {
            crate::work::did(1);
            let ((a, a_size), (b, b_size)) = (place(a), place(b));
            if *j > i
                && !apart(a, a_size, b, b_size)
                && !crate::nesting::one_in_other(&nested, ids[i], ids[*j])
            {
                return Ok(Cow::Borrowed(ws));
            }
        }
    }
    Ok(Cow::Owned(with_view(ws, arranged)))
}

/// `VIEW_NOTATIONS`: the notations a view may be drawn in.
pub(crate) const VIEW_NOTATIONS: &[&str] = &[
    "c4",
    "umlClass",
    "umlUseCase",
    "umlSequence",
    "umlState",
    "umlActivity",
    "umlCommunication",
    "umlComponent",
    "umlCompositeStructure",
    "umlDeployment",
    "umlPackage",
    "umlObject",
    "umlProfile",
    "umlInteractionOverview",
    "umlTiming",
    "sysmlGeneral",
    "sysmlInterconnection",
    "sysmlActionFlow",
    "sysmlStateTransition",
    "sysmlSequence",
];

/// `setViewNotation`: a view drawn in a notation, or in none (absent); what is no notation changes
/// nothing.
pub fn set_view_notation<'a>(
    ws: &'a Workspace,
    view_id: &str,
    notation: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let notation = match notation {
        None => None,
        // SysML's notations: the gate after the change keeps the workspace out (`events::plain`).
        Some(Value::String(n)) if VIEW_NOTATIONS.contains(&n.as_str()) => Some(n.clone()),
        Some(_) => return Ok(Cow::Borrowed(ws)),
    };
    if view.notation == notation {
        return Ok(Cow::Borrowed(ws));
    }
    let mut drawn = view.clone();
    drawn.notation = notation;
    Ok(Cow::Owned(with_view(ws, drawn)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn makes_ids_as_the_model_does() {
        let taken: HashSet<&str> = ["Shop", "Shop2"].into_iter().collect();
        assert_eq!(unique_id("Shop", |id| taken.contains(id)), "Shop3");
        assert_eq!(unique_id("9 lives", |_| false), "_9lives");
        assert_eq!(unique_id("Ärger", |_| false), "rger");
        assert_eq!(unique_id("!!", |_| false), "element");
        assert_eq!(unique_id("__proto__", |_| false), "__proto__2");
    }

    #[test]
    fn fills_the_grid_row_by_row() {
        assert_eq!(grid_slot(0), Point { x: 40.0, y: 40.0 });
        assert_eq!(grid_slot(5), Point { x: 360.0, y: 220.0 });
    }
}
