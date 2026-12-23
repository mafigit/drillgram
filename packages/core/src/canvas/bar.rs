//! Where the bar over a selected card goes (apps/web `components/canvas/barPlace.ts`): beside the
//! card, clear of what a finger presses; where nothing near is clear, further off, or docked over the
//! least; on a phone in the toolbar's row.

use serde::Serialize;

use super::fit::covered_strip;
use super::place::{Form, place_form};
use crate::frames::Rect;
use crate::js::{hypot, round};
use crate::model::{Point, Size};
use crate::scene::geometry::{centre_of, js_max, js_min, step_through};

/// How far the bar over a selected card may stand from the card, in px of the screen (#73).
const BAR_NEAR: f64 = 24.0;
/// Between the bar and the edge of the canvas, in px of the screen.
const EDGE: f64 = 8.0;
/// The steps in which a place along a side of the card is tried (px).
const STEP: f64 = 4.0;
/// The gaps to the card tried, the first the one it likes best (px).
const GAPS: [f64; 6] = [12.0, 8.0, 16.0, 20.0, 24.0, 4.0];
/// What standing on a later side costs, against a step aside along the first (px).
const SIDE_COST: f64 = 40.0;
/// The most steps tried along a side of a card: of 400,000 px, a hundred screens.
const MOST_STEPS: f64 = 100_000.0;
/// The largest number up to which every whole one is exact (`Number.MAX_SAFE_INTEGER`).
const EXACT: f64 = 9_007_199_254_740_991.0;
/// The steps in which a place to dock is tried across the canvas (px): larger on a large canvas, to
/// try some `DOCK_PLACES` at most.
const DOCK_STEP: f64 = 4.0;
const DOCK_PLACES: f64 = 4000.0;

