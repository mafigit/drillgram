//! A card's Markdown text as plain lines (`plainLines` of apps/web `lib/markdown.ts`), for where
//! nothing but text is drawn: one line per paragraph, heading, list item or table row, without its
//! marks, a task's box as ☐ or ☑, the lines of code as they are.
//!
//! The reference reads Markdown with markdown-it (CommonMark with tables, strikethrough, links
//! found in plain text and task lists; HTML as text; no setext headings). The core reads it with
//! `pulldown-cmark`, also CommonMark, with strikethrough, and takes the task lists as the
//! reference's own rule does. Where the two read alike only by chance, the text answers "not
//! ported" (`unread`): HTML and autolinks (`<` before a letter, `/`, `!` or `?`), a run of `~`
//! other than two (markdown-it strikes through only between `~~`), a pipe (markdown-it's tables
//! are not GFM's), a carriage return, a line of `=` or of one or two `-` alone (a setext heading
//! to one, a paragraph's line to the other), a link found in plain text that markdown-it would
//! write otherwise (`%` and two hex digits, `xn--`), a numeric character reference markdown-it
//! takes for U+FFFD, the alt text of a picture with marks in it (markdown-it says it as written),
//! a link's definition, `~~` between marks, a link found in plain text next to marks, a fence
//! closed with a tab after it, a code span over lines, a tab, a line of dashes under a paragraph
//! where there may be a task, a quote beside an indented line, a link's destination after a line
//! break, a backslash at a line's end before a block, a backslash alone on its line, a list item
//! whose text starts as code. `js/__tests__/display.spec.ts` compares both on generated Markdown.

use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};

