//! The room each piece of a kept picture takes at any zoom, for a client that wants all of a canvas
//! before it draws it there (#105): how far it scrolls, what a fit and a minimap show, where there are
//! tiles at all. Far out names and labels are larger (`levels.rs`) and reach out of a piece's `box`,
//! which is of the piece as it is drawn near: a frame's name stands over the frame, a card's chip past
//! its edge, a label elsewhere along its line. Only who asks for it pays for it, and the canvas build of
//! the web has none of it: its painter asks for the pieces of a part of the view as they are drawn then.

use std::rc::Rc;

use super::changes::Put;
use super::far_places::{Lit, On};
use super::far_view::{FarView, How, drawn_so};
use super::levels::{Level, zooms_far_out};
use super::picture::{Area, Drawn, LaidFrom, Piece};
use crate::quick::HashMap;
use crate::work::did;

/// The box round both.
fn around(a: Area, b: &Area) -> Area {
    let (x, y) = (a.x.min(b.x), a.y.min(b.y));
    let (right, bottom) = (
        (a.x + a.width).max(b.x + b.width),
        (a.y + a.height).max(b.y + b.height),
    );
    Area {
        x,
        y,
        width: right - x,
        height: bottom - y,
    }
}

/// The room of each piece: its boxes near and at every step far out, the label of a line where it is
/// placed with nothing said of what is in sight and no line lit. `before`: a picture drawn with the same
/// hand and its rooms; a card it had already is drawn at no step again.
pub(super) fn rooms_of(on: On, from: &LaidFrom, before: Option<(&[Drawn], &[Area])>) -> Vec<Area> {
    let known: HashMap<*const Piece, Area> = before
        .into_iter()
        .flat_map(|(pieces, rooms)| pieces.iter().zip(rooms))
        .filter(|(drawn, _)| drawn.card().is_some())
        .map(|(drawn, room)| (Rc::as_ptr(&drawn.piece), *room))
        .collect();
    let of = |drawn: &Drawn| known.get(&Rc::as_ptr(&drawn.piece)).copied();
    let known: Vec<Option<Area>> = on.pieces.iter().map(of).collect();
    let near = on.pieces.iter().map(|drawn| drawn.piece.room);
    let mut rooms: Vec<Area> = near
        .zip(&known)
        .map(|(near, room)| room.unwrap_or(near))
        .collect();
    let mut last: Vec<Option<How>> = vec![None; rooms.len()];
    let mut view = FarView::new(on.pieces, from);
    for zoom in zooms_far_out() {
        view.go_to(on, zoom, None, &Lit::default());
        view.places.place(on, usize::MAX);
        let Some(far) = view.far().copied() else {
            continue;
        };
        for (at, room) in rooms.iter_mut().enumerate() {
            if known[at].is_some() {
                continue;
            }
            let how = view.how(on, at);
            if let Some(how) = how.as_ref().filter(|_| how != last[at]) {
                did(1);
                // A bar for the small print is where its text is: with all of it the room is the same.
                let piece = drawn_so(&on.pieces[at], how, &far, Level::Full, on.drawing);
                *room = around(*room, &piece.room);
            }
            last[at] = how;
        }
    }
    rooms
}

/// Says the rooms of what is put, where they are larger than the box; and puts too, as it stands, what
/// takes another room than was said of it last, though near it is the same: a frame's name has another
/// size where a card came over its frame, a label another place. `before`: the picture as it was, with
/// the rooms that were said of it, if any were.
pub(super) fn with_rooms<'p>(
    put: Vec<Put<'p>>,
    now: (&'p [Drawn], &[Area]),
    before: Option<(&[Drawn], Option<&[Area]>)>,
) -> Vec<Put<'p>> {
    let mut said: HashMap<&str, (Area, Area)> = HashMap::default();
    if let Some((pieces, rooms)) = before {
        for (at, Drawn { piece, .. }) in pieces.iter().enumerate() {
            let room = rooms.map_or(piece.room, |rooms| rooms[at]);
            said.insert(&piece.id, (piece.room, room));
        }
    }
    let mut put = put.into_iter().peekable();
    let mut all = Vec::new();
    let mut after = None;
    for (Drawn { piece, .. }, room) in now.0.iter().zip(now.1) {
        let its = put.next_if(|one| one.id == piece.id).or_else(|| {
            let (was, _) = said.get(&*piece.id).filter(|(_, was)| was != room)?;
            Some(Put {
                id: &piece.id,
                room: piece.room,
                far: None,
                was: Some(*was),
                after,
            })
        });
        all.extend(its.map(|one| Put {
            far: (*room != piece.room).then_some(*room),
            ..one
        }));
        after = Some(piece.id.as_str());
    }
    all
}
