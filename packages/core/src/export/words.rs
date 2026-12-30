//! What the writers share: the parts of a diagram as they ask for them, and a text on one line.

use serde_json::Value;

use crate::js::{is_space, trim};

/// A text of a diagram's part; none where it is left out.
pub(super) fn text<'v>(of: &'v Value, key: &str) -> Option<&'v str> {
    of.get(key)?.as_str()
}

/// A text that says something.
pub(super) fn filled<'v>(of: &'v Value, key: &str) -> Option<&'v str> {
    text(of, key).filter(|said| !said.is_empty())
}

pub(super) fn id(of: &Value) -> &str {
    text(of, "id").unwrap_or_default()
}

pub(super) fn list<'v>(of: &'v Value, key: &str) -> &'v [Value] {
    of.get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

pub(super) fn is(of: &Value, key: &str) -> bool {
    of.get(key) == Some(&Value::Bool(true))
}

/// What a box is in UML.
pub(super) fn metaclass(of: &Value) -> Option<&str> {
    text(of.get("uml")?, "metaclass")
}

/// `replace(/\s*[\r\n]+\s*/g, ' ')`: a line break with the space around it one space.
pub(super) fn unbroken(text: &str) -> String {
    broken(text, &['\r', '\n'], " ")
}

/// Every run of space with one of `breaks` in it as `by`.
fn broken(text: &str, breaks: &[char], by: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(is_space) {
        out.push_str(&rest[..at]);
        let after = rest[at..].trim_start_matches(is_space);
        let space = &rest[at..rest.len() - after.len()];
        out.push_str(if space.contains(breaks) { by } else { space });
        rest = after;
    }
    out + rest
}

/// A text on one line with no double quote, as Mermaid (`quotable`) and PlantUML (`plantumlText`) can write it
/// between quotes.
pub(super) fn quotable(text: &str) -> String {
    trim(&unbroken(&text.replace('"', "'"))).to_string()
}

/// A description as PlantUML's note writes it: its lines kept as `\n`.
pub(super) fn noted(text: &str) -> String {
    broken(trim(&text.replace('"', "'")), &['\n'], "\\n")
}

/// `(what ?? []).filter(Boolean).join(' ')`.
pub(super) fn spaced(words: &[&str]) -> String {
    let said: Vec<&str> = words.iter().copied().filter(|w| !w.is_empty()).collect();
    said.join(" ")
}

/// `btoa`.
pub(crate) fn base64(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for three in bytes.chunks(3) {
        let at = |i: usize| u32::from(three.get(i).copied().unwrap_or(0));
        let all = at(0) << 16 | at(1) << 8 | at(2);
        for digit in 0..4 {
            let sextet = all >> (18 - 6 * digit) & 63;
            out.push(if digit > three.len() {
                '='
            } else {
                char::from(DIGITS[sextet as usize])
            });
        }
    }
    out
}
