//! The room a card's text needs (`cardRoom` of apps/web's `canvas/cardRoom.ts`), worked out with
//! the core's fonts instead of a probe in the page.
//!
//! The probe lays the card out as the card does: inside its border (1 px) and padding (16 px
//! above, 12 beside, 8 below; more where a shape's outline comes in), its name (600 15 px, lines
//! of 18.75 px: `leading-tight`) over its text (400 11 px, lines of 15.125 px: `leading-snug`,
//! 4 px apart, its paragraphs 0.45 em apart), then its kind on a line of 12.5 px, and 6 px of air.
//! The height is that, rounded to whole pixels as `offsetHeight` is, then up to the grid's 20 px
//! steps, at least a card's 120 and at most 480; always 220 wide.
//!
//! Lines break where the browsers break them, which is not where `scene/text.ts` does: at the
//! blanks CSS collapses (not at a no-break space), after a hyphen or a dash, around an em dash,
//! after a question mark or an ellipsis, as Chromium and WebKit do (measured; `css_lines`). A piece
//! too long for a line stays one line in the name (the probe gives it no `overflow-wrap`) and
//! breaks between clusters in the text (`overflow-wrap: anywhere`).
//!
//! What the core does not lay out yet answers why (`unported`): a table, a UML classifier or
//! object, a SysML element, a code element (each laid out by a probe of its own), text with
//! Markdown beyond plain paragraphs and line breaks, and text the browsers break by rules the
//! core does not follow (ideographs, emoji, Thai, a soft hyphen, spaces of a width of their own).

use serde::Deserialize;
use serde_json::Value;
use unicode_segmentation::UnicodeSegmentation;

use super::measure::Measure;
use super::roles::Role;
use crate::boxes::{CARD, STICKY_NOTE};
use crate::model::Size;

/// A card grows with its text up to this height (`MAX_CARD_HEIGHT`).
pub const MAX_CARD_HEIGHT: f64 = 480.0;
/// Card heights are whole steps of the grid.
const STEP: f64 = 20.0;
const NAME_LINE: f64 = 18.75;
const TEXT_LINE: f64 = 15.125;
const TYPE_LINE: f64 = 12.5;
/// Between paragraphs: 0.45 em of 11 px.
const PARAGRAPH_GAP: f64 = 4.95;
const GAP: f64 = 4.0;
const BORDER: f64 = 1.0;
const AIR: f64 = 6.0;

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

/// Whether a line of Markdown is more than text of a paragraph: a heading, a list's item, a quote,
/// a rule, a fence, a table's row, code by indent.
fn block_mark(line: &str) -> bool {
    let indent = line.len() - line.trim_start_matches(' ').len();
    let rest = &line[indent..];
    indent >= 4
        || rest.starts_with('\t')
        || rest.starts_with(['#', '>', '-', '+', '*', '=', '`', '~', '|', '_'])
        || rest.split_once(['.', ')']).is_some_and(|(number, _)| {
            !number.is_empty() && number.len() <= 9 && number.bytes().all(|b| b.is_ascii_digit())
        })
}

/// A text's paragraphs, each its lines (a line break of the text is one of the card), when it is
/// plain: no Markdown that would change its words or their font. None otherwise.
fn plain_paragraphs(text: &str) -> Option<Vec<Vec<&str>>> {
    if text.contains([
        '\\', '*', '_', '`', '[', ']', '<', '>', '!', '&', '~', '|', '#',
    ]) || text.contains('\r')
    {
        return None;
    }
    let mut paragraphs: Vec<Vec<&str>> = Vec::new();
    let mut open = false;
    for line in text.split('\n') {
        if line.chars().all(|c| c == ' ' || c == '\t') {
            open = false;
            continue;
        }
        if block_mark(line) {
            return None;
        }
        let line = line.trim_matches(|c| c == ' ' || c == '\t');
        if open {
            paragraphs.last_mut().expect("an open paragraph").push(line);
        } else {
            paragraphs.push(vec![line]);
            open = true;
        }
    }
    Some(paragraphs)
}

/// Whether a character is a blank CSS collapses and breaks a line at (`white-space: normal`).
fn collapses(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n')
}

/// Whether the browsers may break a line after a character: a hyphen, a dash, a question mark,
/// an ellipsis; not before a blank or what closes (`closes`). Measured in Chromium and WebKit
/// (ICU's tailoring of UAX #14): a hyphen breaks before a digit too, and after a hyphen a word
/// starts with, as after one between words.
fn breaks_after(c: char) -> bool {
    matches!(
        c,
        '-' | '\u{2010}' | '\u{2013}' | '\u{2014}' | '?' | '\u{2026}'
    )
}

/// What no line starts with after a hyphen or a dash: closing brackets, stops, a slash, a dollar.
fn closes(c: char) -> bool {
    matches!(
        c,
        ')' | ']' | '}' | '.' | ',' | ';' | ':' | '!' | '?' | '/' | '$' | '\u{2026}'
    )
}

/// Whether the browsers may break a line before a character after another: before an em dash,
/// but not after an opening bracket or between two em dashes.
fn breaks_before(c: char, after: char) -> bool {
    c == '\u{2014}' && !matches!(after, '(' | '[' | '{' | '\u{2014}')
}

