//! The documents made into nodes, `compose/`: collections, scalars and aliases with their anchors,
//! and what is wrong with a text, in the package's words and in the order it finds it. The nodes
//! are of the first document: a text with another is refused.

use std::collections::HashMap;

use super::lexer::u;
use super::parser::{Block, Document, Flow, Given, Item, Kind, Node as Cst, Taker, Tok, Wrong};
use super::scalars::{self, Scalar, UNSEPARATED};
use crate::import::pattern::{give_up, pattern};
use crate::js::is_space;

pub(crate) type NodeId = usize;

#[derive(Debug)]
pub(crate) enum What {
    Scalar {
        value: Scalar,
        /// Written without quotes, and in no block.
        plain: bool,
    },
    /// What it names.
    Alias(String),
    Map(Vec<(NodeId, Option<NodeId>)>),
    Seq(Vec<NodeId>),
}

#[derive(Debug)]
pub(crate) struct Node {
    pub(crate) what: What,
    pub(crate) anchor: Option<String>,
    /// Where it starts, where its value ends, and where it ends with what follows it.
    range: [usize; 3],
}

impl Node {
    pub(crate) fn offset(&self) -> usize {
        self.range[0]
    }
}

/// Words of a message; the package may cut a character in two.
#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct Said {
    pub(super) text: String,
    pub(super) half: bool,
}

impl Said {
    pub(super) fn push(&mut self, units: &[u16]) {
        for c in char::decode_utf16(units.iter().copied()) {
            self.half |= c.is_err();
            self.text.push(c.unwrap_or(char::REPLACEMENT_CHARACTER));
        }
    }
}

impl From<&str> for Said {
    fn from(text: &str) -> Self {
        Said {
            text: text.to_owned(),
            half: false,
        }
    }
}

impl From<String> for Said {
    fn from(text: String) -> Self {
        Said { text, half: false }
    }
}

/// What is wrong, and where.
#[derive(Clone, Debug)]
pub(super) struct Error {
    pub(super) offset: usize,
    pub(super) said: Said,
}

/// What `resolveProps` asks of what stands after the properties.
#[derive(Clone, Copy)]
struct Next {
    offset: usize,
    kind: NextKind,
}

#[derive(Clone, Copy, PartialEq)]
enum NextKind {
    /// White space, a line break or a comma.
    Apart,
    EmptyScalar,
    FlowCollection,
    Block,
    Other,
}

fn next_node(node: &Cst) -> Next {
    Next {
        offset: node.offset(),
        kind: match node {
            Cst::Flow(_) => NextKind::FlowCollection,
            Cst::Map(_) | Cst::Seq(_) => NextKind::Block,
            Cst::Flat(flat) if flat.tok.kind == Kind::Scalar && flat.tok.len == 0 => {
                NextKind::EmptyScalar
            }
            _ => NextKind::Other,
        },
    }
}

fn next_of(node: Option<&Cst>, tokens: Option<&Vec<Tok>>) -> Option<Next> {
    node.map(next_node).or_else(|| {
        let token = tokens?.first()?;
        Some(Next {
            offset: token.offset,
            kind: match token.kind {
                Kind::Space | Kind::Newline | Kind::Comma => NextKind::Apart,
                _ => NextKind::Other,
            },
        })
    })
}

/// Where and in what the properties of a node stand.
struct Place {
    flow: Option<&'static str>,
    indicator: Kind,
    next: Option<Next>,
    offset: usize,
    parent_indent: usize,
    start_on_newline: bool,
}

/// The properties of a node and what stands around them.
#[derive(Clone, Copy, Default)]
struct Props {
    comma: Option<Tok>,
    found: Option<Tok>,
    /// Whether a comment stands among them.
    comment: bool,
    has_newline: bool,
    anchor: Option<Tok>,
    tag: Option<Tok>,
    newline_after: Option<Tok>,
    end: usize,
    start: usize,
}

