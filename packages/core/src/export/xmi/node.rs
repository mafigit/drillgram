//! The elements of the file (`XmiNode`, uml/xmiWrite.ts), kept in one list and named by their place in it: what
//! is written once is changed later by its id, and holds others however deep.

use std::cell::RefCell;

/// An element's place in the list.
pub(super) type Id = usize;

/// Attributes in the order they are written; one that is not said keeps its place and is left out.
#[derive(Clone, Default)]
pub(super) struct Fields(pub Vec<(String, Option<String>)>);

impl Fields {
    pub(super) fn get(&self, name: &str) -> Option<&str> {
        self.0.iter().find(|(key, _)| key == name)?.1.as_deref()
    }

    /// `{ ...fields, [name]: value }`.
    pub(super) fn set(&mut self, name: &str, value: Option<String>) {
        match self.0.iter_mut().find(|(key, _)| key == name) {
            Some(found) => found.1 = value,
            None => self.0.push((name.to_string(), value)),
        }
    }

    fn says(&self) -> bool {
        self.0.iter().any(|(_, value)| value.is_some())
    }
}

/// What may be said of an element or not: `undefined` leaves the attribute out.
pub(super) trait Said {
    fn said(self) -> Option<String>;
}

impl Said for &str {
    fn said(self) -> Option<String> {
        Some(self.to_string())
    }
}

impl Said for String {
    fn said(self) -> Option<String> {
        Some(self)
    }
}

impl Said for &String {
    fn said(self) -> Option<String> {
        Some(self.clone())
    }
}

impl<T: Said> Said for Option<T> {
    fn said(self) -> Option<String> {
        self.and_then(Said::said)
    }
}

#[derive(Clone, Default)]
pub(super) struct Node {
    pub tag: String,
    pub attributes: Fields,
    pub children: Vec<Id>,
    pub text: Option<String>,
    /// What only Drillgram reads back: the attributes of its extension, and the elements in it.
    pub kept: Fields,
    pub parts: Vec<Id>,
    /// The id of the element that holds it, and the attribute there that names it besides.
    pub owner: Option<String>,
    pub owner_attribute: Option<&'static str>,
}

/// An element with this tag, of nothing yet.
pub(super) fn node(tag: &str) -> Node {
    Node {
        tag: tag.to_string(),
        ..Node::default()
    }
}

/// An element of a metaclass of UML with an id of the file.
pub(super) fn element(tag: &str, metaclass: &str, id: &str) -> Node {
    node(tag)
        .with("xmi:type", format!("uml:{metaclass}"))
        .with("xmi:id", id)
}

impl Node {
    pub(super) fn with(mut self, name: &str, value: impl Said) -> Node {
        self.attributes.set(name, value.said());
        self
    }

    pub(super) fn keeping(mut self, name: &str, value: impl Said) -> Node {
        self.kept.set(name, value.said());
        self
    }

    pub(super) fn holding(mut self, children: impl IntoIterator<Item = Id>) -> Node {
        self.children.extend(children);
        self
    }

    pub(super) fn parts(mut self, parts: impl IntoIterator<Item = Id>) -> Node {
        self.parts.extend(parts);
        self
    }

    pub(super) fn owned_by(mut self, owner: impl Said) -> Node {
        self.owner = owner.said();
        self
    }

    pub(super) fn id(&self) -> Option<&str> {
        self.attributes.get("xmi:id")
    }
}

/// Every element made, whether it is written in the end or not.
#[derive(Default)]
pub(super) struct Nodes(RefCell<Vec<Node>>);

impl Nodes {
    pub(super) fn add(&self, node: Node) -> Id {
        let mut all = self.0.borrow_mut();
        all.push(node);
        all.len() - 1
    }

    /// An element whose only content is a text.
    pub(super) fn text(&self, tag: &str, text: &str) -> Id {
        self.add(Node {
            text: Some(text.to_string()),
            ..node(tag)
        })
    }

    /// `xmiBody`.
    pub(super) fn body(&self, text: &str) -> Id {
        self.text("body", text)
    }

    /// A text kept as an opaque expression under `tag`, which UML does not read.
    pub(super) fn opaque(&self, tag: &str, id: &str, text: &str) -> Id {
        let body = self.body(text);
        self.add(element(tag, "OpaqueExpression", id).holding([body]))
    }

    pub(super) fn read<T>(&self, at: Id, read: impl FnOnce(&Node) -> T) -> T {
        read(&self.0.borrow()[at])
    }

    pub(super) fn change<T>(&self, at: Id, change: impl FnOnce(&mut Node) -> T) -> T {
        change(&mut self.0.borrow_mut()[at])
    }