/// Why a text is not read alike, where it is not.
pub(crate) fn unread(text: &str) -> Option<&'static str> {
    let chars: Vec<char> = text.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        let next = chars.get(i + 1).copied();
        if c == '<' && next.is_some_and(|n| n.is_ascii_alphabetic() || matches!(n, '/' | '!' | '?'))
        {
            return Some("HTML or an autolink");
        }
        if c == '~' && (i == 0 || chars[i - 1] != '~') {
            let run = chars[i..].iter().take_while(|&&t| t == '~').count();
            if run != 2 {
                return Some("a run of ~ other than two");
            }
            // Where `~~` opens or closes, the two read alike only beside a word on one side and a
            // blank or nothing on the other.
            let before = i.checked_sub(1).map(|at| chars[at]);
            let after = chars.get(i + 2).copied();
            let blank = |c: Option<char>| c.is_none_or(char::is_whitespace);
            let word = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
            if !((blank(before) && word(after)) || (word(before) && blank(after))) {
                return Some("~~ between marks");
            }
        }
        if c == '%'
            && next.is_some_and(|n| n.is_ascii_hexdigit())
            && chars.get(i + 2).is_some_and(char::is_ascii_hexdigit)
        {
            return Some("a % escape a found link would decode");
        }
    }
    // markdown-it's tables are not GFM's: where a table may start, where its rows end, a pipe in
    // code. The core reads none yet.
    if text.contains('|') {
        return Some("a pipe, which may make a table");
    }
    // A link markdown-it finds in plain text takes marks next to it into its text, as written.
    for run in text.split(char::is_whitespace) {
        // A link's own destination, `](…)`, is no text for one to be found in.
        let mut lower = run.to_lowercase();
        let mut from = 0;
        while let Some(at) = lower[from..].find("](").map(|at| from + at) {
            // Only a destination closed: an open one is text.
            if let Some(end) = lower[at..].find(')') {
                lower.replace_range(at + 1..at + end + 1, "");
            }
            from = at + 1;
        }
        let run = lower.as_str();
        let link = lower.contains("://") || lower.contains("www.") || lower.contains('@');
        if link && run.contains(['*', '_', '~', '[', ']', '(', ')', '<', '>', '&', '`', '\\']) {
            return Some("a link found in plain text next to marks");
        }
    }
    // A link's definition: markdown-it may take the line after it for its title.
    if text.contains("]:") {
        return Some("a link's definition");
    }
    // A tab counts to the next stop of four columns, which the two reach differently in places.
    if text.contains('\t') {
        return Some("a tab");
    }
    // A line of dashes under a paragraph's line: a rule to markdown-it, the line a heading to the
    // core's reader: alike but in a list item, whose paragraph may be a task.
    let tasks = ["[ ] ", "[x] ", "[X] "]
        .iter()
        .any(|mark| text.contains(mark));
    let lines: Vec<&str> = text.split('\n').collect();
    let underlined = lines.windows(2).any(|pair| {
        let below = pair[1].trim_matches(' ');
        !pair[0].trim_matches(' ').is_empty()
            && !below.is_empty()
            && below.chars().all(|c| c == '-')
    });
    if tasks && underlined {
        return Some("a line of dashes under a task's paragraph");
    }
    // A backslash at a line's end before a line that may start a block (a rule, a heading, a
    // list, a quote, a fence): a break to one, the paragraph's end to the other in places.
    let block = |line: &str| {
        let line = line.trim_start_matches(' ');
        line.starts_with(['#', '>', '-', '+', '*', '_', '`', '~', '='])
            || line.trim_start_matches(|c: char| c.is_ascii_digit()).len() < line.len()
    };
    if lines
        .windows(2)
        .any(|pair| pair[0].ends_with('\\') && block(pair[1]))
    {
        return Some("a backslash at a line's end before a block");
    }
    // A backslash alone on its line, or a list item whose text starts as code: nested lists read
    // differently there.
    if lines.iter().any(|line| line.trim_matches(' ') == "\\") {
        return Some("a backslash alone on its line");
    }
    let item_as_code = |line: &str| {
        let line = line.trim_start_matches(' ');
        let digits = line.len() - line.trim_start_matches(|c: char| c.is_ascii_digit()).len();
        let rest = if digits > 0 {
            line[digits..].strip_prefix(['.', ')'])
        } else {
            line.strip_prefix(['-', '+', '*'])
        };
        rest.is_some_and(|rest| rest.len() - rest.trim_start_matches(' ').len() >= 5)
    };
    if lines.iter().any(|line| item_as_code(line)) {
        return Some("a list item whose text starts as code");
    }
    // A quote with a line indented as code: lazy to one, the quote's to the other.
    let quoted = lines
        .iter()
        .any(|line| line.trim_start_matches(' ').starts_with('>'));
    if quoted && lines.iter().any(|line| line.starts_with("    ")) {
        return Some("a quote beside an indented line");
    }
    // A link's destination after a line break: markdown-it reads it, the core's reader not.
    for (at, _) in text.match_indices("](") {
        let after = &text[at + 2..];
        let blank = after.len() - after.trim_start_matches([' ', '\n']).len();
        if after[..blank].contains('\n') {
            return Some("a link's destination after a line break");
        }
    }
    if text.contains('\r') {
        return Some("a carriage return");
    }
    if text.to_ascii_lowercase().contains("xn--") {
        return Some("a punycode host a found link would decode");
    }
    for line in text.split(['\n', '\r']) {
        let said = line.trim_matches(|c| c == ' ' || c == '\t');
        if !said.is_empty() && said.chars().all(|c| c == '=') {
            return Some("a line of = alone");
        }
        // A fence closed with a tab after it: closed to markdown-it, not to the core's reader.
        let fence = said.trim_start_matches('`');
        if said.len() - fence.len() >= 3
            && line.contains('\t')
            && fence.chars().all(|c| c == ' ' || c == '\t')
        {
            return Some("a fence closed with a tab after it");
        }
        // Under a paragraph a line of one or two dashes makes it a heading to one, a line of text
        // to the other (three or more are a rule to markdown-it: the same lines).
        if !said.is_empty() && said.len() < 3 && said.chars().all(|c| c == '-') {
            return Some("a line of one or two dashes alone");
        }
    }
    if numeric_references(text).any(|code| !valid_entity_code(code)) {
        return Some("a character reference markdown-it takes for U+FFFD");
    }
    None
}

