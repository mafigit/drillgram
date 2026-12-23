//! What is in line (apps/web `components/canvas/alignment.ts`): the guides through cards in one
//! column or row with a card at a place, the gaps along it that are equal, and while a card is
//! resized the sizes that are those of cards nearby.

use std::cmp::Ordering;

use serde::Serialize;

use crate::frames::Rect;
use crate::scene::geometry::{centre_of, js_max, js_min};

/// A line that shows cards are in line, a gap or a size: upright or level (`Guide`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Guide {
    pub upright: bool,
    /// Its x when it is upright, its y when it is level.
    pub at: f64,
    pub from: f64,
    pub to: f64,
}

/// One way along the canvas: where a box begins along it, how long it is, and the same across it.
#[derive(Clone, Copy)]
enum Way {
    Across,
    Down,
}

impl Way {
    fn along(self, b: &Rect) -> (f64, f64) {
        match self {
            Way::Across => (b.x, b.x + b.width),
            Way::Down => (b.y, b.y + b.height),
        }
    }

    fn other(self) -> Way {
        match self {
            Way::Across => Way::Down,
            Way::Down => Way::Across,
        }
    }

    fn middle(self, b: &Rect) -> f64 {
        let middle = centre_of(b);
        match self {
            Way::Across => middle.x,
            Way::Down => middle.y,
        }
    }
}

/// `guidesFor`: one through every other card whose middle is in the same column, one through every
/// other whose middle is in the same row.
pub fn guides_for(card: &Rect, others: &[Rect]) -> Vec<Guide> {
    let through = |upright: bool, along: Way| {
        let at = along.other().middle(card);
        let mut found = false;
        let (mut from, mut to) = along.along(card);
        for other in others.iter().filter(|b| along.other().middle(b) == at) {
            let (start, end) = along.along(other);
            found = true;
            from = js_min(from, start);
            to = js_max(to, end);
        }
        found.then_some(Guide {
            upright,
            at,
            from,
            to,
        })
    };
    [through(true, Way::Down), through(false, Way::Across)]
        .into_iter()
        .flatten()
        .collect()
}

/// `gapsFor`: the gaps between a card and its neighbours along the row (the column) its middle runs
/// through that are as wide as the next one there, a run of equal gaps as a whole.
pub fn gaps_for(card: &Rect, others: &[Rect]) -> Vec<Guide> {
    let mut marks = Vec::new();
    for way in [Way::Across, Way::Down] {
        let line = way.other().middle(card);
        let in_band = |b: &&Rect| {
            let (start, end) = way.other().along(b);
            start < line && line < end
        };
        // The card itself first, so that it stands before those that begin where it does.
        let mut run: Vec<(bool, (f64, f64))> = std::iter::once((true, way.along(card)))
            .chain(others.iter().filter(in_band).map(|b| (false, way.along(b))))
            .collect();
        crate::js::sort_by(&mut run, |(_, a), (_, b)| {
            a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal)
        });
        let gap = |i: usize| run[i + 1].1.0 - run[i].1.1;
        let at = run.iter().position(|(own, _)| *own).unwrap_or(0);
        let left = at.checked_sub(1);
        let right = (at + 1 < run.len()).then_some(at);
        let mut marked = vec![false; run.len()];
        if let (Some(left), Some(right)) = (left, right)
            && gap(left) == gap(right)
        {
            marked[left] = true;
            marked[right] = true;
        }
        if let Some(left) = left {
            for i in (1..=left).rev().take_while(|i| gap(i - 1) == gap(left)) {
                marked[i - 1] = true;
                marked[left] = true;
            }
        }
        if let Some(right) = right {
            for i in (right + 1..run.len() - 1).take_while(|i| gap(*i) == gap(right)) {
                marked[i] = true;
                marked[right] = true;
            }
        }
        // Between two runs of different widths only one can be meant: that on both sides of the
        // card, else the left one.
        let width = match (left, right) {
            (Some(left), _) if marked[left] => gap(left),
            (_, Some(right)) => gap(right),
            _ => 0.0,
        };
        for i in (0..run.len()).filter(|i| marked[*i]) {
            if gap(i) == width {
                marks.push(Guide {
                    upright: matches!(way, Way::Down),
                    at: line,
                    from: run[i].1.1,
                    to: run[i + 1].1.0,
                });
            }
        }
    }
    marks
}

/// How far from a card the mark of its size stands: over it for the width, left of it for the height.
const SIZE_MARK_OFFSET: f64 = 12.0;
/// Cards further apart than this, edge to edge, are not nearby.
const NEARBY: f64 = 400.0;

/// `sizesFor`: the marks for a card being resized that is as wide (or as tall) as a card nearby: one
/// across the card, one across each such card. Only the sizes being changed are compared.
pub fn sizes_for(card: &Rect, others: &[Rect], (width, height): (bool, bool)) -> Vec<Guide> {
    let apart = |other: &Rect| {
        let across = js_max(
            other.x - (card.x + card.width),
            card.x - (other.x + other.width),
        );
        let down = js_max(
            other.y - (card.y + card.height),
            card.y - (other.y + other.height),
        );
        js_max(across, down)
    };
    let near: Vec<&Rect> = others.iter().filter(|b| apart(b) <= NEARBY).collect();
    let mark = |b: &Rect, upright: bool| {
        let (at, along) = if upright {
            (b.x, Way::Down)
        } else {
            (b.y, Way::Across)
        };
        let (from, to) = along.along(b);
        Guide {
            upright,
            at: at - SIZE_MARK_OFFSET,
            from,
            to,
        }
    };
    let mut marks = Vec::new();
    let mut same = |upright: bool, as_long: &dyn Fn(&Rect) -> bool| {
        let same: Vec<Guide> = (near.iter())
            .filter(|b| as_long(b))
            .map(|b| mark(b, upright))
            .collect();
        if !same.is_empty() {
            marks.push(mark(card, upright));
            marks.extend(same);
        }
    };
    if width {
        same(false, &|b| b.width == card.width);
    }
    if height {
        same(true, &|b| b.height == card.height);
    }
    marks
}
