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

/// So far over its room no more of a text brings it back: letters that stand closer together, or to
/// the "…", are a few px.
const FAR: f64 = 64.0;

/// How many of a text's `all` clusters fit in a width, `least` at least. A long text is not measured
/// whole for each cut: from where it is surely too wide, tried by twice as many each time, one less
/// at a time. A width not known yet (infinite) says nothing of where that is.
fn fitting(all: usize, least: usize, width: f64, wide: &dyn Fn(usize) -> f64) -> usize {
    let too_wide = |&kept: &usize| {
        let its = wide(kept);
        its > width + FAR && its.is_finite()
    };
    let doubled = std::iter::successors(Some(16), |kept| Some(kept * 2));
    let mut kept = (doubled.take_while(|&kept| kept < all).find(too_wide)).unwrap_or(all);
    while kept > least && wide(kept) > width {
        kept -= 1;
    }
    kept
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
    shorter(&|text| measure.width(role, text), text, width, blanks)
}

/// `shortened`, once for whatever measures: the module a page loads has it a single time.
fn shorter(wide: &dyn Fn(&str) -> f64, text: &str, width: f64, blanks: bool) -> String {
    if wide(text) <= width {
        return text.to_string();
    }
    let ends = ends(text);
    let cut = |kept: usize| {
        let said = &text[..if kept == 0 { 0 } else { ends[kept - 1] }];
        let mut cut = if blanks { said } else { trim_end(said) }.to_string();
        cut.push(ELLIPSIS);
        cut
    };
    cut(fitting(ends.len(), 0, width, &|kept| wide(&cut(kept))))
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
    wrapped(&|text| measure.width(role, text), text, width, most)
}

/// `wrap`, once for whatever measures.
fn wrapped(wide: &dyn Fn(&str) -> f64, text: &str, width: f64, most: Option<usize>) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    let mut line = String::new();
    for word in words(text) {
        let tried = if line.is_empty() {
            word.to_string()
        } else {
            format!("{line} {word}")
        };
        if wide(&tried) <= width {
            line = tried;
            continue;
        }
        if !line.is_empty() {
            lines.push(line);
        }
        // What is left of the word: from a byte of it on, the clusters that end after that.
        let (mut from, all) = (0, ends(word));
        let mut ends = &all[..];
        while ends.len() > 1 {
            let cut = fitting(ends.len(), 1, width, &|kept| {
                wide(&word[from..ends[kept - 1]])
            });
            if cut == ends.len() {
                break;
            }
            lines.push(word[from..ends[cut - 1]].to_string());
            from = ends[cut - 1];
            ends = &ends[cut..];
        }
        line = word[from..].to_string();
    }
    if !line.is_empty() {
        lines.push(line);
    }
    match most {
        Some(0) => Vec::new(),
        Some(most) if lines.len() > most => {
            let last = format!("{} {}", lines[most - 1], lines[most]);
            lines.truncate(most);
            lines[most - 1] = shorter(wide, &last, width, false);
            lines
        }
        _ => lines,
    }
}
