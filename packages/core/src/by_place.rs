//! What lies near a box, among many (`diagram/byPlace.ts`).

use crate::frames::Rect;
use crate::quick::HashMap;

/// Whose a box is that is nobody's.
pub(crate) const NOBODY: usize = usize::MAX;

/// Boxes by the squares of the diagram they reach into, each with whose it is, so that a place is held
/// against what is near it and not against all there is.
#[derive(Default)]
pub(crate) struct ByPlace {
    boxes: Vec<(Rect, usize)>,
    squares: HashMap<(i64, i64), Vec<usize>>,
    /// Those in more squares than are worth it, or in none that has a number: near everything.
    vast: Vec<usize>,
}

/// How wide a square is, px of the diagram: about a card and the room beside it.
const SQUARE: f64 = 512.0;
/// The most squares a box is put in, or looked for in.
const MOST_SQUARES: f64 = 256.0;

/// The squares a box reaches into, `by` more to every side; none where they are too many.
fn squares_of(b: &Rect, by: f64) -> Option<impl Iterator<Item = (i64, i64)>> {
    let square = |at: f64| (at / SQUARE).floor();
    let (left, right) = (square(b.x - by), square(b.x + b.width + by));
    let (top, bottom) = (square(b.y - by), square(b.y + b.height + by));
    let many = (right - left + 1.0) * (bottom - top + 1.0);
    // Beyond 2^53 a square has no neighbour. What is no number is in none of these.
    let near = [left, right, top, bottom].iter().all(|at| at.abs() < 1e15);
    if !near || right < left || bottom < top || many > MOST_SQUARES {
        return None;
    }
    let (left, right, top, bottom) = (left as i64, right as i64, top as i64, bottom as i64);
    Some((left..=right).flat_map(move |x| (top..=bottom).map(move |y| (x, y))))
}

impl ByPlace {
    pub(crate) fn put(&mut self, b: Rect, whose: usize) {
        let at = self.boxes.len();
        self.boxes.push((b, whose));
        match squares_of(&b, 0.0) {
            Some(squares) => {
                for square in squares {
                    self.squares.entry(square).or_default().push(at);
                }
            }
            None => self.vast.push(at),
        }
    }

    /// Those that reach within `by` of one of these places, and maybe some more, each once.
    pub(crate) fn near(&self, places: &[Rect], by: f64) -> Vec<&(Rect, usize)> {
        let mut found = self.vast.clone();
        for place in places {
            // A pixel more, so that no rounding has a say.
            let Some(squares) = squares_of(place, by + 1.0) else {
                return self.boxes.iter().collect();
            };
            for square in squares {
                found.extend(self.squares.get(&square).into_iter().flatten());
            }
        }
        found.sort_unstable();
        found.dedup();
        found.into_iter().map(|at| &self.boxes[at]).collect()
    }
}
