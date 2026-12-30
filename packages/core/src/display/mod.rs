//! How a view is drawn (#116, slice 6; #113 is the reference's): the display list of the picture
//! of a scene, as apps/web's `displayListOf` (`scene/drawing.ts`) gives it. Nothing in it is a
//! platform's own: a few kinds of item with their fill and stroke, text already laid out (each run
//! one line at its place), colours by name, pictures by name. The web draws it as SVG, the iPad
//! with Core Graphics.
//!
//! Text is measured with the measure passed in, a width of a text in a role of `crate::text`
//! (drawing.ts measures in CSS fonts: `FONT` names which role each is, `crate::text::roles`), and
//! cut and broken by text.ts's rules, between grapheme clusters (`text.rs`); only the icons the reader has pictures of are
//! drawn. The parts: `cards.rs` the cards, `lines.rs` the connectors and frames, `key.rs` the key,
//! `parts.rs` what a sequence and a timing diagram add, `notation.rs` what UML and SysML say on a
//! card, `markdown.rs` a card's text as plain lines, the export's; a live picture has it as it is
//! written (`crate::text::blocks`).

pub(crate) mod answer;
pub mod cards;
pub mod changes;
pub(crate) mod far_card;
pub(crate) mod far_places;
#[cfg(feature = "full")]
mod far_rooms;
pub(crate) mod far_view;
pub(crate) mod frame_names;
pub mod held;
pub mod hit;
pub mod kept;
pub mod key;
pub mod levels;
pub mod lines;
pub(crate) mod live_signs;
pub mod markdown;
pub(crate) mod names;
pub mod notation;
pub(crate) mod part;
pub mod parts;
pub mod picture;
pub mod signs;
pub mod text;

pub(crate) use markdown::plain_lines;

use std::borrow::Cow;
use std::collections::HashSet;

use indexmap::IndexMap;
use serde::Serialize;
use serde::ser::{SerializeMap, Serializer};

use crate::js::{number_string, round};
use crate::model::Point;
use crate::scene::Scene;
use crate::scene::geometry::{js_max, js_min};
use crate::text::blocks::baseline;
use crate::text::roles::Role;

/// The width of a text in a role, in pixels: the platform's, until the core lays text out itself.
pub type Measure<'a> = &'a dyn Fn(&str, Role) -> f64;

/// What a picture is drawn with besides its scene (`DrawingOptions`), and what drawing it found.
pub struct Drawing<'a> {
    pub measure: Measure<'a>,
    /// The icons the picture may draw, by name: those its reader has pictures of.
    pub icons: &'a HashSet<String>,
    /// For a live canvas (`picture.rs`) instead of the export: with the signs only the canvas has
    /// (`live_signs.rs`), a card's text as it is written (`crate::text::blocks`), and an icon's
    /// title by its name.
    pub(crate) live: Option<Live<'a>>,
}

/// What only a live picture is drawn with (`LiveOptions`).
#[derive(Clone, Copy)]
pub struct Live<'a> {
    /// The title of an icon by its name, as the icon library has it.
    pub icon_title: &'a dyn Fn(&str) -> String,
    /// How wide an icon's picture is for its height; a square is 1.
    pub icon_ratio: &'a dyn Fn(&str) -> f64,
    /// A UML node drawn as a card: its look says what it is, not a sign of its kind before its type.
    pub(crate) kindless: bool,
    /// Far out: how large what is read is drawn there (`levels.rs`, `far_card.rs`).
    pub(crate) far: Option<&'a levels::Far>,
}

impl<'a> Drawing<'a> {
    pub fn new(measure: Measure<'a>, icons: &'a HashSet<String>) -> Self {
        Drawing {
            measure,
            icons,
            live: None,
        }
    }

    /// What a live canvas is painted with: also what it knows of icons.
    pub fn live(measure: Measure<'a>, icons: &'a HashSet<String>, live: Live<'a>) -> Self {
        Drawing {
            live: Some(live),
            ..Drawing::new(measure, icons)
        }
    }

    /// The width of a text in a role.
    pub(crate) fn width(&self, text: &str, role: Role) -> f64 {
        (self.measure)(text, role)
    }

    /// `lineOf`: the height of a line of the page, for `Item::in_line`: a live picture's letters
    /// stand as the page has them, the export's in the middle.
    pub(crate) fn line(&self, height: f64) -> Option<f64> {
        self.live.map(|_| height)
    }

