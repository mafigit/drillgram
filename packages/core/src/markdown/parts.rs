//! What blocks and texts share: the address and the title of a link, the names links are defined
//! by, a character written as `\*` or `&amp;`.

use std::collections::HashMap;

/// Where the links defined in a text (`[name]: address`) lead, by their names.
pub(super) type References = HashMap<String, String>;

/// A blank of Markdown's: a space or a tab.
pub(super) fn blank(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t')
}

/// The name of a definition as it is looked up: its blanks one space, its letters of one case.
pub(super) fn name_of(label: &str) -> String {
    let words: Vec<&str> = crate::js::trim(label)
        .split(crate::js::is_space)
        .filter(|word| !word.is_empty())
        .collect();
    words.join(" ").to_lowercase().to_uppercase()
}

/// Past the address of a link at `at`, and that address; none where there is none.
pub(super) fn destination(text: &str, at: usize, end: usize) -> Option<(usize, String)> {
    let bytes = &text.as_bytes()[..end];
    if bytes.get(at) == Some(&b'<') {
        let mut i = at + 1;
        while let Some(&byte) = bytes.get(i) {
            match byte {
                b'\n' | b'<' => return None,
                b'>' => return Some((i + 1, unescaped(&text[at + 1..i]))),
                b'\\' if i + 1 < end => i += 2,
                _ => i += 1,
            }
        }
        return None;
    }
    let mut depth = 0;
    let mut i = at;
    while let Some(&byte) = bytes.get(i) {
        match byte {
            0..=b' ' | 0x7F => break,
            b'\\' if i + 1 < end => {
                if bytes[i + 1] == b' ' {
                    i += 1;
                    break;
                }
                i += 2;
                continue;
            }
            b'(' => {
                depth += 1;
                if depth > 32 {
                    return None;
                }
            }
            b')' if depth == 0 => break,
            b')' => depth -= 1,
            _ => {}
        }
        i += 1;
    }
    // A sign after a backslash may be of more than one byte.
    while i < end && !text.is_char_boundary(i) {
        i += 1;
    }
    (i > at && depth == 0).then(|| (i, unescaped(&text[at..i])))
}

/// How the title of a link goes on.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Title {
    /// It ends before here.
    To(usize),
    /// It is open where the text ends: a definition's goes on in the next line.
    Open(u8),
    None,
}

/// The title that starts at `at`, in quotes or brackets.
pub(super) fn title(text: &str, at: usize, end: usize) -> Title {
    match text.as_bytes()[..end].get(at) {
        Some(&mark @ (b'"' | b'\'')) => title_goes_on(text, at + 1, end, mark),
        Some(b'(') => title_goes_on(text, at + 1, end, b')'),
        _ => Title::None,
    }
}

/// A title already open that ends in `mark`, from `at` on.
pub(super) fn title_goes_on(text: &str, at: usize, end: usize, mark: u8) -> Title {
    let bytes = &text.as_bytes()[..end];
    let mut i = at;
    while let Some(&byte) = bytes.get(i) {
        match byte {
            _ if byte == mark => return Title::To(i + 1),
            b'(' if mark == b')' => return Title::None,
            b'\\' if i + 1 < end => i += 2,
            _ => i += 1,
        }
    }
    Title::Open(mark)
}

/// A text with its `\*` and `&amp;` as what they say.
pub(super) fn unescaped(text: &str) -> String {
    let mut said = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(['\\', '&']) {
        said.push_str(&rest[..at]);
        rest = &rest[at..];
        let next = rest[1..].chars().next();
        if rest.starts_with('\\')
            && let Some(sign) = next.filter(char::is_ascii_punctuation)
        {
            said.push(sign);
            rest = &rest[2..];
        } else if let Some((length, character)) = reference_in_parts(rest) {
            said.push_str(&character);
            rest = &rest[length..];
        } else {
            said.push_str(&rest[..1]);
            rest = &rest[1..];
        }
    }
    said + rest
}

/// The character reference a text starts with, `&amp;` or `&#38;`: how long it is and what it says.
pub(super) fn reference(text: &str) -> Option<(usize, String)> {
    let name = name_in(text)?;
    let said = match name.strip_prefix('#') {
        None => super::names::said(name)?,
        Some(number) => {
            let (digits, code) = number_of(number)?;
            let hex = digits.len() < number.len();
            if digits.len() > if hex { 6 } else { 7 } {
                return None;
            }
            let said = code.filter(|&c| said_as_itself(c));
            said.unwrap_or('\u{FFFD}').to_string()
        }
    };
    Some((name.len() + 2, said))
}

/// The same inside an address or a title, where numbers are read to another rule: one of up to
/// eight digits that stands for no character is no reference, a longer one is read as HTML does.
fn reference_in_parts(text: &str) -> Option<(usize, String)> {
    let name = name_in(text)?;
    let Some(number) = name.strip_prefix('#') else {
        return reference(text);
    };
    let (digits, code) = number_of(number)?;
    let said = if digits.len() <= 8 {
        code.filter(|&c| said_as_itself(c))?
    } else {
        match code {
            Some('\0') | None => '\u{FFFD}',
            Some(c @ '\u{80}'..='\u{9F}') => in_windows(c),
            Some(c) => c,
        }
    };
    Some((name.len() + 2, said.to_string()))
}

/// What stands between a `&` and its `;`, where that may be a reference.
fn name_in(text: &str) -> Option<&str> {
    let end = text.bytes().take(34).position(|byte| byte == b';')?;
    let name = text[..end].strip_prefix('&')?;
    let rest = name.strip_prefix(|c: char| c.is_ascii_alphabetic() || c == '#')?;
    let named = !rest.is_empty() && rest.bytes().all(|byte| byte.is_ascii_alphanumeric());
    named.then_some(name)
}

/// The digits of `38` or `x26`, and the character of that number, where there is one.
fn number_of(number: &str) -> Option<(&str, Option<char>)> {
    let (digits, radix) = match number.strip_prefix(['x', 'X']) {
        Some(digits) => (digits, 16),
        None => (number, 10),
    };
    if digits.is_empty() || !digits.chars().all(|c| c.is_digit(radix)) {
        return None;
    }
    let code = u32::from_str_radix(digits, radix).ok();
    Some((digits, code.and_then(char::from_u32)))
}

/// Whether a character given by its number is that one, not U+FFFD: no control character and none
/// Unicode keeps unused.
fn said_as_itself(c: char) -> bool {
    let code = c as u32;
    let control = c.is_control() && !matches!(c, '\t' | '\n' | '\u{c}' | '\r');
    !control && !(0xFDD0..=0xFDEF).contains(&code) && code & 0xFFFE != 0xFFFE
}

/// What HTML takes a control character given by its number for: the one Windows had there.
fn in_windows(c: char) -> char {
    const SAID: [char; 32] = [
        '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8D}', 'Ž',
        '\u{8F}', '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9D}',
        'ž', 'Ÿ',
    ];
    SAID[c as usize - 0x80]
}