/// The code points of the numeric character references in a text: `&#123;`, `&#x7B;`.
fn numeric_references(text: &str) -> impl Iterator<Item = u32> + '_ {
    text.match_indices("&#").filter_map(move |(at, _)| {
        let rest = &text[at + 2..];
        let (hex, digits) = match rest.strip_prefix(['x', 'X']) {
            Some(rest) => (true, rest),
            None => (false, rest),
        };
        let count = digits
            .chars()
            .take_while(|c| {
                if hex {
                    c.is_ascii_hexdigit()
                } else {
                    c.is_ascii_digit()
                }
            })
            .count();
        let most = if hex { 6 } else { 7 };
        if count == 0 || count > most || !digits[count..].starts_with(';') {
            return None;
        }
        u32::from_str_radix(&digits[..count], if hex { 16 } else { 10 }).ok()
    })
}

/// `isValidEntityCode` of markdown-it: what it writes as itself, not as U+FFFD.
fn valid_entity_code(c: u32) -> bool {
    !((0xD800..=0xDFFF).contains(&c)
        || (0xFDD0..=0xFDEF).contains(&c)
        || (c & 0xFFFF) == 0xFFFF
        || (c & 0xFFFF) == 0xFFFE
        || c <= 0x08
        || c == 0x0B
        || (0x0E..=0x1F).contains(&c)
        || (0x7F..=0x9F).contains(&c)
        || c > 0x10FFFF)
}

/// Where the reading is in a list item.
#[derive(Clone, Copy, PartialEq)]
enum Place {
    Item,
    Paragraph,
    Elsewhere,
}

/// A task's box, as markdown-it's rule finds it at the start of a list item's paragraph: `[ ] `
/// or `[x] ` with more than blanks after it on its line (the paragraph's text is trimmed).
pub(crate) fn task_box(source: &str) -> Option<&'static str> {
    let rest = source.get(4..)?;
    let line = rest.split('\n').next().unwrap_or("");
    if !line.chars().any(|c| c != ' ' && c != '\t') {
        return None;
    }
    if source.starts_with("[ ] ") {
        Some("☐ ")
    } else if source.starts_with("[x] ") || source.starts_with("[X] ") {
        Some("☑ ")
    } else {
        None
    }
}

