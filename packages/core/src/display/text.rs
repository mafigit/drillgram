//! Text cut and broken for the display list as apps/web's `scene/text.ts` does it (`truncate`,
//! `wrap`), with the measure passed in: `crate::text::wrap`'s lines and cuts, between grapheme
//! clusters, never inside one. text.ts cut between UTF-16 units until slice 6b of #116, and the
//! display list with it; both cut at clusters since.

use crate::text::roles::Role;

use super::Drawing;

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
}
