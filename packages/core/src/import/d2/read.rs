//! A text of D2's read into statements (`Reader` of `diagram/d2Read.ts`): keys, values, blocks and
//! connections as they are written, before anything is made of them (`board.rs`).
//!
//! Places are bytes of the text; what the reference counts in halves of characters (an escape, the
//! twelve units an error quotes) comes out alike, as no half ever ends or starts what is read.

use std::rc::Rc;

use super::super::Stop;
use super::super::pattern::pattern;
use crate::js;

/// A key of a path, as written: quoted keys are never keywords nor globs.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Segment {
    pub(super) text: String,
    pub(super) quoted: bool,
}

pub(super) type Path = Vec<Segment>;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Arrow {
    On,
    Back,
    Both,
    Plain,
}

impl Arrow {
    pub(super) fn said(self) -> &'static str {
        match self {
            Arrow::On => "->",
            Arrow::Back => "<-",
            Arrow::Both => "<->",
            Arrow::Plain => "--",
        }
    }
}

#[derive(Clone, Debug)]
pub(super) enum Value {
    Text { text: String, vars: bool },
    Block { text: String, tag: String },
    Null,
    Array(Vec<Value>),
    Import(String),
    Spread(String),
    Suspend(bool),
}

/// Which of the connections between two boxes: its number, or all of them (`[*]`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Index {
    One(f64),
    All,
}

/// One connection named by its boxes and its place among those between them, `(a -> b)[0]`, in the
/// container `scope`.
#[derive(Clone, Debug)]
pub(super) struct Named {
    pub(super) scope: Path,
    pub(super) from: Path,
    pub(super) to: Path,
    pub(super) arrow: Arrow,
    pub(super) index: f64,
}

/// An end of a connection: the path of a box, or (D2 master) one connection, `(a -> b)[0]`.
#[derive(Clone, Debug)]
pub(super) enum End {
    Path(Path),
    Edge(Rc<Named>),
}

/// A connection referred to, and the keys after it.
#[derive(Clone, Debug)]
pub(super) struct Reference {
    pub(super) scope: Path,
    pub(super) from: End,
    pub(super) to: End,
    pub(super) arrow: Arrow,
    pub(super) index: Index,
    pub(super) rest: Path,
}

#[derive(Clone, Debug)]
pub(super) enum What {
    Key(Path),
    Edges { ends: Vec<End>, arrows: Vec<Arrow> },
    Ref(Reference),
    Spread(Value),
    Filter { not: bool, path: Path },
}

pub(super) type Statements = Rc<Vec<Rc<Statement>>>;

#[derive(Clone, Debug)]
pub(super) struct Statement {
    pub(super) line: usize,
    pub(super) what: What,
    pub(super) value: Option<Value>,
    pub(super) map: Option<Statements>,
}

/// Blocks deeper in one another than this are not followed: what reads them calls itself.
const DEEPEST: usize = 200;

fn is_space(c: char) -> bool {
    matches!(
        c,
        ' ' | '\t' | '\r' | '\u{c}' | '\u{b}' | '\u{a0}' | '\u{feff}'
    )
}

fn escape(c: char) -> Option<char> {
    match c {
        'n' => Some('\n'),
        't' => Some('\t'),
        _ => None,
    }
}

/// Text without quotes, its escapes decoded as D2 does: `\n` a new line, `\t` a tab, any other
/// character itself.
fn unescaped(text: &str) -> String {
    let mut said = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match chars.peek() {
            Some(&next) if c == '\\' && next != '\n' => {
                said.push(escape(next).unwrap_or(next));
                chars.next();
            }
            _ => said.push(c),
        }
    }
    said
}

/// `JSON.stringify(text.slice(0, units))`: a character cut in two is said by its half's code.
fn json_start(text: &str, units: usize) -> String {
    let mut taken = 0;
    let mut end = 0;
    let mut half = None;
    for c in text.chars() {
        if taken + c.len_utf16() > units {
            if taken < units {
                half = Some(c.encode_utf16(&mut [0; 2])[0]);
            }
            break;
        }
        taken += c.len_utf16();
        end += c.len_utf8();
    }
    let mut said = serde_json::Value::from(&text[..end]).to_string();
    if let Some(half) = half {
        said.pop();
        said.push_str(&format!("\\u{half:04x}\""));
    }
    said
}

struct PathRead {
    segments: Path,
    dangling: bool,
}

impl PathRead {
    fn is_whole(&self) -> bool {
        !self.segments.is_empty() && !self.dangling
    }