/// `plainLines`: a Markdown text as plain lines, without its marks; `Err` with why for a text
/// the core does not read as the reference does yet.
pub fn plain_lines(text: &str) -> Result<Vec<String>, &'static str> {
    if let Some(why) = unread(text) {
        return Err(why);
    }
    let mut lines: Vec<String> = Vec::new();
    // The text of the inline run being read (markdown-it's `inline` token), none outside one.
    let mut said: Option<String> = None;
    // The text of the code block being read, none outside one.
    let mut code: Option<String> = None;
    // Where a picture starts in the source, and how deep in pictures the reading is.
    let mut image: Option<usize> = None;
    let mut images = 0usize;
    // Where the reading is in a list item: just started, in its first paragraph, or neither. Its
    // first inline run may be a task.
    let mut place = Place::Elsewhere;
    // How much of a task's mark is still to be left out of the text.
    let mut skip = 0usize;
    let flush = |said: &mut Option<String>, lines: &mut Vec<String>| {
        if let Some(text) = said.take() {
            lines.extend(text.split('\n').map(str::to_string));
        }
    };
    for (event, range) in Parser::new_ext(text, Options::ENABLE_STRIKETHROUGH).into_offset_iter() {
        let inline = code.is_none()
            && matches!(
                event,
                Event::Text(_)
                    | Event::Code(_)
                    | Event::SoftBreak
                    | Event::HardBreak
                    | Event::Start(
                        Tag::Emphasis
                            | Tag::Strong
                            | Tag::Strikethrough
                            | Tag::Link { .. }
                            | Tag::Image { .. }
                    )
                    | Event::End(
                        TagEnd::Emphasis
                            | TagEnd::Strong
                            | TagEnd::Strikethrough
                            | TagEnd::Link
                            | TagEnd::Image
                    )
            );
        let in_item = place != Place::Elsewhere;
        place = match (&event, place) {
            (Event::Start(Tag::Item), _) => Place::Item,
            (Event::Start(Tag::Paragraph), Place::Item) => Place::Paragraph,
            _ => Place::Elsewhere,
        };
        if inline && said.is_none() {
            said = Some(String::new());
            // markdown-it's task rule: the first run of a list item's paragraph, starting with a
            // box. An escaped bracket is none: its text starts after the backslash.
            let escaped = text[..range.start].ends_with('\\');
            if let Some(mark) = task_box(&text[range.start..]).filter(|_| in_item && !escaped) {
                said = Some(mark.to_string());
                skip = 4;
            }
        }
        if images > 0 {
            // Inside a picture: its alt text is said as written, read below at its end.
            match event {
                Event::Start(Tag::Image { .. }) => images += 1,
                Event::End(TagEnd::Image) => {
                    images -= 1;
                    if images == 0 {
                        let start = image.take().unwrap_or(range.start);
                        let alt = alt_as_written(&text[start..range.end])?;
                        push_text(&mut said, &mut skip, &alt);
                    }
                }
                _ => {}
            }
            continue;
        }
        match event {
            Event::Text(t) => match code.as_mut() {
                Some(code) => code.push_str(&t),
                None => push_text(&mut said, &mut skip, &t),
            },
            // markdown-it takes the blanks at the start of a paragraph's line off before it reads
            // a code span over lines.
            Event::Code(_) if text[range.clone()].contains('\n') => {
                return Err("a code span over lines");
            }
            Event::Code(t) => push_text(&mut said, &mut skip, &t),
            Event::SoftBreak | Event::HardBreak => push_text(&mut said, &mut skip, "\n"),
            Event::Start(Tag::Image { .. }) => {
                images = 1;
                image = Some(range.start);
            }
            Event::Start(Tag::CodeBlock(_)) => {
                flush(&mut said, &mut lines);
                code = Some(String::new());
            }
            Event::End(TagEnd::CodeBlock) => {
                let content = code.take().unwrap_or_default();
                let content = content.strip_suffix('\n').unwrap_or(&content);
                lines.extend(content.split('\n').map(str::to_string));
            }
            Event::Html(_) | Event::InlineHtml(_) => return Err("HTML"),
            Event::FootnoteReference(_)
            | Event::InlineMath(_)
            | Event::DisplayMath(_)
            | Event::TaskListMarker(_) => {
                return Err("what markdown-it does not read");
            }
            Event::Start(_) | Event::End(_) if !inline => flush(&mut said, &mut lines),
            _ => {}
        }
    }
    flush(&mut said, &mut lines);
    Ok(lines
        .iter()
        .map(|line| crate::js::trim(line).to_string())
        .filter(|line| !line.is_empty())
        .collect())
}

/// Text into the run being read, less what is left of a task's mark.
fn push_text(said: &mut Option<String>, skip: &mut usize, text: &str) {
    let run = said.get_or_insert_with(String::new);
    let mut chars = text.chars();
    while *skip > 0 {
        if chars.next().is_none() {
            return;
        }
        *skip -= 1;
    }
    run.push_str(chars.as_str());
}

/// The alt text of a picture as markdown-it says it, as written in the source: `![alt](…)`.
/// "Not read" where marks, escapes or brackets in it would make that differ from what it says.
fn alt_as_written(source: &str) -> Result<String, &'static str> {
    let label = source.strip_prefix("![").ok_or("a picture not read")?;
    let end = label.find(']').ok_or("a picture not read")?;
    let alt = &label[..end];
    if alt.chars().any(|c| {
        matches!(
            c,
            '\\' | '`' | '*' | '_' | '[' | '&' | '<' | '~' | '!' | '\n' | '\r'
        )
    }) {
        return Err("a picture's alt text with marks in it");
    }
    Ok(alt.to_string())
}
