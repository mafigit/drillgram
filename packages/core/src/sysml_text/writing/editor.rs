//! Edits on a SysML v2 text that was read, which leave all else as it was, byte for byte
//! (`packages/model/src/sysml/text/editor.ts`). The editor works on its own copy of the tree: an edit replaces the
//! tokens and nodes of the element it touches. An element is named by its node, which stays the same through any
//! edit: those of the text read keep their numbers, those an edit adds come after them.
//!
//! An edit checks its own text: a part that does not read is refused, and an edit of a header that would leave the
//! element unreadable is undone and refused too. Names that point to an element are not followed.

use std::rc::Rc;

use super::words::{comment, many};
use crate::js::trim;
use crate::sysml::sysml_name;
use crate::sysml_text::cst::{Child, Kind, NodeId, ROOT, Tree};
use crate::sysml_text::document::{Document, category, parse};
use crate::sysml_text::errors;
use crate::sysml_text::parser::{Language, parse_tree};

/// Why an edit was not made.
#[derive(Debug)]
pub(super) enum Stop {
    /// `SysmlEditError`: the element is gone, the text given does not read, there is no place for it.
    Edit(String),
    Unported(&'static str),
}

pub(super) type Edit<T = ()> = Result<T, Stop>;

fn refuse<T>(why: impl Into<String>) -> Edit<T> {
    Err(Stop::Edit(why.into()))
}

/// What does not read, or why the core does not tell.
fn unread(fault: errors::Fault, say: impl FnOnce(&str) -> String) -> Stop {
    match fault {
        errors::Fault::Unported(why) => Stop::Unported(why),
        errors::Fault::Unread(unread) => match unread.message {
            Some(message) => Stop::Edit(say(&message)),
            None => Stop::Unported("an error that names half a character"),
        },
    }
}

/// `reads`.
fn reads(text: &str) -> Edit<bool> {
    match parse_tree(text, Language::Sysml) {
        Ok(_) => Ok(true),
        Err(errors::Fault::Unread(_)) => Ok(false),
        Err(errors::Fault::Unported(why)) => Err(Stop::Unported(why)),
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Role {
    Typing,
    Specialization,
    Redefinition,
}

impl Role {
    fn operator(self) -> &'static str {
        match self {
            Role::Typing => ":",
            Role::Specialization => ":>",
            Role::Redefinition => ":>>",
        }
    }

    fn said(self) -> &'static str {
        match self {
            Role::Typing => "typing",
            Role::Specialization => "specialization",
            Role::Redefinition => "redefinition",
        }
    }

    /// The node it is written as on an element of a kind: a usage's specialization is its subsetting.
    fn kind(self, is_definition: bool) -> &'static str {
        match self {
            Role::Typing => "Typing",
            Role::Specialization if is_definition => "Specialization",
            Role::Specialization => "Subsetting",
            Role::Redefinition => "Redefinition",
        }
    }
}

/// Where a member goes.
#[derive(Clone, Copy, Default)]
pub(super) struct Place {
    /// Before this member of the same owner; at the end without it.
    pub before: Option<NodeId>,
    /// Indented as this member of the same owner, not as the one it goes before.
    pub indent_as: Option<NodeId>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum ActionPart {
    Payload,
    Via,
    To,
}

#[derive(Clone)]
enum Part {
    Token(Kind, Rc<str>),
    Node(NodeId),
}

#[derive(Clone)]
struct Node {
    kind: &'static str,
    children: Vec<Part>,
    is_element: bool,
    parent: Option<NodeId>,
}

fn token(kind: Kind, text: &str) -> Part {
    Part::Token(kind, text.into())
}

fn ws(text: &str) -> Part {
    token(Kind::Whitespace, text)
}

fn keyword(text: &str) -> Part {
    token(Kind::Keyword, text)
}

fn symbol(text: &str) -> Part {
    token(Kind::Symbol, text)
}

impl Part {
    fn node(&self) -> Option<NodeId> {
        match self {
            Part::Node(id) => Some(*id),
            Part::Token(..) => None,
        }
    }

    fn token(&self) -> Option<(Kind, &str)> {
        match self {
            Part::Token(kind, text) => Some((*kind, text)),
            Part::Node(_) => None,
        }
    }

    fn is_trivia(&self) -> bool {
        self.token().is_some_and(|(kind, _)| kind.is_trivia())
    }

    fn is(&self, kind: Kind, text: &str) -> bool {
        self.token() == Some((kind, text))
    }

    /// A token of a text, whatever it is.
    fn says(&self, text: &str) -> bool {
        self.token().is_some_and(|(_, said)| said == text)
    }

    /// A note to the end of its line.
    fn is_line_note(&self) -> bool {
        self.token()
            .is_some_and(|(kind, text)| kind == Kind::Note && !text.starts_with("//*"))
    }
}

/// The text of white space; none for any other.
fn space(part: Option<&Part>) -> Option<&str> {
    let (kind, text) = part?.token()?;
    (kind == Kind::Whitespace).then_some(text)
}

/// Where each line of a text ends: the bytes of its break.
fn breaks_of(text: &str) -> Vec<(usize, usize)> {
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(at) = text[from..].find(['\r', '\n']) {
        let at = from + at;
        from = at + if text[at..].starts_with("\r\n") { 2 } else { 1 };
        found.push((at, from));
    }
    found
}

fn breaks(text: &str) -> usize {
    breaks_of(text).len()
}

fn last_break_end(text: &str) -> usize {
    breaks_of(text).last().map_or(0, |(_, end)| *end)
}

fn first_break_end(text: &str) -> usize {
    breaks_of(text).first().map_or(0, |(_, end)| *end)
}

/// The part before a child of `children`, `back` places before it.
fn before(children: &[Part], at: usize, back: usize) -> Option<&Part> {
    children.get(at.checked_sub(back)?)
}

/// Where each part of a header goes, in the order SysML v2 writes them: `part name : T[n] :> s :>> r = v { … }`.
fn rank(kind: &str) -> Option<u8> {
    Some(match kind {
        "Identification" => 0,
        "Typing" => 1,
        "Multiplicity" => 2,
        "Specialization" | "Subsetting" => 3,
        "Redefinition" => 4,
        "ReferenceSubsetting" | "CrossSubsetting" => 5,
        "FeatureValue" => 6,
        "Body" => 7,
        _ => return None,
    })
}

/// The keywords before an element's own keyword, in the order SysML v2 writes them.
fn prefix_rank(keyword: &str) -> Option<u8> {
    Some(match keyword {
        "public" | "private" | "protected" => 0,
        "then" | "variant" | "return" | "subject" | "actor" | "stakeholder" | "objective"
        | "require" | "assume" | "frame" | "verify" | "render" | "entry" | "do" | "exit"
        | "member" => 1,
        "in" | "out" | "inout" => 2,
        "derived" => 3,
        "abstract" | "variation" => 4,
        "constant" | "const" => 5,
        "end" => 6,
        "ref" | "composite" | "portion" | "var" => 7,
        "individual" | "snapshot" | "timeslice" => 8,
        "standard" | "library" => 9,
        _ => return None,
    })
}

fn is_definition(kind: &str) -> bool {
    kind.ends_with("Definition") || kind == "Package"
}

fn is_chain(kind: &str) -> bool {
    kind == "FeatureChainExpression"
}

/// For each node of a tree, the byte of its first token that is no trivia, counting the tokens as printed; none for
/// one that has none. `children` gives those of a node: a node, or how long a token is and whether it is trivia.
fn first_offsets(
    count: usize,
    children: impl Fn(NodeId) -> Vec<Result<NodeId, (usize, bool)>>,
) -> Vec<Option<usize>> {
    let mut offsets = vec![None; count];
    let mut offset = 0;
    let mut open = vec![ROOT];
    // The nodes entered, each with what is left of it, the next at the end.
    let mut entered = vec![(ROOT, reversed(children(ROOT)))];
    while let Some((node, left)) = entered.last_mut() {
        match left.pop() {
            None => {
                let node = *node;
                open.retain(|one| *one != node);
                entered.pop();
            }
            Some(Ok(child)) => {
                open.push(child);
                entered.push((child, reversed(children(child))));
            }
            Some(Err((length, is_trivia))) => {
                if !is_trivia {
                    for waiting in open.drain(..) {
                        offsets[waiting] = Some(offset);
                    }
                }
                offset += length;
            }
        }
    }
    offsets
}

fn reversed<T>(mut list: Vec<T>) -> Vec<T> {
    list.reverse();
    list
}

/// `firstTokenOffsets` of a text read.
pub(super) fn first_token_offsets(tree: &Tree) -> Vec<Option<usize>> {
    first_offsets(tree.nodes.len(), |id| {
        let children = tree.node(id).children.iter();
        children
            .map(|child| match child {
                Child::Node(id) => Ok(*id),
                Child::Token(at) => {
                    let token = tree.token(*at);
                    Err((token.end - token.start, token.kind.is_trivia()))
                }
            })
            .collect()
    })
}

/// `SysmlTextEditor`.
pub(super) struct Editor {
    nodes: Vec<Node>,
    /// The line end of the text: its first, or `\n`.
    eol: &'static str,
}

impl Editor {
    pub fn of(document: &Document) -> Editor {
        let text = &document.tree.text;
        let eol = match breaks_of(text).first() {
            Some((at, end)) if end - at == 2 => "\r\n",
            Some((at, _)) if text[*at..].starts_with('\r') => "\r",
            _ => "\n",
        };
        let mut editor = Editor {
            nodes: Vec::new(),
            eol,
        };
        editor.graft(&document.tree);
        editor
    }

