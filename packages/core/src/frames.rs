//! Frames: the groups of a view (J52, J79) and what keeps frames clear of the cards they do not
//! hold (`keptClearOfFrames`), as `packages/model/src/diagram/workspace.ts` has them.
//!
//! Ported for views of no box: the frame of an opened box and the boundary around it come with
//! views inside a box, which the gate keeps out (`plain` in events.rs).

use std::borrow::Cow;
use std::cell::RefCell;
use std::rc::Rc;

use serde_json::Value;

use crate::boxes::{
    CARD_GAP, LINE_COLOURS, all_inside, among, apart, card_size, find_view, is_attached,
    is_deployment_node, is_placed, is_sticky_note, replace_view, trimmed_maybe, unported,
};
#[cfg(feature = "canvas")]
use crate::clearance::{KeptClear, at_of};
use crate::event::{Applied, NotApplied};
use crate::js::{self, hypot, round, trim};
use crate::model::{ModelObject, Point, Size, View, ViewGroup, Workspace};
use crate::opened;
use crate::quick::{HashMap, HashSet, InStep, IndexMap, same_record};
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
    view.groups()
}

/// The frame of each group of a view, by its id (`frameBoxes`), around its cards and the frames
/// in it; `notes` take no room in it. A group with nothing placed in it has none.
pub fn frame_boxes<'v>(view: &'v View, notes: &HashSet<String>) -> IndexMap<&'v str, Rect> {
    frame_boxes_in(view, groups_of(view), notes)
}

/// `frameBoxes` with these groups in place of the view's.
fn frame_boxes_in<'g>(
    view: &View,
    groups: &'g [ViewGroup],
    notes: &HashSet<String>,
) -> IndexMap<&'g str, Rect> {
    frames_of(groups.iter(), |group| {
        crate::work::did(group.members.len());
        let cards = cards_of_group(view, group, notes);
        cards.map(|id| card_box(view, id)).collect()
    })
}

/// The cards that take room in the frame of a group itself (`cardsOfGroup`).
fn cards_of_group<'g>(
    view: &View,
    group: &'g ViewGroup,
    notes: &HashSet<String>,
) -> impl Iterator<Item = &'g String> {
    let takes_room = |id: &&String| !notes.contains(*id) && view.positions.contains_key(*id);
    group.members.iter().filter(takes_room)
}

/// The frame of each of some groups, around what it holds itself (`in_it`) and the frames of those of
/// them that stand in it (`framesOf`).
fn frames_of<'g>(
    groups: impl Iterator<Item = &'g ViewGroup> + Clone,
    in_it: impl Fn(&ViewGroup) -> Vec<Rect>,
) -> IndexMap<&'g str, Rect> {
    struct Frames<'g, F> {
        in_it: F,
        inside: HashMap<&'g str, Vec<&'g ViewGroup>>,
        boxes: IndexMap<&'g str, Rect>,
        seen: HashSet<&'g str>,
    }
    impl<'g, F: Fn(&ViewGroup) -> Vec<Rect>> Frames<'g, F> {
        fn frame_of(&mut self, group: &'g ViewGroup) -> Option<Rect> {
            if let Some(found) = self.boxes.get(group.id.as_str()) {
                return Some(*found);
            }
            // A saved frame inside itself (refused by `validateWorkspace`) ends here, not in a loop.
            if !self.seen.insert(&group.id) {
                return None;
            }
            crate::work::did(1);
            let mut inside = (self.in_it)(group);
            // Taken out: each is gone through once.
            for child in self.inside.remove(group.id.as_str()).unwrap_or_default() {
                inside.extend(self.frame_of(child));
            }
            let frame = frame_around(&inside)?;
            self.boxes.insert(&group.id, frame);
            Some(frame)
        }
    }
    let mut frames = Frames {
        in_it,
        inside: HashMap::default(),
        boxes: IndexMap::default(),
        seen: HashSet::default(),
    };
    for group in groups.clone() {
        if let Some(parent) = &group.parent {
            frames.inside.entry(parent).or_default().push(group);
        }
    }
    for group in groups {
        frames.frame_of(group);
    }
    frames.boxes
}

fn rect(at: Point, size: Size) -> Rect {
    Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

/// The frame of a group around its cards and the frames in it; none around nothing (`frameAround`).
fn frame_around(inside: &[Rect]) -> Option<Rect> {
    let room = (GROUP_FRAME_SIDE, GROUP_FRAME_TOP, GROUP_FRAME_BOTTOM);
    (!inside.is_empty()).then(|| Rect::around(inside, room.0, room.1, room.2))
}

/// The ids of a frame and of every frame that stands in it, at any depth (`framesWithin`).
pub fn frames_within(groups: &[ViewGroup], id: &str) -> HashSet<String> {
    let mut found: HashSet<String> = HashSet::from_iter([id.to_string()]);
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

/// The frames each card stands in, at any depth (`framesAround`): `cards_within` asked from the card.
struct Nesting<'a> {
    own: HashMap<&'a str, &'a str>,
    /// The frames a card stands in itself beside the first: a saved view may say so.
    besides: Vec<(&'a str, &'a str)>,
    above: HashMap<&'a str, Vec<&'a str>>,
}

impl<'a> Nesting<'a> {
    fn of(groups: &'a [ViewGroup]) -> Nesting<'a> {
        let cards = groups.iter().map(|group| group.members.len()).sum();
        let mut own = HashMap::with_capacity_and_hasher(cards, Default::default());
        let (mut besides, mut above) = (Vec::new(), HashMap::default());
        for group in groups {
            crate::work::did(1 + group.members.len());
            for id in &group.members {
                if *own.entry(id.as_str()).or_insert(group.id.as_str()) != group.id {
                    besides.push((id.as_str(), group.id.as_str()));
                }
            }
            if let Some(parent) = &group.parent {
                let frames: &mut Vec<&str> = above.entry(group.id.as_str()).or_default();
                frames.push(parent);
            }
        }
        Nesting {
            own,
            besides,
            above,
        }
    }

    /// Whether a card stands in any frame.
    fn is_framed(&self, id: &str) -> bool {
        self.own.contains_key(id)
    }

    /// The first frame a card stands in itself.
    fn frame(&self, id: &str) -> Option<&'a str> {
        self.own.get(id).copied()
    }

    fn around(&self, id: &str) -> Vec<&'a str> {
        let mut left: Vec<&str> = self.frame(id).into_iter().collect();
        if left.is_empty() {
            return left;
        }
        let besides = self.besides.iter().filter(|(card, _)| *card == id);
        left.extend(besides.map(|(_, frame)| frame));
        let mut found: Vec<&str> = Vec::new();
        while let Some(frame) = left.pop() {
            crate::work::did(1);
            if !found.contains(&frame) {
                found.push(frame);
                left.extend(self.above.get(frame).into_iter().flatten());
            }
        }
        found
    }
}

