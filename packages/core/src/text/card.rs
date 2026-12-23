//! The room a card's text needs (`cardRoom` of apps/web's `canvas/cardRoom.ts`), worked out with
//! the core's fonts instead of a probe in the page. Each kind of card is laid out as its probe lays
//! it out, with the classes of the card (main.css), then the height rounded to whole pixels as
//! `offsetHeight` is, with the probe's air under it, up to the grid's 20 px steps, at least a card's
//! 120 and at most 480; always 220 wide.
//!
//! - A card as any: inside its border (1 px) and padding (16 px above, 12 beside, 8 below; more
//!   where a shape's outline comes in), its name (600 15 px, lines of 18.75 px: `leading-tight`)
//!   over its text (Markdown, `blocks`), 4 px apart, then its kind on a line of 12.5 px; 6 px of air.
//! - A code element: its kind in guillemets on top (8 px over a line of 12.5), its name in a row
//!   beside its badge (18 px) and the language's icon (3 px over, 8 under, a rule; the name breaks
//!   anywhere), its members in Geist Mono at 10.5 px (6 px of padding over and under); 2 px of air.
//! - A UML classifier or object: its keywords (7 px over a line of 12.6), its name (8 px over, 1
//!   after keywords, 6 under; a code element's beside its badge), a compartment per list of
//!   features (a rule, 3 px of padding over and under rows of 16 px, 9 px at least), its text under
//!   a rule (6 px of padding), its kind (2 px over, 4 under); 2 px of air.
//! - A SysML element: as a classifier, an actor's stick figure (36 px) over its keyword, each
//!   compartment saying its name on a line of 14 px; a case with a subject inside its frame (22 px
//!   over, 8 beside and under, a border).
//! - A table: its name (9 px over, 8 under, a rule), a row of 20 px per column with a name (or a
//!   line that says there are none), its text under a rule, its kind; no air.
//!
//! A row of a compartment, a table's column, keywords and the kind do not break (`nowrap`): as
//! high whatever they say, nothing when they say nothing.
//!
//! `card_room` lays a card out at the usual width for the room its text needs; `card_fits` at any size,
//! with the room its outline keeps there, and asks as the page does whether all of it shows: no word
//! of the name, no kind, nothing else that does not break wider than the card, by more than a pixel
//! (`Reach`), and the card as tall as its text. A name is not cut at two lines: the card's classes
//! say so (`line-clamp-2`), but `block` after it wins, in the page and here.
//!
//! What the core does not lay out yet answers why (`unported`): Markdown the core does not read as
//! markdown-it does or lays out otherwise (`blocks`), and text the browsers break by rules the
//! core does not follow (ideographs, emoji, Thai, a soft hyphen, spaces of a width of their own).

use serde::Deserialize;
use serde_json::Value;

use super::blocks::{self, CARD_TEXT, CODE_TEXT, PART_TEXT, Reach, TextLook, run_width};
use super::flow::{Run, Why, breaks_otherwise, cut, laid, up};
use super::measure::Measure;
use super::roles::Role;
use crate::boxes::{CARD, STICKY_NOTE};
use crate::model::Size;
use crate::scene::cards::CardData;

