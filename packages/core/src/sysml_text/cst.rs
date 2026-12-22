//! The concrete syntax tree of a SysML v2 text (`packages/model/src/sysml/text/cst.ts`): lossless,
//! every token of the text in it once, in order, white space and notes included. A token and a node
//! say where they stand in bytes; `Offsets` turns that into the reference's UTF-16 code units.

use std::rc::Rc;

use serde_json::{Value, json};

use crate::js;

/// What a token is (`SysmlTokenKind`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Keyword,
    Name,
    Symbol,
    String,
    Integer,
    Real,
    Comment,
    Whitespace,
    Note,
}

impl Kind {
    fn said(self) -> &'static str {
        match self {
            Kind::Keyword => "keyword",
            Kind::Name => "name",
            Kind::Symbol => "symbol",
            Kind::String => "string",
            Kind::Integer => "integer",
            Kind::Real => "real",
            Kind::Comment => "comment",
            Kind::Whitespace => "whitespace",
            Kind::Note => "note",
        }
    }

    /// `isTrivia`: kept, but no part of the model.
    pub fn is_trivia(self) -> bool {
        matches!(self, Kind::Whitespace | Kind::Note)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Token {
    pub kind: Kind,
    pub start: usize,
    pub end: usize,
}

/// A node by its place in the tree's list.
pub type NodeId = usize;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Child {
    Token(usize),
    Node(NodeId),
}

#[derive(Clone, Debug)]
pub struct Node {
    /// The production: an element's metaclass (`PartUsage`), else what it is (`QualifiedName`).
    pub kind: &'static str,
    pub children: Vec<Child>,
    pub offset: usize,
    pub end: usize,
    /// The node of an element, not of the syntax inside one.
    pub element: bool,
    /// How many nodes deep it goes, itself counted.
    pub depth: u32,
}

/// A text read: its tokens and its nodes, the root first.
#[derive(Clone, Debug)]
pub struct Tree {
    pub text: Rc<str>,
    pub tokens: Vec<Token>,
    pub nodes: Vec<Node>,
}

pub const ROOT: NodeId = 0;

impl Tree {
    pub fn node(&self, id: NodeId) -> &Node {
        &self.nodes[id]
    }

    pub fn token(&self, id: usize) -> Token {
        self.tokens[id]
    }

    pub fn token_text(&self, id: usize) -> &str {
        &self.text[self.tokens[id].start..self.tokens[id].end]
    }

    /// `sysmlSpan`: the bytes from its first token to its last.
    pub fn span(&self, child: Child) -> (usize, usize) {
        match child {
            Child::Token(at) => (self.tokens[at].start, self.tokens[at].end),
            Child::Node(id) => (self.nodes[id].offset, self.nodes[id].end),
        }
    }

    /// `printSysml`: the text of a node or a token, from its tokens.
    pub fn print(&self, child: Child) -> String {
        let mut out = String::new();
        self.collect(child, &mut out);
        out
    }

    fn collect(&self, child: Child, out: &mut String) {
        match child {
            Child::Token(at) => out.push_str(self.token_text(at)),
            Child::Node(id) => {
                for child in &self.nodes[id].children {
                    self.collect(*child, out);
                }
            }
        }
    }

    /// `childNodes`: the direct children that are nodes.
    pub fn child_nodes(&self, id: NodeId) -> impl Iterator<Item = NodeId> + '_ {
        self.nodes[id]
            .children
            .iter()
            .filter_map(|child| match child {
                Child::Node(id) => Some(*id),
                Child::Token(_) => None,
            })
    }

    /// `childTokens`: the direct children that are tokens and not trivia.
    pub fn child_tokens(&self, id: NodeId) -> impl Iterator<Item = usize> + '_ {
        self.nodes[id]
            .children
            .iter()
            .filter_map(|child| match child {
                Child::Token(at) if !self.tokens[*at].kind.is_trivia() => Some(*at),
                _ => None,
            })
    }

    /// The tree as the boundary says it: a token `[kind, offset, text]`, a node `{kind, offset, end,
    /// element?, children}`, in UTF-16 code units.
    pub fn json(&self, child: Child, offsets: &Offsets) -> Value {
        match child {
            Child::Token(at) => {
                let token = self.tokens[at];
                json!([
                    token.kind.said(),
                    offsets.utf16(token.start),
                    self.token_text(at)
                ])
            }
            Child::Node(id) => {
                let node = &self.nodes[id];
                let children: Vec<Value> = node
                    .children
                    .iter()
                    .map(|child| self.json(*child, offsets))
                    .collect();
                let mut out = json!({ "kind": node.kind, "offset": offsets.utf16(node.offset), "end": offsets.utf16(node.end), "children": children });
                if node.element {
                    out["element"] = json!(true);
                }
                out
            }
        }
    }
}

