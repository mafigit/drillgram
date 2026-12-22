//! Whether a text is well-formed, as the reference's parser asks before it reads: one way through
//! the text with the open tags on a stack. What it lets pass and what it says of the rest is that
//! package's, faults and all: a closing tag that ends in `/` closes nothing here, `<!x>` is text, an
//! element that closes itself does not count as the root.

use crate::import::Stop;
use crate::import::pattern::give_up;
use crate::js::{length, trim};

/// The space of XML, which is less than JavaScript's.
fn is_white(b: u8) -> bool {
    matches!(b, b' ' | b'\t' | b'\n' | b'\r')
}

fn is_name_start(c: char) -> bool {
    matches!(c,
        ':' | '_' | 'A'..='Z' | 'a'..='z' | '\u{c0}'..='\u{d6}' | '\u{d8}'..='\u{f6}'
        | '\u{f8}'..='\u{2ff}' | '\u{370}'..='\u{37d}' | '\u{37f}'..='\u{1fff}'
        | '\u{200c}'..='\u{200d}' | '\u{2070}'..='\u{218f}' | '\u{2c00}'..='\u{2fef}'
        | '\u{3001}'..='\u{d7ff}' | '\u{f900}'..='\u{fdcf}' | '\u{fdf0}'..='\u{fffd}')
}

fn is_name(name: &str) -> bool {
    let rest = |c: char| {
        is_name_start(c)
            || matches!(c, '-' | '.' | '0'..='9' | '\u{b7}' | '\u{300}'..='\u{36f}' | '\u{203f}'..='\u{2040}')
    };
    name.starts_with(is_name_start) && name.chars().all(rest)
}

/// A mistake at a place of the text.
fn wrong(text: &str, at: usize, words: impl AsRef<str>) -> Stop {
    let line = text.as_bytes()[..at.min(text.len())]
        .iter()
        .filter(|b| **b == b'\n')
        .count();
    Stop::at(format!("This is no XML: {}", words.as_ref()), line + 1)
}

/// Whether more than `n` UTF-16 units stand from here on: the reference asks so before it looks.
fn is_longer(text: &str, at: usize, n: usize) -> bool {
    text[at..].len() > n
        && text[at..]
            .chars()
            .take(n + 1)
            .map(char::len_utf16)
            .sum::<usize>()
            > n
}

/// The place of the last character of `what` after `at`, or the end of the text.
fn end_of(text: &str, at: usize, what: &str) -> usize {
    let found = text.get(at..).and_then(|rest| rest.find(what));
    found.map_or(text.len(), |found| at + found + what.len() - 1)
}

/// Past a comment, a CDATA section or a DOCTYPE, from its `!` to its last character; anything else
/// there stays where it is.
fn past_marked(text: &str, at: usize) -> usize {
    let rest = &text[at..];
    if rest.starts_with("!--") && is_longer(text, at, 5) {
        return end_of(text, at + 3, "-->");
    }
    if rest.starts_with("!DOCTYPE") && is_longer(text, at, 8) {
        let mut open = 1;
        for (n, b) in rest.bytes().enumerate().skip(8) {
            match b {
                b'<' => open += 1,
                b'>' => open -= 1,
                _ => {}
            }
            if open == 0 {
                return at + n;
            }
        }
        return text.len();
    }
    if rest.starts_with("![CDATA[") && is_longer(text, at, 9) {
        return end_of(text, at + 8, "]]>");
    }
    at
}

/// Past a processing instruction, from after its `<?` to its `>`.
fn past_instruction(text: &str, start: usize) -> Result<usize, Stop> {
    let rest = &text[start.min(text.len())..];
    // Its name ends at a space or a `?` alone.
    if let Some(end) = rest.find([' ', '?'])
        && &rest[..end] == "xml"
        && start + end > 5
    {
        let words = "XML declaration allowed only at the start of the document.";
        return Err(wrong(text, start + end, words));
    }
    Ok(end_of(text, start, "?>"))
}