/// A card grows with its text up to this height (`MAX_CARD_HEIGHT`).
pub const MAX_CARD_HEIGHT: f64 = 480.0;
/// Card heights are whole steps of the grid.
const STEP: f64 = 20.0;
const NAME_LINE: f64 = 18.75;
const TYPE_LINE: f64 = 12.5;
const GAP: f64 = 4.0;
const BORDER: f64 = 1.0;
const AIR: f64 = 6.0;
/// The air under a code element, a classifier and a SysML element.
const AIR_CLASSIFIER: f64 = 2.0;
/// Keywords' line: 1.2 of 10.5 px, in a browser's units of 1/64 px.
const KEYWORDS_LINE: f64 = 806.0 / 64.0;
const KEYWORDS_TOP: f64 = 7.0;
/// A row of a compartment, and a SysML compartment's name.
const ROW: f64 = 16.0;
const COMPARTMENT_NAME: f64 = 14.0;
/// A compartment's rule and its padding over and under its rows; its least height.
const COMPARTMENT_PAD: f64 = 3.0;
const COMPARTMENT_LEAST: f64 = 9.0;
/// The padding of a SysML compartment beside its rows.
const COMPARTMENT_PAD_X: f64 = 16.0;
/// The padding of a card's text under its compartments or rows, over and under it and beside it.
const TEXT_PAD_Y: f64 = 6.0;
const TEXT_PAD_X: f64 = 12.0;
/// The padding of the kind's line under a classifier's or a table's parts.
const TYPE_TOP: f64 = 2.0;
const TYPE_BOTTOM: f64 = 4.0;
/// A code element's badge, and the gap beside it in the name's row.
const BADGE: f64 = 18.0;
const BADGE_GAP: f64 = 6.0;
/// How far an icon after the first stands over the one before (`.card-icon + .card-icon`).
const ICON_OVERLAP: f64 = 8.0;
/// A table's row per column, and the line that says it has none (11 px, lines of 1.5).
const TABLE_ROW: f64 = 20.0;
/// Where a column's name stands in the probe: the room of its key's sign.
const COLUMN_LEFT: f64 = 6.0;
const COLUMN_KEY: f64 = 20.0;
const NO_COLUMNS: &str = "No columns yet: double-click to add them";
const NO_COLUMNS_PAD: f64 = 10.0;
const NO_COLUMNS_LINE: f64 = 16.5;
/// The most a bar takes that scrolls a block of code (Windows and Linux; a Mac's lies over it).
const SCROLL_BAR: f64 = 17.0;
const OTHERWISE: Why = "a text the browsers break by rules the core does not follow";
/// An actor's stick figure over its keyword (`STICK_FIGURE.height + 4`).
const STICK_FIGURE: f64 = 36.0;
/// The frame of a case with a subject (`.has-subject`): over the case, beside and under it.
const SUBJECT_HEAD: f64 = 22.0;
const SUBJECT_PAD: f64 = 8.0;

/// A card's text, as `CardText` of cardRoom.ts.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardText {
    pub name: String,
    pub kind: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub technology: Option<String>,
    #[serde(default)]
    pub external: Option<bool>,
    /// How many icons stand beside the name.
    #[serde(default)]
    pub icons: u32,
    #[serde(default)]
    pub shape: Option<String>,
    #[serde(default)]
    pub columns: Option<Value>,
    #[serde(default)]
    pub uml: Option<Value>,
    #[serde(default)]
    pub sysml: Option<Value>,
}

/// A card that is a sign alone (`signSize`): a pseudostate, a final state, a control node.
fn sign_size(card: &CardText) -> Option<Size> {
    let uml = card.uml.as_ref();
    let shaped = card.shape.as_deref().is_some_and(|shape| !shape.is_empty());
    crate::uml::vertex_size(uml).or_else(|| {
        if shaped {
            None
        } else {
            crate::uml::control_node_size(uml).or_else(|| {
                if uml.is_some() {
                    None
                } else {
                    crate::sysml_data::node_size(card.sysml.as_ref())
                }
            })
        }
    })
}

/// Whether a text says nothing where it does not break: no line box at all.
fn blank(text: &str) -> bool {
    text.chars().all(|c| matches!(c, ' ' | '\t' | '\n'))
}

/// How many lines a text of one font takes at a width in the card (`flow::laid`).
#[cfg(test)]
pub(super) fn css_lines(
    measure: &Measure,
    role: Role,
    text: &str,
    width: f64,
    anywhere: bool,
) -> usize {
    let run = [Run::plain(text, role.font())];
    laid(&run_width(measure), &run, width, anywhere, usize::MAX, None)
        .expect("a role's font is measured, in the client's runs too")
}

