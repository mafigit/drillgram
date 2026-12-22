//! Lines as the browsers break the text of a card (`white-space: normal`), in runs of their own
//! fonts: a paragraph of Markdown with bold, slanted and code in it, a name, a row. Not where
//! `scene/text.ts` breaks: at the blanks CSS collapses (not at a no-break space), after a hyphen or
//! a dash, around an em dash, after a question mark or an ellipsis, as Chromium and WebKit do
//! (measured; `pieces`). A piece too long for a line stays one line unless `anywhere`
//! (`overflow-wrap: anywhere`), which breaks it between clusters.
//!
//! A line is as wide as its runs, each shaped apart where its font changes (a browser shapes the
//! text of one font across the elements it is in), its blanks collapsed to one space in the font
//! of the first, a blank at its end hanging; inline code has 3 px of padding where it starts and
//! where it ends (`.card-text code`), a task's box is as wide as it is.

use unicode_segmentation::UnicodeSegmentation;

use super::itemise::{Source, blanks, runs};
use super::measure::Measure;
use super::roles::Font;

/// A run of a paragraph in one style.
#[derive(Clone, Debug)]
pub(super) struct Run {
    pub text: String,
    pub font: Font,
    /// Slanted (`em`, a quote): synthesised, as wide, but shaped apart from upright text.
    pub italic: bool,
    /// Bold (`strong`): 700, which the 600 face draws, no bolder.
    pub strong: bool,
    /// Inline code: 3 px of padding at its start and at its end.
    pub code: bool,
    /// An atomic inline (a task's box), of its width with its margin: its text is U+FFFC.
    pub atom: Option<f64>,
}

impl Run {
    pub fn plain(text: &str, font: Font) -> Self {
        Run {
            text: text.to_string(),
            font,
            italic: false,
            strong: false,
            code: false,
            atom: None,
        }
    }
}

/// Why a text is not laid out (`unported`).
pub(super) type Why = &'static str;

/// The padding of inline code at each of its ends (`.card-text code`, `padding: 0 3px`).
const CODE_PAD: f64 = 3.0;