    /// Takes a tree among the nodes: its root's number.
    fn graft(&mut self, tree: &Tree) -> NodeId {
        let base = self.nodes.len();
        self.nodes.extend(tree.nodes.iter().map(|node| {
            Node {
                kind: node.kind,
                is_element: node.element,
                parent: None,
                children: node
                    .children
                    .iter()
                    .map(|child| match child {
                        Child::Node(id) => Part::Node(base + id),
                        Child::Token(at) => token(tree.token(*at).kind, tree.token_text(*at)),
                    })
                    .collect(),
            }
        }));
        for id in base..self.nodes.len() {
            self.adopt(id);
        }
        base + ROOT
    }

    /// Says of the parts of a node that they are its.
    fn adopt(&mut self, id: NodeId) {
        let children: Vec<NodeId> = self.children(id).iter().filter_map(Part::node).collect();
        for child in children {
            self.nodes[child].parent = Some(id);
        }
    }

    fn children(&self, id: NodeId) -> &[Part] {
        &self.nodes[id].children
    }

    pub fn kind(&self, id: NodeId) -> &'static str {
        self.nodes[id].kind
    }

    /// The text of a node, from its tokens.
    fn print_node(&self, id: NodeId) -> String {
        let mut out = String::new();
        let mut left: Vec<&Part> = self.children(id).iter().rev().collect();
        while let Some(part) = left.pop() {
            match part {
                Part::Token(_, text) => out.push_str(text),
                Part::Node(id) => left.extend(self.children(*id).iter().rev()),
            }
        }
        out
    }

    fn print_part(&self, part: &Part) -> String {
        match part {
            Part::Token(_, text) => text.to_string(),
            Part::Node(id) => self.print_node(*id),
        }
    }

    /// The text with every edit so far.
    pub fn print(&self) -> String {
        self.print_node(ROOT)
    }

    /// The text with every edit so far, read again; none if the edits left it unreadable.
    pub fn document(&self) -> Edit<Option<Rc<Document>>> {
        match parse(&self.print(), Language::Sysml) {
            Ok(document) => Ok(Some(document)),
            Err(errors::Fault::Unread(_)) => Ok(None),
            Err(errors::Fault::Unported(why)) => Err(Stop::Unported(why)),
        }
    }

    /// Where an element is in `print()`.
    pub fn span(&self, target: NodeId) -> Edit<(usize, usize)> {
        let node = self.node(target)?;
        let mut start = 0;
        let mut at = node;
        while let Some(parent) = self.nodes[at].parent {
            let siblings = self.children(parent).iter();
            let before = siblings.take_while(|part| part.node() != Some(at));
            start += before
                .map(|part| self.print_part(part).len())
                .sum::<usize>();
            at = parent;
        }
        Ok((start, start + self.print_node(node).len()))
    }

    /// Its members as they are now, in order; none given: those at the top of the text.
    pub fn members(&self, owner: Option<NodeId>) -> Edit<Vec<NodeId>> {
        let container = match owner {
            None => Some(ROOT),
            Some(owner) => self.body_of(self.node(owner)?),
        };
        Ok(container.map_or_else(Vec::new, |id| self.elements(id)))
    }

    fn elements(&self, id: NodeId) -> Vec<NodeId> {
        let nodes = self.children(id).iter().filter_map(Part::node);
        nodes.filter(|id| self.nodes[*id].is_element).collect()
    }

    // ---- The tree

    /// A node that must still be in the text.
    fn node(&self, target: NodeId) -> Edit<NodeId> {
        let mut at = target;
        while at != ROOT {
            let parent = self.nodes[at].parent;
            let Some(parent) = parent.filter(|parent| self.index(*parent, at).is_some()) else {
                return refuse(
                    "The element is not in the text: it was taken out, or it belongs to another text.",
                );
            };
            at = parent;
        }
        Ok(target)
    }

    /// The node of a definition or a usage: only they have a header.
    fn declaration(&self, target: NodeId, what: &str) -> Edit<NodeId> {
        let node = self.node(target)?;
        let kind = self.kind(node);
        match category(kind) {
            "definition" | "usage" => Ok(node),
            _ => refuse(format!("This {kind} has no {what}.")),
        }
    }

    fn index(&self, parent: NodeId, child: NodeId) -> Option<usize> {
        let mut children = self.children(parent).iter();
        children.position(|part| part.node() == Some(child))
    }

    /// Where a child stands in its parent.
    fn place_of(&self, child: NodeId) -> (NodeId, usize) {
        let parent = self.nodes[child].parent.unwrap_or(ROOT);
        (parent, self.index(parent, child).unwrap_or(0))
    }

    /// The first part of a node that is a node of one of these kinds.
    fn part_of(&self, id: NodeId, kinds: &[&str]) -> Option<NodeId> {
        let mut nodes = self.children(id).iter().filter_map(Part::node);
        nodes.find(|id| kinds.contains(&self.kind(*id)))
    }

    fn splice(&mut self, parent: NodeId, at: usize, count: usize, parts: Vec<Part>) {
        for id in parts.iter().filter_map(Part::node) {
            self.nodes[id].parent = Some(parent);
        }
        self.nodes[parent].children.splice(at..at + count, parts);
    }

    fn insert(&mut self, parent: NodeId, at: usize, parts: Vec<Part>) {
        self.splice(parent, at, 0, parts);
    }

    fn replace(&mut self, old: NodeId, fresh: NodeId) {
        let (parent, at) = self.place_of(old);
        self.splice(parent, at, 1, vec![Part::Node(fresh)]);
    }

    /// `bodyOf`: its last part of kind `Body`.
    fn body_of(&self, id: NodeId) -> Option<NodeId> {
        let mut children = self.children(id).iter().rev();
        let last = children.find(|part| !part.is_trivia())?.node()?;
        (self.kind(last) == "Body").then_some(last)
    }

    /// The first node of a kind inside a node, depth first.
    fn find_node(&self, id: NodeId, kind: &str) -> Option<NodeId> {
        let inside = |id: NodeId| self.children(id).iter().rev().filter_map(Part::node);
        let mut left: Vec<NodeId> = inside(id).collect();
        while let Some(at) = left.pop() {
            if self.kind(at) == kind {
                return Some(at);
            }
            left.extend(inside(at));
        }
        None
    }

    /// The node of a kind in a snippet of text, which the editor writes; refused where the caller's part of it does
    /// not read.
    fn fragment(&mut self, snippet: &str, kind: &str, what: &str) -> Edit<NodeId> {
        let tree = parse_tree(snippet, Language::Sysml)
            .map_err(|fault| unread(fault, |why| format!("{what} does not read: {why}")))?;
        let root = self.graft(&tree);
        match self.find_node(root, kind) {
            Some(found) => Ok(found),
            None => refuse(format!("{what} does not read as one.")),
        }
    }

    /// Makes an edit of an element's header, and undoes it if the element no longer reads.
    fn guard(&mut self, node: NodeId, edit: impl FnOnce(&mut Editor) -> Edit) -> Edit {
        let before = self.nodes[node].children.clone();
        let text = self.print_node(node);
        edit(self)?;
        let after = self.print_node(node);
        if after == text || !reads(&text)? || reads(&after)? {
            return Ok(());
        }
        self.nodes[node].children = before;
        refuse(format!(
            "The edit would leave the element unreadable: {after}"
        ))
    }

