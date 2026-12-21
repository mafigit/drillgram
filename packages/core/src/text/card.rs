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
//! What the core does not lay out yet answers why (`unported`): Markdown the core does not read as
//! markdown-it does or lays out otherwise (`blocks`), and text the browsers break by rules the
//! core does not follow (ideographs, emoji, Thai, a soft hyphen, spaces of a width of their own).

use serde::Deserialize;
use serde_json::Value;

use super::blocks::{self, Base, MONO, SANS};
use super::flow::{Run, Why, breaks_otherwise, lines};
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
const NO_COLUMNS: &str = "No columns yet: double-click to add them";
const NO_COLUMNS_PAD: f64 = 10.0;
const NO_COLUMNS_LINE: f64 = 16.5;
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

/// How many lines a text of one font takes at a width in the card, as the browsers lay it out
/// (`flow::lines`).
pub(super) fn css_lines(
    measure: &Measure,
    role: Role,
    text: &str,
    width: f64,
    anywhere: bool,
) -> usize {
    lines(
        measure,
        &[Run::plain(text, role.font())],
        width,
        anywhere,
        usize::MAX,
    )
    .expect("a role's font is measured, in the client's runs too")
}

/// The height of a name in a role at a width: its lines; none where it says nothing.
fn name_height(measure: &Measure, name: &str, width: f64, anywhere: bool) -> Result<f64, Why> {
    if breaks_otherwise(name) {
        return Err("a text the browsers break by rules the core does not follow");
    }
    Ok(css_lines(measure, Role::Name, name, width, anywhere) as f64 * NAME_LINE)
}

