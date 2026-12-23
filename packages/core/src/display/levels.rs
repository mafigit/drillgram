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

/// The zooms something is drawn the same at (`Holds`): `from` one on and below another, without which
/// there is no end.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Holds {
    pub from: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<f64>,
}

/// How much further in than its border a level is kept, going in, so that a pinch that goes back and
/// forth over a border has nothing drawn anew.
const SLACK: f64 = 1.06;

/// `holdsAt`: the zooms what is drawn at this one stays as it is for.
pub fn holds_at(zoom: f64) -> Holds {
    match level_at(zoom) {
        Level::Full => Holds {
            from: READ / SMALL,
            to: None,
        },
        Level::Names => Holds {
            from: 0.0,
            to: Some((READ / SMALL) * SLACK),
        },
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

/// `itemsAt`, far out: items as they are drawn at the level of the names; none where that is as they
/// are. What is in a group of a name, one cut off at its card, is of the name.
fn without_small_print(items: &[Item]) -> Option<Vec<Item>> {
    let mut drawn: Option<Vec<Item>> = None;
    for (at, item) in items.iter().enumerate() {
        if item.part.is_some_and(|part| READABLE.contains(&part)) {
            continue;
        }
        let another = match (&item.items, &item.font) {
            (Some(inner), _) => without_small_print(inner).map(|inner| Item {
                items: Some(inner),
                ..item.clone()
            }),
            (None, Some(font)) if item.kind == "text" && font.size < LARGE => {
                Some(bar(item, font.size))
            }
            _ => None,
        };
        if let Some(another) = another {
            drawn.get_or_insert_with(|| items.to_vec())[at] = another;
        }
    }
    drawn
}

/// `pieceAt`: a piece as it is drawn at a level, which it says where that is another way than near
/// (`Piece::drawn_as`).
pub fn piece_at(piece: &Piece, level: Level) -> Cow<'_, Piece> {
    let drawn = match level {
        Level::Full => None,
        Level::Names => without_small_print(&piece.items),
    };
    drawn.map_or(Cow::Borrowed(piece), |items| {
        Cow::Owned(Piece {
            items,
            drawn_as: Some("names".into()),
            ..piece.clone()
        })
    })
}
