//! How much of a live picture is drawn when its diagram is far out (#119; `scene/levels.ts` of
//! apps/web): all of it, or no small print, which is a bar then: too small to tell its letters, it
//! says that there is text. A name and a label are never one: they are read at every zoom, and drawn
//! larger there, in steps, so that they are down to a zoom of 0.35 (`far_at`). A rule of the picture,
//! not of its painter, so that every client shows the same.

use std::rc::Rc;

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

/// `STEPS`: the furthest out each step of the zoom goes. Nearer than the first all is as large as the
/// diagram has it; at each further one what is read far out is as large as it has to be to be read at
/// the end of the step. Past the last nothing grows any more. At 3/7 the opened box's name is as large
/// as the room above its cards has it.
const STEPS: [f64; 12] = [
    0.9,
    0.8,
    0.7,
    0.625,
    5.0 / 9.0,
    0.5,
    6.0 / 13.0,
    3.0 / 7.0,
    0.4,
    5.0 / 14.0,
    10.0 / 31.0,
    5.0 / 17.0,
];
/// Below it a line's label is drawn larger or waits; nearer it is as large as the diagram has it.
const FAR_LABELS: f64 = 0.7;
/// What is read is so large on the screen (`LEGIBLE`): a name; a label, a card's text and what runs
/// inside it; the keywords over a name.
const LEGIBLE_NAME: f64 = 12.0;
const LEGIBLE_TEXT: f64 = 10.0;
const LEGIBLE_KEYWORDS: f64 = 10.5;
/// The most a name takes far out, px of the diagram: three lines in a card. A label takes no more.
const MOST: f64 = 34.0;
/// `HALVES`: where each half of a step ends, as long as a name grows and the step is no small one: in the nearer half one whose
/// longest word would break at the size of the step is as much smaller as that is still read there
/// (`Far::tight`).
const HALVES: [f64; 18] = {
    let mut halves = [STEPS[0]; 18];
    let (mut at, mut half) = (1, 1);
    while at < STEPS.len() {
        if STEPS[at] >= LEGIBLE_NAME / MOST && STEPS[at - 1] / STEPS[at] >= 1.1 {
            halves[half] = (STEPS[at - 1] + STEPS[at]) / 2.0;
            half += 1;
        }
        halves[half] = STEPS[at];
        (at, half) = (at + 1, half + 1);
    }
    halves
};

/// How large what is read is drawn at a step far out, px of the diagram (`Far`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Far {
    /// The step, as a card drawn for it says it (`Piece::drawn_as`).
    pub step: usize,
    /// So many px of the diagram are one of the screen, at the end of the step.
    pub px: f64,
    /// A card's name: at the least, and where its longest word has room for it.
    pub name: (f64, f64),
    /// Where a name's longest word has no room at the least but for a little less: that, as it is read
    /// at this half of the step.
    pub tight: f64,
    /// A card's text and what runs inside it: none where it would be larger than the name.
    pub small: Option<f64>,
    pub keywords: f64,
    /// What a port and a junction are called.
    pub port: f64,
    /// A line's label: as large as near where nothing is said; none where they wait.
    pub label: Option<f64>,
    pub waits: bool,
    /// The name of a frame around cards at the most, and of the opened box.
    pub group: f64,
    pub frame: f64,
}

fn step_at(zoom: f64) -> usize {
    steps_past(&STEPS, zoom)
}

fn steps_past(steps: &[f64], zoom: f64) -> usize {
    steps.iter().filter(|&&end| zoom < end).count()
}

/// `farAt`: the sizes at a zoom; none near.
pub(crate) fn far_at(zoom: f64) -> Option<Far> {
    let step = step_at(zoom);
    if step == 0 {
        return None;
    }
    let waits = step == STEPS.len();
    let end = STEPS[step.min(STEPS.len() - 1)];
    let sized = |on: f64, most: f64| (on / end).min(most);
    let least = sized(LEGIBLE_NAME, MOST);
    let small = (!waits).then(|| sized(LEGIBLE_TEXT, MOST));
    Some(Far {
        step,
        px: 1.0 / end,
        name: (least, least.max(22.0)),
        tight: least.min(LEGIBLE_NAME / HALVES.get(steps_past(&HALVES, zoom)).unwrap_or(&end)),
        small,
        keywords: sized(LEGIBLE_KEYWORDS, 21.0),
        port: sized(LEGIBLE_TEXT, 22.0),
        label: small.filter(|_| end < FAR_LABELS),
        waits,
        group: least.max(14.0),
        frame: (LEGIBLE_NAME / end).max(14.0),
    })
}

