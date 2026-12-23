//! Frames: the groups of a view (J52, J79) and what keeps frames clear of the cards they do not
//! hold (`keptClearOfFrames`), as `packages/model/src/diagram/workspace.ts` has them.
//!
//! Ported for views of no box: the frame of an opened box and the boundary around it come with
//! views inside a box, which the gate keeps out (`plain` in events.rs).

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::Value;

use crate::boxes::{
    LINE_COLOURS, all_inside, among, apart, card_size, find_view, is_attached, is_deployment_node,
    is_free_of, is_placed, is_sticky_note, replace_view, trimmed_maybe, unported,
};
use crate::event::{Applied, NotApplied};
use crate::js::{self, hypot, round, trim};
use crate::model::{ModelObject, Point, Size, View, ViewGroup, Workspace};
use crate::opened;
use crate::shared::Shared;

/// Room a frame of a group takes around its cards: at the sides, above for its name, under them.
pub(crate) const GROUP_FRAME_SIDE: f64 = 14.0;
pub(crate) const GROUP_FRAME_TOP: f64 = 40.0;
pub(crate) const GROUP_FRAME_BOTTOM: f64 = 14.0;
/// The gap from a frame to a card outside it (`FRAME.gap`).
pub const FRAME_GAP: f64 = 60.0;

pub const GROUP_STYLES: &[&str] = &[
    "awsCloud",
    "awsAccount",
    "awsRegion",
    "awsAvailabilityZone",
    "awsVpc",
    "awsPublicSubnet",
    "awsPrivateSubnet",
    "awsSecurityGroup",
    "awsAutoScalingGroup",
    "awsCorporateDataCenter",
    "gcpProject",
    "gcpRegion",
    "gcpZone",
    "gcpVpc",
    "gcpSubnet",
    "azureSubscription",
    "azureResourceGroup",
    "azureRegion",
    "azureVnet",
    "azureSubnet",
    "k8sCluster",
    "k8sNamespace",
    "k8sNode",
    "umlPartition",
    "umlInterruptibleRegion",
];

/// A place and a size: a card where it stands, or a frame.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    pub fn at(&self) -> Point {
        Point {
            x: self.x,
            y: self.y,
        }
    }

    pub fn size(&self) -> Size {
        Size {
            width: self.width,
            height: self.height,
        }
    }

    /// Around rectangles, with room at the sides, above and under.
    pub fn around(boxes: &[Rect], side: f64, top: f64, bottom: f64) -> Rect {
        let min = |f: fn(&Rect) -> f64| boxes.iter().map(f).fold(f64::INFINITY, f64::min);
        let max = |f: fn(&Rect) -> f64| boxes.iter().map(f).fold(f64::NEG_INFINITY, f64::max);
        let x = min(|b| b.x) - side;
        let y = min(|b| b.y) - top;
        let right = max(|b| b.x + b.width) + side;
        let bottom = max(|b| b.y + b.height) + bottom;
        Rect {
            x,
            y,
            width: right - x,
            height: bottom - y,
        }
    }
}

/// Whether a card at a place and of a size keeps clear of a frame (`apart(at, at, frame, frame)`).
pub fn clear_of(card: Rect, frame: Rect) -> bool {
    apart(card.at(), card.size(), frame.at(), frame.size())
}

/// Where a card of a view is, and how large (`cardBox` with nothing changed).
pub fn card_box(view: &View, id: &str) -> Rect {
    let at = view.positions[id];
    let size = card_size(view, id);
    Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

/// The ids of the sticky notes of a workspace: they make no frame larger (`stickyNotes`).
pub fn sticky_notes(ws: &Workspace) -> HashSet<String> {
    crate::work::did(ws.model.objects.len());
    ws.model
        .objects
        .iter()
        .filter(|o| is_sticky_note(Some(o)))
        .map(|o| o.id.clone())
        .collect()
}

fn groups_of(view: &View) -> &[ViewGroup] {
    view.groups.as_deref().unwrap_or(&[])
}

/// A card moved to a place for a trial, without a copy of the view.
type Moved<'m> = Option<(&'m str, Point)>;

/// Where a card stands, or would stand with `moved`.
fn at_in(view: &View, moved: Moved, id: &str) -> Option<Point> {
    match moved {
        Some((m, p)) if m == id => Some(p),
        _ => view.positions.get(id).copied(),
    }
}

/// The frame of each group of a view, by its id (`frameBoxes`), around its cards and the frames
/// in it; `notes` take no room in it. A group with nothing placed in it has none.
pub fn frame_boxes(view: &View, notes: &HashSet<String>) -> IndexMap<String, Rect> {
    frame_boxes_in(view, groups_of(view), None, notes)
}

/// `frameBoxes` with these groups in place of the view's, and a card moved (`moved`).
fn frame_boxes_in(
    view: &View,
    groups: &[ViewGroup],
    moved: Moved,
    notes: &HashSet<String>,
) -> IndexMap<String, Rect> {
    struct Frames<'a> {
        view: &'a View,
        groups: &'a [ViewGroup],
        moved: Moved<'a>,
        notes: &'a HashSet<String>,
        boxes: IndexMap<String, Rect>,
        seen: HashSet<String>,
    }
    impl Frames<'_> {
        fn frame_of(&mut self, index: usize) -> Option<Rect> {
            let group = &self.groups[index];
            if let Some(found) = self.boxes.get(&group.id) {
                return Some(*found);
            }
            // A saved frame inside itself (refused by `validateWorkspace`) ends here, not in a loop.
            if !self.seen.insert(group.id.clone()) {
                return None;
            }
            let mut inside: Vec<Rect> = Vec::new();
            for id in &group.members {
                if self.notes.contains(id) {
                    continue;
                }
                if let Some(at) = at_in(self.view, self.moved, id) {
                    let size = card_size(self.view, id);
                    inside.push(Rect {
                        x: at.x,
                        y: at.y,
                        width: size.width,
                        height: size.height,
                    });
                }
            }
            crate::work::did(group.members.len() + self.groups.len());
            for child in 0..self.groups.len() {
                if self.groups[child].parent.as_deref() == Some(&self.groups[index].id)
                    && let Some(frame) = self.frame_of(child)
                {
                    inside.push(frame);
                }
            }
            if inside.is_empty() {
                return None;
            }
            let frame = Rect::around(
                &inside,
                GROUP_FRAME_SIDE,
                GROUP_FRAME_TOP,
                GROUP_FRAME_BOTTOM,
            );
            self.boxes.insert(self.groups[index].id.clone(), frame);
            Some(frame)
        }
    }
    let mut frames = Frames {
        view,
        groups,
        moved,
        notes,
        boxes: IndexMap::new(),
        seen: HashSet::new(),
    };
    for index in 0..groups.len() {
        frames.frame_of(index);
    }
    frames.boxes
}

