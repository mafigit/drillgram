//! A part of YAML 1.2, for a Docker Compose file (`compose.rs`): maps and lists by indentation,
//! `[a, b]` and `{a: b}` on one line, plain and quoted texts on one line, block texts, comments,
//! anchors, aliases and merge keys, with the values of the core schema. The reference reads it with
//! the npm package `yaml` (2.9), which reads all of YAML and refuses what is none in its own words.
//! So everything outside this part is no error here but `Unread`, a file valid or not: the core
//! says that it does not read it, and never guesses.

use std::collections::HashMap;
use std::rc::Rc;

use indexmap::IndexMap;

use crate::js;
use crate::uml_data::array_index;

/// What the core does not read, and in which line.
#[derive(Debug, PartialEq)]
pub(crate) struct Unread {
    pub what: &'static str,
    pub line: usize,
}

/// A value as JavaScript has it once read.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Yaml {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
    /// A block text (`|`, `>`), which nothing here has needed the words of.
    Block,
    List(Vec<Rc<Yaml>>),
    /// The keys in the order they were set (`own_keys` has JavaScript's), merge keys followed.
    Map(IndexMap<String, Rc<Yaml>>),
}

impl Yaml {
    pub(crate) fn get(&self, key: &str) -> Option<&Yaml> {
        match self {
            Yaml::Map(fields) => fields.get(key).map(|value| &**value),
            _ => None,
        }
    }

    /// `Object.keys`: those that are array indices first.
    pub(crate) fn own_keys(&self) -> Vec<&str> {
        let Yaml::Map(fields) = self else {
            return Vec::new();
        };
        let mut keys: Vec<&str> = fields.keys().map(String::as_str).collect();
        keys.sort_by_key(|key| array_index(key).map_or((1, 0), |n| (0, n)));
        keys
    }
}

/// A key of a map as it is written: what it is read as, and where.
pub(crate) struct Pair {
    pub key: Yaml,
    pub merge: bool,
    pub line: usize,
    pub value: Node,
}

/// A value where it stands.
pub(crate) struct Node {
    pub value: Rc<Yaml>,
    /// The line it starts in, 1 the first.
    pub line: usize,
    /// The pairs of a map, as written; none for what is no map, an alias of one neither.
    pub pairs: Option<Vec<Pair>>,
    /// How often reading it as JavaScript follows an alias, at most, and how deep aliases go: the
    /// reference stops at a thousand, counted in a way of its own.
    follows: u32,
    depth: u32,
}

impl Node {
    fn of(value: Yaml, line: usize) -> Node {
        Node {
            value: Rc::new(value),
            line,
            pairs: None,
            follows: 0,
            depth: 0,
        }
    }
}

type Read<T> = Result<T, Unread>;

/// How deep collections may stand in each other.
const DEEPEST: usize = 50;
const ANOTHER_LINE: &str = "a text or a list that goes on in the next line";
const INDENTATION: &str = "an indentation that fits nothing around it";
const PLAIN: &str = "a text without quotes that has marks of YAML in it";
const FLOW: &str = "a list or a map in brackets that is not plain and whole in one line";
const QUOTED: &str = "a text in quotes that is not whole in one line or has an escape";
const TAB: &str = "a tab or another control character";
const PROPERTY: &str = "a tag, an anchor or an alias it cannot follow";
const MERGE: &str = "a merge of what is no map";
const DOCUMENT: &str = "a mark of a document or a directive";

struct Line<'t> {
    /// Without the end of the line, nor a carriage return before that.
    text: &'t str,
    indent: usize,
}

struct Anchored {
    value: Rc<Yaml>,
    follows: u32,
    depth: u32,
}

struct Reader<'t> {
    lines: Vec<Line<'t>>,
    /// The line it is at, from 0, and where in it a list's item goes on (`- key: value`).
    at: usize,
    column: usize,
    anchors: HashMap<&'t str, Anchored>,
}

