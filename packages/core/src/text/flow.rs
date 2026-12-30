//! Lines as the browsers break the text of a card (`white-space: normal`), in runs of their own
//! fonts: a paragraph of Markdown with bold, slanted and code in it, a name, a row. Not where
//! `scene/text.ts` breaks a line of one font for the export: at the blanks CSS collapses (not at a
//! no-break space), and between characters where the browsers do (`breaks.rs`). A piece too long
//! for a line stays one line unless `anywhere` (`overflow-wrap: anywhere`), which breaks it between
//! clusters. `scene/textFlow.ts` of apps/web has the same, which holds it against a browser.
//!
//! A line is as wide as its runs, each shaped apart where its font changes (a browser shapes the
//! text of one font across the elements it is in), its blanks collapsed to one space in the font
//! of the first, a blank at its end hanging; inline code has its padding where it starts and where
//! it ends, a task's box is as wide as it is.

use std::cell::Cell;

use unicode_segmentation::UnicodeSegmentation;

use super::breaks::may_break;
use super::roles::Font;

/// A run of a paragraph in one style.
#[derive(Clone, Debug)]
pub(super) struct Run {
    pub text: String,
    pub font: Font,
    /// Slanted (`em`, a quote): synthesised, as wide, but shaped apart from upright text.
    pub italic: bool,
    /// Room before and after it, where it starts and where it ends: inline code's padding.
    pub pad: f64,
    /// Something as wide in the line instead of a text, with its margin: a task's box.
    pub atom: Option<f64>,
}

impl Run {
    pub fn plain(text: &str, font: Font) -> Self {
        Run {
            text: text.to_string(),
            font,
            italic: false,
            pad: 0.0,
            atom: None,
        }
    }
}

/// Why a text is not laid out (`unported`).
pub(super) type Why = &'static str;

/// What a text of one font and slant is measured with.
pub(super) type RunWidth<'m> = &'m dyn Fn(Font, bool, &str) -> Result<f64, Why>;

/// The sign for an atom in the text.
const ATOM: char = '\u{fffc}';
const SOFT_HYPHEN: char = '\u{ad}';
/// What a browser shows at the end of a line broken at a soft hyphen.
const HYPHEN: char = '-';

/// Whether a character is a blank CSS collapses and breaks a line at (`white-space: normal`).
pub(super) fn collapses(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n')
}

/// A range of a text, in bytes.
type Range = (usize, usize);

/// A piece of a text between the places a line may break: where the first blank before it is
/// (collapsed to one space where it joins a line), and its range.
#[derive(Clone, Copy, Debug)]
struct Piece {
    blank: Option<usize>,
    range: Range,
}

/// A text's pieces between the places a line may break.
fn pieces(text: &str) -> Vec<Piece> {
    let clusters: Vec<(usize, char, bool)> = text
        .grapheme_indices(true)
        .map(|(at, cluster)| {
            let first = cluster.chars().next().expect("a cluster");
            (at, first, cluster.chars().all(collapses))
        })
        .collect();
    let near = |at: Option<usize>| at.and_then(|at| clusters.get(at)).map(|&(_, c, _)| c);
    let mut pieces = Vec::new();
    let mut start: Option<usize> = None;
    let mut blank: Option<usize> = None;
    for (i, &(at, first, is_blank)) in clusters.iter().enumerate() {
        let breaks = |before: char| {
            is_blank || may_break(near(i.checked_sub(2)), before, first, near(Some(i + 1)))
        };
        if let Some(from) = start
            && near(i.checked_sub(1)).is_some_and(breaks)
        {
            pieces.push(Piece {
                blank: blank.take(),
                range: (from, at),
            });
            start = None;
        }
        if is_blank {
            blank.get_or_insert(at);
        } else {
            start.get_or_insert(at);
        }
    }
    if let Some(from) = start {
        pieces.push(Piece {
            blank,
            range: (from, text.len()),
        });
    }
    pieces
}

