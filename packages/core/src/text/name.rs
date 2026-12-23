//! The name of a card as the canvas has it (`.card-name`, canvas/ObjectNode.vue), apps/web's
//! `scene/cardName.ts`: in as many lines as it takes, broken where the browsers break a text
//! (`flow.rs`) and where one of its words begins (canvas/nameBreaks.ts).

use unicode_segmentation::UnicodeSegmentation;

use super::flow::{Run, fits, lines, up};
use super::roles::{Font, Role};
use crate::js::{is_space, round};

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
    /// Whether it ends inside a word, which goes on in the next line.
    pub goes_on: bool,
}

/// Whether a word of a name begins between two characters (`PIECE`): "PerMinute|Tariff",
/// "SMS|Gateway", and after a hyphen, a dot, a slash or an underscore.
fn begins(before: char, c: char, after: Option<char>) -> bool {
    let small = |c: char| c.is_ascii_lowercase();
    let large = |c: char| c.is_ascii_uppercase();
    (large(c)
        && (small(before) || before.is_ascii_digit() || large(before) && after.is_some_and(small)))
        || (matches!(before, '-' | '_' | '.' | '/') && !is_space(c))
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
    let mut rest = name;
    set.into_iter()
        .map(|line| {
            let said = line.parts.iter().flat_map(|part| part.text.chars());
            let text: String = said.filter(|&c| c != BREAK).collect();
            for letter in text.chars().filter(|&c| !is_space(c)) {
                rest = rest.trim_start_matches(|c| is_space(c) || c == SOFT_HYPHEN);
                rest = rest.strip_prefix(letter).unwrap_or(rest);
            }
            NameLine {
                text,
                width: up(line.width),
                over: !fits(line.width, room),
                goes_on: !rest.is_empty() && !rest.starts_with(is_space),
            }
        })
        .collect()
}

/// `farPortName`: the lines of a port's name in a room so wide, broken at its blanks alone, with their
/// widths.
pub(crate) fn port_name_lines(
    name: &str,
    room: f64,
    measure: &dyn Fn(&str, Role) -> f64,
) -> Vec<(String, f64)> {
    let wide = |said: &str| measure(said, Role::Description);
    let whole = wide(name);
    if whole.is_infinite() {
        // Not known yet: what its lines may be is asked for at once.
        let words: Vec<&str> = name.split(' ').collect();
        for from in 0..words.len() {
            for to in from + 1..=words.len() {
                wide(&words[from..to].join(" "));
            }
        }
    }
    if whole.is_infinite() || fits(whole, room) {
        return vec![(name.to_string(), whole)];
    }
    let run = [Run::plain(name, Role::Description.font())];
    let measure = |_: Font, _: bool, said: &str| Ok(wide(said));
    let set = lines(&run, room, false, &measure).expect("a measure that refuses nothing");
    set.iter()
        .map(|line| {
            let said: String = line.parts.iter().map(|part| part.text.as_str()).collect();
            let width = wide(&said);
            (said, width)
        })
        .collect()
}

/// Lines of a name far out (`FAR_LINE`): as high as near for their size, closer where there is no room
/// for that, and so many at the most.
const TALL: f64 = 1.25;
const CLOSE: f64 = 1.05;
const MOST: usize = 3;
const SOFT_HYPHEN: char = '\u{ad}';
/// The size a name has near, which it is measured in.
const NAME_SIZE: f64 = 15.0;

/// `evenly`: a word too wide for its line with its places to break (J179): into as few lines as hold
/// it, each about as long as the others, never within 3 letters of either end; where no such cut
/// fits, with the closest there are.
fn evenly(word: &str, fits_line: &dyn Fn(&str) -> bool) -> String {
    let letters: Vec<&str> = word.graphemes(true).collect();
    let mut parts = vec![word.to_string()];
    for lines in 2..=letters.len() / 3 {
        let cut = |k: usize| match k {
            0 => 0,
            _ if k == lines => letters.len(),
            _ => (round((letters.len() * k) as f64 / lines as f64) as usize)
                .clamp(3, letters.len() - 3),
        };
        parts = (0..lines)
            .map(|k| letters[cut(k)..cut(k + 1).max(cut(k))].concat())
            .collect();
        let ends = |k: usize| if k + 1 < lines { "-" } else { "" };
        if (0..lines).all(|k| fits_line(&format!("{}{}", parts[k], ends(k)))) {
            break;
        }
    }
    parts.join(&SOFT_HYPHEN.to_string())
}

