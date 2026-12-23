//! The height of a card's text, Markdown as the card shows it (`.card-text` in apps/web's
//! main.css, rendered by lib/markdown.ts's markdown-it): its blocks one under another, each but the
//! first 0.45 em of its own font below the one before; a paragraph's lines of 1.375 its font's
//! size, a heading's of 1.25 (14, 13 and 12 px, the others the text's size, 600); lists 1.3 em
//! (bulleted) or 1.6 em (numbered) in, a task's box (10 px and 2 of margin) with the item 1.3 em
//! further out; a quote 2 px of border and 0.6 em in, slanted; code 5 px of padding over and under
//! its lines, which do not break; a rule 1 px. Bold is the font at 600 (the 700 asked for is drawn
//! by the 600 face, no bolder), inline code Geist Mono at 10 px with 3 px of padding each side.
//!
//! `crate::markdown` reads the text.
//!
//! Lengths in em are a browser's layout units, 1/64 px, cut down (4.95 px is 4.9375).
//!
//! Not laid out (`unported`): pictures, an empty list item and one whose first block is not text
//! (where its marker stands then), a block of code wider than the card where its height matters (a
//! scrollbar may take room under it), a table (its columns share the room by what is in them).

use std::cell::Cell;

use crate::markdown::{self, Mark, Span};

use super::flow::{Run, Why, cut, laid};
use super::measure::Measure;
use super::roles::{Family, Font};

/// The font a card's text is written in: Geist at 11 px, a code element's Geist Mono at 10.5.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) struct Base {
    pub family: Family,
    pub size: f64,
}

pub(super) const SANS: Base = Base {
    family: Family::Sans,
    size: 11.0,
};
pub(super) const MONO: Base = Base {
    family: Family::Mono,
    size: 10.5,
};

/// A length in em of a font's size, as a browser keeps it: in 1/64 px, cut down.
pub(super) fn em(em: f64, size: f64) -> f64 {
    cut(em * size)
}

/// A line of a paragraph: 1.375 its font's size (`leading-snug`).
const SNUG: f64 = 1.375;
/// A line of a heading (`.card-text h1…h6`).
const HEADING: f64 = 1.25;
/// The padding of a block of code over and under its lines, and beside them.
const PRE_PAD_Y: f64 = 5.0;
const PRE_PAD_X: f64 = 6.0;
/// The width of a task's box with its margin (`li input[type=checkbox]`).
const TASK_BOX: f64 = 12.0;
/// The size of inline code.
const CODE_SIZE: f64 = 10.0;

/// A block of the text.
#[derive(Debug)]
enum Block {
    /// A paragraph, or the text of a list item: its lines as the breaks make them, each its runs.
    Text(Vec<Vec<Run>>),
    /// A heading at its level (1 to 6), its lines.
    Heading(u8, Vec<Vec<Run>>),
    /// A list: numbered or not, its items.
    List(bool, Vec<Item>),
    Quote(Vec<Block>),
    /// A block of code: its lines.
    Code(Vec<String>),
    Rule,
}

#[derive(Debug, Default)]
struct Item {
    task: bool,
    blocks: Vec<Block>,
}

/// The style of the inline text being read.
#[derive(Default)]
struct Style {
    strong: usize,
    em: usize,
    quote: usize,
    heading: Option<u8>,
}

impl Style {
    fn font(&self, base: Base, code: bool) -> Font {
        let bold = self.strong > 0 || self.heading.is_some();
        let size = match self.heading {
            Some(1) => 14.0,
            Some(2) => 13.0,
            Some(3) => 12.0,
            _ => base.size,
        };
        Font {
            family: if code { Family::Mono } else { base.family },
            weight: if bold { 600 } else { 400 },
            size: if code { CODE_SIZE } else { size },
        }
    }

    fn run(&self, base: Base, text: &str, code: bool) -> Run {
        Run {
            text: text.to_string(),
            font: self.font(base, code),
            italic: self.em > 0 || self.quote > 0,
            strong: self.strong > 0,
            code,
            atom: None,
        }
    }
}

/// A text's runs, by the lines its breaks make.
fn lines_of(text: &[Span], base: Base, style: &mut Style) -> Result<Vec<Vec<Run>>, Why> {
    let mut lines = vec![Vec::new()];
    for span in text {
        let line = lines.last_mut().expect("a line");
        match span {
            Span::Text(said) => line.push(style.run(base, said, false)),
            Span::Code(said) => line.push(style.run(base, said, true)),
            Span::Break => lines.push(Vec::new()),
            Span::Picture(_) => return Err("a picture"),
            Span::Open(Mark::Strong) => style.strong += 1,
            Span::Close(Mark::Strong) => style.strong -= 1,
            Span::Open(Mark::Slanted) => style.em += 1,
            Span::Close(Mark::Slanted) => style.em -= 1,
            Span::Open(Mark::Struck | Mark::Link(_))
            | Span::Close(Mark::Struck | Mark::Link(_)) => {}
        }
    }
    Ok(lines)
}