/// What a line has of a run, without the blanks at its ends.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Part {
    /// The run, by its place.
    pub run: usize,
    pub text: String,
    /// From the line's left end.
    pub x: f64,
    pub width: f64,
    /// Whether the run starts here, and ends here: where it has its padding.
    pub starts: bool,
    pub ends: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub(super) struct Line {
    pub parts: Vec<Part>,
    pub width: f64,
}

/// A paragraph's runs as one text, and where each starts in it.
struct Joined<'r> {
    text: String,
    from: Vec<usize>,
    runs: &'r [Run],
    measure: RunWidth<'r>,
    /// Whether the clusters were asked for (`room_of`).
    asked: Cell<bool>,
}

impl<'r> Joined<'r> {
    fn of(runs: &'r [Run], measure: RunWidth<'r>) -> Self {
        let mut text = String::new();
        let mut from = vec![0];
        for run in runs {
            if run.atom.is_some() {
                text.push(ATOM);
            } else {
                text.push_str(&run.text);
            }
            from.push(text.len());
        }
        Joined {
            text,
            from,
            runs,
            measure,
            asked: Cell::new(false),
        }
    }

    /// How wide a line is that may be too wide. Where that is not known yet, a client is asked for the
    /// clusters of all of the text besides, once: from the next round on `Measure` says of any line
    /// about how wide it is, and all of them are asked for together. Else a text in ideographs has
    /// one line more in each round.
    fn room_of(&self, ranges: &[Range]) -> Result<f64, Why> {
        let width = self.line(ranges, None)?;
        if width.is_infinite() && !self.asked.replace(true) {
            for run in self.runs.iter().filter(|run| run.atom.is_none()) {
                for cluster in run.text.graphemes(true) {
                    if !cluster.chars().all(collapses) {
                        (self.measure)(run.font, run.italic, cluster)?;
                    }
                }
            }
        }
        Ok(width)
    }

    /// How wide a line of ranges of the text is, and, where they are asked for, its parts where
    /// they stand.
    fn line(&self, ranges: &[Range], mut parts: Option<&mut Vec<Part>>) -> Result<f64, Why> {
        let (first, last) = (ranges[0].0, ranges[ranges.len() - 1].1);
        let mut width = 0.0;
        // The text of one font being gathered, and its run's font and slant.
        let mut said = String::new();
        let mut style: Option<(Font, bool)> = None;
        let wide = |style: Option<(Font, bool)>, said: &str| match style {
            Some((font, italic)) if !said.is_empty() => (self.measure)(font, italic, said),
            _ => Ok(0.0),
        };
        // The run the line's last part is of, whose font a hyphen at its end is in.
        let mut ended = None;
        for (at, run) in self.runs.iter().enumerate() {
            let (from, to) = (self.from[at], self.from[at + 1]);
            let mut inside = ranges
                .iter()
                .filter(|&&(start, end)| start < to && from < end)
                .peekable();
            if inside.peek().is_none() {
                continue;
            }
            let starts = from >= first;
            // The blanks a text ends in hang after its end.
            let hangs = || to == self.text.len() && self.text[last..].chars().all(collapses);
            let ends = last >= to || hangs();
            if let Some(atom) = run.atom {
                width += up(wide(style, &said)?);
                said.clear();
                style = None;
                if let Some(parts) = parts.as_deref_mut() {
                    parts.push(Part {
                        run: at,
                        text: String::new(),
                        x: width,
                        width: atom,
                        starts,
                        ends,
                    });
                }
                ended = Some(at);
                width += atom;
                continue;
            }
            if style != Some((run.font, run.italic)) || run.pad > 0.0 {
                width += up(wide(style, &said)?);
                said.clear();
                style = Some((run.font, run.italic));
            }
            if starts {
                width += run.pad;
            }
            let before = said.len();
            for &(start, end) in inside {
                let shown = self.text[start.max(from)..end.min(to)].chars();
                said.extend(shown.map(|c| if collapses(c) { ' ' } else { c }));
            }
            let own = &said[before..];
            let lead = own.len() - own.trim_start_matches(' ').len();
            let shown = own.trim_end_matches(' ').len();
            if shown > 0 {
                ended = Some(at);
                if let Some(parts) = parts.as_deref_mut() {
                    let x = wide(style, &said[..before + lead])?;
                    parts.push(Part {
                        run: at,
                        text: own[lead..shown].to_string(),
                        x: width + x,
                        width: wide(style, &said[..before + shown])? - x,
                        starts,
                        ends,
                    });
                }
            }
            if run.pad > 0.0 {
                width += up(wide(style, &said)?);
                said.clear();
                style = None;
            }
            if ends {
                width += run.pad;
            }
        }
        width += up(wide(style, &said)?);
        // A soft hyphen shows where a line ends in one.
        if last < self.text.len()
            && self.text[..last].ends_with(SOFT_HYPHEN)
            && let Some(run) = ended.map(|at| &self.runs[at])
        {
            let hyphen = (self.measure)(run.font, run.italic, &HYPHEN.to_string())?;
            if let Some(end) = parts.and_then(|parts| parts.last_mut()) {
                end.text.push(HYPHEN);
                end.width += hyphen;
            }
            width += hyphen;
        }
        Ok(width)
    }