    /// An element and all it holds, each before what is in it.
    pub(super) fn walk(&self, from: Id, mut each: impl FnMut(Id, &Node)) {
        let all = self.0.borrow();
        let mut left = vec![from];
        while let Some(at) = left.pop() {
            each(at, &all[at]);
            left.extend(all[at].children.iter().rev());
        }
    }

    /// `writeXmiNode`: the lines of an element and what is in it, two spaces a level.
    pub(super) fn write(&self, root: Id) -> String {
        enum Step {
            Open(Id, usize),
            Kept(Id, usize),
            Close(String, usize),
        }
        let all = self.0.borrow();
        let mut out = String::new();
        let line = |out: &mut String, depth: usize, what: &[&str]| {
            out.push_str(&"  ".repeat(depth));
            what.iter().for_each(|part| out.push_str(part));
            out.push('\n');
        };
        let mut left = vec![Step::Open(root, 0)];
        while let Some(step) = left.pop() {
            let (tag, fields, children, depth, kept) = match &step {
                Step::Close(tag, depth) => {
                    line(&mut out, *depth, &["</", tag, ">"]);
                    continue;
                }
                Step::Kept(at, depth) => {
                    let node = &all[*at];
                    ("drillgram", &node.kept, &node.parts, *depth, None)
                }
                Step::Open(at, depth) => {
                    let node = &all[*at];
                    if let Some(text) = &node.text {
                        let said = attributes(&node.attributes);
                        let (tag, text) = (&node.tag, xml_text(text));
                        line(
                            &mut out,
                            *depth,
                            &["<", tag, &said, ">", &text, "</", tag, ">"],
                        );
                        continue;
                    }
                    let kept = node.kept.says() || !node.parts.is_empty();
                    let tag = node.tag.as_str();
                    let kept = kept.then_some(*at);
                    (tag, &node.attributes, &node.children, *depth, kept)
                }
            };
            let said = attributes(fields);
            if children.is_empty() && kept.is_none() {
                line(&mut out, depth, &["<", tag, &said, "/>"]);
                continue;
            }
            line(&mut out, depth, &["<", tag, &said, ">"]);
            left.push(Step::Close(tag.to_string(), depth));
            left.extend(children.iter().rev().map(|at| Step::Open(*at, depth + 1)));
            if let Some(at) = kept {
                line(&mut out, depth + 1, &[EXTENSION]);
                left.push(Step::Close("xmi:Extension".into(), depth + 1));
                left.push(Step::Kept(at, depth + 2));
            }
        }
        out
    }
}

/// Who wrote what is in an `xmi:Extension`.
const EXTENSION: &str =
    "<xmi:Extension extender=\"Drillgram\" extenderID=\"https://github.com/mafigit/drillgram\">";

fn attributes(of: &Fields) -> String {
    let mut out = String::new();
    for (name, value) in &of.0 {
        if let Some(value) = value {
            out.push_str(&format!(" {name}=\"{}\"", xml_attribute(value)));
        }
    }
    out
}

/// A character XML 1.0 has no place for; half of a pair, the other kind, is in no text here.
fn illegal(c: char) -> bool {
    matches!(c, '\0'..='\u{8}' | '\u{B}' | '\u{C}' | '\u{E}'..='\u{1F}' | '\u{FFFE}' | '\u{FFFF}')
}

fn escaped(text: &str, of: impl Fn(char) -> Option<&'static str>) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars().filter(|c| !illegal(*c)) {
        match of(c) {
            Some(said) => out.push_str(said),
            None => out.push(c),
        }
    }
    out
}

/// `xmlText`: a text between tags.
fn xml_text(text: &str) -> String {
    escaped(text, in_text)
}

fn in_text(c: char) -> Option<&'static str> {
    match c {
        '&' => Some("&amp;"),
        '<' => Some("&lt;"),
        '>' => Some("&gt;"),
        '\r' => Some("&#13;"),
        _ => None,
    }
}

/// `xmlAttribute`: a text as the value of an attribute.
fn xml_attribute(text: &str) -> String {
    escaped(text, |c| match c {
        '"' => Some("&quot;"),
        '\n' => Some("&#10;"),
        '\t' => Some("&#9;"),
        other => in_text(other),
    })
}

/// A text with `_` for each half or whole character that is no ASCII letter, digit, `_`, `.` or `-` (`xmiIdPart`).
pub(super) fn id_part(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-') {
            out.push(c);
        } else {
            out.extend(std::iter::repeat_n('_', c.len_utf16()));
        }
    }
    out
}

/// `xmlName`: a name XML takes for a tag.
pub(super) fn xml_name(text: &str) -> String {
    let name = id_part(text);
    if name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_') {
        name
    } else {
        format!("_{name}")
    }
}
