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
//! a link's definition, `~~` between marks, a link found in plain text next to marks (not next to
//! brackets, a `_` inside a word or an `&` that starts no reference, and not in code), a fence
//! closed with a tab after it, a code span over lines, a tab, a line of dashes under a paragraph
//! where there may be a task, a quote beside an indented line, a link's destination after a line
//! break, a backslash at a line's end before a block, a backslash alone on its line, a list item
//! whose text starts as code. `js/__tests__/display.spec.ts` compares both on generated Markdown.
//!
//! For a live picture the lines come with their links (`said_lines`), and more is "not ported": a
//! link to a host in other letters or next to a sign the core does not know (`links.rs`), and one
//! that could run code whose address has marks in it: markdown-it says such a link as written.
//! `js/__tests__/picture.spec.ts` compares those.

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
    // A link markdown-it finds in plain text takes marks next to it into its text, as written; in
    // code it finds none.
    let beside_marks = |text: &str| text.split(char::is_whitespace).any(link_beside_marks);
    if beside_marks(text) && beside_marks(&without_code(text)) {
        return Some("a link found in plain text next to marks");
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

/// Whether there may be a link in a word of plain text, and marks next to it.
fn link_beside_marks(word: &str) -> bool {
    // A link's own destination, `](…)`, is no text for one to be found in.
    let mut lower = word.to_lowercase();
    let mut from = 0;
    while let Some(at) = lower[from..].find("](").map(|at| from + at) {
        // Only a destination closed: an open one is text.
        if let Some(end) = lower[at..].find(')') {
            lower.replace_range(at + 1..at + end + 1, "");
        }
        from = at + 1;
    }
    let link = lower.contains("://") || lower.contains("www.") || lower.contains('@');
    link && marked(&lower)
}

/// A text with "`" for each stretch of code in it.
fn without_code(text: &str) -> String {
    let mut said = String::with_capacity(text.len());
    let mut from = 0;
    let mut block = false;
    for (event, range) in Parser::new_ext(text, Options::ENABLE_STRIKETHROUGH).into_offset_iter() {
        match event {
            Event::Start(Tag::CodeBlock(_)) => block = true,
            Event::End(TagEnd::CodeBlock) => block = false,
            Event::Text(_) if block => {}
            Event::Code(_) => {}
            _ => continue,
        }
        if block || matches!(event, Event::Code(_)) {
            said.push_str(text.get(from..range.start).unwrap_or(""));
            said.push('`');
            from = from.max(range.end);
        }
    }
    said.push_str(&text[from..]);
    said
}

/// Whether a word has a sign in it that may be Markdown's: not a `_` inside a word, an `&` that
/// starts no character reference, or brackets without a link.
fn marked(word: &str) -> bool {
    if word.contains(['*', '~', '[', ']', '<', '>', '`', '\\']) {
        return true;
    }
    if word
        .split_once('&')
        .is_some_and(|(_, rest)| rest.contains(';'))
    {
        return true;
    }
    let bytes = word.as_bytes();
    let letter = |at: Option<usize>| {
        at.and_then(|at| bytes.get(at))
            .is_some_and(u8::is_ascii_alphanumeric)
    };
    word.match_indices('_')
        .any(|(at, _)| !letter(at.checked_sub(1)) || !letter(Some(at + 1)))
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

/// A link in a line of text (`TextLink`): its bytes and its address.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Link {
    pub from: usize,
    pub to: usize,
    pub href: String,
}

/// A line of text and the links in it (`SaidLine`).
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Said {
    pub text: String,
    pub links: Vec<Link>,
}

impl Said {
    fn plain(text: &str) -> Said {
        Said {
            text: text.to_string(),
            links: Vec::new(),
        }
    }

    /// `partOfLine`: the part of a line between two of its bytes, with what of its links lies in it.
    pub(crate) fn part(&self, from: usize, to: usize) -> Said {
        Said {
            text: self.text[from..to].to_string(),
            links: self
                .links
                .iter()
                .map(|link| Link {
                    from: link.from.max(from) - from,
                    to: link.to.min(to).saturating_sub(from),
                    href: link.href.clone(),
                })
                .filter(|link| link.from < link.to)
                .collect(),
        }
    }

    /// `joinedLines`: lines one after the other in one, with `between` between them.
    pub(crate) fn joined(lines: &[Said], between: &str) -> Said {
        let mut joined = Said::default();
        for (at, line) in lines.iter().enumerate() {
            if at > 0 {
                joined.text.push_str(between);
            }
            let start = joined.text.len();
            joined.links.extend(line.links.iter().map(|link| Link {
                from: link.from + start,
                to: link.to + start,
                href: link.href.clone(),
            }));
            joined.text.push_str(&line.text);
        }
        joined
    }

    /// Its own lines, by its `\n`.
    fn lines(&self) -> Vec<Said> {
        let mut from = 0;
        self.text
            .split('\n')
            .map(|line| {
                let part = self.part(from, from + line.len());
                from += line.len() + 1;
                part
            })
            .collect()
    }

    /// Without the blanks at its ends.
    fn trimmed(self) -> Said {
        let trimmed = crate::js::trim(&self.text);
        if trimmed.len() == self.text.len() {
            return self;
        }
        let from = self.text.len() - self.text.trim_start_matches(crate::js::is_space).len();
        self.part(from, from + trimmed.len())
    }
}

/// `plainLines`: a Markdown text as plain lines, without its marks; `Err` with why for a text
/// the core does not read as the reference does yet.
pub fn plain_lines(text: &str) -> Result<Vec<String>, &'static str> {
    let lines = said_lines(text, false)?;
    Ok(lines.into_iter().map(|line| line.text).collect())
}