/// A card of a view, stuck on no other, where it is and how large.
#[derive(Clone, Copy)]
struct Card<'a> {
    id: &'a str,
    at: Rect,
}

/// The cards of a view that are in the way of others and of frames, in its order: a note stuck on a
/// card may lie over both (`cardsInTheWay`).
fn cards_in_the_way(view: &View) -> Vec<Card<'_>> {
    crate::work::did(view.positions.len());
    (view.positions.iter())
        .filter(|(id, _)| !is_attached(view, id))
        .map(|(id, at)| Card {
            id,
            at: rect(*at, card_size(view, id)),
        })
        .collect()
}

/// The cards of a view that are not where they stood on it before, of another size, new or stuck on
/// one or no more (`elsewhere`), in its order; none where every card is as it was. `gone`: those that
/// went. Both views are gone through side by side: a change leaves the order as it is, and looks a card
/// up only where they part.
struct Elsewhere<'a> {
    cards: Vec<&'a str>,
    gone: Vec<&'a str>,
}

impl<'a> Elsewhere<'a> {
    fn between(was: &'a View, is: &'a View) -> Elsewhere<'a> {
        let (mut cards, mut gone) = (Vec::new(), Vec::new());
        let sizes = was.sizes != is.sizes;
        let attached = was.attached != is.attached;
        if is.positions.same(&was.positions) && !sizes && !attached {
            return Elsewhere { cards, gone };
        }
        crate::work::did(is.positions.len());
        let (mut stayed, mut before) = (0, InStep::of(&was.positions));
        for (id, place) in &is.positions {
            let stood = before.get(id);
            stayed += usize::from(stood.is_some());
            let as_it_was = stood == Some(place)
                && (!sizes || card_size(was, id) == card_size(is, id))
                && (!attached || is_attached(was, id) == is_attached(is, id));
            if !as_it_was {
                cards.push(id.as_str());
            }
        }
        if stayed < was.positions.len() {
            let went = was.positions.keys().filter(|id| !is_placed(is, id));
            gone.extend(went.map(String::as_str));
        }
        Elsewhere { cards, gone }
    }

    /// Whether one of them stands in a frame: no other can make one another.
    fn any_framed(&self, nesting: &Nesting) -> bool {
        let mut all = self.cards.iter().chain(&self.gone);
        all.any(|id| nesting.is_framed(id))
    }
}

/// The frames of the groups of a view, shared where cards went elsewhere that stand in none.
type Boxes<'a> = Rc<IndexMap<&'a str, Rect>>;

/// Where the cards and the frames of a view were before a change.
struct Before<'a> {
    view: &'a View,
    frames: Boxes<'a>,
    /// The frames each card stood in, where they held other cards or frames than after it.
    regrouped: Option<Nesting<'a>>,
}

impl<'a> Before<'a> {
    fn of(view: &'a View, notes: &HashSet<String>, after: &View) -> Before<'a> {
        let as_they_were = view.groups == after.groups || groups_of(view) == groups_of(after);
        Before {
            view,
            frames: Rc::new(frame_boxes(view, notes)),
            regrouped: (!as_they_were).then(|| Nesting::of(groups_of(view))),
        }
    }

    /// Whether a card was in the way of a frame it did not stand in; `now`: the frames it stands in
    /// after the change.
    fn stood(&self, group: &str, id: &str, now: &Nesting) -> bool {
        let there = is_placed(self.view, id) && !is_attached(self.view, id);
        there
            && (self.frames.get(group))
                .is_some_and(|frame| !clear_of(card_box(self.view, id), *frame))
            && !(self.regrouped.as_ref().unwrap_or(now))
                .around(id)
                .contains(&group)
    }
}

/// Where the cards and the frames of a view are, and which cards came into the way of a frame they
/// do not stand in that were not in its way before (`comeIntoFrames`). A frame that is where it was
/// can only have got a card that is elsewhere, or that left the frame: most changes are to one card
/// and to the frames around it, and every frame against every card made each of them slow (#119).
struct Framed<'a> {
    before: Option<&'a Before<'a>>,
    nesting: &'a Nesting<'a>,
    /// The view, as it is now.
    on: View,
    cards: Vec<Card<'a>>,
    frames: Boxes<'a>,
    /// The cards that are elsewhere, of another size, new or in fewer frames than before.
    changed: Vec<Card<'a>>,
}

