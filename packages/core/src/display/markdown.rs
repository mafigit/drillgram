//! A card's Markdown text as plain lines (`plainLines` of apps/web `lib/markdown.ts`), for where
//! nothing but text is drawn: one line per paragraph, heading, list item or table row, without its
//! marks, a task's box as ☐ or ☑, the lines of code as they are. `crate::markdown` reads the text.

use crate::markdown::{Block, Span, read};

/// `plainLines`: a Markdown text as plain lines, without its marks.
pub fn plain_lines(text: &str) -> Vec<String> {
    let mut lines = Vec::new();
    for block in read(text) {
        said(&block, None, &mut lines);
    }
    lines
        .iter()
        .map(|line| crate::js::trim(line).to_string())
        .filter(|line| !line.is_empty())
        .collect()
}

/// The lines of a block; `task`: of the item it begins, whether that is done.
fn said(block: &Block, task: Option<bool>, lines: &mut Vec<String>) {
    let own = |text: &str| text.split('\n').map(str::to_string).collect::<Vec<_>>();
    match block {
        Block::Paragraph(text) | Block::Heading(_, text) => lines.extend(own(&run(text, task))),
        Block::Rule => {}
        Block::Code(text) => lines.extend(own(text.strip_suffix('\n').unwrap_or(text))),
        Block::Quote(blocks) => blocks.iter().for_each(|block| said(block, None, lines)),
        Block::List(list) => {
            for item in &list.items {
                let mut task = item.task;
                for block in &item.blocks {
                    said(block, task.take(), lines);
                }
            }
        }
        Block::Table(rows, _) => lines.extend(rows.iter().map(|row| {
            let cells = row.iter().map(|text| run(text, None).replace('\n', " "));
            cells.collect::<Vec<_>>().join(" | ")
        })),
    }
}

/// A text without its marks, its breaks as `\n`.
fn run(text: &[Span], task: Option<bool>) -> String {
    let mut said = String::from(match task {
        Some(true) => "☑ ",
        Some(false) => "☐ ",
        None => "",
    });
    for span in text {
        match span {
            Span::Text(words) | Span::Code(words) | Span::Picture(words) => said.push_str(words),
            Span::Break => said.push('\n'),
            Span::Open(_) | Span::Close(_) => {}
        }
    }
    said
}