/// The document's value; `None` for one that has none.
pub(crate) fn read(text: &str) -> Read<Option<Node>> {
    let mut lines = Vec::new();
    for whole in text.split_inclusive('\n') {
        let text = whole
            .strip_suffix('\n')
            .map_or(whole, |text| text.strip_suffix('\r').unwrap_or(text));
        let indent = text.len() - text.trim_start_matches(' ').len();
        lines.push(Line { text, indent });
    }
    if lines.is_empty() {
        return Ok(None);
    }
    let mut reader = Reader {
        lines,
        at: 0,
        column: 0,
        anchors: HashMap::new(),
    };
    reader.plain_lines()?;
    let Some(indent) = reader.next()? else {
        return Ok(None);
    };
    let node = reader.block(indent, 0)?;
    if reader.next()?.is_some() {
        return reader.unread(INDENTATION);
    }
    if node.follows.saturating_pow(node.depth.max(1)) > 1000 {
        return reader.unread(PROPERTY);
    }
    Ok(Some(node))
}

/// The rest of a line after a value: nothing, or a comment with a space before it.
fn is_end(rest: &str) -> bool {
    let after = rest.trim_start_matches(' ');
    after.is_empty() || (after.starts_with('#') && after.len() < rest.len())
}

/// `-` with a space or nothing after it.
fn is_item(text: &str) -> bool {
    text == "-" || text.starts_with("- ")
}

impl<'t> Reader<'t> {
    fn unread<T>(&self, what: &'static str) -> Read<T> {
        let line = self.at.min(self.lines.len() - 1) + 1;
        Err(Unread { what, line })
    }

    /// Marks of documents and characters that YAML has a use of its own for, anywhere.
    fn plain_lines(&mut self) -> Read<()> {
        let mut started = false;
        for at in 0..self.lines.len() {
            self.at = at;
            let text = self.lines[at].text;
            // The mark a document may start with, alone in its line, says nothing.
            if text == "---" && !started {
                self.lines[at].text = "";
                started = true;
                continue;
            }
            started |= !is_end(text) && !text.starts_with('#');
            if text.starts_with("---") || text.starts_with("...") || text.starts_with('%') {
                return self.unread(DOCUMENT);
            }
            if text.contains(|c: char| c.is_control() || c == '\u{FEFF}') {
                return self.unread(TAB);
            }
        }
        self.at = 0;
        Ok(())
    }

    /// The indentation of the next line that says something, which it goes to; `None` at the end.
    fn next(&mut self) -> Read<Option<usize>> {
        if self.column > 0 {
            return Ok(Some(self.column));
        }
        while let Some(line) = self.lines.get(self.at) {
            let said = &line.text[line.indent..];
            if !said.is_empty() && !said.starts_with('#') {
                return Ok(Some(line.indent));
            }
            self.at += 1;
        }
        Ok(None)
    }