    /// How large what is read is drawn, where that is far out.
    pub(crate) fn far(&self) -> Option<&'a levels::Far> {
        self.live?.far
    }

    /// Whether the reader has a picture of an icon.
    pub(crate) fn has_icon(&self, name: &str) -> bool {
        self.icons.contains(name)
    }
}

/// A colour (`Paint`): of the theme by its token, a line's or a card's colour by its name, one a
/// workspace gives as it is, or none.
#[derive(Clone, Debug, PartialEq)]
pub enum Paint {
    Token(Cow<'static, str>),
    Line(String),
    Fill(String),
    Colour(String),
    None,
}

impl Serialize for Paint {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let (key, value) = match self {
            Paint::None => return serializer.serialize_str("none"),
            Paint::Token(token) => ("token", token.as_ref()),
            Paint::Line(colour) => ("line", colour.as_str()),
            Paint::Fill(colour) => ("fill", colour.as_str()),
            Paint::Colour(colour) => ("colour", colour.as_str()),
        };
        let mut map = serializer.serialize_map(Some(1))?;
        map.serialize_entry(key, value)?;
        map.end()
    }
}

/// A colour of the theme.
pub(crate) const fn token(name: &'static str) -> Paint {
    Paint::Token(Cow::Borrowed(name))
}

/// The colour of a kind of element, `kind-container`.
pub(crate) fn kind_token(kind: &str) -> Paint {
    Paint::Token(Cow::Owned(format!("kind-{kind}")))
}

/// The muted colour of the theme (`MUTED`).
pub(crate) const MUTED: Paint = token("muted-foreground");

/// An arrowhead at the end of a path, in its stroke's units.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Arrowhead {
    pub head: &'static str,
    pub paint: Paint,
}

/// A font as an item says it: its family, its size, its weight; unsaid, the reader's own.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Font {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub family: Option<&'static str>,
    pub size: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub weight: Option<f64>,
}

/// A link in a run of text (`RunLink`): its characters as JavaScript counts them, and where they
/// stand from the run's left end.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RunLink {
    pub href: String,
    pub from: usize,
    pub to: usize,
    pub x: f64,
    pub width: f64,
}

/// What an icon stands on in a dark theme, white, as many are drawn for a light page (`Tile`): the
/// room it keeps around it, its corners.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Tile {
    pub pad: f64,
    pub r: f64,
}

/// An item of the display list (`DisplayItem`): its type, what that type has, how it is painted
/// (`Look`) and what it is (`data`). Only the fields an item says are written.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    #[serde(rename = "type")]
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
    /// A rectangle's corners' radius, a circle's radius.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub r: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cx: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cy: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x1: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y1: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x2: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y2: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub d: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<Point>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<Arrowhead>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font: Option<Font>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anchor: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub middle: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    /// Crossed out: only in a live picture, as the text of a card there is.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub struck: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letter_spacing: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keep_spaces: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke_under: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<Item>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill: Option<Paint>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke: Option<Paint>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cap: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub join: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<IndexMap<String, String>>,
    /// Which part of its piece it is (`Part`): only a live picture says it, as what follows.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub part: Option<&'static str>,
    /// What of a group alone is seen, in its own coordinates: a card's text is cut off so.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clip: Option<picture::Area>,
    /// What of a group is not drawn: a text's pictures.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unported: Option<&'static str>,
    /// What a text says in full, where it is cut short.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub full: Option<String>,
    /// The room a text was cut to (`Cut::room`), for a live picture to start it at its left end
    /// (`Pieces::measure`): not said.
    #[serde(skip)]
    pub room: Option<f64>,
    /// The links of a text's Markdown.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub links: Option<Vec<RunLink>>,
    /// What an icon stands on in a dark theme (`Tile`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tile: Option<Tile>,
    /// The `data:` address of a picture a card kept as drawn holds.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub href: Option<String>,
}

impl Item {
    pub(crate) fn rect(x: f64, y: f64, width: f64, height: f64) -> Item {
        Item {
            kind: "rect",
            x: Some(x),
            y: Some(y),
            width: Some(width),
            height: Some(height),
            ..Item::default()
        }
    }

    pub(crate) fn circle(cx: f64, cy: f64, r: f64) -> Item {
        Item {
            kind: "circle",
            cx: Some(cx),
            cy: Some(cy),
            r: Some(r),
            ..Item::default()
        }
    }

