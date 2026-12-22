//! What a scalar says: `compose/resolve-flow-scalar.js` and `resolve-block-scalar.js`, and which
//! value it is, the tags of the YAML 1.2 core schema (`schema/core/`) with the merge key.
//! Offsets are in UTF-16 units; an escape may write half of a character, so values are too.

use super::compose::{Composer, Said};
use super::lexer::u;
use super::parser::{BlockScalar, Kind, Tok};
use crate::import::pattern::{give_up, pattern};
use crate::js::inherited;

/// The value of a scalar.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Scalar {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
    /// `<<`, the key that merges: a symbol in the package.
    Merge,
}

/// A stretch of the text without its blanks at either end, or at its end alone.
fn unpadded(line: &[u16], both: bool) -> &[u16] {
    let blank = |c: &u16| *c == u(' ') || *c == u('\t');
    let end = line.iter().rposition(|c| !blank(c)).map_or(0, |at| at + 1);
    let start = if both {
        line[..end].iter().position(|c| !blank(c)).unwrap_or(end)
    } else {
        0
    };
    &line[start..end]
}

/// `unfoldLines`.
fn unfold_lines(source: &[u16]) -> Vec<u16> {
    let mut lines = source.split(|c| *c == u('\n')).peekable();
    let line = |line: &'_ [u16]| line.strip_suffix(&[u('\r')]).unwrap_or(line).to_vec();
    let first = lines.next().unwrap_or(&[]);
    if lines.peek().is_none() {
        return source.to_vec();
    }
    let mut out = unpadded(&line(first), false).to_vec();
    let mut sep = u(' ');
    while let Some(next) = lines.next() {
        if lines.peek().is_none() {
            // The last line, without the blanks before it.
            let start = next.iter().position(|c| *c != u(' ') && *c != u('\t'));
            out.push(sep);
            out.extend_from_slice(&next[start.unwrap_or(next.len())..]);
            break;
        }
        let whole = line(next);
        let said = unpadded(&whole, true);
        if !said.is_empty() {
            out.push(sep);
            out.extend_from_slice(said);
            sep = u(' ');
        } else if sep == u('\n') {
            out.push(sep);
        } else {
            sep = u('\n');
        }
    }
    out
}

/// `foldNewline`: the line breaks from `at` on, and where they end.
fn fold_newline(source: &[u16], mut at: usize) -> (Vec<u16>, usize) {
    let mut fold = Vec::new();
    while let Some(c) = source.get(at + 1).copied() {
        if ![' ', '\t', '\n', '\r'].map(u).contains(&c) {
            break;
        }
        if c == u('\r') && source.get(at + 2) != Some(&u('\n')) {
            break;
        }
        if c == u('\n') {
            fold.push(c);
        }
        at += 1;
    }
    if fold.is_empty() {
        fold.push(u(' '));
    }
    (fold, at)
}

/// `escapeCodes`.
fn escape(c: u16) -> Option<u16> {
    Some(match char::from_u32(c.into())? {
        '0' => 0,
        'a' => 0x07,
        'b' => 0x08,
        'e' => 0x1b,
        'f' => 0x0c,
        'n' => 0x0a,
        'r' => 0x0d,
        't' | '\t' => 0x09,
        'v' => 0x0b,
        'N' => 0x85,
        '_' => 0xa0,
        'L' => 0x2028,
        'P' => 0x2029,
        ' ' => 0x20,
        '"' => 0x22,
        '/' => 0x2f,
        '\\' => 0x5c,
        _ => return None,
    })
}

/// `[indent, content]` of a line of a block scalar.
type Line<'t> = (usize, &'t [u16]);

struct Header {
    folded: bool,
    indent: usize,
    chomp: Option<char>,
    length: usize,
}