/// The ids of a frame and of every frame that stands in it, at any depth (`framesWithin`).
pub fn frames_within(groups: &[ViewGroup], id: &str) -> HashSet<String> {
    let mut found: HashSet<String> = HashSet::from([id.to_string()]);
    let mut more = true;
    while more {
        crate::work::did(groups.len());
        more = false;
        for group in groups {
            if let Some(parent) = &group.parent
                && found.contains(parent)
                && !found.contains(&group.id)
            {
                found.insert(group.id.clone());
                more = true;
            }
        }
    }
    found
}

/// The cards in a frame: its own and those of the frames in it, at any depth (`cardsWithin`).
pub fn cards_within(groups: &[ViewGroup], id: &str) -> Vec<String> {
    let frames = frames_within(groups, id);
    groups
        .iter()
        .filter(|g| frames.contains(&g.id))
        .flat_map(|g| g.members.iter().cloned())
        .collect()
}

/// `groupFramesStayClear`: whether no card comes into the frame of a group it is not in, nor closer
/// to it than `CARD_GAP`, where the cards of a view stand and are as large as in `changed` (the
/// view with some cards at other places or sizes). A card that stood in a frame before may stay.
pub(crate) fn group_frames_stay_clear(
    view: &View,
    changed: &View,
    notes: &HashSet<String>,
) -> bool {
    let before = frames_in_the_way(view, notes);
    frames_in_the_way(changed, notes)
        .iter()
        .all(|pair| before.contains(pair))
}

/// Each card in the way of a frame it does not stand in, as `<group id> <card id>` (`framesInTheWay`).
fn frames_in_the_way(view: &View, notes: &HashSet<String>) -> HashSet<String> {
    let cards: Vec<(&String, Rect)> = view
        .positions
        .keys()
        .filter(|id| !is_attached(view, id))
        .map(|id| (id, card_box(view, id)))
        .collect();
    let mut found = HashSet::new();
    for (group, frame) in frame_boxes(view, notes) {
        let within: HashSet<String> = cards_within(groups_of(view), &group).into_iter().collect();
        crate::work::did(cards.len());
        for (id, card) in &cards {
            if !within.contains(*id) && !clear_of(*card, frame) {
                found.insert(format!("{group} {id}"));
            }
        }
    }
    found
}

/// `groupFramesStayClear` for one card tried at many places: what no place changes is worked out once.
#[cfg(feature = "canvas")]
pub(crate) struct GroupTrial<'a> {
    view: &'a View,
    id: &'a str,
    notes: &'a HashSet<String>,
    /// Each frame where the view has it, with the cards that do not stand in it nor in its way.
    frames: Vec<(String, Rect, Vec<Rect>)>,
    /// The card's room and the frames it may not come into; none where it is stuck on another.
    size: Size,
    closed: Vec<bool>,
    /// Whether a frame stands around it: then frames move with it.
    held: bool,
}

