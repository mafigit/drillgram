//! "Fit to screen" (apps/web `components/canvas/fit.ts`): the diagram on the canvas, clear of what
//! stands over its edges, as large as that leaves it, and never so small that a card's name cannot
//! be read. The numbers are worked out in the reference's order, so that a view is the same to the
//! last bit; what is only counted is counted on more bits at once.

use serde::{Deserialize, Serialize};

use crate::display::frame_names::{NamedFrame, grown_in};
use crate::frames::Rect;
use crate::js::hypot;
use crate::model::Size;
use crate::opened::{FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP};
use crate::scene::geometry::{js_max, js_min};

/// The title of the diagram and the tabs of its views, top left.
pub const TITLE_ROOM: f64 = 56.0;
/// The floating toolbar at the bottom of the canvas.
pub const TOOLBAR_HEIGHT: f64 = 80.0;
/// Narrower than this (a phone), the zoom buttons and the key stand in a row above the toolbar.
const NARROW: f64 = 640.0;
/// The smallest zoom a pinch or the zoom buttons take the view to; a phone goes further.
pub const MIN_ZOOM: f64 = 0.2;
pub const MIN_ZOOM_NARROW: f64 = 0.1;
/// The largest a card's name is drawn far out, px of the diagram (`FAR_NAME_MOST`, frameNames.ts).
pub const FAR_NAME_MOST: f64 = 34.0;
const ABOVE_THE_TOOLBAR: f64 = 50.0;
/// Between the outermost card and the edge of the canvas, and between a card and a panel over it.
const AIR: f64 = 24.0;
const EPSILON: f64 = 1e-6;
/// On a phone, the most room the part that reads leaves empty under the title while cards lie below
/// the free room (#82).
const BAND: f64 = 40.0;
/// A little larger than the smallest zoom, where at it the canvas's edge would cut a card.
const NEARER: [f64; 7] = [1.0, 1.04, 1.08, 1.13, 1.18, 1.24, 1.3];
/// The most moves along an axis a search for the part that reads tries.
const MOVES: usize = 240;

/// The smallest zoom a fit takes: a hair over where a card's name is 12 px of the screen (#78).
pub fn readable_zoom() -> f64 {
    ((12.0 / FAR_NAME_MOST) * 1000.0).ceil() / 1000.0
}

/// The room the toolbar takes at the bottom of a canvas this wide, and on a phone what stands above it.
pub fn toolbar_room(canvas_width: f64) -> f64 {
    TOOLBAR_HEIGHT
        + if canvas_width < NARROW {
            ABOVE_THE_TOOLBAR
        } else {
            0.0
        }
}

/// On a phone, the canvas's bottom that the toolbar and the row over it take (`coveredStrip`, #82).
pub fn covered_strip(canvas_width: f64) -> f64 {
    if canvas_width < NARROW {
        toolbar_room(canvas_width)
    } else {
        0.0
    }
}

/// Where the view is: a point `p` of the diagram stands at `p * zoom + (x, y)` on the canvas.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Camera {
    pub x: f64,
    pub y: f64,
    pub zoom: f64,
}

/// The view a fit gives, and whether all of the diagram is in it.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Fit {
    pub x: f64,
    pub y: f64,
    pub zoom: f64,
    pub whole: bool,
}

impl Fit {
    pub fn camera(&self) -> Camera {
        Camera {
            x: self.x,
            y: self.y,
            zoom: self.zoom,
        }
    }
}

/// What is shown first where not all can be: one of the cards, by its place among them, or a box
/// that is none of them.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(untagged)]
pub enum Focus {
    Card(usize),
    Beside(Rect),
}

/// The panels over the canvas and what a fit is to do beside them (`FitRoom`).
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FitRoom {
    pub framed: bool,
    pub corner: Option<Size>,
    pub minimap: Option<Size>,
    pub key: Option<Size>,
    pub controls: Option<Size>,
    pub above: Option<Size>,
    pub said: Option<Size>,
    pub least: Option<f64>,
    pub max_zoom: Option<f64>,
    pub top: bool,
    pub focus: Vec<Focus>,
    pub frames: Vec<Rect>,
    pub names: Vec<NamedFrame>,
}