/// The zooms something is drawn the same at (`Holds`): `from` one on and below another, without which
/// there is no end.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Holds {
    pub from: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<f64>,
}

/// How much further in than its border a step is kept, going in, so that a pinch that goes back and
/// forth over a border has nothing drawn anew.
const SLACK: f64 = 1.06;

/// `holdsAt`: the zooms what is drawn at this one stays as it is for.
pub fn holds_at(zoom: f64) -> Holds {
    let half = steps_past(&HALVES, zoom);
    Holds {
        from: HALVES.get(half).copied().unwrap_or(0.0),
        to: half.checked_sub(1).map(|before| HALVES[before] * SLACK),
    }
}

/// A zoom of each half of each step, from the nearest out: all the ways a picture is drawn far out.
#[cfg(feature = "full")]
pub(super) fn zooms_far_out() -> impl Iterator<Item = f64> {
    let past = HALVES[HALVES.len() - 1] / 2.0;
    HALVES[1..].iter().copied().chain([past])
}

/// `cardAs`: how a card says it is drawn at a step (`Piece::drawn_as`): another way at one half of it
/// where its name is as small as it is read there alone.
pub(crate) fn card_as(far: &Far, items: &[Item]) -> String {
    fn tight(far: &Far, items: &[Item]) -> bool {
        items.iter().any(|item| match (&item.items, &item.font) {
            (Some(inner), _) => tight(far, inner),
            (None, Some(font)) => {
                item.kind == "text"
                    && item.part == Some("title")
                    && font.size < far.name.0
                    && font.size >= far.tight
            }
            _ => false,
        })
    }
    let more = if tight(far, items) { "+" } else { "" };
    format!("{}{more}", far.step)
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

/// `AS_IT_IS`: what is no small print of ours: what was drawn elsewhere, a card kept as drawn and the
/// text of a drawing (J180), and the words of a note, a constraint's too, which is nothing but them
/// (J69). It shows as it is, small as that is.
const AS_IT_IS: [&str; 4] = ["drawn", "drawn-text", "note-text", "constraint"];

fn stays_as_it_is(item: &Item) -> bool {
    let data = item.data.as_ref();
    data.is_some_and(|data| AS_IT_IS.iter().any(|key| data.contains_key(*key)))
}

/// `itemsAt`, far out: items as they are drawn at the level of the names; none where that is as they
/// are. What is in a group of a name, one cut off at its card, is of the name. `scale`: of the group
/// they are in.
fn without_small_print(items: &[Item], scale: f64) -> Option<Vec<Item>> {
    let mut drawn: Option<Vec<Item>> = None;
    for (at, item) in items.iter().enumerate() {
        if item.part.is_some_and(|part| READABLE.contains(&part)) || stays_as_it_is(item) {
            continue;
        }
        let another = match (&item.items, &item.font) {
            (Some(inner), _) => {
                without_small_print(inner, scale * item.scale.unwrap_or(1.0)).map(|inner| Item {
                    items: Some(inner),
                    ..item.clone()
                })
            }
            (None, Some(font)) if item.kind == "text" && font.size * scale < LARGE => {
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
pub(super) fn piece_at(piece: &Rc<Piece>, level: Level) -> Rc<Piece> {
    let drawn = match level {
        Level::Full => None,
        Level::Names => without_small_print(&piece.items, 1.0),
    };
    let Some(items) = drawn else {
        return piece.clone();
    };
    Rc::new(Piece {
        items,
        drawn_as: Some("names".into()),
        ..(**piece).clone()
    })
}