#[cfg(feature = "canvas")]
impl<'a> GroupTrial<'a> {
    pub(crate) fn of(view: &'a View, id: &'a str, notes: &'a HashSet<String>) -> GroupTrial<'a> {
        let mut trial = GroupTrial {
            view,
            id,
            notes,
            frames: Vec::new(),
            size: card_size(view, id),
            closed: Vec::new(),
            held: groups_of(view)
                .iter()
                .any(|g| g.members.iter().any(|m| m == id)),
        };
        if groups_of(view).is_empty() {
            return trial;
        }
        let cards: Vec<(&String, Rect)> = (view.positions.keys())
            .filter(|card| !is_attached(view, card))
            .map(|card| (card, card_box(view, card)))
            .collect();
        for (group, frame) in frame_boxes(view, notes) {
            let within: HashSet<String> =
                cards_within(groups_of(view), &group).into_iter().collect();
            crate::work::did(cards.len());
            // A card that stood in a frame before may stay.
            let kept_out =
                |(card, at): &&(&String, Rect)| !within.contains(*card) && clear_of(*at, frame);
            let out = cards.iter().filter(kept_out);
            trial.closed.push(out.clone().any(|(card, _)| *card == id));
            let others = out.filter(|(card, _)| *card != id);
            let others = others.map(|(_, at)| *at).collect();
            trial.frames.push((group, frame, others));
        }
        trial
    }

    pub(crate) fn stay_clear(&self, at: Point) -> bool {
        let card = Rect {
            x: at.x,
            y: at.y,
            width: self.size.width,
            height: self.size.height,
        };
        let groups = groups_of(self.view);
        let moved =
            (self.held).then(|| frame_boxes_in(self.view, groups, Some((self.id, at)), self.notes));
        let mut frames = self.frames.iter().zip(&self.closed);
        frames.all(|((group, was, others), closed)| {
            let now = moved.as_ref().map_or(*was, |moved| moved[group]);
            (!closed || clear_of(card, now))
                && (now == *was || others.iter().all(|other| clear_of(*other, now)))
        })
    }
}

/// A view with these groups; without the key when there are none (`withGroups`).
pub(crate) fn with_groups(view: &View, groups: Vec<ViewGroup>) -> View {
    let mut out = view.clone();
    out.groups = (!groups.is_empty()).then_some(groups);
    out
}

/// Groups without those that hold nothing: no card and no frame (`pruned`).
pub fn pruned(groups: Vec<ViewGroup>) -> Vec<ViewGroup> {
    let mut left = groups;
    loop {
        let empty: Vec<usize> = left
            .iter()
            .enumerate()
            .filter(|(_, g)| {
                g.members.is_empty() && !left.iter().any(|o| o.parent.as_deref() == Some(&g.id))
            })
            .map(|(i, _)| i)
            .collect();
        if empty.is_empty() {
            return left;
        }
        let mut index = 0;
        left.retain(|_| {
            index += 1;
            !empty.contains(&(index - 1))
        });
    }
}

/// Groups without some cards; a group left with neither a card nor a frame is gone (`without`).
pub(crate) fn without(groups: &[ViewGroup], cards: &HashSet<String>) -> Vec<ViewGroup> {
    pruned(
        groups
            .iter()
            .map(|g| ViewGroup {
                members: g
                    .members
                    .iter()
                    .filter(|id| !cards.contains(*id))
                    .cloned()
                    .collect(),
                ..g.clone()
            })
            .collect(),
    )
}

/// The ids an event names, as `new Set(objectIds)` takes them: a list of texts, each once.
fn id_set(value: Option<&Value>) -> Applied<Vec<String>> {
    match value {
        Some(Value::Array(items)) => {
            let mut out: Vec<String> = Vec::new();
            for item in items {
                let Some(id) = item.as_str() else {
                    return Err(unported("an id that is no text"));
                };
                if !out.iter().any(|o| o == id) {
                    out.push(id.to_string());
                }
            }
            Ok(out)
        }
        // `new Set(undefined)` and `new Set(null)` are empty.
        None | Some(Value::Null) => Ok(Vec::new()),
        // A text is a list of its characters to `new Set`.
        Some(Value::String(_)) => Err(unported("ids given as one text")),
        _ => Err(NotApplied::Odd("no list of ids".into())),
    }
}

/// The cards of a view that can stand in a frame there (`groupable`): placed, no sticky note.
pub(crate) fn groupable(ws: &Workspace, view: &View, ids: &[String]) -> Applied<Vec<String>> {
    // On the view inside a box the cards inside that box: what stands outside its frame is not this view's to group.
    let notes = sticky_notes(ws);
    Ok(ids
        .iter()
        .filter(|id| {
            is_placed(view, id)
                && !notes.contains(*id)
                && (view.scope.is_none() || opened::holds(ws, view, id))
        })
        .cloned()
        .collect())
}

/// An opacity as kept: a whole number from 0 to 100; none for what is no number (`frameOpacity`).
fn frame_opacity(value: Option<&Value>) -> Option<f64> {
    let n = value?.as_f64().filter(|n| n.is_finite())?;
    let rounded = round(n);
    Some(if rounded <= 0.0 {
        0.0
    } else {
        rounded.min(100.0)
    })
}

fn new_group_id(groups: &[ViewGroup]) -> Applied<String> {
    let mut highest = 0.0_f64;
    for group in groups {
        let Some(digits) = group.id.strip_prefix('g') else {
            continue;
        };
        if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        let n: f64 = digits.parse().unwrap_or(f64::INFINITY);
        if n >= 1e15 {
            return Err(unported("a frame numbered past what counts exactly"));
        }
        highest = highest.max(n);
    }
    Ok(format!("g{}", highest as u64 + 1))
}

fn view_or_none<'w>(ws: &'w Workspace, view_id: &str) -> Option<&'w View> {
    find_view(ws, view_id)
}

fn with_view(ws: &Workspace, view: View) -> Workspace {
    let mut out = ws.clone();
    replace_view(&mut out, view);
    out
}

