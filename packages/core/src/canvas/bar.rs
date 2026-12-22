//! Where the bar over a selected card goes (apps/web `components/canvas/barPlace.ts`): beside the
//! card, clear of what a finger presses; where nothing near is clear, docked over the least.

use crate::frames::Rect;
use crate::js::hypot;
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

fn overlaps(a: &Rect, b: &Rect) -> bool {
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
    ranges.sort_by(|a, b| a.0.total_cmp(&b.0));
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
    places.sort_by(|a, b| a.1.total_cmp(&b.1));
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
