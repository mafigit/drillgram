//! The width of a text in a role: the embedded runs shaped, the client's runs as it measured them.

use std::cell::RefCell;
use std::collections::HashMap;

use indexmap::IndexSet;

use super::fonts::fonts;
use super::itemise::{Source, blanks, runs};
use super::roles::{Font, Role};

/// The widths a client measured, by role and run.
#[derive(Default)]
pub struct ClientWidths {
    widths: HashMap<(Role, String), f64>,
}

impl ClientWidths {
    pub fn new() -> Self {
        Self::default()
    }

    /// A run's width, as the client measured it in a role.
    pub fn give(&mut self, role: Role, run: &str, width: f64) {
        self.widths.insert((role, run.to_string()), width);
    }

    pub fn get(&self, role: Role, run: &str) -> Option<f64> {
        self.widths.get(&(role, run.to_string())).copied()
    }

    pub fn len(&self) -> usize {
        self.widths.len()
    }

    pub fn is_empty(&self) -> bool {
        self.widths.is_empty()
    }

    pub fn forget(&mut self) {
        self.widths.clear();
    }
}

/// Measures with the embedded fonts and the client's widths, and notes the runs it lacks.
pub struct Measure<'c> {
    client: &'c ClientWidths,
    needs: RefCell<IndexSet<(Role, String)>>,
}

impl<'c> Measure<'c> {
    pub fn new(client: &'c ClientWidths) -> Self {
        Measure {
            client,
            needs: RefCell::new(IndexSet::new()),
        }
    }

    /// A text's width in a role, in pixels; infinite when the client has not measured a run of it yet.
    pub fn width(&self, role: Role, text: &str) -> f64 {
        let font = role.font();
        let fonts = fonts();
        let faces = fonts.faces(font.family);
        let text = blanks(text);
        let mut width = 0.0;
        let mut lacking = false;
        for (source, run) in runs(font.family, &text) {
            match source {
                Source::Face(face) => {
                    width +=
                        shaped(faces[face].at(font.weight), run) as f64 * font.size / fonts.upem
                }
                Source::Client => match self.client.get(role, run) {
                    Some(measured) => width += measured,
                    None => {
                        lacking = true;
                        self.needs.borrow_mut().insert((role, run.to_string()));
                    }
                },
            }
        }
        if lacking { f64::INFINITY } else { width }
    }

    /// A text's width in a font: in the role that is that font where one is (no two roles share
    /// a font), else with the embedded faces alone. `None` where no role is that font and a run of
    /// the text is none the core's fonts draw: the client could not be asked for its width.
    pub fn width_in(&self, font: Font, text: &str) -> Option<f64> {
        if let Some(role) = Role::all().find(|role| role.font() == font) {
            return Some(self.width(role, text));
        }
        let fonts = fonts();
        let faces = fonts.faces(font.family);
        let text = blanks(text);
        let mut width = 0.0;
        for (source, run) in runs(font.family, &text) {
            match source {
                Source::Face(face) => {
                    width +=
                        shaped(faces[face].at(font.weight), run) as f64 * font.size / fonts.upem
                }
                Source::Client => return None,
            }
        }
        Some(width)
    }

    /// The runs the client is to measure, in the order they were met.
    pub fn needs(&self) -> Vec<(Role, String)> {
        self.needs.borrow().iter().cloned().collect()
    }
}

/// Where the browsers' shapers part a run into words shaped apart, kerning nothing across: a zero
/// width space and a soft hyphen (both measured, Chromium and WebKit alike; #116).
fn parts_words(c: char) -> bool {
    matches!(c, '\u{200B}' | '\u{00AD}')
}

/// A run's advance in a face, in its units: shaped as the browsers shape it, with the font's
/// default features (kerning, its substitutions), its words apart where theirs are.
fn shaped(face: &rustybuzz::Face, run: &str) -> i64 {
    run.split_inclusive(parts_words)
        .map(|word| {
            let mut buffer = rustybuzz::UnicodeBuffer::new();
            buffer.push_str(word);
            buffer.guess_segment_properties();
            let glyphs = rustybuzz::shape(face, &[], buffer);
            glyphs
                .glyph_positions()
                .iter()
                .map(|position| i64::from(position.x_advance))
                .sum::<i64>()
        })
        .sum()
}