/// A name far out (`farCardName`): its lines with their widths near, the last cut off where there is
/// more to say, and how large and how high each is drawn.
pub(crate) struct FarName {
    pub lines: Vec<(String, f64)>,
    pub cut: bool,
    pub size: f64,
    pub tall: f64,
}

impl FarName {
    /// As large as its widest word leaves the room for, between two sizes, in a room so high. A word
    /// is what a line may end after (`begins`); one too wide at the least size breaks (`evenly`), but
    /// where it fits at one a little smaller, which is read as well (`Far::tight`).
    pub(crate) fn of(
        name: &str,
        room: f64,
        (common, most): (f64, f64),
        tight: f64,
        height: f64,
        measure: &dyn Fn(&str, Role) -> f64,
    ) -> FarName {
        let wide = |said: &str| measure(said, Role::Name);
        let broken = with_breaks(name);
        let pieces = || broken.split_inclusive(|c| c == BREAK || is_space(c));
        let word = |piece: &str| piece.trim_end_matches(|c| c == BREAK || is_space(c)).len();
        let longest = pieces()
            .map(|piece| &piece[..word(piece)])
            .filter(|piece| !piece.is_empty())
            .fold(1.0, |most: f64, piece| most.max(wide(piece)));
        let widest = longest * 1.04;
        if widest.is_infinite() {
            // Not known yet: its letters are asked for with its words, for what is made of them then.
            for letter in name.graphemes(true) {
                wide(letter);
            }
            return FarName {
                lines: vec![(name.to_string(), 0.0)],
                cut: false,
                size: common,
                tall: TALL * common,
            };
        }
        // The most at which the longest word has its line.
        let holding = (room * NAME_SIZE) / (longest * 1.01);
        let least = if holding < common && holding >= tight {
            holding
        } else {
            common
        };
        let set = |size: f64| {
            // Set as near, in a room as much narrower as its letters are larger.
            let own = (room * NAME_SIZE) / size;
            let fits_line = |said: &str| wide(said) * 1.01 <= own;
            let mut said = String::new();
            for piece in pieces() {
                let (word, end) = piece.split_at(word(piece));
                if size > least || holding >= least || fits_line(word) {
                    said.push_str(word);
                } else {
                    said.push_str(&evenly(word, &fits_line));
                }
                said.push_str(end);
            }
            let run = [Run::plain(&said, Role::Name.font())];
            let measure = |_: Font, _: bool, said: &str| Ok(wide(said));
            let set = lines(&run, own, true, &measure).expect("a measure that refuses nothing");
            let shown = |line: &super::flow::Line| -> String {
                let said = line.parts.iter().flat_map(|part| part.text.chars());
                said.filter(|&c| c != BREAK && c != SOFT_HYPHEN).collect()
            };
            let lines: Vec<String> = set.iter().map(shown).collect();
            let holds = (height / (CLOSE * size) + 1e-6).floor() as usize;
            (size, own, lines, holds.clamp(1, MOST))
        };
        let mut now = set(((room * NAME_SIZE) / widest).min(most).max(least));
        if now.2.len() > now.3 && now.0 > least {
            now = set(least);
        }
        let (size, own, mut lines, holds) = now;
        let cut = lines.len() > holds;
        if cut {
            lines.truncate(holds - 1);
            let rest = rest_of(name, &lines);
            lines.push(super::truncate(
                measure as &dyn Fn(&str, Role) -> f64,
                Role::Name,
                &rest,
                own,
            ));
        }
        FarName {
            cut,
            size,
            tall: (TALL * size).min(height / lines.len() as f64),
            lines: lines
                .into_iter()
                .map(|line| {
                    let width = wide(&line);
                    (line, width)
                })
                .collect(),
        }
    }
}

/// `restOf`: what is left of a name after some lines of it, their hyphens where it was broken passed
/// over.
fn rest_of(name: &str, lines: &[String]) -> String {
    let mut rest = name;
    for letter in lines.iter().flat_map(|line| line.chars()) {
        if !is_space(letter) {
            rest = rest.trim_start_matches(is_space);
        }
        rest = rest.strip_prefix(letter).unwrap_or(rest);
    }
    rest.trim_start_matches(is_space).to_string()
}