/// `groupCards`: cards of a view put in a frame with a name; with the name of a frame there, they join it.
#[allow(clippy::too_many_arguments)]
pub fn group_cards<'a>(
    ws: &'a Workspace,
    view_id: &str,
    objects: Option<&Value>,
    name: &str,
    what: Option<&Value>,
    style: Option<&Value>,
    colour: Option<&Value>,
    opacity: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let trimmed = trim(name);
    // `groupable` reads the ids only for a view that is there.
    let Some(view) = view_or_none(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let cards = groupable(ws, view, &id_set(objects)?)?;
    if trimmed.is_empty() || cards.is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    let old = groups_of(view);
    if let Some(joined) = old.iter().position(|g| g.name == trimmed) {
        // Joining a frame that is there: the cards leave theirs for it.
        let moved: Vec<ViewGroup> = old
            .iter()
            .enumerate()
            .map(|(i, g)| {
                if i == joined {
                    let mut members = g.members.clone();
                    members.extend(cards.iter().filter(|id| !g.members.contains(id)).cloned());
                    ViewGroup {
                        members,
                        ..g.clone()
                    }
                } else if g.members.iter().any(|id| cards.contains(id)) {
                    ViewGroup {
                        members: g
                            .members
                            .iter()
                            .filter(|id| !cards.contains(id))
                            .cloned()
                            .collect(),
                        ..g.clone()
                    }
                } else {
                    g.clone()
                }
            })
            .collect();
        let groups = pruned(moved);
        if groups == old {
            return Ok(Cow::Borrowed(ws));
        }
        return Ok(Cow::Owned(with_view(ws, with_groups(view, groups))));
    }
    // A new frame. A frame all of whose cards are grouped comes into it whole, with the frames in it.
    let chosen: HashSet<&String> = cards.iter().collect();
    let whole: HashSet<&String> = old
        .iter()
        .filter(|g| {
            let all = cards_within(old, &g.id);
            !all.is_empty() && all.iter().all(|id| chosen.contains(id))
        })
        .map(|g| &g.id)
        .collect();
    let wrapped: Vec<&ViewGroup> = old
        .iter()
        .filter(|g| whole.contains(&g.id) && !g.parent.as_ref().is_some_and(|p| whole.contains(p)))
        .collect();
    let in_wrapped: HashSet<String> = wrapped
        .iter()
        .flat_map(|g| cards_within(old, &g.id))
        .collect();
    let loose: Vec<String> = cards
        .iter()
        .filter(|id| !in_wrapped.contains(*id))
        .cloned()
        .collect();
    // Around frames that stood in the same frame, with cards of that frame or none: it stands there too.
    let mut homes: Vec<Option<String>> = Vec::new();
    let homes_of = wrapped
        .iter()
        .map(|g| g.parent.clone())
        .chain(loose.iter().map(|id| {
            old.iter()
                .find(|g| g.members.contains(id))
                .map(|g| g.id.clone())
        }));
    for home in homes_of {
        if !homes.contains(&home) {
            homes.push(home);
        }
    }
    let parent = if !wrapped.is_empty() && homes.len() == 1 {
        homes[0].clone()
    } else {
        None
    };
    let id = new_group_id(old)?;
    let said = trimmed_maybe(what)?.filter(|s| !s.is_empty());
    let group = ViewGroup {
        id: id.clone(),
        name: trimmed.to_string(),
        group_type: said,
        style: style
            .filter(|s| among(GROUP_STYLES, Some(s)))
            .and_then(Value::as_str)
            .map(str::to_string),
        parent,
        colour: colour
            .filter(|c| among(LINE_COLOURS, Some(c)))
            .and_then(Value::as_str)
            .map(str::to_string),
        opacity: frame_opacity(opacity),
        members: loose.clone(),
    };
    let wrapped_ids: HashSet<&String> = wrapped.iter().map(|g| &g.id).collect();
    let mut moved: Vec<ViewGroup> = old
        .iter()
        .map(|g| {
            if wrapped_ids.contains(&g.id) {
                ViewGroup {
                    parent: Some(id.clone()),
                    ..g.clone()
                }
            } else if g.members.iter().any(|m| loose.contains(m)) {
                ViewGroup {
                    members: g
                        .members
                        .iter()
                        .filter(|m| !loose.contains(m))
                        .cloned()
                        .collect(),
                    ..g.clone()
                }
            } else {
                g.clone()
            }
        })
        .collect();
    moved.push(group);
    Ok(Cow::Owned(with_view(ws, with_groups(view, pruned(moved)))))
}

/// `ungroupCards`: cards taken out of the frames they stand in; a frame goes with its last card.
pub fn ungroup_cards<'a>(
    ws: &'a Workspace,
    view_id: &str,
    objects: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let ids: HashSet<String> = id_set(objects)?.into_iter().collect();
    let Some(view) = view_or_none(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let old = groups_of(view);
    let groups = without(old, &ids);
    if groups.as_slice() == old {
        return Ok(Cow::Borrowed(ws));
    }
    Ok(Cow::Owned(with_view(ws, with_groups(view, groups))))
}

/// `editGroup`: a frame's name, what it is, its style, the frame it stands in and its colour.
#[allow(clippy::too_many_arguments)]
pub fn edit_group<'a>(
    ws: &'a Workspace,
    view_id: &str,
    group_id: &str,
    name: &str,
    what: Option<&Value>,
    style: Option<&Value>,
    parent: Option<&Value>,
    colour: Option<&Value>,
    opacity: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let view = view_or_none(ws, view_id);
    let trimmed = trim(name);
    let said = match what {
        Some(Value::String(text)) => trim(text).to_string(),
        _ => return Err(NotApplied::Odd("trim of what is no text".into())),
    };
    let Some(view) = view else {
        return Ok(Cow::Borrowed(ws));
    };
    let groups = groups_of(view);
    let Some(index) = groups.iter().position(|g| g.id == group_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let group = &groups[index];
    if trimmed.is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    let drawn = match style {
        None => group.style.clone(),
        Some(s) if among(GROUP_STYLES, Some(s)) => s.as_str().map(str::to_string),
        Some(_) => None,
    };
    // `parent === undefined || parent === ''`: none; anything else is the frame it names.
    let within: Option<&Value> = match parent {
        None => None,
        Some(Value::String(p)) if p.is_empty() => None,
        Some(other) => Some(other),
    };
    if let Some(within) = within {
        let named = within.as_str();
        let known = named.is_some_and(|p| groups.iter().any(|g| g.id == p));
        if !known || named.is_some_and(|p| frames_within(groups, &group.id).contains(p)) {
            return Ok(Cow::Borrowed(ws));
        }
    }
    let stands_in = match parent {
        None => group.parent.clone(),
        Some(_) => within.and_then(Value::as_str).map(str::to_string),
    };
    let colour = match colour {
        None => group.colour.clone(),
        Some(c) if among(LINE_COLOURS, Some(c)) => c.as_str().map(str::to_string),
        Some(_) => None,
    };
    let opacity = frame_opacity(opacity).or(group.opacity);
    if trimmed == group.name
        && said == group.group_type.as_deref().unwrap_or("")
        && drawn == group.style
        && stands_in == group.parent
        && colour == group.colour
        && opacity == group.opacity
    {
        return Ok(Cow::Borrowed(ws));
    }
    let edited = ViewGroup {
        id: group.id.clone(),
        name: trimmed.to_string(),
        group_type: (!said.is_empty()).then_some(said),
        style: drawn.filter(|s| !s.is_empty()),
        parent: stands_in,
        colour: colour.filter(|c| !c.is_empty()),
        opacity,
        members: group.members.clone(),
    };
    let mut changed = groups.to_vec();
    changed[index] = edited;
    Ok(Cow::Owned(with_view(
        ws,
        with_groups(view, pruned(changed)),
    )))
}

