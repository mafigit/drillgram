//! A card's text as the canvas shows it (`.card-text` in apps/web's main.css, rendered by
//! lib/markdown.ts's markdown-it), as `scene/cardText.ts` of apps/web lays it out: each run where
//! the browser has it, in its own weight and slant, with the bullets and numbers of lists, the
//! ground of code, a quote's bar, rules and tables, for a live picture (`card_text`); and how tall
//! it is, for a card's room (`height`).
//!
//! Its blocks stand one under another, each but the first 0.45 em of its own font below the one
//! before; a paragraph's lines are 1.375 its font's size, a heading's 1.25 (14, 13 and 12 px, the
//! others the text's size, 600); lists 1.3 em (bulleted) or 1.6 em (numbered) in, a task's box
//! (10 px and 2 of margin) where a bullet is; a quote 2 px of border and 0.6 em in, slanted; code
//! 5 px of padding over and under its lines, which do not break; a rule 1 px. Bold is 700, which
//! the 600 face draws, no bolder; inline code Geist Mono at 10 px with 3 px of padding each side.
//!
//! `crate::markdown` reads the text. Lengths in em are a browser's layout units, 1/64 px, cut down
//! (4.95 px is 4.9375).
//!
//! In a picture a task's box and wide code are drawn plainly, without the machine's own look or a
//! bar, and a picture (`![…](…)`) is only its words: how large it is nobody knows before it is
//! loaded. How tall a card is made is said only where every browser agrees (`unported` elsewhere):
//! not with pictures, a table, an empty list item or one whose first block is not text (where its
//! marker stands then), a block of code wider than a card whose height matters (a scrollbar may
//! take room under it), nor for a text the browsers break by rules of their own.

use std::cell::Cell;
use std::rc::Rc;

use crate::display::picture::Area;
use crate::display::{Font as ItemFont, Item, MUTED, Paint, RunLink, plain_lines, token};
use crate::markdown::{self, Align as Column, Block, List, Mark, Span};
use crate::model::Point;

use super::flow::{
    Line, Part, Run, RunWidth, Why, breaks_otherwise, collapses, cut, flow, laid, up,
    widest_cluster,
};
use super::itemise::{Source, blanks, runs};
use super::measure::Measure;
use super::roles::{Family, Font, Role};

/// Where the sentences of a text stand in their room.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Align {
    Start,
    Middle,
    End,
}

/// What a card's text is written in: its font, its size and where its sentences stand.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct TextLook {
    family: Family,
    pub size: f64,
    align: Align,
    /// The room the canvas keeps around it, in which it still shows what reaches out of the text.
    pad: Point,
    /// A rule of it reaches through that room, to the card's border: a code element's.
    rules_out: bool,
}

const fn look(family: Family, size: f64, align: Align, pad_x: f64, pad_y: f64) -> TextLook {
    TextLook {
        family,
        size,
        align,
        pad: Point { x: pad_x, y: pad_y },
        rules_out: matches!(family, Family::Mono),
    }
}

/// A card's description, a classifier's and a table's under their rows, a sticky note's text, a
/// code element's members.
pub(crate) const CARD_TEXT: TextLook = look(Family::Sans, 11.0, Align::Middle, 0.0, 0.0);
pub(crate) const PART_TEXT: TextLook = look(Family::Sans, 11.0, Align::Start, 12.0, 6.0);
pub(crate) const NOTE_TEXT: TextLook = look(Family::Sans, 13.0, Align::Start, 0.0, 0.0);
pub(crate) const CODE_TEXT: TextLook = look(Family::Mono, 10.5, Align::Start, 12.0, 6.0);

/// The height of a line, in its font's size.
const LINE: f64 = 1.375;
const HEADING_LINE: f64 = 1.25;
/// Over each block but the first, in its own font's size.
const GAP: f64 = 0.45;
const BULLETED: f64 = 1.3;
const NUMBERED: f64 = 1.6;
const QUOTE_BAR: f64 = 2.0;
const QUOTE_GAP: f64 = 0.6;
const CODE_SIZE: f64 = 10.0;
const CODE_PAD: f64 = 3.0;
const CODE_RADIUS: f64 = 6.0;
const BLOCK_PAD_X: f64 = 6.0;
const BLOCK_PAD_Y: f64 = 5.0;
const BLOCK_RADIUS: f64 = 6.0;
/// As wide as so many letters is a tab in a block of code.
const TAB: f64 = 4.0;
const TABLE_SIZE: f64 = 10.0;
const TABLE_PAD_X: f64 = 4.0;
const TABLE_PAD_Y: f64 = 1.0;
const TASK_SIZE: f64 = 10.0;
const TASK_GAP: f64 = 2.0;
const TASK_RADIUS: f64 = 2.5;
const TASK_PALE: f64 = 0.4;
const TASK_TICK: &str = "M2.2 5.2L4.2 7.2L7.8 3";
const BORDER: Paint = token("border");
const GROUND: Paint = token("muted");
const INK: Paint = token("card-foreground");

