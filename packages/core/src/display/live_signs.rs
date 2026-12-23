//! The signs a card has on the canvas (canvas/ObjectNode.vue, assets/main.css) and not in the
//! export, as apps/web's `scene/liveSigns.ts` draws them: a live picture's (`picture.rs`). The
//! coloured sign of its kind before its type, the magnifier where it opens, where it was gathered
//! from, a placeholder for an icon nobody has a picture of, a table without columns, a card kept
//! as drawn, and ink on paper.

use serde_json::Value;

use crate::js::{number_string, value_string};
use crate::scene::SceneCard;
use crate::scene::cards::CardData;
use crate::scene::geometry::{js_max, js_min};
use crate::text::roles::Role;

use super::cards::kind_icon;
use super::notation::card_type;
use super::picture::Area;
use super::{Drawing, Font, Item, MUTED, Paint, kind_token, n, text, text_cut, token};

/// `.kind-chip` in assets/main.css: a square before the type, with the kind's icon in it (`CHIP`).
const CHIP_SIZE: f64 = 14.0;
const CHIP_GAP: f64 = 4.0;
const CHIP_RADIUS: f64 = 6.0;
const CHIP_ICON: f64 = 10.0;

/// The sign of a card's C4 kind before its type, and the room it takes.
pub(crate) struct KindChip<'c> {
    kind: &'c str,
    pub room: f64,
}

/// `kindChip`: none on a plain box, a sticky note or a UML shape, whose type is their sign.
pub(crate) fn kind_chip(data: &CardData) -> Option<KindChip<'_>> {
    let none =
        data.kind == "box" || data.uml.is_some() || data.shape.as_deref() == Some("stickyNote");
    (!none).then_some(KindChip {
        kind: &data.kind,
        room: CHIP_SIZE + CHIP_GAP,
    })
}

impl KindChip<'_> {
    pub(crate) fn at(&self, left: f64, middle: f64) -> Item {
        let colour = kind_token(self.kind);
        let pad = (CHIP_SIZE - CHIP_ICON) / 2.0;
        let top = middle - CHIP_SIZE / 2.0;
        Item::group(vec![
            Item::rect(left, top, CHIP_SIZE, CHIP_SIZE)
                .r(CHIP_RADIUS)
                .fill(colour.clone())
                .fill_opacity(0.14),
            kind_icon(self.kind, left + pad, top + pad, CHIP_ICON, colour),
        ])
        .part("kind")
    }
}

/// `.card-open` in assets/main.css: a button of 24 px in the card's top left corner, 4 px within
/// its border, its picture 55 % of it, and the dot of what has parts (`OPEN`).
const OPEN_FROM: f64 = 5.0;
const OPEN_SIZE: f64 = 24.0;
const OPEN_ICON: f64 = 0.55;
const OPEN_DOT: f64 = 6.0;
const OPEN_DOT_FROM: f64 = 2.0;

/// `opens`: whether a card opens: not what has no inside, nor a state's sign (J105).
pub(super) fn opens(data: &CardData) -> bool {
    let metaclass = data.uml.as_ref().and_then(|uml| uml.get("metaclass"));
    let state = metaclass
        .and_then(Value::as_str)
        .is_some_and(|m| matches!(m, "Pseudostate" | "FinalState"));
    data.opens && !state
}

/// Where a card's `openSign` stands near.
pub(super) fn open_box(card: &SceneCard) -> Area {
    Area {
        x: card.x + OPEN_FROM,
        y: card.y + OPEN_FROM,
        width: OPEN_SIZE,
        height: OPEN_SIZE,
    }
}

/// `openSaid`: what the sign says that opens a card.
pub(crate) fn open_said(data: &CardData) -> String {
    match data.parts {
        0 => format!("Open {}", data.name),
        1 => format!("Open {}, 1 part", data.name),
        parts => format!("Open {}, {parts} parts", data.name),
    }
}

/// `openSign`: where a card opens: a magnifier, or a square in a square with a dot where there are
/// parts inside, its words as its title. `badge`: on a round ground of its own, with a line so thick.
pub(crate) fn open_sign(card: &SceneCard, at: Area, badge: Option<f64>) -> Option<Item> {
    let data = &card.data;
    if !opens(data) {
        return None;
    }
    let Area {
        x, y, width: size, ..
    } = at;
    let parts = data.parts;
    let colour = if parts > 0 {
        token("foreground")
    } else if data.fill.is_some() {
        token("note-ink")
    } else {
        MUTED
    };
    let pad = (size * (1.0 - OPEN_ICON)) / 2.0;
    let icon = if parts > 0 {
        vec![
            Item::rect(3.0, 3.0, 18.0, 18.0).r(2.0),
            Item::rect(8.0, 8.0, 8.0, 8.0).r(1.0),
        ]
    } else {
        vec![
            Item::circle(11.0, 11.0, 8.0),
            Item::path("M21 21L16.65 16.65M11 8V14M8 11H14"),
        ]
    };
    let mut sign = Item::group(icon)
        .at(x + pad, y + pad)
        .fill(Paint::None)
        .stroke(colour.clone())
        .stroke_width(2.0)
        .cap_round()
        .join_round();
    sign.scale = Some((size * OPEN_ICON) / 24.0);
    let mut items = Vec::new();
    if let Some(line) = badge {
        let round = || Item::circle(x + size / 2.0, y + size / 2.0, size / 2.0);
        items.push(
            round()
                .fill(token("card"))
                .stroke(colour.clone())
                .stroke_width(line),
        );
        items.push(round().fill(colour.clone()).fill_opacity(0.08));
    }
    items.push(sign);
    if parts > 0 {
        let dot = ((OPEN_SIZE - OPEN_DOT_FROM - OPEN_DOT / 2.0) / OPEN_SIZE) * size;
        let r = (OPEN_DOT / OPEN_SIZE / 2.0) * size;
        items.push(Item::circle(x + dot, y + dot, r).fill(colour));
    }
    Some(Item::group(items).part("open").title(open_said(data)))
}