/// `containsNewline`.
fn contains_newline(node: Option<&Cst>) -> bool {
    let has = |tokens: &[Tok]| tokens.iter().any(|token| token.kind == Kind::Newline);
    match node {
        None => false,
        Some(Cst::Flat(flat)) => flat.lines || flat.end.as_ref().is_some_and(|end| has(end)),
        Some(Cst::Flow(flow)) => flow.items.iter().any(|item| {
            has(&item.start)
                || item.sep.as_ref().is_some_and(|sep| has(sep))
                || contains_newline(item.key.as_ref())
                || contains_newline(item.value.as_ref())
        }),
        Some(_) => true,
    }
}

/// `emptyScalarPosition`.
fn empty_position(mut offset: usize, before: Option<&[Tok]>) -> usize {
    let Some(before) = before else { return offset };
    for (at, token) in before.iter().enumerate().rev() {
        if matches!(token.kind, Kind::Space | Kind::Comment | Kind::Newline) {
            offset -= token.len;
            continue;
        }
        // After the white space that follows the last token.
        offset += before[at + 1..]
            .iter()
            .take_while(|token| token.kind == Kind::Space)
            .map(|token| token.len)
            .sum::<usize>();
        break;
    }
    offset
}

const COLUMN: &str = "All mapping items must start at the same column";
const IN_FLOW: &str = "Block collections are not allowed within flow collections";
const NO_ANCHOR: &str = "Anchor cannot be an empty string";
const APART: &str = "Tags and anchors must be separated from the next token by white space";

/// The first document of a text as it is read.
pub(crate) struct Read {
    pub(crate) contents: NodeId,
}

pub(super) struct Composer<'t> {
    text: &'t [u16],
    pub(super) nodes: Vec<Node>,
    pub(super) read: Option<Read>,
    /// What is wrong with the document, once there is one.
    pub(super) wrong: Vec<Error>,
    /// What is wrong with what is being read.
    errors: Vec<Error>,
    at_directives: bool,
    tags: HashMap<String, String>,
    at_key: bool,
    pub(super) at_root: bool,
    /// A value holds half of a character.
    pub(super) half: bool,
}

impl<'t> Composer<'t> {
    pub(super) fn new(text: &'t [u16]) -> Self {
        Composer {
            text,
            nodes: Vec::new(),
            read: None,
            wrong: Vec::new(),
            errors: Vec::new(),
            at_directives: false,
            tags: HashMap::from([("!!".to_owned(), "tag:yaml.org,2002:".to_owned())]),
            at_key: false,
            at_root: true,
            half: false,
        }
    }