    /// What the line it is at says from where it goes on.
    fn said(&self) -> &'t str {
        let line = &self.lines[self.at];
        &line.text[self.column.max(line.indent)..]
    }

    fn line_done(&mut self) {
        self.at += 1;
        self.column = 0;
    }

    /// The list or map that starts here, at this indentation.
    fn block(&mut self, indent: usize, deep: usize) -> Read<Node> {
        if deep > DEEPEST {
            return self.unread("lists and maps more than 50 deep in each other");
        }
        if is_item(self.said()) {
            return self.list(indent, deep);
        }
        if self.key(self.said())?.is_some() {
            return self.map(indent, deep);
        }
        if deep > 0 {
            return self.unread(ANOTHER_LINE);
        }
        // A document of one value, which is no map: read for its line alone.
        let node = self.value(self.said(), indent, deep)?;
        Ok(node)
    }

    fn list(&mut self, indent: usize, deep: usize) -> Read<Node> {
        let line = self.at + 1;
        let mut items = Vec::new();
        let (mut follows, mut depth) = (0, 0);
        while let Some(at) = self.next()? {
            if at < indent || (at == indent && !is_item(self.said())) {
                break;
            }
            if at > indent {
                return self.unread(INDENTATION);
            }
            let rest = &self.said()[1..];
            let said = rest.trim_start_matches(' ');
            let column = indent + 1 + rest.len() - said.len();
            let item = if is_item(said) {
                return self.unread("a list that starts in the line of another's item");
            } else if !is_end(rest) && self.key(said)?.is_some() {
                // A map whose first key stands in the line of the item.
                self.column = column;
                self.map(column, deep + 1)?
            } else {
                self.value(rest, indent, deep)?
            };
            follows += item.follows;
            depth = depth.max(item.depth);
            items.push(item.value);
        }
        Ok(Node {
            follows,
            depth,
            ..Node::of(Yaml::List(items), line)
        })
    }

    fn map(&mut self, indent: usize, deep: usize) -> Read<Node> {
        let line = self.at + 1;
        let mut pairs = Vec::new();
        while let Some(at) = self.next()? {
            if at < indent {
                break;
            }
            let Some((key, merge, rest)) = self.key(self.said())? else {
                return self.unread(PLAIN);
            };
            if at > indent {
                return self.unread(INDENTATION);
            }
            let line = self.at + 1;
            self.column = 0;
            let value = self.value_of_key(rest, indent, deep)?;
            pairs.push(Pair {
                key,
                merge,
                line,
                value,
            });
        }
        self.map_of(pairs, line)
    }

    /// The value of a key: as `value`, and a list that stands as far left as the key does.
    fn value_of_key(&mut self, rest: &'t str, indent: usize, deep: usize) -> Read<Node> {
        if is_end(rest) {
            let line = self.at;
            self.line_done();
            if self.next()? == Some(indent) && is_item(self.said()) {
                return self.list(indent, deep + 1);
            }
            self.at = line;
        }
        self.value(rest, indent, deep)
    }

    /// The map these pairs make, merge keys followed: what a merge brings stands behind what the
    /// map itself says, wherever that is.
    fn map_of(&self, pairs: Vec<Pair>, line: usize) -> Read<Node> {
        let mut fields: IndexMap<String, Rc<Yaml>> = IndexMap::new();
        let (mut follows, mut depth) = (0, 0);
        for pair in &pairs {
            follows += pair.value.follows;
            depth = depth.max(pair.value.depth);
            if pair.merge {
                let sources: Vec<&Yaml> = match &*pair.value.value {
                    Yaml::List(sources) => sources.iter().map(|one| &**one).collect(),
                    source => vec![source],
                };
                for source in sources {
                    let Yaml::Map(brought) = source else {
                        return Err(Unread {
                            what: MERGE,
                            line: pair.line,
                        });
                    };
                    for (key, value) in brought {
                        let known = fields.entry(key.clone());
                        known.or_insert_with(|| value.clone());
                    }
                }
                continue;
            }
            let key = match &pair.key {
                Yaml::Text(key) => key.clone(),
                Yaml::Number(n) => js::number_string(*n),
                Yaml::Bool(yes) => yes.to_string(),
                _ => {
                    return Err(Unread {
                        what: "a key that says nothing",
                        line: pair.line,
                    });
                }
            };
            fields.insert(key, pair.value.value.clone());
        }
        Ok(Node {
            follows,
            depth,
            pairs: Some(pairs),
            ..Node::of(Yaml::Map(fields), line)
        })
    }

    /// The value after a key or an item's dash, in the line it is at or in those after it, further
    /// in than `indent`. Goes to the line after it.
    fn value(&mut self, rest: &'t str, indent: usize, deep: usize) -> Read<Node> {
        let line = self.at + 1;
        let mut said = rest.trim_start_matches(' ');
        let mut anchor = None;
        if let Some(named) = said.strip_prefix('&') {
            let (name, after) = self.name(named)?;
            anchor = Some(name);
            if !after.is_empty() && !after.starts_with(' ') {
                return self.unread(PROPERTY);
            }
            said = if is_end(after) {
                ""
            } else {
                after.trim_start_matches(' ')
            };
        } else if is_end(rest) {
            said = "";
        }
        let node = if said.is_empty() {
            self.line_done();
            match self.next()? {
                Some(at) if at > indent => {
                    if self.said().starts_with('&') && anchor.is_some() {
                        return self.unread(PROPERTY);
                    }
                    self.block(at, deep + 1)?
                }
                _ if anchor.is_some() => {
                    self.at = line - 1;
                    return self.unread(PROPERTY);
                }
                _ => Node::of(Yaml::Null, line),
            }
        } else if said.starts_with(['|', '>']) {
            self.block_text(said, indent)?;
            Node::of(Yaml::Block, line)
        } else {
            let (node, after) = self.inline(said, false, deep)?;
            if !is_end(after) {
                return self.unread(PLAIN);
            }
            self.line_done();
            if self.next()?.is_some_and(|at| at > indent) {
                return self.unread(ANOTHER_LINE);
            }
            node
        };
        if let Some(name) = anchor {
            let anchored = Anchored {
                value: node.value.clone(),
                follows: node.follows,
                depth: node.depth,
            };
            self.anchors.insert(name, anchored);
        }
        Ok(node)
    }

    /// A block text, passed over: its lines are further in than `indent`, all as far as its first.
    fn block_text(&mut self, header: &str, indent: usize) -> Read<()> {
        if !matches!(header, "|" | ">" | "|-" | ">-" | "|+" | ">+") {
            return self.unread("a block text with an indentation or a comment in its first line");
        }
        self.line_done();
        let mut first = None;
        let mut widest = 0;
        while let Some(line) = self.lines.get(self.at) {
            let empty = line.text.len() == line.indent;
            if empty {
                if first.is_none() {
                    widest = widest.max(line.indent);
                }
            } else if line.indent <= indent {
                break;
            } else if *first.get_or_insert(line.indent) > line.indent || widest > line.indent {
                return self.unread(INDENTATION);
            }
            self.at += 1;
        }
        Ok(())
    }

    /// The name of an anchor or an alias, and what stands after it.
    fn name(&self, text: &'t str) -> Read<(&'t str, &'t str)> {
        let fits = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.');
        let end = text.find(|c| !fits(c)).unwrap_or(text.len());
        if end == 0 {
            return self.unread(PROPERTY);
        }
        Ok(text.split_at(end))
    }

    /// A value whole in this line, and what stands after it. `flow`: inside brackets.
    fn inline(&self, said: &'t str, flow: bool, deep: usize) -> Read<(Node, &'t str)> {
        let line = self.at + 1;
        let node = |value| Node::of(value, line);
        match said.chars().next() {
            Some('*') => {
                let (name, rest) = self.name(&said[1..])?;
                let Some(known) = self.anchors.get(name) else {
                    return self.unread(PROPERTY);
                };
                let alias = Node {
                    value: known.value.clone(),
                    line,
                    pairs: None,
                    follows: known.follows.saturating_add(1),
                    depth: known.depth + 1,
                };
                Ok((alias, rest))
            }
            Some('"' | '\'') => {
                let (text, rest) = self.quoted(said)?;
                Ok((node(Yaml::Text(text)), rest))
            }
            Some('[') => self.flow_list(said, deep),
            Some('{') => self.flow_map(said, deep),
            _ => {
                let (text, rest) = self.plain(said, flow)?;
                Ok((node(scalar(text)), rest))
            }
        }
    }

    /// A text without quotes, up to a comment, or to the end of what it stands in.
    fn plain(&self, said: &'t str, flow: bool) -> Read<(&'t str, &'t str)> {
        let marks = ['&', '*', '!', '|', '>', '%', '@', '`', '"', '\'', '#', ','];
        let brackets = ['[', ']', '{', '}'];
        let first = said.chars().next();
        let dash =
            |after: char| after == ' ' || (flow && (after == ',' || brackets.contains(&after)));
        let is_dash = said.strip_prefix('-');
        let is_dash = is_dash.is_some_and(|rest| rest.is_empty() || rest.starts_with(dash));
        if is_dash
            || first.is_none_or(|c| marks.contains(&c) || brackets.contains(&c) || "?:".contains(c))
        {
            return self.unread(PLAIN);
        }
        let mut before = 'x';
        let mut end = said.len();
        for (at, c) in said.char_indices() {
            if (c == '#' && before == ' ') || (flow && matches!(c, ',' | ']' | '}')) {
                end = at;
                break;
            }
            let after = said[at + c.len_utf8()..].chars().next();
            let ends_key = after.is_none_or(|a| a == ' ' || (flow && ",[]{}".contains(a)));
            if (c == ':' && ends_key) || (flow && matches!(c, '[' | '{')) {
                return self.unread(PLAIN);
            }
            before = c;
        }
        let text = said[..end].trim_end_matches(' ');
        Ok((text, &said[text.len()..]))
    }

    /// A text in quotes, and what stands after it.
    fn quoted(&self, said: &'t str) -> Read<(String, &'t str)> {
        let single = said.starts_with('\'');
        let mut out = String::new();
        let mut chars = said.char_indices().skip(1).peekable();
        while let Some((at, c)) = chars.next() {
            match c {
                '\'' if single => {
                    if chars.next_if(|(_, next)| *next == '\'').is_none() {
                        return Ok((out, &said[at + 1..]));
                    }
                    out.push('\'');
                }
                '"' if !single => return Ok((out, &said[at + 1..])),
                '\\' if !single => match chars.next() {
                    Some((_, escaped @ ('"' | '\\' | '/'))) => out.push(escaped),
                    Some((_, 'n')) => out.push('\n'),
                    Some((_, 't')) => out.push('\t'),
                    _ => return self.unread(QUOTED),
                },
                c => out.push(c),
            }
        }
        self.unread(QUOTED)
    }

    /// The key a line starts with, whether it is a merge key, and what stands after its colon;
    /// `None` where the line has no key.
    fn key(&self, said: &'t str) -> Read<Option<(Yaml, bool, &'t str)>> {
        if said.starts_with(['"', '\'']) {
            let (text, rest) = self.quoted(said)?;
            let Some(rest) = rest.strip_prefix(':') else {
                return Ok(None);
            };
            if !rest.is_empty() && !rest.starts_with(' ') {
                return self.unread(PLAIN);
            }
            if text == "<<" || said.len() - rest.len() > 1000 {
                return self.unread(PLAIN);
            }
            return Ok(Some((Yaml::Text(text), false, rest)));
        }
        let mut before = 'x';
        for (at, c) in said.char_indices() {
            if c == '#' && before == ' ' {
                return Ok(None);
            }
            let rest = &said[at + c.len_utf8()..];
            if c == ':' && (rest.is_empty() || rest.starts_with(' ')) {
                // A list or a map in brackets has colons of its own.
                if said.starts_with(['[', '{']) {
                    return Ok(None);
                }
                let marks = "&*!|>%@`#,]}?:";
                if said.starts_with(|c| marks.contains(c)) || is_item(said) || at > 1000 {
                    return self.unread(PLAIN);
                }
                let key = said[..at].trim_end_matches(' ');
                return Ok(Some((scalar(key), key == "<<", rest)));
            }
            before = c;
        }
        Ok(None)
    }

    /// `[a, b]`.
    fn flow_list(&self, said: &'t str, deep: usize) -> Read<(Node, &'t str)> {
        if deep > DEEPEST {
            return self.unread(FLOW);
        }
        let mut items = Vec::new();
        let (mut follows, mut depth) = (0, 0);
        let mut rest = said[1..].trim_start_matches(' ');
        while !rest.starts_with(']') {
            let (item, after) = self.inline(rest, true, deep + 1)?;
            follows += item.follows;
            depth = depth.max(item.depth);
            items.push(item.value);
            rest = self.after_item(after, ']')?;
        }
        let list = Node {
            follows,
            depth,
            ..Node::of(Yaml::List(items), self.at + 1)
        };
        Ok((list, &rest[1..]))
    }

    /// Past the comma after an item in brackets, if there is one, to the next or to the end.
    fn after_item(&self, after: &'t str, end: char) -> Read<&'t str> {
        let after = after.trim_start_matches(' ');
        if let Some(next) = after.strip_prefix(',') {
            return Ok(next.trim_start_matches(' '));
        }
        if after.starts_with(end) {
            return Ok(after);
        }
        self.unread(FLOW)
    }

    /// `{a: b}`.
    fn flow_map(&self, said: &'t str, deep: usize) -> Read<(Node, &'t str)> {
        if deep > DEEPEST {
            return self.unread(FLOW);
        }
        let line = self.at + 1;
        let mut pairs = Vec::new();
        let mut rest = said[1..].trim_start_matches(' ');
        while !rest.starts_with('}') {
            let Some((key, merge, after)) = self.key(rest)? else {
                return self.unread(FLOW);
            };
            // A key without quotes that has brackets or commas in it is no key of this map.
            let written = &rest[..rest.len() - after.len()];
            if !written.starts_with(['"', '\'']) && written.contains([',', '[', ']', '{', '}']) {
                return self.unread(FLOW);
            }
            let after = after.trim_start_matches(' ');
            if after.starts_with([',', '}']) {
                return self.unread(FLOW);
            }
            let (value, after) = self.inline(after, true, deep + 1)?;
            pairs.push(Pair {
                key,
                merge,
                line,
                value,
            });
            rest = self.after_item(after, '}')?;
        }
        Ok((self.map_of(pairs, line)?, &rest[1..]))
    }
}

