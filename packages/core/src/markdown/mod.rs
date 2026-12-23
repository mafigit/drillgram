//! A card's Markdown, read as the web reads it (apps/web `lib/markdown.ts`): CommonMark with tables,
//! `~~`, links found in plain text and task lists; every line break one that is seen, HTML text as
//! it stands, and no heading by a line under it (`---` is always a rule).
//!
//! The reference reads with markdown-it, which keeps to CommonMark but for a few turns of its own:
//! how far a tab goes, which line ends a table, what a link that is none leaves behind. The reader
//! here is ours, written from CommonMark's rules and from what the reference answers;
//! `js/__tests__/markdown.spec.ts` holds the two to each other on every text a person can type.
//!
//! `blocks.rs` finds the blocks, `inline.rs` what is in a text, `links.rs` addresses.

mod blocks;
mod inline;
mod links;
mod names;
mod parts;

use serde_json::{Value, json};

/// A block of a text; `T`: what its text is, as written while the blocks are found, then in spans.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Block<T = Vec<Span>> {
    Paragraph(T),
    /// At its level, 1 to 6.
    Heading(u8, T),
    Rule,
    /// Its lines as they are, each but perhaps the last with its line break.
    Code(String),
    Quote(Vec<Block<T>>),
    List(List<T>),
    /// Its rows, the head first, each of as many cells.
    Table(Vec<Vec<T>>, Vec<Align>),
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct List<T = Vec<Span>> {
    /// What a numbered one counts from.
    pub from: Option<u32>,
    /// Its items' paragraphs stand without room between them.
    pub tight: bool,
    pub items: Vec<Item<T>>,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Item<T = Vec<Span>> {
    /// A task, and whether it is done.
    pub task: Option<bool>,
    pub blocks: Vec<Block<T>>,
}

/// To which side a column of a table is set.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Align {
    None,
    Left,
    Middle,
    Right,
}

/// A mark that opens and closes around text.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Mark {
    Strong,
    Slanted,
    Struck,
    /// A link, written or found, and its address.
    Link(String),
}

/// A piece of a text, in their order; marks are closed in the order they were opened in.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Span {
    Text(String),
    Code(String),
    Break,
    /// A picture: its words as written.
    Picture(String),
    Open(Mark),
    Close(Mark),
}

/// The blocks of a text as a client reads them (`TextBlock` of apps/web `lib/markdown.ts`).
pub(crate) fn blocks_json(blocks: &[Block]) -> Value {
    let block = |block: &Block| match block {
        Block::Paragraph(text) => json!({ "type": "paragraph", "text": spans_json(text) }),
        Block::Heading(level, text) => {
            json!({ "type": "heading", "level": level, "text": spans_json(text) })
        }
        Block::Rule => json!({ "type": "rule" }),
        Block::Code(text) => json!({ "type": "code", "text": text }),
        Block::Quote(blocks) => json!({ "type": "quote", "blocks": blocks_json(blocks) }),
        Block::List(list) => {
            let items: Vec<Value> = list
                .items
                .iter()
                .map(|item| match item.task {
                    Some(done) => json!({ "task": done, "blocks": blocks_json(&item.blocks) }),
                    None => json!({ "blocks": blocks_json(&item.blocks) }),
                })
                .collect();
            let mut said = json!({ "type": "list", "tight": list.tight, "items": items });
            if let Some(from) = list.from {
                said["from"] = json!(from);
            }
            said
        }
        Block::Table(rows, aligns) => {
            let aligns: Vec<&str> = aligns
                .iter()
                .map(|align| match align {
                    Align::None => "",
                    Align::Left => "left",
                    Align::Middle => "center",
                    Align::Right => "right",
                })
                .collect();
            let row = |row: &Vec<Vec<Span>>| row.iter().map(|text| spans_json(text)).collect();
            let rows: Vec<Vec<Value>> = rows.iter().map(row).collect();
            json!({ "type": "table", "aligns": aligns, "rows": rows })
        }
    };
    blocks.iter().map(block).collect()
}

