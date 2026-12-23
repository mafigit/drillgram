//! Text cut and broken for the display list as apps/web's `scene/text.ts` does it (`truncate`,
//! `wrap`), with the measure passed in: `crate::text::wrap`'s lines and cuts, between grapheme
//! clusters, never inside one. text.ts cut between UTF-16 units until slice 6b of #116, and the
//! display list with it; both cut at clusters since.

use crate::js::{is_space, length};
use crate::text::roles::Role;

use super::markdown::{Link, Said};
use super::{Drawing, RunLink};

/// What is drawn of a text in its room (`Cut`): a line of it, and all it says where that is cut short.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Cut {
    pub text: String,
    pub full: Option<String>,
}

impl From<String> for Cut {
    fn from(text: String) -> Cut {
        Cut { text, full: None }
    }
}

/// A line of Markdown's text as it is drawn: with its links, and all it says where it is cut short.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Line {
    pub said: Said,
    pub full: Option<String>,
}

impl From<Said> for Line {
    fn from(said: Said) -> Line {
        Line { said, full: None }
    }
}

/// Whether two texts say the same but for their blanks.
fn same_letters(a: impl Iterator<Item = char>, b: &str) -> bool {
    a.filter(|&c| !is_space(c))
        .eq(b.chars().filter(|&c| !is_space(c)))
}

impl Drawing<'_> {
    /// `truncate`: a text cut to a width, with "…" where it was cut.
    pub(crate) fn truncate(&self, text: &str, width: f64, role: Role) -> String {
        crate::text::truncate(self.measure, role, text, width)
    }

    /// `wrap`: a text broken into lines of at most a width, at blanks where it can, at most `most`
    /// lines (none: as many as it takes); the last one ends in "…" where the text goes on.
    pub(crate) fn wrap(
        &self,
        text: &str,
        width: f64,
        most: Option<usize>,
        role: Role,
    ) -> Vec<String> {
        crate::text::wrap(self.measure, role, text, width, most)
    }

    /// `cut`: a text cut to a width, and what it says in full where it was.
    pub(crate) fn cut(&self, text: &str, width: f64, role: Role) -> Cut {
        let drawn = self.truncate(text, width, role);
        let full = (drawn != text).then(|| text.to_string());
        Cut { text: drawn, full }
    }

    /// `wrapped`: a text broken into lines, all of it said in full by the last one where that is cut.
    pub(crate) fn wrapped(&self, text: &str, width: f64, most: usize, role: Role) -> Vec<Cut> {
        let mut lines: Vec<Cut> = self
            .wrap(text, width, Some(most), role)
            .into_iter()
            .map(Cut::from)
            .collect();
        let whole = same_letters(lines.iter().flat_map(|line| line.text.chars()), text);
        if !whole && let Some(last) = lines.last_mut() {
            last.full = Some(text.to_string());
        }
        lines
    }

    /// `wrapLine`: a line of Markdown's text broken into lines, each with the links in it.
    pub(crate) fn wrap_line(&self, line: &Said, width: f64, role: Role) -> Vec<Said> {
        let drawn = self.wrap(&line.text, width, None, role);
        if line.links.is_empty() {
            return drawn
                .into_iter()
                .map(|text| Said {
                    text,
                    links: Vec::new(),
                })
                .collect();
        }
        // Where in the line each character of what is drawn comes from: a blank stands for a run
        // of them, and where a line was broken they are left out.
        let written: Vec<(usize, char)> = line.text.char_indices().collect();
        let mut at = 0;
        drawn
            .into_iter()
            .map(|text| {
                let from: Vec<(usize, usize, Option<usize>)> = text
                    .char_indices()
                    .map(|(i, c)| {
                        while written.get(at).is_some_and(|&(_, c)| is_space(c)) {
                            at += 1;
                        }
                        let source = if is_space(c) {
                            at.checked_sub(1)
                        } else {
                            at += 1;
                            Some(at - 1)
                        };
                        let source = source.and_then(|one| written.get(one)).map(|&(b, _)| b);
                        (i, i + c.len_utf8(), source)
                    })
                    .collect();
                let links = line
                    .links
                    .iter()
                    .filter_map(|link| {
                        let mut inside = from.iter().filter(|(_, _, source)| {
                            source.is_some_and(|b| b >= link.from && b < link.to)
                        });
                        let first = inside.next()?;
                        let last = inside.next_back().unwrap_or(first);
                        Some(Link {
                            from: first.0,
                            to: last.1,
                            href: link.href.clone(),
                        })
                    })
                    .collect();
                Said { text, links }
            })
            .collect()
    }

    /// `cutLine`: a line of Markdown's text cut to a width, with the links in what is left of it.
    pub(crate) fn cut_line(&self, line: Said, width: f64, role: Role) -> Line {
        let Cut { text, full } = self.cut(&line.text, width, role);
        if full.is_none() {
            return line.into();
        }
        let links = line.part(0, text.len() - '…'.len_utf8()).links;
        Line {
            said: Said { text, links },
            full,
        }
    }

    /// `linked`: where the links of a line stand in it, as wide as its text is set.
    pub(crate) fn linked(&self, line: &Said, role: Role) -> Vec<RunLink> {
        line.links
            .iter()
            .map(|link| {
                let x = self.width(&line.text[..link.from], role);
                RunLink {
                    href: link.href.clone(),
                    from: length(&line.text[..link.from]),
                    to: length(&line.text[..link.to]),
                    x,
                    width: self.width(&line.text[..link.to], role) - x,
                }
            })
            .collect()
    }
}