/// `removeGroup`: a frame taken away; its cards and frames are the frame's around it now.
pub fn remove_group<'a>(ws: &'a Workspace, view_id: &str, group_id: &str) -> Cow<'a, Workspace> {
    let Some(view) = view_or_none(ws, view_id) else {
        return Cow::Borrowed(ws);
    };
    let groups = groups_of(view);
    let Some(gone) = groups.iter().find(|g| g.id == group_id) else {
        return Cow::Borrowed(ws);
    };
    let mut left: Vec<ViewGroup> = Vec::new();
    for g in groups {
        if std::ptr::eq(g, gone) {
            continue;
        }
        if gone.parent.as_deref() == Some(&g.id) {
            let mut members = g.members.clone();
            members.extend(gone.members.iter().cloned());
            left.push(ViewGroup {
                members,
                ..g.clone()
            });
        } else if g.parent.as_deref() != Some(&gone.id) {
            left.push(g.clone());
        } else {
            left.push(ViewGroup {
                parent: gone.parent.clone(),
                ..g.clone()
            });
        }
    }
    Cow::Owned(with_view(ws, with_groups(view, pruned(left))))
}

// ---------------------------------------------------------------------------------------------
// What keeps frames clear of cards they do not hold.

/// The frames of a view a card must keep out of (`framesBut`): for a view of no box, each frame
/// of a group the card is not in. A place is clear of them when it is apart from each.
fn frames_but(view: &View, id: &str, notes: &HashSet<String>) -> Vec<Rect> {
    let groups = groups_of(view);
    frame_boxes(view, notes)
        .into_iter()
        .filter(|(group, _)| !cards_within(groups, group).iter().any(|c| c == id))
        .map(|(_, frame)| frame)
        .collect()
}

/// `isFreeOf` with many cards to pass over: a card of a size at a place keeps the gap to every
/// card of the view but those.
fn free_but(view: &View, at: Point, size: Size, except: &HashSet<&str>) -> bool {
    view.positions.iter().all(|(id, other)| {
        crate::work::did(1);
        // The cheap test first: most cards are far away.
        apart(at, size, *other, card_size(view, id))
            || except.contains(id.as_str())
            || is_attached(view, id)
    })
}

/// Cards of a view moved out of a frame, the outermost first (`movedOut`).
fn moved_out(
    view: &View,
    ids: &[String],
    frame: Rect,
    blocked: &dyn Fn(&View, &str) -> Vec<Rect>,
) -> View {
    let middle = frame.y + frame.height / 2.0;
    let side = |id: &str| {
        let b = card_box(view, id);
        b.y + b.height / 2.0 - middle
    };
    let mut leaving: HashSet<&str> = ids.iter().map(String::as_str).collect();
    let mut order: Vec<&String> = ids.iter().collect();
    js::sort_by(&mut order, |a, b| side(b).abs().total_cmp(&side(a).abs()));
    let mut next = view.clone();
    for id in order {
        let was = card_box(view, id);
        let above = side(id) < 0.0;
        let mut spot = Point {
            x: was.x,
            y: if above {
                frame.y - FRAME_GAP - was.height
            } else {
                frame.y + frame.height + FRAME_GAP
            },
        };
        // The frames it keeps out of, as they stand while it looks for a place.
        let frames = blocked(&next, id);
        let clear = |at: Rect| frames.iter().all(|frame| clear_of(at, *frame));
        // Along the row first; where every place of it is taken, a row further out.
        let mut tries = 0;
        while tries < 400
            && !(free_but(&next, spot, was.size(), &leaving)
                && clear(Rect {
                    x: spot.x,
                    y: spot.y,
                    width: was.width,
                    height: was.height,
                }))
        {
            spot.x += 320.0;
            if tries % 20 == 19 {
                spot.x = was.x;
                spot.y += if above {
                    -(was.height + FRAME_GAP)
                } else {
                    was.height + FRAME_GAP
                };
            }
            tries += 1;
        }
        next.positions.insert(id.clone(), spot);
        leaving.remove(id.as_str());
    }
    next
}

