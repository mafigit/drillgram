//! A text the check let pass, as raw nodes, the way the reference's parser reads it: any closing
//! tag closes the element that is open, whatever it names; a tag ends at the first `>` outside
//! quotes; what starts with `<!` and is no comment, CDATA section or DOCTYPE is an element.
//! References are read later, in what is found here.

use std::borrow::Cow;

use indexmap::IndexMap;

use crate::import::Stop;
use crate::import::pattern::give_up;
use crate::js::{is_space, trim};

/// The most elements that may stand open round one.
const DEEPEST: usize = 100;

/// Attributes by their name as written, in their order.
pub(crate) type Attributes = IndexMap<String, String>;

#[derive(Debug)]
pub(super) enum Child {
    Text(String),
    Node(usize),
}

#[derive(Debug, Default)]
pub(super) struct Node {
    pub(super) name: String,
    pub(super) attributes: Attributes,
    pub(super) children: Vec<Child>,
}

pub(super) struct Raw {
    /// The first is the document itself.
    pub(super) nodes: Vec<Node>,
}

/// The document's own name, which an element may have by `<!xml>`: its text before an element in it
/// is passed over, as the document's.
const DOCUMENT: &str = "!xml";

/// `sanitizeName`: a name as the parser keeps it. Three are refused, seven told apart from what
/// every object of JavaScript has.
fn kept_name(name: &str) -> Result<Cow<'_, str>, Stop> {
    match name {
        "__proto__" | "constructor" | "prototype" => Err(Stop::whole(format!(
            "[SECURITY] Invalid name: \"{name}\" is a reserved JavaScript keyword that could cause prototype pollution"
        ))),
        "hasOwnProperty" | "toString" | "valueOf" | "__defineGetter__" | "__defineSetter__"
        | "__lookupGetter__" | "__lookupSetter__" => Ok(format!("__{name}").into()),
        _ => Ok(name.into()),
    }
}

/// What stands in a tag, from `from` to what closes it outside quotes, a tab there as a space; and
/// the place of what closes it.
fn within_tag<'t>(text: &'t str, from: usize, closing: &str) -> Option<(Cow<'t, str>, usize)> {
    let bytes = text.as_bytes();
    let mut said = String::new();
    let mut part = from;
    let mut at = from;
    while at < bytes.len() {
        match bytes[at] {
            quote @ (b'"' | b'\'') => at += 1 + text[at + 1..].find(quote as char)?,
            b if b == closing.as_bytes()[0] && bytes[at..].starts_with(closing.as_bytes()) => {
                if said.is_empty() {
                    return Some((text[from..at].into(), at));
                }
                said.push_str(&text[part..at]);
                return Some((said.into(), at));
            }
            b'\t' => {
                said.push_str(&text[part..at]);
                said.push(' ');
                part = at + 1;
            }
            _ => {}
        }
        at += 1;
    }
    None
}

/// The name of a tag and what follows it: the name again where nothing does.
fn split_tag(said: &str) -> (&str, &str) {
    match said.find(is_space) {
        None => (said, said),
        Some(at) => (&said[..at], said[at..].trim_start_matches(is_space)),
    }
}

/// `buildAttributesMap`: the attributes a tag says, without those that have no value.
fn attributes_of(said: &str) -> Result<Attributes, Stop> {
    let mut found = Attributes::new();
    let mut rest = said;
    loop {
        rest = rest.trim_start_matches(|c| is_space(c) || c == '=');
        if rest.is_empty() {
            return Ok(found);
        }
        let end = rest.find(|c| is_space(c) || c == '=').unwrap_or(rest.len());
        let name = kept_name(&rest[..end])?;
        rest = rest[end..].trim_start_matches(is_space);
        let value = rest.strip_prefix('=').and_then(|after| {
            let after = after.trim_start_matches(is_space);
            let quote = after.chars().next().filter(|c| matches!(c, '"' | '\''))?;
            after[1..].split_once(quote)
        });
        let Some((value, after)) = value else {
            continue;
        };
        rest = after;
        if name.starts_with(|c: char| c.is_ascii_digit()) {
            // A space of JavaScript's that is none of XML's stood before it.
            give_up("an attribute whose name is a number, which JavaScript puts first");
        }
        found.insert(name.into_owned(), value.to_owned());
    }
}

/// The place `n` UTF-16 units after another; the end of the text at most.
fn units_after(text: &str, from: usize, n: usize) -> usize {
    let mut left = n;
    for (at, c) in text[from..].char_indices() {
        if left == 0 {
            return from + at;
        }
        if c.len_utf16() > left {
            give_up("a tag cut within a character");
        }
        left = left.saturating_sub(c.len_utf16());
    }
    text.len()
}

/// The words for a tag that does not end, with fifty units on both sides of where it starts.
fn unended(text: &str, at: usize) -> Stop {
    let before = &text[..at];
    let mut units = 0;
    let near = before
        .char_indices()
        .rev()
        .take_while(|(_, c)| {
            units += c.len_utf16();
            units <= 50
        })
        .last();
    let from = near.map_or(at, |(at, _)| at);
    if crate::js::length(&before[from..]) < 50 && from > 0 {
        give_up("words of an error that start in half a character");
    }
    let context = &text[from..units_after(text, at, 50)];
    Stop::whole(format!(
        "readTagExp returned undefined at position {}. Context: \"{context}\"",
        crate::js::length(before)
    ))
}