    pub(crate) fn line(x1: f64, y1: f64, x2: f64, y2: f64) -> Item {
        Item {
            kind: "line",
            x1: Some(x1),
            y1: Some(y1),
            x2: Some(x2),
            y2: Some(y2),
            ..Item::default()
        }
    }

    pub(crate) fn path(d: impl Into<String>) -> Item {
        Item {
            kind: "path",
            d: Some(d.into()),
            ..Item::default()
        }
    }

    pub(crate) fn image(icon: &str, x: f64, y: f64, width: f64, height: f64) -> Item {
        Item {
            kind: "image",
            icon: Some(icon.to_string()),
            x: Some(x),
            y: Some(y),
            width: Some(width),
            height: Some(height),
            ..Item::default()
        }
    }

    pub(crate) fn shape(name: String, x: f64, y: f64, scale: f64) -> Item {
        Item {
            kind: "shape",
            name: Some(name),
            at: Some(Point { x, y }),
            scale: Some(scale),
            ..Item::default()
        }
    }

    pub(crate) fn group(items: Vec<Item>) -> Item {
        Item {
            kind: "group",
            items: Some(items),
            ..Item::default()
        }
    }

    /// A text item as it is: its place, its text and font, nothing else said.
    pub(crate) fn raw_text(x: f64, y: f64, text: impl Into<String>, font: Font) -> Item {
        Item {
            kind: "text",
            x: Some(x),
            y: Some(y),
            text: Some(text.into()),
            font: Some(font),
            ..Item::default()
        }
    }

    pub(crate) fn r(mut self, r: f64) -> Item {
        self.r = Some(r);
        self
    }

    pub(crate) fn fill(mut self, paint: Paint) -> Item {
        self.fill = Some(paint);
        self
    }

    pub(crate) fn fill_opacity(mut self, opacity: f64) -> Item {
        self.fill_opacity = Some(opacity);
        self
    }

    pub(crate) fn stroke(mut self, paint: Paint) -> Item {
        self.stroke = Some(paint);
        self
    }

    pub(crate) fn stroke_opacity(mut self, opacity: f64) -> Item {
        self.stroke_opacity = Some(opacity);
        self
    }

    pub(crate) fn stroke_width(mut self, width: f64) -> Item {
        self.stroke_width = Some(width);
        self
    }

    pub(crate) fn dash(mut self, dash: impl Into<String>) -> Item {
        self.dash = Some(dash.into());
        self
    }

    pub(crate) fn cap_round(mut self) -> Item {
        self.cap = Some("round");
        self
    }

    pub(crate) fn join_round(mut self) -> Item {
        self.join = Some("round");
        self
    }

    pub(crate) fn opacity(mut self, opacity: f64) -> Item {
        self.opacity = Some(opacity);
        self
    }

    pub(crate) fn at(mut self, x: f64, y: f64) -> Item {
        self.at = Some(Point { x, y });
        self
    }

    pub(crate) fn title(mut self, title: String) -> Item {
        self.title = Some(title);
        self
    }

    pub(crate) fn end(mut self, head: &'static str, paint: Paint) -> Item {
        self.end = Some(Arrowhead { head, paint });
        self
    }

    pub(crate) fn data(mut self, key: &str, value: impl Into<String>) -> Item {
        self.data
            .get_or_insert_with(IndexMap::new)
            .insert(key.to_string(), value.into());
        self
    }

    pub(crate) fn anchor(mut self, anchor: &'static str) -> Item {
        self.anchor = Some(anchor);
        self
    }

    pub(crate) fn middle(mut self) -> Item {
        self.middle = Some(true);
        self
    }

    /// In a line of the page as tall as this, whose middle its `y` was: its letters stand where a
    /// browser sets them in it, which is not its very middle.
    pub(crate) fn in_line(mut self, line: Option<f64>) -> Item {
        if let (Some(line), Some(y), Some(font)) = (line, self.y, &self.font) {
            self.y = Some(y - line / 2.0 + baseline(font.size, line));
            self.middle = None;
        }
        self
    }

    /// Slanted, where `italic` is true; nothing said otherwise.
    pub(crate) fn italic(mut self, italic: bool) -> Item {
        if italic {
            self.italic = Some(true);
        }
        self
    }

    /// Underlined, where `underline` is true; nothing said otherwise.
    pub(crate) fn underline(mut self, underline: bool) -> Item {
        if underline {
            self.underline = Some(true);
        }
        self
    }

