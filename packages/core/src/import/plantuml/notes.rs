//! A note as PlantUML writes it in any of its diagrams (`uml/plantumlReadNotes.ts`): on one line
//! after a colon or over several up to `end note`; beside a thing, over lifelines, on the line
//! before it, on its own with an alias, after a step of an activity; with its colour.

use super::Halt;
use super::lines::{Line, bare, breaks};
use crate::import::pattern::pattern;
use crate::js::trim;

/// `ReadNote`.
#[derive(Default)]
pub(super) struct Note {
    pub(super) line: usize,
    /// Where it stands: `left`, `right`, `top`, `bottom`, `over`, `across`; none when it says not.
    pub(super) position: Option<String>,
    /// The names of what it stands beside or over, as written.
    pub(super) targets: Vec<String>,
    /// On the line just before it (`note on link`).
    pub(super) on_link: bool,
    /// A note of its own, `floating note` in an activity.
    pub(super) floating: bool,
    pub(super) alias: Option<String>,
    pub(super) colour: Option<String>,
    pub(super) text: String,
}

/// The text of a note as kept: its lines, a `\n` it writes a line break.
fn note_text(lines: &[&str]) -> String {
    trim(&breaks(&lines.join("\n"), "\n")).to_owned()
}

/// `readNote`: the note that starts at `lines[at]`, and the index of the line after it; none when
/// that line is no note.
pub(super) fn read_note(lines: &[Line], at: usize) -> Result<Option<(Note, usize)>, Halt> {
    let Line { text, line } = &lines[at];
    let Some(head) = pattern!(r"^(floating\s+)?([hr]?note)\b\s*(.*)$", "i").exec(text) else {
        return Ok(None);
    };
    let rest = trim(head.or(3));
    let mut note = Note {
        line: *line,
        floating: head.get(1).is_some(),
        ..Note::default()
    };
    if let Some(quoted) = pattern!(r#"^"((?:[^"\\]|\\.)*)"\s*as\s+(\S+)\s*(#\S+)?$"#).exec(rest) {
        note.text = note_text(&[quoted.or(1)]);
        note.alias = quoted.get(2).map(str::to_owned);
        note.colour = quoted.get(3).map(str::to_owned);
        return Ok(Some((note, at + 1)));
    }
    if let Some(named) = pattern!(r"^as\s+(\S+)\s*(#\S+)?$").exec(rest) {
        note.alias = named.get(1).map(str::to_owned);
        note.colour = named.get(2).map(str::to_owned);
    } else {
        // A colon that ends what is said before the text: not one of `::`.
        let colon = pattern!(r"(?<!:):(?!:)")
            .exec(rest)
            .map(|found| found.start());
        let before = colon.map_or(rest, |colon| trim(&rest[..colon]));
        let mut targets = before;
        if let Some(found) = pattern!(
            r"^(left|right|top|bottom|over|across)\b\s*(?:(of|on)\b)?\s*(.*)$",
            "i"
        )
        .exec(before)
        {
            note.position = Some(found.or(1).to_ascii_lowercase());
            targets = trim(found.or(3));
        } else if pattern!(r"^on\s+link\b", "i").test(before) {
            targets = trim(&before["on".len()..]);
        } else if let Some(of) = pattern!(r"^of\b(?:\s+)?", "i").exec(before) {
            // `of` alone is a name, as is one with what is no space after it.
            if of.end() > "of".len() {
                targets = &before[of.end()..];
            }
        }
        if let Some(colour) = pattern!(r"\s*(#\S+)$").exec(targets) {
            note.colour = colour.get(1).map(str::to_owned);
            targets = trim(&targets[..colour.start()]);
        }
        if targets.eq_ignore_ascii_case("link") {
            note.on_link = true;
            targets = "";
        }
        if !targets.is_empty() {
            let targets = pattern!(r"\s*,\s*").split(targets).into_iter();
            note.targets = targets.map(|one| bare(one).to_owned()).collect();
        }
        if let Some(colon) = colon {
            note.text = note_text(&[trim(&rest[colon + 1..])]);
            return Ok(Some((note, at + 1)));
        }
    }
    // A note over several lines, up to its end.
    let ends = |line: &Line| pattern!(r"^end\s?[hr]?note$", "i").test(&line.text);
    let Some(length) = lines[at + 1..].iter().position(ends) else {
        return Err(Halt::at("This note is not closed with end note", *line));
    };
    let body = &lines[at + 1..at + 1 + length];
    let body: Vec<&str> = body.iter().map(|line| line.text.as_str()).collect();
    note.text = note_text(&body);
    Ok(Some((note, at + length + 2)))
}