/// `sourceLine`: where a card was gathered from (J99): a line under its name, its middle at
/// `middle`, its top at `top`.
pub(crate) fn source_line(from: &str, middle: f64, top: f64, room: f64, drawing: &Drawing) -> Item {
    let said = drawing.cut(&format!("from {from}"), room, Role::Inside);
    text_cut(middle, top + 6.25, said, 10.0, 400.0, MUTED)
        .in_line(Some(12.5))
        .part("origin")
        .italic(true)
}

/// `missingIcon`: in the place of an icon there is no picture of, a dashed square that says why.
pub(crate) fn missing_icon(x: f64, y: f64, size: f64, why: String) -> Item {
    Item::group(vec![
        Item::rect(x + 1.0, y + 1.0, size - 2.0, size - 2.0)
            .r(9.0)
            .fill(Paint::None)
            .stroke(MUTED)
            .stroke_opacity(0.45)
            .stroke_width(2.0)
            .dash("6 4"),
    ])
    .part("icon")
    .title(why)
}

/// `emptyTable`: a table without columns says how it gets them, under its name, in as many lines
/// as it takes: the lines and how tall they are with the room around them.
pub(crate) fn empty_table(middle: f64, top: f64, room: f64, drawing: &Drawing) -> (Vec<Item>, f64) {
    const PAD_Y: f64 = 10.0;
    const LINE: f64 = 16.5;
    const SAID: &str = "No columns yet: double-click to add them";
    let lines = drawing.wrap(SAID, room, None, Role::Description);
    let height = 2.0 * PAD_Y + lines.len() as f64 * LINE;
    let set = |(i, line): (usize, String)| {
        let y = top + PAD_Y + LINE * (i as f64 + 0.5);
        text(middle, y, line, 11.0, 400.0, MUTED)
            .in_line(Some(LINE))
            .part("compartment")
    };
    (lines.into_iter().enumerate().map(set).collect(), height)
}

fn number(value: &Value, key: &str) -> Option<f64> {
    value.get(key).and_then(Value::as_f64)
}

/// A colour of a drawing: the theme's text where it says `currentColor`.
fn drawn_colour(colour: Option<&Value>) -> Paint {
    match colour.map(value_string).as_deref() {
        None | Some("none") => Paint::None,
        Some("currentColor") => token("foreground"),
        Some(colour) => Paint::Colour(colour.to_string()),
    }
}

/// `drawnDash`: how a stroke of a drawing is dashed.
fn drawn_dash(part: &Value) -> Option<String> {
    let width = number(part, "strokeWidth").unwrap_or(1.0);
    let half = js_max(1.0, width / 2.0);
    let (on, off) = match part.get("dash").and_then(Value::as_str) {
        Some("dashed") => (8.0 * half, 6.0 * half),
        Some("dotted") => (half, 4.0 * js_max(1.0, width)),
        _ => return None,
    };
    Some(format!("{} {}", number_string(on), number_string(off)))
}

/// `drawnLook`: how a figure of a drawing is painted.
fn drawn_look(item: Item, part: &Value) -> Item {
    let mut item = item
        .fill(drawn_colour(part.get("fill")))
        .stroke(drawn_colour(part.get("stroke")))
        .stroke_width(number(part, "strokeWidth").unwrap_or(1.0));
    item.dash = drawn_dash(part);
    item.opacity = number(part, "opacity");
    item
}