/// What the scene's functions of a card read: its kind, technology, outline, UML and SysML.
fn data_of(card: &CardText) -> CardData {
    CardData {
        name: card.name.clone(),
        kind: card.kind.clone(),
        description: card.description.clone(),
        technology: card.technology.clone(),
        instances: None,
        inside: None,
        holds: None,
        external: card.external == Some(true),
        shape: card.shape.clone(),
        columns: None,
        uml: card.uml.clone(),
        sysml: card.sysml.clone(),
        opens: false,
        context: false,
        containers: None,
        parts: 0,
        icons: Vec::new(),
        stuck_on: None,
        port_side: None,
        inline_messages: None,
        fill: None,
        perspective: None,
        leavable: false,
        linked_from: None,
        svg: None,
        drawn_text: None,
    }
}

/// `cardType`: the kind's line, empty where the card has none.
fn kind_line(card: &CardText) -> String {
    crate::display::notation::card_type(&data_of(card))
}

/// The room a card's text needs: `CARD` for a card with no text but its name, taller for more.
/// `Err` says what the core does not lay out yet.
pub fn card_room(measure: &Measure, card: &CardText) -> Result<Size, Why> {
    let shape = card.shape.as_deref().filter(|shape| !shape.is_empty());
    if shape == Some("stickyNote") {
        return Ok(STICKY_NOTE);
    }
    if let Some(sign) = sign_size(card) {
        return Ok(sign);
    }
    let how = How::of(card);
    let description = card.description.as_deref().unwrap_or("");
    if matches!(how, How::Any | How::Code) && description.is_empty() {
        return Ok(CARD);
    }
    let laid = Laying {
        measure,
        card,
        size: CARD,
        most: MAX_CARD_HEIGHT,
        reach: None,
    };
    Ok(room_for(crate::js::round(laid.height(how)?) + how.air()))
}

/// Whether all of a card's text shows at a size (`cardFits`): no word wider than the card, neither
/// its name nor its kind cut short, and the card as tall as its text, or as tall as a card grows
/// for one (longer text scrolls). A note's text scrolls in it, and a sign has none.
pub fn card_fits(measure: &Measure, card: &CardText, size: Size) -> Result<bool, Why> {
    if card.shape.as_deref() == Some("stickyNote") || sign_size(card).is_some() {
        return Ok(true);
    }
    let how = How::of(card);
    let reach = Reach::default();
    let laid = Laying {
        measure,
        card,
        size,
        // A card as tall as any may be shows its text however long; it may still be too narrow.
        most: if size.height >= MAX_CARD_HEIGHT {
            f64::INFINITY
        } else {
            MAX_CARD_HEIGHT
        },
        reach: Some(&reach),
    };
    let kind = laid.kind_fits(how)?;
    let height = laid.height(how)?;
    let inside = crate::js::round(laid.outer(how) - 2.0 * BORDER);
    if !kind || crate::js::round(reach.right.get()) > inside + 1.0 {
        return Ok(false);
    }
    let tall =
        |bars: f64| size.height >= MAX_CARD_HEIGHT.min(crate::js::round(height + bars) + how.air());
    // A block of code wider than the card scrolls: a bar under it takes room where the browser
    // draws bars that do.
    match (tall(0.0), tall(reach.scrolled.get() as f64 * SCROLL_BAR)) {
        (false, _) => Ok(false),
        (_, true) => Ok(true),
        _ => Err(blocks::WIDE_CODE),
    }
}

/// `roomFor`: a card of the usual width that is `needed` px high at least, on the grid, within
/// the limits.
fn room_for(needed: f64) -> Size {
    let height = MAX_CARD_HEIGHT.min(CARD.height.max((needed / STEP).ceil() * STEP));
    if height == CARD.height {
        CARD
    } else {
        Size {
            width: CARD.width,
            height,
        }
    }
}

/// Which of cardRoom.ts's probes lays a card out (`probeFor`).
#[derive(Clone, Copy, PartialEq, Debug)]
enum How {
    Any,
    Table,
    Uml,
    Sysml,
    Code,
}