    /// Where the last part that is no trivia stands before a place, one further: 0 for none.
    fn after_significant(&self, id: NodeId, before: usize) -> usize {
        let mut children = self.children(id)[..before].iter();
        children
            .rposition(|part| !part.is_trivia())
            .map_or(0, |at| at + 1)
    }

    // ---- Headers

    /// Puts a part of a header where SysML v2 writes it, after what comes before it.
    fn insert_part(&mut self, node: NodeId, fragment: NodeId, space: &str) {
        let wanted = rank(self.kind(fragment));
        let mut head = self.part_of(node, &["Identification"]).is_none();
        let mut next = self.children(node).len();
        for (at, part) in self.children(node).iter().enumerate() {
            let Some(mut rank) = part.node().and_then(|id| rank(self.kind(id))) else {
                continue;
            };
            // Without a name, the first relationship is where the header starts: `:>> mass : Real`.
            if head && (1..=5).contains(&rank) {
                rank = 0;
                head = false;
            }
            if Some(rank) > wanted {
                next = at;
                break;
            }
        }
        let at = self.after_significant(node, next);
        let mut parts = vec![Part::Node(fragment)];
        if !space.is_empty() {
            parts.insert(0, ws(space));
        }
        self.insert(node, at, parts);
    }

    /// Takes a part of a header out, with the white space before it.
    fn remove_part(&mut self, part: NodeId) {
        let (parent, at) = self.place_of(part);
        let spaced = usize::from(space(before(self.children(parent), at, 1)).is_some());
        self.splice(parent, at - spaced, 1 + spaced, Vec::new());
    }

    /// Where a header's name goes: after what comes before its first part.
    fn insert_name(&mut self, node: NodeId, fragment: NodeId) {
        let mut children = self.children(node).iter();
        let next =
            children.position(|part| part.node().is_some_and(|id| rank(self.kind(id)).is_some()));
        let at = self.after_significant(node, next.unwrap_or(self.children(node).len()));
        let parts = if at == 0 {
            [Part::Node(fragment), ws(" ")]
        } else {
            [ws(" "), Part::Node(fragment)]
        };
        self.insert(node, at, parts.into());
    }

    fn has_keyword(&self, node: NodeId, text: &str) -> bool {
        let mut children = self.children(node).iter();
        children.any(|part| part.is(Kind::Keyword, text))
    }

    /// Gives an element a new name, or a name where it had none.
    pub fn rename(&mut self, target: NodeId, name: &str) -> Edit {
        let node = self.node(target)?;
        let written = sysml_name(name);
        if let Some(identification) = self.part_of(node, &["Identification"]) {
            let mut short = false;
            let named = self.children(identification).iter().position(|part| {
                let Some((kind, text)) = part.token().filter(|(kind, _)| !kind.is_trivia()) else {
                    return false;
                };
                match text {
                    "<" => short = true,
                    ">" => short = false,
                    _ => {}
                }
                kind == Kind::Name && !short
            });
            let name = token(Kind::Name, &written);
            if let Some(at) = named {
                self.nodes[identification].children[at] = name;
                return Ok(());
            }
            // Only a short name, `<'id'>`: the name follows it.
            return self.guard(node, |editor| {
                editor.nodes[identification]
                    .children
                    .extend([ws(" "), name]);
                Ok(())
            });
        }
        self.declaration(target, "place for a name")?;
        let what = format!("'{name}' as a name");
        let fragment = self.fragment(&format!("part {written};"), "Identification", &what)?;
        let declared = self.has_keyword(node, "action");
        // A send or an accept, `send x;`, takes its name after `action`: `action s send x;`.
        if matches!(self.kind(node), "SendActionUsage" | "AcceptActionUsage") && !declared {
            return self.guard(node, |editor| {
                let mut children = editor.children(node).iter();
                let at = children.position(|part| match part.node() {
                    Some(id) => editor.kind(id) == "Trigger",
                    None => part.is(Kind::Keyword, "send"),
                });
                // `splice(-1, 0, …)`: before the last part.
                let at = at.unwrap_or(editor.children(node).len().saturating_sub(1));
                let parts = [keyword("action"), ws(" "), Part::Node(fragment), ws(" ")];
                editor.insert(node, at, parts.into());
                Ok(())
            });
        }
        // A perform of an action, `perform steer;`, becomes one of its own name: `perform action p ::> steer;`.
        let subsetting = self.part_of(node, &["ReferenceSubsetting"]);
        if let Some(subsetting) =
            subsetting.filter(|_| self.kind(node) == "PerformActionUsage" && !declared)
        {
            return self.guard(node, |editor| {
                editor.insert(subsetting, 0, vec![symbol("::>"), ws(" ")]);
                let at = editor.index(node, subsetting).unwrap_or(0);
                let parts = [keyword("action"), ws(" "), Part::Node(fragment), ws(" ")];
                editor.insert(node, at, parts.into());
                Ok(())
            });
        }
        self.guard(node, |editor| {
            editor.insert_name(node, fragment);
            Ok(())
        })
    }

    /// Gives an element a short name, `<V1>` before its name, quoted as needed and as the one before it was; none
    /// takes it out.
    pub fn set_short_name(&mut self, target: NodeId, short_name: Option<&str>) -> Edit {
        let node = self.node(target)?;
        let identification = self.part_of(node, &["Identification"]);
        let children = identification.map_or(&[][..], |id| self.children(id));
        let open = children.iter().position(|part| part.says("<"));
        let close = children.iter().position(|part| part.says(">"));
        let old = open.zip(close).and_then(|(open, close)| {
            let mut tokens = children[open + 1..close].iter().filter_map(Part::token);
            tokens.find(|(kind, _)| *kind == Kind::Name)
        });
        let old = old.map(|(_, text)| text.to_string());
        let written = short_name.map(|short| {
            let plain = sysml_name(short);
            let was_quoted = old.as_ref().is_some_and(|old| old.starts_with('\''));
            if was_quoted && !plain.starts_with('\'') {
                format!("'{short}'")
            } else {
                plain
            }
        });
        if written.is_some() && old == written {
            return Ok(());
        }
        let fresh = |editor: &mut Editor, written: &str| {
            let what = format!("'{}' as a short name", short_name.unwrap_or_default());
            editor.fragment(&format!("part <{written}>;"), "Identification", &what)
        };
        let Some(identification) = identification else {
            let Some(written) = written else {
                return Ok(());
            };
            self.declaration(target, "place for a short name")?;
            let fragment = fresh(self, &written)?;
            return self.guard(node, |editor| {
                editor.insert_name(node, fragment);
                Ok(())
            });
        };
        self.guard(node, |editor| {
            if let Some((open, close)) = open.zip(close) {
                if let Some(written) = written {
                    let fresh = fresh(editor, &written)?;
                    let parts = editor.children(fresh).to_vec();
                    editor.splice(identification, open, close - open + 1, parts);
                    return Ok(());
                }
                // The short name goes, and the space between it and the name.
                let spaced = space(editor.children(identification).get(close + 1)).is_some();
                let end = close + usize::from(spaced);
                editor.splice(identification, open, end - open + 1, Vec::new());
                return Ok(());
            }
            if let Some(written) = written {
                let fresh = fresh(editor, &written)?;
                let mut parts = editor.children(fresh).to_vec();
                parts.push(ws(" "));
                editor.insert(identification, 0, parts);
            }
            Ok(())
        })
    }

    fn name_fragment(&mut self, names: &[String], is_global: bool) -> Edit<NodeId> {
        let names: Vec<String> = names.iter().map(|name| sysml_name(name)).collect();
        let written = format!("{}{}", if is_global { "$::" } else { "" }, names.join("::"));
        self.fragment(
            &format!("part x : {written};"),
            "QualifiedName",
            &format!("{written} as a name"),
        )
    }

    /// Writes the first step of a reference anew, from the top of the text with `is_global`: what follows it in a
    /// chain stays.
    pub fn set_reference_start(
        &mut self,
        reference: NodeId,
        names: &[String],
        is_global: bool,
    ) -> Edit {
        let node = self.node(reference)?;
        let is_name = self.kind(node) == "QualifiedName";
        let first = match is_name {
            true => Some(node),
            false => self.find_node(node, "QualifiedName"),
        };
        let Some(first) = first else {
            return refuse("The reference has no name.");
        };
        let fresh = self.name_fragment(names, is_global)?;
        if is_name {
            self.nodes[node].children = self.children(fresh).to_vec();
            self.adopt(node);
        } else {
            self.replace(first, fresh);
        }
        Ok(())
    }

