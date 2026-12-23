//! Where a card goes and how large it may be (apps/web session/places.ts): the free place nearest to
//! a wanted one, as the layout engine finds it, clear of the frame of the opened box and of the
//! frames of groups it does not stand in.

use tidy_layout::api::{Card, Position, SnapRequest};

use super::arrange::connection;
use super::blocks::Link;
use super::{Fault, Opened};
use crate::boxes::{card_size, is_sticky_note};
use crate::clearance::{KeptClear, Sides, all_clear, at_of};
use crate::frames::{Rect, card_box};
use crate::layout::{self, Failed};
use crate::model::{Point, Size, View};
use crate::opened::{FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP, holds};
use crate::quick::HashSet;
use crate::scene::frames::{frame_ports, framed_of};

/// `SNAP_GRID`: the grid cards snap to, in canvas pixels.
pub(crate) const SNAP_GRID: f64 = 20.0;

/// `onTheGrid`: a place on the grid.
pub(crate) fn on_the_grid(at: Point) -> Point {
    unsigned_zero(Point {
        x: crate::js::round(at.x / SNAP_GRID) * SNAP_GRID,
        y: crate::js::round(at.y / SNAP_GRID) * SNAP_GRID,
    })
}

/// A place without a negative zero, which JSON has none of: a workspace would keep it.
pub(super) fn unsigned_zero(at: Point) -> Point {
    Point {
        x: at.x + 0.0,
        y: at.y + 0.0,
    }
}

// How often the engine was asked, for the test of a card held where no place is free.
#[cfg(test)]
thread_local!(pub(super) static ASKED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) });

/// The engine asked for the free place nearest to a wanted one, on the grid; none where it says why
/// not, which the reference says on the console alone.
pub(super) fn snapped(
    cards: Vec<Card>,
    links: &[Link],
    moving: &str,
    wanted: Point,
) -> Result<Option<Point>, Fault> {
    let asked = SnapRequest {
        cards,
        connections: links.iter().map(connection).collect(),
        moving: moving.to_string(),
        wanted: Position {
            x: wanted.x,
            y: wanted.y,
        },
        cell_size: Some(SNAP_GRID),
    };
    #[cfg(test)]
    ASKED.set(ASKED.get() + 1);
    match layout::snap(asked) {
        Ok(place) => Ok(Some(unsigned_zero(Point {
            x: place.x,
            y: place.y,
        }))),
        Err(Failed::Said(_)) => Ok(None),
        Err(Failed::Beyond(why)) => Err(Fault::Unported(why)),
    }
}

/// A card as the engine is asked with it.
pub(crate) fn engine_card(id: &str, at: &Rect) -> Card {
    Card {
        id: id.to_string(),
        x: at.x,
        y: at.y,
        width: at.width,
        height: at.height,
    }
}