    /// The lines of a width, each its ranges of the text: broken where they may break, greedily; a
    /// piece too long for a line alone broken between clusters when `anywhere`, as many as fit on
    /// each line, one at least. At most `most` of them.
    fn broken(&self, width: f64, anywhere: bool, most: usize) -> Result<Vec<Vec<Range>>, Why> {
        let mut lines: Vec<Vec<Range>> = Vec::new();
        let mut line: Vec<Range> = Vec::new();
        for Piece { blank, range } in pieces(&self.text) {
            if lines.len() >= most {
                return Ok(lines);
            }
            // On a line without an end all pieces are: tried one after the other each is measured
            // with all before it.
            if width.is_infinite() {
                if !line.is_empty() {
                    line.extend(blank.map(|blank| (blank, blank + 1)));
                }
                line.push(range);
                continue;
            }
            let mut tried = line.clone();
            if !line.is_empty()
                && let Some(blank) = blank
            {
                tried.push((blank, blank + 1));
            }
            tried.push(range);
            if line.is_empty() || fits(self.room_of(&tried)?, width) {
                line = tried;
            } else {
                lines.push(std::mem::replace(&mut line, vec![range]));
            }
            while anywhere && line.len() == 1 && !fits(self.room_of(&line)?, width) {
                let (start, end) = line[0];
                let ends: Vec<usize> = self.text[start..end]
                    .grapheme_indices(true)
                    .map(|(at, cluster)| start + at + cluster.len())
                    .collect();
                if ends.len() <= 1 {
                    break;
                }
                let (mut fit, mut over) = (1, ends.len());
                while over - fit > 1 {
                    let middle = (fit + over) / 2;
                    if fits(self.room_of(&[(start, ends[middle - 1])])?, width) {
                        fit = middle;
                    } else {
                        over = middle;
                    }
                }
                lines.push(vec![(start, ends[fit - 1])]);
                line = vec![(ends[fit - 1], end)];
                if lines.len() >= most {
                    return Ok(lines);
                }
            }
        }
        if !line.is_empty() {
            if width.is_infinite() {
                self.room_of(&line)?;
            }
            lines.push(line);
        }
        lines.truncate(most);
        Ok(lines)
    }
}

/// Whether a line of a width fits in a room: up to one of the browsers' layout units over it, 1/64 px
/// (measured 2026-12-21, Chromium and WebKit alike: 0.0128 px over the room fits, 0.016 px over
/// does not).
pub(super) fn fits(width: f64, room: f64) -> bool {
    width <= room + 1.0 / 64.0
}

/// A length in the browsers' layout units, 1/64 px, cut down.
pub(super) fn cut(length: f64) -> f64 {
    (length * 64.0).floor() / 64.0
}