/// How far the letters of Geist reach over their line and under it, in whole pixels as the
/// browsers take them.
fn above(size: f64) -> f64 {
    crate::js::round(1.005 * size)
}

fn under(size: f64) -> f64 {
    crate::js::round(0.295 * size)
}

/// Where the letters of a line stand, from its top: in its middle, the room over them in whole
/// pixels.
pub(crate) fn baseline(size: f64, line: f64) -> f64 {
    ((line - above(size) - under(size)) / 2.0).floor() + above(size)
}

/// How the words being read are set.
#[derive(Clone, Debug)]
struct Style {
    font: Font,
    italic: bool,
    align: Align,
    colour: Paint,
    struck: bool,
    href: Option<String>,
}

impl Style {
    /// The same in another size.
    fn sized(&self, size: f64) -> Style {
        let mut style = self.clone();
        style.font.size = size;
        style
    }

    /// The same as code: smaller, in the monospaced font.
    fn code(&self) -> Style {
        let mut style = self.sized(CODE_SIZE);
        style.font.family = Family::Mono;
        style
    }

    /// The same bold, in the ink of a name.
    fn bold(&self, weight: u16) -> Style {
        let mut style = self.clone();
        style.font.weight = weight;
        style.colour = INK;
        style
    }
}

/// The runs of a line of a text, and how each is set.
#[derive(Default)]
struct Written {
    runs: Vec<Run>,
    styles: Vec<Rc<Style>>,
}

impl Written {
    fn put(&mut self, at: usize, text: &str, style: &Rc<Style>, pad: f64, atom: Option<f64>) {
        let run = Run {
            italic: style.italic,
            pad,
            atom,
            ..Run::plain(text, style.font)
        };
        self.runs.insert(at, run);
        self.styles.insert(at, style.clone());
    }

    fn push(&mut self, text: &str, style: &Rc<Style>, pad: f64) {
        self.put(self.runs.len(), text, style, pad, None);
    }

    /// Whether there is something to see in it.
    fn seen(&self) -> bool {
        let seen =
            |run: &Run| run.pad > 0.0 || run.atom.is_some() || !run.text.chars().all(collapses);
        self.runs.iter().any(seen)
    }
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

/// What is asked where only the height of a text is: nothing is drawn, and what the browsers do
/// not agree on is refused.
#[derive(Clone, Copy)]
struct Heights<'m> {
    /// Past this height the card is as tall as it may be: the rest need not be laid out.
    most: f64,
    /// How far it reaches, where the card may be smaller than its text.
    reach: Option<&'m Reach>,
    /// The text is a code element's.
    members: bool,
}

/// A block laid out: how tall it is, and where the letters of its first line stand.
#[derive(Clone, Copy)]
struct Laid {
    height: f64,
    first: Option<f64>,
}

struct Layout<'m> {
    measure: RunWidth<'m>,
    heights: Option<Heights<'m>>,
    /// How far a rule reaches out of the text.
    rule_out: f64,
    items: Vec<Item>,
    /// Whether it reaches out of its width: a table with too many columns.
    wide: bool,
    /// Whether it has pictures, which are not drawn.
    pictures: bool,
}

/// Why a block of code is not laid out whose card is as tall as its text.
pub(super) const WIDE_CODE: Why = "a block of code wider than the card";

