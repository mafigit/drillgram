//! The name of a card as the canvas has it (`.card-name`, canvas/ObjectNode.vue), apps/web's
//! `scene/cardName.ts`: in as many lines as it takes, broken where the browsers break a text
//! (`flow.rs`) and where one of its words begins (canvas/nameBreaks.ts).

use super::flow::{Run, fits, lines, up};
use super::roles::{Font, Role};

/// A place to break that shows nothing: what a `<wbr>` is in a line.
const BREAK: char = '\u{200b}';

/// A line of a name.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct NameLine {
    pub text: String,
    /// In the browsers' units.
    pub width: f64,
    /// Whether it is wider than its room: one word that is too long.
    pub over: bool,
}

/// Whether a word of a name begins between two characters (`PIECE`): "PerMinute|Tariff",
/// "SMS|Gateway", and after a hyphen, a dot, a slash or an underscore.
fn begins(before: char, c: char, after: Option<char>) -> bool {
    let small = |c: char| c.is_ascii_lowercase();
    let large = |c: char| c.is_ascii_uppercase();
    (large(c)
        && (small(before) || before.is_ascii_digit() || large(before) && after.is_some_and(small)))
        || (matches!(before, '-' | '_' | '.' | '/') && !crate::js::is_space(c))
}

/// A name with every place it may break at besides its blanks.
fn with_breaks(name: &str) -> String {
    let mut chars = name.chars().peekable();
    let mut said = String::with_capacity(name.len());
    let mut before = None;
    while let Some(c) = chars.next() {
        if before.is_some_and(|before| begins(before, c, chars.peek().copied())) {
            said.push(BREAK);
        }
        said.push(c);
        before = Some(c);
    }
    said
}

/// A name's lines in a room so wide; without `anywhere` a word too long for one stays whole.
pub(crate) fn name_lines(
    name: &str,
    room: f64,
    anywhere: bool,
    measure: &dyn Fn(&str, Role) -> f64,
) -> Vec<NameLine> {
    let run = [Run::plain(&with_breaks(name), Role::Name.font())];
    let measure = |_: Font, _: bool, said: &str| Ok(measure(said, Role::Name));
    let set = lines(&run, room, anywhere, &measure).expect("a measure that refuses nothing");
    set.into_iter()
        .map(|line| NameLine {
            text: line
                .parts
                .iter()
                .flat_map(|part| part.text.chars())
                .filter(|&c| c != BREAK)
                .collect(),
            width: up(line.width),
            over: !fits(line.width, room),
        })
        .collect()
}