impl<'a> Framed<'a> {
    fn of(
        view: &'a View,
        notes: &HashSet<String>,
        nesting: &'a Nesting<'a>,
        before: Option<&'a Before<'a>>,
    ) -> Framed<'a> {
        let mut framed = Framed {
            before,
            nesting,
            on: view.clone(),
            cards: cards_in_the_way(view),
            frames: Default::default(),
            changed: Vec::new(),
        };
        let Some(before) = before else {
            framed.frames = Rc::new(frame_boxes(view, notes));
            framed.changed = framed.cards.clone();
            return framed;
        };
        let elsewhere = Elsewhere::between(before.view, view);
        // Where no card that stands in a frame is elsewhere, and the frames hold what they held,
        // they are where they were.
        framed.frames = if before.regrouped.is_some() || elsewhere.any_framed(nesting) {
            Rc::new(frame_boxes(view, notes))
        } else {
            before.frames.clone()
        };
        framed.changed = framed.compared(before, &elsewhere);
        framed
    }

    /// Of cards elsewhere than before the change those in the way, and those that left a frame.
    fn compared(&self, before: &Before, elsewhere: &Elsewhere) -> Vec<Card<'a>> {
        let changed = self.at_places_of(&elsewhere.cards).map(|at| self.cards[at]);
        let Some(nesting) = &before.regrouped else {
            return changed.collect();
        };
        crate::work::did(self.cards.len());
        let left_a_frame = |id: &str| {
            let (was, now) = (nesting.around(id), self.nesting.around(id));
            was.iter().any(|group| !now.contains(group))
        };
        let moved: HashSet<&str> = changed.map(|card| card.id).collect();
        let changed_too = |card: &&Card| moved.contains(card.id) || left_a_frame(card.id);
        self.cards.iter().filter(changed_too).copied().collect()
    }

    /// Where among the cards those of some ids stand that are in the way, the ids in the view's order.
    fn at_places_of(&self, ids: &[&str]) -> impl Iterator<Item = usize> {
        let mut from = 0;
        let in_the_way = ids.iter().filter(|id| !is_attached(&self.on, id));
        in_the_way.filter_map(move |id| {
            let at = from + self.cards[from..].iter().position(|card| card.id == *id)?;
            from = at + 1;
            Some(at)
        })
    }

    /// Cards moved to where they are on a view now, one that is this one else.
    fn moved(&mut self, view: &View, groups: &'a [ViewGroup], notes: &HashSet<String>) {
        let on = std::mem::replace(&mut self.on, view.clone());
        let elsewhere = Elsewhere::between(&on, view);
        let places: Vec<usize> = self.at_places_of(&elsewhere.cards).collect();
        for at in places {
            let card = &mut self.cards[at];
            card.at = card_box(view, card.id);
        }
        if elsewhere.any_framed(self.nesting) {
            self.frames = Rc::new(frame_boxes_in(view, groups, notes));
        }
        self.changed = match self.before {
            Some(before) => self.compared(before, &Elsewhere::between(before.view, view)),
            None => self.cards.clone(),
        };
    }

    /// What came into the way of the frame of a group, in the view's order.
    fn come(&self, group: &str) -> Vec<Card<'a>> {
        let Some(frame) = self.frames.get(group) else {
            return Vec::new();
        };
        let was = self.before.and_then(|before| before.frames.get(group));
        let among = if was == Some(frame) {
            &self.changed
        } else {
            &self.cards
        };
        self.come_into(group, *frame, among).copied().collect()
    }

    /// The same, of some cards, were the group's frame that one.
    fn come_into<'c>(
        &'c self,
        group: &'c str,
        frame: Rect,
        among: &'c [Card<'a>],
    ) -> impl Iterator<Item = &'c Card<'a>> {
        among.iter().filter(move |card| {
            crate::work::did(1);
            !clear_of(card.at, frame)
                && !self.nesting.around(card.id).contains(&group)
                && !self
                    .before
                    .is_some_and(|before| before.stood(group, card.id, self.nesting))
        })
    }
}

/// `groupFramesStayClear`: whether no card comes into the frame of a group it is not in, nor closer
/// to it than `CARD_GAP`, where the cards of a view stand and are as large as in `changed` (the
/// view with some cards at other places or sizes). A card that stood in a frame before may stay.
pub(crate) fn group_frames_stay_clear(
    view: &View,
    changed: &View,
    notes: &HashSet<String>,
) -> bool {
    let groups = groups_of(changed);
    if groups.is_empty() {
        return true;
    }
    let before = Before::of(view, notes, changed);
    let nesting = Nesting::of(groups);
    let now = Framed::of(changed, notes, &nesting, Some(&before));
    groups.iter().all(|group| now.come(&group.id).is_empty())
}

/// What `groupFramesStayClear` asks of one card at many places (`groupsKeptClear`). Of the frames only
/// those around the card go with it, and of the cards only it.
#[cfg(feature = "canvas")]
pub(crate) fn groups_kept_clear<'a>(
    view: &'a View,
    id: &str,
    notes: &HashSet<String>,
) -> Vec<KeptClear<'a>> {
    let groups = groups_of(view);
    if groups.is_empty() || !view.positions.contains_key(id) {
        return Vec::new();
    }
    let (cards, frames) = (cards_in_the_way(view), frame_boxes(view, notes));
    let nesting = Nesting::of(groups);
    let mine = nesting.around(id);
    let size = card_size(view, id);
    // The frames it may not come into: those it stood clear of. A note stuck on a card may lie in any.
    let own = cards.iter().find(|card| card.id == id);
    let closed = own.map_or_else(Vec::new, |own| {
        let others = frames.iter().filter(|(group, _)| !mine.contains(group));
        let clear = others.filter(|(_, frame)| clear_of(own.at, **frame));
        clear.map(|(_, frame)| (*frame).into()).collect()
    });
    let mut kept = vec![KeptClear::card(size, closed)];
    let around = |group: &&ViewGroup| mine.contains(&group.id.as_str());
    // What stands in each of the frames around it, but for the card and those frames: as far as it
    // reaches, and whether the card stands in it itself.
    type Held = (Vec<Rect>, bool);
    let held: HashMap<&str, Held> = (groups.iter().filter(around))
        .map(|group| {
            let own: Vec<&String> = cards_of_group(view, group, notes).collect();
            let inner = groups.iter().filter(|one| {
                one.parent.as_ref() == Some(&group.id) && !mine.contains(&one.id.as_str())
            });
            let others = own.iter().filter(|card| **card != id);
            let still = (others.map(|card| card_box(view, card)))
                .chain(inner.filter_map(|one| frames.get(one.id.as_str()).copied()));
            let holds = own.iter().any(|card| *card == id);
            (group.id.as_str(), (outermost(still.collect()), holds))
        })
        .collect();
    let moving: Vec<&ViewGroup> = groups.iter().filter(around).collect();
    let frames_with = Rc::new(move |at: Point| {
        frames_of(moving.iter().copied(), |group| {
            let (still, holds) = &held[group.id.as_str()];
            let mut boxes = still.clone();
            boxes.extend(holds.then(|| at_of(at, size)));
            boxes
        })
    });
    // The cards none of those frames may come over: not its own, nor one that stood in its way before.
    for group in groups.iter().filter(around) {
        let Some(was) = frames.get(group.id.as_str()) else {
            continue;
        };
        let others = (cards.iter())
            .filter(|card| {
                clear_of(card.at, *was) && !nesting.around(card.id).contains(&group.id.as_str())
            })
            .map(|card| card.at.into())
            .collect();
        let frames_with = frames_with.clone();
        let sides = Box::new(move |at| frames_with(at)[group.id.as_str()].into());
        kept.push(KeptClear { sides, others });
    }
    kept
}