/// The blocks of a text with the font of each of their runs.
fn styled(blocks: &[markdown::Block], base: Base, style: &mut Style) -> Result<Vec<Block>, Why> {
    let block = |block: &markdown::Block| -> Result<Block, Why> {
        Ok(match block {
            markdown::Block::Paragraph(text) => Block::Text(lines_of(text, base, style)?),
            markdown::Block::Heading(level, text) => {
                style.heading = Some(*level);
                let lines = lines_of(text, base, style)?;
                style.heading = None;
                Block::Heading(*level, lines)
            }
            markdown::Block::Rule => Block::Rule,
            // Each line ends with a line break; a last line without one is a line too.
            markdown::Block::Code(text) => {
                let lines = text.split_inclusive('\n');
                let line = |line: &str| line.strip_suffix('\n').unwrap_or(line).to_string();
                Block::Code(lines.map(line).collect())
            }
            markdown::Block::Quote(blocks) => {
                style.quote += 1;
                let blocks = styled(blocks, base, style)?;
                style.quote -= 1;
                Block::Quote(blocks)
            }
            markdown::Block::List(list) => {
                let mut items = Vec::new();
                for item in &list.items {
                    let task = item.task.is_some();
                    let mut blocks = styled(&item.blocks, base, style)?;
                    if task && let Some(Block::Text(lines)) = blocks.first_mut() {
                        let mut mark = style.run(base, "", false);
                        mark.atom = Some(TASK_BOX);
                        lines[0].splice(0..0, [mark, style.run(base, " ", false)]);
                    }
                    items.push(Item { task, blocks });
                }
                Block::List(list.from.is_some(), items)
            }
            markdown::Block::Table(..) => return Err("a table"),
        })
    };
    blocks.iter().map(block).collect()
}

/// How far a text reaches at a size of its card that its room was not made for: to the right, from
/// the left edge of the card's padding box, and how many of its blocks of code are wider than what
/// is there, which scroll.
#[derive(Default)]
pub(super) struct Reach {
    pub right: Cell<f64>,
    pub scrolled: Cell<usize>,
}

impl Reach {
    /// Something of the card ends there.
    pub fn to(&self, right: f64) {
        self.right.set(self.right.get().max(right));
    }
}

/// How the text is laid out: by whom it is measured, its font, how far down it may stop.
struct Layout<'m, 'c> {
    measure: &'m Measure<'c>,
    base: Base,
    /// Past this height the card is as tall as it may be: the rest need not be laid out.
    most: f64,
    /// How far it reaches, where the card may be smaller than its text.
    reach: Option<&'m Reach>,
}

impl Layout<'_, '_> {
    /// The lines of a paragraph's text at a width, each line of the text (between its breaks) one
    /// at least.
    fn text(&self, lines_of: &[Vec<Run>], left: f64, width: f64, line: f64) -> Result<f64, Why> {
        let most = ((self.most / line).ceil() as usize).saturating_add(1);
        let mut over = 0.0;
        let mut height = 0.0;
        // What stands after the last break is a line where there is something to see.
        let seen = |run: &Run| {
            run.code || run.atom.is_some() || !run.text.chars().all(super::flow::collapses)
        };
        let last = lines_of.last().is_some_and(|runs| runs.iter().any(seen));
        let lines_of = &lines_of[..lines_of.len() - usize::from(!last)];
        for runs in lines_of {
            let joined: String = runs.iter().map(|run| run.text.as_str()).collect();
            if super::flow::breaks_otherwise(&joined) {
                return Err("a text the browsers break by rules the core does not follow");
            }
            let widest = self.reach.map(|_| &mut over);
            let count = laid(self.measure, runs, width, true, most, widest)?;
            height += count.max(1) as f64 * line;
            if height > self.most {
                break;
            }
        }
        if let Some(reach) = self.reach {
            reach.to(left + over);
        }
        Ok(height)
    }

    /// Blocks one under another, their left edge `left` from the card's.
    fn blocks(&self, blocks: &[Block], left: f64, width: f64, top: bool) -> Result<f64, Why> {
        let mut height = 0.0;
        for (at, block) in blocks.iter().enumerate() {
            if top && at > 0 {
                height += em(0.45, self.size_of(block));
            }
            height += self.block(block, left, width)?;
            if height > self.most {
                break;
            }
        }
        Ok(height)
    }