/// Whether a text has what the browsers break lines at by rules the core does not follow:
/// ideographs, Hangul and kana (between any two), emoji (around each), the scripts broken by
/// a dictionary (Thai, Lao, Khmer, Myanmar), a soft hyphen (a hyphen shows where it breaks), and
/// spaces of a width of their own (each a place to break that does not collapse).
fn breaks_otherwise(text: &str) -> bool {
    text.chars().any(|c| {
        matches!(c,
            '\u{ad}' | '\u{1680}' | '\u{2000}'..='\u{2006}' | '\u{2008}'..='\u{200a}' | '\u{205f}'
            | '\u{0e00}'..='\u{0eff}' | '\u{1000}'..='\u{109f}' | '\u{1780}'..='\u{17ff}'
            | '\u{1100}'..='\u{11ff}' | '\u{2600}'..='\u{27bf}' | '\u{2e80}'..='\u{a4cf}' | '\u{a960}'..='\u{a97f}'
            | '\u{ac00}'..='\u{d7ff}' | '\u{f900}'..='\u{faff}' | '\u{fe30}'..='\u{fe4f}' | '\u{ff00}'..='\u{ffef}'
            | '\u{1f000}'..='\u{1faff}' | '\u{20000}'..)
    })
}

/// A text's pieces between the places a line may break, each with whether a blank stands before it.
fn pieces(text: &str) -> Vec<(bool, &str)> {
    let clusters: Vec<(usize, &str)> = text.grapheme_indices(true).collect();
    let mut pieces = Vec::new();
    let mut start: Option<usize> = None;
    let mut blank_before = false;
    for (i, &(at, cluster)) in clusters.iter().enumerate() {
        if cluster.chars().all(collapses) {
            if let Some(from) = start.take() {
                pieces.push((blank_before, &text[from..at]));
            }
            blank_before = true;
            continue;
        }
        let first = cluster.chars().next().expect("a cluster");
        let last = cluster.chars().last().expect("a cluster");
        if let Some(from) = start
            .filter(|_| breaks_before(first, clusters[i - 1].1.chars().last().expect("a cluster")))
        {
            pieces.push((blank_before, &text[from..at]));
            start = None;
            blank_before = false;
        }
        let from = *start.get_or_insert(at);
        let next = clusters
            .get(i + 1)
            .and_then(|(_, next)| next.chars().next());
        let ends = last == '\u{200b}'
            || (breaks_after(last)
                && next.is_some_and(|next| {
                    !collapses(next) && !closes(next) && !(last == '\u{2014}' && next == '\u{2014}')
                }));
        if ends {
            pieces.push((blank_before, &text[from..at + cluster.len()]));
            start = None;
            blank_before = false;
        }
    }
    if let Some(from) = start {
        pieces.push((blank_before, &text[from..]));
    }
    pieces
}

/// How many lines a text takes at a width in the card, as the browsers lay it out: broken where
/// they may break it, greedily; a piece too long for a line alone broken between clusters when
/// `anywhere` (`overflow-wrap: anywhere`), else left one line. Blanks at a line's end hang.
pub(super) fn css_lines(
    measure: &Measure,
    role: Role,
    text: &str,
    width: f64,
    anywhere: bool,
) -> usize {
    let mut lines = 0;
    let mut line = String::new();
    for (blank_before, piece) in pieces(text) {
        let tried = match (line.is_empty(), blank_before) {
            (true, _) => piece.to_string(),
            (false, true) => format!("{line} {piece}"),
            (false, false) => format!("{line}{piece}"),
        };
        if line.is_empty() || measure.width(role, &tried) <= width {
            line = tried;
        } else {
            lines += 1;
            line = piece.to_string();
        }
        while anywhere && measure.width(role, &line) > width {
            let ends: Vec<usize> = line
                .grapheme_indices(true)
                .map(|(at, cluster)| at + cluster.len())
                .collect();
            if ends.len() <= 1 {
                break;
            }
            let mut cut = ends.len() - 1;
            while cut > 1 && measure.width(role, &line[..ends[cut - 1]]) > width {
                cut -= 1;
            }
            line = line.split_off(ends[cut - 1]);
            lines += 1;
        }
    }
    lines + usize::from(!line.is_empty())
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
    if shape == Some("table") {
        return Err("a table's card");
    }
    if card.uml.is_some() {
        return Err("a card of UML");
    }
    if card.sysml.is_some() {
        return Err("a card of SysML");
    }
    let description = card.description.as_deref().unwrap_or("");
    if description.is_empty() {
        return Ok(CARD);
    }
    if card.kind == "code" {
        return Err("a code element's card");
    }
    let Some(paragraphs) = plain_paragraphs(description) else {
        return Err("a text with Markdown");
    };
    if breaks_otherwise(&card.name) || breaks_otherwise(description) {
        return Err("a text the browsers break by rules the core does not follow");
    }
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
    let name_lines = css_lines(
        measure,
        Role::Name,
        &card.name,
        inner - 2.0 * icons_room,
        false,
    );
    let mut text = 0.0;
    for (at, paragraph) in paragraphs.iter().enumerate() {
        if at > 0 {
            text += PARAGRAPH_GAP;
        }
        for line in paragraph {
            // An empty line of a paragraph (a break alone) is still a line.
            let lines = css_lines(measure, Role::Description, line, inner, true).max(1);
            text += lines as f64 * TEXT_LINE;
        }
    }
    let typed = card.kind != "box";
    let height = 2.0 * BORDER
        + top
        + bottom
        + name_lines as f64 * NAME_LINE
        + GAP
        + text
        + if typed { TYPE_LINE } else { 0.0 };
    let needed = crate::js::round(height) + AIR;
    let height = MAX_CARD_HEIGHT.min(CARD.height.max((needed / STEP).ceil() * STEP));
    Ok(if height == CARD.height {
        CARD
    } else {
        Size {
            width: CARD.width,
            height,
        }
    })
}