/// Those of some boxes that reach furthest to each side: a frame around them is one around all.
#[cfg(feature = "canvas")]
pub(crate) fn outermost(boxes: Vec<Rect>) -> Vec<Rect> {
    if boxes.len() <= 4 {
        return boxes;
    }
    let reaches: [fn(&Rect) -> f64; 4] =
        [|b| -b.x, |b| -b.y, |b| b.x + b.width, |b| b.y + b.height];
    let furthest = |reach: fn(&Rect) -> f64| {
        let further = |most: Rect, one: Rect| {
            if reach(&one) > reach(&most) {
                one
            } else {
                most
            }
        };
        boxes.iter().copied().reduce(further)
    };
    reaches.into_iter().filter_map(furthest).collect()
}

/// A view with these groups; without the key when there are none (`withGroups`).
pub(crate) fn with_groups(view: &View, groups: Vec<ViewGroup>) -> View {
    let mut out = view.clone();
    out.groups = (!groups.is_empty()).then(|| groups.into());
    out
}

/// Groups without those that hold nothing: no card and no frame (`pruned`).
pub fn pruned(groups: Vec<ViewGroup>) -> Vec<ViewGroup> {
    let mut left = groups;
    loop {
        crate::work::did(left.len());
        let holding: HashSet<&String> = left.iter().filter_map(|g| g.parent.as_ref()).collect();
        let empty: Vec<usize> = left
            .iter()
            .enumerate()
            .filter(|(_, g)| g.members.is_empty() && !holding.contains(&g.id))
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
    let nesting = Nesting::of(old);
    let (mut whole, mut torn) = (HashSet::default(), HashSet::default());
    for id in old.iter().flat_map(|g| &g.members) {
        let into = if chosen.contains(id) {
            &mut whole
        } else {
            &mut torn
        };
        into.extend(nesting.around(id));
    }
    whole.retain(|id| !torn.contains(id));
    let is_whole = |id: &String| whole.contains(id.as_str());
    let wrapped: Vec<&ViewGroup> = old
        .iter()
        .filter(|g| is_whole(&g.id) && !g.parent.as_ref().is_some_and(is_whole))
        .collect();
    let loose: Vec<String> = cards
        .iter()
        .filter(|id| !nesting.around(id).iter().any(|frame| whole.contains(frame)))
        .cloned()
        .collect();
    // Around frames that stood in the same frame, with cards of that frame or none: it stands there too.
    let mut homes: Vec<Option<String>> = Vec::new();
    let homes_of = wrapped
        .iter()
        .map(|g| g.parent.clone())
        .chain(loose.iter().map(|id| nesting.frame(id).map(str::to_string)));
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

/// Cards of a view moved out of a frame, the outermost first (`movedOut`): `blocked` says which
/// frames a card keeps out of.
fn moved_out(
    view: &View,
    ids: &[&str],
    frame: Rect,
    blocked: &dyn Fn(&View, &str) -> Vec<Rect>,
) -> View {
    let middle = frame.y + frame.height / 2.0;
    let side = |id: &str| {
        let b = card_box(view, id);
        b.y + b.height / 2.0 - middle
    };
    // Those still to go are in nobody's way.
    let few = ids.len() <= 8;
    let many: HashSet<&str> = ids.iter().copied().filter(|_| !few).collect();
    let leaving = |id: &str| {
        if few {
            ids.contains(&id)
        } else {
            many.contains(id)
        }
    };
    let mut others: Vec<Rect> = (cards_in_the_way(view).iter())
        .filter(|card| !leaving(card.id))
        .map(|card| card.at)
        .collect();
    let mut order: Vec<&str> = ids.to_vec();
    js::sort_by(&mut order, |a, b| side(b).abs().total_cmp(&side(a).abs()));
    let mut next = view.clone();
    for id in order {
        let was = card_box(view, id);
        let above = side(id) < 0.0;
        let y = if above {
            frame.y - FRAME_GAP - was.height
        } else {
            frame.y + frame.height + FRAME_GAP
        };
        let mut spot = Rect { y, ..was };
        // The cards it keeps clear of and the frames, as they stand while it looks for a place.
        let mut taken = others.clone();
        taken.extend(blocked(&next, id));
        // What is above or below a row is in the way of no place of it.
        let in_the_row = |spot: Rect| -> Vec<Rect> {
            crate::work::did(taken.len());
            let beside = |b: &&Rect| {
                !(spot.y >= b.y + b.height + CARD_GAP || spot.y + spot.height + CARD_GAP <= b.y)
            };
            taken.iter().filter(beside).copied().collect()
        };
        let mut row = in_the_row(spot);
        // Along the row first; where every place of it is taken, a row further out.
        let mut tries = 0;
        while tries < 400 && !row.iter().all(|other| clear_of(spot, *other)) {
            crate::work::did(row.len());
            spot.x += 320.0;
            if tries % 20 == 19 {
                spot.x = was.x;
                spot.y += if above {
                    -(was.height + FRAME_GAP)
                } else {
                    was.height + FRAME_GAP
                };
                row = in_the_row(spot);
            }
            tries += 1;
        }
        next.positions.insert(id.to_string(), spot.at());
        others.push(spot);
    }
    next
}

/// Where a card of a group goes whose frame runs over cards of other frames for one of its own that
/// stands apart from the others (`gatheredTo`): the card and its place.
fn gathered_to<'a>(
    view: &View,
    groups: &'a [ViewGroup],
    group: &'a ViewGroup,
    now: &Framed<'a>,
    notes: &HashSet<String>,
    taken: &dyn Fn(&str) -> bool,
) -> Option<(&'a str, Point)> {
    let is_framed = |card: &&Card| now.nesting.is_framed(card.id);
    let mut over = now.come(&group.id);
    over.retain(|card| !notes.contains(card.id));
    let covered = over.iter().filter(is_framed).count();
    if covered == 0 || group.members.len() < 2 {
        return None;
    }
    let outside: Vec<Card> = (now.cards.iter())
        .filter(|card| {
            !notes.contains(card.id) && !now.nesting.around(card.id).contains(&group.id.as_str())
        })
        .copied()
        .collect();
    let members: Vec<Card> = (group.members.iter())
        .filter(|id| is_placed(view, id) && !notes.contains(*id))
        .map(|id| Card {
            id,
            at: card_box(view, id),
        })
        .collect();
    let frames: Vec<Rect> = (groups.iter())
        .filter(|g| g.parent.as_ref() == Some(&group.id))
        .filter_map(|g| now.frames.get(g.id.as_str()).copied())
        .collect();
    crate::work::did(now.cards.len() + groups.len());
    let without = |id: &str| -> Vec<Rect> {
        let left = members.iter().filter(|card| card.id != id);
        left.map(|card| card.at)
            .chain(frames.iter().copied())
            .collect()
    };
    // Without any other card the frame stays where it is, over the same cards.
    let outermost = holding_out(&members);
    let (mut member, mut most) = (None, 0);
    for card in &members {
        if !outermost.contains(&card.id) || taken(card.id) {
            continue;
        }
        let still = frame_around(&without(card.id)).map_or(0, |frame| {
            (now.come_into(&group.id, frame, &outside))
                .filter(is_framed)
                .count()
        });
        // Of the same, the first.
        if covered.saturating_sub(still) > most {
            (member, most) = (Some(*card), covered - still);
        }
    }
    let Card { id, at } = member?;
    let mut others: Vec<(Rect, f64)> = (group.members.iter())
        .filter(|other| *other != id && is_placed(view, other))
        .map(|other| {
            let o = card_box(view, other);
            (o, hypot(o.x - at.x, o.y - at.y))
        })
        .collect();
    js::sort_by(&mut others, |a, b| {
        let d = a.1 - b.1;
        d.partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal)
    });
    let before: HashSet<&str> = over.iter().map(|card| card.id).collect();
    let mut inside = without(id);
    for (o, _) in others {
        for (x, y) in [
            (o.x + o.width + 120.0, o.y),
            (o.x - at.width - 120.0, o.y),
            (o.x, o.y + o.height + FRAME_GAP),
            (o.x, o.y - at.height - FRAME_GAP),
        ] {
            let place = Rect { x, y, ..at };
            let is_free = |card: &Card| {
                crate::work::did(1);
                card.id == id || clear_of(place, card.at)
            };
            if !now.cards.iter().all(is_free) {
                continue;
            }
            inside.push(place);
            let frame = frame_around(&inside);
            inside.pop();
            if frame.is_none_or(|frame| {
                (now.come_into(&group.id, frame, &outside))
                    .all(|card| before.contains(card.id) && !is_framed(&card))
            }) {
                return Some((id, place.at()));
            }
        }
    }
    None
}