/// A rectangle by its edges, px of the screen; or the moves (x, y) of the view a card may not take.
#[derive(Clone, Copy, Debug)]
struct Edges {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

/// The box around all of these (`boundsOf`).
pub(super) fn bounds_of(boxes: &[Rect]) -> Rect {
    let least = |of: fn(&Rect) -> f64| boxes.iter().map(of).fold(f64::INFINITY, js_min);
    let most = |of: fn(&Rect) -> f64| boxes.iter().map(of).fold(f64::NEG_INFINITY, js_max);
    let left = least(|b| b.x);
    let top = least(|b| b.y);
    Rect {
        x: left,
        y: top,
        width: most(|b| b.x + b.width) - left,
        height: most(|b| b.y + b.height) - top,
    }
}

/// `placeFit`: the cards and what reaches beyond them (`beyond`: frames, labels) all in the room the
/// canvas has, as large as fits, clear of the panels, never below the smallest readable zoom. Where
/// even that cannot show it all, the part with the most of the focus in it.
pub fn place_fit(cards: &[Rect], canvas: Size, room: &FitRoom, beyond: &[Rect]) -> Fit {
    if let Some(whole) = place_whole(cards, canvas, room, beyond) {
        return whole;
    }
    // Not all of it: the part that reads, beside the minimap, which shows now.
    let over = panels_of(
        canvas,
        room,
        room.corner.or(room.minimap),
        room.said,
        room.controls.or(room.above),
    );
    let least = room.least.unwrap_or_else(readable_zoom);
    let part = readable_part(cards, canvas, free_room(canvas), &over, least, room);
    Fit {
        x: part.x,
        y: part.y,
        zoom: part.zoom,
        whole: false,
    }
}

fn free_room(canvas: Size) -> Edges {
    Edges {
        left: AIR,
        top: TITLE_ROOM,
        right: canvas.width - AIR,
        bottom: canvas.height - toolbar_room(canvas.width),
    }
}

/// What stands over the canvas: what is in the corner, the key, and the controls with `said` over
/// them.
fn panels_of(
    canvas: Size,
    room: &FitRoom,
    corner: Option<Size>,
    said: Option<Size>,
    controls: Option<Size>,
) -> Vec<Edges> {
    let corner = corner.map(|corner| Edges {
        left: canvas.width - corner.width,
        top: f64::NEG_INFINITY,
        right: f64::INFINITY,
        bottom: corner.height,
    });
    let key = room.key.map(|key| Edges {
        left: f64::NEG_INFINITY,
        top: canvas.height - key.height - AIR,
        right: key.width + AIR,
        bottom: f64::INFINITY,
    });
    let said = said.unwrap_or(Size {
        width: 0.0,
        height: 0.0,
    });
    let controls = controls.map(|controls| Edges {
        left: canvas.width - js_max(controls.width, said.width) - AIR,
        top: canvas.height - controls.height - said.height - AIR,
        right: f64::INFINITY,
        bottom: f64::INFINITY,
    });
    corner.into_iter().chain(key).chain(controls).collect()
}

/// `namesAbove`: what the names at a zoom take above all else, `top`: no other says anything about where
/// the view goes.
fn names_above(top: f64, zoom: f64, names: &[NamedFrame]) -> Vec<Rect> {
    let font = super::camera::group_font(zoom);
    let grown = names.iter().filter_map(|name| grown_in(name, font));
    grown.filter(|name| name.y < top).collect()
}

/// A smaller view may have the names a step larger: so often it is looked again.
const NAMES_TRIED: usize = 4;

/// `placeWhole`: `place_fit` where it shows all of it; none where that would be too small to read.
pub fn place_whole(cards: &[Rect], canvas: Size, room: &FitRoom, beyond: &[Rect]) -> Option<Fit> {
    let mut view = place_all(cards, canvas, room, beyond)?;
    let ys = cards.iter().chain(beyond).map(|b| b.y);
    let top = ys.fold(f64::INFINITY, js_min);
    for _ in 0..NAMES_TRIED {
        let above = names_above(top, view.zoom, &room.names);
        let clear = |name: &Rect| name.y * view.zoom + view.y >= TITLE_ROOM - EPSILON;
        if above.iter().all(clear) {
            break;
        }
        // Where the whole has no room for them it is shown still: a card says more than the name of a frame.
        let beyond: Vec<Rect> = beyond.iter().chain(&above).copied().collect();
        let Some(lower) = place_all(cards, canvas, room, &beyond) else {
            break;
        };
        view = lower;
    }
    Some(view)
}

fn place_all(cards: &[Rect], canvas: Size, room: &FitRoom, beyond: &[Rect]) -> Option<Fit> {
    let least = room.least.unwrap_or_else(readable_zoom);
    let most = js_max(least, room.max_zoom.unwrap_or(1.0));
    if cards.is_empty() {
        return Some(Fit {
            x: 0.0,
            y: 0.0,
            zoom: 1.0,
            whole: true,
        });
    }
    let mut all: Vec<Rect> = cards.iter().chain(beyond).copied().collect();
    if room.framed {
        // The frame of an opened box: one box around all of the cards.
        let bounds = bounds_of(&all);
        all.push(Rect {
            x: bounds.x - FRAME_SIDE,
            y: bounds.y - FRAME_TOP,
            width: bounds.width + 2.0 * FRAME_SIDE,
            height: bounds.height + FRAME_TOP + FRAME_BOTTOM,
        });
    }
    let outer = bounds_of(&all);
    let free = free_room(canvas);

    // All of it: the largest zoom at which a place clear of the panels is found, the minimap aside,
    // which goes once all is in sight.
    let over = panels_of(canvas, room, room.corner, None, room.controls);
    let largest = js_min(
        js_min(most, (free.right - free.left) / outer.width),
        (free.bottom - free.top) / outer.height,
    );
    if largest >= least {
        let place =
            |zoom: f64, lift: bool| place_at(&all, outer, free, &over, zoom, room.top, lift);
        let mut zoom = largest;
        let mut at = place(zoom, false);
        if at.is_none() && place(least, false).is_some() {
            let (mut low, mut high) = (least, largest);
            for _ in 0..18 {
                let middle = (low + high) / 2.0;
                if place(middle, false).is_some() {
                    low = middle;
                } else {
                    high = middle;
                }
            }
            zoom = low;
            at = place(zoom, false);
        }
        // Placed once more, now that the zoom is known: above the key where it is smaller than full size.
        if let Some(at) = at {
            let (x, y) = place(zoom, zoom < most - 1e-6).unwrap_or(at);
            return Some(Fit {
                x,
                y,
                zoom,
                whole: true,
            });
        }
    }
    None
}

fn inside(value: f64, low: f64, high: f64) -> bool {
    value > low + EPSILON && value < high - EPSILON
}

/// The free stretch around `at` along one axis, between `low` and `high`, outside the open ranges
/// given; none where `at` is in one.
fn stretch(
    at: f64,
    low: f64,
    high: f64,
    ranges: impl Iterator<Item = (f64, f64)>,
) -> Option<(f64, f64)> {
    let (mut from, mut to) = (low, high);
    for (start, end) in ranges {
        if inside(at, start, end) {
            return None;
        }
        if end <= at + EPSILON {
            from = js_max(from, end);
        }
        if start >= at - EPSILON {
            to = js_min(to, start);
        }
    }
    Some((from, to))
}

/// `placeAt`: a move of the view (x, y) at this zoom that shows every box in `free` and none under a
/// panel, in the middle of the room it has there (at its top for a diagram that grows downwards;
/// `lift`: above what stands under it, where it fits there); else none.
fn place_at(
    boxes: &[Rect],
    outer: Rect,
    free: Edges,
    panels: &[Edges],
    zoom: f64,
    top: bool,
    lift: bool,
) -> Option<(f64, f64)> {
    let xs = (
        free.left - outer.x * zoom,
        free.right - (outer.x + outer.width) * zoom,
    );
    let ys = (
        free.top - outer.y * zoom,
        free.bottom - (outer.y + outer.height) * zoom,
    );
    if xs.0 > xs.1 + EPSILON || ys.0 > ys.1 + EPSILON {
        return None;
    }
    let room = Edges {
        left: xs.0,
        right: js_max(xs.0, xs.1),
        top: ys.0,
        bottom: js_max(ys.0, ys.1),
    };
    // Only what can reach a panel from somewhere in that room.
    let ranges: Vec<Edges> = boxes
        .iter()
        .flat_map(|b| {
            // The moves of the view that put this box under this panel: those strictly inside.
            panels.iter().map(move |panel| Edges {
                left: panel.left - (b.x + b.width) * zoom,
                right: panel.right - b.x * zoom,
                top: panel.top - (b.y + b.height) * zoom,
                bottom: panel.bottom - b.y * zoom,
            })
        })
        .filter(|range| {
            range.left < room.right - EPSILON
                && range.right > room.left + EPSILON
                && range.top < room.bottom - EPSILON
                && range.bottom > room.top + EPSILON
        })
        .collect();
    let want = (
        (room.left + room.right) / 2.0,
        if top {
            room.top
        } else {
            (room.top + room.bottom) / 2.0
        },
    );
    let across = |x: f64| {
        ranges
            .iter()
            .filter(move |range| inside(x, range.left, range.right))
            .map(|range| (range.top, range.bottom))
    };
    let along = |y: f64| {
        ranges
            .iter()
            .filter(move |range| inside(y, range.top, range.bottom))
            .map(|range| (range.left, range.right))
    };
    let clamp = |value: f64, low: f64, high: f64| js_min(high, js_max(low, value));
    let xs_tried = [want.0, room.left, room.right]
        .into_iter()
        .chain(ranges.iter().flat_map(|range| [range.left, range.right]))
        .map(|x| clamp(x, room.left, room.right));
    let mut best: Option<(f64, f64, f64)> = None;
    // One try of each place: the reference takes them out of a `Set`, where -0 is 0.
    let mut tried = std::collections::HashSet::new();
    for x in xs_tried.map(|x| x + 0.0) {
        if !tried.insert(x.to_bits()) {
            continue;
        }
        let blocks: Vec<(f64, f64)> = across(x).collect();
        let ys_tried = [want.1, room.top, room.bottom]
            .into_iter()
            .chain(blocks.iter().flat_map(|&(start, end)| [start, end]))
            .map(|y| clamp(y, room.top, room.bottom));
        for y in ys_tried {
            // The nearer first asked, as it costs less than whether the place is free.
            let far = hypot(x - want.0, y - want.1);
            let nearer = best.is_none_or(|best| far < best.2 - EPSILON);
            if !nearer || blocks.iter().any(|&(start, end)| inside(y, start, end)) {
                continue;
            }
            best = Some((x, y, far));
        }
    }
    let (best_x, best_y, _) = best?;
    // In the middle of the free stretch it found, up and down, then across. Shown smaller than full
    // size, in the middle of the room above what stands under it (the key, the controls) where it
    // fits there (#62).
    let (low, high) = stretch(best_y, room.top, room.bottom, across(best_x))?;
    let (left, right) = (
        outer.x * zoom + best_x,
        (outer.x + outer.width) * zoom + best_x,
    );
    let above = panels
        .iter()
        .filter(|panel| {
            lift && panel.bottom == f64::INFINITY && panel.left < right && panel.right > left
        })
        .map(|panel| panel.top - (outer.y + outer.height) * zoom)
        .fold(high, js_min);
    let y = if top {
        low
    } else if above >= low {
        (low + above) / 2.0
    } else {
        (low + high) / 2.0
    };
    let x = match stretch(best_x, room.left, room.right, along(y)) {
        Some(wide) => (wide.0 + wide.1) / 2.0,
        None => best_x,
    };
    Some((x, y))
}

/// What 64 cards do along one axis at a move of the view, a bit each: on the canvas, cut by its edge,
/// in the free room; along the height on a phone too: in the toolbar's room (`strip`), near the
/// title (`high`), below the free room (`low`).
#[derive(Clone, Copy, Default)]
struct Cards {
    on: u64,
    cut: u64,
    free: u64,
    strip: u64,
    high: u64,
    low: u64,
}

/// What the cards and the frames do along one axis at a move of the view (`Along`).
struct Along {
    /// The words with a card on the canvas, from the first to after the last: the others say nothing.
    live: (usize, usize),
    cards: Vec<Cards>,
    /// How many of the focus are in the free room: no view here shows more of them.
    seen: u32,
    /// Of the cards in the free room those over a panel: of each 64 a word for every panel.
    over: Vec<u64>,
    /// Of each frame whether it is on the canvas, and whether the edge cuts it.
    frames: Vec<(bool, bool)>,
}

#[derive(Clone, Copy, PartialEq)]
enum Axis {
    X,
    Y,
}

fn span(card: &Rect, axis: Axis) -> (f64, f64) {
    match axis {
        Axis::X => (card.x, card.width),
        Axis::Y => (card.y, card.height),
    }
}

/// How good a view is, smaller first; -step last. Every part is a whole number but the last.
type Key = [f64; 6];

/// `ranks`: the first `parts` of two keys compared.
fn ranks(a: &Key, b: &Key, parts: usize) -> f64 {
    for at in 0..parts {
        if (a[at] - b[at]).abs() > EPSILON {
            return a[at] - b[at];
        }
    }
    0.0
}

/// The cards along one axis: where each begins, how long it is and which it is, the first first.
struct Sorted {
    cards: Vec<(f64, f64, usize)>,
    longest: f64,
}

struct Reading<'a> {
    cards: &'a [Rect],
    /// The cards along each axis: only those about the canvas are looked at in a view.
    sorted: [Sorted; 2],
    frames: &'a [Rect],
    panels: &'a [Edges],
    canvas: Size,
    free: Edges,
    phone: bool,
    words: usize,
    /// The cards of the focus, a bit each.
    focal: Vec<u64>,
}

