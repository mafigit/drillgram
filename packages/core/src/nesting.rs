//! A part drawn inside its owner's card on an interconnection view (SysML 4/10,
//! `packages/model/src/sysml/nesting.ts`): where an interconnection view shows a box and a box
//! inside it, however deep, the owner is a container around what of it the view shows. Run after
//! every change (`keptNestedParts`), after the ports are stuck on their boxes' borders, which then
//! follow a container that grew.

use std::cmp::Ordering;

use crate::boxes::{self, CARD, is_attached, is_placed, is_sticky_note};
use crate::frames::{Rect, card_box};
use crate::js;
use crate::model::{ModelObject, Point, Size, View, Workspace};
use crate::opened;
use crate::quick::{HashMap, HashSet, IndexMap, IndexSet};
use crate::shared::Shared;
use crate::sysml;
use crate::uml;

/// The room between a container's border and what it holds, and above it, for its keyword and name.
pub(crate) const PAD: f64 = 24.0;
pub(crate) const HEAD: f64 = 56.0;
/// About how wide a character of a container's title is, at its 15 px semibold.
const NAME_CHARACTER: f64 = 8.6;
/// The room beside a container's title: the card's padding and border on both sides.
const NAME_SIDES: f64 = 32.0;
/// The room a container leaves to a card it grew over and pushed below it: twice `CARD_GAP`.
pub(crate) const GAP: f64 = 40.0;

/// `titleWidth`: how wide a container is at least for its title on one line.
pub(crate) fn title_width(object: Option<&ModelObject>) -> f64 {
    object.map_or(0.0, |o| {
        (js::length(&sysml::title(&o.name, o.sysml.as_ref())) as f64 * NAME_CHARACTER).ceil()
            + NAME_SIDES
    })
}

/// `around`: the box round some boxes, never none.
fn around(boxes: &[Rect]) -> Rect {
    let x = boxes.iter().map(|b| b.x).fold(f64::INFINITY, f64::min);
    let y = boxes.iter().map(|b| b.y).fold(f64::INFINITY, f64::min);
    let right = boxes
        .iter()
        .map(|b| b.x + b.width)
        .fold(f64::NEG_INFINITY, f64::max);
    let bottom = boxes
        .iter()
        .map(|b| b.y + b.height)
        .fold(f64::NEG_INFINITY, f64::max);
    Rect {
        x,
        y,
        width: right - x,
        height: bottom - y,
    }
}

fn inside(inner: Rect, outer: Rect) -> bool {
    inner.x >= outer.x
        && inner.y >= outer.y
        && inner.x + inner.width <= outer.x + outer.width
        && inner.y + inner.height <= outer.y + outer.height
}

/// How many cards of `nested` a card stands in, one in the other.
pub fn depth_in(nested: &IndexMap<String, String>, id: &str) -> usize {
    let mut depth = 0;
    let mut at = nested.get(id);
    while let Some(above) = at {
        if depth > nested.len() {
            break;
        }
        depth += 1;
        at = nested.get(above.as_str());
    }
    depth
}

/// `nestedCards`: each card of an interconnection view that stands in another card of it, by its
/// id, in the order of the view's cards: the nearest box above it that the view shows. A port
/// stands on its box's border, not in it; a sticky note in nothing. Empty for another notation.
pub fn nested_cards(ws: &Workspace, view: &View) -> IndexMap<String, String> {
    let mut nested = IndexMap::default();
    // Most workspaces have no such view: nothing is looked up for them.
    let interconnected = |v: &Shared<View>| v.notation.as_deref() == Some("sysmlInterconnection");
    if view.flow.is_some() || view.interaction.is_some() || !ws.views.iter().any(interconnected) {
        return nested;
    }
    let holds = |object: Option<&ModelObject>| {
        object.is_some_and(|o| {
            !uml::is_port(Some(o))
                && !is_sticky_note(Some(o))
                && view.scope.as_deref() != Some(o.id.as_str())
        })
    };
    for id in view.positions.keys() {
        let object = ws.model.object(id);
        let Some(object) = object.filter(|o| holds(Some(o))) else {
            continue;
        };
        let up = |o: &ModelObject| o.parent.as_deref().and_then(|id| ws.model.object(id));
        let mut at = up(object);
        let mut steps = 0;
        while let Some(here) = at
            && steps <= ws.model.objects.len()
        {
            if view.scope.as_deref() == Some(here.id.as_str()) {
                break;
            }
            if is_placed(view, &here.id) && holds(Some(here)) {
                nested.insert(id.clone(), here.id.clone());
                break;
            }
            at = up(here);
            steps += 1;
        }
    }
    // Asked last, of the few views that have a card in another: it goes up through the views around.
    let notation = || boxes::find_view(ws, &view.id).and_then(|v| sysml::nearest_notation(ws, v));
    if !nested.is_empty() && notation() != Some("sysmlInterconnection") {
        nested.clear();
    }
    nested
}