/// The cards of a group of which none other of it reaches as far to one side (`holdingOut`): at
/// most one for each side.
fn holding_out<'a>(members: &[Card<'a>]) -> Vec<&'a str> {
    let sides: [fn(&Rect) -> f64; 4] = [|b| -b.x, |b| -b.y, |b| b.x + b.width, |b| b.y + b.height];
    let mut found = Vec::new();
    for reach in sides {
        let most = (members.iter()).fold(f64::NEG_INFINITY, |most, card| most.max(reach(&card.at)));
        let mut furthest = members.iter().filter(|card| reach(&card.at) == most);
        if let Some(first) = furthest.next()
            && furthest.all(|card| card.id == first.id)
        {
            found.push(first.id);
        }
    }
    found
}

/// Whether every card of a view is where it is on another that is the same but for that.
fn in_place(view: &View, other: &View) -> bool {
    view.positions.same(&other.positions) || same_record(&view.positions, &other.positions)
}

/// A view (`view`, `was` before the change) with what its frames came over moved out
/// (`clearedFrames`); `ws` is the workspace with the views cleared before it.
fn cleared_frames(
    before: &Workspace,
    ws: &Workspace,
    view: &View,
    was: Option<&View>,
) -> Applied<Option<View>> {
    // Of no card but those of the view is asked whether it is a sticky note. One that went from it may
    // be gone altogether, and a box that is not there is looked for in full: all notes are found then.
    // So they are for a view that shows a good part of all boxes: looking at each is less than looking
    // up those.
    let went = |was: &View| {
        let mut left = InStep::of(&view.positions);
        was.positions.keys().any(|id| !left.has(id))
    };
    let many = view.positions.len() > ws.model.objects.len() / 8;
    let notes: HashSet<String> = if many || was.is_some_and(went) {
        sticky_notes(ws)
    } else {
        let cards = view.positions.keys();
        cards
            .filter(|id| is_sticky_note(ws.model.object(id)))
            .cloned()
            .collect()
    };
    let opened = view.scope.is_some();
    let stood: HashSet<String> = match was {
        Some(was) if opened => opened::in_the_frames_way(before, was)
            .into_iter()
            .chain(opened::in_the_enclosings_way(before, was))
            .collect(),
        _ => HashSet::default(),
    };
    let taken = |id: &str| {
        was.is_some_and(|w| {
            w.positions.get(id).is_some_and(|a| {
                view.positions
                    .get(id)
                    .is_some_and(|b| a.x != b.x || a.y != b.y)
            })
        })
    };
    let groups = groups_of(view);
    let nesting = Nesting::of(groups);
    // The frames a card keeps out of on its way out (`framesBut`): the opened box's, the boundary
    // around it, and each frame of a group it is not in.
    let known: RefCell<Option<(View, Boxes)>> = RefCell::default();
    let blocked = |on: &View, id: &str| {
        let mut frames = if on.scope.is_some() {
            opened::opened_frames_but(&opened::with_view(ws, on), on, id)
        } else {
            Vec::new()
        };
        let around = nesting.around(id);
        // Asked for one card after the other: mostly none of those moved makes a frame another.
        let mut known = known.borrow_mut();
        let boxes = match known.take() {
            Some((was, boxes)) if !Elsewhere::between(&was, on).any_framed(&nesting) => boxes,
            _ => Rc::new(frame_boxes_in(on, groups, &notes)),
        };
        let others = boxes.iter().filter(|(g, _)| !around.contains(*g));
        frames.extend(others.map(|(_, frame)| *frame));
        *known = Some((on.clone(), boxes));
        frames
    };
    let mut next = view.clone();
    // The frame of the opened box first, then the boundary around it, which holds the frame.
    for boundary in if opened { &[false, true][..] } else { &[][..] } {
        // The workspace has the view as it is until a card of it went elsewhere.
        let now = if in_place(&next, view) {
            Cow::Borrowed(ws)
        } else {
            Cow::Owned(opened::with_view(ws, &next))
        };
        let Some((over, frame)) = opened::opened_out(&now, &next, *boundary) else {
            continue;
        };
        let out: Vec<&str> = over
            .iter()
            .map(String::as_str)
            .filter(|id| !stood.contains(*id) && !taken(id) && !notes.contains(*id))
            .collect();
        if !out.is_empty() {
            next = moved_out(&next, &out, frame, &blocked);
        }
    }
    // Then each frame of a group: what none of its cards and frames is goes out of it. A card of
    // another frame would take that frame along: a card of this one that stands apart goes to the
    // others first.
    if !groups.is_empty() {
        let before = was.map(|w| Before::of(w, &notes, view));
        let mut now = Framed::of(view, &notes, &nesting, before.as_ref());
        if !in_place(&next, view) {
            now.moved(&next, groups, &notes);
        }
        for group in groups {
            for _round in 0..8 {
                let gathered = gathered_to(&next, groups, group, &now, &notes, &taken);
                let Some((id, to)) = gathered else {
                    break;
                };
                next.positions.insert(id.to_string(), to);
                now.moved(&next, groups, &notes);
            }
            let mut out: Vec<&str> = now.come(&group.id).iter().map(|card| card.id).collect();
            out.retain(|id| !notes.contains(*id) && !taken(id));
            if !out.is_empty() {
                known.replace(Some((next.clone(), now.frames.clone())));
                next = moved_out(&next, &out, now.frames[group.id.as_str()], &blocked);
                now.moved(&next, groups, &notes);
            }
        }
    }
    Ok((!in_place(&next, view)).then_some(next))
}