/// The height of a card's text (Markdown) at a width.
fn text_height(measure: &Measure, text: &str, width: f64, base: Base) -> Result<f64, Why> {
    blocks::height(measure, text, width, base, MAX_CARD_HEIGHT)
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
pub fn card_room(measure: &Measure, card: &CardText) -> Result<Size, &'static str> {
    let shape = card.shape.as_deref().filter(|shape| !shape.is_empty());
    if shape == Some("stickyNote") {
        return Ok(STICKY_NOTE);
    }
    if let Some(sign) = sign_size(card) {
        return Ok(sign);
    }
    let data = data_of(card);
    let uml = crate::scene::key::drawn_as_classifier(&data)
        || (shape.is_none()
            && crate::display::notation::is_instance(
                card.uml
                    .as_ref()
                    .and_then(|uml| uml.get("metaclass"))
                    .and_then(Value::as_str),
            ));
    let sysml = crate::scene::key::drawn_as_sysml(&data)
        && card
            .sysml
            .as_ref()
            .and_then(|sysml| sysml.get("metaclass"))
            .and_then(Value::as_str)
            != Some("PortUsage");
    let description = card.description.as_deref().unwrap_or("");
    if shape != Some("table") && !uml && !sysml && description.is_empty() {
        return Ok(CARD);
    }
    let (height, air) = if shape == Some("table") {
        (table_height(measure, card)?, 0.0)
    } else if uml {
        (uml_height(measure, card)?, AIR_CLASSIFIER)
    } else if sysml {
        (sysml_height(measure, card)?, AIR_CLASSIFIER)
    } else if card.kind == "code" {
        (code_height(measure, card)?, AIR_CLASSIFIER)
    } else {
        (plain_height(measure, card, shape)?, AIR)
    };
    Ok(room_for(crate::js::round(height) + air))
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

/// A card as any (the default probe): its name over its text, its kind under them.
fn plain_height(measure: &Measure, card: &CardText, shape: Option<&str>) -> Result<f64, Why> {
    let inset = match shape {
        Some(shape) => match crate::scene::shapes::box_shape(shape, CARD.width, CARD.height) {
            Some(drawing) => Some(drawing.inset),
            None => return Err("a shape the core does not know"),
        },
        None => None,
    };
    let (top, right, bottom, left) = match inset {
        Some(inset) => (
            (inset.top + 6.0).max(16.0),
            (inset.right + 8.0).max(12.0),
            (inset.bottom + 4.0).max(8.0),
            (inset.left + 8.0).max(12.0),
        ),
        None => (16.0, 12.0, 8.0, 12.0),
    };
    let inner = CARD.width - 2.0 * BORDER - left - right;
    let icons_room = if card.icons > 0 && shape != Some("icon") {
        f64::from(card.icons) * 18.0 + 14.0
    } else {
        0.0
    };
    let name = name_height(measure, &card.name, inner - 2.0 * icons_room, false)?;
    let text = match card.description.as_deref() {
        Some(description) if !description.is_empty() => {
            GAP + text_height(measure, description, inner, SANS)?
        }
        _ => 0.0,
    };
    let typed = !kind_line(card).is_empty();
    Ok(2.0 * BORDER + top + bottom + name + text + if typed { TYPE_LINE } else { 0.0 })
}

/// The width of a name beside a code element's badge and icons, in a row as wide as `row`.
fn beside_badge(row: f64, icons: u32) -> f64 {
    let icons = f64::from(icons);
    row - BADGE - BADGE_GAP * (icons + 1.0) + ICON_OVERLAP * (icons - 1.0).max(0.0)
}

/// A code element (`codeProbe`): its kind on top, its name beside its badge and icons, its members.
fn code_height(measure: &Measure, card: &CardText) -> Result<f64, Why> {
    let row = CARD.width - 2.0 * BORDER - 2.0 * TEXT_PAD_X;
    // The language's own icon stands there when no other was picked.
    let language = crate::scene::cards::language_icon(card.technology.as_deref()).is_some();
    let icons = card.icons.max(u32::from(language));
    let name = name_height(measure, &card.name, beside_badge(row, icons), true)?;
    let description = card.description.as_deref().unwrap_or("");
    Ok(2.0 * BORDER
        // Its kind in guillemets, always a line.
        + 8.0
        + TYPE_LINE
        // The name's row: 3 px over, 8 under, a rule; as high as the badge at least.
        + 3.0
        + 8.0
        + 1.0
        + name.max(BADGE)
        + 2.0 * TEXT_PAD_Y
        + text_height(measure, description, row, MONO)?)
}

/// A compartment of a classifier: a rule, its padding, a row per feature that says something.
fn compartment(rows: impl IntoIterator<Item = String>, titled: bool) -> f64 {
    let rows = rows.into_iter().filter(|row| !blank(row)).count() as f64;
    let named = if titled { COMPARTMENT_NAME } else { 0.0 };
    COMPARTMENT_LEAST.max(1.0 + 2.0 * COMPARTMENT_PAD + named + rows * ROW)
}

fn listed(value: &Value, key: &str) -> Vec<Value> {
    value
        .get(key)
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

/// A classifier's text and kind under its compartments, at the width of its parts.
fn text_and_kind(measure: &Measure, card: &CardText, width: f64, base: Base) -> Result<f64, Why> {
    let description = card.description.as_deref().unwrap_or("");
    let text = if crate::js::trim(description).is_empty() {
        0.0
    } else {
        1.0 + 2.0 * TEXT_PAD_Y + text_height(measure, description, width - 2.0 * TEXT_PAD_X, base)?
    };
    let kind = if kind_line(card).is_empty() {
        0.0
    } else {
        TYPE_TOP + TYPE_LINE + TYPE_BOTTOM
    };
    Ok(text + kind)
}

/// A UML classifier or object (`umlProbe`): keywords, name, compartments, text, kind.
fn uml_height(measure: &Measure, card: &CardText) -> Result<f64, Why> {
    use crate::display::notation::{
        instance_title, is_instance, print_attribute, print_operation, print_slot,
        tagged_value_rows, uml_keywords,
    };
    let uml = card.uml.as_ref().expect("a card of UML");
    let code = card.kind == "code";
    let inner = CARD.width - 2.0 * BORDER;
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
    let name = if code {
        name_height(
            measure,
            &name,
            inner - 2.0 * TEXT_PAD_X - BADGE - BADGE_GAP - 2.0 * TEXT_PAD_X,
            true,
        )?
        .max(BADGE)
    } else {
        name_height(measure, &name, inner - 2.0 * TEXT_PAD_X, false)?
    };
    height += if keywords { 1.0 } else { 8.0 } + name + 6.0;
    if object {
        height += compartment(listed(uml, "slots").iter().map(print_slot), false);
    } else {
        if metaclass == Some("Enumeration")
            || uml
                .get("literals")
                .and_then(Value::as_array)
                .is_some_and(|literals| !literals.is_empty())
        {
            height += compartment(
                listed(uml, "literals").iter().map(crate::js::value_string),
                false,
            );
        }
        height += compartment(listed(uml, "attributes").iter().map(print_attribute), false);
        height += compartment(listed(uml, "operations").iter().map(print_operation), false);
    }
    let tagged = tagged_value_rows(uml);
    if !tagged.is_empty() {
        height += compartment(tagged, false);
    }
    Ok(height + text_and_kind(measure, card, inner, if code { MONO } else { SANS })?)
}

/// A SysML element (`sysmlProbe`): its figure, keyword, title, named compartments, text, kind.
fn sysml_height(measure: &Measure, card: &CardText) -> Result<f64, Why> {
    use crate::display::notation::{sysml_compartments_of, sysml_subject_frame};
    let sysml = card.sysml.as_ref().expect("a card of SysML");
    let subject = sysml_subject_frame(sysml).is_some();
    let mut height = 2.0 * BORDER;
    let mut inner = CARD.width - 2.0 * BORDER;
    if subject {
        height += SUBJECT_HEAD + SUBJECT_PAD + 2.0 * BORDER;
        inner -= 2.0 * SUBJECT_PAD + 2.0 * BORDER;
    }
    if sysml.get("metaclass").and_then(Value::as_str) == Some("ActorUsage") {
        height += STICK_FIGURE;
    }
    let keyword = crate::scene::frames::sysml_keyword_of(sysml);
    height += KEYWORDS_TOP + if blank(&keyword) { 0.0 } else { KEYWORDS_LINE };
    let title = crate::sysml::title(&card.name, Some(sysml));
    height += 1.0 + name_height(measure, &title, inner - 2.0 * TEXT_PAD_X, false)? + 6.0;
    for each in sysml_compartments_of(sysml) {
        height += compartment(each.rows, !blank(each.name));
    }
    Ok(height + text_and_kind(measure, card, inner, SANS)?)
}

/// A table (`tableProbe`): its name, a row per column with a name, its text, its kind.
fn table_height(measure: &Measure, card: &CardText) -> Result<f64, Why> {
    let inner = CARD.width - 2.0 * BORDER;
    let mut height = 2.0 * BORDER + 9.0 + 8.0 + 1.0;
    height += name_height(measure, &card.name, inner - 2.0 * TEXT_PAD_X, false)?;
    let mut rows = 0usize;
    for column in card
        .columns
        .as_ref()
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice)
    {
        match column.get("name") {
            Some(Value::String(name)) => rows += usize::from(!crate::js::trim(name).is_empty()),
            _ => return Err("a column without a name"),
        }
    }
    height += if rows == 0 {
        let lines = css_lines(measure, Role::Description, NO_COLUMNS, inner - 24.0, false);
        2.0 * NO_COLUMNS_PAD + lines as f64 * NO_COLUMNS_LINE
    } else {
        rows as f64 * TABLE_ROW
    };
    Ok(height + text_and_kind(measure, card, inner, SANS)?)
}
