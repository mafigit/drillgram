//! What a card has far out besides its larger name (`.is-far .object-card` in assets/main.css of
//! apps/web, #119), as `scene/farCard.ts` draws it: its kind as a chip on its corner and its top edge
//! in that colour, where it opens, its text at a size that is read.

use crate::scene::SceneCard;
use crate::scene::cards::CardData;
use crate::scene::geometry::{js_max, js_min};
use crate::text::blocks::{CardText, TextLook, card_text};

use super::cards::{kind_icon, written};
use super::levels::Far;
use super::live_signs::{kind_chip, open_said, open_sign, opens};
use super::picture::Area;
use super::{Drawing, Item, MUTED, kind_token, n, token};

/// The kind's chip on the corner (`CHIP`): so much of it outside, its icon and its corners in its size.
const CHIP_OUT: f64 = 0.3;
const CHIP_ICON: f64 = 0.7;
const CHIP_RADIUS: f64 = 0.25;
/// The badge of a box with parts (`BADGE`), px of the screen and at the most of the diagram: how
/// large, how far from the card's side, and beside a name that reaches down to it.
const BADGE_SIZE: f64 = 24.0;
const BADGE_MOST: f64 = 80.0;
const BADGE_SIDE: f64 = 14.0;
const BADGE_SIDE_MOST: f64 = 46.0;
const BADGE_UNDER: f64 = 2.0;
/// The magnifier of one without, where it has no chip: as the page has it (`MAGNIFIER`).
const MAGNIFIER_FROM: f64 = 5.0;
const MAGNIFIER_SIZE: f64 = 24.0;
const MAGNIFIER_MOST: f64 = 40.0;
/// The edge over a card in its kind's colour, px of the screen.
const EDGE: f64 = 3.0;
/// A line round a card.
const LINE: f64 = 1.0;

fn has_edge(data: &CardData) -> bool {
    data.shape.as_deref().is_none_or(str::is_empty) && kind_chip(data).is_some()
}

/// `underEdge`: how much lower what a card says starts for the edge over it, which is thicker far out.
pub(super) fn under_edge(data: &CardData, drawing: &Drawing) -> f64 {
    let far = drawing.far().filter(|_| has_edge(data));
    far.map_or(0.0, |far| EDGE * far.px - LINE)
}

fn badge_size(far: &Far) -> f64 {
    js_min(BADGE_SIZE * far.px, BADGE_MOST)
}

/// `badgeRoom`: how much of a card's foot its badge takes.
pub(super) fn badge_room(data: &CardData, drawing: &Drawing) -> f64 {
    let far = drawing.far().filter(|_| opens(data) && data.parts > 0);
    far.map_or(0.0, |far| badge_size(far) / 2.0 + BADGE_UNDER)
}

/// `chipRoom`: how far into a card with a border the chip of its kind reaches: what starts at the left
/// of its first line starts beside it.
pub(super) fn chip_room(data: &CardData, far: &Far) -> f64 {
    match kind_chip(data) {
        Some(_) => (1.0 - CHIP_OUT) * far.name.1 + LINE,
        None => 0.0,
    }
}

/// `badgeBox`: where a card's badge may stand, for a label to keep off it: with some room under it, as
/// it goes lower under a long name.
pub(super) fn badge_box(card: &SceneCard, far: &Far) -> Option<Area> {
    let size = badge_size(far);
    (card.data.parts > 0).then(|| Area {
        x: badge_left(card, far),
        y: card.y + card.height - size / 2.0,
        width: size,
        height: 1.5 * size,
    })
}

/// `badgeLeft`: at the right of a card that holds what stands in it, whose name is at the left.
fn badge_left(card: &SceneCard, far: &Far) -> f64 {
    let side = js_min(BADGE_SIDE * far.px, BADGE_SIDE_MOST);
    match card.data.holds {
        Some(true) => card.x + card.width - side - badge_size(far),
        _ => card.x + side,
    }
}

/// `ReadText`: what a card says in Markdown, set for its room.
pub(super) struct ReadText<'t> {
    text: CardText<'t>,
    scale: Option<f64>,
    drawn: bool,
    pub height: f64,
    /// It is there with all of it or not at all, as far out.
    pub whole: bool,
}

/// `readText`: a card's Markdown in a room so wide; far out as large as it is read, or none: past what
/// is read (`Far::small`), and where a word or a table of it is wider than that. The text of a drawing
/// is as it was drawn, however small that is (J180).
pub(super) fn read_text<'t>(
    data: &'t CardData,
    width: f64,
    look: &TextLook,
    drawing: &Drawing,
) -> Option<ReadText<'t>> {
    let said = written(data)?;
    let drawn = data.drawn_text == Some(true);
    let scale = match drawing.far().filter(|_| !drawn) {
        Some(far) => Some(far.small? / look.size),
        None => None,
    };
    let wide = scale.map_or(width, |scale| width / scale);
    let text = card_text(said, wide, look, drawing.measure);
    if scale.is_some() && text.wide {
        return None;
    }
    let height = scale.map_or(text.height, |scale| text.height * scale);
    Some(ReadText {
        text,
        scale,
        drawn,
        height,
        whole: scale.is_some(),
    })
}

impl ReadText<'_> {
    pub(super) fn at(self, x: f64, y: f64, room: f64) -> Item {
        let Some(scale) = self.scale else {
            let item = self.text.at(x, y, room);
            return match self.drawn {
                true => item.data("drawn-text", ""),
                false => item,
            };
        };
        // A hair more, for the sums: what fits is not cut.
        let drawn = self.text.at(0.0, 0.0, room / scale + 1e-6);
        let from = drawn.at.unwrap_or_default();
        let mut drawn = drawn.at(x + from.x * scale, y + from.y * scale);
        drawn.scale = Some(scale);
        drawn
    }
}