/// Whether an object is the same to the frames of every view (`sameToFrames`): they go around
/// cards, whose places and sizes are the view's own, and of an object they ask what it is and what
/// it stands in. Every field is named here, so that a new one is decided on.
fn same_to_frames(was: &ModelObject, is: &ModelObject) -> bool {
    let ModelObject {
        id,
        kind,
        shape,
        uml,
        sysml,
        parent,
        name,
        description: _,
        technology: _,
        external: _,
        columns: _,
        inside: _,
        region: _,
        fill: _,
        icons: _,
        instances: _,
        view_enclosing: _,
        svg: _,
        drawn_text: _,
        tags: _,
        sources: _,
    } = was;
    (id, kind, shape, uml, sysml, parent)
        == (&is.id, &is.kind, &is.shape, &is.uml, &is.sysml, &is.parent)
        // A SysML port's name may stand beside it, and its box's frame goes around that too.
        && (sysml.is_none() || *name == is.name)
}

/// Whether the frames of two views are the same as far as the views say (`sameFrames`): not which
/// lines they show, what they leave off or what they are drawn in. Every field is named here, so
/// that a new one is decided on.
fn same_frames(was: &View, is: &View) -> bool {
    let View {
        id: _,
        name,
        scope,
        positions,
        sizes,
        groups,
        deployed,
        attached,
        flow,
        enclosing,
        interaction,
        connections: _,
        around: _,
        notation: _,
        left_off: _,
        context: _,
        sysml: _,
    } = was;
    (name, scope, deployed, enclosing, interaction)
        == (
            &is.name,
            &is.scope,
            &is.deployed,
            &is.enclosing,
            &is.interaction,
        )
        && flow.is_some() == is.flow.is_some()
        && (attached, sizes, groups) == (&is.attached, &is.sizes, &is.groups)
        && (positions.same(&is.positions) || same_record(positions, &is.positions))
}

/// The objects that are other ones to frames after a change, that came with it or went with it.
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
    let mut had: HashMap<&str, &Shared<ModelObject>> = HashMap::default();
    for object in had_all {
        had.insert(&object.id, object);
    }
    let mut other = HashSet::default();
    for object in has_all {
        let was = had.remove(object.id.as_str());
        if !was.is_some_and(|was| was.same(object) || same_to_frames(was, object)) {
            other.insert(object.id.clone());
        }
    }
    other.extend(had.into_keys().map(str::to_string));
    other
}

/// The deployment nodes of whose views one is another after a change: what is deployed in one may
/// be too (`opened::deployed_in`), and that every view of the node asks.
fn nodes_seen_into(before: &Workspace, after: &Workspace) -> HashSet<String> {
    let mut nodes = HashSet::default();
    for at in 0..before.views.len().max(after.views.len()) {
        let (was, is) = (before.views.get(at), after.views.get(at));
        if was.zip(is).is_some_and(|(was, is)| was.same(is)) {
            continue;
        }
        for scope in [was, is]
            .into_iter()
            .flatten()
            .filter_map(|v| v.scope.as_ref())
        {
            if is_deployment_node(after.model.object(scope)) {
                nodes.insert(scope.clone());
            }
        }
    }
    nodes
}