    /// What stands `indent` in: its left edge and its width, no less than nothing.
    fn within(&self, left: f64, width: f64, indent: f64) -> (f64, f64) {
        if let Some(reach) = self.reach {
            reach.to(left + indent);
        }
        (left + indent, (width - indent).max(0.0))
    }

    /// The font size of a block, which its margin is in em of.
    fn size_of(&self, block: &Block) -> f64 {
        match block {
            Block::Heading(1, _) => 14.0,
            Block::Heading(2, _) => 13.0,
            Block::Heading(3, _) => 12.0,
            _ => self.base.size,
        }
    }

    fn block(&self, block: &Block, left: f64, width: f64) -> Result<f64, Why> {
        let size = self.base.size;
        match block {
            Block::Text(lines_of) => self.text(lines_of, left, width, size * SNUG),
            Block::Heading(_, lines_of) => {
                let size = self.size_of(block);
                self.text(lines_of, left, width, size * HEADING)
            }
            Block::List(numbered, items) => {
                let indent = em(if *numbered { 1.6 } else { 1.3 }, size);
                let (left, inner) = self.within(left, width, indent);
                let mut height = 0.0;
                for item in items {
                    let first = item.blocks.first().ok_or("an empty list item")?;
                    if !matches!(first, Block::Text(_) | Block::List(..)) {
                        return Err("a list item whose first block is no text");
                    }
                    let out = if item.task { em(1.3, size) } else { 0.0 };
                    height += self.blocks(&item.blocks, left - out, inner + out, false)?;
                    if height > self.most {
                        break;
                    }
                }
                Ok(height)
            }
            Block::Quote(blocks) => {
                let (left, width) = self.within(left, width, 2.0 + em(0.6, size));
                self.blocks(blocks, left, width, false)
            }
            Block::Code(lines_of) => {
                if let Some(reach) = self.reach {
                    reach.to(left + 2.0 * PRE_PAD_X);
                }
                let font = Font {
                    family: Family::Mono,
                    weight: 400,
                    size: CODE_SIZE,
                };
                for line in lines_of {
                    let wide = self
                        .measure
                        .width_in(font, line)
                        .ok_or("code in what the core's fonts do not draw")?;
                    if wide > width - 2.0 * PRE_PAD_X {
                        let reach = self.reach.ok_or(WIDE_CODE)?;
                        reach.scrolled.set(reach.scrolled.get() + 1);
                        break;
                    }
                }
                Ok(2.0 * PRE_PAD_Y + lines_of.len() as f64 * size * SNUG)
            }
            Block::Rule => Ok(1.0),
        }
    }
}

/// Whether blocks hold code: a block of it, or inline code in a text.
fn has_code(blocks: &[Block]) -> bool {
    let in_text = |lines: &[Vec<Run>]| lines.iter().flatten().any(|run| run.code);
    blocks.iter().any(|block| match block {
        Block::Code(_) => true,
        Block::Text(lines) | Block::Heading(_, lines) => in_text(lines),
        Block::List(_, items) => items.iter().any(|item| has_code(&item.blocks)),
        Block::Quote(blocks) => has_code(blocks),
        Block::Rule => false,
    })
}

/// Why a block of code is not laid out whose card is as tall as its text.
pub(super) const WIDE_CODE: Why = "a block of code wider than the card";

/// Where a card's text stands: its left edge from the card's, its width, how far down it may stop
/// (the card is as tall as it may be), and how far it reaches, where that matters.
#[derive(Clone, Copy)]
pub(super) struct Room<'r> {
    pub left: f64,
    pub width: f64,
    pub most: f64,
    pub reach: Option<&'r Reach>,
}

/// The height of a card's text laid out at its place in a font. `Err` says what the core does not
/// lay out yet.
pub(super) fn height(measure: &Measure, text: &str, base: Base, at: Room) -> Result<f64, Why> {
    let blocks = styled(&markdown::read(text), base, &mut Style::default())?;
    if base == MONO && has_code(&blocks) {
        // Measured 2026-12-21: 10 px code in 10.5 px Geist Mono makes WebKit's lines 0.16 px
        // taller than their line height, Chromium's not.
        return Err(
            "code in a code element's text, whose lines WebKit makes taller than Chromium does",
        );
    }
    Layout {
        measure,
        base,
        most: at.most,
        reach: at.reach,
    }
    .blocks(&blocks, at.left, at.width, true)
}