fn spans_json(text: &[Span]) -> Value {
    let mark = |mark: &Mark| match mark {
        Mark::Strong => "strong",
        Mark::Slanted => "em",
        Mark::Struck => "s",
        Mark::Link(_) => "link",
    };
    let span = |span: &Span| match span {
        Span::Text(said) => json!(said),
        Span::Code(code) => json!({ "code": code }),
        Span::Break => json!({ "break": true }),
        Span::Picture(words) => json!({ "picture": words }),
        Span::Open(Mark::Link(href)) => json!({ "open": "link", "href": href }),
        Span::Open(of) => json!({ "open": mark(of) }),
        Span::Close(of) => json!({ "close": mark(of) }),
    };
    text.iter().map(span).collect()
}

/// The blocks of a text.
pub(crate) fn read(text: &str) -> Vec<Block> {
    let text = if text.contains(['\r', '\0']) {
        let text = text.replace("\r\n", "\n").replace('\r', "\n");
        std::borrow::Cow::Owned(text.replace('\0', "\u{FFFD}"))
    } else {
        std::borrow::Cow::Borrowed(text)
    };
    let (blocks, links) = blocks::read(&text);
    blocks
        .into_iter()
        .map(|block| said(block, &links))
        .collect()
}

/// A block with its texts read.
fn said(block: Block<String>, links: &parts::References) -> Block {
    let spans = |text: String| inline::read(&text, links);
    let all = |blocks: Vec<Block<String>>| blocks.into_iter().map(|b| said(b, links)).collect();
    match block {
        Block::Paragraph(text) => Block::Paragraph(spans(text)),
        Block::Heading(level, text) => Block::Heading(level, spans(text)),
        Block::Rule => Block::Rule,
        Block::Code(text) => Block::Code(text),
        Block::Quote(blocks) => Block::Quote(all(blocks)),
        Block::Table(rows, aligns) => {
            let row = |row: Vec<String>| row.into_iter().map(spans).collect();
            Block::Table(rows.into_iter().map(row).collect(), aligns)
        }
        Block::List(list) => {
            let item = |item: Item<String>| {
                let mut blocks = item.blocks.into_iter();
                let mut task = None;
                let mut read: Vec<Block> = Vec::new();
                // Only a paragraph an item starts with can be a task's.
                match blocks.next() {
                    Some(Block::Paragraph(text)) => {
                        let (done, spans) = inline::read_item(&text, links);
                        task = done;
                        read.push(Block::Paragraph(spans));
                    }
                    Some(first) => read.push(said(first, links)),
                    None => {}
                }
                read.extend(blocks.map(|block| said(block, links)));
                Item { task, blocks: read }
            };
            Block::List(List {
                from: list.from,
                tight: list.tight,
                items: list.items.into_iter().map(item).collect(),
            })
        }
    }
}

/// What the signs of Unicode 18 are not yet to the reference, whose tables are of Unicode 17.
const UNKNOWN: [std::ops::RangeInclusive<u32>; 20] = [
    0x20C2..=0x20C4,
    0x2E60..=0x2E63,
    0x10EC9..=0x10ECA,
    0x1CED2..=0x1CED4,
    0x1CEDD..=0x1CEDF,
    0x1CEF1..=0x1CEFD,
    0x1D1EB..=0x1D1FF,
    0x1D253..=0x1D25A,
    0x1D25D..=0x1D25E,
    0x1D260..=0x1D27F,
    0x1DB00..=0x1DB1C,
    0x1F1AE..=0x1F1AE,
    0x1F6D9..=0x1F6D9,
    0x1F7DA..=0x1F7DB,
    0x1F7F1..=0x1F7FF,
    0x1FA8B..=0x1FA8D,
    0x1FACC..=0x1FACC,
    0x1FADD..=0x1FADD,
    0x1FAEB..=0x1FAEB,
    0x1FAF9..=0x1FAFA,
];

/// Whether a character beyond ASCII is punctuation, and whether it is that or a symbol.
fn sign(c: char) -> (bool, bool) {
    use unicode_properties::{GeneralCategoryGroup as Group, UnicodeGeneralCategory};
    let group = c.general_category_group();
    let known = || !UNKNOWN.iter().any(|unknown| unknown.contains(&(c as u32)));
    let punctuation = group == Group::Punctuation && known();
    (
        punctuation,
        punctuation || (group == Group::Symbol && known()),
    )
}
