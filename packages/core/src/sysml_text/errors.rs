//! Where a SysML v2 text does not read, and why (`packages/model/src/sysml/text/errors.ts`): line
//! and column count from 1, the column and the offset in UTF-16 code units, as an editor counts.

use super::cst::Offsets;

/// Why a text gave no tree: it does not read, or the core does not say what the reference does.
#[derive(Clone, Debug, PartialEq)]
pub enum Fault {
    Unread(Unread),
    /// What the reference answers depends on its engine: how deep its stack goes, half a character.
    Unported(&'static str),
}

/// A `SysmlSyntaxError`: what is wrong and the byte of the text it starts at.
#[derive(Clone, Debug, PartialEq)]
pub struct Unread {
    /// None where the reference cuts a character of the text in two to say it: no Rust text can.
    pub message: Option<String>,
    pub offset: usize,
}

/// A text nested deeper than the core reads (`parser::DEEPEST`): the reference reads it as long as
/// the stack of its engine lasts.
pub const TOO_DEEP: Fault =
    Fault::Unported("a SysML text nested so deep that reading it depends on the engine's stack");

/// `lineColumn`: the line and the column, both from 1, of a byte of the text. A line ends at "\n",
/// "\r\n" or a lone "\r".
pub fn line_column(text: &str, offset: usize) -> (usize, usize) {
    let bytes = text.as_bytes();
    let (mut line, mut start) = (1, 0);
    let mut i = 0;
    while i < offset.min(bytes.len()) {
        if bytes[i] == b'\n' || bytes[i] == b'\r' {
            if bytes[i] == b'\r' && bytes.get(i + 1) == Some(&b'\n') {
                i += 1;
            }
            line += 1;
            start = i + 1;
        }
        i += 1;
    }
    let column = text
        .get(start..offset)
        .map_or(0, |before| before.encode_utf16().count() + 1);
    (line, column)
}

/// An error as the boundary says it: `{message, line, column, offset}` of `SysmlSyntaxError`.
pub fn error_json(text: &str, unread: &Unread) -> Option<serde_json::Value> {
    let (line, column) = line_column(text, unread.offset);
    let offset = Offsets::of(text).utf16(unread.offset);
    Some(
        serde_json::json!({ "message": unread.message.as_ref()?, "line": line, "column": column, "offset": offset }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_lines_as_a_person_and_columns_as_an_editor() {
        assert_eq!(line_column("a\nb\r\nc\rd", 7), (4, 1));
        assert_eq!(line_column("a\n😀b", 6), (2, 3));
        assert_eq!(line_column("", 0), (1, 1));
    }
}