/// `nestedWith`: the cards of a view nested with one: the containers it stands in and what it
/// holds, however deep. They lie over each other by design, so a card moved is in none of their ways.
pub fn nested_with(ws: &Workspace, view: &View, id: &str) -> Vec<String> {
    let nested = nested_cards(ws, view);
    let mut found: IndexSet<String> = IndexSet::default();
    if nested.is_empty() {
        return Vec::new();
    }
    let mut at = nested.get(id);
    while let Some(here) = at
        && !found.contains(here)
    {
        found.insert(here.clone());
        at = nested.get(here);
    }
    for card in nested.keys() {
        let mut at = nested.get(card);
        let mut steps = 0;
        while let Some(here) = at
            && steps <= nested.len()
        {
            if here == id {
                found.insert(card.clone());
                break;
            }
            at = nested.get(here);
            steps += 1;
        }
    }
    found.into_iter().collect()
}

/// `oneInOther`: whether one of two cards stands in the other, however deep: they lie on each other
/// by design. `nested` as `nested_cards` gives it.
pub fn one_in_other(nested: &IndexMap<String, String>, a: &str, b: &str) -> bool {
    let stands_in = |card: &str, container: &str| {
        std::iter::successors(nested.get(card), |at| nested.get(*at))
            .take(nested.len() + 1)
            .any(|at| at == container)
    };
    stands_in(a, b) || stands_in(b, a)
}

/// The cards an arrangement of a view placed: they stay where it put them, also one whose place it
/// kept while its container's corner went elsewhere.
pub struct Arranged<'a> {
    pub view: &'a str,
    pub cards: HashSet<&'a str>,
}

/// `keptNestedParts`: the interconnection views with their parts inside their owners' cards;
/// none when nothing changes.
pub fn kept_nested_parts(
    before: &Workspace,
    after: &Workspace,
    arranged: Option<&Arranged>,
) -> Option<Workspace> {
    if !after
        .views
        .iter()
        .any(|v| v.notation.as_deref() == Some("sysmlInterconnection"))
    {
        return None;
    }
    let mut changed = false;
    let were: HashMap<&str, &View> = before.views.iter().map(|v| (v.id.as_str(), &**v)).collect();
    let views: Vec<Shared<View>> = after
        .views
        .iter()
        .map(|view| {
            let was = were.get(view.id.as_str()).copied();
            let placed = arranged.filter(|one| one.view == view.id);
            match nested_view(after, view, was, placed.map(|one| &one.cards)) {
                Some(kept) => {
                    changed = true;
                    kept.into()
                }
                None => view.clone(),
            }
        })
        .collect();
    changed.then(|| Workspace {
        views,
        ..after.clone()
    })
}

/// A view at work: the positions and sizes as they change.
struct Work<'w> {
    ws: &'w Workspace,
    view: &'w View,
    nested: IndexMap<String, String>,
    current: View,
}