    /// Whether a connection in brackets may come after it.
    fn is_scope(&self) -> bool {
        self.segments.is_empty() || self.dangling
    }
}

struct Reader<'t> {
    text: &'t str,
    at: usize,
    starts: Vec<usize>,
    depth: usize,
}

/// The statements of a text.
pub(super) fn statements(text: &str) -> Result<Statements, Stop> {
    let starts = std::iter::once(0)
        .chain(text.match_indices('\n').map(|(at, _)| at + 1))
        .collect();
    Reader {
        text,
        at: 0,
        starts,
        depth: 0,
    }
    .map(None)
}

impl<'t> Reader<'t> {
    /// The line of a place in the text, counted from 1.
    fn line(&self, at: usize) -> usize {
        self.starts.partition_point(|start| *start <= at)
    }

    fn fail<T>(&self, words: impl Into<String>, at: usize) -> Result<T, Stop> {
        Err(Stop::at(words, self.line(at)))
    }

    fn here<T>(&self, words: impl Into<String>) -> Result<T, Stop> {
        self.fail(words, self.at)
    }

    fn rest(&self) -> &'t str {
        &self.text[self.at..]
    }

    fn c(&self) -> Option<char> {
        // Most of a text is ASCII.
        match self.text.as_bytes().get(self.at) {
            Some(byte) if byte.is_ascii() => Some(*byte as char),
            Some(_) => self.rest().chars().next(),
            None => None,
        }
    }

    fn byte(&self, at: usize) -> Option<u8> {
        self.text.as_bytes().get(at).copied()
    }

    /// The character after the one at the place read, which is a single byte.
    fn next(&self) -> Option<char> {
        self.text.get(self.at + 1..)?.chars().next()
    }

    fn ahead(&self, said: &str) -> bool {
        self.rest().starts_with(said)
    }

    fn step(&mut self) {
        self.at += self.c().map_or(0, char::len_utf8);
    }

    fn spaces(&mut self) {
        while self.c().is_some_and(is_space) {
            self.step();
        }
    }

    fn map(&mut self, open: Option<usize>) -> Result<Statements, Stop> {
        self.depth += 1;
        if self.depth > DEEPEST {
            return Err(Stop::Unported(
                "blocks of D2 too deep in one another".into(),
            ));
        }
        let mut statements = Vec::new();
        loop {
            self.gaps()?;
            match (self.c(), open) {
                (None, Some(open)) => return self.fail("A block is not closed with }", open),
                (None, None) => break,
                (Some('}'), None) => return self.here("Unexpected }"),
                (Some('}'), Some(_)) => {
                    self.at += 1;
                    break;
                }
                _ => statements.push(Rc::new(self.statement()?)),
            }
        }
        self.depth -= 1;
        Ok(Rc::new(statements))
    }

    /// Spaces, line ends, semicolons and comments between statements.
    fn gaps(&mut self) -> Result<(), Stop> {
        while let Some(c) = self.c() {
            if is_space(c) || c == '\n' || c == ';' {
                self.step();
            } else if self.ahead("\"\"\"") {
                match self.text[self.at + 3..].find("\"\"\"") {
                    None => return self.here("A block comment is not closed with \"\"\""),
                    Some(end) => self.at += end + 6,
                }
            } else if c == '#' {
                self.at += self.rest().find('\n').unwrap_or(self.rest().len());
            } else {
                break;
            }
        }
        Ok(())
    }

    fn statement(&mut self) -> Result<Statement, Stop> {
        let line = self.line(self.at);
        if self.ahead("...") {
            self.at += 3;
            let value = self.spread()?;
            self.end()?;
            return Ok(Statement {
                line,
                what: What::Spread(value),
                value: None,
                map: None,
            });
        }
        if self.ahead("&") || self.ahead("!&") {
            let not = self.ahead("!");
            self.at += if not { 2 } else { 1 };
            let path = self.path(false)?;
            if !path.is_whole() {
                return self.here("Expected a key after &");
            }
            let path = path.segments;
            return self.finish(line, What::Filter { not, path });
        }
        let first = self.path(false)?;
        let start = if self.c() == Some('(') && first.is_scope() {
            let at = self.at;
            let reference = self.reference(first.segments, true)?;
            self.spaces();
            // A connection referred to, or (D2 master) the first end of a connection.
            if !reference.rest.is_empty() || !self.arrow_at(self.at) {
                return self.finish(line, What::Ref(reference));
            }
            self.one_connection(reference, at)?
        } else {
            if first.dangling {
                return self.here("Expected a key after .");
            }
            if first.segments.is_empty() {
                return self.here(format!("Unexpected {}", json_start(self.rest(), 1)));
            }
            End::Path(first.segments)
        };
        let mut ends = vec![start];
        let mut arrows = Vec::new();
        loop {
            self.spaces();
            let Some(arrow) = self.arrow() else { break };
            arrows.push(arrow);
            ends.push(self.endpoint(false, "A connection needs a box at its end")?);
        }
        if !arrows.is_empty() {
            return self.finish(line, What::Edges { ends, arrows });
        }
        match ends.pop() {
            Some(End::Path(path)) => self.finish(line, What::Key(path)),
            _ => unreachable!("a connection at the start has an arrow after it"),
        }
    }

    /// An end of a connection: the path of a box, or one connection, `(a -> b)[0]`, after the path
    /// of its container.
    fn endpoint(&mut self, in_reference: bool, missing: &str) -> Result<End, Stop> {
        let path = self.path(in_reference)?;
        if self.c() == Some('(') && path.is_scope() {
            let at = self.at;
            let reference = self.reference(path.segments, false)?;
            return self.one_connection(reference, at);
        }
        if !path.is_whole() {
            return self.here(missing);
        }
        Ok(End::Path(path.segments))
    }

    /// A connection referred to as the end of another: by its boxes, one of them.
    fn one_connection(&self, reference: Reference, at: usize) -> Result<End, Stop> {
        let (End::Path(from), End::Path(to)) = (reference.from, reference.to) else {
            return self.fail(
                "A connection at the end of another is named by its boxes: (a -> b)[0]",
                at,
            );
        };
        let Index::One(index) = reference.index else {
            return self.fail(
                "A connection at the end of another is one connection: (a -> b)[0], not [*]",
                at,
            );
        };
        Ok(End::Edge(Rc::new(Named {
            scope: reference.scope,
            from,
            to,
            arrow: reference.arrow,
            index,
        })))
    }

    /// What follows a key: `: value`, `{ map }`, both or neither, then the end of the statement.
    fn finish(&mut self, line: usize, what: What) -> Result<Statement, Stop> {
        self.spaces();
        let mut value = None;
        let mut map = None;
        if self.c() == Some(':') {
            self.at += 1;
            self.spaces();
            if self.c() != Some('{') {
                value = self.value()?;
            }
            self.spaces();
        }
        if self.c() == Some('{') {
            let open = self.at;
            self.at += 1;
            map = Some(self.map(Some(open))?);
        }
        self.end()?;
        Ok(Statement {
            line,
            what,
            value,
            map,
        })
    }

    fn end(&mut self) -> Result<(), Stop> {
        self.spaces();
        match self.c() {
            None | Some('\n' | ';' | '}' | '#') => Ok(()),
            _ => self.here(format!("Unexpected {}", json_start(self.rest(), 12))),
        }
    }

    fn path(&mut self, in_reference: bool) -> Result<PathRead, Stop> {
        let mut segments = Vec::new();
        let mut dangling = false;
        loop {
            self.spaces();
            let Some(segment) = self.segment(in_reference)? else {
                break;
            };
            segments.push(segment);
            dangling = false;
            self.spaces();
            if self.c() != Some('.') || self.ahead("...") {
                break;
            }
            self.at += 1;
            dangling = true;
        }
        Ok(PathRead { segments, dangling })
    }

    fn arrow_at(&self, at: usize) -> bool {
        matches!(
            (self.byte(at), self.byte(at + 1)),
            (Some(b'-'), Some(b'>' | b'-')) | (Some(b'<'), Some(b'-'))
        )
    }

    fn segment(&mut self, in_reference: bool) -> Result<Option<Segment>, Stop> {
        match self.c() {
            Some(quote @ ('"' | '\'')) => {
                return Ok(Some(Segment {
                    text: self.quoted(quote)?,
                    quoted: true,
                }));
            }
            None | Some('(') => return Ok(None),
            _ => {}
        }
        let start = self.at;
        let mut before = None;
        while let Some(c) = self.c() {
            if c == '\\' && self.next().is_some_and(|next| next != '\n') {
                self.at += 1;
                before = self.c();
                self.step();
                continue;
            }
            if matches!(c, '.' | ':' | ';' | '{' | '}' | '\n')
                || in_reference && c == ')'
                || c == '#' && before.is_none_or(is_space)
                || self.arrow_at(self.at)
            {
                break;
            }
            before = Some(c);
            self.step();
        }
        let text = js::trim(&self.text[start..self.at]);
        if text.is_empty() {
            self.at = start;
            return Ok(None);
        }
        Ok(Some(Segment {
            text: unescaped(text),
            quoted: false,
        }))
    }

    fn arrow(&mut self) -> Option<Arrow> {
        let rest = self.rest().as_bytes();
        let back = rest.first() == Some(&b'<');
        let from = usize::from(back);
        let dashes = rest[from..].iter().take_while(|b| **b == b'-').count();
        let on = rest.get(from + dashes) == Some(&b'>');
        if dashes == 0 || !back && !on && dashes < 2 {
            return None;
        }
        self.at += from + dashes + usize::from(on);
        Some(match (back, on) {
            (true, true) => Arrow::Both,
            (true, false) => Arrow::Back,
            (false, true) => Arrow::On,
            (false, false) => Arrow::Plain,
        })
    }

    fn quoted(&mut self, quote: char) -> Result<String, Stop> {
        let open = self.at;
        self.at += 1;
        let mut said = String::new();
        while let Some(c) = self.c() {
            if c == '\n' {
                break;
            }
            if c == quote {
                self.at += 1;
                return Ok(said);
            }
            if c == '\\'
                && let Some(next) = self.next()
                && next != '\n'
            {
                match escape(next) {
                    Some(escaped) => said.push(escaped),
                    None if next == quote || next == '\\' => said.push(next),
                    None => said.extend(['\\', next]),
                }
                self.at += 1;
                self.step();
                continue;
            }
            said.push(c);
            self.step();
        }
        self.fail("A string in quotes is not closed", open)
    }

    fn value(&mut self) -> Result<Option<Value>, Stop> {
        Ok(Some(match self.c() {
            Some('"') => Value::Text {
                text: self.quoted('"')?,
                vars: true,
            },
            Some('\'') => Value::Text {
                text: self.quoted('\'')?,
                vars: false,
            },
            Some('|') => self.block()?,
            Some('[') => self.array()?,
            Some('@') => {
                self.at += 1;
                Value::Import(self.bare())
            }
            None | Some('\n' | ';' | '}' | '#') => return Ok(None),
            _ => {
                let text = self.unquoted();
                match js::lower(&text).as_str() {
                    "null" => Value::Null,
                    "suspend" => Value::Suspend(true),
                    "unsuspend" => Value::Suspend(false),
                    _ => Value::Text { text, vars: true },
                }
            }
        }))
    }

    /// A value without quotes, to the end of its statement, a `${…}` in it whole.
    fn unquoted(&mut self) -> String {
        let start = self.at;
        let mut before = None;
        // The next `}` or end of a line, which every `${` before it asks for.
        let mut close = (start, None);
        while let Some(c) = self.c() {
            if c == '$' && self.byte(self.at + 1) == Some(b'{') {
                if close.0 <= self.at {
                    let end = self.rest().find(['}', '\n']);
                    let at = end.map_or(self.text.len(), |end| self.at + end);
                    close = (at, self.byte(at));
                }
                if close.1 == Some(b'}') {
                    self.at = close.0 + 1;
                    before = Some('}');
                    continue;
                }
            }
            if c == '\\' && self.next().is_some_and(|next| next != '\n') {
                self.at += 1;
                before = self.c();
                self.step();
                continue;
            }
            if matches!(c, '\n' | ';' | '{' | '}') || c == '#' && before.is_some_and(is_space) {
                break;
            }
            before = Some(c);
            self.step();
        }
        unescaped(js::trim(&self.text[start..self.at]))
    }

    /// The path of an import: `@people.d2`, `@shared/styles`.
    fn bare(&mut self) -> String {
        let start = self.at;
        while self
            .c()
            .is_some_and(|c| !is_space(c) && !"\n;{}#".contains(c))
        {
            self.step();
        }
        self.text[start..self.at].to_owned()
    }

    /// A block string: `|md … |`, `|||go … |||`, `` |`md … `| ``; its language, `md` unless it says one.
    fn block(&mut self) -> Result<Value, Stop> {
        let open = self.at;
        while self.c() == Some('|') {
            self.at += 1;
        }
        let pipes = self.at - open;
        let tick = if self.c() == Some('`') { "`" } else { "" };
        self.at += tick.len();
        let said = pattern!(r"^[A-Za-z0-9_+-]+(?=\s)")
            .exec(self.tag_of())
            .map_or("", |found| found.whole());
        self.at += said.len();
        let close = format!("{tick}{}", "|".repeat(pipes));
        let Some(end) = self.rest().find(&close) else {
            return self.fail("A block string is not closed", open);
        };
        let text = self.rest()[..end].to_owned();
        self.at += end + close.len();
        let tag = if said.is_empty() { "md" } else { said };
        Ok(Value::Block {
            text,
            tag: tag.to_owned(),
        })
    }

    /// The letters a block string's language may have, and the character after them.
    fn tag_of(&self) -> &'t str {
        let rest = self.rest();
        let letters = rest
            .bytes()
            .take_while(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'+' | b'-'))
            .count();
        let after = rest[letters..].chars().next().map_or(0, char::len_utf8);
        &rest[..letters + after]
    }

    fn array(&mut self) -> Result<Value, Stop> {
        let open = self.at;
        self.at += 1;
        let mut items = Vec::new();
        loop {
            while self
                .c()
                .is_some_and(|c| is_space(c) || matches!(c, '\n' | ';' | ','))
            {
                self.step();
            }
            match self.c() {
                None => return self.fail("A list is not closed with ]", open),
                Some(']') => {
                    self.at += 1;
                    return Ok(Value::Array(items));
                }
                Some(quote @ ('"' | '\'')) => items.push(Value::Text {
                    text: self.quoted(quote)?,
                    vars: quote == '"',
                }),
                _ => {
                    let start = self.at;
                    while self.c().is_some_and(|c| !";,]\n".contains(c)) {
                        self.step();
                    }
                    let text = js::trim(&self.text[start..self.at]);
                    if !text.is_empty() {
                        items.push(Value::Text {
                            text: unescaped(text),
                            vars: true,
                        });
                    }
                }
            }
        }
    }

    fn spread(&mut self) -> Result<Value, Stop> {
        self.spaces();
        if self.c() == Some('@') {
            self.at += 1;
            return Ok(Value::Import(self.bare()));
        }
        let name = self.rest().strip_prefix("${").and_then(|rest| {
            let end = rest.find(['{', '}', '\n'])?;
            rest[end..].starts_with('}').then(|| &rest[..end])
        });
        let Some(name) = name else {
            return self.here("Expected @file or ${…} after ...");
        };
        self.at += name.len() + 3;
        Ok(Value::Spread(js::trim(name).to_owned()))
    }

    /// A connection referred to: `(a -> b)[0]` in the container `scope`, and in a statement of its
    /// own (`whole`) the keys after it; there an end may be a connection, `((a -> b)[0] -> c)[0]`.
    fn reference(&mut self, scope: Path, whole: bool) -> Result<Reference, Stop> {
        self.at += 1;
        let from = self.end_referred(whole)?;
        self.spaces();
        let Some(arrow) = self.arrow() else {
            return self.here("Expected an arrow in the connection referred to");
        };
        let to = self.end_referred(whole)?;
        self.spaces();
        if self.c() != Some(')') {
            return self.here("Expected ) after the connection referred to");
        }
        self.at += 1;
        self.spaces();
        if self.c() != Some('[') {
            return self.here("Expected [index] after the connection referred to");
        }
        self.at += 1;
        self.spaces();
        let index = if self.c() == Some('*') {
            self.at += 1;
            Index::All
        } else {
            let digits = self.rest().bytes().take_while(u8::is_ascii_digit).count();
            if digits == 0 {
                return self.here("Expected a number or * as the index of a connection");
            }
            let number = self.rest()[..digits].parse().unwrap_or(f64::NAN);
            self.at += digits;
            Index::One(number)
        };
        self.spaces();
        if self.c() != Some(']') {
            return self.here("Expected ] after the index of a connection");
        }
        self.at += 1;
        let mut rest = Vec::new();
        if whole && self.c() == Some('.') {
            self.at += 1;
            let path = self.path(false)?;
            if !path.is_whole() {
                return self.here("Expected a key after .");
            }
            rest = path.segments;
        }
        Ok(Reference {
            scope,
            from,
            to,
            arrow,
            index,
            rest,
        })
    }

    fn end_referred(&mut self, whole: bool) -> Result<End, Stop> {
        const MISSING: &str = "Expected a box in the connection referred to";
        if whole {
            return self.endpoint(true, MISSING);
        }
        let path = self.path(true)?;
        if !path.is_whole() {
            return self.here(MISSING);
        }
        Ok(End::Path(path.segments))
    }
}
