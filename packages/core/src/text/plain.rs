//! The width of plain letters (ASCII's, from the space to `~`), summed from the pairs they stand in.
//!
//! In the embedded faces what one plain letter does to another's advance is kerning, which looks at
//! two neighbours, and a ligature (`ff`, `fi`, `tt`, `->`, `<--`, …). So the advance of a letter
//! before another is found by shaping the two once, and every further text is a sum. Where two
//! letters become another sign than they are apart, the stretch of such letters is shaped with a
//! neighbour on either side, once too. `text/tests.rs` holds the sums against shaping: a face
//! whose rules reach further would fail there.

use std::cell::RefCell;
use std::collections::HashMap;

use rustybuzz::{Face, Script, script};

use super::measure::{advance, glyphs};

const FIRST: u8 = b' ';
const LAST: u8 = b'~';
const LETTERS: usize = (LAST - FIRST + 1) as usize;

/// The longest stretch of joined letters worth keeping: `<-->` and its neighbours are 6; a rule of
/// hyphens drawn in a text is of any length.
const KEPT: usize = 8;

/// Not asked for yet, in a table of pairs.
const UNKNOWN: i32 = i32::MIN;
/// The two become another sign, by themselves or with the next.
const JOINED: i32 = i32::MIN + 1;

/// What is known of a face's plain letters, for texts taken for one script.
struct Table {
    /// The advance of each letter by itself.
    alone: [i32; LETTERS],
    /// The advance of a letter before another, by both.
    before: Vec<i32>,
    /// The advance of stretches of letters that join, a neighbour on either side included.
    joined: HashMap<String, i64>,
}

type TableKey = (*const Face<'static>, bool);

thread_local! {
    static TABLES: RefCell<HashMap<TableKey, Table>> = RefCell::default();
}

/// The text of some plain letters.
fn text_of(letters: &[u8]) -> &str {
    std::str::from_utf8(letters).expect("plain letters are ASCII")
}

impl Table {
    fn new(face: &Face<'static>, script: Script) -> Self {
        let alone = std::array::from_fn(|at| {
            advance(&glyphs(face, text_of(&[FIRST + at as u8]), Some(script))) as i32
        });
        Table {
            alone,
            before: vec![UNKNOWN; LETTERS * LETTERS],
            joined: HashMap::new(),
        }
    }

    fn alone(&self, letter: u8) -> i64 {
        i64::from(self.alone[usize::from(letter - FIRST)])
    }

    /// The advance of a letter before another, `JOINED` where the two are drawn as another sign.
    fn before(&mut self, face: &Face<'static>, script: Script, pair: [u8; 2]) -> i32 {
        let [a, b] = pair.map(|letter| usize::from(letter - FIRST));
        let at = a * LETTERS + b;
        if self.before[at] == UNKNOWN {
            let shaped = glyphs(face, text_of(&pair), Some(script));
            let own = |letter: u8| face.glyph_index(char::from(letter)).map(|g| u32::from(g.0));
            let apart = shaped
                .glyph_infos()
                .iter()
                .map(|glyph| Some(glyph.glyph_id))
                .eq(pair.map(own));
            // Two hyphens stay two signs, but with a third letter they are an arrow's shaft.
            self.before[at] = if apart && pair != *b"--" {
                advance(&shaped) as i32 - self.alone[b]
            } else {
                JOINED
            };
        }
        self.before[at]
    }

    fn advance_of(&mut self, face: &Face<'static>, script: Script, run: &[u8]) -> i64 {
        let mut sum = 0;
        let mut at = 0;
        while at + 1 < run.len() {
            let advance = self.before(face, script, [run[at], run[at + 1]]);
            if advance != JOINED {
                sum += i64::from(advance);
                at += 1;
                continue;
            }
            // From the letter before the stretch to the one after it, whose own advance is still
            // to come with what follows it.
            let from = at.saturating_sub(1);
            let mut to = at + 1;
            while to + 1 < run.len() && self.before(face, script, [run[to], run[to + 1]]) == JOINED
            {
                to += 1;
            }
            let end = (to + 1).min(run.len() - 1);
            let stretch = text_of(&run[from..=end]);
            let shaped = match self.joined.get(stretch) {
                Some(shaped) => *shaped,
                None => {
                    let shaped = advance_shaped(face, stretch, script);
                    if stretch.len() <= KEPT {
                        self.joined.insert(stretch.to_string(), shaped);
                    }
                    shaped
                }
            };
            sum += shaped;
            if from < at {
                // The pair before the stretch is counted already.
                sum -= i64::from(self.before(face, script, [run[from], run[at]]));
            }
            if end == to {
                return sum;
            }
            sum -= self.alone(run[end]);
            at = end;
        }
        sum + run.get(at).map_or(0, |last| self.alone(*last))
    }
}

fn advance_shaped(face: &Face<'static>, text: &str, script: Script) -> i64 {
    advance(&glyphs(face, text, Some(script)))
}

/// The advance of a run of plain letters in a face, in its units; `None` for any other run.
pub(super) fn advance_of(face: &Face<'static>, run: &str) -> Option<i64> {
    let run = run.as_bytes();
    if !run.iter().all(|letter| (FIRST..=LAST).contains(letter)) {
        return None;
    }
    // A text of digits and signs alone is of no script, and a font may have other rules for it.
    let latin = run.iter().any(u8::is_ascii_alphabetic);
    let script = if latin {
        script::LATIN
    } else {
        script::UNKNOWN
    };
    TABLES.with_borrow_mut(|tables| {
        let table = tables
            .entry((std::ptr::from_ref(face), latin))
            .or_insert_with(|| Table::new(face, script));
        Some(table.advance_of(face, script, run))
    })
}