    pub(super) fn slice(&self, start: usize, len: usize) -> &'t [u16] {
        &self.text[start..start + len]
    }

    pub(super) fn wrong(&mut self, offset: usize, said: impl Into<Said>) {
        self.errors.push(Error {
            offset,
            said: said.into(),
        });
    }

    fn source(&self, token: Tok) -> String {
        String::from_utf16_lossy(self.slice(token.start, token.len))
    }

    fn string(&mut self, units: &[u16]) -> String {
        String::from_utf16(units).unwrap_or_else(|_| {
            self.half = true;
            String::from_utf16_lossy(units)
        })
    }

    /// The end of the text: what is wrong that is still open goes to the document.
    pub(super) fn end(&mut self, end: usize) {
        if self.read.is_none() && self.at_directives {
            self.wrong(end, "Missing directives-end indicator line");
        }
        self.wrong.append(&mut self.errors);
    }

    pub(super) fn no_token(&self, token: Tok) -> String {
        format!("Not a YAML token: {}", self.source(token))
    }

    fn words(&self, token: Tok, wrong: Wrong) -> String {
        match wrong {
            Wrong::NoToken => self.no_token(token),
            Wrong::SeqOnKeyLine => "Unexpected block-seq-ind on same line with key".into(),
            Wrong::InStream(kind) => format!("Unexpected {} token in YAML stream", kind.name()),
            Wrong::InDocument(kind) => format!("Unexpected {} token in YAML document", kind.name()),
        }
    }

    /// `Directives.add`.
    fn directive(&mut self, token: Tok) {
        let source = self.source(token);
        let parts: Vec<&str> = source
            .trim_matches(is_space)
            .split([' ', '\t'])
            .filter(|part| !part.is_empty())
            .collect();
        match parts[..] {
            ["%TAG", ref rest @ ..] => {
                if rest.len() != 2 {
                    self.wrong(
                        token.offset,
                        "%TAG directive should contain exactly two parts",
                    );
                }
                if let [handle, prefix, ..] = rest {
                    self.tags.insert((*handle).to_owned(), (*prefix).to_owned());
                }
            }
            ["%YAML", version] => match version {
                "1.1" => give_up("YAML 1.1"),
                "1.2" => {}
                _ if pattern!(r"^\d+\.\d+$").test(version) => {}
                _ => self.wrong(
                    token.offset + 6,
                    format!("Unsupported YAML version {version}"),
                ),
            },
            ["%YAML", ..] => {
                self.wrong(
                    token.offset,
                    "%YAML directive should contain exactly one part",
                );
            }
            // Of any other it only warns.
            _ => {}
        }
    }

    /// `Directives.tagName`: `!` as it is, none for what it cannot read.
    fn tag_name(&mut self, token: Tok) -> Option<String> {
        let source = self.source(token);
        if source == "!" {
            return Some(source);
        }
        if let Some(rest) = source.strip_prefix("!<") {
            // `source.slice(2, -1)`: the last character, whatever it is.
            let mut verbatim = rest.to_owned();
            verbatim.pop();
            if verbatim == "!" || verbatim == "!!" {
                self.wrong(
                    token.offset,
                    format!("Verbatim tags aren't resolved, so {source} is invalid."),
                );
                return None;
            }
            if !source.ends_with('>') {
                self.wrong(token.offset, "Verbatim tags must end with a >");
            }
            return Some(verbatim);
        }
        let (handle, suffix) = source.split_at(source.rfind('!').map_or(0, |at| at + 1));
        if suffix.is_empty() {
            self.wrong(token.offset, format!("The {source} tag has no suffix"));
        }
        if let Some(prefix) = self.tags.get(handle) {
            let Some(suffix) = decoded(suffix) else {
                give_up("a tag that JavaScript cannot decode, refused in its own words");
                return None;
            };
            return Some(format!("{prefix}{suffix}"));
        }
        if handle == "!" {
            return Some(source);
        }
        self.wrong(token.offset, format!("Could not resolve tag: {source}"));
        None
    }

    fn add(&mut self, what: What, range: [usize; 3]) -> NodeId {
        self.nodes.push(Node {
            what,
            anchor: None,
            range,
        });
        self.nodes.len() - 1
    }

    /// `composeDoc`.
    fn document(&mut self, document: &Document) {
        self.at_key = false;
        self.at_root = true;
        let props = self.props(
            &document.start,
            Place {
                flow: None,
                indicator: Kind::DocStart,
                next: next_of(document.value.as_ref(), document.end.as_ref()),
                offset: document.offset,
                parent_indent: 0,
                start_on_newline: true,
            },
        );
        if props.found.is_some()
            && !props.has_newline
            && document.value.as_ref().is_some_and(Cst::is_block)
        {
            self.wrong(
                props.end,
                "Block collection cannot start on same line with directives-end marker",
            );
        }
        let contents = match &document.value {
            Some(value) => self.node(value, props),
            None => self.empty_node(props.end, Some(&document.start), props),
        };
        let end = self.nodes[contents].range[2];
        self.resolve_end(document.end.as_deref(), end, false);
        if self.at_directives && props.found.is_none() {
            self.wrong(
                document.offset,
                "Missing directives-end/doc-start indicator line",
            );
        }
        self.wrong.append(&mut self.errors);
        self.at_directives = false;
        self.read = Some(Read { contents });
    }

    /// `composeNode`.
    fn node(&mut self, token: &Cst, props: Props) -> NodeId {
        let id = match token {
            Cst::Flat(flat) if flat.tok.kind == Kind::Alias => {
                let id = self.alias(flat.tok, flat.end.as_deref());
                if props.anchor.is_some() || props.tag.is_some() {
                    self.wrong(
                        flat.tok.offset,
                        "An alias node must not specify any properties",
                    );
                }
                // The package names it on the alias, where nothing looks for it.
                return id;
            }
            Cst::Flat(flat) => self.scalar(flat.tok, flat.end.as_deref(), props.tag),
            Cst::BlockScalar(scalar) => {
                let (value, end) = self.block_scalar(scalar);
                let value = self.string(&value);
                let value = self.resolved(value, false, props.tag);
                let what = What::Scalar {
                    value,
                    plain: false,
                };
                self.add(what, [scalar.offset, end, end])
            }
            Cst::Map(_) | Cst::Seq(_) | Cst::Flow(_) => self.collection(token, props),
            Cst::Error(token, wrong) => {
                let said = self.words(*token, *wrong);
                self.wrong(token.offset, said);
                return self.empty_node(token.offset, None, props);
            }
            // No document stands in another.
            Cst::Document(_) | Cst::DocEnd(..) => {
                give_up("a document of YAML in another");
                return self.empty_node(token.offset(), None, props);
            }
        };
        self.anchored(id, props.anchor);
        id
    }

    fn anchored(&mut self, id: NodeId, anchor: Option<Tok>) {
        if let Some(anchor) = anchor {
            let name = self.source(anchor)[1..].to_owned();
            if name.is_empty() {
                self.wrong(anchor.offset, NO_ANCHOR);
            } else {
                self.nodes[id].anchor = Some(name);
            }
        }
    }

    /// `composeEmptyNode`.
    fn empty_node(&mut self, offset: usize, before: Option<&[Tok]>, props: Props) -> NodeId {
        let offset = empty_position(offset, before);
        let value = self.resolved(String::new(), true, props.tag);
        let end = if props.comment { props.end } else { offset };
        let id = self.add(What::Scalar { value, plain: true }, [offset, offset, end]);
        self.anchored(id, props.anchor);
        id
    }

    fn alias(&mut self, token: Tok, end: Option<&[Tok]>) -> NodeId {
        let name = self.source(token)[1..].to_owned();
        if name.is_empty() {
            self.wrong(token.offset, "Alias cannot be an empty string");
        }
        let value_end = token.offset + token.len;
        let end = self.resolve_end(end, value_end, true);
        self.add(What::Alias(name), [token.offset, value_end, end])
    }

    /// `composeScalar`, of a scalar in a line.
    fn scalar(&mut self, token: Tok, end: Option<&[Tok]>, tag: Option<Tok>) -> NodeId {
        let value = self.flow_scalar(token);
        let value_end = token.offset + token.len;
        let end = self.resolve_end(end, value_end, true);
        let value = self.string(&value);
        let plain = token.kind == Kind::Scalar;
        let value = self.resolved(value, plain, tag);
        self.add(
            What::Scalar { value, plain },
            [token.offset, value_end, end],
        )
    }

    /// The value of a scalar by its tag, or by what it looks like.
    fn resolved(&mut self, value: String, plain: bool, tag: Option<Tok>) -> Scalar {
        let name = tag
            .and_then(|tag| self.tag_name(tag))
            .filter(|name| !name.is_empty());
        match name {
            Some(name) if name == "!" => Scalar::Text(value),
            Some(name) => scalars::tagged(value, &name),
            None if plain => scalars::plain(value, self.at_key),
            None => Scalar::Text(value),
        }
    }

    /// `composeCollection`: of a tag that is not its own the package only warns.
    fn collection(&mut self, token: &Cst, props: Props) -> NodeId {
        if let Some(name) = props.tag.and_then(|tag| self.tag_name(tag)) {
            scalars::known(&name);
        }
        if matches!(token, Cst::Seq(_)) {
            let last = match (props.anchor, props.tag) {
                (Some(anchor), Some(tag)) if anchor.offset <= tag.offset => Some(tag),
                (Some(anchor), _) => Some(anchor),
                (None, tag) => tag,
            };
            if let Some(last) = last
                && props
                    .newline_after
                    .is_none_or(|newline| newline.offset < last.offset)
            {
                self.wrong(last.offset, "Missing newline after block sequence props");
            }
        }
        match token {
            Cst::Map(map) => self.block_map(map),
            Cst::Seq(seq) => self.block_seq(seq),
            Cst::Flow(flow) => self.flow(flow),
            _ => self.empty_node(token.offset(), None, props),
        }
    }

    /// `resolveProps`.
    fn props(&mut self, tokens: &[Tok], place: Place) -> Props {
        let mut props = Props::default();
        let mut at_newline = place.start_on_newline;
        let mut has_space = place.start_on_newline;
        let mut apart = false;
        let mut tab: Option<Tok> = None;
        let mut start = None;
        for token in tokens.iter().copied() {
            if apart {
                if !matches!(token.kind, Kind::Space | Kind::Newline | Kind::Comma) {
                    self.wrong(token.offset, APART);
                }
                apart = false;
            }
            if let Some(tab) = tab.take()
                && at_newline
                && !matches!(token.kind, Kind::Comment | Kind::Newline)
            {
                self.wrong(tab.offset, "Tabs are not allowed as indentation");
            }
            match token.kind {
                Kind::Space => {
                    let before_flow = place.indicator == Kind::DocStart
                        && place
                            .next
                            .is_some_and(|next| next.kind == NextKind::FlowCollection);
                    if place.flow.is_none()
                        && !before_flow
                        && self.slice(token.start, token.len).contains(&u('\t'))
                    {
                        tab = Some(token);
                    }
                    has_space = true;
                }
                Kind::Comment => {
                    if !has_space {
                        self.wrong(token.offset, UNSEPARATED);
                    }
                    props.comment = true;
                    at_newline = false;
                }
                Kind::Newline => {
                    at_newline = true;
                    props.has_newline = true;
                    if props.anchor.is_some() || props.tag.is_some() {
                        props.newline_after = Some(token);
                    }
                    has_space = true;
                }
                Kind::Anchor | Kind::Tag => {
                    let (slot, said) = if token.kind == Kind::Anchor {
                        (&mut props.anchor, "A node can have at most one anchor")
                    } else {
                        (&mut props.tag, "A node can have at most one tag")
                    };
                    if slot.replace(token).is_some() {
                        self.wrong(token.offset, said);
                    }
                    start.get_or_insert(token.offset);
                    at_newline = false;
                    has_space = false;
                    apart = true;
                }
                kind if kind == place.indicator => {
                    let source = self.source(token);
                    if props.anchor.is_some() || props.tag.is_some() {
                        self.wrong(
                            token.offset,
                            format!("Anchors and tags must be after the {source} indicator"),
                        );
                    }
                    if props.found.is_some() {
                        let place = place.flow.unwrap_or("collection");
                        self.wrong(token.offset, format!("Unexpected {source} in {place}"));
                    }
                    props.found = Some(token);
                    at_newline = matches!(kind, Kind::SeqItem | Kind::ExplicitKey);
                    has_space = false;
                }
                Kind::Comma if place.flow.is_some() => {
                    if props.comma.is_some() {
                        let place = place.flow.unwrap_or_default();
                        self.wrong(token.offset, format!("Unexpected , in {place}"));
                    }
                    props.comma = Some(token);
                    at_newline = false;
                    has_space = false;
                }
                kind => {
                    self.wrong(token.offset, format!("Unexpected {} token", kind.name()));
                    at_newline = false;
                    has_space = false;
                }
            }
        }
        props.end = tokens
            .last()
            .map_or(place.offset, |last| last.offset + last.len);
        if apart
            && let Some(next) = place.next
            && !matches!(next.kind, NextKind::Apart | NextKind::EmptyScalar)
        {
            self.wrong(next.offset, APART);
        }
        if let Some(tab) = tab
            && ((at_newline && tab.indent <= place.parent_indent)
                || place.next.is_some_and(|next| next.kind == NextKind::Block))
        {
            self.wrong(tab.offset, "Tabs are not allowed as indentation");
        }
        props.start = start.unwrap_or(props.end);
        props
    }

    /// `resolveEnd`: what stands after a node on its line, and where that ends.
    fn resolve_end(&mut self, end: Option<&[Tok]>, mut offset: usize, strict: bool) -> usize {
        let mut has_space = false;
        for token in end.into_iter().flatten() {
            match token.kind {
                Kind::Space | Kind::Newline => has_space = true,
                Kind::Comment => {
                    if strict && !has_space {
                        self.wrong(token.offset, UNSEPARATED);
                    }
                }
                kind => self.wrong(
                    token.offset,
                    format!("Unexpected {} at node end", kind.name()),
                ),
            }
            offset += token.len;
        }
        offset
    }

    /// `resolveBlockMap`.
    fn block_map(&mut self, map: &Block) -> NodeId {
        self.at_root = false;
        let mut items = Vec::with_capacity(map.items.len());
        let mut offset = map.offset;
        let mut comment_end = None;
        for item in &map.items {
            let Item {
                start,
                key,
                sep,
                value,
                ..
            } = item;
            let key_props = self.props(
                start,
                Place {
                    flow: None,
                    indicator: Kind::ExplicitKey,
                    next: next_of(key.as_ref(), sep.as_ref()),
                    offset,
                    parent_indent: map.indent,
                    start_on_newline: true,
                },
            );
            let implicit = key_props.found.is_none();
            if let Some(found) = key_props.found {
                if found.indent != map.indent {
                    self.wrong(offset, COLUMN);
                }
            } else {
                if let Some(key) = key {
                    if matches!(key, Cst::Seq(_)) {
                        self.wrong(
                            offset,
                            "A block sequence may not be used as an implicit map key",
                        );
                    } else if key.indent().is_some_and(|indent| indent != map.indent) {
                        self.wrong(offset, COLUMN);
                    }
                }
                if key_props.anchor.is_none() && key_props.tag.is_none() && sep.is_none() {
                    comment_end = Some(key_props.end);
                    continue;
                }
                if key_props.newline_after.is_some() || contains_newline(key.as_ref()) {
                    let at = key
                        .as_ref()
                        .map(Cst::offset)
                        .or_else(|| start.last().map(|token| token.offset));
                    self.wrong(
                        at.unwrap_or(offset),
                        "Implicit keys need to be on a single line",
                    );
                }
            }
            self.at_key = true;
            let key_id = match key {
                Some(key) => self.node(key, key_props),
                None => self.empty_node(key_props.end, Some(start), key_props),
            };
            self.at_key = false;
            let key_range = self.nodes[key_id].range;
            let value_props = self.props(
                sep.as_deref().unwrap_or_default(),
                Place {
                    flow: None,
                    indicator: Kind::MapValue,
                    next: value.as_ref().map(next_node),
                    offset: key_range[2],
                    parent_indent: map.indent,
                    start_on_newline: matches!(key, None | Some(Cst::BlockScalar(_))),
                },
            );
            offset = value_props.end;
            let Some(found) = value_props.found else {
                if implicit {
                    self.wrong(
                        key_range[0],
                        "Implicit map keys need to be followed by map values",
                    );
                }
                items.push((key_id, None));
                continue;
            };
            if implicit {
                if matches!(value, Some(Cst::Map(_))) && !value_props.has_newline {
                    self.wrong(
                        offset,
                        "Nested mappings are not allowed in compact mappings",
                    );
                }
                if key_props.start + 1024 < found.offset {
                    self.wrong(key_range[0], "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
                }
            }
            let value_id = match value {
                Some(value) => self.node(value, value_props),
                None => self.empty_node(offset, sep.as_deref(), value_props),
            };
            offset = self.nodes[value_id].range[2];
            items.push((key_id, Some(value_id)));
        }
        if let Some(end) = comment_end.filter(|end| (1..offset).contains(end)) {
            self.wrong(end, "Map comment with trailing content");
        }
        self.add(
            What::Map(items),
            [map.offset, offset, comment_end.unwrap_or(offset)],
        )
    }

    /// `resolveBlockSeq`.
    fn block_seq(&mut self, seq: &Block) -> NodeId {
        self.at_root = false;
        self.at_key = false;
        let mut items = Vec::with_capacity(seq.items.len());
        let mut offset = seq.offset;
        let mut comment_end = None;
        for Item { start, value, .. } in &seq.items {
            let props = self.props(
                start,
                Place {
                    flow: None,
                    indicator: Kind::SeqItem,
                    next: value.as_ref().map(next_node),
                    offset,
                    parent_indent: seq.indent,
                    start_on_newline: true,
                },
            );
            if props.found.is_none() {
                if props.anchor.is_none() && props.tag.is_none() && value.is_none() {
                    comment_end = Some(props.end);
                    continue;
                }
                if matches!(value, Some(Cst::Seq(_))) {
                    self.wrong(
                        props.end,
                        "All sequence items must start at the same column",
                    );
                } else {
                    self.wrong(offset, "Sequence item without - indicator");
                }
            }
            let id = match value {
                Some(value) => self.node(value, props),
                None => self.empty_node(props.end, Some(start), props),
            };
            offset = self.nodes[id].range[2];
            items.push(id);
        }
        self.add(
            What::Seq(items),
            [seq.offset, offset, comment_end.unwrap_or(offset)],
        )
    }

    /// `resolveFlowCollection`.
    fn flow(&mut self, flow: &Flow) -> NodeId {
        let is_map = flow.start.kind == Kind::FlowMapStart;
        let name = if is_map { "flow map" } else { "flow sequence" };
        let at_root = std::mem::replace(&mut self.at_root, false);
        self.at_key = false;
        let mut pairs = Vec::new();
        let mut values = Vec::new();
        let mut offset = flow.offset + flow.start.len;
        for (i, item) in flow.items.iter().enumerate() {
            let Item {
                start,
                key,
                sep,
                value,
                ..
            } = item;
            let props = self.props(
                start,
                Place {
                    flow: Some(name),
                    indicator: Kind::ExplicitKey,
                    next: next_of(key.as_ref(), sep.as_ref()),
                    offset,
                    parent_indent: flow.indent,
                    start_on_newline: false,
                },
            );
            if props.found.is_none() {
                if props.anchor.is_none() && props.tag.is_none() && sep.is_none() && value.is_none()
                {
                    match props.comma {
                        Some(comma) if i == 0 => {
                            self.wrong(comma.offset, format!("Unexpected , in {name}"));
                        }
                        _ if i + 1 < flow.items.len() => {
                            self.wrong(props.start, format!("Unexpected empty item in {name}"));
                        }
                        _ => {}
                    }
                    offset = props.end;
                    continue;
                }
                if !is_map && contains_newline(key.as_ref()) {
                    self.wrong(
                        key.as_ref().map_or(offset, Cst::offset),
                        "Implicit keys of flow sequence pairs need to be on a single line",
                    );
                }
            }
            if i == 0 {
                if let Some(comma) = props.comma {
                    self.wrong(comma.offset, format!("Unexpected , in {name}"));
                }
            } else {
                if props.comma.is_none() {
                    self.wrong(props.start, format!("Missing , between {name} items"));
                }
            }
            if !is_map && sep.is_none() && props.found.is_none() {
                let id = match value {
                    Some(value) => self.node(value, props),
                    None => self.empty_node(props.end, None, props),
                };
                values.push(id);
                offset = self.nodes[id].range[2];
                if value.as_ref().is_some_and(Cst::is_block) {
                    let at = self.nodes[id].range[0];
                    self.wrong(at, IN_FLOW);
                }
                continue;
            }
            self.at_key = true;
            let key_id = match key {
                Some(key) => self.node(key, props),
                None => self.empty_node(props.end, Some(start), props),
            };
            let key_range = self.nodes[key_id].range;
            if key.as_ref().is_some_and(Cst::is_block) {
                self.wrong(key_range[0], IN_FLOW);
            }
            self.at_key = false;
            let value_props = self.props(
                sep.as_deref().unwrap_or_default(),
                Place {
                    flow: Some(name),
                    indicator: Kind::MapValue,
                    next: value.as_ref().map(next_node),
                    offset: key_range[2],
                    parent_indent: flow.indent,
                    start_on_newline: false,
                },
            );
            if let Some(found) = value_props.found {
                if !is_map && props.found.is_none() {
                    // The package compares the tokens: the last `:` is the one that counts.
                    let newline = sep
                        .iter()
                        .flatten()
                        .take_while(|token| {
                            token.kind != Kind::MapValue || token.offset != found.offset
                        })
                        .find(|token| token.kind == Kind::Newline);
                    if let Some(newline) = newline {
                        self.wrong(
                            newline.offset,
                            "Implicit keys of flow sequence pairs need to be on a single line",
                        );
                    }
                    if props.start + 1024 < found.offset {
                        self.wrong(found.offset, "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
                    }
                }
            } else if let Some(value) = value {
                let colon = match value {
                    Cst::Flat(flat) => self.slice(flat.tok.start, flat.tok.len).first(),
                    Cst::BlockScalar(scalar) => self.slice(scalar.start, scalar.len).first(),
                    Cst::Error(token, _) => self.slice(token.start, token.len).first(),
                    _ => None,
                } == Some(&u(':'));
                if colon {
                    self.wrong(value.offset(), format!("Missing space after : in {name}"));
                } else {
                    self.wrong(
                        value_props.start,
                        format!("Missing , or : between {name} items"),
                    );
                }
            }
            let value_id = match value {
                Some(value) => Some(self.node(value, value_props)),
                None if value_props.found.is_some() => {
                    Some(self.empty_node(value_props.end, sep.as_deref(), value_props))
                }
                None => None,
            };
            if let Some(id) = value_id
                && value.as_ref().is_some_and(Cst::is_block)
            {
                let at = self.nodes[id].range[0];
                self.wrong(at, IN_FLOW);
            }
            offset = value_id.map_or(value_props.end, |id| self.nodes[id].range[2]);
            if is_map {
                pairs.push((key_id, value_id));
            } else {
                let end = self.nodes[value_id.unwrap_or(key_id)].range;
                let pair = self.add(
                    What::Map(vec![(key_id, value_id)]),
                    [key_range[0], end[1], end[2]],
                );
                values.push(pair);
            }
        }
        let closing = if is_map { '}' } else { ']' };
        let mut end = offset;
        let mut rest = flow.end.get(1..).unwrap_or_default();
        match flow.end.first() {
            Some(token) if self.slice(token.start, token.len) == [u(closing)] => {
                end = token.offset + token.len;
            }
            first => {
                let named = if is_map { "Flow map" } else { "Flow sequence" };
                self.wrong(offset, if at_root {
                    format!("{named} must end with a {closing}")
                } else {
                    format!("{named} in block collection must be sufficiently indented and end with a {closing}")
                });
                if first.is_some_and(|first| first.len != 1) {
                    rest = &flow.end;
                }
            }
        }
        let after = self.resolve_end(Some(rest), end, true);
        self.add(
            if is_map {
                What::Map(pairs)
            } else {
                What::Seq(values)
            },
            [flow.offset, end, after],
        )
    }
}

/// `decodeURIComponent`: none where it throws.
fn decoded(text: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(text.len());
    let mut rest = text.bytes();
    while let Some(b) = rest.next() {
        if b == b'%' {
            let digit = |b: Option<u8>| char::from(b?).to_digit(16);
            let code = digit(rest.next())? * 16 + digit(rest.next())?;
            bytes.push(u8::try_from(code).ok()?);
        } else {
            bytes.push(b);
        }
    }
    String::from_utf8(bytes).ok()
}

impl Taker for Composer<'_> {
    /// `Composer.next`; it stops at a second document.
    fn take(&mut self, given: Given) -> bool {
        match given {
            Given::Directive(token) => {
                self.directive(token);
                self.at_directives = true;
            }
            Given::Between => {}
            Given::Document(document) => {
                if self.read.is_some() {
                    self.wrong.push(Error {
                        offset: document.offset,
                        said: "Source contains multiple documents; please use YAML.parseAllDocuments()"
                            .into(),
                    });
                    return false;
                }
                self.document(&document);
            }
            Given::Error(token, wrong) => {
                let mut said = self.words(token, wrong);
                if token.len > 0 {
                    let source = self.source(token);
                    said = format!("{said}: {}", serde_json::Value::from(source));
                }
                let error = Error {
                    offset: token.offset,
                    said: said.into(),
                };
                if self.at_directives || self.read.is_none() {
                    self.errors.push(error);
                } else {
                    self.wrong.push(error);
                }
            }
            Given::DocEnd(token, end) => {
                if self.read.is_none() {
                    self.wrong(
                        token.offset,
                        "Unexpected doc-end without preceding document",
                    );
                } else {
                    self.resolve_end(end.as_deref(), token.offset + token.len, true);
                    self.wrong.append(&mut self.errors);
                }
            }
        }
        true
    }
}
