//! The width of a text in a role: the embedded runs shaped, the client's runs as it measured them.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use indexmap::IndexSet;
use rustybuzz::{Direction, GlyphBuffer, Script, ShapePlan, UnicodeBuffer};
use unicode_segmentation::UnicodeSegmentation;

use super::fonts::fonts;
use super::itemise::{Source, blanks, runs};
use super::plain;
use super::roles::Role;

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

thread_local! {
    /// Whether the measuring under way (`ask::measured`) lacks the width of a run.
    static LACKING: Cell<bool> = const { Cell::new(false) };
}

/// Whether the measuring under way lacks a width: what is made of what it said is not to be done, the
/// client is asked first (`Session::changing`).
pub(crate) fn lacking() -> bool {
    LACKING.get()
}

/// A measuring begins, or is done.
pub(super) fn lacks_none() {
    LACKING.set(false);
}

/// About how wide a run is in a role that nobody measures (`guess::about`).
pub(crate) type Guess = fn(Role, &str) -> f64;

/// Measures with the embedded fonts and the client's widths, and notes the runs it lacks.
pub struct Measure<'c> {
    client: &'c ClientWidths,
    guess: Cell<Option<Guess>>,
    needs: RefCell<IndexSet<(Role, String)>>,
}

impl<'c> Measure<'c> {
    pub fn new(client: &'c ClientWidths) -> Self {
        Measure {
            client,
            guess: Cell::new(None),
            needs: RefCell::new(IndexSet::new()),
        }
    }

    /// From here on a run the client has not measured is as wide as `guess` says: it is no run that is
    /// lacking, and its width is not kept with the client's.
    pub(crate) fn guesses(&self, guess: Guess) {
        self.guess.set(Some(guess));
    }

    /// The edition of the client's widths (`ClientWidths::edition`).
    pub fn edition(&self) -> u64 {
        self.client.edition()
    }

    /// A text's width in a role, in pixels. A run the client has not measured yet is noted, and counts
    /// as wide as its clusters; infinite where it has not measured those either. Unless widths are
    /// guessed (`guesses`).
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
                Source::Client => match (self.client.get(role, run), self.guess.get()) {
                    (Some(measured), _) => width += measured,
                    (None, Some(guess)) => width += guess(role, run),
                    (None, None) => {
                        let about = self.lacks(role, run);
                        lacking |= about.is_none();
                        width += about.unwrap_or(0.0);
                    }
                },
            }
        }
        if lacking { f64::INFINITY } else { width }
    }

    /// Notes a run the client has not measured: about how wide it is, where its clusters are known.
    /// What breaks a line by that asks at once for the runs a later step measures, and not for one
    /// more in each round: a line of 20 ideographs took 20 (#119).
    fn lacks(&self, role: Role, run: &str) -> Option<f64> {
        (self.needs.borrow_mut()).insert((role, run.to_string()));
        LACKING.set(true);
        run.graphemes(true)
            .map(|cluster| self.client.get(role, cluster))
            .sum()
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

#[cfg(test)]
thread_local! {
    /// How many words were shaped, for the tests that say which are not.
    pub(super) static SHAPED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// A word shaped, and the script it is taken for where the word is only a part of one.
pub(super) fn glyphs(
    face: &rustybuzz::Face<'static>,
    word: &str,
    script: Option<Script>,
) -> GlyphBuffer {
    #[cfg(test)]
    SHAPED.with(|shaped| shaped.set(shaped.get() + 1));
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
    run.split_inclusive(parts_words)
        .map(|word| {
            // What parts the words is as wide as nothing: a name has one wherever it may break.
            plain::advance_of(face, word.trim_end_matches(parts_words))
                .unwrap_or_else(|| advance(&glyphs(face, word, None)))
        })
        .sum()
}