    /// Writes a reference of one name anew, as a node of its own: the name it had is gone, so that the names kept
    /// (`keep_names_found`) do not write back what it found before.
    pub fn replace_reference(&mut self, reference: NodeId, names: &[String]) -> Edit {
        let node = self.node(reference)?;
        if self.kind(node) != "QualifiedName" {
            return refuse("The reference is no name of its own.");
        }
        let fresh = self.name_fragment(names, false)?;
        self.replace(node, fresh);
        Ok(())
    }

    /// The parts of a node that are nodes, by their places.
    fn steps_at(&self, node: NodeId) -> Vec<usize> {
        let children = self.children(node).iter().enumerate();
        children
            .filter(|(_, part)| part.node().is_some())
            .map(|(at, _)| at)
            .collect()
    }

    fn first_node(&self, node: NodeId) -> Option<NodeId> {
        self.children(node).iter().find_map(Part::node)
    }

    /// The chains of an expression `a.b.c`, which is `(a.b).c`, by how many steps each has: that of one step first.
    fn chains(&self, node: NodeId) -> Vec<Option<NodeId>> {
        let mut chains = vec![Some(node)];
        let mut at = Some(node);
        while let Some(chain) = at.filter(|at| is_chain(self.kind(*at))) {
            at = self.first_node(chain);
            chains.push(at);
        }
        reversed(chains)
    }

    /// Writes the steps of a feature chain up to the one at `up_to` anew as one name: what follows that step stays.
    pub fn set_reference_steps(
        &mut self,
        reference: NodeId,
        up_to: usize,
        names: &[String],
        is_global: bool,
    ) -> Edit {
        if up_to == 0 {
            return self.set_reference_start(reference, names, is_global);
        }
        let node = self.node(reference)?;
        let fresh = self.name_fragment(names, is_global)?;
        let no_step = || refuse(format!("The reference has no step {}.", up_to + 1));
        if self.kind(node) == "FeatureChain" {
            let steps = self.steps_at(node);
            let Some(&last) = steps.get(up_to) else {
                return no_step();
            };
            self.splice(node, steps[0], last - steps[0] + 1, vec![Part::Node(fresh)]);
            return Ok(());
        }
        let chain = self.chains(node).get(up_to).copied().flatten();
        let Some(steps) = chain.filter(|_| is_chain(self.kind(node))) else {
            return no_step();
        };
        self.replace(steps, fresh);
        Ok(())
    }

    /// `expressionSteps`: the steps of a feature chain written as an expression.
    fn expression_steps(&self, node: NodeId) -> Vec<NodeId> {
        let mut steps = Vec::new();
        let mut at = Some(node);
        while let Some(node) = at {
            let parts: Vec<NodeId> = self.children(node).iter().filter_map(Part::node).collect();
            at = match self.kind(node) {
                "QualifiedName" => {
                    steps.push(node);
                    None
                }
                "FeatureReferenceExpression" => parts.first().copied(),
                kind if is_chain(kind) && parts.len() == 2 => {
                    steps.push(parts[1]);
                    Some(parts[0])
                }
                _ => None,
            };
        }
        reversed(steps)
    }

    /// Writes one step of a feature chain after its first anew as several: what comes before and after it stays.
    pub fn set_reference_step(&mut self, reference: NodeId, step: usize, names: &[String]) -> Edit {
        let node = self.node(reference)?;
        let fresh = if names.len() == 1 {
            self.name_fragment(names, false)?
        } else {
            let names: Vec<String> = names.iter().map(|name| sysml_name(name)).collect();
            let written = names.join(".");
            self.fragment(
                &format!("part x :> {written};"),
                "FeatureChain",
                &format!("{written} as a chain"),
            )?
        };
        let is_feature_chain = self.kind(node) == "FeatureChain";
        let steps = match self.kind(node) {
            "FeatureChain" => self.children(node).iter().filter_map(Part::node).collect(),
            kind if is_chain(kind) => self.expression_steps(node),
            _ => vec![node],
        };
        let Some(&old) = steps.get(step).filter(|_| step > 0) else {
            return refuse(format!(
                "The reference has no step {} after its first.",
                step + 1
            ));
        };
        if is_feature_chain && self.kind(fresh) == "FeatureChain" {
            // The steps of a chain are its own parts: `car`, `.`, `powertrain`, `.`, `engine`.
            let (_, at) = self.place_of(old);
            let parts = self.children(fresh).to_vec();
            self.splice(node, at, 1, parts);
            return Ok(());
        }
        self.replace(old, fresh);
        Ok(())
    }

    /// Keeps the first `count` steps of a feature chain, one at least, and takes the rest out.
    pub fn set_reference_length(&mut self, reference: NodeId, count: usize) -> Edit {
        let node = self.node(reference)?;
        if count < 1 {
            return refuse("A chain keeps one step at least.");
        }
        let no_step = || refuse(format!("The reference has no step {count}."));
        if self.kind(node) == "FeatureChain" {
            let Some(&last) = self.steps_at(node).get(count - 1) else {
                return no_step();
            };
            self.nodes[node].children.truncate(last + 1);
            return Ok(());
        }
        let chains = self.chains(node);
        if !is_chain(self.kind(node)) || count > chains.len() {
            return no_step();
        }
        if let Some(kept) = chains[count - 1].filter(|kept| *kept != node) {
            self.replace(node, kept);
        }
        Ok(())
    }

    /// The names an element's header gives for a role, in their order.
    pub fn reference_nodes(&self, target: NodeId, role: Role) -> Edit<Vec<NodeId>> {
        let node = self.declaration(target, &format!("{} to read", role.said()))?;
        let kind = role.kind(is_definition(self.kind(node)));
        let mut found = Vec::new();
        let mut left = reversed(self.parts_of(node, kind));
        while let Some(at) = left.pop() {
            match self.kind(at) {
                "QualifiedName" | "FeatureChain" => found.push(at),
                _ => left.extend(self.children(at).iter().filter_map(Part::node).rev()),
            }
        }
        Ok(found)
    }

    fn parts_of(&self, node: NodeId, kind: &str) -> Vec<NodeId> {
        let nodes = self.children(node).iter().filter_map(Part::node);
        nodes.filter(|id| self.kind(*id) == kind).collect()
    }

    /// Where each node is now in `print()`: the byte of its first token that is no trivia; none for one that has
    /// none or was taken out.
    pub fn located(&self) -> Vec<Option<usize>> {
        first_offsets(self.nodes.len(), |id| {
            let children = self.children(id).iter();
            children
                .map(|part| match part {
                    Part::Node(id) => Ok(*id),
                    Part::Token(kind, text) => Err((text.len(), kind.is_trivia())),
                })
                .collect()
        })
    }

    /// Writes one name of a reference anew: the name at `index`, counted over all of its steps.
    pub fn rename_in_reference(&mut self, reference: NodeId, index: usize, name: &str) -> Edit {
        let node = self.node(reference)?;
        let mut count = 0;
        let mut left: Vec<(NodeId, usize)> = vec![(node, 0)];
        while let Some((id, at)) = left.pop() {
            let Some(part) = self.children(id).get(at) else {
                continue;
            };
            left.push((id, at + 1));
            match part {
                Part::Node(inner) => left.push((*inner, 0)),
                Part::Token(Kind::Name, _) => {
                    if count == index {
                        self.nodes[id].children[at] = token(Kind::Name, &sysml_name(name));
                        return Ok(());
                    }
                    count += 1;
                }
                Part::Token(..) => {}
            }
        }
        refuse(format!("The reference has no name {}.", index + 1))
    }

    /// The names of a relationship part as written: `A`, `~P`, `a.b`.
    fn reference_texts(&self, part: NodeId) -> Vec<String> {
        let nodes = self.children(part).iter().filter_map(Part::node);
        nodes
            .map(|id| trim(&self.print_node(id)).to_string())
            .collect()
    }

    /// Puts the names of a fresh part into one that is there, which keeps the way it was written (`defined by`).
    fn say_names(&mut self, existing: NodeId, fresh: NodeId) {
        let first = |editor: &Editor, id: NodeId| editor.steps_at(id).first().copied();
        let (keep, from) = (first(self, existing), first(self, fresh));
        // `splice(-1, …)` and `slice(-1)`: its last part, where none is a node.
        let last = |editor: &Editor, id: NodeId| editor.children(id).len().saturating_sub(1);
        let keep = keep.unwrap_or_else(|| last(self, existing));
        let from = from.unwrap_or_else(|| last(self, fresh));
        let parts = self.children(fresh)[from..].to_vec();
        self.nodes[existing].children.truncate(keep);
        self.nodes[existing].children.extend(parts);
        self.adopt(existing);
    }