/// A view where the frame of a group runs over no card of another frame for a card of its own
/// that stands apart from the others (`gathered`).
fn gathered(
    view: View,
    group_id: &str,
    notes: &HashSet<String>,
    stood: &HashSet<String>,
    taken: &dyn Fn(&str) -> bool,
) -> View {
    let mut next = view;
    for _round in 0..8 {
        let groups = groups_of(&next).to_vec();
        let Some(group) = groups.iter().find(|g| g.id == group_id) else {
            return next;
        };
        let within: HashSet<String> = cards_within(&groups, group_id).into_iter().collect();
        let framed: HashSet<&String> = groups.iter().flat_map(|g| g.members.iter()).collect();
        let on = &next;
        // The cards the frame runs over, with these groups and a card moved.
        let over = |with: &[ViewGroup], moved: Moved| -> Vec<String> {
            let Some(frame) = frame_boxes_in(on, with, moved, notes)
                .get(group_id)
                .copied()
            else {
                return Vec::new();
            };
            crate::work::did(on.positions.len());
            on.positions
                .keys()
                .filter(|id| {
                    !within.contains(*id)
                        && !notes.contains(*id)
                        && !is_attached(on, id)
                        && !stood.contains(&format!("{group_id} {id}"))
                        && !apart(
                            at_in(on, moved, id).unwrap_or_default(),
                            card_size(on, id),
                            frame.at(),
                            frame.size(),
                        )
                })
                .cloned()
                .collect()
        };
        let covered: Vec<String> = over(&groups, None)
            .into_iter()
            .filter(|id| framed.contains(id))
            .collect();
        if covered.is_empty() {
            return next;
        }
        let without_member = |member: &str| -> Vec<ViewGroup> {
            groups
                .iter()
                .map(|g| {
                    if g.id == group_id {
                        ViewGroup {
                            members: g
                                .members
                                .iter()
                                .filter(|id| *id != member)
                                .cloned()
                                .collect(),
                            ..g.clone()
                        }
                    } else {
                        g.clone()
                    }
                })
                .collect()
        };
        let own: Vec<&String> = group
            .members
            .iter()
            .filter(|id| {
                is_placed(on, id) && !notes.contains(*id) && !taken(id) && group.members.len() > 1
            })
            .collect();
        let freed = |member: &str| -> i64 {
            covered.len() as i64
                - over(&without_member(member), None)
                    .iter()
                    .filter(|id| framed.contains(id))
                    .count() as i64
        };
        let candidates = own.iter().map(|id| (*id, freed(id)));
        // The first of the reference's stable sort: of the same, the first.
        let most = candidates
            .filter(|(_, f)| *f > 0)
            .min_by_key(|c| std::cmp::Reverse(c.1));
        let Some((member, _)) = most else {
            return next;
        };
        let member = member.clone();
        let size = card_size(on, &member);
        let at = on.positions[member.as_str()];
        let distance = |id: &String| {
            let o = on.positions[id.as_str()];
            hypot(o.x - at.x, o.y - at.y)
        };
        let mut others: Vec<&String> = group
            .members
            .iter()
            .filter(|id| **id != member && is_placed(on, id))
            .collect();
        js::sort_by(&mut others, |a, b| {
            let d = distance(a) - distance(b);
            d.partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal)
        });
        let spots: Vec<Point> = others
            .iter()
            .flat_map(|id| {
                let o = card_box(on, id);
                [
                    Point {
                        x: o.x + o.width + 120.0,
                        y: o.y,
                    },
                    Point {
                        x: o.x - size.width - 120.0,
                        y: o.y,
                    },
                    Point {
                        x: o.x,
                        y: o.y + o.height + FRAME_GAP,
                    },
                    Point {
                        x: o.x,
                        y: o.y - size.height - FRAME_GAP,
                    },
                ]
            })
            .collect();
        let before: HashSet<String> = over(&groups, None).into_iter().collect();
        let spot = spots.into_iter().find(|place| {
            is_free_of(on, *place, size, &[member.as_str()])
                && over(&groups, Some((member.as_str(), *place)))
                    .iter()
                    .all(|id| before.contains(id) && !framed.contains(id))
        });
        let Some(spot) = spot else {
            return next;
        };
        next.positions.insert(member, spot);
    }
    next
}

/// A view (`view`, `was` before the change) with what its frames came over moved out
/// (`clearedFrames`); `ws` is the workspace with the views cleared before it.
fn cleared_frames(
    before: &Workspace,
    ws: &Workspace,
    view: &View,
    was: Option<&View>,
) -> Applied<Option<View>> {
    let notes = sticky_notes(ws);
    let opened = view.scope.is_some();
    let stood: HashSet<String> = match was {
        Some(was) if opened => opened::in_the_frames_way(before, was)
            .into_iter()
            .chain(opened::in_the_enclosings_way(before, was))
            .collect(),
        _ => HashSet::new(),
    };
    let stood_in_groups = was
        .map(|w| frames_in_the_way(w, &notes))
        .unwrap_or_default();
    let taken = |id: &str| {
        was.is_some_and(|w| {
            w.positions.get(id).is_some_and(|a| {
                view.positions
                    .get(id)
                    .is_some_and(|b| a.x != b.x || a.y != b.y)
            })
        })
    };
    // The frames a card keeps out of on its way out (`framesBut`): the opened box's, the boundary
    // around it, and each frame of a group it is not in.
    let blocked = |on: &View, id: &str| {
        let mut frames = if on.scope.is_some() {
            opened::opened_frames_but(&opened::with_view(ws, on), on, id)
        } else {
            Vec::new()
        };
        frames.extend(frames_but(on, id, &notes));
        frames
    };
    let mut next = view.clone();
    // The frame of the opened box first, then the boundary around it, which holds the frame.
    for boundary in if opened { &[false, true][..] } else { &[][..] } {
        let now = opened::with_view(ws, &next);
        let Some((over, frame)) = opened::opened_out(&now, &next, *boundary) else {
            continue;
        };
        let out: Vec<String> = over
            .into_iter()
            .filter(|id| !stood.contains(id) && !taken(id) && !notes.contains(id))
            .collect();
        if !out.is_empty() {
            next = moved_out(&next, &out, frame, &blocked);
        }
    }
    // Then each frame of a group: what none of its cards and frames is goes out of it.
    for group in groups_of(view) {
        next = gathered(next, &group.id, &notes, &stood_in_groups, &taken);
        let Some(frame) = frame_boxes(&next, &notes).get(&group.id).copied() else {
            continue;
        };
        let within: HashSet<String> = cards_within(groups_of(&next), &group.id)
            .into_iter()
            .collect();
        crate::work::did(next.positions.len());
        let out: Vec<String> = next
            .positions
            .iter()
            .filter(|(id, at)| {
                !within.contains(*id)
                    && !notes.contains(*id)
                    && !is_attached(&next, id)
                    && !stood_in_groups.contains(&format!("{} {}", group.id, id))
                    && !taken(id)
                    && !apart(**at, card_size(&next, id), frame.at(), frame.size())
            })
            .map(|(id, _)| id.clone())
            .collect();
        if !out.is_empty() {
            next = moved_out(&next, &out, frame, &blocked);
        }
    }
    Ok((next != *view).then_some(next))
}

