//! A lesson's text on a touch screen (#57; apps/web `tutorials/touch.ts`), where its step or hint has no
//! text of its own for it: a finger taps, where a mouse presses or clicks. The keys of a keyboard keep
//! their verb.

use crate::js::is_space;

/// The keys a text may name after "press": those keep the word.
const KEYS: [&str; 13] = [
    "Delete",
    "Escape",
    "Esc",
    "Enter",
    "Return",
    "Backspace",
    "Tab",
    "Shift",
    "Ctrl",
    "Cmd",
    "Alt",
    "Option",
    "Space",
];

/// `\w`.
fn in_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// The word a text begins with, of ASCII letters, digits and `_`.
fn word(text: &str) -> &str {
    text.split(|c| !in_word(c)).next().unwrap_or_default()
}

/// Whether a key is named next: spaces, the stars of bold, the key.
fn names_key(after: &str) -> bool {
    let next = after.trim_start_matches(is_space);
    next.len() < after.len() && KEYS.contains(&word(next.trim_start_matches('*')))
}

/// "tap" with the ending of a word that presses or clicks; none for another word.
fn tapped(word: &str, after: &str) -> Option<&'static str> {
    let lower = |c: char| c.to_ascii_lowercase();
    let first = word.chars().next().map(lower)?;
    let rest = &word[1..];
    match (first, rest) {
        ('p', "ress" | "resses" | "ressed" | "ressing") if names_key(after) => None,
        ('p', "ress") | ('c', "lick") => Some("tap"),
        ('p', "resses") | ('c', "licks") => Some("taps"),
        ('p', "ressed") | ('c', "licked") => Some("tapped"),
        ('p', "ressing") | ('c', "licking") => Some("tapping"),
        _ => None,
    }
}

/// `forTouch`: taps where a text presses or clicks, double-taps where it double-clicks.
pub(crate) fn for_touch(text: &str) -> String {
    let mut said = String::with_capacity(text.len());
    let mut rest = text;
    // The word before, and a hyphen after it: `double-`.
    let mut doubled = false;
    while let Some(first) = rest.chars().next() {
        if !in_word(first) {
            said.push(first);
            rest = &rest[first.len_utf8()..];
            doubled = doubled && first == '-' && said.ends_with("ouble-");
            continue;
        }
        let one = word(rest);
        rest = &rest[one.len()..];
        match tapped(one, rest) {
            Some(tap) if first.is_ascii_uppercase() && !doubled => {
                said.push('T');
                said.push_str(&tap[1..]);
            }
            Some(tap) => said.push_str(tap),
            None => said.push_str(one),
        }
        doubled = one == "double" || one == "Double";
    }
    said
}
