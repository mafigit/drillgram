//! Where a card may go and how large it may be (apps/web session/places.ts): clear of the frame of
//! the opened box and of the frames of groups it does not stand in.

use std::collections::HashSet;

use super::Opened;
use crate::boxes::{CARD_GAP, card_size, is_sticky_note};
use crate::model::{Point, Size};
use crate::opened::{FRAME_BOTTOM, FRAME_SIDE, FRAME_TOP, holds};
use crate::scene::frames::{frame_ports, framed_of};

/// `attachedOf`: a sticky note stuck on a card, a port on its box or on the frame of the opened
/// box: it may lie over anything and is in nobody's way.
fn attached(opened: &Opened, on_frame: &HashSet<&str>, id: &str) -> bool {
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