/// The objects that are other ones after a change, that came with it or went with it.
fn others(before: &Workspace, after: &Workspace) -> HashSet<String> {
    // Those both have in one stretch from the start and one to the end are the same: most.
    let (mut had_all, mut has_all) = (&before.model.objects[..], &after.model.objects[..]);
    while let ([was, had_rest @ ..], [is, has_rest @ ..]) = (had_all, has_all)
        && was.same(is)
    {
        (had_all, has_all) = (had_rest, has_rest);
    }
    while let ([had_rest @ .., was], [has_rest @ .., is]) = (had_all, has_all)
        && was.same(is)
    {
        (had_all, has_all) = (had_rest, has_rest);
    }
    let mut had: HashMap<&str, &ModelObject> = HashMap::new();
    for object in had_all {
        had.insert(&object.id, object);
    }
    let mut other = HashSet::new();
    for object in has_all {
        if had.remove(object.id.as_str()) != Some(object) {
            other.insert(object.id.clone());
        }
    }
    other.extend(had.into_keys().map(str::to_string));
    other
}

/// `framedAsBefore`: whether the frames of a view inside a box that is as it was stand as they did,
/// so that none came over a card: they do unless one of its cards, the box it is inside or a box
/// around one of those is another now (`other`: these and all that stands in one of them), or what is
/// deployed in it. Most changes are to one
/// box, and most views show nothing of it: going over the frames of every view made each change of
/// a large workspace slow.
fn framed_as_before(
    before: &Workspace,
    after: &Workspace,
    view: &View,
    other: &HashSet<String>,
) -> bool {
    let scope = view.scope.as_deref().unwrap_or_default();
    let (few, cards) = (other.len(), view.positions.len());
    crate::work::did(few.min(cards));
    let shown = if few < cards {
        other.iter().any(|id| view.positions.contains_key(id))
    } else {
        view.positions.keys().any(|id| other.contains(id))
    };
    if shown || other.contains(scope) {
        return false;
    }
    !is_deployment_node(after.model.object(scope))
        || opened::find_view_inside(before, scope) == opened::find_view_inside(after, scope)
}

/// `keptClearOfFrames`: every view whose frames now run over cards that do not belong in them,
/// with those cards moved out.
pub fn kept_clear_of_frames<'a>(
    before: &Workspace,
    after: Cow<'a, Workspace>,
) -> Applied<Cow<'a, Workspace>> {
    let mut ws = after;
    let were: HashMap<&str, &Shared<View>> =
        before.views.iter().map(|v| (v.id.as_str(), v)).collect();
    let same_model = before.model == ws.model;
    let other = all_inside(&ws, others(before, &ws));
    for index in 0..ws.views.len() {
        let view = &ws.views[index];
        if view.flow.is_some()
            || view.interaction.is_some()
            || (view.scope.is_none() && groups_of(view).is_empty())
        {
            continue;
        }
        let was = were.get(view.id.as_str()).copied();
        if was == Some(view)
            && (same_model || view.scope.is_none() || framed_as_before(before, &ws, view, &other))
        {
            continue;
        }
        let view = view.clone();
        if let Some(cleared) = cleared_frames(before, &ws, &view, was.map(|v| &**v))? {
            ws.to_mut().views[index] = cleared.into();
        }
    }
    Ok(ws)
}