pub(super) fn overlaps(a: &Rect, b: &Rect) -> bool {
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

fn around(at: Point, size: Size) -> Rect {
    Rect {
        x: at.x - size.width / 2.0,
        y: at.y - size.height / 2.0,
        width: size.width,
        height: size.height,
    }
}

/// `stepsOnCanvas`: the steps, by their number, from the middle of a card's side that put the middle
/// of the bar on the canvas (from `low` to `high`), to either side, at most `most` px from it: a card
/// far larger than the canvas has millions of others. One to spare at either end; the place says
/// itself whether it is on the canvas.
fn steps_on_canvas(middle: f64, low: f64, high: f64, most: f64) -> Vec<(f64, f64)> {
    let last = (most / STEP).floor();
    [(low - middle, high - middle), (middle - high, middle - low)]
        .into_iter()
        .map(|(near, far)| {
            let from = js_max(0.0, (near / STEP).floor() - 1.0);
            (from, js_min(last, (far / STEP).ceil() + 1.0))
        })
        // Past what a number counts exactly there are no steps of 4 px.
        .filter(|(from, to)| from <= to && *to <= EXACT)
        .map(|(from, to)| (from, js_min(to, from + MOST_STEPS)))
        .collect()
}

/// `stepsOf`: the steps of these ranges, each once, the smallest first.
fn steps_of(mut ranges: Vec<(f64, f64)>) -> impl Iterator<Item = f64> {
    crate::js::sort_by(&mut ranges, |a, b| a.0.total_cmp(&b.0));
    let mut next = 0.0;
    ranges.into_iter().flat_map(move |(from, to)| {
        let first = js_max(from, next);
        next = js_max(next, to + 1.0);
        std::iter::successors(Some(first), |at| Some(at + 1.0))
            .take_while(move |at| *at <= to)
            .map(|at| at * STEP)
    })
}

/// What the bar beside a card is placed by.
#[derive(Clone, Debug)]
pub struct Beside {
    pub card: Rect,
    pub size: Size,
    pub cards: Vec<Rect>,
    pub labels: Vec<Rect>,
    /// The labels of the card's own lines, of `labels` or not.
    pub own: Vec<Rect>,
    pub tools: Option<Rect>,
    pub panels: Vec<Rect>,
    pub room: Size,
}

/// `placeBeside`: the middle of the bar beside the card, at most `BAR_NEAR` px off; none where no
/// such place is. Above the card first, then below, right and left; on a side, as near its middle as
/// it can; over a line's label only where no place is clear of them.
pub fn place_beside(o: &Beside) -> Option<Point> {
    let (card, size, room) = (o.card, o.size, o.room);
    let (half_w, half_h) = (size.width / 2.0, size.height / 2.0);
    let hard: Vec<&Rect> = o
        .cards
        .iter()
        .chain(&o.panels)
        .chain(&o.tools)
        .chain(&o.own)
        .collect();
    let middle = centre_of(&card);
    let mut places: Vec<(Point, f64)> = Vec::new();
    let mut add = |x: f64, y: f64, cost: f64| {
        if x - half_w < EDGE
            || x + half_w > room.width - EDGE
            || y - half_h < EDGE
            || y + half_h > room.height - EDGE
        {
            return;
        }
        places.push((Point { x, y }, cost));
    };
    for gap in GAPS {
        // How far it may step aside along the side and still be that near at a corner.
        let aside = (BAR_NEAR * BAR_NEAR - gap * gap).sqrt();
        let across = card.width / 2.0 + half_w + aside;
        let across_at = [card.y - gap - half_h, card.y + card.height + gap + half_h];
        let down = card.height / 2.0 + half_h + aside;
        let down_at = [card.x + card.width + gap + half_w, card.x - gap - half_w];
        let gap_cost = 2.0 * (gap - GAPS[0]).abs();
        let mut ranges =
            steps_on_canvas(middle.x, EDGE + half_w, room.width - EDGE - half_w, across);
        ranges.extend(steps_on_canvas(
            middle.y,
            EDGE + half_h,
            room.height - EDGE - half_h,
            down,
        ));
        for step in steps_of(ranges) {
            let signs: &[f64] = if step == 0.0 { &[1.0] } else { &[1.0, -1.0] };
            for sign in signs {
                let off = sign * step;
                if step <= across {
                    for (side, y) in across_at.into_iter().enumerate() {
                        add(middle.x + off, y, side as f64 * SIDE_COST + step + gap_cost);
                    }
                }
                if step <= down {
                    for (side, x) in down_at.into_iter().enumerate() {
                        let side = (2 + side) as f64;
                        add(x, middle.y + off, side * SIDE_COST + step + gap_cost);
                    }
                }
            }
        }
    }
    // A stable sort, as the browser's: of two as dear, the one tried first.
    crate::js::sort_by(&mut places, |a, b| a.1.total_cmp(&b.1));
    let mut over_labels = None;
    for (at, _) in places {
        let bar = around(at, size);
        if hard.iter().any(|other| overlaps(&bar, other)) {
            continue;
        }
        if !o.labels.iter().any(|label| overlaps(&bar, label)) {
            return Some(at);
        }
        over_labels = over_labels.or(Some(at));
    }
    over_labels
}

/// What the bar is docked by.
#[derive(Clone, Debug)]
pub struct Docked {
    pub card: Rect,
    pub size: Size,
    pub names: Vec<Rect>,
    pub tools: Option<Rect>,
    pub covers: Vec<Rect>,
    pub room: Size,
}

/// `placeDocked`: where the bar docks where no place beside the card is clear of the cards around
/// it: over no other card's name, nor the card or its tools; of those places the one over the least
/// of the rest, a px² there weighing as a px further from the card.
pub fn place_docked(o: &Docked) -> Option<Point> {
    let (card, size, room) = (o.card, o.size, o.room);
    let (half_w, half_h) = (size.width / 2.0, size.height / 2.0);
    let hard: Vec<&Rect> = [&card]
        .into_iter()
        .chain(&o.names)
        .chain(&o.tools)
        .collect();
    let middle = centre_of(&card);
    let span = |length: f64, half: f64| js_max(0.0, length - 2.0 * (half + EDGE));
    let step = step_through(
        span(room.width, half_w),
        span(room.height, half_h),
        DOCK_STEP,
        DOCK_PLACES,
    );
    let along = |length: f64, half: f64| -> Vec<f64> {
        let (low, high) = (half + EDGE, length - half - EDGE);
        if high < low {
            return Vec::new();
        }
        let count = ((high - low) / step).floor() as usize + 1;
        let mut steps: Vec<f64> = (0..count).map(|at| low + at as f64 * step).collect();
        if steps[count - 1] < high {
            steps.push(high);
        }
        steps
    };
    let area = |a: &Rect, b: &Rect| {
        js_max(0.0, js_min(a.x + a.width, b.x + b.width) - js_max(a.x, b.x))
            * js_max(
                0.0,
                js_min(a.y + a.height, b.y + b.height) - js_max(a.y, b.y),
            )
    };
    let mut best: Option<(Point, f64)> = None;
    let across = along(room.width, half_w);
    for y in along(room.height, half_h) {
        for &x in &across {
            let at = Point { x, y };
            let bar = around(at, size);
            if hard.iter().any(|other| overlaps(&bar, other)) {
                continue;
            }
            let cost = o
                .covers
                .iter()
                .fold(0.0, |sum, other| sum + area(&bar, other))
                + hypot(x - middle.x, y - middle.y);
            if best.is_none_or(|(_, least)| cost < least) {
                best = Some((at, cost));
            }
        }
    }
    best.map(|(at, _)| at)
}

/// What the bar over a selected card is placed by, in px of the canvas (`BarAsked`).
#[derive(Clone, Debug)]
pub struct BarAsked {
    pub card: Rect,
    /// The bar as it is drawn now, and how high it is without the line that only names the card.
    pub size: Size,
    pub plain: f64,
    /// How wide the words of its buttons are together, and whether it says them now.
    pub words: f64,
    pub saying: bool,
    /// The pointer is a mouse's: the bar says its words where it has room for them.
    pub fine: bool,
    pub cards: Vec<Rect>,
    pub labels: Vec<Rect>,
    pub own: Vec<Rect>,
    pub tools: Option<Rect>,
    pub panels: Vec<Rect>,
    pub room: Size,
    /// Where the names of the other cards are drawn; none: not measured yet.
    pub names: Option<Vec<Rect>>,
}

/// Where the bar goes: its middle and its size there; `beside` its card, or further off, where it
/// names the card; whether it says its words.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Placed {
    middle: Point,
    width: f64,
    height: f64,
    beside: bool,
    words: bool,
}

