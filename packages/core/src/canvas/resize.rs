//! A card resized by hand (J68; apps/web `components/canvas/cardResize.ts`): the box a pull on a
//! corner or a side makes of it, as Vue Flow's resizer does with the props the web's canvas gave it,
//! whether that size is taken, and where the card lies when it is let go.

use serde::Deserialize;

use crate::frames::Rect;
use crate::js::round;
use crate::model::{Point, Size};
use crate::scene::geometry::{js_max, js_min};
use crate::session::places::SNAP_GRID;

/// The least a card is made by hand: room for a short name and its kind.
pub const SMALLEST: Size = Size {
    width: 100.0,
    height: 60.0,
};
/// The most steps of the grid a side pulled in goes back out.
const MOST_STEPS: usize = 100;

/// `leastSize`: a card that is smaller than `SMALLEST` already is made no smaller than it is.
fn least_size(now: Size) -> Size {
    Size {
        width: js_min(SMALLEST.width, now.width),
        height: js_min(SMALLEST.height, now.height),
    }
}

/// The corner or the side a card is pulled at.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Grip {
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
    Top,
    Right,
    Bottom,
    Left,
}

/// Which side of a way moves: the near one (the left, the top), the far one, none.
#[derive(Clone, Copy, PartialEq)]
enum Side {
    Near,
    Far,
    Still,
}

impl Grip {
    fn sides(self) -> (Side, Side) {
        match self {
            Grip::TopLeft => (Side::Near, Side::Near),
            Grip::TopRight => (Side::Far, Side::Near),
            Grip::BottomLeft => (Side::Near, Side::Far),
            Grip::BottomRight => (Side::Far, Side::Far),
            Grip::Top => (Side::Still, Side::Near),
            Grip::Right => (Side::Far, Side::Still),
            Grip::Bottom => (Side::Still, Side::Far),
            Grip::Left => (Side::Near, Side::Still),
        }
    }
}

/// One way of a pull: where the box begins then, and how long it is.
fn pulled(start: f64, length: f64, side: Side, from: f64, to: f64, least: f64) -> (f64, f64) {
    if side == Side::Still {
        return (start, length);
    }
    let on_grid = |at: f64| SNAP_GRID * round(at / SNAP_GRID);
    let by = (on_grid(to) - on_grid(from)).floor();
    let long = if side == Side::Near {
        length - by
    } else {
        length + by
    };
    let short = js_max(0.0, least - long);
    let by = by + if by < 0.0 { short } else { -short };
    if side == Side::Near {
        (start + by, length - by)
    } else {
        (start, length + by)
    }
}

/// The box a card that was `was` is pulled to, the pointer from where it took hold to where it is,
/// both on the grid.
pub fn pulled_box(was: Rect, grip: Grip, from: Point, to: Point) -> Rect {
    let (across, down) = grip.sides();
    let least = least_size(Size {
        width: was.width,
        height: was.height,
    });
    let (x, width) = pulled(was.x, was.width, across, from.x, to.x, least.width);
    let (y, height) = pulled(was.y, was.height, down, from.y, to.y, least.height);
    Rect {
        x,
        y,
        width,
        height,
    }
}

/// `takesSize`: a step of a resize is taken where the card grows, or where all of its text shows.
pub fn takes_size<E>(
    now: Size,
    to: Size,
    fits: impl Fn(Size) -> Result<bool, E>,
) -> Result<bool, E> {
    if to.width >= now.width && to.height >= now.height {
        return Ok(true);
    }
    fits(to)
}

/// `landedBox`: where a card that was `was` lies when it is let go pulled to `to`: the sides that
/// moved on the grid, never smaller than its text (`fits`): a side pulled in goes back out a step
/// at a time, the height first.
pub fn landed_box<E>(
    was: Rect,
    to: Rect,
    fits: impl Fn(Size) -> Result<bool, E>,
) -> Result<Rect, E> {
    let moved = |a: f64, b: f64| f64::abs(a - b) > 0.5;
    let on_grid = |at: f64, before: f64| {
        if moved(at, before) {
            round(at / SNAP_GRID) * SNAP_GRID
        } else {
            before
        }
    };
    let mut left = on_grid(to.x, was.x);
    let mut top = on_grid(to.y, was.y);
    let mut right = on_grid(to.x + to.width, was.x + was.width);
    let mut bottom = on_grid(to.y + to.height, was.y + was.height);
    for _ in 0..MOST_STEPS {
        let lower = bottom - top < was.height;
        let narrower = right - left < was.width;
        let size = Size {
            width: right - left,
            height: bottom - top,
        };
        if !(lower || narrower) || fits(size)? {
            break;
        }
        if lower && moved(to.y, was.y) {
            top -= SNAP_GRID;
        } else if lower {
            bottom += SNAP_GRID;
        } else if moved(to.x, was.x) {
            left -= SNAP_GRID;
        } else {
            right += SNAP_GRID;
        }
    }
    Ok(Rect {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
    })
}