/// `upperEdge`: the upper edge of a box with corners of `r`, `high` px thick, as a border is: to
/// nothing where its corners end.
fn upper_edge(card: &SceneCard, r: f64, high: f64) -> String {
    let (x, y, width) = (card.x, card.y, card.width);
    let (left, right, top) = (n(x), n(x + width), n(y));
    let (foot, round, low) = (n(y + js_max(r, high)), n(r), n(y + r));
    let (from, to) = (n(x + r), n(x + width - r));
    let outer = format!(
        "M{left} {foot}V{low}A{round} {round} 0 0 1 {from} {top}H{to}A{round} {round} 0 0 1 {right} {low}V{foot}"
    );
    if high >= r {
        return format!("{outer}Z");
    }
    let (rx, ry, under) = (n(r - LINE), n(r - high), n(y + high));
    format!(
        "{outer}H{}A{rx} {ry} 0 0 0 {to} {under}H{from}A{rx} {ry} 0 0 0 {} {low}Z",
        n(x + width - LINE),
        n(x + LINE),
    )
}

/// `footOf`: how far down a card's name and its rows reach, as they are drawn.
fn foot_of(items: &[Item]) -> f64 {
    let foot = |item: &Item| match (&item.items, &item.font) {
        (Some(inner), _) if item.at.is_none() => foot_of(inner),
        (None, Some(font))
            if item.part == Some("title")
                || (item.data.as_ref()).is_some_and(|data| data.contains_key("feature")) =>
        {
            item.y.unwrap_or(0.0) + 0.3 * font.size
        }
        _ => f64::NEG_INFINITY,
    };
    items.iter().map(foot).fold(f64::NEG_INFINITY, js_max)
}

fn square(x: f64, y: f64, size: f64) -> Area {
    Area {
        x,
        y,
        width: size,
        height: size,
    }
}

/// Where a card's kind stands as a chip, on its corner.
fn chip_box(card: &SceneCard, far: &Far) -> Area {
    let size = far.name.1;
    let from = |at: f64| at + LINE - CHIP_OUT * size;
    square(from(card.x), from(card.y), size)
}

/// Where the magnifier stands of a card without parts and without a chip.
fn magnifier_box(card: &SceneCard, far: &Far) -> Area {
    let size = js_min(MAGNIFIER_SIZE * far.px, MAGNIFIER_MOST);
    square(card.x + MAGNIFIER_FROM, card.y + MAGNIFIER_FROM, size)
}

/// Where a card that opens is pressed for that: its badge as it is drawn, else its chip or its magnifier.
pub(super) fn open_ground(card: &SceneCard, drawn: &[Item], far: &Far) -> Area {
    if card.data.parts > 0 {
        // A card that steps back has all of it in one group.
        let all = match drawn {
            [
                Item {
                    items: Some(all), ..
                },
            ] => all,
            _ => drawn,
        };
        let open = all.iter().find(|item| item.part == Some("open"));
        let round = open.and_then(|sign| sign.items.as_ref()?.first());
        if let Some((cx, cy, r)) = round.and_then(|it| Some((it.cx?, it.cy?, it.r?))) {
            return square(cx - r, cy - r, 2.0 * r);
        }
    }
    match kind_chip(&card.data) {
        Some(_) => chip_box(card, far),
        None => magnifier_box(card, far),
    }
}

/// `farEdge`: the edge over a card in its kind's colour, `radius` its corners': under all else of it, as
/// a person's figure stands over it.
pub(super) fn far_edge(card: &SceneCard, radius: f64, far: &Far) -> Option<Item> {
    let data = &card.data;
    let colour = match data.external {
        true => MUTED,
        false => kind_token(&data.kind),
    };
    has_edge(data).then(|| {
        let edge = Item::path(upper_edge(card, radius, EDGE * far.px));
        edge.fill(colour).data("edge", "")
    })
}

/// `farSigns`: the signs of a card far out, over what is drawn of it: `radius`, its corners'.
pub(super) fn far_signs(card: &SceneCard, drawn: &[Item], radius: f64, far: &Far) -> Vec<Item> {
    let mut items = Vec::new();
    let data = &card.data;
    if data.kind != "person" {
        items.extend(far_edge(card, radius, far));
    }
    let parts = data.parts > 0;
    let has_chip = kind_chip(data).is_some();
    if has_chip {
        let Area {
            x, y, width: size, ..
        } = chip_box(card, far);
        let r = CHIP_RADIUS * size;
        let its = kind_token(&data.kind);
        let pad = (size * (1.0 - CHIP_ICON)) / 2.0;
        let chip = Item::group(vec![
            Item::rect(x - LINE / 2.0, y - LINE / 2.0, size + LINE, size + LINE)
                .r(r)
                .fill(token("card"))
                .stroke(token("border")),
            Item::rect(x, y, size, size)
                .r(r)
                .fill(its.clone())
                .fill_opacity(0.14),
            kind_icon(&data.kind, x + pad, y + pad, size * CHIP_ICON, its),
        ])
        .part("kind");
        // Without parts it opens where its chip is.
        items.push(match opens(data) && !parts {
            true => Item::group(vec![chip]).part("open").title(open_said(data)),
            false => chip,
        });
    }
    if parts {
        let size = badge_size(far);
        let y = js_max(
            card.y + card.height - size / 2.0,
            foot_of(drawn) + BADGE_UNDER * far.px,
        );
        let at = square(badge_left(card, far), y, size);
        items.extend(open_sign(card, at, Some(far.px)));
    } else if !has_chip {
        items.extend(open_sign(card, magnifier_box(card, far), None));
    }
    items
}