/// `placeBar`: beside the card, with the words of its buttons where it has room for them, else with
/// their signs alone; else further off, clear of the cards; else docked. None where it has to dock
/// and does not know the names yet: measuring them costs the client a layout.
pub fn place_bar(o: &BarAsked) -> Option<Placed> {
    let width = o.size.width;
    let (with_words, with_signs) = if o.saying {
        (width, width - o.words)
    } else {
        (width + o.words, width)
    };
    let widths: &[f64] = match (o.fine, o.words > 0.0) {
        (false, _) => &[width],
        (true, false) => &[with_words],
        (true, true) => &[with_words, with_signs],
    };
    let placed = |middle: Point, width: f64, height: f64, beside: bool| Placed {
        middle,
        width,
        height,
        beside,
        words: !o.fine || width == with_words,
    };
    let mut beside = Beside {
        card: o.card,
        size: o.size,
        cards: o.cards.clone(),
        labels: o.labels.clone(),
        own: o.own.clone(),
        tools: o.tools,
        panels: o.panels.clone(),
        room: o.room,
    };
    for &width in widths {
        let height = o.plain;
        beside.size = Size { width, height };
        if let Some(middle) = place_beside(&beside) {
            return Some(placed(middle, width, height, true));
        }
    }
    // No place beside it: further off, clear of every label too. Where that bar with words finds no
    // free place at all (a low screen), the narrower one may. Where neither has one, it may stand
    // over a panel rather than over a card: never over another card's name (#73).
    let height = o.size.height;
    let mut first = None;
    let clear_of: Vec<Rect> = o.cards.iter().chain(&o.labels).copied().collect();
    for over in [o.panels.as_slice(), &[]] {
        for &width in widths {
            let size = Size { width, height };
            let covers = |middle: Point, others: &[Rect]| {
                let bar = around(middle, size);
                others.iter().any(|other| overlaps(&bar, other))
            };
            let from = |ends: &[Rect]| {
                place_form(&Form {
                    at: centre_of(&o.card),
                    across: true,
                    above: true,
                    size,
                    ends,
                    cards: &clear_of,
                    room: o.room,
                    panels: over,
                })
            };
            // Clear of the card's own tools where there is room; where there is none it may lie over
            // them rather than over the next card: it holds what they do (J98).
            let mut middle = match o.tools {
                Some(tools) => from(&[o.card, tools]),
                None => from(&[o.card]),
            };
            if o.tools.is_some() && covers(middle, &o.cards) {
                let without = from(&[o.card]);
                if !covers(without, &o.cards) {
                    middle = without;
                }
            }
            let there = placed(middle, width, height, false);
            if !covers(middle, &o.cards) && !covers(middle, over) {
                return Some(there);
            }
            first.get_or_insert(there);
        }
    }
    // Clear of the cards nowhere (a dense part of a diagram): it docks where it lies on no other
    // card's name, nor on the card or its tools, over as little of the rest as it can (#82).
    let mut docked = Docked {
        card: o.card,
        size: o.size,
        names: o.names.clone()?,
        tools: o.tools,
        covers: clear_of.iter().chain(&o.panels).copied().collect(),
        room: o.room,
    };
    for &width in widths {
        docked.size = Size { width, height };
        if let Some(middle) = place_docked(&docked) {
            return Some(placed(middle, width, height, false));
        }
    }
    first
}