    pub(crate) fn part(mut self, part: &'static str) -> Item {
        self.part = Some(part);
        self
    }

    pub(crate) fn full(mut self, full: Option<String>) -> Item {
        self.full = full;
        self
    }

    pub(crate) fn links(mut self, links: Vec<RunLink>) -> Item {
        self.links = (!links.is_empty()).then_some(links);
        self
    }

    /// In the monospaced font.
    pub(crate) fn mono(mut self) -> Item {
        if let Some(font) = self.font.as_mut() {
            font.family = Some("mono");
        }
        self
    }
}

/// `text`: one line of text, its middle at `y`, centred unless said otherwise, in the sans font.
pub(crate) fn text(
    x: f64,
    y: f64,
    said: impl Into<String>,
    size: f64,
    weight: f64,
    fill: Paint,
) -> Item {
    Item::raw_text(
        x,
        y,
        said,
        Font {
            family: Some("sans"),
            size,
            weight: Some(weight),
        },
    )
    .fill(fill)
    .anchor("middle")
    .middle()
}

/// `text` of what is left of a text in its room, with all it says.
pub(crate) fn text_cut(
    x: f64,
    y: f64,
    cut: text::Cut,
    size: f64,
    weight: f64,
    fill: Paint,
) -> Item {
    let mut item = text(x, y, cut.text, size, weight, fill).full(cut.full);
    item.room = cut.room;
    item
}

/// `n`: a number rounded to hundredths, as JavaScript prints it.
pub(crate) fn n(value: f64) -> String {
    number_string(round(value * 100.0) / 100.0)
}

/// `Math.round(n * 10) / 10`.
pub(crate) fn tenth(value: f64) -> f64 {
    round(value * 10.0) / 10.0
}

/// `asExported`: items as the export says them, without what only a live picture says.
fn as_exported(items: &mut [Item]) {
    for item in items {
        item.part = None;
        item.full = None;
        if let Some(inner) = item.items.as_mut() {
            as_exported(inner);
        }
    }
}

/// A picture (`DisplayList`): its size, title, who its custom icons are by, the arrowheads its
/// lines may end in, its items from back to front.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DisplayList {
    pub width: f64,
    pub height: f64,
    pub title: String,
    pub credits: Vec<String>,
    pub arrowheads: Vec<Arrowhead>,
    pub items: Vec<Item>,
}

/// What the drawing takes of the plane (`Bounds`), grown as JavaScript's `Math.min` and `Math.max` do.
pub(crate) struct Bounds {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

impl Bounds {
    /// Bounds that hold nothing yet.
    pub(crate) fn nothing() -> Bounds {
        Bounds {
            left: f64::INFINITY,
            top: f64::INFINITY,
            right: f64::NEG_INFINITY,
            bottom: f64::NEG_INFINITY,
        }
    }