    /// Sets the names an element is typed by, specializes (a usage's subsetting) or redefines, as written; none
    /// take them out.
    pub fn set_references(&mut self, target: NodeId, role: Role, names: &[String]) -> Edit {
        let node = self.declaration(target, &format!("{} to set", role.said()))?;
        let definition = is_definition(self.kind(node));
        let kind = role.kind(definition);
        let existing = self.parts_of(node, kind);
        let current: Vec<String> = existing
            .iter()
            .flat_map(|part| self.reference_texts(*part))
            .collect();
        if current == names {
            return Ok(());
        }
        self.guard(node, |editor| {
            if names.is_empty() {
                for part in existing {
                    editor.remove_part(part);
                }
                return Ok(());
            }
            let named = names.join(", ");
            let element = if definition { "part def" } else { "part" };
            let snippet = format!("{element} x {} {named};", role.operator());
            let fragment = editor.fragment(&snippet, kind, &format!("{named} as names"))?;
            let Some((&first, rest)) = existing.split_first() else {
                editor.insert_part(node, fragment, " ");
                return Ok(());
            };
            editor.say_names(first, fragment);
            for part in rest {
                editor.remove_part(*part);
            }
            Ok(())
        })
    }

    /// Sets the multiplicity, `[0..*]` or `0..*`, as written; none takes it out.
    pub fn set_multiplicity(&mut self, target: NodeId, multiplicity: Option<&str>) -> Edit {
        let node = self.declaration(target, "multiplicity")?;
        let existing = self.part_of(node, &["Multiplicity"]);
        self.guard(node, |editor| {
            let Some(multiplicity) = multiplicity else {
                if let Some(existing) = existing {
                    editor.remove_part(existing);
                }
                return Ok(());
            };
            let written = many(multiplicity);
            let what = format!("{written} as a multiplicity");
            let fragment = editor.fragment(&format!("part x{written};"), "Multiplicity", &what)?;
            match existing {
                Some(existing) => editor.replace(existing, fragment),
                None => editor.insert_part(node, fragment, ""),
            }
            Ok(())
        })
    }

    pub fn set_abstract(&mut self, target: NodeId, is_abstract: bool) -> Edit {
        self.set_prefix(target, &["abstract"], is_abstract.then_some("abstract"))
    }

    /// Writes `in`, `out` or `inout` before the element's keyword, or takes it out.
    pub fn set_direction(&mut self, target: NodeId, direction: Option<&str>) -> Edit {
        self.set_prefix(target, &["in", "out", "inout"], direction)
    }

    /// Writes `then` before the element's keyword, or takes it out.
    pub fn set_then(&mut self, target: NodeId, is_then: bool) -> Edit {
        self.set_prefix(target, &["then"], is_then.then_some("then"))
    }

    fn set_prefix(&mut self, target: NodeId, group: &[&str], value: Option<&str>) -> Edit {
        let node = self.declaration(target, &format!("'{}'", group.join("', '")))?;
        let prefix = |part: &Part| match part.token() {
            Some((Kind::Keyword, text)) => prefix_rank(text),
            _ => None,
        };
        let children = self.children(node);
        let is_before = |part: &Part| part.is_trivia() || prefix(part).is_some();
        let end = children.iter().take_while(|part| is_before(part)).count();
        let is_ours = |part: &Part| {
            part.token()
                .is_some_and(|(kind, text)| kind == Kind::Keyword && group.contains(&text))
        };
        let found = children[..end].iter().rposition(is_ours);
        if let Some(found) = found
            && children[found].token().map(|(_, text)| text) == value
        {
            return Ok(());
        }
        self.guard(node, |editor| {
            match (found, value) {
                (Some(found), Some(value)) => editor.nodes[node].children[found] = keyword(value),
                (Some(found), None) => {
                    let spaced = space(editor.children(node).get(found + 1)).is_some();
                    editor.splice(node, found, 1 + usize::from(spaced), Vec::new());
                }
                (None, None) => {}
                (None, Some(value)) => {
                    let wanted = prefix_rank(value);
                    let mut children = editor.children(node)[..end].iter();
                    let at = children
                        .position(|part| prefix(part).is_some_and(|rank| Some(rank) > wanted));
                    // Before the element's own keyword: past the trivia before it, which the element does not have.
                    editor.insert(node, at.unwrap_or(end), vec![keyword(value), ws(" ")]);
                }
            }
            Ok(())
        })
    }

    /// Sets the text of its first `doc` comment, which becomes its first member if it had none; none takes it out.
    pub fn set_doc(&mut self, target: NodeId, doc: Option<&str>) -> Edit {
        let node = self.node(target)?;
        let members = self
            .body_of(node)
            .map_or_else(Vec::new, |body| self.elements(body));
        let existing = members
            .iter()
            .copied()
            .find(|id| self.kind(*id) == "Documentation");
        let Some(doc) = doc else {
            return existing.map_or(Ok(()), |existing| self.remove_member(existing));
        };
        let written = comment(doc).join("\n");
        let Some(existing) = existing else {
            let place = Place {
                before: members.first().copied(),
                indent_as: None,
            };
            return self
                .add_member(Some(target), &format!("doc {written}"), place)
                .map(|_| ());
        };
        let indent = self.line_indent(existing);
        let text = written.replace('\n', &format!("{}{indent}", self.eol));
        let mut children = self.nodes[existing].children.iter_mut();
        let said =
            children.find(|part| part.token().is_some_and(|(kind, _)| kind == Kind::Comment));
        if let Some(said) = said {
            *said = token(Kind::Comment, &text);
        }
        Ok(())
    }

    /// Sets the expression at the end of its body, as written: a constraint's, a calculation's result. None takes it
    /// out. A body of `;` becomes `{ … }`.
    pub fn set_result(&mut self, target: NodeId, expression: Option<&str>) -> Edit {
        let node = self.declaration(target, "result")?;
        let body = self.body_of(node);
        let results = |editor: &Editor, body: NodeId| -> Vec<NodeId> {
            let nodes = editor.children(body).iter().filter_map(Part::node);
            nodes.filter(|id| !editor.nodes[*id].is_element).collect()
        };
        let existing = body.map_or_else(Vec::new, |body| results(self, body));
        if existing.len() > 1 {
            return refuse("Its body holds more than one expression.");
        }
        let old = existing.first().copied();
        self.guard(node, |editor| {
            let Some(expression) = expression else {
                if let Some(old) = old {
                    editor.remove_part(old);
                }
                return Ok(());
            };
            let indent = editor.line_indent(node);
            let eol = editor.eol;
            // Its lines after the first as deep below the line it starts on as they say: that of the one it replaces,
            // else its own.
            let from = old.map_or_else(|| format!("{indent}    "), |old| editor.line_indent(old));
            let lines = member_lines(expression).join(&format!("{eol}{from}"));
            let snippet = format!("constraint def x {{{eol}{indent}    {lines}{eol}{indent}}}");
            let fresh =
                editor.fragment(&snippet, "Body", &format!("{expression} as an expression"))?;
            if let Some(old) = old {
                return match results(editor, fresh).first() {
                    Some(result) => {
                        editor.replace(old, *result);
                        Ok(())
                    }
                    // The reference stops where a text reads as something else than an expression.
                    None => Err(Stop::Unported("a result that reads as no expression")),
                };
            }
            let open = body.filter(|body| editor.children(*body).iter().any(|part| part.says("{")));
            let Some(open) = open else {
                match body {
                    Some(body) => {
                        let (_, at) = editor.place_of(body);
                        editor.replace(body, fresh);
                        if space(before(editor.children(node), at, 1)).is_none() {
                            editor.insert(node, at, vec![ws(" ")]);
                        }
                    }
                    None => {
                        let end = editor.children(node).len();
                        editor.insert(node, end, vec![ws(" "), Part::Node(fresh)]);
                    }
                }
                return Ok(());
            };
            // Before the closing brace, on a line of its own after the last member.
            let close = editor
                .children(open)
                .iter()
                .rposition(|part| part.says("}"));
            let at = editor.after_significant(open, close.unwrap_or(0));
            let is_brace = |part: &&Part| part.says("{") || part.says("}");
            let mut inner: Vec<Part> = editor
                .children(fresh)
                .iter()
                .filter(|part| !is_brace(part))
                .cloned()
                .collect();
            if inner.last().is_some_and(Part::is_trivia) {
                inner.pop();
            }
            editor.insert(open, at, inner);
            Ok(())
        })
    }