/// Whether a character is a blank CSS collapses and breaks a line at (`white-space: normal`).
pub(super) fn collapses(c: char) -> bool {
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

/// Whether the browsers may break a line between two characters of ASCII: before an opening bracket
/// after most signs, after a question mark before all but what closes and a quote. The table
/// Chromium and WebKit share, asked of both for every pair (2026-12-22).
fn breaks_between(c: char, next: char) -> bool {
    match (c, next) {
        ('?', '$') => true,
        (c, '(' | '<' | '[' | '{') => "!\"#%&)*+,.:;=>\\]|}~".contains(c),
        _ => false,
    }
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
pub(super) fn breaks_otherwise(text: &str) -> bool {
    text.chars().any(|c| {
        matches!(c,
            '\u{ad}' | '\u{1680}' | '\u{2000}'..='\u{2006}' | '\u{2008}'..='\u{200a}' | '\u{205f}'
            | '\u{0e00}'..='\u{0eff}' | '\u{1000}'..='\u{109f}' | '\u{1780}'..='\u{17ff}'
            | '\u{1100}'..='\u{11ff}' | '\u{2600}'..='\u{27bf}' | '\u{2e80}'..='\u{a4cf}' | '\u{a960}'..='\u{a97f}'
            | '\u{ac00}'..='\u{d7ff}' | '\u{f900}'..='\u{faff}' | '\u{fe30}'..='\u{fe4f}' | '\u{ff00}'..='\u{ffef}'
            | '\u{1f000}'..='\u{1faff}' | '\u{20000}'..)
    })
}

/// A piece of a text between the places a line may break: where the first blank before it is
/// (collapsed to one space where it joins a line), where it starts and ends, in bytes.
#[derive(Clone, Copy, Debug)]
struct Piece {
    blank: Option<usize>,
    start: usize,
    end: usize,
}

/// A text's pieces between the places a line may break.
fn pieces(text: &str) -> Vec<Piece> {
    let clusters: Vec<(usize, &str)> = text.grapheme_indices(true).collect();
    let mut pieces = Vec::new();
    let mut start: Option<usize> = None;
    let mut blank: Option<usize> = None;
    for (i, &(at, cluster)) in clusters.iter().enumerate() {
        if cluster.chars().all(collapses) {
            if let Some(from) = start.take() {
                pieces.push(Piece {
                    blank: blank.take(),
                    start: from,
                    end: at,
                });
            }
            blank.get_or_insert(at);
            continue;
        }
        let first = cluster.chars().next().expect("a cluster");
        let last = cluster.chars().last().expect("a cluster");
        if let Some(from) = start
            .filter(|_| breaks_before(first, clusters[i - 1].1.chars().last().expect("a cluster")))
        {
            pieces.push(Piece {
                blank: blank.take(),
                start: from,
                end: at,
            });
            start = None;
        }
        let from = *start.get_or_insert(at);
        let next = clusters
            .get(i + 1)
            .and_then(|(_, next)| next.chars().next());
        let ends = last == '\u{200b}'
            || next.is_some_and(|next| {
                breaks_between(last, next)
                    || (breaks_after(last)
                        && !collapses(next)
                        && !closes(next)
                        && !matches!((last, next), ('\u{2014}', '\u{2014}') | ('?', '"' | '\'')))
            });
        if ends {
            pieces.push(Piece {
                blank: blank.take(),
                start: from,
                end: at + cluster.len(),
            });
            start = None;
        }
    }
    if let Some(from) = start {
        pieces.push(Piece {
            blank: blank.take(),
            start: from,
            end: text.len(),
        });
    }
    pieces
}

/// Whether the core's fonts draw all of a text in a font: no run of it is the client's.
fn drawn_by_the_core(font: Font, text: &str) -> bool {
    runs(font.family, &blanks(text))
        .iter()
        .all(|(source, _)| *source != Source::Client)
}

/// A paragraph's runs as one text, and which run each byte of it is of.
struct Joined<'r> {
    text: String,
    owner: Vec<usize>,
    /// Where each run starts and ends in the text.
    spans: Vec<(usize, usize)>,
    runs: &'r [Run],
}

impl<'r> Joined<'r> {
    fn of(runs: &'r [Run]) -> Self {
        let mut text = String::new();
        let mut owner = Vec::new();
        let mut spans = Vec::new();
        for (i, run) in runs.iter().enumerate() {
            let start = text.len();
            if run.atom.is_some() {
                text.push('\u{fffc}');
            } else {
                text.push_str(&run.text);
            }
            owner.resize(text.len(), i);
            spans.push((start, text.len()));
        }
        Joined {
            text,
            owner,
            spans,
            runs,
        }
    }

    /// How wide a line is: its parts (ranges of the text), each in the font of its run.
    fn width(&self, measure: &Measure, parts: &[(usize, usize)]) -> Result<f64, Why> {
        let mut width = 0.0;
        // The text of the font being gathered, and its run's font and slant.
        let mut said = String::new();
        let mut style: Option<(Font, bool, bool)> = None;
        let flush = |said: &mut String, style: Option<(Font, bool, bool)>| -> Result<f64, Why> {
            let Some((font, italic, strong)) = style.filter(|_| !said.is_empty()) else {
                return Ok(0.0);
            };
            // The client measures a run upright in its role's font; slanted or bolder, the page
            // draws it in another face of the font it falls back to (measured: Greek, 2026-12-21).
            if (italic || strong) && !drawn_by_the_core(font, said) {
                return Err("a text slanted or bold in what the core's fonts do not draw");
            }
            let measured = measure
                .width_in(font, said)
                .ok_or("a text in a font no role is, in what the core's fonts do not draw")?;
            said.clear();
            Ok(measured)
        };
        for &(start, end) in parts {
            for (at, c) in self.text[start..end].char_indices() {
                let run = &self.runs[self.owner[start + at]];
                if let Some(atom) = run.atom {
                    width += flush(&mut said, style)?;
                    style = None;
                    width += atom;
                    continue;
                }
                let this = (run.font, run.italic, run.strong);
                if style != Some(this) {
                    width += flush(&mut said, style)?;
                    style = Some(this);
                }
                said.push(if collapses(c) { ' ' } else { c });
            }
        }
        width += flush(&mut said, style)?;
        // Inline code's padding where it starts and where it ends on the line.
        let (Some(first), Some(last)) = (parts.first(), parts.last()) else {
            return Ok(width);
        };
        for (i, run) in self.runs.iter().enumerate() {
            let (start, end) = self.spans[i];
            if !run.code || start == end {
                continue;
            }
            if !parts.iter().any(|&(s, e)| s < end && start < e) {
                continue;
            }
            if start >= first.0 {
                width += CODE_PAD;
            }
            if end <= last.1 {
                width += CODE_PAD;
            }
        }
        Ok(width)
    }
}

/// Whether a line of a width fits in a room: the browsers keep a text's width in their layout's
/// units, 1/64 px, cut down (measured 2026-12-21, Chromium and WebKit alike: 0.0128 px over the
/// room fits, 0.016 px over does not).
pub(super) fn fits(width: f64, room: f64) -> bool {
    cut(width) <= room
}

/// A length in the browsers' layout units, 1/64 px, cut down.
pub(super) fn cut(length: f64) -> f64 {
    (length * 64.0).floor() / 64.0
}

/// How wide a line is drawn, in the same units: made up to the next (measured 2026-12-22, Chromium
/// and Firefox: a word of 80.4913 px is 80.5 px wide).
pub(super) fn up(length: f64) -> f64 {
    (length * 64.0).ceil() / 64.0
}

/// How many lines a paragraph's runs take at a width, as the browsers lay them out: broken where
/// they may break, greedily; a piece too long for a line alone broken between clusters when
/// `anywhere`, else left one line. Blanks at a line's end hang. At most `most` are counted. `over`
/// is made as wide as the widest line that no break makes narrow enough.
pub(super) fn laid(
    measure: &Measure,
    runs: &[Run],
    width: f64,
    anywhere: bool,
    most: usize,
    mut over: Option<&mut f64>,
) -> Result<usize, Why> {
    let joined = Joined::of(runs);
    // A line of one piece, or of one cluster of it, is as narrow as it gets.
    let mut alone = |line: &[(usize, usize)]| -> Result<(), Why> {
        if let Some(over) = over.as_deref_mut() {
            let wide = joined.width(measure, line)?;
            if !fits(wide, width) {
                *over = over.max(up(wide));
            }
        }
        Ok(())
    };
    let mut lines = 0;
    let mut line: Vec<(usize, usize)> = Vec::new();
    for piece in pieces(&joined.text) {
        if lines >= most {
            return Ok(most);
        }
        let mut tried = line.clone();
        if !line.is_empty()
            && let Some(blank) = piece.blank
        {
            let c = joined.text[blank..].chars().next().expect("a blank");
            tried.push((blank, blank + c.len_utf8()));
        }
        tried.push((piece.start, piece.end));
        if line.is_empty() || fits(joined.width(measure, &tried)?, width) {
            line = tried;
        } else {
            lines += 1;
            line = vec![(piece.start, piece.end)];
        }
        if !anywhere && line.len() == 1 {
            alone(&line)?;
        }
        // A piece too wide alone: broken between clusters, as many as fit on each line, one at least.
        while anywhere && line.len() == 1 && !fits(joined.width(measure, &line)?, width) {
            let (start, end) = line[0];
            let ends: Vec<usize> = joined.text[start..end]
                .grapheme_indices(true)
                .map(|(at, cluster)| start + at + cluster.len())
                .collect();
            if ends.len() <= 1 {
                alone(&line)?;
                break;
            }
            // The most clusters that fit (widths grow with every cluster), one at least.
            let (mut fit, mut over) = (1, ends.len());
            while over - fit > 1 {
                let mid = (fit + over) / 2;
                if fits(joined.width(measure, &[(start, ends[mid - 1])])?, width) {
                    fit = mid;
                } else {
                    over = mid;
                }
            }
            if fit == 1 {
                alone(&[(start, ends[0])])?;
            }
            line = vec![(ends[fit - 1], end)];
            lines += 1;
            if lines >= most {
                return Ok(most);
            }
        }
    }
    Ok((lines + usize::from(!line.is_empty())).min(most))
}