impl Layout<'_> {
    /// Refuses what every browser does its own way, where how tall the text is matters.
    fn refused(&self, why: Why) -> Result<(), Why> {
        self.heights.map_or(Ok(()), |_| Err(why))
    }

    fn reaches(&self, right: f64) {
        if let Some(reach) = self.heights.and_then(|heights| heights.reach) {
            reach.to(right);
        }
    }

    /// Whether it is taller already than anyone asks.
    fn enough(&self, height: f64) -> bool {
        self.heights.is_some_and(|heights| height > heights.most)
    }

    fn draw(&mut self, item: impl FnOnce() -> Item) {
        if self.heights.is_none() {
            self.items.push(item());
        }
    }

    fn width(&self, text: &str, style: &Style) -> Result<f64, Why> {
        (self.measure)(style.font, style.italic, text)
    }

    /// Blocks one under another; a text's own with room between them (`apart`). Beside a list's mark,
    /// whose letters stand `mark` under its line's top, the first with a line makes room for it.
    fn blocks(
        &mut self,
        blocks: &[Block],
        at: Point,
        width: f64,
        style: &Style,
        apart: bool,
        mark: f64,
    ) -> Result<Laid, Why> {
        let mut height = 0.0;
        let mut first = None;
        for (i, block) in blocks.iter().enumerate() {
            if apart && i > 0 {
                height += cut(GAP * size_of(block, style));
            }
            let top = Point {
                y: at.y + height,
                ..at
            };
            let before = self.items.len();
            let laid = self.block(block, top, width, style)?;
            if let (None, Some(own)) = (first, laid.first) {
                let down = (mark - own).max(0.0);
                if down > 0.0 {
                    let its = self.items[before..].iter_mut();
                    its.for_each(|one| lower(one, down));
                }
                height += down;
                first = Some(height + own);
            }
            height += laid.height;
            if self.enough(height) {
                break;
            }
        }
        Ok(Laid { height, first })
    }

    fn block(&mut self, block: &Block, at: Point, width: f64, style: &Style) -> Result<Laid, Why> {
        match block {
            Block::Paragraph(text) => self.text(text, at, width, style, LINE, None),
            Block::Heading(_, text) => {
                let style = style.sized(size_of(block, style)).bold(600);
                self.text(text, at, width, &style, HEADING_LINE, None)
            }
            Block::Rule => {
                let out = self.rule_out;
                self.draw(|| Item::rect(at.x - out, at.y, width + 2.0 * out, 1.0).fill(BORDER));
                Ok(Laid {
                    height: 1.0,
                    first: None,
                })
            }
            Block::Code(text) => self.code(text, at, width, style),
            Block::Quote(blocks) => {
                let indent = QUOTE_BAR + cut(QUOTE_GAP * style.font.size);
                self.reaches(at.x + indent);
                let mut its = style.clone();
                its.italic = true;
                its.align = Align::Start;
                let before = self.items.len();
                let left = Point {
                    x: at.x + indent,
                    ..at
                };
                let laid =
                    self.blocks(blocks, left, (width - indent).max(0.0), &its, false, 0.0)?;
                if self.heights.is_none() {
                    let bar = Item::rect(at.x, at.y, QUOTE_BAR, laid.height).fill(BORDER);
                    self.items.insert(before, bar);
                }
                Ok(laid)
            }
            Block::List(list) => {
                let mut its = style.clone();
                its.align = Align::Start;
                self.list(list, at, width, &its)
            }
            Block::Table(rows, aligns) => {
                self.refused("a table")?;
                self.table(rows, aligns, at, width, &style.sized(TABLE_SIZE))
            }
        }
    }

    /// A text's runs, a line of them for each of its own.
    fn runs(&mut self, spans: &[Span], base: &Style) -> Result<Vec<Written>, Why> {
        let mut lines = vec![Written::default()];
        let mut style = Rc::new(base.clone());
        let mut open = Vec::new();
        for span in spans {
            let line = lines.last_mut().expect("a line");
            match span {
                Span::Text(said) => line.push(said, &style, 0.0),
                Span::Code(said) => {
                    self.refused_in_members()?;
                    line.push(said, &Rc::new(style.code()), CODE_PAD);
                }
                Span::Picture(words) => {
                    self.refused("a picture")?;
                    self.pictures = true;
                    line.push(words, &style, 0.0);
                }
                Span::Break => lines.push(Written::default()),
                Span::Close(_) => style = open.pop().expect("a mark closes that was opened"),
                Span::Open(mark) => {
                    let mut its = (*style).clone();
                    match mark {
                        Mark::Strong => its = its.bold(700),
                        Mark::Slanted => its.italic = true,
                        Mark::Struck => its.struck = true,
                        Mark::Link(href) => {
                            its.colour = token("primary");
                            its.href = Some(href.clone());
                        }
                    }
                    open.push(std::mem::replace(&mut style, Rc::new(its)));
                }
            }
        }
        Ok(lines)
    }

    /// Measured 2026-12-21: 10 px code in 10.5 px Geist Mono makes WebKit's lines 0.16 px taller
    /// than their line height, Chromium's not.
    fn refused_in_members(&self) -> Result<(), Why> {
        match self.heights {
            Some(Heights { members: true, .. }) => Err(
                "code in a code element's text, whose lines WebKit makes taller than Chromium does",
            ),
            _ => Ok(()),
        }
    }

    /// A text in lines `tall` times its font's size; `task`: of the item it begins, whether that
    /// is done.
    fn text(
        &mut self,
        spans: &[Span],
        at: Point,
        width: f64,
        style: &Style,
        tall: f64,
        task: Option<bool>,
    ) -> Result<Laid, Why> {
        let size = style.font.size;
        let line = tall * size;
        let letters = baseline(size, line);
        let mut lines = self.runs(spans, style)?;
        if task.is_some() {
            let its = Rc::new(style.clone());
            lines[0].put(0, "", &its, 0.0, Some(TASK_SIZE + TASK_GAP));
            lines[0].put(1, " ", &its, 0.0, None);
        }
        // What stands after the last break is a line where there is something to see.
        if !lines.last().is_some_and(Written::seen) {
            lines.pop();
        }
        let mut height = 0.0;
        for written in &lines {
            let count = match self.heights {
                Some(heights) => self.count(&written.runs, at.x, width, heights.most / line)?,
                None => {
                    let flowed = flow(&written.runs, width, self.measure)?;
                    for (i, one) in flowed.iter().enumerate() {
                        let y = at.y + height + line * i as f64 + letters;
                        self.line(one, written, Point { x: at.x, y }, width, task);
                    }
                    flowed.len()
                }
            };
            height += count.max(1) as f64 * line;
            if self.enough(height) {
                break;
            }
        }
        let first = (!lines.is_empty()).then_some(letters);
        Ok(Laid { height, first })
    }

    /// How many lines runs take at a width, `most` and one more at most.
    fn count(&self, runs: &[Run], left: f64, width: f64, most: f64) -> Result<usize, Why> {
        let joined: String = runs.iter().map(|run| run.text.as_str()).collect();
        if breaks_otherwise(&joined) {
            return Err("a text the browsers break by rules the core does not follow");
        }
        let most = (most.ceil() as usize).saturating_add(1);
        let mut over = 0.0;
        let count = laid(self.measure, runs, width, true, most, Some(&mut over))?;
        self.reaches(left + over);
        Ok(count)
    }

    /// A line of runs, its letters standing at `at`.
    fn line(&mut self, line: &Line, written: &Written, at: Point, room: f64, task: Option<bool>) {
        let spare = (room - line.width).max(0.0);
        let x = at.x
            + match written.styles[0].align {
                Align::Start => 0.0,
                Align::Middle => spare / 2.0,
                Align::End => spare,
            };
        for part in &line.parts {
            let run = &written.runs[part.run];
            if run.atom.is_some() {
                self.task(x + part.x, at.y + 1.0 - TASK_SIZE, task == Some(true));
            }
            if run.pad == 0.0 {
                continue;
            }
            let before = if part.starts { run.pad } else { 0.0 };
            let after = if part.ends { run.pad } else { 0.0 };
            self.items.push(
                Item::rect(
                    x + part.x - before,
                    at.y - above(CODE_SIZE),
                    part.width + before + after,
                    above(CODE_SIZE) + under(CODE_SIZE),
                )
                .r(CODE_RADIUS)
                .fill(GROUND),
            );
        }
        for Part {
            run,
            text,
            x: from,
            width,
            ..
        } in &line.parts
        {
            if !text.is_empty() {
                let at = Point {
                    x: x + from,
                    y: at.y,
                };
                self.words(text, &written.styles[*run], at, *width);
            }
        }
    }

    fn words(&mut self, text: &str, style: &Style, at: Point, width: f64) {
        let font = ItemFont {
            family: Some(match style.font.family {
                Family::Sans => "sans",
                Family::Mono => "mono",
            }),
            size: style.font.size,
            weight: Some(f64::from(style.font.weight)),
        };
        let href = style.href.as_ref().filter(|href| !href.is_empty());
        let links = href.map(|href| RunLink {
            href: href.clone(),
            from: 0,
            to: crate::js::length(text),
            x: 0.0,
            width,
        });
        let mut item = Item::raw_text(at.x, at.y, text, font)
            .fill(style.colour.clone())
            .italic(style.italic)
            .underline(style.href.is_some())
            .links(links.into_iter().collect());
        item.width = Some(width);
        item.struck = style.struck.then_some(true);
        self.items.push(item);
    }

    /// The box of a task, ticked where it is done.
    fn task(&mut self, x: f64, y: f64, done: bool) {
        self.items.push(
            Item::rect(x + 0.5, y + 0.5, TASK_SIZE - 1.0, TASK_SIZE - 1.0)
                .r(TASK_RADIUS)
                .fill(if done { MUTED } else { Paint::None })
                .fill_opacity(TASK_PALE)
                .stroke(MUTED)
                .stroke_opacity(TASK_PALE),
        );
        if done {
            self.items.push(
                Item::path(TASK_TICK)
                    .at(x, y)
                    .fill(Paint::None)
                    .stroke(token("card"))
                    .stroke_width(1.5)
                    .cap_round()
                    .join_round(),
            );
        }
    }

    /// Lines of code as they are, which do not break.
    fn code(&mut self, text: &str, at: Point, width: f64, style: &Style) -> Result<Laid, Why> {
        self.refused_in_members()?;
        self.reaches(at.x + 2.0 * BLOCK_PAD_X);
        let line = LINE * style.font.size;
        let letters = BLOCK_PAD_Y + baseline(style.font.size, line);
        let mut lines: Vec<&str> = text.split('\n').collect();
        if lines.last() == Some(&"") {
            lines.pop();
        }
        let height = 2.0 * BLOCK_PAD_Y + lines.len() as f64 * line;
        self.draw(|| {
            Item::rect(at.x, at.y, width, height)
                .r(BLOCK_RADIUS)
                .fill(GROUND)
        });
        let its = style.code();
        // As wide as four letters of the font around the code, not of its own.
        let blank = self.width(" ", &its.sized(style.font.size))?;
        let tab = TAB * blank;
        let before = self.items.len();
        let mut widest: f64 = 0.0;
        for (row, said) in lines.iter().enumerate() {
            let mut from = 0.0;
            for (i, part) in said.split('\t').enumerate() {
                if i > 0 {
                    // To the next stop, but one nearer than half a blank.
                    from = (((from + blank / 2.0) / tab).floor() + 1.0) * tab;
                }
                let shown = part.trim_end_matches(crate::js::is_space);
                if self.heights.is_none() && !shown.is_empty() {
                    let at = Point {
                        x: at.x + BLOCK_PAD_X + from,
                        y: at.y + letters + line * row as f64,
                    };
                    self.words(shown, &its, at, self.width(shown, &its)?);
                    self.items.last_mut().expect("the words").keep_spaces = Some(true);
                }
                if !part.is_empty() {
                    from += self.width(part, &its)?;
                }
            }
            widest = widest.max(from);
        }
        // What is wider scrolls.
        if widest > width - 2.0 * BLOCK_PAD_X {
            match self.heights {
                Some(heights) => {
                    let reach = heights.reach.ok_or(WIDE_CODE)?;
                    reach.scrolled.set(reach.scrolled.get() + 1);
                }
                None => {
                    let mut inside = Item::group(self.items.split_off(before));
                    inside.clip = Some(Area {
                        x: at.x,
                        y: at.y,
                        width,
                        height,
                    });
                    self.items.push(inside);
                }
            }
        }
        let first = (!lines.is_empty()).then_some(letters);
        Ok(Laid { height, first })
    }

    fn list(&mut self, list: &List, at: Point, width: f64, style: &Style) -> Result<Laid, Why> {
        let size = style.font.size;
        let indent = cut(if list.from.is_some() {
            NUMBERED
        } else {
            BULLETED
        } * size);
        self.reaches(at.x + indent);
        let (left, inner) = (at.x + indent, (width - indent).max(0.0));
        let line = LINE * size;
        let own = baseline(size, line);
        let mut height = 0.0;
        let mut first = None;
        for (i, item) in list.items.iter().enumerate() {
            match item.blocks.first() {
                None => self.refused("an empty list item")?,
                Some(Block::Paragraph(_) | Block::List(_)) => {}
                Some(_) => self.refused("a list item whose first block is no text")?,
            }
            let top = at.y + height;
            let before = self.items.len();
            let laid = match (item.task, &item.blocks[..]) {
                (Some(_), [Block::Paragraph(head), rest @ ..]) => {
                    // The box of a task stands where a bullet does.
                    let out = cut(BULLETED * size);
                    let (x, inner) = (left - out, inner + out);
                    let head =
                        self.text(head, Point { x, y: top }, inner, style, LINE, item.task)?;
                    let under = Point {
                        x,
                        y: top + head.height,
                    };
                    let rest = self.blocks(rest, under, inner, style, false, 0.0)?;
                    Laid {
                        height: head.height + rest.height,
                        ..head
                    }
                }
                _ => {
                    let at = Point { x: left, y: top };
                    self.blocks(&item.blocks, at, inner, style, false, own)?
                }
            };
            // The mark stands at the first line there is, else on one of its own.
            let letters = laid.first.unwrap_or(own);
            if item.task.is_none() && self.heights.is_none() {
                let number = list.from.map(|from| from as usize + i);
                let mark = self.mark(number, left, top + letters, style)?;
                self.items.insert(before, mark);
            }
            first = first.or(Some(height + letters));
            height += match laid.first {
                Some(_) => laid.height,
                None => laid.height.max(line),
            };
            if self.enough(height) {
                break;
            }
        }
        Ok(Laid { height, first })
    }

    /// What stands before an item of a list whose letters stand at `y`: a dot, or its number.
    fn mark(
        &mut self,
        number: Option<usize>,
        left: f64,
        y: f64,
        style: &Style,
    ) -> Result<Item, Why> {
        if let Some(number) = number {
            let said = format!("{number}.");
            let x = left - self.width(&format!("{said} "), style)?;
            self.words(&said, style, Point { x, y }, self.width(&said, style)?);
            return Ok(self.items.pop().expect("the number"));
        }
        // As the browsers draw it: from how far the letters reach over their line, in whole pixels.
        let up = above(style.font.size);
        let room = ((up * 2.0) / 3.0).floor();
        let size = ((room + 1.0) / 2.0).floor();
        Ok(Item::circle(
            left - room - 7.0 + size / 2.0,
            y - up + ((3.0 * (up - room)) / 2.0).floor() + size / 2.0,
            size / 2.0,
        )
        .fill(style.colour.clone()))
    }

    /// A table as wide as the text, its columns sharing the room by what is in them.
    fn table(
        &mut self,
        rows: &[Vec<Vec<Span>>],
        aligns: &[Column],
        at: Point,
        width: f64,
        style: &Style,
    ) -> Result<Laid, Why> {
        let mut cells = Vec::new();
        for (i, row) in rows.iter().enumerate() {
            let mut written = Vec::new();
            for (spans, align) in row.iter().zip(aligns) {
                let mut its = if i == 0 {
                    style.bold(600)
                } else {
                    style.clone()
                };
                its.align = match align {
                    Column::None | Column::Left => Align::Start,
                    Column::Middle => Align::Middle,
                    Column::Right => Align::End,
                };
                written.push(self.runs(spans, &its)?.swap_remove(0));
            }
            cells.push(written);
        }
        let pad = 2.0 * TABLE_PAD_X + 1.0;
        let widest = |of: &dyn Fn(&[Run]) -> Result<f64, Why>| -> Result<Vec<f64>, Why> {
            let mut widest = vec![pad; aligns.len()];
            for (column, cell) in cells.iter().flat_map(|row| row.iter().enumerate()) {
                widest[column] = widest[column].max(pad + of(&cell.runs)?);
            }
            Ok(widest)
        };
        let least = widest(&|runs| Ok(up(widest_cluster(runs, self.measure)?)))?;
        let most = widest(&|runs| {
            let lines = flow(runs, f64::INFINITY, self.measure)?;
            Ok(lines.iter().map(|line| in_units(line, runs)).sum())
        })?;
        let room = width - 1.0;
        let (low, high) = (least.iter().sum::<f64>(), most.iter().sum::<f64>());
        let mut wide: Vec<f64> = if room >= high {
            most.iter().map(|one| cut((one * room) / high)).collect()
        } else if room > low {
            let more = |(least, most): (&f64, &f64)| {
                least + cut(((most - least) * (room - low)) / (high - low))
            };
            least.iter().zip(&most).map(more).collect()
        } else {
            least
        };
        // What is cut off each share goes to the last one.
        if room > low {
            let spare = room - wide.iter().sum::<f64>();
            if let Some(last) = wide.last_mut() {
                *last += spare;
            }
        }
        if low > room {
            self.wide = true;
        }
        let line = LINE * style.font.size;
        let letters = baseline(style.font.size, line);
        let full = width.max(wide.iter().sum::<f64>() + 1.0);
        let rule = |y: f64| Item::rect(at.x, y, full, 1.0).fill(BORDER);
        let mut rules = Vec::new();
        let mut height = 0.0;
        let mut first = None;
        for (i, row) in cells.iter().enumerate() {
            let mut flowed = Vec::new();
            for (cell, wide) in row.iter().zip(&wide) {
                flowed.push(flow(&cell.runs, wide - pad, self.measure)?);
            }
            let lines = flowed.iter().map(Vec::len).max().unwrap_or(0).max(1) as f64;
            let tall = lines * line + 2.0 * TABLE_PAD_Y + 1.0;
            let y = at.y + height;
            if i == 0 {
                self.items
                    .push(Item::rect(at.x, y, full, tall).fill(GROUND));
            }
            rules.push(rule(y));
            let mut left = at.x + 1.0 + TABLE_PAD_X;
            for ((cell, flowed), wide) in row.iter().zip(&flowed).zip(&wide) {
                let spare = lines - flowed.len().max(1) as f64;
                let top = y + 1.0 + TABLE_PAD_Y + (spare * line) / 2.0;
                for (i, each) in flowed.iter().enumerate() {
                    let y = top + letters + line * i as f64;
                    self.line(each, cell, Point { x: left, y }, wide - pad, None);
                }
                left += wide;
            }
            // A table stands on the ground of its first row, not on its letters: what is in its
            // cells is in their middle.
            first = first.or(Some(1.0 + TABLE_PAD_Y + lines * line));
            height += tall;
        }
        rules.push(rule(at.y + height));
        let mut x = at.x;
        for wide in [0.0].iter().chain(&wide) {
            x += wide;
            rules.push(Item::rect(x, at.y, 1.0, height + 1.0).fill(BORDER));
        }
        self.items.extend(rules);
        Ok(Laid {
            height: height + 1.0,
            first,
        })
    }
}