/// A text without quotes as YAML's core schema reads it.
fn scalar(text: &str) -> Yaml {
    match text {
        "" | "~" | "null" | "Null" | "NULL" => Yaml::Null,
        "true" | "True" | "TRUE" => Yaml::Bool(true),
        "false" | "False" | "FALSE" => Yaml::Bool(false),
        text => match number(text) {
            Some(n) => Yaml::Number(n),
            None => Yaml::Text(text.to_string()),
        },
    }
}

fn number(text: &str) -> Option<f64> {
    for (prefix, base) in [("0o", 8), ("0x", 16)] {
        if let Some(digits) = text.strip_prefix(prefix) {
            let digits: Option<Vec<u32>> = digits.chars().map(|c| c.to_digit(base)).collect();
            let add = |sum: f64, digit: &u32| sum * f64::from(base) + f64::from(*digit);
            return digits
                .filter(|digits| !digits.is_empty())
                .map(|digits| digits.iter().fold(0.0, add));
        }
    }
    if matches!(text, ".nan" | ".NaN" | ".NAN") {
        return Some(f64::NAN);
    }
    let unsigned = text.strip_prefix(['+', '-']).unwrap_or(text);
    if matches!(unsigned, ".inf" | ".Inf" | ".INF") {
        let sign = if text.starts_with('-') { -1.0 } else { 1.0 };
        return Some(sign * f64::INFINITY);
    }
    let digits = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
    let (mantissa, exponent) = match unsigned.split_once(['e', 'E']) {
        Some((mantissa, exponent)) => (mantissa, Some(exponent)),
        None => (unsigned, None),
    };
    let (whole, part) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let some = !whole.is_empty() || !part.is_empty();
    let raised = exponent.is_none_or(|said| {
        let said = said.strip_prefix(['+', '-']).unwrap_or(said);
        !said.is_empty() && digits(said)
    });
    if some && digits(whole) && digits(part) && raised {
        text.parse().ok()
    } else {
        None
    }
}