/// Past a reference in a text, from its `&` to its `;`; none for what is none.
fn past_reference(bytes: &[u8], at: usize) -> Option<usize> {
    let mut at = at + 1;
    if bytes.get(at) == Some(&b';') {
        return None;
    }
    if bytes.get(at) == Some(&b'#') {
        at += 1;
        let hex = bytes.get(at) == Some(&b'x');
        at += usize::from(hex);
        let is_digit = |b: &&u8| {
            if hex {
                b.is_ascii_hexdigit()
            } else {
                b.is_ascii_digit()
            }
        };
        at += bytes[at..].iter().take_while(is_digit).count();
        return (bytes.get(at) == Some(&b';')).then_some(at);
    }
    let is_word = |b: &&u8| b.is_ascii_alphanumeric() || **b == b'_';
    at += bytes[at..].iter().take(20).take_while(is_word).count();
    // A name the text ends in passes.
    matches!(bytes.get(at), None | Some(b';')).then_some(at)
}

/// What stands in a tag after its name, up to its `>`, and whether there was one; none where a quote
/// stays open.
fn attributes_from(text: &str, from: usize) -> Option<(&str, bool)> {
    let mut quote = None;
    for (n, b) in text.as_bytes()[from..].iter().enumerate() {
        match (quote, b) {
            (None, b'"' | b'\'') => quote = Some(b),
            (Some(open), b) if open == b => quote = None,
            (None, b'>') => return Some((&text[from..from + n], true)),
            _ => {}
        }
    }
    quote.is_none().then(|| (&text[from..], false))
}

/// What is wrong with the attributes of a tag, and where in them.
fn attribute_problem(said: &str) -> Option<(usize, String)> {
    let bytes = said.as_bytes();
    let past_white = |mut at: usize| {
        while bytes.get(at).is_some_and(|b| is_white(*b)) {
            at += 1;
        }
        at
    };
    let mut names = std::collections::HashSet::new();
    let mut at = 0;
    loop {
        let start = at;
        at = past_white(at);
        if at >= bytes.len() {
            return None;
        }
        if bytes[at] == b'=' {
            // No name before it: passed over.
            at += 1;
            continue;
        }
        let from = at;
        while bytes.get(at).is_some_and(|b| !is_white(*b) && *b != b'=') {
            at += 1;
        }
        let name = &said[from..at];
        let equals = past_white(at);
        let is_given = bytes.get(equals) == Some(&b'=');
        if is_given {
            at = equals + 1;
        }
        let quote = past_white(at);
        let mut has_value = false;
        if let Some(b'"' | b'\'') = bytes.get(quote)
            && let Some(end) = said[quote + 1..].find(bytes[quote] as char)
        {
            has_value = true;
            at = quote + 1 + end + 1;
        }
        let problem = if from == start {
            format!("Attribute '{name}' has no space in starting.")
        } else if is_given && !has_value {
            format!("Attribute '{name}' is without value.")
        } else if !is_given {
            format!("boolean attribute '{name}' is not allowed.")
        } else if !is_name(name) {
            format!("Attribute '{name}' is an invalid name.")
        } else if !names.insert(name) && name != "__proto__" {
            format!("Attribute '{name}' is repeated.")
        } else {
            continue;
        };
        return Some((from, problem));
    }
}