#[derive(Clone)]
struct Best {
    zoom: f64,
    x: f64,
    y: f64,
    key: Key,
    far: f64,
}

impl Reading<'_> {
    /// A move inside each stretch between the moves along one axis where what a card does there
    /// changes; at most `MOVES`, evenly.
    fn moves(&self, zoom: f64, axis: Axis) -> Vec<f64> {
        let edges = match axis {
            Axis::X => [0.0, self.canvas.width, self.free.left, self.free.right],
            Axis::Y => [0.0, self.canvas.height, self.free.top, self.free.bottom],
        };
        let mut events: Vec<f64> = self
            .cards
            .iter()
            .chain(self.frames)
            .flat_map(|card| {
                let (start, size) = span(card, axis);
                edges
                    .into_iter()
                    .flat_map(move |edge| [edge - start * zoom, edge - (start + size) * zoom])
            })
            // -0 and 0 are one event.
            .map(|event| event + 0.0)
            .collect();
        events.sort_unstable_by(f64::total_cmp);
        events.dedup();
        let last = events.len() - 1;
        let mut all = Vec::with_capacity(events.len() + 1);
        all.push(events[0] - 1.0);
        all.extend(events.windows(2).map(|pair| (pair[0] + pair[1]) / 2.0));
        all.push(events[last] + 1.0);
        let every = all.len().div_ceil(MOVES);
        if every <= 1 {
            return all;
        }
        all.into_iter().step_by(every).collect()
    }

    fn along(&self, zoom: f64, axis: Axis, at: f64) -> Along {
        let (size, low, high) = match axis {
            Axis::X => (self.canvas.width, self.free.left, self.free.right),
            Axis::Y => (self.canvas.height, self.free.top, self.free.bottom),
        };
        let frames = self.frames.iter().map(|frame| {
            let (from, length) = span(frame, axis);
            let start = from * zoom + at;
            let end = start + length * zoom;
            (
                !(end <= 0.0 || start >= size),
                length * zoom <= size + EPSILON && (start < -EPSILON || end > size + EPSILON),
            )
        });
        let mut sets = Along {
            live: (self.words, 0),
            cards: vec![Cards::default(); self.words],
            seen: 0,
            over: vec![0; self.words * self.panels.len()],
            frames: frames.collect(),
        };
        // Those off the canvas say nothing, but on a phone that they lie below the free room, which
        // on a canvas lower than the toolbar ends above its top.
        let Sorted { cards, longest } = &self.sorted[axis as usize];
        let below = self.phone && axis == Axis::Y;
        let off = if below { js_min(0.0, high) } else { 0.0 };
        let first = cards.partition_point(|card| card.0 * zoom + at + longest * zoom <= off);
        let rest = &cards[first..];
        let last = if below {
            rest.len()
        } else {
            rest.partition_point(|card| card.0 * zoom + at < size)
        };
        crate::work::did(last);
        for &(from, length, index) in &rest[..last] {
            let start = from * zoom + at;
            let end = start + length * zoom;
            let word = index >> 6;
            let bit = 1u64 << (index & 63);
            let cards = &mut sets.cards[word];
            if !(end <= 0.0 || start >= size) {
                cards.on |= bit;
                if start < -EPSILON || end > size + EPSILON {
                    cards.cut |= bit;
                }
            }
            if below {
                if start >= high - EPSILON {
                    cards.strip |= bit;
                }
                if start <= low + BAND + EPSILON {
                    cards.high |= bit;
                }
                if end > high + EPSILON {
                    cards.low |= bit;
                }
            }
            if !(start >= low - EPSILON && end <= high + EPSILON) {
                continue;
            }
            cards.free |= bit;
            // Under a panel is asked only of a card in the free room.
            let over = sets.over[word * self.panels.len()..].iter_mut();
            for (over, panel) in over.zip(self.panels) {
                let (from, to) = match axis {
                    Axis::X => (panel.left, panel.right),
                    Axis::Y => (panel.top, panel.bottom),
                };
                if end > from + EPSILON && start < to - EPSILON {
                    *over |= bit;
                }
            }
        }
        for (word, cards) in sets.cards.iter().enumerate() {
            if cards.on != 0 {
                sets.live = (sets.live.0.min(word), word + 1);
            }
            sets.seen += (cards.free & self.focal[word]).count_ones();
        }
        sets
    }

    /// What 64 cards do across and along the height, wherever some can be on the canvas in a view.
    fn both<'s>(
        xs: &'s Along,
        ys: &'s Along,
    ) -> impl Iterator<Item = (usize, &'s Cards, &'s Cards)> {
        let from = xs.live.0.max(ys.live.0);
        let to = xs.live.1.min(ys.live.1).max(from);
        crate::work::did(to - from);
        let pairs = xs.cards[from..to].iter().zip(&ys.cards[from..to]);
        pairs.enumerate().map(move |(at, (x, y))| (from + at, x, y))
    }

    /// The cards and frames the canvas's edge cuts in a view: what is judged first. Counted no
    /// further than to more than `most`.
    fn cuts(xs: &Along, ys: &Along, most: u32) -> u32 {
        let mut cuts = 0;
        for (_, x, y) in Self::both(xs, ys) {
            cuts += (x.on & y.on & (x.cut | y.cut) & !y.strip).count_ones();
            if cuts > most {
                return cuts;
            }
        }
        for (x, y) in xs.frames.iter().zip(&ys.frames) {
            cuts += u32::from(x.0 && y.0 && (x.1 || y.1));
        }
        cuts
    }

    /// `judged`: how good a view is, smaller first: the cards the canvas's edge cuts (`cuts`); the
    /// focus in the free room, clear of the panels (less); on a phone, an empty band under the title
    /// while cards lie below; the cards on the canvas but not there; the cards there (less).
    /// `band_first`: the band first, the focus before the cuts.
    fn judged(&self, cuts: u32, xs: &Along, ys: &Along, band_first: bool) -> Key {
        let (mut seen, mut all, mut covered, mut near) = (0u32, 0u32, 0u32, 0u32);
        let panels = self.panels.len();
        for (word, x, y) in Self::both(xs, ys) {
            let on = x.on & y.on;
            if on == 0 {
                continue;
            }
            let mut shown = x.free & y.free;
            if shown != 0 {
                let words = word * panels..(word + 1) * panels;
                for (x, y) in xs.over[words.clone()].iter().zip(&ys.over[words]) {
                    shown &= !(x & y);
                }
                all += shown.count_ones();
                seen += (shown & self.focal[word]).count_ones();
            }
            near += (on & y.high).count_ones();
            covered += (on & !shown).count_ones();
        }
        // Those that lie below may be off the canvas there.
        let mut across = xs.cards.iter().zip(&ys.cards);
        let band = if near == 0 && self.phone && across.any(|(x, y)| x.on & y.low != 0) {
            1.0
        } else {
            0.0
        };
        let (cuts, seen) = (f64::from(cuts), -f64::from(seen));
        let (covered, all) = (f64::from(covered), -f64::from(all));
        if band_first {
            [band, seen, cuts, covered, all, 0.0]
        } else {
            [cuts, seen, band, covered, all, 0.0]
        }
    }

    fn judged_at(&self, zoom: f64, x: f64, ys: &Along, band_first: bool) -> Key {
        let xs = self.along(zoom, Axis::X, x);
        self.judged(Self::cuts(&xs, ys, u32::MAX), &xs, ys, band_first)
    }

    /// How far under the title the first card on the canvas stands in a view (px): the empty top.
    fn empty_top(&self, view: &Best) -> f64 {
        let first = self
            .cards
            .iter()
            .map(|card| Rect {
                x: card.x * view.zoom + view.x,
                y: card.y * view.zoom + view.y,
                width: card.width * view.zoom,
                height: card.height * view.zoom,
            })
            .filter(|b| {
                b.x + b.width > 0.0
                    && b.x < self.canvas.width
                    && b.y + b.height > self.free.top
                    && b.y < self.canvas.height
            })
            .map(|b| b.y)
            .fold(f64::INFINITY, js_min);
        if first == f64::INFINITY {
            0.0
        } else {
            js_max(0.0, first - self.free.top)
        }
    }
}

