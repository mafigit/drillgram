//! The width of a text in a role: the embedded runs shaped, the client's runs as it measured them.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use indexmap::IndexSet;
use rustybuzz::{Direction, GlyphBuffer, Script, ShapePlan, UnicodeBuffer};

use super::fonts::fonts;
use super::itemise::{Source, blanks, runs};
use super::plain;
use super::roles::{Font, Role};

/// The widths a client measured, by role and run.
#[derive(Default)]
pub struct ClientWidths {
    widths: HashMap<(Role, String), f64>,
    edition: u64,
}

impl ClientWidths {
    pub fn new() -> Self {
        Self::default()
    }

    /// A run's width, as the client measured it in a role.
    pub fn give(&mut self, role: Role, run: &str, width: f64) {
        let was = self.widths.insert((role, run.to_string()), width);
        if was.is_some_and(|was| was != width) {
            self.edition += 1;
        }
    }

    /// Another one once a width it gave may be another: what was measured before is to be measured
    /// again then. A run given for the first time changes nothing measured before.
    pub fn edition(&self) -> u64 {
        self.edition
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
        self.edition += 1;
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

    /// The edition of the client's widths (`ClientWidths::edition`).
    pub fn edition(&self) -> u64 {
        self.client.edition()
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

/// What a plan is made of besides its face, which is embedded and stays where it is.
type PlanKey = (*const rustybuzz::Face<'static>, Direction, Script);

thread_local! {
    /// How each face shapes a script in a direction (HarfBuzz's shape plan). `rustybuzz::shape`
    /// makes one anew for every word, most of what measuring a picture's texts took.
    static PLANS: RefCell<HashMap<PlanKey, Rc<ShapePlan>>> = RefCell::default();
}

/// The plan `rustybuzz::shape` would make for a buffer whose direction and script are guessed: no
/// language, no features of ours.
fn plan_of(face: &rustybuzz::Face<'static>, buffer: &UnicodeBuffer) -> Rc<ShapePlan> {
    let (direction, script) = (buffer.direction(), buffer.script());
    PLANS.with_borrow_mut(|plans| {
        plans
            .entry((std::ptr::from_ref(face), direction, script))
            .or_insert_with(|| {
                // A text of digits or signs alone has no script; the buffer says "unknown".
                let known = (script != rustybuzz::script::UNKNOWN).then_some(script);
                Rc::new(ShapePlan::new(face, direction, known, None, &[]))
            })
            .clone()
    })
}

/// A word shaped, and the script it is taken for where the word is only a part of one.
pub(super) fn glyphs(
    face: &rustybuzz::Face<'static>,
    word: &str,
    script: Option<Script>,
) -> GlyphBuffer {
    let mut buffer = UnicodeBuffer::new();
    buffer.push_str(word);
    if let Some(script) = script {
        buffer.set_script(script);
    }
    buffer.guess_segment_properties();
    let plan = plan_of(face, &buffer);
    rustybuzz::shape_with_plan(face, &plan, buffer)
}

/// The advance of a word shaped, in the face's units.
pub(super) fn advance(glyphs: &GlyphBuffer) -> i64 {
    glyphs
        .glyph_positions()
        .iter()
        .map(|position| i64::from(position.x_advance))
        .sum()
}

/// A run's advance in a face, in its units: shaped as the browsers shape it, with the font's
/// default features (kerning, its substitutions), its words apart where theirs are. Plain letters
/// are summed from the pairs they stand in (`plain.rs`), which says the same and shapes nothing
/// twice.
pub(super) fn shaped(face: &rustybuzz::Face<'static>, run: &str) -> i64 {
    if let Some(advance) = plain::advance_of(face, run) {
        return advance;
    }
    run.split_inclusive(parts_words)
        .map(|word| advance(&glyphs(face, word, None)))
        .sum()
}