/// How wide a line is with each of its runs made up to the browsers' units, 1/64 px.
fn in_units(line: &Line, runs: &[Run]) -> f64 {
    let from = |part: &Part| part.x - if part.starts { runs[part.run].pad } else { 0.0 };
    let ends = line.parts.iter().skip(1).map(from).chain([line.width]);
    let starts = line.parts.iter().map(from);
    starts.zip(ends).map(|(start, end)| up(end - start)).sum()
}

/// `moved`: an item so much lower.
fn lower(item: &mut Item, down: f64) {
    for y in [&mut item.y, &mut item.cy].into_iter().flatten() {
        *y += down;
    }
    if let Some(at) = item.at.as_mut() {
        at.y += down;
    }
    if let Some(clip) = item.clip.as_mut() {
        clip.y += down;
    }
    for inner in item.items.iter_mut().flatten() {
        lower(inner, down);
    }
}

/// The size of a block's font, which its room over it is in.
fn size_of(block: &Block, style: &Style) -> f64 {
    match block {
        Block::Heading(1, _) => 14.0,
        Block::Heading(2, _) => 13.0,
        Block::Heading(3, _) => 12.0,
        Block::Table(..) => TABLE_SIZE,
        _ => style.font.size,
    }
}

/// How a text begins that is written in a look.
fn style_of(look: &TextLook) -> Style {
    Style {
        font: Font {
            family: look.family,
            weight: 400,
            size: look.size,
        },
        italic: false,
        align: look.align,
        colour: MUTED,
        struck: false,
        href: None,
    }
}