    /// Makes a usage a definition (`view v` becomes `view def v`) or the other way round.
    pub fn set_definition(&mut self, target: NodeId, wanted: &'static str) -> Edit {
        let node = self.node(target)?;
        if self.kind(node) == wanted {
            return Ok(());
        }
        let definition = wanted.ends_with("Definition");
        let mut children = self.children(node).iter();
        let at = children.position(|part| {
            part.token()
                .is_some_and(|(kind, text)| kind == Kind::Keyword && prefix_rank(text).is_none())
        });
        let Some(at) = at else {
            let what = if definition {
                "a definition"
            } else {
                "a usage"
            };
            return refuse(format!(
                "No keyword to make {what} of: {}",
                self.print_node(node)
            ));
        };
        self.guard(node, |editor| {
            if definition {
                editor.insert(node, at + 1, vec![ws(" "), keyword("def")]);
            } else {
                let after = &editor.children(node)[at + 1..];
                let trivia = after.iter().take_while(|part| part.is_trivia()).count();
                if after.get(trivia).is_some_and(|part| part.says("def")) {
                    editor.splice(node, at + 1, trivia + 1, Vec::new());
                }
            }
            editor.nodes[node].kind = wanted;
            Ok(())
        })
    }

    /// Writes `parallel` after a state's header, a body made for it where it had none, or takes it out.
    pub fn set_parallel(&mut self, target: NodeId, is_parallel: bool) -> Edit {
        let node = self.declaration(target, "'parallel'")?;
        let body = self.body(node)?;
        let children = self.children(body);
        let at = children.iter().position(|part| !part.is_trivia());
        let found = at.filter(|at| children[*at].says("parallel"));
        if found.is_some() == is_parallel {
            return Ok(());
        }
        self.guard(node, |editor| {
            if let Some(at) = found {
                // `parallel {` loses the space after it; `parallel;` the space before it.
                if space(editor.children(body).get(at + 1)).is_some() {
                    editor.splice(body, at, 2, Vec::new());
                } else {
                    editor.splice(body, at, 1, Vec::new());
                    let (_, at) = editor.place_of(body);
                    if space(before(editor.children(node), at, 1)).is_some() {
                        editor.splice(node, at - 1, 1, Vec::new());
                    }
                }
                return Ok(());
            }
            if editor.children(body).iter().any(|part| part.says("{")) {
                editor.insert(body, 0, vec![keyword("parallel"), ws(" ")]);
                return Ok(());
            }
            // SysML's parallel state has a body: `state s;` becomes `state s parallel { }`.
            let end = editor
                .children(body)
                .iter()
                .position(|part| part.is(Kind::Symbol, ";"));
            let parts = vec![
                keyword("parallel"),
                ws(" "),
                symbol("{"),
                ws(" "),
                symbol("}"),
            ];
            editor.splice(body, end.unwrap_or(0), usize::from(end.is_some()), parts);
            let (_, at) = editor.place_of(body);
            if space(before(editor.children(node), at, 1)).is_none() {
                editor.insert(node, at, vec![ws(" ")]);
            }
            Ok(())
        })
    }

    /// Sets a part of a send or an accept as written: what it sends or accepts, the port after `via`, whom a send
    /// sends to after `to`. None takes it out.
    pub fn set_action_part(
        &mut self,
        target: NodeId,
        part: ActionPart,
        text: Option<&str>,
    ) -> Edit {
        let node = self.node(target)?;
        let said = match part {
            ActionPart::Payload => "payload",
            ActionPart::Via => "via",
            ActionPart::To => "to",
        };
        let send = match self.kind(node) {
            "SendActionUsage" => true,
            "AcceptActionUsage" => false,
            kind => return refuse(format!("This {kind} has no {said}.")),
        };
        if !send && part == ActionPart::To {
            return refuse("An accept has no receiver.");
        }
        // An accept's parts are in its trigger; a send's in its header.
        let container = if send {
            Some(node)
        } else {
            self.part_of(node, &["Trigger"])
        };
        let Some(container) = container else {
            return refuse("This accept has no trigger.");
        };
        let kinds: &[&str] = match part {
            ActionPart::Payload => &["Payload", "TriggerValue"],
            ActionPart::Via => &["Via"],
            ActionPart::To => &["To"],
        };
        let existing = self.part_of(container, kinds);
        self.guard(node, |editor| {
            let Some(text) = text else {
                if let Some(existing) = existing {
                    editor.remove_part(existing);
                }
                return Ok(());
            };
            let word = if send { "send" } else { "accept" };
            let snippet = match part {
                ActionPart::Payload => format!("action x {word} {text};"),
                _ if send => format!("action x send p {said} {text};"),
                _ => format!("action x accept p via {text};"),
            };
            let what = match part {
                ActionPart::Payload => format!("{text} as what it says"),
                _ => format!("{text} as its {said}"),
            };
            let around = if send { "SendActionUsage" } else { "Trigger" };
            let parsed = editor.fragment(&snippet, around, &what)?;
            let Some(fresh) = editor.part_of(parsed, kinds) else {
                return refuse(format!("{what} does not read as one."));
            };
            if let Some(existing) = existing {
                editor.replace(existing, fresh);
                return Ok(());
            }
            // After the parts before it, else after the keyword: `send p via q to r`.
            const ORDER: [&str; 4] = ["Payload", "TriggerValue", "Via", "To"];
            let rank = |kind: &str| ORDER.iter().position(|one| *one == kind);
            let wanted = rank(kinds[0]);
            let children = editor.children(container);
            let is_earlier = |part: &Part| {
                let rank = part.node().and_then(|id| rank(editor.kind(id)));
                rank.is_some_and(|at| Some(at) < wanted)
            };
            let after = children.iter().rposition(is_earlier);
            let after = after.or_else(|| {
                children
                    .iter()
                    .position(|part| part.is(Kind::Keyword, word))
            });
            editor.insert(
                container,
                after.map_or(0, |at| at + 1),
                vec![ws(" "), Part::Node(fresh)],
            );
            Ok(())
        })
    }

    /// Sets the action a perform performs, as written; none takes it out: `perform action;`.
    pub fn set_performed(&mut self, target: NodeId, name: Option<&str>) -> Edit {
        let node = self.node(target)?;
        if self.kind(node) != "PerformActionUsage" {
            return refuse(format!("This {} performs nothing.", self.kind(node)));
        }
        let existing = self.part_of(node, &["ReferenceSubsetting"]);
        let declared = self.has_keyword(node, "action");
        let current = existing.map(|part| self.reference_texts(part).join(", "));
        if name.is_some() && current.as_deref() == name {
            return Ok(());
        }
        self.guard(node, |editor| {
            let Some(name) = name else {
                let Some(existing) = existing else {
                    return Ok(());
                };
                if declared {
                    editor.remove_part(existing);
                } else {
                    let (_, at) = editor.place_of(existing);
                    editor.nodes[node].children[at] = keyword("action");
                }
                return Ok(());
            };
            let what = format!("{name} as a name");
            let fragment =
                editor.fragment(&format!("part x ::> {name};"), "ReferenceSubsetting", &what)?;
            match existing {
                None => editor.insert_part(node, fragment, " "),
                // Keeps the way it was written (`perform x`, `::>`, `references`).
                Some(existing) => editor.say_names(existing, fragment),
            }
            Ok(())
        })
    }

    // ---- Members

    /// A member's text read: its tree's root and its one element.
    fn member(&mut self, text: &str, what: &str) -> Edit<(NodeId, NodeId)> {
        let unified = text.replace("\r\n", "\n").replace('\r', "\n");
        let tree = parse_tree(&unified, Language::Sysml).map_err(|fault| {
            unread(fault, |why| {
                format!("{what} does not read: {why} In: {text}")
            })
        })?;
        let root = self.graft(&tree);
        match self.elements(root)[..] {
            [element] => Ok((root, element)),
            ref all => refuse(format!(
                "A member is one element, not {}: {text}",
                all.len()
            )),
        }
    }

