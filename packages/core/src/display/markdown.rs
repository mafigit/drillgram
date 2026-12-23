//! A card's Markdown text as plain lines with their links (`saidLines` of apps/web
//! `lib/markdown.ts`), for where nothing but text is drawn: one line per paragraph, heading, list
//! item or table row, without its marks, a task's box as ☐ or ☑, the lines of code as they are.
//! `crate::markdown` reads the text.

use crate::markdown::{Block, Mark, Span, read};

/// A link in a line of text (`TextLink`): its bytes and its address.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Link {
    pub from: usize,
    pub to: usize,
    pub href: String,
}

/// A line of text and the links in it (`SaidLine`).
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Said {
    pub text: String,
    pub links: Vec<Link>,
}

impl Said {
    fn plain(text: &str) -> Said {
        Said {
            text: text.to_string(),
            links: Vec::new(),
        }
    }

    /// `partOfLine`: the part of a line between two of its bytes, with what of its links lies in it.
    pub(crate) fn part(&self, from: usize, to: usize) -> Said {
        Said {
            text: self.text[from..to].to_string(),
            links: self
                .links
                .iter()
                .map(|link| Link {
                    from: link.from.max(from) - from,
                    to: link.to.min(to).saturating_sub(from),
                    href: link.href.clone(),
                })
                .filter(|link| link.from < link.to)
                .collect(),
        }
    }

    /// `joinedLines`: lines one after the other in one, with `between` between them.
    pub(crate) fn joined(lines: &[Said], between: &str) -> Said {
        let mut joined = Said::default();
        for (at, line) in lines.iter().enumerate() {
            if at > 0 {
                joined.text.push_str(between);
            }
            let start = joined.text.len();
            joined.links.extend(line.links.iter().map(|link| Link {
                from: link.from + start,
                to: link.to + start,
                href: link.href.clone(),
            }));
            joined.text.push_str(&line.text);
        }
        joined
    }

    /// Its own lines, by its `\n`.
    fn lines(&self) -> Vec<Said> {
        let mut from = 0;
        self.text
            .split('\n')
            .map(|line| {
                let part = self.part(from, from + line.len());
                from += line.len() + 1;
                part
            })
            .collect()
    }

    /// Without the blanks at its ends.
    fn trimmed(self) -> Said {
        let trimmed = crate::js::trim(&self.text);
        if trimmed.len() == self.text.len() {
            return self;
        }
        let from = self.text.len() - self.text.trim_start_matches(crate::js::is_space).len();
        self.part(from, from + trimmed.len())
    }
}

/// `plainLines`: a Markdown text as plain lines, without its marks.
pub fn plain_lines(text: &str) -> Vec<String> {
    let lines = said_lines(text).into_iter();
    lines.map(|line| line.text).collect()
}

/// `saidLines`: a Markdown text as plain lines with the links in them.
pub(crate) fn said_lines(text: &str) -> Vec<Said> {
    let mut lines = Vec::new();
    for block in read(text) {
        said(&block, None, &mut lines);
    }
    lines
        .into_iter()
        .map(Said::trimmed)
        .filter(|line| !line.text.is_empty())
        .collect()
}

/// The lines of a block; `task`: of the item it begins, whether that is done.
fn said(block: &Block, task: Option<bool>, lines: &mut Vec<Said>) {
    match block {
        Block::Paragraph(text) | Block::Heading(_, text) => lines.extend(run(text, task).lines()),
        Block::Rule => {}
        Block::Code(text) => {
            let text = text.strip_suffix('\n').unwrap_or(text);
            lines.extend(text.split('\n').map(Said::plain));
        }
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
            let cell = |text: &Vec<Span>| {
                let said = run(text, None);
                Said {
                    text: said.text.replace('\n', " "),
                    ..said
                }
            };
            let cells: Vec<Said> = row.iter().map(cell).collect();
            Said::joined(&cells, " | ")
        })),
    }
}

/// A text without its marks, its breaks as `\n`.
fn run(text: &[Span], task: Option<bool>) -> Said {
    let mut said = Said::default();
    said.text.push_str(match task {
        Some(true) => "☑ ",
        Some(false) => "☐ ",
        None => "",
    });
    let mut from = 0;
    for span in text {
        match span {
            Span::Text(words) | Span::Code(words) | Span::Picture(words) => {
                said.text.push_str(words);
            }
            Span::Break => said.text.push('\n'),
            Span::Open(Mark::Link(_)) => from = said.text.len(),
            Span::Close(Mark::Link(href)) if !href.is_empty() && from < said.text.len() => {
                said.links.push(Link {
                    from,
                    to: said.text.len(),
                    href: href.clone(),
                });
            }
            Span::Open(_) | Span::Close(_) => {}
        }
    }
    said
}
