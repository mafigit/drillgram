//! Where a card goes and how large it may be (apps/web session/places.ts): the free place nearest to
//! a wanted one, as the layout engine finds it, clear of the frame of the opened box and of the
//! frames of groups it does not stand in.

use std::collections::HashSet;

use tidy_layout::api::{Card, Position, SnapRequest};

use super::{Fault, Opened};
use crate::boxes::{CARD_GAP, card_size, is_sticky_note};
use crate::frames::Rect;
use crate::layout::{self, Failed};
use crate::model::{Point, Size, View};
use crate::opened::{FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP, holds};
use crate::scene::frames::{frame_ports, framed_of};

/// `SNAP_GRID`: the grid cards snap to, in canvas pixels.
pub(crate) const SNAP_GRID: f64 = 20.0;

/// `onTheGrid`: a place on the grid.
pub(crate) fn on_the_grid(at: Point) -> Point {
    Point {
        x: crate::js::round(at.x / SNAP_GRID) * SNAP_GRID,
        y: crate::js::round(at.y / SNAP_GRID) * SNAP_GRID,
    }
}

/// The engine asked for the free place nearest to a wanted one, on the grid; none where it says why
/// not, which the reference says on the console alone.
fn snapped(cards: Vec<Card>, moving: &str, wanted: Point) -> Result<Option<Point>, Fault> {
    let asked = SnapRequest {
        cards,
        connections: Vec::new(),
        moving: moving.to_string(),
        wanted: Position {
            x: wanted.x,
            y: wanted.y,
        },
        cell_size: Some(SNAP_GRID),
    };
    match layout::snap(asked) {
        Ok(place) => Ok(Some(Point {
            x: place.x,
            y: place.y,
        })),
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
    Ok(snapped(cards, NEW, on_grid)?.unwrap_or(on_grid))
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
    snapped(cards, object_id, here)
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
    let (ws, view) = (&opened.workspace, opened.view());
    if view.scope.is_none() || framed_of(ws, view).is_none() {
        return true;
    }
    let by_id = |id: &str| ws.model.objects.iter().rev().find(|o| o.id == id);
    let is_inside = |id: &str| holds(ws, view, id);
    let sizes = |id: &str| is_inside(id) && !is_sticky_note(by_id(id));
    let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
    let all: Vec<(&str, Point, Size)> = view
        .positions
        .iter()
        .map(|(id, p)| {
            let mine = id == object_id;
            let at = if mine { place } else { *p };
            let room = match size {
                Some(size) if mine => size,
                _ => card_size(view, id),
            };
            (id.as_str(), at, room)
        })
        .collect();
    // A card not here yet is a new part (`placeSeen`).
    let fresh = (!view.positions.contains_key(object_id))
        .then(|| (object_id, place, size.unwrap_or(crate::boxes::CARD)));
    // The ports on the frame stand on it, not in it (J109).
    let own: Vec<&(&str, Point, Size)> = all
        .iter()
        .filter(|(id, ..)| sizes(id) && !on_frame.contains(id))
        .chain(fresh.as_ref())
        .collect();
    if own.is_empty() {
        return true;
    }
    let least = |f: &dyn Fn(&(&str, Point, Size)) -> f64| {
        own.iter().map(|c| f(c)).fold(f64::INFINITY, f64::min)
    };
    let most = |f: &dyn Fn(&(&str, Point, Size)) -> f64| {
        own.iter().map(|c| f(c)).fold(f64::NEG_INFINITY, f64::max)
    };
    let left = least(&|c| c.1.x) - FRAME_SIDE;
    let top = least(&|c| c.1.y) - FRAME_TOP;
    let right = most(&|c| c.1.x + c.2.width) + FRAME_SIDE;
    let bottom = most(&|c| c.1.y + c.2.height) + FRAME_BOTTOM;
    all.iter()
        .filter(|(id, ..)| !is_inside(id) && !attached(opened, &on_frame, id))
        .all(|(_, at, room)| {
            at.x >= right + CARD_GAP
                || at.x + room.width + CARD_GAP <= left
                || at.y >= bottom + CARD_GAP
                || at.y + room.height + CARD_GAP <= top
        })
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
