//! How much of a live picture is drawn when its diagram is far out (#119; `scene/levels.ts` of
//! apps/web): all of it, the names alone with a bar for every other run of text, or bars alone. A
//! rule of the picture, not of its painter, so that every client shows the same.

use std::borrow::Cow;

use serde::Serialize;

use super::Item;
use super::picture::Piece;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Full,
    Names,
    Bars,
}

/// The smallest a run is set as text, in pixels of the screen: small, but words are still known by
/// it, and a diagram that opens far out says what it shows.
const READ: f64 = 4.0;
/// The size of a card's name, the smallest text there still is at the level `names`.
const NAME: f64 = 15.0;

/// `levelAt`: the level a diagram is drawn at, `zoom` pixels of the screen to one of its own: the
/// small print's 10 px and a card's name are seen at 4.
pub fn level_at(zoom: f64) -> Level {
    if zoom >= READ / 10.0 {
        Level::Full
    } else if zoom >= READ / NAME {
        Level::Names
    } else {
        Level::Bars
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

/// `itemsAt`: items as they are drawn at a level.
fn items_at(items: &[Item], level: Level) -> Vec<Item> {
    items
        .iter()
        .map(|item| {
            if let Some(inner) = &item.items {
                let mut group = item.clone();
                group.items = Some(items_at(inner, level));
                return group;
            }
            match &item.font {
                Some(font) if item.kind == "text" && (level == Level::Bars || font.size < NAME) => {
                    bar(item, font.size)
                }
                _ => item.clone(),
            }
        })
        .collect()
}

/// `pieceAt`: a piece as it is drawn at a level.
pub fn piece_at(piece: &Piece, level: Level) -> Cow<'_, Piece> {
    if level == Level::Full {
        return Cow::Borrowed(piece);
    }
    Cow::Owned(Piece {
        items: items_at(&piece.items, level),
        ..piece.clone()
    })
}