/// The frames a card the model puts somewhere by itself keeps clear of (`firstFree`): every frame
/// of the view's groups, sticky notes counted.
pub fn frames_to_keep_clear(view: &View) -> Vec<Rect> {
    if groups_of(view).is_empty() {
        return Vec::new();
    }
    frame_boxes(view, &HashSet::new()).into_values().collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn group(id: &str, parent: Option<&str>, members: &[&str]) -> ViewGroup {
        ViewGroup {
            id: id.into(),
            name: id.into(),
            group_type: None,
            style: None,
            parent: parent.map(str::to_string),
            colour: None,
            opacity: None,
            members: members.iter().map(|m| m.to_string()).collect(),
        }
    }

    #[test]
    fn prunes_frames_left_empty_inside_out() {
        let left = pruned(vec![
            group("g1", None, &[]),
            group("g2", Some("g1"), &[]),
            group("g3", None, &["a"]),
        ]);
        assert_eq!(
            left.iter().map(|g| g.id.as_str()).collect::<Vec<_>>(),
            ["g3"]
        );
    }

    #[test]
    fn finds_the_cards_of_frames_within() {
        let groups = [
            group("g1", None, &["a"]),
            group("g2", Some("g1"), &["b"]),
            group("g3", Some("g2"), &["c"]),
            group("g4", None, &["d"]),
        ];
        assert_eq!(cards_within(&groups, "g1"), ["a", "b", "c"]);
        assert_eq!(cards_within(&groups, "g2"), ["b", "c"]);
    }

    /// Blocks of five boxes: four in a frame, two of them in a frame of their own inside it, all in
    /// one more that has no card itself, and one right of the frames in none. On the view of no box,
    /// or on the one inside a box, its people around. The model's twin: `manyGroups.spec.ts`.
    fn blocks(count: usize, inside: bool) -> Workspace {
        let across = (count as f64).sqrt().ceil() as usize;
        let (mut objects, mut positions, mut groups) = (vec![], serde_json::Map::new(), vec![]);
        for block in 0..count {
            let (x, y) = (block % across * 1200, block / across * 700);
            let card = |i: usize| format!("b{block}x{i}");
            for (i, (right, down)) in [(0, 0), (260, 0), (0, 260), (260, 260), (640, 0)]
                .into_iter()
                .enumerate()
            {
                let mut object =
                    json!({ "id": card(i), "name": card(i), "kind": "softwareSystem" });
                if inside {
                    object["kind"] = json!("container");
                    object["parent"] = json!("Box");
                }
                objects.push(object);
                positions.insert(card(i), json!({ "x": x + right, "y": y + down }));
            }
            let (within, out, all) = (
                format!("in{block}"),
                format!("out{block}"),
                format!("all{block}"),
            );
            groups.push(json!({ "id": within, "name": format!("In {block}"), "parent": out, "members": [card(0), card(1)] }));
            groups.push(json!({ "id": all, "name": format!("All {block}"), "members": [] }));
            groups.push(json!({ "id": out, "name": format!("Out {block}"), "parent": all, "members": [card(2), card(3)] }));
        }
        let mut views = vec![];
        if inside {
            objects.push(json!({ "id": "Box", "name": "Box", "kind": "softwareSystem" }));
            objects.push(json!({ "id": "Rider", "name": "Rider", "kind": "person" }));
            positions.insert("Rider".into(), json!({ "x": 0, "y": -400 }));
            let both = json!({ "Box": { "x": 0, "y": 0 }, "Rider": { "x": 400, "y": 0 } });
            views.push(json!({ "id": "landscape", "positions": both, "connections": [] }));
        }
        let mut view = json!({ "id": "landscape", "positions": positions, "connections": [], "groups": groups });
        if inside {
            view["id"] = json!("inside-Box");
            view["scope"] = json!("Box");
        }
        views.push(view);
        let model = json!({ "objects": objects, "connections": [] });
        serde_json::from_value(json!({ "model": model, "views": views })).expect("a workspace")
    }

    /// The frames of a view were all worked out anew for each of them after each change, and each was
    /// held against every card (#119).
    #[test]
    fn a_change_of_a_view_with_many_frames_costs_no_more_than_the_view_is_larger() {
        let mut slow = vec![];
        for inside in [false, true] {
            let (view, kind) = if inside {
                ("inside-Box", "container")
            } else {
                ("landscape", "softwareSystem")
            };
            // What it is and how many cards that do not take part go elsewhere for it.
            let changes = [
                (
                    json!({ "type": "objectAdded", "view": view, "kind": kind, "name": "New", "at": { "x": 640, "y": 260 } }),
                    0,
                ),
                (
                    json!({ "type": "objectsMoved", "view": view, "moves": [{ "object": "b0x0", "to": { "x": -10, "y": 0 } }] }),
                    0,
                ),
                (
                    json!({ "type": "objectsMoved", "view": view, "moves": [{ "object": "b0x3", "to": { "x": 480, "y": 260 } }] }),
                    1,
                ),
                (
                    json!({ "type": "objectsMoved", "view": view, "moves": [{ "object": "b0x3", "to": { "x": 1840, "y": 260 } }] }),
                    6,
                ),
                (
                    json!({ "type": "cardsGrouped", "view": view, "objects": ["b0x4"], "name": "In 1" }),
                    0,
                ),
                (
                    json!({ "type": "cardsGrouped", "view": view, "objects": ["b0x4"], "name": "In 2" }),
                    1,
                ),
                (
                    json!({ "type": "cardsGrouped", "view": view, "objects": ["b0x4", "b1x4"], "name": "New" }),
                    1,
                ),
                (
                    json!({ "type": "cardResized", "view": view, "object": "b0x1", "size": { "width": 340, "height": 120 } }),
                    1,
                ),
                (
                    json!({ "type": "groupRemoved", "view": view, "group": "in0" }),
                    0,
                ),
                (
                    json!({ "type": "cardsUngrouped", "view": view, "objects": ["b0x0", "b0x1", "b0x2", "b0x3"] }),
                    0,
                ),
            ];
            for (event, pushed) in &changes {
                let done = |ws: &Workspace| match crate::events::apply_event(ws, event) {
                    Ok(after) => after.into_owned(),
                    Err(_) => panic!("not applied: {event}"),
                };
                let ws = blocks(9, inside);
                let after = done(&ws);
                let taken = &event["moves"][0]["object"];
                let there =
                    |ws: &Workspace| find_view(ws, view).expect("the view").positions.clone();
                let now = there(&after);
                let moved = there(&ws)
                    .iter()
                    .filter(|(id, at)| *taken != json!(id) && now[id.as_str()] != **at)
                    .count();
                assert_eq!(moved, *pushed, "{event}");
                let cost = |count: usize| {
                    let ws = blocks(count, inside);
                    crate::work::tests::work_of(|| drop(done(&ws)))
                };
                let (little, much) = (cost(16), cost(64));
                let ratio = much as f64 / little as f64;
                if ratio >= crate::work::tests::MOST {
                    slow.push(format!(
                        "{ratio:.1} times the work, {little} and {much}: {event}"
                    ));
                }
            }
        }
        assert!(slow.is_empty(), "{slow:#?}");
    }

    /// Nor does a place tried in a drag.
    #[test]
    fn a_place_tried_on_a_view_with_many_frames_costs_no_more_either() {
        crate::work::tests::assert_grows_along(16, |count| {
            let ws = blocks(count, false);
            let view = find_view(&ws, "landscape").expect("the view");
            let mut changed = view.clone();
            let (notes, at) = (HashSet::new(), Point { x: 270.0, y: 260.0 });
            changed.positions.insert("b0x3".into(), at);
            crate::work::tests::work_of(|| {
                assert!(group_frames_stay_clear(view, &changed, &notes));
                #[cfg(feature = "full")]
                assert!(GroupTrial::of(view, "b0x3", &notes).stay_clear(at));
            })
        });
    }
}
