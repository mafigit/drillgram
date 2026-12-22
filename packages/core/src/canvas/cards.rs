//! The keyboard on the cards (apps/web `components/canvas/cardFocus.ts`, J174): the card an arrow
//! key goes to, the one that takes Tab, the button of a toolbar a key goes to; and which cards a
//! selection takes: a card pressed, a rubber band, a frame's name.

use std::collections::HashSet;

use serde::Deserialize;

use super::fit::Camera;
use crate::frames::{Rect, cards_within};
use crate::model::{Point, ViewGroup};
use crate::scene::geometry::{centre_of, js_max, js_min};

/// The way an arrow key goes.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Left,
    Right,
    Up,
    Down,
}

/// `readingOrder`: the higher first, then the one more to the left.
fn reading_order(a: &Rect, b: &Rect) -> f64 {
    let down = a.y - b.y;
    if down != 0.0 { down } else { a.x - b.x }
}

/// `nearestThatWay`: of the cards whose middle lies that way, the nearest, a step aside counting
/// twice a step along; between two as near, the one first in reading order. Its place among them.
pub fn nearest_that_way(from: &Rect, cards: &[Rect], direction: Direction) -> Option<usize> {
    let level = matches!(direction, Direction::Left | Direction::Right);
    let sign = if matches!(direction, Direction::Right | Direction::Down) {
        1.0
    } else {
        -1.0
    };
    // Along the way asked, and aside of it.
    let ways = |b: &Rect| {
        let Point { x, y } = centre_of(b);
        if level { (x, y) } else { (y, x) }
    };
    let start = ways(from);
    let mut best: Option<(usize, f64)> = None;
    for (index, card) in cards.iter().enumerate() {
        let at = ways(card);
        let ahead = (at.0 - start.0) * sign;
        if ahead <= 0.5 {
            continue;
        }
        let cost = ahead + 2.0 * (at.1 - start.1).abs();
        let nearer = best.is_none_or(|(other, least)| {
            cost < least - 1e-9
                || ((cost - least).abs() <= 1e-9 && reading_order(card, &cards[other]) < 0.0)
        });
        if nearer {
            best = Some((index, cost));
        }
    }
    best.map(|(index, _)| index)
}

/// A card of the canvas by its id, and where it is.
#[derive(Clone, Debug, Deserialize)]
pub struct CardAt {
    pub id: String,
    #[serde(rename = "box")]
    pub at: Rect,
}

/// The card that takes Tab (`rovingCards`): the one the keyboard was on last while it is there, else
/// the first in reading order.
pub fn roving_card<'c>(cards: &'c [CardAt], current: Option<&str>) -> Option<&'c str> {
    if let Some(card) = cards.iter().find(|card| Some(card.id.as_str()) == current) {
        return Some(&card.id);
    }
    let mut first = cards.first()?;
    for card in cards {
        if reading_order(&card.at, &first.at) < 0.0 {
            first = card;
        }
    }
    Some(&first.id)
}

/// `toolbarButtons`: a toolbar's buttons in the order they are drawn, row by row, left to right:
/// within half a button's height, one row. By their places among those given.
///
/// "One row" does not carry over from pair to pair (a beside b, b beside c, c under a): for buttons
/// set like that the reference's order is the doing of the browser's sort, another in each. Here
/// each is taken in turn to its place among those before it; Rust's own sort may panic on them.
pub fn toolbar_order(buttons: &[Rect]) -> Vec<usize> {
    let compare = |a: usize, b: usize| {
        let (a, b) = (&buttons[a], &buttons[b]);
        if (a.y - b.y).abs() > js_min(a.height, b.height) / 2.0 {
            a.y - b.y
        } else {
            a.x - b.x
        }
    };
    let mut order: Vec<usize> = (0..buttons.len()).collect();
    for at in 1..order.len() {
        let taken = order[at];
        let (mut low, mut high) = (0, at);
        while low < high {
            let middle = low + (high - low) / 2;
            if compare(taken, order[middle]) < 0.0 {
                high = middle;
            } else {
                low = middle + 1;
            }
        }
        order[low..=at].rotate_right(1);
    }
    order
}