/// `keptClearOfFrames`: every view whose frames now run over cards that do not belong in them,
/// with those cards moved out.
///
/// Only the views a change can have moved a frame on are gone over (`framedAsBefore`). The frames of
/// a view are drawn by what the view says itself (`same_frames`) and by what its cards, the box it is
/// inside and the boxes around these are (`same_to_frames`: `other`, and all that stands in one of
/// them), and inside a deployment node by what is deployed in it. Where none of these is another, no
/// frame came over a card. Most changes are none of it, and the others are to one box or one view.
pub fn kept_clear_of_frames<'a>(
    before: &Workspace,
    after: Cow<'a, Workspace>,
) -> Applied<Cow<'a, Workspace>> {
    let mut ws = after;
    let other = all_inside(&ws, others(before, &ws));
    let nodes = nodes_seen_into(before, &ws);
    let mut were: Option<HashMap<&str, &Shared<View>>> = None;
    for index in 0..ws.views.len() {
        let view = &ws.views[index];
        // Nearly every view stands where it stood, and is the same part of both workspaces.
        let stood = before.views.get(index).filter(|was| was.same(view));
        if stood.is_some() && other.is_empty() && nodes.is_empty() {
            continue;
        }
        crate::work::did(1);
        if view.flow.is_some()
            || view.interaction.is_some()
            || (view.scope.is_none() && groups_of(view).is_empty())
        {
            continue;
        }
        let was = stood.or_else(|| {
            let were = were
                .get_or_insert_with(|| before.views.iter().map(|v| (v.id.as_str(), v)).collect());
            were.get(view.id.as_str()).copied()
        });
        if was.is_some_and(|was| framed_as_before(before, &ws, was, view, &other, &nodes)) {
            continue;
        }
        let view = view.clone();
        if let Some(cleared) = cleared_frames(before, &ws, &view, was.map(|v| &**v))? {
            ws.to_mut().views[index] = cleared.into();
        }
    }
    Ok(ws)
}

/// `framedAsBefore`: whether the frames of a view (`was` before the change) stand as they did.
fn framed_as_before(
    before: &Workspace,
    after: &Workspace,
    was: &Shared<View>,
    view: &Shared<View>,
    other: &HashSet<String>,
    nodes: &HashSet<String>,
) -> bool {
    let same = was.same(view);
    if !same && !same_frames(was, view) {
        return false;
    }
    let Some(scope) = &view.scope else {
        // A view of no box that is as it was stays as it is, whatever its cards are now.
        return same || !shows_one_of(view, other) || **was == **view;
    };
    !shows_one_of(view, other)
        && !other.contains(scope)
        && (!nodes.contains(scope)
            || opened::find_view_inside(before, scope) == opened::find_view_inside(after, scope))
}

/// Whether one of some objects has a card on a view.
fn shows_one_of(view: &View, objects: &HashSet<String>) -> bool {
    let (few, cards) = (objects.len(), view.positions.len());
    crate::work::did(few.min(cards));
    if few < cards {
        objects.iter().any(|id| view.positions.contains_key(id))
    } else {
        view.positions.keys().any(|id| objects.contains(id))
    }
}

/// The frames a card the model puts somewhere by itself keeps clear of (`firstFree`): every frame
/// of the view's groups, sticky notes counted.
pub fn frames_to_keep_clear(view: &View) -> Vec<Rect> {
    if groups_of(view).is_empty() {
        return Vec::new();
    }
    frame_boxes(view, &HashSet::default())
        .into_values()
        .collect()
}

