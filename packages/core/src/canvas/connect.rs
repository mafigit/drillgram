//! A line being drawn from a card while the hand has it (J2, J105; #119): which card takes its end,
//! and whether it has left its own. Ported from apps/web `components/canvas/connect.ts` and, for the
//! card under the hand, from Vue Flow, the web's canvas before this one (`XYHandle`, with a handle
//! as large as each card): the card whose ground the hand is on, else the one whose middle is nearest within
//! reach, unless another card's own handle is nearer. A step costs what is near the hand
//! (`CardsNear`), not what the view has.

use crate::frames::Rect;
use crate::model::Point;
use crate::quick::HashMap;
use crate::work::did;

/// How far out of its card a line has to be for it to have left the card, px of the diagram.
const LEFT_BY: f64 = 8.0;
/// How far from the hand the middle of a card still takes the line: Vue Flow's `connectionRadius`.
/// It counts for the small ones, a port or a pseudostate; the hand is on any other before.
const REACH: f64 = 20.0;
/// The side of a cell the cards are looked up by, px of the diagram: a card or two.
const CELL: f64 = 400.0;
/// A card over more cells than this is looked at wherever the hand is: a box with its parts in it.
const MOST_CELLS: f64 = 16.0;

/// A card as a line finds it. `over`: a note or a port, drawn over every other card.
#[derive(Clone, Copy, Debug)]
pub struct Place {
    pub rect: Rect,
    pub over: bool,
}

/// The cards of a view in the order they are drawn, looked up by where they are.
#[derive(Clone, Debug)]
pub struct CardsNear {
    cards: Vec<Place>,
    cells: HashMap<(i64, i64), Vec<usize>>,
    large: Vec<usize>,
}

impl CardsNear {
    pub fn new(cards: Vec<Place>) -> CardsNear {
        let mut cells: HashMap<(i64, i64), Vec<usize>> = HashMap::default();
        let mut large = Vec::new();
        for (at, Place { rect, .. }) in cards.iter().enumerate() {
            let wide = (rect.width / CELL + 1.0) * (rect.height / CELL + 1.0);
            if wide > MOST_CELLS {
                large.push(at);
                continue;
            }
            for cell in cells_of(rect, 0.0) {
                cells.entry(cell).or_default().push(at);
            }
        }
        CardsNear {
            cards,
            cells,
            large,
        }
    }

    /// The cards the hand may be on or within reach of, each once, in the order they are drawn.
    fn near(&self, at: Point) -> Vec<usize> {
        let hand = Rect {
            x: at.x,
            y: at.y,
            width: 0.0,
            height: 0.0,
        };
        let mut near = self.large.clone();
        for cell in cells_of(&hand, REACH) {
            near.extend(self.cells.get(&cell).into_iter().flatten());
        }
        near.sort_unstable();
        near.dedup();
        did(near.len());
        near
    }
}

/// The cells a box lies in, with so much more around it.
fn cells_of(rect: &Rect, more: f64) -> impl Iterator<Item = (i64, i64)> {
    let cell = |at: f64| (at / CELL).floor() as i64;
    let across = cell(rect.x - more)..=cell(rect.x + rect.width + more);
    let down = cell(rect.y - more)..=cell(rect.y + rect.height + more);
    across.flat_map(move |x| down.clone().map(move |y| (x, y)))
}

fn holds(rect: &Rect, at: Point) -> bool {
    at.x >= rect.x && at.x <= rect.x + rect.width && at.y >= rect.y && at.y <= rect.y + rect.height
}

fn middle(rect: &Rect) -> Point {
    Point {
        x: rect.x + rect.width / 2.0,
        y: rect.y + rect.height / 2.0,
    }
}

/// Where a card's handle is, which a line is drawn from: the middle of its right side.
pub fn handle_of(rect: &Rect) -> Point {
    Point {
        x: rect.x + rect.width,
        ..middle(rect)
    }
}

/// `isOutOf`: whether the end of a line is out of the card it is drawn from.
fn is_out_of(rect: &Rect, end: Point) -> bool {
    end.x < rect.x - LEFT_BY
        || end.x > rect.x + rect.width + LEFT_BY
        || end.y < rect.y - LEFT_BY
        || end.y > rect.y + rect.height + LEFT_BY
}

/// `mayEndOn`: on its own card a line ends only once it has left it.
fn may_end_on(from: usize, to: usize, left: bool) -> bool {
    from != to || left
}

/// The end of a line at a step of the hand.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct End {
    /// The card that takes it.
    pub over: Option<usize>,
    /// Where it is drawn to: the middle of that card, else the hand.
    pub to: Point,
    /// Whether it has left its own card, at this step or one before.
    pub left: bool,
}