/// The role a card's text in a font is measured as.
fn role(font: Font) -> Role {
    Role::of(font).expect("every font of a card's text is a role's")
}

/// What a card's text says in full, where it is cut short.
pub(crate) enum Full<'t> {
    Markdown(&'t str),
    Plain(&'t str),
}

/// A text laid out, to be put on its card (`CardText`), in a room so wide, its padding with it.
pub(crate) struct CardText<'t> {
    pub items: Vec<Item>,
    /// With the padding over and under it.
    pub height: f64,
    pub width: f64,
    pub pad: Point,
    /// Whether it reaches out of its width.
    pub wide: bool,
    pub pictures: bool,
    pub said: Full<'t>,
}

/// `cardText`: a card's Markdown in a room so wide, measured by its roles.
pub(crate) fn card_text<'t>(
    text: &'t str,
    width: f64,
    look: &TextLook,
    measure: &dyn Fn(&str, Role) -> f64,
) -> CardText<'t> {
    let measure = |font: Font, _: bool, said: &str| Ok(measure(said, role(font)));
    let mut layout = Layout {
        measure: &measure,
        heights: None,
        rule_out: if look.rules_out { look.pad.x } else { 0.0 },
        items: Vec::new(),
        wide: false,
        pictures: false,
    };
    let inner = width - 2.0 * look.pad.x;
    let blocks = markdown::read(text);
    let laid = layout
        .blocks(&blocks, Point::default(), inner, &style_of(look), true, 0.0)
        .expect("only a height is refused");
    CardText {
        height: laid.height + 2.0 * look.pad.y,
        items: layout.items,
        width,
        pad: look.pad,
        wide: layout.wide,
        pictures: layout.pictures,
        said: Full::Markdown(text),
    }
}

