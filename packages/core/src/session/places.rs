//! Where a card goes and how large it may be (apps/web session/places.ts): the free place nearest to
//! a wanted one, as the layout engine finds it, clear of the frame of the opened box and of the
//! frames of groups it does not stand in.

use std::collections::HashSet;

use tidy_layout::api::{Card, Position, SnapRequest};

use super::arrange::connection;
use super::blocks::Link;
use super::{Fault, Opened};
use crate::boxes::{CARD_GAP, card_size, is_sticky_note};
use crate::frames::{Rect, card_box};
use crate::layout::{self, Failed};
use crate::model::{Point, Size, View};
use crate::opened::{FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP, holds};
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
    FrameTrial::of(opened, object_id, size).stays_clear(place)
}

/// The frame of the opened box with one card tried at places: what no place changes is looked up once.
pub(super) struct FrameTrial {
    /// Room of the card tried where it stands in the frame, and where it may stand in its way.
    inside: Option<Size>,
    outside: Option<Size>,
    /// Left, top, right and bottom of the other cards in the frame.
    own: (f64, f64, f64, f64),
    /// The other cards that may stand in the way.
    others: Vec<Rect>,
}

impl FrameTrial {
    pub(super) fn of(opened: &Opened, object_id: &str, size: Option<Size>) -> FrameTrial {
        let (ws, view) = (&opened.workspace, opened.view());
        let mut trial = FrameTrial {
            inside: None,
            outside: None,
            own: NOTHING,
            others: Vec::new(),
        };
        if view.scope.is_none() || framed_of(ws, view).is_none() {
            return trial;
        }
        let by_id = |id: &str| {
            ws.model
                .objects
                .iter()
                .map(|o| &**o)
                .rev()
                .find(|o| o.id == id)
        };
        let on_frame: HashSet<&str> = frame_ports(ws, view).into_iter().collect();
        for id in view.positions.keys() {
            let (is_inside, mine) = (holds(ws, view, id), id == object_id);
            let mut card = card_box(view, id);
            if let Some(size) = size.filter(|_| mine) {
                (card.width, card.height) = (size.width, size.height);
            }
            if is_inside {
                // The ports on the frame stand on it, not in it (J109).
                let sizes = !is_sticky_note(by_id(id)) && !on_frame.contains(id.as_str());
                if sizes && mine {
                    trial.inside = Some(card.size());
                } else if sizes {
                    trial.own = with_card(trial.own, &card);
                }
            } else if !attached(opened, &on_frame, id) {
                if mine {
                    trial.outside = Some(card.size());
                } else {
                    trial.others.push(card);
                }
            }
        }
        // A card not here yet is a new part (`placeSeen`).
        if !view.positions.contains_key(object_id) {
            trial.inside = Some(size.unwrap_or(crate::boxes::CARD));
        }
        trial
    }

    pub(super) fn stays_clear(&self, place: Point) -> bool {
        let at = |size: Size| Rect {
            x: place.x,
            y: place.y,
            width: size.width,
            height: size.height,
        };
        let own = match self.inside {
            Some(size) => with_card(self.own, &at(size)),
            None => self.own,
        };
        // None in it: no frame to keep clear.
        if own == NOTHING {
            return true;
        }
        let (left, top) = (own.0 - FRAME_SIDE, own.1 - FRAME_TOP);
        let (right, bottom) = (own.2 + FRAME_SIDE, own.3 + FRAME_BOTTOM);
        let mine = self.outside.map(at);
        self.others.iter().chain(&mine).all(|card| {
            card.x >= right + CARD_GAP
                || card.x + card.width + CARD_GAP <= left
                || card.y >= bottom + CARD_GAP
                || card.y + card.height + CARD_GAP <= top
        })
    }
}

const NOTHING: (f64, f64, f64, f64) = (
    f64::INFINITY,
    f64::INFINITY,
    f64::NEG_INFINITY,
    f64::NEG_INFINITY,
);

/// The left, top, right and bottom of cards, one more with them.
fn with_card(
    (left, top, right, bottom): (f64, f64, f64, f64),
    card: &Rect,
) -> (f64, f64, f64, f64) {
    (
        left.min(card.x),
        top.min(card.y),
        right.max(card.x + card.width),
        bottom.max(card.y + card.height),
    )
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