impl Work<'_> {
    fn object(&self, id: &str) -> Option<&ModelObject> {
        self.ws.model.object(id)
    }

    fn at(&self, id: &str) -> Point {
        self.current.positions[id]
    }

    fn set(&mut self, id: &str, at: Point) {
        self.current.positions.insert(id.to_string(), at);
    }

    fn box_on(&self, id: &str) -> Rect {
        card_box(&self.current, id)
    }

    /// `held`: all a container holds on the view, however deep, its ports and theirs too; its
    /// own ports with `ports`.
    fn held(&self, container: &str, ports: bool) -> Vec<String> {
        let mut all = Vec::new();
        self.walk(container, container, ports, &mut all);
        all
    }

    fn walk(&self, owner: &str, container: &str, ports: bool, all: &mut Vec<String>) {
        for id in self.current.positions.keys() {
            // By where it stands, not by its owner, which the view may not show.
            let stands = self.nested.get(id).map(String::as_str) == Some(owner);
            let port = || {
                let object = self.object(id);
                uml::is_port(object)
                    && object.and_then(|o| o.parent.as_deref()) == Some(owner)
                    && (owner != container || ports)
            };
            if !stands && !port() {
                continue;
            }
            all.push(id.clone());
            self.walk(id, container, ports, all);
        }
    }

    /// `reach`: what a card takes on the view, its box and a port's name outside its box.
    fn reach(&self, id: &str) -> Rect {
        let card = self.box_on(id);
        let Some(object) = self.object(id) else {
            return card;
        };
        let Some(parent) = object.parent.as_deref() else {
            return card;
        };
        if !uml::is_port(Some(object))
            || !sysml::port_name_outside(object)
            || !is_placed(self.view, parent)
        {
            return card;
        }
        let title = sysml::title(&object.name, object.sysml.as_ref());
        around(&[
            card,
            sysml::outside_name_box(self.box_on(parent), card, &title),
        ])
    }

    /// `reachAll`: what a card takes with all it holds and their ports, their names too.
    fn reach_all(&self, id: &str) -> Rect {
        let mut all = vec![self.box_on(id)];
        all.extend(self.held(id, true).iter().map(|one| self.reach(one)));
        around(&all)
    }

    /// How deep a container stands: one held by none is 0.
    fn depth(&self, id: &str) -> usize {
        let mut count = 0;
        let mut at = self.nested.get(id);
        while let Some(here) = at
            && count <= self.nested.len()
        {
            count += 1;
            at = self.nested.get(here);
        }
        count
    }

    fn shift(&mut self, ids: &[String], dx: f64, dy: f64) {
        for one in ids {
            let at = self.at(one);
            self.set(
                one,
                Point {
                    x: at.x + dx,
                    y: at.y + dy,
                },
            );
        }
    }
}

/// JavaScript's `<` on two texts: by their UTF-16 code units.
fn js_less(a: &str, b: &str) -> bool {
    a.encode_utf16().cmp(b.encode_utf16()) == Ordering::Less
}