/// How wide the text of one font is in a line, in the same units: made up to the next (measured
/// 2026-12-22, Chromium and Firefox: a word of 80.4913 px is 80.5 px wide).
pub(super) fn up(length: f64) -> f64 {
    (length * 64.0).ceil() / 64.0
}

/// `flow`: a paragraph's runs in lines of at most a width, broken inside a word where it must be,
/// each run of a line where it stands.
pub(super) fn flow(runs: &[Run], width: f64, measure: RunWidth) -> Result<Vec<Line>, Why> {
    lines(runs, width, true, measure)
}

/// The same; without `anywhere` a piece too long for a line stays whole, as a card's name has it.
pub(super) fn lines(
    runs: &[Run],
    width: f64,
    anywhere: bool,
    measure: RunWidth,
) -> Result<Vec<Line>, Why> {
    let joined = Joined::of(runs, measure);
    let mut lines = Vec::new();
    for ranges in joined.broken(width, anywhere, usize::MAX)? {
        let mut parts = Vec::new();
        let width = joined.line(&ranges, Some(&mut parts))?;
        lines.push(Line { parts, width });
    }
    Ok(lines)
}

/// How many lines a paragraph's runs take at a width, `most` at most; without `anywhere` a word too
/// long for a line stays whole. `over` is made as wide as the widest line that no break makes
/// narrow enough.
pub(super) fn laid(
    measure: RunWidth,
    runs: &[Run],
    width: f64,
    anywhere: bool,
    most: usize,
    over: Option<&mut f64>,
) -> Result<usize, Why> {
    let joined = Joined::of(runs, measure);
    let lines = joined.broken(width, anywhere, most)?;
    if let Some(over) = over {
        // A line of one piece, or of one cluster of it, is as narrow as it gets.
        let alone = |&(start, end): &Range| {
            !anywhere || joined.text[start..end].graphemes(true).nth(1).is_none()
        };
        for line in lines
            .iter()
            .filter(|line| line.len() == 1 && alone(&line[0]))
        {
            let wide = joined.line(line, None)?;
            if !fits(wide, width) {
                *over = over.max(up(wide));
            }
        }
    }
    Ok(lines.len())
}

/// How many clusters are measured together to say how wide one of them is: a long text's, each with
/// all before it, would be the square of its length.
const TOGETHER: usize = 64;

/// `widestCluster`: the least width a paragraph may have (`min-content`): that of its widest
/// cluster, as it stands beside the one after it, with a run's padding where it starts or ends.
pub(super) fn widest_cluster(runs: &[Run], measure: RunWidth) -> Result<f64, Why> {
    let mut widest: f64 = 0.0;
    for part in flow(runs, f64::INFINITY, measure)?
        .iter()
        .flat_map(|line| &line.parts)
    {
        let run = &runs[part.run];
        if part.text.is_empty() {
            widest = widest.max(part.width);
            continue;
        }
        let wide = |text: &str| measure(run.font, run.italic, text);
        let clusters: Vec<(usize, &str)> = part
            .text
            .grapheme_indices(true)
            .filter(|(_, cluster)| !cluster.chars().all(collapses))
            .collect();
        // Where a cluster starts in the text from `start` on: how wide that is up to its end,
        // without it alone.
        let from = |(at, cluster): (usize, &str), start: usize| -> Result<f64, Why> {
            if at == start {
                return Ok(0.0);
            }
            Ok(wide(&part.text[start..at + cluster.len()])? - wide(cluster)?)
        };
        for (i, &(at, cluster)) in clusters.iter().enumerate() {
            let next = clusters.get(i + 1);
            let start = clusters[i - i % TOGETHER].0;
            let mut its = match next {
                Some(&next) if next.0 == at + cluster.len() => {
                    from(next, start)? - from((at, cluster), start)?
                }
                _ => wide(cluster)?,
            };
            if i == 0 && part.starts {
                its += run.pad;
            }
            if next.is_none() && part.ends {
                its += run.pad;
            }
            widest = widest.max(its);
        }
    }
    Ok(widest)
}
