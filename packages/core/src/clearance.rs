//! What keeps a card from a place (`packages/model/src/diagram/clearance.ts`): worked out once for a
//! card that is tried at many, in a form that can be asked for a whole column of the grid, or a row,
//! as well as for one place (#119).

use crate::boxes::CARD_GAP;
use crate::frames::Rect;
use crate::model::{Point, Size};

/// The sides of a box.
#[derive(Clone, Copy)]
pub(crate) struct Sides {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

impl From<Rect> for Sides {
    fn from(of: Rect) -> Sides {
        Sides {
            left: of.x,
            top: of.y,
            right: of.x + of.width,
            bottom: of.y + of.height,
        }
    }
}

impl Sides {
    /// Whether it keeps its gap to another at the left or the right.
    pub(crate) fn clear_across(&self, other: &Sides) -> bool {
        crate::work::did(1);
        self.left >= other.right + CARD_GAP || self.right + CARD_GAP <= other.left
    }

    /// The same above or under it.
    pub(crate) fn clear_down(&self, other: &Sides) -> bool {
        crate::work::did(1);
        self.top >= other.bottom + CARD_GAP || self.bottom + CARD_GAP <= other.top
    }
}

/// Something that keeps its gap to others wherever a card is tried: the card itself, or a frame that
/// goes with it.
pub(crate) struct KeptClear<'a> {
    /// Where it is with the card at a place: its left and right hang on the place's `x` alone, its
    /// top and bottom on its `y`.
    pub sides: Box<dyn Fn(Point) -> Sides + 'a>,
    /// What no place changes.
    pub others: Vec<Sides>,
}

impl<'a> KeptClear<'a> {
    /// A card of a size, which keeps its gap to others.
    pub(crate) fn card(size: Size, others: Vec<Sides>) -> KeptClear<'a> {
        KeptClear {
            sides: Box::new(move |at| at_of(at, size).into()),
            others,
        }
    }
}

/// A card of a size at a place.
pub(crate) fn at_of(at: Point, size: Size) -> Rect {
    Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

/// Whether all of it keeps its gap with the card there (`allClear`).
pub(crate) fn all_clear(kept: &[KeptClear], at: Point) -> bool {
    kept.iter().all(|one| {
        let now = (one.sides)(at);
        (one.others.iter()).all(|other| now.clear_across(other) || now.clear_down(other))
    })
}
