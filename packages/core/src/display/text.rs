//! Text cut and broken for the display list as apps/web's `scene/text.ts` does it (`truncate`,
//! `wrap`), with the measure passed in: `crate::text::wrap`'s lines and cuts, between grapheme
//! clusters, never inside one. text.ts cut between UTF-16 units until slice 6b of #116, and the
//! display list with it; both cut at clusters since.

use crate::js::is_space;
use crate::text::roles::Role;

use super::Drawing;

/// What is drawn of a text in its room (`Cut`): a line of it, and all it says where that is cut short.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Cut {
    pub text: String,
    pub full: Option<String>,
    /// The room it was cut to, where it was: on the canvas the line starts at its left end then,
    /// in the middle or not.
    pub room: Option<f64>,
}

impl From<String> for Cut {
    fn from(text: String) -> Cut {
        Cut {
            text,
            ..Cut::default()
        }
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

    /// `cut`: a text cut to a width, and what it says in full where it was. A live picture keeps a
    /// blank before the "…", as the browsers do.
    pub(crate) fn cut(&self, text: &str, width: f64, role: Role) -> Cut {
        let live = self.live.is_some();
        let drawn = crate::text::shortened(self.measure, role, text, width, live);
        let cut = drawn != text;
        Cut {
            text: drawn,
            full: cut.then(|| text.to_string()),
            room: cut.then_some(width),
        }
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
}