/// `saidLines`: a Markdown text as plain lines, without its marks but, where they are asked for,
/// with its links, written and found in plain text; `Err` with why for a text the core does not
/// read as the reference does yet.
pub(crate) fn said_lines(text: &str, with_links: bool) -> Result<Vec<Said>, &'static str> {
    if let Some(why) = unread(text) {
        return Err(why);
    }
    let mut lines: Vec<Said> = Vec::new();
    // The text of the inline run being read (markdown-it's `inline` token), none outside one, the
    // links written in it so far, where its plain text is cut, and where it is in the source.
    let mut said: Option<String> = None;
    let mut links: Vec<Link> = Vec::new();
    let mut cuts: Vec<Cut> = Vec::new();
    let mut source = 0..0;
    // Where the link being read starts in the run, and its address; none for one that could run
    // code, which markdown-it leaves as it is written.
    let mut open: Option<(usize, Option<String>)> = None;
    // Where in the source the last thing read inside the run ended.
    let mut read = 0usize;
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
    let flush = |said: &mut Option<String>,
                 links: &mut Vec<Link>,
                 cuts: &mut Vec<Cut>,
                 source: &std::ops::Range<usize>,
                 lines: &mut Vec<Said>|
     -> Result<(), &'static str> {
        let mut links = std::mem::take(links);
        let cuts = std::mem::take(cuts);
        let Some(run) = said.take() else {
            return Ok(());
        };
        if with_links {
            find_links(&run, &cuts, &text[source.clone()], &mut links)?;
        }
        lines.extend(Said { text: run, links }.lines());
        Ok(())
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
            source = range.clone();
            // markdown-it's task rule: the first run of a list item's paragraph, starting with a
            // box. An escaped bracket is none: its text starts after the backslash.
            let escaped = text[..range.start].ends_with('\\');
            if let Some(mark) = task_box(&text[range.start..]).filter(|_| in_item && !escaped) {
                said = Some(mark.to_string());
                skip = 4;
            }
        }
        if inline {
            source.end = source.end.max(range.end);
        }
        let length = |said: &Option<String>| said.as_ref().map_or(0, String::len);
        // Whether what is read stands in a link's own words, where no other is looked for.
        let linked = matches!(open, Some((_, Some(_))));
        if images > 0 {
            // Inside a picture: its alt text is said as written, read below at its end.
            match event {
                Event::Start(Tag::Image { .. }) => images += 1,
                Event::End(TagEnd::Image) => {
                    images -= 1;
                    if images == 0 {
                        let start = image.take().unwrap_or(range.start);
                        let alt = alt_as_written(&text[start..range.end])?;
                        let from = length(&said);
                        push_text(&mut said, &mut skip, &alt);
                        if !linked {
                            cuts.push(Cut::over(from, length(&said)));
                        }
                        read = range.end;
                    }
                }
                _ => {}
            }
            continue;
        }
        // A sign written as `\*` or `&amp;` is a text of its own to markdown-it, and so is any
        // other character after a backslash, with that.
        let written = &text[range.clone()];
        let escaped = text[..range.start].ends_with('\\') && read != range.start;
        if inline && !matches!(event, Event::Start(_) | Event::End(TagEnd::Link)) {
            read = range.end;
        }
        match event {
            Event::Text(t) => match code.as_mut() {
                Some(code) => code.push_str(&t),
                None => {
                    push_text(&mut said, &mut skip, &t);
                    if !linked {
                        // Of a task's mark a part is no longer in the run.
                        let end = length(&said);
                        let at = |i: usize| (end + i).checked_sub(t.len());
                        let reference = written.starts_with('&') && written != &*t;
                        cuts.extend(signs(&t, reference, escaped).into_iter().filter_map(
                            |(from, to)| {
                                Some(Cut {
                                    from: at(from)?,
                                    to: at(to)?,
                                    sign: true,
                                })
                            },
                        ));
                    }
                }
            },
            // markdown-it takes the blanks at the start of a paragraph's line off before it reads
            // a code span over lines.
            Event::Code(_) if text[range.clone()].contains('\n') => {
                return Err("a code span over lines");
            }
            Event::Code(t) => {
                let from = length(&said);
                push_text(&mut said, &mut skip, &t);
                if !linked {
                    cuts.push(Cut::over(from, length(&said)));
                }
            }
            Event::SoftBreak | Event::HardBreak => push_text(&mut said, &mut skip, "\n"),
            Event::Start(Tag::Image { dest_url, .. }) => {
                if matches!(super::links::written(&dest_url), Ok(None)) {
                    return Err("a picture that could run code");
                }
                images = 1;
                image = Some(range.start);
            }
            Event::Start(Tag::Link { dest_url, .. }) => {
                let href = match super::links::written(&dest_url) {
                    Err(why) if with_links => return Err(why),
                    Err(_) => Some(String::new()),
                    Ok(href) => href,
                };
                if href.is_none() {
                    push_text(&mut said, &mut skip, "[");
                }
                open = Some((length(&said), href));
                read = range.start + 1;
            }
            Event::End(TagEnd::Link) => {
                let Some((from, href)) = open.take() else {
                    continue;
                };
                let to = length(&said);
                let Some(href) = href else {
                    let rest = &text[read..range.end];
                    let plain = |c: char| c.is_ascii_alphanumeric() || " .,:;()-+=%?!'".contains(c);
                    if !rest
                        .strip_prefix(']')
                        .is_some_and(|rest| rest.chars().all(plain))
                    {
                        return Err("a link that could run code");
                    }
                    push_text(&mut said, &mut skip, rest);
                    continue;
                };
                cuts.push(Cut::over(from, to));
                if with_links && from < to && !href.is_empty() {
                    links.push(Link { from, to, href });
                }
            }
            Event::Start(Tag::CodeBlock(_)) => {
                flush(&mut said, &mut links, &mut cuts, &source, &mut lines)?;
                code = Some(String::new());
            }
            Event::End(TagEnd::CodeBlock) => {
                let content = code.take().unwrap_or_default();
                let content = content.strip_suffix('\n').unwrap_or(&content);
                lines.extend(content.split('\n').map(Said::plain));
            }
            Event::Html(_) | Event::InlineHtml(_) => return Err("HTML"),
            Event::FootnoteReference(_)
            | Event::InlineMath(_)
            | Event::DisplayMath(_)
            | Event::TaskListMarker(_) => {
                return Err("what markdown-it does not read");
            }
            Event::Start(_) | Event::End(_) if !inline => {
                flush(&mut said, &mut links, &mut cuts, &source, &mut lines)?;
            }
            // A mark: `*`, `**` or `~~`.
            Event::Start(_) | Event::End(_) if !linked => {
                cuts.push(Cut::over(length(&said), length(&said)));
            }
            _ => {}
        }
    }
    flush(&mut said, &mut links, &mut cuts, &source, &mut lines)?;
    Ok(lines
        .into_iter()
        .map(Said::trimmed)
        .filter(|line| !line.text.is_empty())
        .collect())
}