pub(super) fn check(text: &str) -> Result<(), Stop> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let bytes = text.as_bytes();
    // The open tags: their names, and where each starts.
    let mut open: Vec<(&str, usize)> = Vec::new();
    let mut found = false;
    // Whether the root has been closed.
    let mut closed = false;
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] != b'<' {
            if is_white(bytes[at]) {
                at += 1;
                continue;
            }
            let c = text[at..].chars().next().unwrap_or_default();
            if c.len_utf16() > 1 {
                give_up("words of an error that name half a character");
            }
            return Err(wrong(text, at, format!("char '{c}' is not expected.")));
        }
        let start = at;
        at += 1;
        match bytes.get(at) {
            Some(b'?') => {
                at = past_instruction(text, at + 1)? + 1;
                continue;
            }
            Some(b'!') => {
                at = past_marked(text, at) + 1;
                continue;
            }
            _ => {}
        }
        let is_closing = bytes.get(at) == Some(&b'/');
        at += usize::from(is_closing);
        let from = at;
        while bytes.get(at).is_some_and(|b| !is_white(*b) && *b != b'>') {
            at += 1;
        }
        let mut name = trim(&text[from..at]);
        if let Some(without) = name.strip_suffix('/') {
            // It closes itself: the `/` is read again, as the last of what follows its name.
            name = without;
            at = text[..at]
                .char_indices()
                .next_back()
                .map_or(0, |(at, _)| at);
        }
        if !is_name(name) {
            let words = if trim(name).is_empty() {
                "Invalid space after '<'.".to_owned()
            } else {
                format!("Tag '{name}' is an invalid name.")
            };
            return Err(wrong(text, at, words));
        }
        let Some((said, ends)) = attributes_from(text, at) else {
            let words = format!("Attributes for '{name}' have open quote.");
            return Err(wrong(text, at, words));
        };
        let attributes = at;
        at += said.len();
        let problem = |said: &str| match attribute_problem(said) {
            Some((place, words)) => Err(wrong(text, attributes + place, words)),
            None => Ok(()),
        };
        if let Some(said) = said.strip_suffix('/') {
            problem(said)?;
            found = true;
        } else if is_closing {
            if !ends {
                let words = format!("Closing tag '{name}' doesn't have proper closing.");
                return Err(wrong(text, at, words));
            }
            if !trim(said).is_empty() {
                let words =
                    format!("Closing tag '{name}' can't have attributes or invalid starting.");
                return Err(wrong(text, start, words));
            }
            let Some((opened, place)) = open.pop() else {
                let words = format!("Closing tag '{name}' has not been opened.");
                return Err(wrong(text, start, words));
            };
            if opened != name {
                let before = &text[..place];
                let line = before.matches('\n').count() + 1;
                let col = length(&before[before.rfind('\n').map_or(0, |at| at + 1)..]) + 1;
                let words = format!(
                    "Expected closing tag '{opened}' (opened in line {line}, col {col}) instead of closing tag '{name}'."
                );
                return Err(wrong(text, start, words));
            }
            closed |= open.is_empty();
        } else {
            problem(said)?;
            if closed {
                return Err(wrong(text, at, "Multiple possible root nodes found."));
            }
            open.push((name, start));
            found = true;
        }
        // The text after it, with comments and CDATA in it, up to the next tag.
        at += 1;
        while at < bytes.len() {
            match (bytes[at], bytes.get(at + 1)) {
                (b'<', Some(b'!')) => at = past_marked(text, at + 1),
                (b'<', Some(b'?')) => at = end_of(text, at + 1, "?>"),
                (b'<', _) => break,
                (b'&', _) => match past_reference(bytes, at) {
                    Some(end) => at = end,
                    None => return Err(wrong(text, at, "char '&' is not expected.")),
                },
                (b, _) if closed && !is_white(b) => {
                    return Err(wrong(text, at, "Extra text at the end"));
                }
                _ => {}
            }
            at += 1;
        }
    }
    match open.as_slice() {
        [] if !found => Err(Stop::at("This is no XML: Start tag expected.", 1)),
        [] => Ok(()),
        [(name, start)] => Err(wrong(text, *start, format!("Unclosed tag '{name}'."))),
        _ => {
            let names: Vec<String> = open
                .iter()
                .map(|(name, _)| format!("    \"{name}\""))
                .collect();
            let words = format!("This is no XML: Invalid '[{}]' found.", names.join(","));
            Err(Stop::at(words, 1))
        }
    }
}