/// `topOf`: where an item starts, from the top.
fn top_of(item: &Item) -> f64 {
    let y = item.y.unwrap_or(0.0);
    match item.kind {
        "text" => y - item.font.as_ref().map_or(0.0, |font| font.size),
        "circle" => item.cy.unwrap_or(0.0) - item.r.unwrap_or(0.0),
        "path" => item.at.map_or(0.0, |at| at.y),
        "group" => item.clip.map_or(0.0, |clip| clip.y),
        _ => y,
    }
}

impl CardText<'_> {
    /// The text with its room at x, y; of more than `room` it shows only that, cut off as the
    /// canvas does, and says the rest.
    pub(crate) fn at(self, x: f64, y: f64, room: f64) -> Item {
        let shown = room.min(self.height).max(0.0);
        let mut items = self.items;
        let is_cut = shown < self.height || self.wide;
        if is_cut {
            items.retain(|item| top_of(item) < shown - self.pad.y);
        }
        let mut group = Item::group(items)
            .part("text")
            .at(x + self.pad.x, y + self.pad.y);
        if is_cut {
            group.clip = Some(Area {
                x: -self.pad.x,
                y: -self.pad.y,
                width: self.width,
                height: shown,
            });
            group.full = Some(match self.said {
                Full::Markdown(text) => plain_lines(text).join("\n"),
                Full::Plain(text) => text.to_string(),
            });
        }
        group.unported = self.pictures.then_some("pictures");
        group
    }
}