impl Composer<'_> {
    /// `resolveFlowScalar`, but for what stands after it.
    pub(super) fn flow_scalar(&mut self, tok: Tok) -> Vec<u16> {
        let source = self.slice(tok.start, tok.len);
        match tok.kind {
            Kind::SingleQuoted => {
                if source.len() == 1 || source.last() != Some(&u('\'')) {
                    self.wrong(tok.offset + source.len(), "Missing closing 'quote");
                }
                let inner = &source[1..source.len().max(2) - 1];
                let mut out = Vec::with_capacity(inner.len());
                let mut quote = false;
                for c in unfold_lines(inner) {
                    // `''` is one.
                    quote = c == u('\'') && !quote;
                    if c != u('\'') || quote {
                        out.push(c);
                    }
                }
                out
            }
            Kind::DoubleQuoted => self.double_quoted(tok.offset, source),
            _ => {
                let bad = match source.first().and_then(|c| char::from_u32((*c).into())) {
                    Some('\t') => Some("a tab character".to_owned()),
                    Some(',') => Some("flow indicator character ,".to_owned()),
                    Some('%') => Some("directive indicator character %".to_owned()),
                    Some(c @ ('|' | '>')) => Some(format!("block scalar indicator {c}")),
                    Some(c @ ('@' | '`')) => Some(format!("reserved character {c}")),
                    _ => None,
                };
                if let Some(bad) = bad {
                    self.wrong(tok.offset, format!("Plain value cannot start with {bad}"));
                }
                unfold_lines(source)
            }
        }
    }

    fn double_quoted(&mut self, offset: usize, source: &[u16]) -> Vec<u16> {
        let is = |at: usize, c: char| source.get(at) == Some(&u(c));
        let blank = |at: usize| is(at, ' ') || is(at, '\t');
        let mut out = Vec::with_capacity(source.len());
        let mut i = 1;
        while i + 1 < source.len() {
            let c = source[i];
            if c == u('\r') && is(i + 1, '\n') {
                // The line break after it counts.
            } else if c == u('\n') {
                let (fold, at) = fold_newline(source, i);
                out.extend(fold);
                i = at;
            } else if c == u('\\') {
                i += 1;
                let next = source.get(i).copied().unwrap_or(0);
                if let Some(code) = escape(next) {
                    out.push(code);
                } else if next == u('\n') || (next == u('\r') && is(i + 1, '\n')) {
                    // A line break escaped; the blanks after it are none of the text's.
                    if next == u('\r') {
                        i += 1;
                    }
                    while blank(i + 1) {
                        i += 1;
                    }
                } else if let Some(length) = [('x', 2), ('u', 4), ('U', 8)]
                    .into_iter()
                    .find_map(|(kind, length)| (next == u(kind)).then_some(length))
                {
                    self.char_code(offset, source, i + 1, length, &mut out);
                    i += length;
                } else {
                    self.bad_escape(offset, source, i - 1, 2, &mut out);
                }
            } else if c == u(' ') || c == u('\t') {
                // The blanks at the end of a line are none of the text's.
                let start = i;
                while blank(i + 1) {
                    i += 1;
                }
                if !is(i + 1, '\n') && !(is(i + 1, '\r') && is(i + 2, '\n')) {
                    out.extend_from_slice(&source[start..=i]);
                }
            } else {
                out.push(c);
            }
            i += 1;
        }
        if source.len() == 1 || source.last() != Some(&u('"')) {
            self.wrong(offset + source.len(), "Missing closing \"quote");
        }
        out
    }

    /// `parseCharCode`.
    fn char_code(
        &mut self,
        offset: usize,
        source: &[u16],
        at: usize,
        length: usize,
        out: &mut Vec<u16>,
    ) {
        let code = source.get(at..at + length).and_then(|digits| {
            let digits = String::from_utf16(digits).ok()?;
            digits
                .bytes()
                .all(|b| b.is_ascii_hexdigit())
                .then_some(())?;
            u32::from_str_radix(&digits, 16).ok()
        });
        match code {
            Some(unit @ 0..=0xffff) => out.push(unit as u16),
            Some(code) if char::from_u32(code).is_some() => {
                let c = char::from_u32(code).unwrap_or_default();
                out.extend_from_slice(c.encode_utf16(&mut [0; 2]));
            }
            _ => self.bad_escape(offset, source, at - 2, length + 2, out),
        }
    }

    fn bad_escape(
        &mut self,
        offset: usize,
        source: &[u16],
        at: usize,
        length: usize,
        out: &mut Vec<u16>,
    ) {
        let raw = &source[at.min(source.len())..(at + length).min(source.len())];
        let mut said = Said::from("Invalid escape sequence ");
        said.push(raw);
        self.wrong(offset + at, said);
        out.extend_from_slice(raw);
    }

    /// `parseBlockScalarHeader`.
    fn block_scalar_header(&mut self, scalar: &BlockScalar) -> Option<Header> {
        let (first, rest) = scalar.props.split_first()?;
        let source = self.slice(first.start, first.len);
        let mut header = Header {
            folded: source.first() == Some(&u('>')),
            indent: 0,
            chomp: None,
            length: source.len(),
        };
        let mut wrong = None;
        for (i, c) in source.iter().enumerate().skip(1) {
            let c = char::from_u32((*c).into()).unwrap_or(' ');
            if header.chomp.is_none() && (c == '-' || c == '+') {
                header.chomp = Some(c);
            } else if let Some(n @ 1..) = c.to_digit(10).filter(|_| header.indent == 0) {
                header.indent = n as usize;
            } else if wrong.is_none() {
                wrong = Some(scalar.offset + i);
            }
        }
        if let Some(at) = wrong {
            let mut said = Said::from("Block scalar header includes extra characters: ");
            said.push(source);
            self.wrong(at, said);
        }
        let mut has_space = false;
        for token in rest {
            match token.kind {
                Kind::Space => has_space = true,
                Kind::Newline => {}
                Kind::Comment => {
                    if !has_space {
                        self.wrong(token.offset, UNSEPARATED);
                    }
                }
                Kind::Error => {
                    let said = self.no_token(*token);
                    self.wrong(token.offset, said);
                }
                kind => self.wrong(
                    token.offset,
                    format!("Unexpected token in block scalar header: {}", kind.name()),
                ),
            }
            header.length += token.len;
        }
        Some(header)
    }

    /// `resolveBlockScalar`: its value and where it ends.
    pub(super) fn block_scalar(&mut self, scalar: &BlockScalar) -> (Vec<u16>, usize) {
        let start = scalar.offset;
        let Some(header) = self.block_scalar_header(scalar) else {
            return (Vec::new(), start);
        };
        let source = self.slice(scalar.start, scalar.len);
        let end = start + header.length + source.len();
        // Each line and how many spaces indent it.
        let lines: Vec<Line> = if source.is_empty() {
            Vec::new()
        } else {
            source
                .split(|c| *c == u('\n'))
                .map(|line| {
                    let indent = line.iter().take_while(|c| **c == u(' ')).count();
                    (indent, &line[indent..])
                })
                .collect()
        };
        let empty = |content: &[u16]| content.is_empty() || content == [u('\r')];
        let mut chomp_start = lines
            .iter()
            .rposition(|(_, content)| !empty(content))
            .map_or(0, |at| at + 1);
        if chomp_start == 0 {
            let value = if header.chomp == Some('+') && !lines.is_empty() {
                vec![u('\n'); (lines.len() - 1).max(1)]
            } else {
                Vec::new()
            };
            return (value, end);
        }
        let mut trim = scalar.indent + header.indent;
        let mut offset = scalar.offset + header.length;
        let mut content_start = 0;
        for (i, (indent, content)) in lines[..chomp_start].iter().enumerate() {
            if empty(content) {
                if header.indent == 0 && *indent > trim {
                    trim = *indent;
                }
            } else {
                if *indent < trim {
                    self.wrong(offset + indent, "Block scalars with more-indented leading empty lines must use an explicit indentation indicator");
                }
                if header.indent == 0 {
                    trim = *indent;
                }
                content_start = i;
                if trim == 0 && !self.at_root {
                    self.wrong(
                        offset,
                        "Block scalar values in collections must be indented",
                    );
                }
                break;
            }
            offset += indent + content.len() + 1;
        }
        // More indented empty lines at the end are lines of the text.
        if let Some(at) = lines.iter().rposition(|(indent, _)| *indent > trim) {
            chomp_start = chomp_start.max(at + 1);
        }
        let mut value: Vec<u16> = Vec::with_capacity(source.len());
        // The spaces of a line beyond those that indent the text.
        let spaces = |indent: usize| std::iter::repeat_n(u(' '), indent.saturating_sub(trim));
        for (indent, _) in &lines[..content_start] {
            value.extend(spaces(*indent));
            value.push(u('\n'));
        }
        let mut sep = "";
        let mut more_indented = false;
        for (indent, content) in &lines[content_start..chomp_start] {
            offset += indent + content.len() + 1;
            let crlf = content.last() == Some(&u('\r'));
            let content = if crlf {
                &content[..content.len() - 1]
            } else {
                content
            };
            let mut indent = *indent;
            if !content.is_empty() && indent < trim {
                let src = if header.indent > 0 {
                    "explicit indentation indicator"
                } else {
                    "first line"
                };
                self.wrong(
                    offset - content.len() - if crlf { 2 } else { 1 },
                    format!("Block scalar lines must not be less indented than their {src}"),
                );
                indent = 0;
            }
            if !header.folded {
                value.extend(sep.encode_utf16());
                value.extend(spaces(indent));
                value.extend_from_slice(content);
                sep = "\n";
            } else if indent > trim || content.first() == Some(&u('\t')) {
                if sep == " " {
                    sep = "\n";
                } else if !more_indented && sep == "\n" {
                    sep = "\n\n";
                }
                value.extend(sep.encode_utf16());
                value.extend(spaces(indent));
                value.extend_from_slice(content);
                sep = "\n";
                more_indented = true;
            } else if content.is_empty() {
                if sep == "\n" {
                    value.push(u('\n'));
                } else {
                    sep = "\n";
                }
            } else {
                value.extend(sep.encode_utf16());
                value.extend_from_slice(content);
                sep = " ";
                more_indented = false;
            }
        }
        match header.chomp {
            Some('-') => {}
            Some(_) => {
                for (indent, _) in &lines[chomp_start..] {
                    value.push(u('\n'));
                    value.extend(spaces(*indent));
                }
                if value.last() != Some(&u('\n')) {
                    value.push(u('\n'));
                }
            }
            None => value.push(u('\n')),
        }
        (value, end)
    }
}