/// The end of a line drawn from the card `from` with the hand at a point; `left`: whether it had
/// left that card before.
pub fn end_at(cards: &CardsNear, from: usize, at: Point, left: bool) -> End {
    let near = cards.near(at);
    let place = |card: usize| &cards.cards[card];
    let on = near
        .iter()
        .copied()
        .filter(|&card| holds(&place(card).rect, at));
    let on_top = on.max_by_key(|&card| (place(card).over, card));
    let over = match on_top {
        Some(card) if may_end_on(from, card, left) => Some(card),
        // On its own card still, or on none: a card so small that the hand is beside it.
        _ => nearest(cards, &near, from, at).filter(|&card| may_end_on(from, card, left)),
    };
    let to = over.map_or(at, |card| middle(&place(card).rect));
    let left = left || is_out_of(&place(from).rect, to);
    End { over, to, left }
}

/// `getClosestHandle` of Vue Flow: the card whose middle is nearest, none where a card's own handle, from
/// which lines start and at which none ends, is nearer than that.
fn nearest(cards: &CardsNear, near: &[usize], from: usize, at: Point) -> Option<usize> {
    let far = |p: Point| {
        let (x, y) = (p.x - at.x, p.y - at.y);
        (x * x + y * y).sqrt()
    };
    let mut middles: Option<(usize, f64)> = None;
    let mut handles = f64::INFINITY;
    for &card in near {
        let rect = &cards.cards[card].rect;
        if card != from {
            handles = handles.min(far(handle_of(rect)));
        }
        let away = far(middle(rect));
        if away <= REACH && middles.is_none_or(|(_, least)| away < least) {
            middles = Some((card, away));
        }
    }
    middles
        .filter(|(_, away)| *away <= handles)
        .map(|(card, _)| card)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::work::tests::work_of;

    fn card(x: f64, y: f64, width: f64, height: f64) -> Place {
        Place {
            rect: Rect {
                x,
                y,
                width,
                height,
            },
            over: false,
        }
    }

    fn at(x: f64, y: f64) -> Point {
        Point { x, y }
    }

    #[test]
    fn a_line_ends_on_the_card_under_the_hand_and_on_its_own_once_it_has_left_it() {
        let note = Place {
            over: true,
            ..card(450.0, 50.0, 100.0, 100.0)
        };
        let cards = CardsNear::new(vec![
            card(0.0, 0.0, 200.0, 100.0),
            note,
            card(400.0, 0.0, 200.0, 100.0),
        ]);
        let end = |x, y, left| end_at(&cards, 0, at(x, y), left);
        assert_eq!(end(420.0, 20.0, false).over, Some(2));
        assert_eq!(end(420.0, 20.0, false).to, at(500.0, 50.0));
        assert_eq!(end(500.0, 90.0, false).over, Some(1), "the note is on top");
        let still = end(208.0, 50.0, false);
        assert_eq!(
            (still.over, still.left, still.to),
            (None, false, at(208.0, 50.0))
        );
        assert!(end(208.5, 50.0, false).left);
        assert_eq!(end(100.0, 50.0, false).over, None);
        assert_eq!(end(100.0, 50.0, true).over, Some(0));
    }

    #[test]
    fn a_small_card_takes_a_line_beside_it_but_at_its_handle() {
        let cards = CardsNear::new(vec![
            card(0.0, 0.0, 200.0, 100.0),
            card(390.0, 390.0, 20.0, 20.0),
        ]);
        let over = |x, y| end_at(&cards, 0, at(x, y), true).over;
        assert_eq!(over(380.0, 400.0), Some(1), "from the cell beside its own");
        assert_eq!(over(379.9, 400.0), None);
        assert_eq!(
            over(415.0, 400.0),
            None,
            "nearer to the handle on its right"
        );
    }

    /// A step looks at the cards near the hand, however many the view has: one that lies over half
    /// of it is near wherever the hand is.
    #[test]
    fn a_step_costs_what_is_near() {
        let looked = |count: usize| {
            let mut cards = vec![card(0.0, 0.0, 1e9, 1e9)];
            cards.extend((0..count).map(|i| {
                let (row, column) = (i / 30, i % 30);
                card(column as f64 * 320.0, row as f64 * 240.0, 220.0, 120.0)
            }));
            let cards = CardsNear::new(cards);
            work_of(|| {
                for step in 0..100 {
                    end_at(&cards, 3, at(step as f64 * 40.0, 700.0), true);
                }
            })
        };
        let few = looked(300);
        assert!(
            few > 100 && few < 100 * 12,
            "{few} cards looked at in 100 steps"
        );
        assert_eq!(looked(9_000), few);
    }
}