/// Where the plain text of a run is cut: no link found in it goes over one, nor into what it holds,
/// a link's own words, code, a picture's; or nothing, where a mark stands.
struct Cut {
    from: usize,
    to: usize,
    /// A sign written as `\*` or `&amp;`: what looks like a link right after it is none.
    sign: bool,
}

impl Cut {
    fn over(from: usize, to: usize) -> Cut {
        Cut {
            from,
            to,
            sign: false,
        }
    }
}

/// The links found in the plain text of a run besides those written in it, in their order: in each
/// stretch between two cuts by itself. `source`: the run as it is written, in which markdown-it
/// looks first: where it finds none there, it looks no further than for `://`.
fn find_links(
    text: &str,
    cuts: &[Cut],
    source: &str,
    links: &mut Vec<Link>,
) -> Result<(), &'static str> {
    if !text.contains("//") && !text.contains('@') {
        return Ok(());
    }
    let mut looks: Option<bool> = None;
    let mut from = 0;
    let mut after_sign = false;
    for cut in cuts.iter().chain([&Cut::over(text.len(), text.len())]) {
        if cut.from > from {
            for found in super::links::links_in(&text[from..cut.from])? {
                if !found.schemed {
                    if after_sign && found.from == 0 {
                        continue;
                    }
                    let looked = match looks {
                        Some(looked) => looked,
                        None => super::links::any_in(source)?,
                    };
                    looks = Some(looked);
                    if !looked {
                        continue;
                    }
                }
                links.push(Link {
                    from: from + found.from,
                    to: from + found.to,
                    href: found.href,
                });
            }
        }
        from = from.max(cut.to);
        after_sign = cut.sign;
    }
    links.sort_by_key(|link| link.from);
    Ok(())
}

/// Where in a text read in one go the signs are that markdown-it reads each as a text of its own:
/// all of a character reference, a character after a backslash that is said without it
/// (`escaped`), and a backslash that is said, with the character after it but for a space.
fn signs(text: &str, reference: bool, escaped: bool) -> Vec<(usize, usize)> {
    if reference {
        return vec![(0, text.len())];
    }
    let mut found = Vec::new();
    let mut chars = text.char_indices();
    if escaped && let Some((_, c)) = chars.next() {
        found.push((0, c.len_utf8()));
    }
    while let Some((at, c)) = chars.next() {
        if c == '\\'
            && let Some((next, c)) = chars.next()
        {
            found.push((at, if c == ' ' { next } else { next + c.len_utf8() }));
        }
    }
    found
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
