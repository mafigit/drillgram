//! How much of a live picture is drawn when its diagram is far out (#119; `scene/levels.ts` of
//! apps/web): all of it, or no small print, which is a bar then: too small to tell its letters, it
//! says that there is text. A name and a label are never one: they are read at every zoom, larger
//! there than here, which is up to the painter. A rule of the picture, not of its painter, so that
//! every client shows the same.

use std::borrow::Cow;

use serde::Serialize;

use super::Item;
use super::picture::Piece;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Full,
    Names,
}

/// The smallest a run is set as text, in pixels of the screen: small, but words are still known by it.
const READ: f64 = 4.0;
/// The size of the small print: a card's type, what runs inside it.
const SMALL: f64 = 10.0;
/// From this size on a run is no small print, whatever it says: a card's name has it, a heading and
/// what a card kept as drawn has large.
const LARGE: f64 = 15.0;
/// What is read at every zoom: names, what lines and messages say, and the keywords over a name.
const READABLE: [&str; 3] = ["title", "label", "keywords"];

/// `levelAt`: the level a diagram is drawn at, `zoom` pixels of the screen to one of its own.
pub fn level_at(zoom: f64) -> Level {
    if zoom >= READ / SMALL {
        Level::Full
    } else {
        Level::Names
    }
}

/// `bar`: a run of text as a bar as wide as it, half as high as its font, where its small letters
/// are.
fn bar(item: &Item, size: f64) -> Item {
    let (x, y) = (item.x.unwrap_or(0.0), item.y.unwrap_or(0.0));
    let width = item.width.unwrap_or(0.0);
    let height = size / 2.0;
    let left = match item.anchor {
        Some("end") => x - width,
        Some("middle") => x - width / 2.0,
        _ => x,
    };
    let middle = if item.middle == Some(true) {
        y
    } else {
        y - 0.35 * size
    };
    let mut bar = Item::rect(left, middle - height / 2.0, width, height)
        .r(height / 4.0)
        .fill_opacity(0.35);
    bar.fill = item.fill.clone();
    bar.part = item.part;
    bar.data = item.data.clone();
    bar
}

/// `itemsAt`, far out: items as they are drawn at the level of the names. What is in a group of a
/// name, one cut off at its card, is of the name.
fn without_small_print(items: &[Item]) -> Vec<Item> {
    let bar_of = |item: &Item| {
        if item.part.is_some_and(|part| READABLE.contains(&part)) {
            return item.clone();
        }
        if let Some(inner) = &item.items {
            return Item {
                items: Some(without_small_print(inner)),
                ..item.clone()
            };
        }
        match &item.font {
            Some(font) if item.kind == "text" && font.size < LARGE => bar(item, font.size),
            _ => item.clone(),
        }
    };
    items.iter().map(bar_of).collect()
}

/// `pieceAt`: a piece as it is drawn at a level.
pub fn piece_at(piece: &Piece, level: Level) -> Cow<'_, Piece> {
    if level == Level::Full {
        return Cow::Borrowed(piece);
    }
    Cow::Owned(Piece {
        items: without_small_print(&piece.items),
        ..piece.clone()
    })
}
