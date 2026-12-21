//! Text cut and broken for the display list as apps/web's `scene/text.ts` does it (`truncate`,
//! `wrap`), with the measure passed in: in UTF-16 units, as JavaScript counts and slices text,
//! not at grapheme clusters as `crate::text::wrap` breaks it. The scene corpus was recorded with
//! these rules (#116, slice 6a); slice 6b draws with the core's own layout.
//!
//! A slice may fall inside a surrogate pair, as `text.slice(0, -1)` does in JavaScript. Such a
//! text is no Rust `String`: it is kept as UTF-16 here, measured as the replacement character
//! (one unit, as wide to a measure that counts units), and the drawing that holds it is "not
//! ported" (`Drawing::text_of`).

use crate::js::is_space;
use crate::text::roles::Role;

use super::Drawing;

/// A text as JavaScript holds it: UTF-16 code units.
pub(crate) type Units = Vec<u16>;

pub(crate) fn units(text: &str) -> Units {
    text.encode_utf16().collect()
}

/// Whether a unit is one of JavaScript's white space (`\s`, `trim`): none of them is a surrogate.
fn space_unit(unit: u16) -> bool {
    char::from_u32(u32::from(unit)).is_some_and(is_space)
}

/// `text.trimEnd()`.
fn trim_end(text: &[u16]) -> &[u16] {
    let mut end = text.len();
    while end > 0 && space_unit(text[end - 1]) {
        end -= 1;
    }
    &text[..end]
}

const ELLIPSIS: u16 = 0x2026;

impl Drawing<'_> {
    /// The width of a text in UTF-16 units, measured in a role.
    pub(crate) fn width_of(&self, text: &[u16], role: Role) -> f64 {
        (self.measure)(&String::from_utf16_lossy(text), role)
    }

    /// `truncate`: a text cut to a width, with "…" where it was cut.
    pub(crate) fn truncate_units(&self, text: &[u16], width: f64, role: Role) -> Units {
        if self.width_of(text, role) <= width {
            return text.to_vec();
        }
        let ended = |kept: &[u16]| {
            let mut said = trim_end(kept).to_vec();
            said.push(ELLIPSIS);
            said
        };
        let mut kept = text;
        while !kept.is_empty() && self.width_of(&ended(kept), role) > width {
            kept = &kept[..kept.len() - 1];
        }
        ended(kept)
    }

    /// `truncate` of a text.
    pub(crate) fn truncate(&self, text: &str, width: f64, role: Role) -> String {
        let cut = self.truncate_units(&units(text), width, role);
        self.text_of(&cut)
    }

    /// `wrap`: a text broken into lines of at most a width, at spaces where it can, at most `most`
    /// lines (none: as many as it takes); the last one ends in "…" where the text goes on.
    pub(crate) fn wrap_units(
        &self,
        text: &[u16],
        width: f64,
        most: Option<usize>,
        role: Role,
    ) -> Vec<Units> {
        let mut lines: Vec<Units> = Vec::new();
        let mut line: Units = Vec::new();
        for word in text
            .split(|&unit| space_unit(unit))
            .filter(|word| !word.is_empty())
        {
            let tried: Units = if line.is_empty() {
                word.to_vec()
            } else {
                let mut tried = line.clone();
                tried.push(u16::from(b' '));
                tried.extend_from_slice(word);
                tried
            };
            if self.width_of(&tried, role) <= width {
                line = tried;
                continue;
            }
            if !line.is_empty() {
                lines.push(line);
            }
            line = word.to_vec();
            // A word too long for a line of its own is broken where the line ends.
            while self.width_of(&line, role) > width && line.len() > 1 {
                let mut cut = line.len() - 1;
                while cut > 1 && self.width_of(&line[..cut], role) > width {
                    cut -= 1;
                }
                lines.push(line[..cut].to_vec());
                line = line[cut..].to_vec();
            }
        }
        if !line.is_empty() {
            lines.push(line);
        }
        let Some(most) = most else {
            return lines;
        };
        if lines.len() <= most {
            return lines;
        }
        // With room for no line, JavaScript sets `kept[-1]`, a property, and the list stays empty.
        if most == 0 {
            return Vec::new();
        }
        let mut kept: Vec<Units> = lines[..most].to_vec();
        let mut joined = kept[most - 1].clone();
        joined.push(u16::from(b' '));
        joined.extend_from_slice(&lines[most]);
        kept[most - 1] = self.truncate_units(&joined, width, role);
        kept
    }

    /// `wrap` of a text, its lines as text.
    pub(crate) fn wrap(
        &self,
        text: &str,
        width: f64,
        most: Option<usize>,
        role: Role,
    ) -> Vec<String> {
        self.wrap_units(&units(text), width, most, role)
            .iter()
            .map(|line| self.text_of(line))
            .collect()
    }

    /// A text of UTF-16 units as Rust holds it; one cut inside a surrogate pair is noted, and the
    /// drawing that holds it answers "not ported".
    pub(crate) fn text_of(&self, text: &[u16]) -> String {
        String::from_utf16(text).unwrap_or_else(|_| {
            self.cut_inside.set(true);
            String::from_utf16_lossy(text)
        })
    }
}