/// The place of the last character of `what`, looked for from `at`.
fn end_of(text: &str, at: usize, what: &str, words: &str) -> Result<usize, Stop> {
    let found = text.get(at..).and_then(|rest| rest.find(what));
    let found = found.ok_or_else(|| Stop::whole(words))?;
    Ok(at + found + what.len() - 1)
}

/// `readDocType`, for one that is not where a DOCTYPE stands (that one was taken out before).
/// The declarations in one, whose reader has grammar of its own, are not read.
fn past_doctype(text: &str, at: usize) -> Result<usize, Stop> {
    let bytes = text.as_bytes();
    if !text[at..].starts_with("<!DOCTYPE") {
        return Err(Stop::whole("Invalid Tag instead of DOCTYPE"));
    }
    let mut open = 1;
    let (mut has_body, mut in_comment) = (false, false);
    let mut quote = None;
    let mut at = at + 9;
    while at < bytes.len() {
        let b = bytes[at];
        if let Some(open) = quote {
            if b == open {
                quote = None;
            }
        } else if !has_body && !in_comment && matches!(b, b'"' | b'\'') {
            quote = Some(b);
        } else if b == b'<' && !in_comment {
            let is = |what: &str| text[at + 1..].starts_with(what);
            if has_body && ["!ENTITY", "!ELEMENT", "!NOTATION"].into_iter().any(is) {
                return Err(Stop::Unported(
                    "a DOCTYPE with declarations within the document".into(),
                ));
            } else if has_body && is("!ATTLIST") {
                at += 8;
            } else if is("!--") {
                in_comment = true;
            } else {
                return Err(Stop::whole("Invalid DOCTYPE"));
            }
            open += 1;
        } else if b == b'>' {
            if !in_comment {
                open -= 1;
            } else if bytes[..at].ends_with(b"--") {
                in_comment = false;
                open -= 1;
            }
            if open == 0 {
                return Ok(at);
            }
        } else if b == b'[' {
            has_body = true;
        }
        at += 1;
    }
    Err(Stop::whole("Unclosed DOCTYPE"))
}

pub(super) fn read(given: &str) -> Result<Raw, Stop> {
    let given = if given.contains('\r') {
        Cow::Owned(given.replace("\r\n", "\n").replace('\r', "\n"))
    } else {
        Cow::Borrowed(given)
    };
    let text = &*given;
    let mut nodes = vec![Node {
        name: DOCUMENT.into(),
        ..Node::default()
    }];
    // The element that is open, and those round it.
    let mut current = 0;
    let mut around: Vec<usize> = Vec::new();
    let mut said = String::new();
    let mut had_doctype = false;
    let save = |said: &mut String, into: &mut Node| {
        if !said.is_empty() {
            into.children.push(Child::Text(std::mem::take(said)));
        }
    };
    let mut at = 0;
    while let Some(found) = text[at..].find('<') {
        said.push_str(&text[at..at + found]);
        at += found;
        let rest = &text[at..];
        if rest.starts_with("</") {
            let end = end_of(text, at, ">", "Closing Tag is not closed.")?;
            kept_name(trim(&text[at + 2..end]))?;
            save(&mut said, &mut nodes[current]);
            current = around.pop().unwrap_or(0);
            at = end + 1;
        } else if rest.starts_with("<?") {
            let (inside, end) = within_tag(text, at + 1, "?>")
                .ok_or_else(|| Stop::whole("Pi Tag is not closed."))?;
            save(&mut said, &mut nodes[current]);
            attributes_of(split_tag(&inside).1)?;
            at = end + 2;
        } else if rest.starts_with("<!--") {
            at = end_of(text, at + 4, "-->", "Comment is not closed.")? + 1;
        } else if rest.starts_with("<!D") {
            if had_doctype {
                return Err(Stop::whole("Multiple DOCTYPE declarations found."));
            }
            had_doctype = true;
            at = past_doctype(text, at)? + 1;
        } else if rest.starts_with("<![") {
            let end = end_of(text, at, "]]>", "CDATA is not closed.")? - 2;
            // Nine on, whatever stands there: what is no CDATA section may end before.
            let from = units_after(text, at, 9);
            save(&mut said, &mut nodes[current]);
            let inside = &text[from.min(end)..from.max(end)];
            nodes[current].children.push(Child::Text(inside.to_owned()));
            at = end + 3;
        } else {
            let (inside, end) = within_tag(text, at + 1, ">").ok_or_else(|| unended(text, at))?;
            let (name, mut follows) = split_tag(&inside);
            let mut name = kept_name(name)?;
            if nodes[current].name == DOCUMENT {
                said.clear();
            }
            save(&mut said, &mut nodes[current]);
            let mut has_attributes = name != follows;
            let closes = follows.ends_with('/');
            if closes {
                if let Some(without) = name.strip_suffix('/') {
                    name = without.to_owned().into();
                    has_attributes = false;
                } else {
                    follows = &follows[..follows.len() - 1];
                    has_attributes = name != follows;
                }
            }
            let attributes = if has_attributes {
                attributes_of(follows)?
            } else {
                Attributes::new()
            };
            let node = nodes.len();
            if closes {
                name = kept_name(&name)?.into_owned().into();
            } else if around.len() > DEEPEST {
                return Err(Stop::whole("Maximum nested tags exceeded"));
            }
            nodes[current].children.push(Child::Node(node));
            nodes.push(Node {
                name: name.into_owned(),
                attributes,
                children: Vec::new(),
            });
            if !closes {
                around.push(current);
                current = node;
            }
            at = end + 1;
        }
    }
    Ok(Raw { nodes })
}