/// What the package says of a comment that no white space stands before.
pub(super) const UNSEPARATED: &str =
    "Comments must be separated from other tokens by white space characters";

/// `parseInt` of digits whose base is 2 to the `bits`, exact and rounded once.
fn power_of_two(digits: &str, bits: u32) -> f64 {
    let digits = digits.trim_start_matches('0');
    let most = (120 / bits) as usize;
    let (head, rest) = digits.split_at(digits.len().min(most));
    let mut whole = head
        .chars()
        .filter_map(|c| c.to_digit(16))
        .fold(0_u128, |sum, digit| sum << bits | u128::from(digit));
    if rest.bytes().any(|b| b != b'0') {
        // Beyond what a double holds: that there is more is all that counts.
        whole |= 1;
    }
    whole as f64 * 2_f64.powi(i32::try_from(rest.len() * bits as usize).unwrap_or(i32::MAX))
}

fn number(value: &str) -> Option<f64> {
    if let Some(digits) = value.strip_prefix("0o")
        && pattern!(r"^[0-7]+$").test(digits)
    {
        return Some(power_of_two(digits, 3));
    }
    if let Some(digits) = value.strip_prefix("0x")
        && pattern!(r"^[0-9a-fA-F]+$").test(digits)
    {
        return Some(power_of_two(digits, 4));
    }
    pattern!(r"^[-+]?[0-9]+$")
        .test(value)
        .then(|| value.parse().ok())?
}