/// Whether a key comes before the best so far, or is as good and nearer. How far it is costs more to
/// say than the rest, and is seldom asked.
fn better(key: &Key, far: impl Fn() -> f64, than: &Option<Best>) -> bool {
    let Some(than) = than else {
        return true;
    };
    let order = ranks(key, &than.key, 6);
    order < 0.0 || (order == 0.0 && far() < than.far)
}

/// Whether a view that shows no more than this many of the focus is worse than the best so far,
/// whatever else it does: the best has none of what counts before them.
fn hopeless(seen: u32, best: &Option<Best>) -> bool {
    best.as_ref()
        .is_some_and(|best| best.key[0] == 0.0 && -f64::from(seen) > best.key[1])
}

/// In the middle of the stretch of moves around `at` where a view stays as good (`centred`).
fn centred(moves: &[f64], at: f64, good: &Key, judge: impl Fn(f64) -> Key) -> f64 {
    let as_good = |at: f64| ranks(&judge(at), good, 5) == 0.0;
    let Some(here) = moves.iter().position(|&one| one == at) else {
        return at;
    };
    let (mut low, mut high) = (here, here);
    while low > 0 && as_good(moves[low - 1]) {
        low -= 1;
    }
    while high < moves.len() - 1 && as_good(moves[high + 1]) {
        high += 1;
    }
    let middle = (moves[low] + moves[high]) / 2.0;
    if as_good(middle) { middle } else { at }
}