fn card_at(id: &str, at: Point, size: Size) -> Card {
    Card {
        id: id.to_string(),
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

/// `freePlaceNear`: the free place nearest to `wanted` for a new card of `size`, clear of the cards
/// of the view and of `also_taken`; the place on the grid where the engine finds none, which the
/// model moves to its usual free place if it is taken.
pub(crate) fn free_place_near(
    opened: &Opened,
    wanted: Point,
    size: Size,
    also_taken: &[Rect],
) -> Result<Point, Fault> {
    const NEW: &str = "\u{0}new";
    let on_grid = on_the_grid(wanted);
    let view = opened.view();
    let on_frame: HashSet<&str> = frame_ports(&opened.workspace, view).into_iter().collect();
    let mut cards: Vec<Card> = (view.positions.iter())
        .filter(|(id, _)| !attached(opened, &on_frame, id))
        .map(|(id, at)| card_at(id, *at, card_size(view, id)))
        .collect();
    let taken = also_taken.iter().enumerate();
    cards.extend(taken.map(|(index, at)| engine_card(&format!("\u{0}taken{index}"), at)));
    cards.push(card_at(NEW, on_grid, size));
    Ok(snapped(cards, &[], NEW, on_grid)?.unwrap_or(on_grid))
}

/// `placeForSize`: where a card stands with another size: where it is if it keeps its gap there,
/// else the nearest free place; none where the engine finds none.
pub(crate) fn place_for_size(
    view: &View,
    object_id: &str,
    size: Size,
) -> Result<Option<Point>, Fault> {
    let Some(here) = view.positions.get(object_id).copied() else {
        return Ok(None);
    };
    let sized = |id: &str| {
        if id == object_id {
            size
        } else {
            card_size(view, id)
        }
    };
    let cards = view.positions.iter();
    let cards = cards.map(|(id, at)| card_at(id, *at, sized(id))).collect();
    snapped(cards, &[], object_id, here)
}

/// `attachedOf`: a sticky note stuck on a card, a port on its box or on the frame of the opened
/// box: it may lie over anything and is in nobody's way.
pub(super) fn attached(opened: &Opened, on_frame: &HashSet<&str>, id: &str) -> bool {
    let view = opened.view();
    view.attached.as_ref().is_some_and(|a| a.contains_key(id)) || on_frame.contains(id)
}

/// `frameStaysClear`: whether the frame of the opened box keeps the gap to every card outside it,
/// with a card of its own at a place and of a size.
pub(crate) fn frame_stays_clear(
    opened: &Opened,
    object_id: &str,
    place: Point,
    size: Option<Size>,
) -> bool {
    all_clear(&frame_kept_clear(opened, object_id, size), place)
}

/// What `frame_stays_clear` asks of one card at many places (`frameKeptClear`).
pub(super) fn frame_kept_clear<'a>(
    opened: &Opened,
    object_id: &str,
    size: Option<Size>,
) -> Vec<KeptClear<'a>> {
    let (ws, view) = (&opened.workspace, opened.view());
    if view.scope.is_none() || framed_of(ws, view).is_none() {
        return Vec::new();
    }
    // Room of the card tried where it stands in the frame, and where it may stand in its way.
    let (mut inside, mut outside) = (None, None);
    // The other cards in the frame, and those that may stand in the way.
    let (mut own, mut others) = (NOTHING, Vec::new());
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    for id in view.positions.keys() {
        let mine = id == object_id;
        let mut card = card_box(view, id);
        if let Some(size) = size.filter(|_| mine) {
            (card.width, card.height) = (size.width, size.height);
        }
        if holds(ws, view, id) {
            // The ports on the frame stand on it, not in it (J109).
            let sizes = !is_sticky_note(ws.model.object(id)) && !on_frame.contains(id.as_str());
            if sizes && mine {
                inside = Some(card.size());
            } else if sizes {
                own = with_card(own, &card.into());
            }
        } else if !attached(opened, &on_frame, id) {
            if mine {
                outside = Some(card.size());
            } else {
                others.push(card.into());
            }
        }
    }
    // A card not here yet is a new part (`placeSeen`).
    if !view.positions.contains_key(object_id) {
        inside = Some(size.unwrap_or(crate::boxes::CARD));
    }
    // None in it: no frame to keep clear.
    if inside.is_none() && own.left == NOTHING.left {
        return Vec::new();
    }
    let frame = move |at: Point| {
        let cards = inside.map_or(own, |size| with_card(own, &at_of(at, size).into()));
        Sides {
            left: cards.left - FRAME_SIDE,
            top: cards.top - FRAME_TOP,
            right: cards.right + FRAME_SIDE,
            bottom: cards.bottom + FRAME_BOTTOM,
        }
    };
    let mut kept = vec![KeptClear {
        sides: Box::new(frame),
        others,
    }];
    // A card outside it moves no frame, wherever it is tried.
    let still = || vec![frame(Point { x: 0.0, y: 0.0 })];
    kept.extend(outside.map(|size| KeptClear::card(size, still())));
    kept
}

const NOTHING: Sides = Sides {
    left: f64::INFINITY,
    top: f64::INFINITY,
    right: f64::NEG_INFINITY,
    bottom: f64::NEG_INFINITY,
};

/// The sides of cards, one more with them.
fn with_card(all: Sides, card: &Sides) -> Sides {
    Sides {
        left: all.left.min(card.left),
        top: all.top.min(card.top),
        right: all.right.max(card.right),
        bottom: all.bottom.max(card.bottom),
    }
}

/// `fitsAt`: whether a card may have this size at its place, clear of the opened box's frame and
/// of frames it does not stand in.
pub(crate) fn fits_at(opened: &Opened, id: &str, size: Size) -> bool {
    let view = opened.view();
    let Some(at) = view.positions.get(id).copied() else {
        return false;
    };
    let notes = crate::frames::sticky_notes(&opened.workspace);
    let mut changed = view.clone();
    changed
        .sizes
        .get_or_insert_with(Default::default)
        .insert(id.to_string(), size);
    frame_stays_clear(opened, id, at, Some(size))
        && crate::frames::group_frames_stay_clear(view, &changed, &notes)
}
