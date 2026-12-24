//! What became of a live picture (#119; `scene/changes.ts` of apps/web): which pieces of it are
//! gone, which are other ones or stand elsewhere in the order, so that a painter paints those anew
//! and nothing else.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde::Serialize;

use super::picture::{Area, Drawn};

/// A piece to be painted anew: new, another one than before, or over or under others than before.
#[derive(Debug, PartialEq, Serialize)]
pub struct Put<'p> {
    pub id: &'p str,
    /// The room it takes.
    #[serde(rename = "box")]
    pub room: Area,
    /// The room it takes at any zoom, where that is more and was asked for (`far_rooms.rs`).
    #[serde(rename = "room", skip_serializing_if = "Option::is_none")]
    pub far: Option<Area>,
    /// The room it took, where it was there before.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub was: Option<Area>,
    /// The piece right under it now; none for the lowest.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub after: Option<&'p str>,
}

/// A piece that is no more, with the room it took.
#[derive(Debug, PartialEq, Serialize)]
pub struct Gone<'p> {
    pub id: &'p str,
    pub was: Area,
}

#[derive(Debug, PartialEq)]
pub struct Changes<'p> {
    pub gone: Vec<Gone<'p>>,
    /// From back to front.
    pub put: Vec<Put<'p>>,
}

/// `inOrder`: the longest run of places in order already; of two as long the one that ends lowest.
fn in_order(places: &[usize]) -> HashSet<usize> {
    let mut ends: Vec<usize> = Vec::new();
    let mut before: Vec<Option<usize>> = Vec::with_capacity(places.len());
    for (i, &place) in places.iter().enumerate() {
        let low = ends.partition_point(|&end| places[end] < place);
        before.push(low.checked_sub(1).map(|under| ends[under]));
        if low == ends.len() {
            ends.push(i);
        } else {
            ends[low] = i;
        }
    }
    let mut kept = HashSet::with_capacity(ends.len());
    let mut at = ends.last().copied();
    while let Some(i) = at {
        kept.insert(places[i]);
        at = before[i];
    }
    kept
}

/// `changesOf`: what to do to a picture painted as `before` for it to be `after`.
pub fn changes_of<'p>(before: &'p [Drawn], after: &'p [Drawn]) -> Changes<'p> {
    let was: HashMap<&str, usize> = before
        .iter()
        .enumerate()
        .map(|(at, drawn)| (drawn.piece.id.as_str(), at))
        .collect();
    let old: Vec<Option<usize>> = after
        .iter()
        .map(|drawn| was.get(drawn.piece.id.as_str()).copied())
        .collect();
    let places: Vec<usize> = old.iter().flatten().copied().collect();
    let stays = in_order(&places);
    let there: HashSet<usize> = places.into_iter().collect();
    let gone = before
        .iter()
        .enumerate()
        .filter(|(at, _)| !there.contains(at))
        .map(|(_, drawn)| Gone {
            id: &drawn.piece.id,
            was: drawn.piece.room,
        })
        .collect();
    let mut put = Vec::new();
    for (at, (Drawn { piece, .. }, old)) in after.iter().zip(&old).enumerate() {
        let old = old.map(|old| (&before[old].piece, stays.contains(&old)));
        if matches!(old, Some((same, true)) if Rc::ptr_eq(same, piece) || same == piece) {
            continue;
        }
        put.push(Put {
            id: &piece.id,
            room: piece.room,
            far: None,
            was: old.map(|(old, _)| old.room),
            after: at
                .checked_sub(1)
                .map(|under| after[under].piece.id.as_str()),
        });
    }
    Changes { gone, put }
}

/// `reaches`: whether a piece with this room paints anything in a part of the view.
pub fn reaches(room: &Area, area: &Area) -> bool {
    room.x < area.x + area.width
        && room.x + room.width > area.x
        && room.y < area.y + area.height
        && room.y + room.height > area.y
}
