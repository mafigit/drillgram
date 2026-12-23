//! Lines and cuts as apps/web's `scene/text.ts` makes them (`wrap`, `truncate`), with one
//! difference on purpose: text.ts cuts between UTF-16 code units, the core between grapheme
//! clusters (UAX #29). So a family of emoji joined by ZWJ, a flag, an emoji of a skin tone or a
//! letter with its marks is never cut in two, and no line starts with a mark. Where every cluster
//! is one code unit, the two give the same lines. Blanks are JavaScript's (`\s`, `trimEnd`),
//! but a blank a mark sits on is part of its cluster and no blank between words.

use unicode_segmentation::UnicodeSegmentation;

use super::measure::Measure;
use super::roles::Role;
use crate::js::is_space;

/// What lines and cuts are measured with: the core's own `Measure` (its fonts and the client's
/// widths), or a width a caller passes in (the display list's, `crate::display::Measure`).
pub trait Widths {
    /// A text's width in a role, in pixels.
    fn width(&self, role: Role, text: &str) -> f64;
}

impl Widths for Measure<'_> {
    fn width(&self, role: Role, text: &str) -> f64 {
        Measure::width(self, role, text)
    }
}

impl Widths for dyn Fn(&str, Role) -> f64 + '_ {
    fn width(&self, role: Role, text: &str) -> f64 {
        self(text, role)
    }
}

/// The ellipsis a cut text ends in.
const ELLIPSIS: char = '…';

/// `text.trimEnd()`.
fn trim_end(text: &str) -> &str {
    text.trim_end_matches(is_space)
}

/// Where the clusters of a text end, in bytes.
fn ends(text: &str) -> Vec<usize> {
    text.grapheme_indices(true)
        .map(|(at, cluster)| at + cluster.len())
        .collect()
}

/// A text's words: runs of clusters between blanks (`text.split(/\s+/).filter(Boolean)`).
fn words(text: &str) -> Vec<&str> {
    let mut words = Vec::new();
    let mut start: Option<usize> = None;
    for (at, cluster) in text.grapheme_indices(true) {
        let blank = cluster.chars().all(is_space);
        match (blank, start) {
            (true, Some(from)) => {
                words.push(&text[from..at]);
                start = None;
            }
            (false, None) => start = Some(at),
            _ => {}
        }
    }
    if let Some(from) = start {
        words.push(&text[from..]);
    }
    words
}

/// A text cut to a width, with "…" where it was cut (`truncate`): the clusters that fit with the
/// ellipsis, without the blanks they end in.
pub fn truncate<W: Widths + ?Sized>(measure: &W, role: Role, text: &str, width: f64) -> String {
    shortened(measure, role, text, width, false)
}

/// The same; with `blanks` those before the "…" stay, as `text-overflow: ellipsis` has them.
pub fn shortened<W: Widths + ?Sized>(
    measure: &W,
    role: Role,
    text: &str,
    width: f64,
    blanks: bool,
) -> String {
    if measure.width(role, text) <= width {
        return text.to_string();
    }
    let ends = ends(text);
    let mut kept = ends.len();
    let cut = |kept: usize| {
        let said = &text[..if kept == 0 { 0 } else { ends[kept - 1] }];
        let mut cut = if blanks { said } else { trim_end(said) }.to_string();
        cut.push(ELLIPSIS);
        cut
    };
    while kept > 0 && measure.width(role, &cut(kept)) > width {
        kept -= 1;
    }
    cut(kept)
}

/// A text broken into lines of at most a width, at blanks where it can, at most `most` lines
/// (none: no limit); the last one cut with "…" when the text goes on (`wrap`). A word too long for
/// a line of its own is broken where the line ends, between clusters.
pub fn wrap<W: Widths + ?Sized>(
    measure: &W,
    role: Role,
    text: &str,
    width: f64,
    most: Option<usize>,
) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    let mut line = String::new();
    for word in words(text) {
        let tried = if line.is_empty() {
            word.to_string()
        } else {
            format!("{line} {word}")
        };
        if measure.width(role, &tried) <= width {
            line = tried;
            continue;
        }
        if !line.is_empty() {
            lines.push(line);
        }
        line = word.to_string();
        loop {
            let ends = ends(&line);
            if ends.len() <= 1 || measure.width(role, &line) <= width {
                break;
            }
            let mut cut = ends.len() - 1;
            while cut > 1 && measure.width(role, &line[..ends[cut - 1]]) > width {
                cut -= 1;
            }
            let rest = line.split_off(ends[cut - 1]);
            lines.push(line);
            line = rest;
        }
    }
    if !line.is_empty() {
        lines.push(line);
    }
    match most {
        Some(0) => Vec::new(),
        Some(most) if lines.len() > most => {
            let last = format!("{} {}", lines[most - 1], lines[most]);
            lines.truncate(most);
            lines[most - 1] = truncate(measure, role, &last, width);
            lines
        }
        _ => lines,
    }
}