impl How {
    fn of(card: &CardText) -> How {
        let shape = card.shape.as_deref().filter(|shape| !shape.is_empty());
        let data = data_of(card);
        let metaclass = |data: &Option<Value>| {
            let named = data.as_ref().and_then(|data| data.get("metaclass"));
            named.and_then(Value::as_str).map(str::to_string)
        };
        if shape == Some("table") {
            How::Table
        } else if crate::scene::key::drawn_as_classifier(&data)
            || (shape.is_none()
                && crate::display::notation::is_instance(metaclass(&card.uml).as_deref()))
        {
            How::Uml
        } else if crate::scene::key::drawn_as_sysml(&data)
            && metaclass(&card.sysml).as_deref() != Some("PortUsage")
        {
            How::Sysml
        } else if card.kind == "code" {
            How::Code
        } else {
            How::Any
        }
    }

    /// The room under its text the card keeps besides.
    fn air(self) -> f64 {
        match self {
            How::Any => AIR,
            How::Table => 0.0,
            How::Uml | How::Sysml | How::Code => AIR_CLASSIFIER,
        }
    }
}

/// A card's text being laid out at a size of the card.
struct Laying<'m, 'c> {
    measure: &'m Measure<'c>,
    card: &'m CardText,
    size: Size,
    /// How tall its text is laid out at most.
    most: f64,
    /// How far it reaches: none where the card is made for its text.
    reach: Option<&'m Reach>,
}

impl Laying<'_, '_> {
    fn description(&self) -> &str {
        self.card.description.as_deref().unwrap_or("")
    }

    /// Something of the card ends there, from the left edge inside its border.
    fn reaches(&self, right: f64) {
        if let Some(reach) = self.reach {
            reach.to(right);
        }
    }

    /// What is left of a width beside its padding, no less than nothing; the padding alone may
    /// reach out of it. `left`: where it starts.
    fn beside(&self, left: f64, width: f64, padding: f64) -> f64 {
        self.reaches(left + padding);
        (width - padding).max(0.0)
    }

    /// The padding inside the card's border: above, right, under, left.
    fn padding(&self, how: How) -> Result<(f64, f64, f64, f64), Why> {
        let shape = self.card.shape.as_deref().filter(|shape| !shape.is_empty());
        Ok(match how {
            How::Any => match shape {
                Some(shape) => {
                    let Size { width, height } = self.size;
                    let inset = crate::scene::shapes::box_shape(shape, width, height)
                        .ok_or("a shape the core does not know")?
                        .inset;
                    (
                        cut((inset.top + 6.0).max(16.0)),
                        cut((inset.right + 8.0).max(12.0)),
                        cut((inset.bottom + 4.0).max(8.0)),
                        cut((inset.left + 8.0).max(12.0)),
                    )
                }
                None => (16.0, 12.0, 8.0, 12.0),
            },
            How::Sysml if self.subject() => (SUBJECT_HEAD, SUBJECT_PAD, SUBJECT_PAD, SUBJECT_PAD),
            _ => (0.0, 0.0, 0.0, 0.0),
        })
    }

    /// Whether the card is the frame around a case with a subject.
    fn subject(&self) -> bool {
        let sysml = self.card.sysml.as_ref();
        sysml.is_some_and(|sysml| crate::display::notation::sysml_subject_frame(sysml).is_some())
    }

    /// How wide the card is drawn: no less than its border and padding.
    fn outer(&self, how: How) -> f64 {
        let (_, right, _, left) = self.padding(how).unwrap_or_default();
        cut(self.size.width).max(2.0 * BORDER + left + right)
    }

    /// The width inside the card's border and padding.
    fn inner(&self, how: How) -> f64 {
        let (_, right, _, left) = self.padding(how).unwrap_or_default();
        self.outer(how) - 2.0 * BORDER - left - right
    }