/// The place in UTF-16 code units of each byte that starts a character: none kept for ASCII.
pub struct Offsets(Option<Vec<u32>>);

impl Offsets {
    pub fn of(text: &str) -> Offsets {
        if text.is_ascii() {
            return Offsets(None);
        }
        let mut units = vec![0; text.len() + 1];
        let mut at = 0;
        for (byte, c) in text.char_indices() {
            units[byte] = at;
            at += c.len_utf16() as u32;
        }
        units[text.len()] = at;
        Offsets(Some(units))
    }

    pub fn utf16(&self, byte: usize) -> usize {
        self.0.as_ref().map_or(byte, |units| units[byte] as usize)
    }
}

/// `unescape`: a text without its backslashes, what they escape as it is said.
fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            None => out.push('\\'),
            Some('b') => out.push('\u{8}'),
            Some('t') => out.push('\t'),
            Some('n') => out.push('\n'),
            Some('f') => out.push('\u{C}'),
            Some('r') => out.push('\r'),
            Some('v') => out.push('\u{B}'),
            Some(other) => out.push(other),
        }
    }
    out
}

/// `nameValue`: a name in single quotes without its quotes and escapes.
pub fn name_value(text: &str) -> String {
    if text.starts_with('\'') {
        unescape(&text[1..text.len() - 1])
    } else {
        text.to_string()
    }
}

/// `stringValue`: a string without its quotes and escapes.
pub fn string_value(text: &str) -> String {
    unescape(&text[1..text.len() - 1])
}

/// `text.split(/\r\n|\r|\n/)`.
pub fn lines(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find(['\r', '\n']) {
        out.push(&rest[..at]);
        let end = if rest[at..].starts_with("\r\n") { 2 } else { 1 };
        rest = &rest[at + end..];
    }
    out.push(rest);
    out
}

/// `commentBody`: the body of a comment as KerML reads it, without the delimiters and the stars
/// that start its lines.
pub fn comment_body(text: &str) -> String {
    let inner = &text[2..text.len() - 2];
    let kept: Vec<&str> = lines(inner)
        .into_iter()
        .enumerate()
        .map(|(index, line)| {
            // `line.replace(/^[ \t\f]*\*(?!\/) ?/, '')`
            let starred = line
                .trim_start_matches([' ', '\t', '\u{C}'])
                .strip_prefix('*');
            match starred {
                Some(rest) if index > 0 && !rest.starts_with('/') => {
                    rest.strip_prefix(' ').unwrap_or(rest)
                }
                _ => line,
            }
        })
        .collect();
    js::trim(&kept.join("\n")).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_comment_is_read_without_its_stars() {
        assert_eq!(
            comment_body("/* a\r\n   * b\n\t*c\n  d\n *//* */"),
            "a\nb\nc\n  d\n *//*"
        );
        assert_eq!(comment_body("/**/"), "");
    }

    #[test]
    fn a_name_loses_its_quotes_and_escapes() {
        assert_eq!(name_value(r"'a\'b\n\q'"), "a'b\nq");
        assert_eq!(name_value("plain"), "plain");
    }

    #[test]
    fn places_count_as_javascript_counts_them() {
        let text = "ä😀b";
        let offsets = Offsets::of(text);
        assert_eq!(offsets.utf16(text.find('b').unwrap()), 3);
        assert_eq!(offsets.utf16(text.len()), 4);
    }
}