    /// Adds a member, written as SysML v2 text, to an element's body, or at the top of the text for no owner,
    /// indented like its siblings. An owner written with `;` gets a body.
    pub fn add_member(&mut self, owner: Option<NodeId>, text: &str, place: Place) -> Edit<NodeId> {
        let owner = owner.map(|owner| self.node(owner)).transpose()?;
        let container = owner.map_or(Ok(ROOT), |owner| self.body(owner))?;
        let (root, element) = self.member(text, "The member")?;
        let children = self.children(root);
        let is_space = |part: &Part| space(Some(part)).is_some();
        let start = children.iter().take_while(|part| is_space(part)).count();
        let end = children.len()
            - children
                .iter()
                .rev()
                .take_while(|part| is_space(part))
                .count();
        let chunk = children[start..end].to_vec();
        self.insert_chunk(owner, container, chunk, "", place)?;
        Ok(element)
    }

    /// Writes a member anew in its place, as SysML v2 text: the notes and the space around it stay, and it stays the
    /// target it was.
    pub fn replace_member(&mut self, target: NodeId, text: &str) -> Edit {
        let node = self.node(target)?;
        let (_, fresh) = self.member(text, "The member")?;
        // Its lines after the first, a body's, indented from where it stands, in the text's line ends.
        let indent = self.line_indent(node);
        let parts = self.children(fresh).to_vec();
        let parts = self.reindent(parts, "", &indent);
        self.nodes[node].kind = self.kind(fresh);
        self.nodes[node].children = parts;
        self.adopt(node);
        Ok(())
    }

    /// Writes a member's header anew, as the header of a statement written as SysML v2 text: its body stays.
    pub fn replace_header(&mut self, target: NodeId, statement: &str) -> Edit {
        let node = self.node(target)?;
        let unified = statement.replace("\r\n", "\n").replace('\r', "\n");
        let tree = parse_tree(&unified, Language::Sysml).map_err(|fault| {
            unread(fault, |why| {
                format!("The header does not read: {why} In: {statement}")
            })
        })?;
        let root = self.graft(&tree);
        let fresh = self.elements(root).first().copied();
        let fresh_body = fresh.and_then(|fresh| self.body_of(fresh));
        let (Some(fresh), Some(body), Some(fresh_body)) = (fresh, self.body_of(node), fresh_body)
        else {
            return refuse(format!(
                "A header of one statement with a body: {statement}"
            ));
        };
        self.guard(node, |editor| {
            editor.nodes[node].kind = editor.kind(fresh);
            // The space before its body stays as it was; the fresh header's own goes.
            let (_, end) = editor.place_of(fresh_body);
            let mut header =
                editor.children(fresh)[..editor.after_significant(fresh, end)].to_vec();
            let (_, at) = editor.place_of(body);
            header.extend_from_slice(&editor.children(node)[editor.after_significant(node, at)..]);
            editor.nodes[node].children = header;
            editor.adopt(node);
            Ok(())
        })
    }

    /// Takes a member out, with the notes on the lines right above it and after it on its line.
    pub fn remove_member(&mut self, target: NodeId) -> Edit {
        let node = self.node(target)?;
        self.cut(node).map(|_| ())
    }

    /// Moves a member, with its notes, into another owner (none: the top of the text), indented anew.
    pub fn move_member(&mut self, target: NodeId, owner: Option<NodeId>, place: Place) -> Edit {
        let node = self.node(target)?;
        let to = owner.map(|owner| self.node(owner)).transpose()?;
        if std::iter::successors(to, |at| self.nodes[*at].parent).any(|at| at == node) {
            return refuse("A member cannot move into itself.");
        }
        if let Some(before) = place.before
            && self.node(before)? == node
        {
            return refuse("A member cannot move before itself.");
        }
        let from = self.line_indent(node);
        let container = to.map_or(Ok(ROOT), |to| self.body(to))?;
        let chunk = self.cut(node)?;
        self.insert_chunk(to, container, chunk, &from, place)
    }

    /// The body of an element.
    fn body(&self, node: NodeId) -> Edit<NodeId> {
        match self.body_of(node) {
            Some(body) => Ok(body),
            None => refuse(format!(
                "This {} has no body to take members.",
                self.kind(node)
            )),
        }
    }