    /// Whether the kind's line shows whole: it is cut where it is wider than its room.
    fn kind_fits(&self, how: How) -> Result<bool, Why> {
        let kind = match (kind_line(self.card), how) {
            (kind, How::Code) => format!("«{kind}»"),
            (kind, How::Uml) if self.card.kind == "code" && !kind.is_empty() => {
                format!("«{kind}»")
            }
            (kind, _) => kind,
        };
        let padding = if how == How::Any {
            0.0
        } else {
            2.0 * TEXT_PAD_X
        };
        let width = up(self.measure.width(Role::Type, &kind));
        Ok(!self.cuts(width, padding, self.inner(how)))
    }

    /// Whether a line is cut in a part of the card that hides what is wider than it: more than a
    /// pixel of it, both in whole pixels, as `scrollWidth` and `clientWidth` are.
    fn cuts(&self, line: f64, padding: f64, room: f64) -> bool {
        let whole = crate::js::round;
        whole(padding + line) > whole(room.max(padding)) + 1.0
    }

    /// The height of a name at a width, `padding` beside it: its lines; none where it says nothing.
    fn name(&self, name: &str, width: f64, padding: f64, anywhere: bool) -> Result<f64, Why> {
        if breaks_otherwise(name) {
            return Err(OTHERWISE);
        }
        let mut over = 0.0;
        let run = [Run::plain(name, Role::Name.font())];
        let widest = self.reach.map(|_| &mut over);
        let lines = laid(
            &run_width(self.measure),
            &run,
            width,
            anywhere,
            usize::MAX,
            widest,
        )?;
        // It is cut where a word of it is wider: as if it reached out of the card.
        if self.cuts(over, padding, width + padding) {
            self.reaches(f64::INFINITY);
        }
        Ok(lines as f64 * NAME_LINE)
    }

    /// The height of a card's text (Markdown) at a width.
    fn text(&self, left: f64, width: f64, look: &TextLook) -> Result<f64, Why> {
        let at = blocks::Room {
            left,
            width,
            most: self.most,
            reach: self.reach,
        };
        blocks::height(self.measure, self.description(), look, at)
    }

    /// A line of a part that neither breaks inside a word nor hides what is wider: how many lines.
    fn words(&self, role: Role, text: &str, left: f64, width: f64) -> Result<f64, Why> {
        let mut over = 0.0;
        let run = [Run::plain(text, role.font())];
        let widest = self.reach.map(|_| &mut over);
        let lines = laid(
            &run_width(self.measure),
            &run,
            width,
            false,
            usize::MAX,
            widest,
        )?;
        self.reaches(left + over);
        Ok(lines as f64)
    }

    fn height(&self, how: How) -> Result<f64, Why> {
        match how {
            How::Any => self.plain(),
            How::Table => self.table(),
            How::Uml => self.uml(),
            How::Sysml => self.sysml(),
            How::Code => self.code(),
        }
    }

    /// A card as any (the default probe): its name over its text, its kind under them.
    fn plain(&self) -> Result<f64, Why> {
        let (top, _, bottom, left) = self.padding(How::Any)?;
        let inner = self.inner(How::Any);
        let icons_room = if self.card.icons > 0 && self.card.shape.as_deref() != Some("icon") {
            f64::from(self.card.icons) * 18.0 + 14.0
        } else {
            0.0
        };
        // The room of the icons alone may be wider than the card: it stands in its middle then.
        let row = inner.max(2.0 * icons_room);
        self.reaches(left + (inner + row) / 2.0);
        let name = self.name(&self.card.name, row - 2.0 * icons_room, 0.0, false)?;
        let text = if self.description().is_empty() {
            0.0
        } else {
            GAP + self.text(left, inner, &CARD_TEXT)?
        };
        let typed = !kind_line(self.card).is_empty();
        Ok(2.0 * BORDER + top + bottom + name + text + if typed { TYPE_LINE } else { 0.0 })
    }