#[cfg(test)]
pub(crate) mod tests {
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
    /// or on the one inside a box, its people around, or with a boundary around that box which holds a
    /// neighbour (J96). The model's twin: `diagram/testing/blocks.ts`.
    pub(crate) fn blocks(count: usize, on: &str) -> Workspace {
        let (inside, bounded) = (on != "landscape", on == "a box in a boundary");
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
                    object["kind"] = json!(if bounded { "component" } else { "container" });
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
            let mut opened = json!({ "id": "Box", "name": "Box", "kind": "softwareSystem" });
            if bounded {
                opened["kind"] = json!("container");
                opened["parent"] = json!("System");
                objects.push(json!({ "id": "System", "name": "System", "kind": "softwareSystem" }));
                objects.push(json!({ "id": "Beside", "name": "Beside", "kind": "container", "parent": "System" }));
                positions.insert("Beside".into(), json!({ "x": 0, "y": -260 }));
            }
            objects.push(opened);
            objects.push(json!({ "id": "Rider", "name": "Rider", "kind": "person" }));
            positions.insert("Rider".into(), json!({ "x": 0, "y": -600 }));
            let outermost = if bounded { "System" } else { "Box" };
            let both = json!({ outermost: { "x": 0, "y": 0 }, "Rider": { "x": 400, "y": 0 } });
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

    /// Which views a change can have moved a frame on is told without a look at the others: a box
    /// renamed cost more than half of what the whole change did, for the views with it on them and a
    /// walk over all 591 (#119). Here the work is what those views hold, however many more there are.
    #[test]
    fn only_views_a_change_can_touch_are_gone_over() {
        use crate::work::tests::{changes, large};
        // Nothing a frame is drawn by is another now.
        const UNSEEN: &[&str] = &[
            "objectRenamed",
            "objectEdited",
            "objectTagged",
            "connectionLabelled",
            "connectionsRemoved",
        ];
        // Something of the one view is: the line brings a card beside its frame.
        const ONE: &[&str] = &["objectsMoved", "cardResized", "cardsGrouped", "connected"];
        let cost = |systems: usize| -> Vec<(String, usize)> {
            let before = large(systems);
            changes(systems)
                .iter()
                .map(|event| {
                    let after = crate::events::apply_event(&before, event)
                        .unwrap_or_else(|_| panic!("not applied: {event}"))
                        .into_owned();
                    // Where each box stands is written down: finding it is one look.
                    for ws in [&before, &after] {
                        ws.model
                            .objects
                            .iter()
                            .for_each(|o| assert!(ws.model.object(&o.id).is_some()));
                    }
                    let work = crate::work::tests::work_of(|| {
                        let kept = kept_clear_of_frames(&before, Cow::Borrowed(&after));
                        assert!(kept.is_ok_and(|kept| *kept == after), "{event}");
                    });
                    (event["type"].as_str().expect("a kind").to_string(), work)
                })
                .collect()
        };
        let mut much = vec![];
        for ((kind, small), (_, large)) in cost(6).into_iter().zip(cost(24)) {
            if UNSEEN.contains(&kind.as_str()) && large > 1
                || ONE.contains(&kind.as_str()) && large > small
            {
                much.push(format!("{kind}: {small}, then {large}"));
            }
        }
        assert!(much.is_empty(), "{much:#?}");
    }

    /// The frames of a view were all worked out anew for each of them after each change, and each was
    /// held against every card (#119).
    #[test]
    fn a_change_of_a_view_with_many_frames_costs_no_more_than_the_view_is_larger() {
        let mut slow = vec![];
        for (on, view, kind) in [
            ("landscape", "landscape", "softwareSystem"),
            ("a box", "inside-Box", "container"),
        ] {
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
                let ws = blocks(9, on);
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
                    let ws = blocks(count, on);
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

    fn done(ws: &Workspace, event: &Value) -> Workspace {
        match crate::events::apply_event(ws, event) {
            Ok(after) => after.into_owned(),
            Err(_) => panic!("not applied: {event}"),
        }
    }

    /// Opening a large workspace plays its whole log, and each change of it went over the largest view
    /// again and again: 2,000 boxes with 4,491 changes took close to 4 seconds (#119). A change looks
    /// at each card of the view, and at each card in a frame, so often at most.
    #[test]
    fn a_change_looks_at_each_card_of_its_view_a_few_times() {
        let mut much = vec![];
        for (event, most) in [
            (
                json!({ "type": "objectAdded", "view": "landscape", "kind": "softwareSystem", "name": "New", "at": { "x": 640, "y": 260 } }),
                14,
            ),
            (
                json!({ "type": "cardResized", "view": "landscape", "object": "b0x1", "size": { "width": 340, "height": 120 } }),
                26,
            ),
            (
                json!({ "type": "cardsGrouped", "view": "landscape", "objects": ["b0x4", "b1x4"], "name": "New" }),
                42,
            ),
            (
                json!({ "type": "cardsUngrouped", "view": "landscape", "objects": ["b0x0"] }),
                36,
            ),
        ] {
            let ws = blocks(64, "landscape");
            let cards = ws.views[0].positions.len();
            // Where each box stands is written down the first time.
            drop(done(&ws, &event));
            let work = crate::work::tests::work_of(|| drop(done(&ws, &event)));
            assert!(work > cards, "only {work} for {cards} cards: {event}");
            if work > most * cards {
                much.push(format!("{} a card: {event}", work / cards));
            }
        }
        assert!(much.is_empty(), "{much:#?}");
    }

    /// What a change leaves alone of a view is the part it was, and no copy of it, found by where the
    /// ids in it lie in memory: of 2,000 cards each line drawn made 2,000 anew.
    #[test]
    fn a_change_copies_only_the_parts_of_a_view_it_changes() {
        // Where the ids lie of the cards, the lines and the frames of the first view.
        let parts = |ws: &Workspace| {
            let view = &ws.views[0];
            [
                view.positions.keys().map(|id| id.as_ptr()).collect(),
                view.connections.iter().map(|id| id.as_ptr()).collect(),
                groups_of(view).iter().map(|g| g.id.as_ptr()).collect(),
            ]
            .map(|part: Vec<*const u8>| part)
        };
        let line =
            json!({ "type": "connected", "view": "landscape", "from": "b0x0", "to": "b1x4" });
        let ws = done(&blocks(4, "landscape"), &line);
        for (event, changed) in [
            (line, "its lines"),
            (
                json!({ "type": "objectsMoved", "view": "landscape", "moves": [{ "object": "b0x4", "to": { "x": 650, "y": 10 } }] }),
                "its cards",
            ),
            (
                json!({ "type": "cardsGrouped", "view": "landscape", "objects": ["b0x4"], "name": "In 1" }),
                "its frames",
            ),
        ] {
            let after = done(&ws, &event);
            let made: Vec<&str> = ["its cards", "its lines", "its frames"]
                .into_iter()
                .zip(parts(&ws).iter().zip(&parts(&after)))
                .filter(|(_, (was, is))| was != is)
                .map(|(part, _)| part)
                .collect();
            assert_eq!(made, [changed], "{event}");
        }
    }

    #[test]
    fn a_card_is_elsewhere_that_was_moved_made_larger_stuck_on_one_or_is_new() {
        let view = |cards: Value| -> View {
            let mut view = json!({ "id": "landscape", "positions": {}, "connections": [], "sizes": {}, "attached": {} });
            for (id, [x, width, on]) in
                serde_json::from_value::<IndexMap<String, [i32; 3]>>(cards).expect("cards")
            {
                view["positions"][&id] = json!({ "x": x, "y": 0 });
                if width != 0 {
                    view["sizes"][&id] = json!({ "width": width, "height": 100 });
                }
                if on != 0 {
                    view["attached"][&id] = json!("a");
                }
            }
            serde_json::from_value(view).expect("a view")
        };
        let was = view(json!({ "a": [0, 0, 0], "b": [1, 300, 0], "c": [2, 0, 1], "d": [3, 0, 0] }));
        for (is, cards, gone) in [
            (
                json!({ "a": [0, 0, 0], "b": [1, 300, 0], "c": [2, 0, 1], "d": [3, 0, 0] }),
                "",
                "",
            ),
            (
                json!({ "a": [9, 0, 0], "b": [1, 300, 0], "c": [2, 0, 1], "d": [9, 0, 0] }),
                "ad",
                "",
            ),
            (
                json!({ "a": [0, 300, 0], "b": [1, 0, 0], "c": [2, 0, 0], "d": [3, 0, 1] }),
                "abcd",
                "",
            ),
            (
                json!({ "d": [3, 0, 0], "c": [2, 0, 1], "b": [1, 300, 0], "a": [0, 0, 0] }),
                "",
                "",
            ),
            (
                json!({ "a": [0, 0, 0], "e": [1, 0, 0], "d": [3, 0, 0] }),
                "e",
                "bc",
            ),
        ] {
            let is = view(is);
            let elsewhere = Elsewhere::between(&was, &is);
            assert_eq!(
                (&*elsewhere.cards.concat(), &*elsewhere.gone.concat()),
                (cards, gone)
            );
        }
    }

    /// Nor does a place tried in a drag.
    #[test]
    fn a_place_tried_on_a_view_with_many_frames_costs_no_more_either() {
        crate::work::tests::assert_grows_along(16, |count| {
            let ws = blocks(count, "landscape");
            let view = find_view(&ws, "landscape").expect("the view");
            let mut changed = view.clone();
            let (notes, at) = (HashSet::default(), Point { x: 270.0, y: 260.0 });
            changed.positions.insert("b0x3".into(), at);
            crate::work::tests::work_of(|| {
                assert!(group_frames_stay_clear(view, &changed, &notes));
            })
        });
    }
}