    /// The text of the line an element starts on, up to the element.
    fn line_before(&self, node: NodeId) -> String {
        let mut pieces: Vec<&str> = Vec::new();
        let mut at = node;
        'text: while let Some(parent) = self.nodes[at].parent {
            let end = self.index(parent, at).unwrap_or(0);
            let mut left: Vec<&Part> = self.children(parent)[..end].iter().collect();
            while let Some(part) = left.pop() {
                match part {
                    Part::Node(id) => left.extend(self.children(*id)),
                    Part::Token(_, text) => {
                        let start = text.rfind(['\n', '\r']).map(|at| at + 1);
                        pieces.push(&text[start.unwrap_or(0)..]);
                        if start.is_some() {
                            break 'text;
                        }
                    }
                }
            }
            at = parent;
        }
        pieces.reverse();
        pieces.concat()
    }

    /// The indentation of the line an element starts on.
    fn line_indent(&self, node: NodeId) -> String {
        let line = self.line_before(node);
        line[..line.len() - line.trim_start_matches([' ', '\t']).len()].to_string()
    }

    fn at_line_start(&self, node: NodeId) -> bool {
        self.line_before(node)
            .chars()
            .all(|c| matches!(c, ' ' | '\t'))
    }

    /// Puts members (with their notes and the white space between them) into a body or the top of the text.
    fn insert_chunk(
        &mut self,
        owner: Option<NodeId>,
        container: NodeId,
        chunk: Vec<Part>,
        from: &str,
        place: Place,
    ) -> Edit {
        let eol = self.eol;
        let next = place.before.map(|before| self.node(before)).transpose()?;
        if next.is_some_and(|before| self.nodes[before].parent != Some(container)) {
            return refuse("The member to go before is not a member of that owner.");
        }
        let result = self.part_of(container, &["ResultExpression"]);
        let like = place.indent_as.map(|like| self.node(like)).transpose()?;
        let last_member = self.elements(container).last().copied();
        let sibling = like.or(next).or(result).or(last_member);
        let owner_indent = owner.map_or_else(String::new, |owner| self.line_indent(owner));
        let unit = if owner_indent.contains('\t') {
            "\t"
        } else {
            "    "
        };
        let indent = match sibling.filter(|sibling| self.at_line_start(*sibling)) {
            Some(sibling) => self.line_indent(sibling),
            None if owner.is_none() => String::new(),
            None => format!("{owner_indent}{unit}"),
        };
        let mut moved = self.reindent(chunk, from, &indent);
        let multiline = moved.iter().any(|part| breaks(&self.print_part(part)) > 0);

        // `part def A;` becomes `part def A {` … `}`.
        let children = self.children(container);
        if let (Some(owner), [only]) = (owner, children)
            && only.is(Kind::Symbol, ";")
        {
            let mut parts = vec![symbol("{"), ws(&format!("{eol}{indent}"))];
            parts.append(&mut moved);
            parts.extend([ws(&format!("{eol}{owner_indent}")), symbol("}")]);
            self.splice(container, 0, 1, parts);
            let at = self.index(owner, container).unwrap_or(0);
            if space(before(self.children(owner), at, 1)).is_none() {
                self.insert(owner, at, vec![ws(" ")]);
            }
            return Ok(());
        }

        if let Some(goes_before) = next.or(result) {
            let start = self.attached_start(container, goes_before);
            let line_start = self.at_line_start(goes_before);
            if like.is_some() && line_start {
                // Its own line indented as `indent_as`; the member after it keeps its own.
                moved.push(ws(&format!("{eol}{}", self.line_indent(goes_before))));
                self.insert(container, start, moved);
                let above = space(before(self.children(container), start, 1));
                if let Some(above) = above.filter(|above| breaks(above) > 0) {
                    let above = ws(&format!("{}{indent}", &above[..last_break_end(above)]));
                    self.nodes[container].children[start - 1] = above;
                }
                return Ok(());
            }
            moved.push(if line_start {
                ws(&format!("{eol}{indent}"))
            } else {
                ws(" ")
            });
            self.insert(container, start, moved);
            return Ok(());
        }

        let close = children.len() - usize::from(container != ROOT);
        let last = children[..close]
            .iter()
            .rposition(|part| space(Some(part)).is_none());
        let Some(last) = last else {
            // An empty text.
            moved.push(ws(eol));
            self.splice(container, 0, close, moved);
            return Ok(());
        };
        let after = space(children.get(last + 1));
        if children[last].is(Kind::Symbol, "{") {
            // An empty body: the member on a line of its own, the `}` on the next.
            let closes = after.is_some_and(|after| breaks(after) > 0);
            let gone = usize::from(after.is_some() && !closes);
            moved.insert(0, ws(&format!("{eol}{indent}")));
            if !closes {
                moved.push(ws(&format!("{eol}{owner_indent}")));
            }
            self.splice(container, last + 1, gone, moved);
            return Ok(());
        }
        let mut separator = format!("{eol}{indent}");
        match &children[last] {
            Part::Node(node) if self.nodes[*node].is_element => {
                let start = self.attached_start(container, *node);
                let above = space(before(children, start, 1)).filter(|above| breaks(above) > 0);
                if !self.at_line_start(*node) && !multiline {
                    separator = " ".into();
                } else if let Some(above) = above {
                    // Its blank lines, not the spaces that end a line: those belong to the line before.
                    separator =
                        format!("{}{indent}", trimmed_lines(&above[..last_break_end(above)]));
                } else if container == ROOT {
                    separator = format!("{eol}{eol}");
                }
            }
            Part::Token(Kind::Note, _) => {
                // A note on a line of its own stays with what it was about: a blank line between.
                let above = space(before(children, last, 1));
                if last == 0 || above.is_some_and(|above| breaks(above) > 0) {
                    separator = format!("{eol}{eol}{indent}");
                }
            }
            _ => {}
        }
        moved.insert(0, ws(&separator));
        self.insert(container, last + 1, moved);
        Ok(())
    }

    /// Where a member starts with the notes and bare comments on the lines right above it.
    fn attached_start(&self, container: NodeId, node: NodeId) -> usize {
        let children = self.children(container);
        let mut start = self.index(container, node).unwrap_or(0);
        loop {
            let near = space(before(children, start, 1));
            let Some(above) =
                before(children, start, 2).filter(|_| near.is_some_and(|near| breaks(near) == 1))
            else {
                return start;
            };
            let is_note = match above {
                Part::Token(kind, _) => *kind == Kind::Note,
                Part::Node(id) => {
                    let first = self.children(*id).first().and_then(Part::token);
                    self.nodes[*id].is_element
                        && self.kind(*id) == "Comment"
                        && first.is_some_and(|(kind, _)| kind == Kind::Comment)
                }
            };
            let line_start = match before(children, start, 3) {
                None => container == ROOT,
                further => space(further).is_some_and(|further| breaks(further) > 0),
            };
            if !is_note || !line_start {
                return start;
            }
            start -= 2;
        }
    }

    /// Takes a member out of its owner, with its notes, and gives back what was taken.
    fn cut(&mut self, node: NodeId) -> Edit<Vec<Part>> {
        let container = self.nodes[node].parent.unwrap_or(ROOT);
        if container != ROOT && self.kind(container) != "Body" {
            return refuse(format!(
                "This {} is written inside its owner's syntax and cannot be taken out on its own.",
                self.kind(node)
            ));
        }
        let children = self.children(container);
        let start = self.attached_start(container, node);
        let mut end = self.index(container, node).unwrap_or(0);
        // A note after it on its line is about it.
        let is_note = |at: usize| children.get(at).is_some_and(Part::is_line_note);
        if is_note(end + 1) {
            end += 1;
        } else if space(children.get(end + 1)).is_some_and(|near| breaks(near) == 0)
            && is_note(end + 2)
        {
            end += 2;
        }
        let chunk = children[start..=end].to_vec();
        let (above, below) = (before(children, start, 1), children.get(end + 1));
        let (space_above, space_below) = (space(above), space(below));
        let at_root = container == ROOT;
        let break_above = space_above.map_or(above.is_none() && at_root, |above| breaks(above) > 0);
        let break_below = space_below.map_or(below.is_none() && at_root, |below| breaks(below) > 0);
        let (spaced_above, spaced_below) = (
            usize::from(space_above.is_some()),
            usize::from(space_below.is_some()),
        );
        let count = end - start + 1;
        let (from, count, left) = if !break_below {
            // Something follows on its line: the white space after it goes with it.
            (start, count + spaced_below, Vec::new())
        } else if !break_above {
            (start - spaced_above, count + spaced_above, Vec::new())
        } else {
            // Its own lines go: the line end before them stays, and the indentation after them.
            let head = space_above.map_or("", |above| &above[..last_break_end(above)]);
            let tail = space_below.map_or("", |below| &below[first_break_end(below)..]);
            let far_above = before(children, start, 1 + spaced_above);
            let far_below = children.get(end + 1 + spaced_below);
            let edge_above = far_above.is_none_or(|part| part.is(Kind::Symbol, "{"));
            let edge_below = far_below.is_none_or(|part| part.is(Kind::Symbol, "}"));
            let (many_above, many_below) =
                (space_above.map_or(0, breaks), space_below.map_or(0, breaks));
            let most = match (edge_above, edge_below) {
                (true, true) => many_above.min(many_below),
                (true, false) => many_above,
                (false, true) => many_below,
                (false, false) => many_above.max(many_below),
            };
            let mut merged = format!("{head}{tail}");
            if breaks(&merged) > most {
                let lead = &merged[..merged.find(['\r', '\n']).unwrap_or(0)];
                merged = format!(
                    "{lead}{}{}",
                    self.eol.repeat(most),
                    &merged[last_break_end(&merged)..]
                );
            }
            let left = if merged.is_empty() {
                Vec::new()
            } else {
                vec![ws(&merged)]
            };
            (
                start - spaced_above,
                count + spaced_above + spaced_below,
                left,
            )
        };
        self.splice(container, from, count, left);
        self.collapse(container);
        Ok(chunk)
    }

    /// A body left with nothing but white space becomes `;` again: it says the same.
    fn collapse(&mut self, container: NodeId) {
        if container == ROOT || self.kind(container) != "Body" {
            return;
        }
        let [first, inner @ .., last] = self.children(container) else {
            return;
        };
        let is_empty = first.is(Kind::Symbol, "{") && last.is(Kind::Symbol, "}");
        if !is_empty || !inner.iter().all(|part| space(Some(part)).is_some()) {
            return;
        }
        self.nodes[container].children = vec![symbol(";")];
        let Some(owner) = self.nodes[container].parent else {
            return;
        };
        if let Some(at) = self.index(owner, container)
            && space(before(self.children(owner), at, 1)).is_some()
        {
            self.splice(owner, at - 1, 1, Vec::new());
        }
    }

    /// Moves members from one indentation to another: after each line end, `from` gives way to `to`; line ends become
    /// the text's own. The nodes stay the same, so a moved element keeps its number.
    fn reindent(&mut self, mut chunk: Vec<Part>, from: &str, to: &str) -> Vec<Part> {
        let eol = self.eol;
        let mut left: Vec<NodeId> = Vec::new();
        let each = |parts: &mut Vec<Part>, left: &mut Vec<NodeId>| {
            for part in parts {
                match part {
                    Part::Node(id) => left.push(*id),
                    Part::Token(Kind::Whitespace | Kind::Comment | Kind::Note, text) => {
                        if text.contains(['\r', '\n']) {
                            *text = moved_lines(text, from, to, eol).into();
                        }
                    }
                    Part::Token(..) => {}
                }
            }
        };
        each(&mut chunk, &mut left);
        while let Some(id) = left.pop() {
            each(&mut self.nodes[id].children, &mut left);
        }
        chunk
    }
}

/// A text with `from` after each line end given way to `to`; a blank line stays blank.
fn moved_lines(text: &str, from: &str, to: &str, eol: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(['\r', '\n']) {
        out.push_str(&rest[..at]);
        out.push_str(eol);
        rest = &rest[at + if rest[at..].starts_with("\r\n") { 2 } else { 1 }..];
        let next = rest.trim_start_matches([' ', '\t']);
        if !next.starts_with(['\r', '\n']) {
            let indent = &rest[..rest.len() - next.len()];
            out.push_str(to);
            out.push_str(indent.strip_prefix(from).unwrap_or(indent));
        }
        rest = next;
    }
    out + rest
}

/// `replace(/[ \t]+(?=\r|\n)/g, '')`.
fn trimmed_lines(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut from = 0;
    for (at, end) in breaks_of(text) {
        out.push_str(text[from..at].trim_end_matches([' ', '\t']));
        out.push_str(&text[at..end]);
        from = end;
    }
    out + &text[from..]
}

/// `split(/\r\n|\r|\n/)`.
fn member_lines(text: &str) -> Vec<&str> {
    crate::sysml_text::cst::lines(text)
}