    /// The height of a name beside a code element's badge and `icons`, in a row as wide as `row`,
    /// with the name's own padding.
    fn beside_badge(&self, name: &str, row: f64, icons: u32, padding: f64) -> Result<f64, Why> {
        let icons = f64::from(icons);
        let badge = BADGE + BADGE_GAP * (icons + 1.0) - ICON_OVERLAP * (icons - 1.0).max(0.0);
        let least = badge + padding;
        // Its parts stand in the middle of the row, where they are wider too.
        self.reaches(TEXT_PAD_X + (row + row.max(least)) / 2.0);
        Ok(self
            .name(name, (row - least).max(0.0), padding, true)?
            .max(BADGE))
    }

    /// A code element (`codeProbe`): its kind on top, its name beside its badge and icons, its members.
    fn code(&self) -> Result<f64, Why> {
        let row = self.beside(0.0, self.inner(How::Code), 2.0 * TEXT_PAD_X);
        // The language's own icon stands there when no other was picked.
        let language = crate::scene::cards::language_icon(self.card.technology.as_deref());
        let icons = self.card.icons.max(u32::from(language.is_some()));
        Ok(2.0 * BORDER
            // Its kind in guillemets, always a line.
            + 8.0
            + TYPE_LINE
            // The name's row: 3 px over, 8 under, a rule; as high as the badge at least.
            + 3.0
            + 8.0
            + 1.0
            + self.beside_badge(&self.card.name, row, icons, 0.0)?
            + 2.0 * TEXT_PAD_Y
            + self.text(TEXT_PAD_X, row, &CODE_TEXT)?)
    }

    /// A classifier's text and kind under its compartments, at the width of its parts, `left` of them.
    fn text_and_kind(&self, left: f64, width: f64, look: &TextLook) -> Result<f64, Why> {
        let text = if crate::js::trim(self.description()).is_empty() {
            0.0
        } else {
            let inner = self.beside(left, width, 2.0 * TEXT_PAD_X);
            1.0 + 2.0 * TEXT_PAD_Y + self.text(left + TEXT_PAD_X, inner, look)?
        };
        let kind = if kind_line(self.card).is_empty() {
            0.0
        } else {
            TYPE_TOP + TYPE_LINE + TYPE_BOTTOM
        };
        Ok(text + kind)
    }

    /// A UML classifier or object (`umlProbe`): keywords, name, compartments, text, kind.
    fn uml(&self) -> Result<f64, Why> {
        use crate::display::notation::{
            instance_title, is_instance, print_attribute, print_operation, print_slot,
            tagged_value_rows, uml_keywords,
        };
        let card = self.card;
        let uml = card.uml.as_ref().expect("a card of UML");
        let code = card.kind == "code";
        let inner = self.inner(How::Uml);
        let keywords = !uml_keywords(uml).is_empty();
        let mut height = 2.0 * BORDER;
        if keywords {
            height += KEYWORDS_TOP + KEYWORDS_LINE;
        }
        let metaclass = uml.get("metaclass").and_then(Value::as_str);
        let object = is_instance(metaclass);
        let name = if object {
            instance_title(&card.name, Some(uml))
        } else {
            card.name.clone()
        };
        // The name's own padding, 12 px each side; a code element's beside its badge too.
        let row = self.beside(0.0, inner, 2.0 * TEXT_PAD_X);
        let name = if code {
            self.beside_badge(&name, row, 0, 2.0 * TEXT_PAD_X)?
        } else {
            self.name(&name, row, 2.0 * TEXT_PAD_X, false)?
        };
        height += if keywords { 1.0 } else { 8.0 } + name + 6.0;
        if object {
            height += compartment(listed(uml, "slots").iter().map(print_slot), 0.0);
        } else {
            if metaclass == Some("Enumeration")
                || uml
                    .get("literals")
                    .and_then(Value::as_array)
                    .is_some_and(|literals| !literals.is_empty())
            {
                height += compartment(
                    listed(uml, "literals").iter().map(crate::js::value_string),
                    0.0,
                );
            }
            height += compartment(listed(uml, "attributes").iter().map(print_attribute), 0.0);
            height += compartment(listed(uml, "operations").iter().map(print_operation), 0.0);
        }
        let tagged = tagged_value_rows(uml);
        if !tagged.is_empty() {
            height += compartment(tagged, 0.0);
        }
        Ok(height + self.text_and_kind(0.0, inner, if code { &CODE_TEXT } else { &PART_TEXT })?)
    }