/// The figure or the lines of text one part of a drawing is.
fn figure(part: &Value, drawing: &Drawing) -> Vec<Item> {
    let number = |key: &str| number(part, key).unwrap_or(0.0);
    let said = |key: &str| part.get(key).map(value_string).unwrap_or_default();
    match part.get("type").and_then(Value::as_str) {
        Some("path") => vec![
            drawn_look(Item::path(said("d")), part)
                .cap_round()
                .join_round(),
        ],
        Some("ellipse") => {
            let (cx, cy, rx, ry) = (number("cx"), number("cy"), number("rx"), number("ry"));
            let (left, right, middle) = (n(cx - rx), n(cx + rx), n(cy));
            let (rx, ry) = (n(rx), n(ry));
            let round = format!(
                "M{left} {middle}A{rx} {ry} 0 1 0 {right} {middle}A{rx} {ry} 0 1 0 {left} {middle}Z"
            );
            vec![drawn_look(Item::path(round), part)]
        }
        Some("image") => {
            let (x, y) = (number("x"), number("y"));
            let mut image = Item::image("", x, y, number("width"), number("height"));
            image.href = Some(said("href"));
            image.opacity = part.get("opacity").and_then(Value::as_f64);
            vec![image]
        }
        _ => {
            let (width, size) = (number("width"), number("size"));
            // Lined up as drawn in its width.
            let (x, anchor) = match part.get("align").and_then(Value::as_str) {
                Some("center") => (number("x") + width / 2.0, "middle"),
                Some("right") => (number("x") + width, "end"),
                _ => (number("x"), "start"),
            };
            let current = Value::from("currentColor");
            let colour = part.get("colour").unwrap_or(&current);
            said("text")
                .split('\n')
                .enumerate()
                .filter(|(_, line)| !line.is_empty())
                .map(|(row, line)| {
                    let y = number("y") + size + size * 1.25 * row as f64;
                    let font = Font {
                        family: None,
                        size,
                        weight: None,
                    };
                    let mut item = Item::raw_text(x, y, line, font)
                        .part("text")
                        .anchor(anchor)
                        .fill(drawn_colour(Some(colour)));
                    // Measured at 11 px and as much wider: a width grows with its font.
                    item.width = Some((drawing.width(line, Role::Description) / 11.0) * size);
                    item.opacity = part.get("opacity").and_then(Value::as_f64);
                    item
                })
                .collect()
        }
    }
}

/// `keptAsDrawn`: a card kept as drawn (J181): the figures of its drawing fitted into it, outlined
/// red and dashed, and its type; no name, which is only read out.
pub(crate) fn kept_as_drawn(card: &SceneCard, svg: &Value, drawing: &Drawing) -> Item {
    let size = |key: &str| number(svg, key).unwrap_or(0.0);
    let (width, height) = (size("width"), size("height"));
    let fitted = js_min(card.width / width, card.height / height);
    // A drawing may be as thin as a line: then it is as large as it is.
    let scale = if fitted.is_finite() && fitted > 0.0 {
        fitted
    } else {
        1.0
    };
    let parts = svg.get("parts").and_then(Value::as_array);
    let figures = parts
        .into_iter()
        .flatten()
        .flat_map(|part| figure(part, drawing))
        .collect();
    let mut fitted = Item::group(figures).data("drawn", "").at(
        card.x + (card.width - width * scale) / 2.0,
        card.y + (card.height - height * scale) / 2.0,
    );
    fitted.scale = Some(scale);
    let mut items = vec![
        Item::rect(
            card.x - 3.0,
            card.y - 3.0,
            card.width + 6.0,
            card.height + 6.0,
        )
        .r(9.0)
        .fill(Paint::None)
        // The red a card kept as drawn is outlined in until it is converted (`KEPT`).
        .stroke(Paint::Colour("#dc2626".into()))
        .stroke_width(2.0)
        .dash("6 4"),
        fitted,
    ];
    let kind = match drawing.far() {
        Some(_) => String::new(),
        None => card_type(&card.data),
    };
    if !kind.is_empty() {
        items.push(
            text_cut(
                card.x + card.width / 2.0,
                card.y + card.height - 6.25,
                drawing.cut(&kind, card.width, Role::Type),
                10.0,
                400.0,
                MUTED,
            )
            .in_line(Some(12.5))
            .part("type")
            .mono(),
        );
    }
    Item::group(items)
}

/// `inkOnPaper`: paper is light in every theme: on a note and on a card filled with a colour, the
/// texts with their lists' dots and the figure of a person are in the note's ink.
pub(crate) fn ink_on_paper(card: &SceneCard, items: &mut [Item]) {
    if card.data.fill.is_none() && card.data.shape.as_deref() != Some("stickyNote") {
        return;
    }
    fn ink(paint: &mut Option<Paint>) {
        if let Some(Paint::Token(name)) = paint
            && matches!(name.as_ref(), "card-foreground" | "muted-foreground")
        {
            *paint = Some(token("note-ink"));
        }
    }
    /// The dots of a text's lists and the boxes of its tasks are in its ink too.
    fn walk(items: &mut [Item], all: bool) {
        for item in items {
            let all = all || (item.kind == "group" && item.part == Some("text"));
            if all || item.kind == "text" {
                ink(&mut item.fill);
            }
            if all || item.part == Some("figure") {
                ink(&mut item.stroke);
            }
            if let Some(inner) = item.items.as_mut()
                && (all || item.part != Some("figure") || item.stroke.is_none())
            {
                walk(inner, all);
            }
        }
    }
    walk(items, false);
}
