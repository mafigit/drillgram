//! D2 from anywhere (`readD2` of `diagram/d2Read.ts`), in steps as the reference takes them: the
//! text into statements (`read.rs`), what D2 makes of them, with vars, classes and globs
//! (`board.rs`, `glob.rs`), and that made ours (`build.rs`), with what is left out counted
//! (`left.rs`). A text Drillgram's own export wrote is read exactly as written (`own.rs`); one
//! edited by hand until that reader refuses it is read as any other.

mod board;
mod build;
mod glob;
mod left;
mod own;
mod read;

use serde_json::Value;

use super::pattern::pattern;
use super::{Stop, validate};

/// What Drillgram's own export writes at its top, at the start of a line: `vars: {`, then the C4
/// level (`^vars: \{\r?\n {2}c4-level: \w+\r?$`, with `m`).
fn is_our_export(text: &str) -> bool {
    let ends_line =
        |c: Option<char>| c.is_none_or(|c| matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}'));
    text.match_indices("vars: {").any(|(at, _)| {
        ends_line(text[..at].chars().next_back())
            && pattern!(r"^vars: \{\r?\n {2}c4-level: \w+")
                .exec(&text[at..])
                .is_some_and(|found| ends_line(text[at + found.end()..].chars().next()))
    })
}

/// The diagram of a text of D2's, and in words what is left out of it.
pub(super) fn read(text: &str) -> Result<(Value, Vec<String>), Stop> {
    if is_our_export(text)
        && let Some(diagram) = own::read(text)
    {
        return Ok((diagram, Vec::new()));
    }
    let board = board::Board::read(&read::statements(text)?)?;
    let mut builder = build::Builder::new(&board);
    let diagram = builder.build();
    if let Some(problem) = validate::problem(&diagram) {
        return Err(Stop::whole(problem));
    }
    let left = builder.left.words(&board);
    Ok((diagram, left.into_iter().flatten().collect()))
}