fn float(value: &str) -> Option<f64> {
    if pattern!(r"^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$").test(value) {
        return Some(if value.to_ascii_lowercase().ends_with("nan") {
            f64::NAN
        } else if value.starts_with('-') {
            f64::NEG_INFINITY
        } else {
            f64::INFINITY
        });
    }
    let is = pattern!(r"^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$").test(value)
        || pattern!(r"^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$").test(value);
    is.then(|| value.parse().ok())?
}

fn null(value: &str) -> bool {
    matches!(value, "" | "~" | "null" | "Null" | "NULL")
}

fn boolean(value: &str) -> Option<bool> {
    match value {
        "true" | "True" | "TRUE" => Some(true),
        "false" | "False" | "FALSE" => Some(false),
        _ => None,
    }
}

/// `findScalarTagByTest`: what a plain scalar is; `<<` merges only as a key.
pub(super) fn plain(value: String, at_key: bool) -> Scalar {
    if null(&value) {
        return Scalar::Null;
    }
    // Most are words: they start as no number does.
    if value.starts_with(|c: char| c.is_ascii_digit() || matches!(c, '+' | '-' | '.'))
        && let Some(n) = number(&value).or_else(|| float(&value))
    {
        return Scalar::Number(n);
    }
    if let Some(is) = boolean(&value) {
        return Scalar::Bool(is);
    }
    if at_key && value == "<<" {
        return Scalar::Merge;
    }
    Scalar::Text(value)
}

/// What the package has a reader for that is not of the core schema, which it then adds to it.
const KNOWN: [&str; 6] = ["binary", "merge", "omap", "pairs", "set", "timestamp"];

/// Gives up for a tag whose own reader the package calls, or that its table finds in every object.
pub(super) fn known(tag: &str) {
    if inherited(tag)
        || tag
            .strip_prefix("tag:yaml.org,2002:")
            .is_some_and(|name| KNOWN.contains(&name))
    {
        give_up("YAML with a tag beyond the core schema");
    }
}

/// `findScalarTagByName`: a scalar with a tag; one the schema does not have is a text.
pub(super) fn tagged(value: String, tag: &str) -> Scalar {
    known(tag);
    let found = match tag.strip_prefix("tag:yaml.org,2002:") {
        Some("null") if null(&value) => Some(Scalar::Null),
        Some("bool") => boolean(&value).map(Scalar::Bool),
        Some("int") => number(&value).map(Scalar::Number),
        Some("float") => float(&value).map(Scalar::Number),
        _ => None,
    };
    found.unwrap_or(Scalar::Text(value))
}