/// `readablePart`: where the whole does not fit at the smallest zoom, the part that reads. Of the
/// views at that zoom, or a little larger, the one where the canvas's edge cuts no card, nor a frame
/// that fits across it, then with the most of the focus wholly in the free room and clear of the
/// panels, then (on a phone) with no empty band under the title, then the fewest cards on the canvas
/// but not there, then the most there, then the largest zoom, nearest the middle of the focus; in the
/// middle of the stretch where all of that stays as it is, or as low as the name of a frame at the top
/// needs to be clear of the title, where no card is cut for it and none of a focus given goes.
fn readable_part(
    cards: &[Rect],
    canvas: Size,
    free: Edges,
    panels: &[Edges],
    least: f64,
    room: &FitRoom,
) -> Camera {
    let words = cards.len().div_ceil(64);
    let mut focal = vec![0u64; words];
    let mut focused: Vec<Rect> = Vec::new();
    for focus in &room.focus {
        match *focus {
            Focus::Card(at) => {
                if let Some(card) = cards.get(at) {
                    focal[at >> 6] |= 1 << (at & 63);
                    focused.push(*card);
                }
            }
            Focus::Beside(beside) => focused.push(beside),
        }
    }
    if room.focus.is_empty() {
        for at in 0..cards.len() {
            focal[at >> 6] |= 1 << (at & 63);
        }
        focused = cards.to_vec();
    }
    let middle = bounds_of(&focused);
    let sorted = [Axis::X, Axis::Y].map(|axis| {
        let spans = cards.iter().map(|card| span(card, axis));
        let mut spans: Vec<_> = spans.enumerate().map(|(at, (x, y))| (x, y, at)).collect();
        spans.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        let longest = spans.iter().map(|card| card.1).fold(0.0, js_max);
        Sorted {
            cards: spans,
            longest,
        }
    });
    let reading = Reading {
        cards,
        sorted,
        frames: &room.frames,
        panels,
        canvas,
        free,
        phone: covered_strip(canvas.width) > 0.0,
        words,
        focal,
    };
    // On a phone, the best view with the band first too: where the best that cuts no card opens on
    // that band (J171), this one is shown, a card cut at a side rather.
    let mut best: Option<Best> = None;
    let mut banded: Option<Best> = None;
    let bounds = bounds_of(cards);
    let ups_of = |zoom: f64| {
        if room.top {
            vec![free.top - bounds.y * zoom]
        } else {
            reading.moves(zoom, Axis::Y)
        }
    };
    for step in NEARER {
        let zoom = least * step;
        let xs = reading.moves(zoom, Axis::X);
        let ys = ups_of(zoom);
        let aim = (
            (free.left + free.right) / 2.0 - (middle.x + middle.width / 2.0) * zoom,
            (free.top + free.bottom) / 2.0 - (middle.y + middle.height / 2.0) * zoom,
        );
        let downs: Vec<Along> = ys
            .iter()
            .map(|&y| reading.along(zoom, Axis::Y, y))
            .collect();
        for &x in &xs {
            let across = reading.along(zoom, Axis::X, x);
            for (&y, down) in ys.iter().zip(&downs) {
                let seen = across.seen.min(down.seen);
                if hopeless(seen, &best) && (!reading.phone || hopeless(seen, &banded)) {
                    continue;
                }
                // One that cuts more cards than the best is no better, whatever else it shows; on a
                // phone it may be the best with the band first.
                let most = match &best {
                    Some(best) if !reading.phone => best.key[0] as u32,
                    _ => u32::MAX,
                };
                let cuts = Reading::cuts(&across, down, most);
                if cuts > most {
                    continue;
                }
                let far = || hypot(x - aim.0, y - aim.1);
                let view = |key: Key| Best {
                    zoom,
                    x,
                    y,
                    key,
                    far: far(),
                };
                let mut key = reading.judged(cuts, &across, down, false);
                key[5] = -step;
                if better(&key, far, &best) {
                    best = Some(view(key));
                }
                if !reading.phone {
                    continue;
                }
                let band_key = [key[2], key[1], key[0], key[3], key[4], key[5]];
                if better(&band_key, far, &banded) {
                    banded = Some(view(band_key));
                }
            }
        }
    }
    let mut best = best.expect("a zoom and a move are tried");
    // Only where that band is a good part of the room: a smaller one is the price of no card cut,
    // and the box a step of the tour lights (J65) stays whole.
    let band_first = match banded {
        Some(banded)
            if best.key[2] == 1.0
                && banded.key[0] == 0.0
                && reading.empty_top(&best) > (free.bottom - free.top) / 4.0 =>
        {
            best = banded;
            true
        }
        _ => false,
    };
    // In the middle of the stretch where it stays as good: across, then up and down.
    let Best { zoom, key, .. } = best;
    let mut x = best.x;
    let mut y = best.y;
    let down = reading.along(zoom, Axis::Y, y);
    x = centred(&reading.moves(zoom, Axis::X), x, &key, |at| {
        reading.judged_at(zoom, at, &down, band_first)
    });
    if !room.top {
        let across = reading.along(zoom, Axis::X, x);
        let judge = |at: f64| {
            let down = reading.along(zoom, Axis::Y, at);
            reading.judged(
                Reading::cuts(&across, &down, u32::MAX),
                &across,
                &down,
                band_first,
            )
        };
        y = centred(&ups_of(zoom), y, &key, judge);
        let ys = cards.iter().chain(&room.frames).map(|b| b.y);
        let above = names_above(ys.fold(f64::INFINITY, js_min), zoom, &room.names);
        let tops = above.iter().map(|name| name.y * zoom);
        let low = free.top - tops.fold(f64::INFINITY, js_min);
        // Only a view that shows the top of the diagram: one of another part would go all the way up there
        // for a name nobody has in sight.
        let first = cards.iter().map(|b| b.y).fold(f64::INFINITY, js_min);
        let at_top = first * zoom + y >= free.top - EPSILON;
        // A row that goes under the toolbar for it is a drag away as the rest is; no card is cut for it,
        // and none of a focus that is given goes.
        let given = !room.focus.is_empty();
        let as_good =
            |(at, value): (usize, &f64)| *value <= key[at] || at > 2 || (at == 1 && !given);
        if at_top && low > y && judge(low).iter().enumerate().all(as_good) {
            y = low;
        }
    }
    Camera { x, y, zoom }
}