/// `nestedView`: a view with its parts in their owners' cards; none when nothing changes.
fn nested_view(
    ws: &Workspace,
    view: &View,
    was: Option<&View>,
    placed: Option<&HashSet<&str>>,
) -> Option<View> {
    let nested = nested_cards(ws, view);
    if nested.is_empty() {
        return None;
    }
    let mut current = view.clone();
    current.sizes = Some(view.sizes.clone().unwrap_or_default());
    let mut work = Work {
        ws,
        view,
        nested,
        current,
    };
    let mut containers: Vec<String> = work
        .nested
        .values()
        .cloned()
        .collect::<IndexSet<_>>()
        .into_iter()
        .collect();
    let holders: IndexSet<String> = containers.iter().cloned().collect();
    // A container moved takes along what it holds and did not move itself, nor was placed there by an
    // arrangement, a port with its box.
    let stays = |id: &str| {
        let on = view.attached.as_ref().and_then(|attached| attached.get(id));
        placed.is_some_and(|placed| {
            placed.contains(id) || on.is_some_and(|on| placed.contains(on.as_str()))
        })
    };
    if let Some(was) = was {
        js::sort_by(&mut containers, |a, b| work.depth(a).cmp(&work.depth(b)));
        for container in &containers {
            let Some(from) = was.positions.get(container) else {
                continue;
            };
            let to = view.positions[container.as_str()];
            let (dx, dy) = (to.x - from.x, to.y - from.y);
            if dx == 0.0 && dy == 0.0 {
                continue;
            }
            for id in work.held(container, false) {
                let Some(before) = was.positions.get(&id) else {
                    continue;
                };
                let now = view.positions[id.as_str()];
                if stays(&id) || before.x != now.x || before.y != now.y {
                    continue;
                }
                work.set(
                    &id,
                    Point {
                        x: before.x + dx,
                        y: before.y + dy,
                    },
                );
            }
        }
    }
    // A part new on the view goes into its owner's card, laid out as on the view inside its
    // owner, unless it stands in it already.
    let mut fresh: Vec<String> = work
        .nested
        .keys()
        .filter(|id| was.is_none_or(|was| !is_placed(was, id)))
        .cloned()
        .collect();
    js::sort_by(&mut fresh, |a, b| work.depth(a).cmp(&work.depth(b)));
    let mut settled: IndexSet<String> = work
        .nested
        .keys()
        .filter(|id| !fresh.contains(id))
        .cloned()
        .collect();
    for id in &fresh {
        let container = work.nested[id.as_str()].clone();
        let outer = work.box_on(&container);
        let from = work.at(id);
        if !inside(work.box_on(id), outer) {
            let owner = work.object(id).and_then(|o| o.parent.as_deref());
            let inner = if owner == Some(container.as_str()) {
                opened::find_view_inside(work.ws, &container)
            } else {
                None
            };
            let siblings: Vec<&String> = settled
                .iter()
                .filter(|other| work.nested.get(*other) == Some(&container))
                .collect();
            let anchor = inner
                .filter(|inner| is_placed(inner, id))
                .and_then(|inner| {
                    siblings
                        .iter()
                        .find(|other| is_placed(inner, other))
                        .copied()
                });
            let place = match (inner, anchor) {
                (Some(inner), Some(anchor)) => {
                    let (here, there) = (work.at(anchor), inner.positions[anchor.as_str()]);
                    let mine = inner.positions[id.as_str()];
                    Point {
                        x: here.x + mine.x - there.x,
                        y: here.y + mine.y - there.y,
                    }
                }
                _ => {
                    // Below what the container holds already.
                    let bottom = siblings
                        .iter()
                        .map(|other| {
                            let b = work.box_on(other);
                            b.y + b.height + PAD
                        })
                        .fold(outer.y + HEAD, f64::max);
                    Point {
                        x: outer.x + PAD,
                        y: if siblings.is_empty() {
                            outer.y + HEAD
                        } else {
                            bottom
                        },
                    }
                }
            };
            work.set(id, place);
            // What it holds comes with it, its ports too.
            let held = work.held(id, true);
            work.shift(&held, place.x - from.x, place.y - from.y);
            // The names of its ports on its left side stand in the container too: it goes right by them.
            let over = work.at(id).x - work.reach_all(id).x;
            if over > 0.0 {
                let mut all = vec![id.clone()];
                all.extend(work.held(id, true));
                work.shift(&all, over, 0.0);
            }
        }
        settled.insert(id.clone());
    }
    // Each container as large as what it holds needs, the deepest first.
    js::sort_by(&mut containers, |a, b| work.depth(b).cmp(&work.depth(a)));
    for container in &containers {
        let boxes: Vec<Rect> = work
            .held(container, false)
            .iter()
            .map(|one| work.reach(one))
            .collect();
        if boxes.is_empty() {
            continue;
        }
        let all = around(&boxes);
        let (left, top) = (all.x - PAD, all.y - HEAD);
        let (right, bottom) = (all.x + all.width + PAD, all.y + all.height + PAD);
        work.set(container, Point { x: left, y: top });
        let size = Size {
            width: CARD
                .width
                .max(right - left)
                .max(title_width(work.object(container))),
            height: CARD.height.max(bottom - top),
        };
        work.current
            .sizes
            .get_or_insert_default()
            .insert(container.clone(), size);
    }
    // What a container grew over goes below it: each card or outermost container that overlaps
    // another goes under it, what it holds and its ports with it, until none overlaps.
    let near = |a: Rect, b: Rect| {
        a.x < b.x + b.width + GAP
            && b.x < a.x + a.width + GAP
            && a.y < b.y + b.height + GAP
            && b.y < a.y + a.height + GAP
    };
    for _ in 0..50 {
        if containers.is_empty() {
            break;
        }
        let blocks: Vec<(String, Rect)> = work
            .current
            .positions
            .keys()
            .filter(|id| {
                let object = work.object(id);
                !work.nested.contains_key(*id)
                    && view.scope.as_deref() != Some(id.as_str())
                    && !uml::is_port(object)
                    && !is_sticky_note(object)
                    && !is_attached(view, id)
            })
            .map(|id| (id.clone(), work.reach_all(id)))
            .collect();
        let clash = blocks.iter().find_map(|a| {
            blocks
                .iter()
                .filter(|b| js_less(&a.0, &b.0) && near(a.1, b.1))
                .find(|b| holders.contains(&a.0) || holders.contains(&b.0))
                .map(|b| (a, b))
        });
        let Some((a, b)) = clash else {
            break;
        };
        let (upper, lower) = if a.1.y <= b.1.y { (a, b) } else { (b, a) };
        let dy = upper.1.y + upper.1.height + GAP - lower.1.y;
        let mut all = vec![lower.0.clone()];
        all.extend(work.held(&lower.0, true));
        work.shift(&all, 0.0, dy);
    }
    let sizes = work.current.sizes.as_ref().expect("set above");
    let same = work
        .current
        .positions
        .iter()
        .all(|(id, at)| view.positions[id.as_str()] == *at)
        && sizes.iter().all(|(id, size)| {
            view.sizes
                .as_ref()
                .and_then(|s| s.get(id))
                .is_some_and(|was| was.width == size.width && was.height == size.height)
        });
    (!same).then_some(work.current)
}