/// Where a card's text stands: its left edge from the card's, its width, how far down it may stop
/// (the card is as tall as it may be), and how far it reaches, where that matters.
#[derive(Clone, Copy)]
pub(super) struct Room<'r> {
    pub left: f64,
    pub width: f64,
    pub most: f64,
    pub reach: Option<&'r Reach>,
}

/// Whether the core's fonts draw all of a text in a font: no run of it is the client's.
fn drawn_by_the_core(font: Font, text: &str) -> bool {
    runs(font.family, &blanks(text))
        .iter()
        .all(|(source, _)| *source != Source::Client)
}

/// What a text of a card whose height is asked is measured with.
pub(super) fn run_width<'m>(
    measure: &'m Measure,
) -> impl Fn(Font, bool, &str) -> Result<f64, Why> + 'm {
    |font, italic, said| {
        // The client measures a run upright in its role's font; slanted, the page draws it in
        // another face of the font it falls back to (measured: Greek, 2026-12-21).
        if italic && !drawn_by_the_core(font, said) {
            return Err("a text slanted in what the core's fonts do not draw");
        }
        Ok(measure.width(role(font), said))
    }
}

/// The height of a card's text laid out at its place in a look. `Err` says what the core does not
/// say of every browser yet.
pub(super) fn height(measure: &Measure, text: &str, look: &TextLook, at: Room) -> Result<f64, Why> {
    let measure = run_width(measure);
    let mut layout = Layout {
        measure: &measure,
        heights: Some(Heights {
            most: at.most,
            reach: at.reach,
            members: look.family == Family::Mono,
        }),
        rule_out: 0.0,
        items: Vec::new(),
        wide: false,
        pictures: false,
    };
    let from = Point { x: at.left, y: 0.0 };
    let laid = layout.blocks(
        &markdown::read(text),
        from,
        at.width,
        &style_of(look),
        true,
        0.0,
    )?;
    Ok(laid.height)
}