/// `alongToolbar`: the button a key goes to in a toolbar whose buttons are in this order, from the
/// one at `at` (none: from outside the bar); none where the key is none of the bar's.
pub fn along_toolbar(order: &[usize], at: Option<usize>, key: &str) -> Option<usize> {
    let last = order.len().checked_sub(1)?;
    let at = at.and_then(|at| order.iter().position(|&one| one == at));
    let to = match key {
        "Home" => 0,
        "End" => last,
        "ArrowRight" | "ArrowDown" => at.map_or(0, |at| (at + 1).min(last)),
        "ArrowLeft" | "ArrowUp" => at.map_or(0, |at| at.saturating_sub(1)),
        _ => return None,
    };
    Some(order[to])
}

/// A card of the canvas by its id, with its box beside it.
#[derive(Clone, Debug, Deserialize)]
pub struct CardOf {
    pub id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl CardOf {
    pub fn at(&self) -> Rect {
        Rect {
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
        }
    }
}

/// The rubber band from where it began, a point of the diagram, to the pointer, px of the canvas
/// (Vue Flow's Pane): the view can move under it.
pub fn band_box(start: Point, to: Point, camera: Camera) -> Rect {
    let from = Point {
        x: start.x * camera.zoom + camera.x,
        y: start.y * camera.zoom + camera.y,
    };
    Rect {
        x: if to.x < from.x { to.x } else { from.x },
        y: if to.y < from.y { to.y } else { from.y },
        width: (to.x - from.x).abs(),
        height: (to.y - from.y).abs(),
    }
}

/// The cards a rubber band takes (`getNodesInside` of Vue Flow, all of a card asked for): those
/// wholly in it, to a px² of the diagram.
pub fn band_takes<'c>(
    cards: impl Iterator<Item = (&'c str, Rect)>,
    band: Rect,
    camera: Camera,
) -> Vec<&'c str> {
    let pane = Rect {
        x: (band.x - camera.x) / camera.zoom,
        y: (band.y - camera.y) / camera.zoom,
        width: band.width / camera.zoom,
        height: band.height / camera.zoom,
    };
    cards
        .filter(|(_, card)| {
            let across = js_max(
                0.0,
                js_min(pane.x + pane.width, card.x + card.width) - js_max(pane.x, card.x),
            );
            let down = js_max(
                0.0,
                js_min(pane.y + pane.height, card.y + card.height) - js_max(pane.y, card.y),
            );
            (across * down).ceil() >= card.width * card.height
        })
        .map(|(id, _)| id)
        .collect()
}

/// Each id once, where it first stands.
pub fn once(ids: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut seen = HashSet::new();
    ids.into_iter()
        .filter(|id| seen.insert(id.clone()))
        .collect()
}

/// A frame's name pressed (`selectGroup`, J79): every card in it, at any depth; `besides`: after
/// those selected. A frame that is none of the view's changes nothing.
pub fn group_takes(
    groups: &[ViewGroup],
    id: &str,
    selected: &[String],
    besides: bool,
) -> Vec<String> {
    if !groups.iter().any(|group| group.id == id) {
        return selected.to_vec();
    }
    let cards = cards_within(groups, id);
    if besides {
        once(selected.iter().cloned().chain(cards))
    } else {
        cards
    }
}

/// A card pressed, as Vue Flow selects: alone, unless it is selected already, when the others stay
/// with it; `several` (Shift, Ctrl or Cmd, or "Select several"): beside the others, or out of them.
pub fn pressed(selected: &[String], id: &str, several: bool) -> Vec<String> {
    let there = selected.iter().any(|one| one == id);
    match (there, several) {
        (true, true) => selected.iter().filter(|one| *one != id).cloned().collect(),
        (true, false) => selected.to_vec(),
        (false, true) => selected.iter().cloned().chain([id.to_string()]).collect(),
        (false, false) => vec![id.to_string()],
    }
}