/// Between the toolbar, or the bar in its row, and the canvas's sides, in px.
const ROW_EDGE: f64 = 16.0;

/// `barTakesRow`: whether the bar takes the toolbar's row (#83): on a phone, but while the toolbar
/// holds a new box's form.
pub fn bar_takes_row(narrow: bool, width: f64, forming: bool) -> bool {
    narrow && covered_strip(width) > 0.0 && !forming
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InRow {
    left: f64,
    width: f64,
    bottom: f64,
    min_height: f64,
}

/// `placeInRow`: the bar in the toolbar's row: where the toolbar (`tools`) stands, wider only where
/// the bar needs it (`need`), to the half px. `tools` and `room` in px of one origin.
pub fn place_in_row(need: f64, tools: &Rect, room: &Rect) -> InRow {
    let width = js_min(
        room.width - 2.0 * ROW_EDGE,
        js_max(tools.width, need.ceil()),
    );
    let left = js_max(
        ROW_EDGE,
        js_min(
            tools.x - room.x + (tools.width - width) / 2.0,
            room.width - ROW_EDGE - width,
        ),
    );
    let half = |value: f64| round(value * 2.0) / 2.0;
    InRow {
        left: half(left),
        width: half(width),
        bottom: half(room.y + room.height - (tools.y + tools.height)),
        min_height: half(tools.height),
    }
}

/// `toolbarLeft`: the left edge of the toolbar, `width` wide on a canvas `room` wide: in the middle;
/// on a wider screen clear of the zoom buttons (`zoom`, their left edge).
pub fn toolbar_left(width: f64, room: f64, zoom: Option<f64>) -> f64 {
    let right = zoom
        .filter(|_| room >= 640.0)
        .map_or(room - ROW_EDGE, |zoom| zoom - 8.0);
    js_max(ROW_EDGE, js_min(room / 2.0 - width / 2.0, right - width))
}