    /// A SysML element (`sysmlProbe`): its figure, keyword, title, named compartments, text, kind.
    fn sysml(&self) -> Result<f64, Why> {
        use crate::display::notation::sysml_compartments_of;
        let sysml = self.card.sysml.as_ref().expect("a card of SysML");
        let mut height = 2.0 * BORDER;
        let (mut left, mut inner) = (0.0, self.inner(How::Sysml));
        if self.subject() {
            height += SUBJECT_HEAD + SUBJECT_PAD + 2.0 * BORDER;
            // The case inside the frame has a border of its own.
            inner = self.beside(SUBJECT_PAD, inner, 2.0 * BORDER);
            left = SUBJECT_PAD + BORDER;
        }
        if sysml.get("metaclass").and_then(Value::as_str) == Some("ActorUsage") {
            height += STICK_FIGURE;
        }
        let keyword = crate::scene::frames::sysml_keyword_of(sysml);
        height += KEYWORDS_TOP + if blank(&keyword) { 0.0 } else { KEYWORDS_LINE };
        let title = crate::sysml::title(&self.card.name, Some(sysml));
        let row = self.beside(left, inner, 2.0 * TEXT_PAD_X);
        height += 1.0 + self.name(&title, row, 2.0 * TEXT_PAD_X, false)? + 6.0;
        for each in sysml_compartments_of(sysml) {
            let row = self.beside(left, inner, 2.0 * COMPARTMENT_PAD_X);
            let lines = self.words(Role::Inside, each.name, left + COMPARTMENT_PAD_X, row)?;
            height += compartment(each.rows, lines * COMPARTMENT_NAME);
        }
        Ok(height + self.text_and_kind(left, inner, &PART_TEXT)?)
    }

    /// A table (`tableProbe`): its name, a row per column with a name, its text, its kind.
    fn table(&self) -> Result<f64, Why> {
        let inner = self.inner(How::Table);
        let row = self.beside(0.0, inner, 2.0 * TEXT_PAD_X);
        let mut height = 2.0 * BORDER + 9.0 + 8.0 + 1.0;
        height += self.name(&self.card.name, row, 2.0 * TEXT_PAD_X, false)?;
        let mut rows = 0usize;
        let columns = self.card.columns.as_ref().and_then(Value::as_array);
        for column in columns.map_or(&[][..], Vec::as_slice) {
            let Some(Value::String(name)) = column.get("name") else {
                return Err("a column without a name");
            };
            if crate::js::trim(name).is_empty() {
                continue;
            }
            rows += 1;
            // Its name stands in the room of its key's sign, its words as wide as they are.
            if self.reach.is_some() {
                if breaks_otherwise(name) {
                    return Err(OTHERWISE);
                }
                self.reaches(COLUMN_LEFT + COLUMN_KEY);
                self.words(Role::Description, name, COLUMN_LEFT, COLUMN_KEY)?;
            }
        }
        height += if rows == 0 {
            let lines = self.words(Role::Description, NO_COLUMNS, TEXT_PAD_X, row)?;
            2.0 * NO_COLUMNS_PAD + lines * NO_COLUMNS_LINE
        } else {
            rows as f64 * TABLE_ROW
        };
        Ok(height + self.text_and_kind(0.0, inner, &PART_TEXT)?)
    }
}

/// A compartment of a classifier: a rule, its padding, its name's room, a row per feature that says
/// something.
fn compartment(rows: impl IntoIterator<Item = String>, named: f64) -> f64 {
    let rows = rows.into_iter().filter(|row| !blank(row)).count() as f64;
    COMPARTMENT_LEAST.max(1.0 + 2.0 * COMPARTMENT_PAD + named + rows * ROW)
}

fn listed(value: &Value, key: &str) -> Vec<Value> {
    value
        .get(key)
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}