    pub(crate) fn grow(&mut self, x: f64, y: f64, width: f64, height: f64) {
        self.left = js_min(self.left, x);
        self.top = js_min(self.top, y);
        self.right = js_max(self.right, x + width);
        self.bottom = js_max(self.bottom, y + height);
    }
}

/// Room around the drawing, and between the title, the diagram and the key.
const MARGIN: f64 = 32.0;
const TITLE_HEIGHT: f64 = 20.0;
const GAP: f64 = 24.0;
/// Where the diagram begins under its title.
const DIAGRAM_TOP: f64 = MARGIN + TITLE_HEIGHT + GAP;

/// The note of what is left off this view (J94).
const NOTE_PAD_X: f64 = 12.0;
const NOTE_HEIGHT: f64 = 32.0;

/// How a lifeline is dashed (J97).
pub(crate) const LIFELINE_DASHES: &str = "6 5";

/// `lifelineItem`: a sequence diagram's lifeline (J97), dashed, down from its card.
fn lifeline_item(x: f64, top: f64, bottom: f64) -> Item {
    Item::path(format!("M{} {}V{}", n(x), n(top), n(bottom)))
        .data("lifeline", "")
        .fill(Paint::None)
        .stroke(MUTED)
        .stroke_opacity(0.7)
        .stroke_width(1.5)
        .dash(LIFELINE_DASHES)
}

/// `tetherItems`: the line from a sticky note to what it is stuck on, with its dot.
fn tether_items(from: Point, to: Point) -> [Item; 2] {
    [
        Item::path(format!(
            "M{} {}L{} {}",
            n(from.x),
            n(from.y),
            n(to.x),
            n(to.y)
        ))
        .data("tether", "")
        .fill(Paint::None)
        .stroke(token("note-pin"))
        .stroke_width(1.5)
        .dash("4 4"),
        Item::circle(to.x, to.y, 3.5).fill(token("note-pin")),
    ]
}

/// `creditsOf`: whose the custom icons of the drawing are, and under what licence (#104): one line each.
fn credits_of(scene: &Scene, drawing: &Drawing) -> Vec<String> {
    let Some(custom) = &scene.custom_icons else {
        return Vec::new();
    };
    let mut named: Vec<(&String, &String)> = drawing
        .icons
        .iter()
        .filter_map(|name| Some((name, &custom.get(name)?.credit)))
        .collect();
    crate::js::sort_by(&mut named, |(a, _), (b, _)| crate::js::utf16_cmp(a, b));
    named
        .into_iter()
        .map(|(name, credit)| format!("{name}: {credit}"))
        .collect()
}

/// `boundsOf`: how far all of a diagram reaches, in the coordinates its cards stand in.
pub(crate) fn bounds_of(scene: &Scene, drawing: &Drawing) -> Bounds {
    let mut bounds = Bounds::nothing();
    for c in &scene.cards {
        cards::grow_by_card(&mut bounds, c, drawing);
    }
    for c in &scene.connectors {
        lines::grow_by_connector(&mut bounds, c, drawing);
    }
    if let Some(b) = &scene.boundary {
        bounds.grow(b.x, b.y, b.width, b.height);
    }
    if let Some(e) = &scene.enclosing {
        bounds.grow(e.x, e.y, e.width, e.height);
    }
    for l in scene.lifelines.iter().flatten() {
        bounds.grow(l.x, l.top, 0.0, l.bottom - l.top);
    }
    if let Some(interaction) = &scene.interaction {
        for b in parts::interaction_boxes(interaction) {
            bounds.grow(b.x, b.y, b.width, b.height);
        }
    }
    if let Some(timing) = &scene.timing {
        for b in parts::timing_boxes(&timing.bands, &timing.constraints, &timing.axis) {
            bounds.grow(b.x, b.y, b.width, b.height);
        }
    }
    for g in &scene.groups {
        bounds.grow(g.x, g.y, g.width, g.height);
    }
    if bounds.left == f64::INFINITY {
        bounds = Bounds {
            left: 0.0,
            top: 0.0,
            right: 0.0,
            bottom: 0.0,
        };
    }
    for c in &scene.cards {
        if c.data.perspective.is_some() {
            bounds.grow(c.x, c.y + c.height + 12.0, 0.0, 0.0);
        }
    }
    bounds
}

/// `cornerOf`: where the corner of a whole picture lies in the coordinates the cards stand in: its title and its
/// margin are before the diagram.
pub(crate) fn corner_of(bounds: &Bounds) -> Point {
    Point {
        x: bounds.left - MARGIN,
        y: bounds.top - DIAGRAM_TOP,
    }
}

/// `diagramItems`: what a diagram is drawn of, without its title, its key and its note, where the scene has it.
fn diagram_items(scene: &Scene, drawing: &Drawing) -> Vec<Item> {
    // A UML sequence diagram (J107): its fragments under its lifelines, its activations over them.
    let (under, over) = match &scene.interaction {
        Some(interaction) => parts::interaction_items(interaction, drawing),
        None => (Vec::new(), Vec::new()),
    };
    let mut diagram: Vec<Item> = Vec::new();
    if let Some(enclosing) = &scene.enclosing {
        diagram.push(lines::enclosing_frame(enclosing, drawing));
    }
    if let Some(boundary) = &scene.boundary {
        diagram.extend(lines::boundary(
            boundary,
            drawing,
            Some(frame_names::AS_NEAR),
        ));
    }
    // The frames of groups under the connectors and the cards, as on the canvas.
    for g in &scene.groups {
        diagram.push(lines::group_frame(g, drawing, None));
    }
    diagram.extend(under);
    // A UML timing diagram (J115): its bands, constraints and axis under its messages.
    if let Some(timing) = &scene.timing {
        diagram.extend(parts::timing_items(timing, false));
    }
    // A sequence diagram's lifelines under its arrows (J97).
    for l in scene.lifelines.iter().flatten() {
        diagram.push(lifeline_item(l.x, l.top, l.bottom));
    }
    diagram.extend(over);
    // Connectors under the cards, their labels over the lines, as on the canvas.
    for c in &scene.connectors {
        diagram.extend(lines::connector(c, drawing, 1.0));
    }
    for t in &scene.tethers {
        diagram.extend(tether_items(t.from, t.to));
    }
    for c in &scene.cards {
        diagram.extend(cards::card_items(c, drawing));
    }
    diagram
}

/// An `area` of a diagram alone (`displayListOf` with one), in the coordinates its cards stand in.
pub(crate) fn display_area_of(scene: &Scene, drawing: &Drawing, area: &part::Area) -> DisplayList {
    let (width, height) = (area.width, area.height);
    let mut items = vec![
        Item::rect(0.0, 0.0, width, height).fill(token("canvas")),
        Item::group(diagram_items(scene, drawing)).at(0.0 - area.x, 0.0 - area.y),
    ];
    as_exported(&mut items);
    DisplayList {
        width,
        height,
        title: scene.title.clone(),
        credits: credits_of(scene, drawing),
        arrowheads: lines::arrowheads_of(scene),
        items,
    }
}

/// `displayListOf`: how a scene is drawn, the picture of a view as the export draws it. Its width
/// and height are whole pixels. "Not ported" where a text is cut inside a surrogate pair.
pub fn display_list_of(scene: &Scene, drawing: &Drawing) -> DisplayList {
    let bounds = bounds_of(scene, drawing);
    let key = key::key_size(scene, drawing);
    let diagram_width = bounds.right - bounds.left;
    let diagram_height = bounds.bottom - bounds.top;
    let title_width = drawing.width(&scene.title, Role::Title);
    // The note of what is left off this view (J94) stands under the diagram, over the key.
    let note = scene
        .left_off
        .as_ref()
        .filter(|names| !names.is_empty())
        .map(|names| format!("Left off this view: {}", names.join(", ")));
    let note_width = note.as_ref().map_or(0.0, |note| {
        (drawing.width(note, Role::Small) + 2.0 * NOTE_PAD_X).ceil()
    });
    let key_width = key.as_ref().map_or(0.0, |key| key.width);
    let widest = [diagram_width, title_width, key_width, note_width]
        .into_iter()
        .fold(f64::NEG_INFINITY, js_max);
    let width = (widest + 2.0 * MARGIN).ceil();
    let note_top = DIAGRAM_TOP + diagram_height + GAP;
    let key_top = if note.is_none() {
        note_top
    } else {
        note_top + NOTE_HEIGHT + GAP / 2.0
    };
    let height = (match (&key, &note) {
        (Some(key), _) => key_top + key.height + MARGIN,
        (None, Some(_)) => key_top - GAP / 2.0 + MARGIN,
        (None, None) => DIAGRAM_TOP + diagram_height + MARGIN,
    })
    .ceil();

    let mut items = vec![
        Item::rect(0.0, 0.0, width, height).fill(token("canvas")),
        text(
            MARGIN,
            MARGIN + TITLE_HEIGHT / 2.0,
            scene.title.clone(),
            16.0,
            600.0,
            token("foreground"),
        )
        .anchor("start"),
        Item::group(diagram_items(scene, drawing))
            .at(MARGIN - bounds.left, DIAGRAM_TOP - bounds.top),
    ];
    if let Some(note) = note {
        items.push(
            Item::group(vec![
                Item::rect(
                    MARGIN + 0.5,
                    note_top + 0.5,
                    note_width - 1.0,
                    NOTE_HEIGHT - 1.0,
                )
                .r(14.0)
                .fill(token("popover"))
                .stroke(token("border"))
                .dash("4 3"),
                text(
                    MARGIN + NOTE_PAD_X,
                    note_top + NOTE_HEIGHT / 2.0,
                    note,
                    12.0,
                    400.0,
                    MUTED,
                )
                .anchor("start"),
            ])
            .data("left-off", ""),
        );
    }
    if let Some(key) = &key {
        items.push(key::key_box(key, MARGIN, key_top, drawing));
    }
    as_exported(&mut items);
    DisplayList {
        width,
        height,
        title: scene.title.clone(),
        credits: credits_of(scene, drawing),
        arrowheads: lines::arrowheads_of(scene),
        items,
    }
}
