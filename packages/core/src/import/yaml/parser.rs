//! The lexemes put together into documents, `parse/parser.js`: a tree that still holds every
//! character, errors in their places. What is done is done in the package's order: the lines are
//! counted where it counts them, which is not everywhere.

use super::lexer::{BOM, Lexeme, Lexer, u};

/// How deep collections may stand in one another; the package goes on until its stack ends.
const DEEPEST: usize = 200;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Kind {
    ByteOrderMark,
    DocMode,
    FlowErrorEnd,
    Scalar,
    DocStart,
    DocEnd,
    Newline,
    SeqItem,
    ExplicitKey,
    MapValue,
    FlowMapStart,
    FlowMapEnd,
    FlowSeqStart,
    FlowSeqEnd,
    Comma,
    Space,
    Comment,
    Directive,
    Alias,
    Anchor,
    Tag,
    SingleQuoted,
    DoubleQuoted,
    BlockScalarHeader,
    /// What is no token, where the parser puts it among others.
    Error,
}

impl Kind {
    /// The name the package gives it, as its messages say it.
    pub(super) fn name(self) -> &'static str {
        match self {
            Kind::ByteOrderMark => "byte-order-mark",
            Kind::DocMode => "doc-mode",
            Kind::FlowErrorEnd => "flow-error-end",
            Kind::Scalar => "scalar",
            Kind::DocStart => "doc-start",
            Kind::DocEnd => "doc-end",
            Kind::Newline => "newline",
            Kind::SeqItem => "seq-item-ind",
            Kind::ExplicitKey => "explicit-key-ind",
            Kind::MapValue => "map-value-ind",
            Kind::FlowMapStart => "flow-map-start",
            Kind::FlowMapEnd => "flow-map-end",
            Kind::FlowSeqStart => "flow-seq-start",
            Kind::FlowSeqEnd => "flow-seq-end",
            Kind::Comma => "comma",
            Kind::Space => "space",
            Kind::Comment => "comment",
            Kind::Directive => "directive-line",
            Kind::Alias => "alias",
            Kind::Anchor => "anchor",
            Kind::Tag => "tag",
            Kind::SingleQuoted => "single-quoted-scalar",
            Kind::DoubleQuoted => "double-quoted-scalar",
            Kind::BlockScalarHeader => "block-scalar-header",
            Kind::Error => "error",
        }
    }

    fn is_flow_scalar(self) -> bool {
        matches!(
            self,
            Kind::Alias | Kind::Scalar | Kind::SingleQuoted | Kind::DoubleQuoted
        )
    }

    fn is_empty(self) -> bool {
        matches!(self, Kind::Space | Kind::Comment | Kind::Newline)
    }
}

/// One token and the stretch of the text it is.
#[derive(Clone, Copy, Debug)]
pub(super) struct Tok {
    pub(super) kind: Kind,
    pub(super) offset: usize,
    pub(super) indent: usize,
    pub(super) start: usize,
    pub(super) len: usize,
}

/// A scalar or an alias, and what stands after it on its line.
#[derive(Debug)]
pub(super) struct Flat {
    pub(super) tok: Tok,
    /// Whether it goes over more than one line.
    pub(super) lines: bool,
    pub(super) end: Option<Vec<Tok>>,
}

#[derive(Debug, Default)]
pub(super) struct Item {
    pub(super) start: Vec<Tok>,
    pub(super) explicit_key: bool,
    pub(super) key: Option<Node>,
    pub(super) sep: Option<Vec<Tok>>,
    pub(super) value: Option<Node>,
}

#[derive(Debug)]
pub(super) struct Block {
    pub(super) offset: usize,
    pub(super) indent: usize,
    pub(super) items: Vec<Item>,
}

#[derive(Debug)]
pub(super) struct Flow {
    pub(super) offset: usize,
    pub(super) indent: usize,
    pub(super) start: Tok,
    pub(super) items: Vec<Item>,
    pub(super) end: Vec<Tok>,
}

#[derive(Debug)]
pub(super) struct BlockScalar {
    pub(super) offset: usize,
    pub(super) indent: usize,
    pub(super) props: Vec<Tok>,
    pub(super) start: usize,
    pub(super) len: usize,
}

#[derive(Debug)]
pub(super) struct Document {
    pub(super) offset: usize,
    pub(super) start: Vec<Tok>,
    pub(super) value: Option<Node>,
    pub(super) end: Option<Vec<Tok>>,
}

/// What an error token says.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Wrong {
    /// `Not a YAML token: …`, its text.
    NoToken,
    SeqOnKeyLine,
    InStream(Kind),
    InDocument(Kind),
}

#[derive(Debug)]
pub(super) enum Node {
    Flat(Flat),
    BlockScalar(BlockScalar),
    Map(Block),
    Seq(Block),
    Flow(Box<Flow>),
    Error(Tok, Wrong),
    Document(Box<Document>),
    /// `...` and what follows it on its line.
    DocEnd(Tok, Option<Vec<Tok>>),
}

impl Node {
    pub(super) fn is_block(&self) -> bool {
        matches!(self, Node::Map(_) | Node::Seq(_))
    }

    /// Its indentation; an error has none.
    pub(super) fn indent(&self) -> Option<usize> {
        match self {
            Node::Flat(flat) => Some(flat.tok.indent),
            Node::BlockScalar(scalar) => Some(scalar.indent),
            Node::Map(block) | Node::Seq(block) => Some(block.indent),
            Node::Flow(flow) => Some(flow.indent),
            Node::Error(..) | Node::Document(_) | Node::DocEnd(..) => None,
        }
    }

    pub(super) fn offset(&self) -> usize {
        match self {
            Node::Flat(flat) => flat.tok.offset,
            Node::BlockScalar(scalar) => scalar.offset,
            Node::Map(block) | Node::Seq(block) => block.offset,
            Node::Flow(flow) => flow.offset,
            Node::Error(tok, _) | Node::DocEnd(tok, _) => tok.offset,
            Node::Document(document) => document.offset,
        }
    }

    /// `node.end` where it is a list.
    fn end_list(&mut self) -> Option<&mut Vec<Tok>> {
        match self {
            Node::Flat(flat) => flat.end.as_mut(),
            Node::Flow(flow) => Some(&mut flow.end),
            _ => None,
        }
    }
}

fn flat(text: &[u16], tok: Tok) -> Node {
    Node::Flat(Flat {
        tok,
        lines: text[tok.start..tok.start + tok.len].contains(&u('\n')),
        end: None,
    })
}

/// `isFlowToken`.
fn is_flow_token(node: Option<&Node>) -> bool {
    matches!(node, Some(Node::Flat(_) | Node::Flow(_)))
}

fn includes(tokens: &[Tok], kind: Kind) -> bool {
    tokens.iter().any(|token| token.kind == kind)
}

fn all_empty(tokens: &[Tok]) -> bool {
    tokens.iter().all(|token| token.kind.is_empty())
}

/// What the parser gives the composer.
pub(super) enum Given {
    /// `%YAML`, `%TAG` or another, its text.
    Directive(Tok),
    /// White space, a comment or a line break between documents: nothing of it counts.
    Between,
    Document(Document),
    Error(Tok, Wrong),
    DocEnd(Tok, Option<Vec<Tok>>),
}

/// Who takes the documents as they come; `false` stops the parser there.
pub(super) trait Taker {
    fn take(&mut self, given: Given) -> bool;
}

pub(super) struct Parser<'t, T: Taker> {
    /// The text, and after it the signs of the lexer that can stand as a text of a token.
    text: &'t [u16],
    /// Where a line starts.
    pub(super) lines: Vec<usize>,
    pub(super) taker: T,
    at_new_line: bool,
    at_scalar: bool,
    indent: usize,
    offset: usize,
    on_key_line: bool,
    stack: Vec<Node>,
    /// The token the parser is at: its kind, and where its text is.
    kind: Kind,
    source: (usize, usize),
    stopped: bool,
    pub(super) too_deep: bool,
}

/// The signs of the lexer as characters, after the text: the source of a token may be one.
pub(super) const SIGNS: [u16; 3] = [0x02, 0x18, 0x1f];

/// `getFirstKeyStartProps`: takes the properties of the first key from what stands before it.
fn first_key_props(before: &mut Vec<Tok>) -> Vec<Tok> {
    let mut i = before
        .iter()
        .rposition(|token| {
            matches!(
                token.kind,
                Kind::DocStart | Kind::ExplicitKey | Kind::MapValue | Kind::SeqItem | Kind::Newline
            )
        })
        .map_or(0, |at| at + 1);
    while before.get(i).is_some_and(|token| token.kind == Kind::Space) {
        i += 1;
    }
    before.split_off(i)
}

/// `fixFlowSeqItems`: a value of a list that was taken for a key.
fn fix_flow_items(flow: &mut Flow) {
    if flow.start.kind != Kind::FlowSeqStart {
        return;
    }
    for item in &mut flow.items {
        let Some(sep) = &item.sep else { continue };
        if item.value.is_some()
            || includes(&item.start, Kind::ExplicitKey)
            || includes(sep, Kind::MapValue)
        {
            continue;
        }
        let sep = item.sep.take().unwrap_or_default();
        item.value = item.key.take();
        match &mut item.value {
            Some(Node::Flat(flat)) => flat.end.get_or_insert_default().extend(sep),
            Some(Node::Flow(flow)) => flow.end.extend(sep),
            _ => item.start.extend(sep),
        }
    }
}

impl<'t, T: Taker> Parser<'t, T> {
    /// `text` with `SIGNS` after it.
    pub(super) fn new(text: &'t [u16], taker: T) -> Self {
        Parser {
            text,
            lines: vec![0],
            taker,
            at_new_line: true,
            at_scalar: false,
            indent: 0,
            offset: 0,
            on_key_line: false,
            stack: Vec::new(),
            kind: Kind::Space,
            source: (0, 0),
            stopped: false,
            too_deep: false,
        }
    }

    pub(super) fn parse(&mut self) {
        let end = self.text.len() - SIGNS.len();
        let mut lexer = Lexer::new(&self.text[..end]);
        while let Some(lexemes) = lexer.next() {
            for lexeme in lexemes {
                let (source, sign) = match lexeme {
                    Lexeme::Text(from, len) => ((from, len), None),
                    Lexeme::Document => ((end, 1), Some(Kind::DocMode)),
                    Lexeme::FlowEnd => ((end + 1, 1), Some(Kind::FlowErrorEnd)),
                    Lexeme::Scalar => ((end + 2, 1), Some(Kind::Scalar)),
                };
                self.next(source, sign);
                if self.stopped {
                    return;
                }
            }
        }
        while !self.stack.is_empty() && !self.stopped {
            self.pop(None);
        }
    }

    fn slice(&self, (from, len): (usize, usize)) -> &'t [u16] {
        &self.text[from..from + len]
    }

    /// `tokenType`.
    fn kind_of(&self, source: (usize, usize)) -> Option<Kind> {
        let text = self.slice(source);
        let is = |said: &str| text.iter().copied().eq(said.encode_utf16());
        Some(match text {
            [BOM] => Kind::ByteOrderMark,
            [0x02] => Kind::DocMode,
            [0x18] => Kind::FlowErrorEnd,
            [0x1f] => Kind::Scalar,
            [] => Kind::Newline,
            _ if is("---") => Kind::DocStart,
            _ if is("...") => Kind::DocEnd,
            _ if is("\n") || is("\r\n") => Kind::Newline,
            _ if is("-") => Kind::SeqItem,
            _ if is("?") => Kind::ExplicitKey,
            _ if is(":") => Kind::MapValue,
            _ if is("{") => Kind::FlowMapStart,
            _ if is("}") => Kind::FlowMapEnd,
            _ if is("[") => Kind::FlowSeqStart,
            _ if is("]") => Kind::FlowSeqEnd,
            _ if is(",") => Kind::Comma,
            [first, ..] => match char::from_u32(u32::from(*first))? {
                ' ' | '\t' => Kind::Space,
                '#' => Kind::Comment,
                '%' => Kind::Directive,
                '*' => Kind::Alias,
                '&' => Kind::Anchor,
                '!' => Kind::Tag,
                '\'' => Kind::SingleQuoted,
                '"' => Kind::DoubleQuoted,
                '|' | '>' => Kind::BlockScalarHeader,
                _ => return None,
            },
        })
    }

    fn next(&mut self, source: (usize, usize), sign: Option<Kind>) {
        self.source = source;
        let length = source.1;
        if self.at_scalar {
            self.at_scalar = false;
            self.step();
            self.offset += length;
            return;
        }
        let Some(kind) = sign.or_else(|| self.kind_of(source)) else {
            let token = self.token_of(Kind::Error);
            self.pop(Some(Node::Error(token, Wrong::NoToken)));
            self.offset += length;
            return;
        };
        if kind == Kind::Scalar {
            self.at_new_line = false;
            self.at_scalar = true;
            self.kind = Kind::Scalar;
            return;
        }
        self.kind = kind;
        self.step();
        if self.stopped {
            return;
        }
        match kind {
            Kind::Newline => {
                self.at_new_line = true;
                self.indent = 0;
                self.lines.push(self.offset + length);
            }
            Kind::Space => {
                if self.at_new_line && self.slice(source).first() == Some(&u(' ')) {
                    self.indent += length;
                }
            }
            Kind::ExplicitKey | Kind::MapValue | Kind::SeqItem => {
                if self.at_new_line {
                    self.indent += length;
                }
            }
            Kind::DocMode | Kind::FlowErrorEnd => return,
            _ => self.at_new_line = false,
        }
        self.offset += length;
    }

    fn token_of(&self, kind: Kind) -> Tok {
        Tok {
            kind,
            offset: self.offset,
            indent: self.indent,
            start: self.source.0,
            len: self.source.1,
        }
    }

    /// `sourceToken`.
    fn token(&self) -> Tok {
        self.token_of(self.kind)
    }

    fn give(&mut self, given: Given) {
        if !self.stopped && !self.taker.take(given) {
            self.stopped = true;
        }
    }

    fn give_node(&mut self, node: Node) {
        self.give(match node {
            Node::Document(document) => Given::Document(*document),
            Node::DocEnd(token, end) => Given::DocEnd(token, end),
            Node::Error(token, wrong) => Given::Error(token, wrong),
            // Nothing else stands at the bottom of the stack.
            _ => return,
        });
    }

    fn push(&mut self, node: Node) {
        if self.stack.len() >= DEEPEST {
            self.too_deep = true;
            self.stopped = true;
            return;
        }
        self.stack.push(node);
    }

    /// One token given to what is being built; what it ends is popped, and the token given again.
    fn step(&mut self) {
        loop {
            if self.stopped {
                return;
            }
            let again = match self.stack.last() {
                top if self.kind == Kind::DocEnd && !matches!(top, Some(Node::DocEnd(..))) => {
                    while !self.stack.is_empty() && !self.stopped {
                        self.pop(None);
                    }
                    let token = self.token();
                    self.push(Node::DocEnd(token, None));
                    false
                }
                None => {
                    self.stream();
                    false
                }
                Some(Node::Document(_)) => self.document(),
                Some(Node::Flat(_)) => self.scalar(),
                Some(Node::BlockScalar(_)) => self.block_scalar(),
                Some(Node::Map(_)) => self.block_map(),
                Some(Node::Seq(_)) => self.block_seq(),
                Some(Node::Flow(_)) => self.flow_collection(),
                Some(Node::DocEnd(..)) => {
                    self.document_end();
                    false
                }
                Some(Node::Error(..)) => {
                    self.pop(None);
                    false
                }
            };
            if !again {
                return;
            }
            self.pop(None);
        }
    }

    /// Puts what is done, or an error, into what holds it.
    fn pop(&mut self, error: Option<Node>) {
        let Some(mut node) = error.or_else(|| self.stack.pop()) else {
            return;
        };
        let Some(top) = self.stack.last_mut() else {
            self.give_node(node);
            return;
        };
        match &mut node {
            // A block scalar has the indentation of what holds it, not of its header.
            Node::BlockScalar(scalar) => scalar.indent = top.indent().unwrap_or(0),
            Node::Flow(flow) => {
                if matches!(top, Node::Document(_)) {
                    flow.indent = 0;
                }
                fix_flow_items(flow);
            }
            _ => {}
        }
        // The empty lines at the end of a collection go on in what holds it.
        let rest = match &mut node {
            Node::Map(block) | Node::Seq(block) => {
                let indent = block.indent;
                block
                    .items
                    .pop_if(|last| {
                        last.sep.is_none()
                            && last.value.is_none()
                            && !last.start.is_empty()
                            && all_empty(&last.start)
                            && (indent == 0
                                || last.start.iter().all(|token| {
                                    token.kind != Kind::Comment || token.indent < indent
                                }))
                    })
                    .map(|last| last.start)
            }
            _ => None,
        };
        // Put back where what holds it takes no such lines.
        let restore = |node: &mut Node, rest: Option<Vec<Tok>>| {
            if let (Node::Map(block) | Node::Seq(block), Some(start)) = (node, rest) {
                block.items.push(Item {
                    start,
                    ..Item::default()
                });
            }
        };
        match top {
            Node::Document(document) => {
                document.value = Some(node);
                if rest.is_some() {
                    document.end = rest;
                }
            }
            Node::BlockScalar(scalar) => {
                if let Node::Error(token, _) = node {
                    scalar.props.push(token);
                }
            }
            Node::Map(map) => {
                let Some(item) = map.items.last_mut() else {
                    return;
                };
                if item.value.is_some() {
                    restore(&mut node, rest);
                    map.items.push(Item {
                        key: Some(node),
                        sep: Some(Vec::new()),
                        ..Item::default()
                    });
                    self.on_key_line = true;
                    return;
                }
                if item.sep.is_none() {
                    restore(&mut node, rest);
                    item.key = Some(node);
                    item.sep = Some(Vec::new());
                    self.on_key_line = !item.explicit_key;
                    return;
                }
                item.value = Some(node);
                if let Some(start) = rest {
                    map.items.push(Item {
                        start,
                        ..Item::default()
                    });
                }
            }
            Node::Seq(seq) => {
                let Some(item) = seq.items.last_mut() else {
                    return;
                };
                if item.value.is_some() {
                    seq.items.push(Item {
                        value: Some(node),
                        ..Item::default()
                    });
                } else {
                    item.value = Some(node);
                }
                if let Some(start) = rest {
                    seq.items.push(Item {
                        start,
                        ..Item::default()
                    });
                }
            }
            Node::Flow(flow) => {
                restore(&mut node, rest);
                match flow.items.last_mut() {
                    Some(item) if item.value.is_none() => {
                        if item.sep.is_some() {
                            item.value = Some(node);
                        } else {
                            item.key = Some(node);
                            item.sep = Some(Vec::new());
                        }
                    }
                    _ => flow.items.push(Item {
                        key: Some(node),
                        sep: Some(Vec::new()),
                        ..Item::default()
                    }),
                }
            }
            Node::Flat(_) | Node::DocEnd(..) | Node::Error(..) => {
                restore(&mut node, rest);
                self.pop(None);
                self.pop(Some(node));
            }
        }
    }

    fn stream(&mut self) {
        let token = self.token();
        match self.kind {
            Kind::Directive => self.give(Given::Directive(token)),
            Kind::ByteOrderMark | Kind::Space | Kind::Comment | Kind::Newline => {
                self.give(Given::Between);
            }
            Kind::DocMode | Kind::DocStart => {
                let start = if self.kind == Kind::DocStart {
                    vec![token]
                } else {
                    Vec::new()
                };
                self.push(Node::Document(Box::new(Document {
                    offset: self.offset,
                    start,
                    value: None,
                    end: None,
                })));
            }
            kind => self.give(Given::Error(token, Wrong::InStream(kind))),
        }
    }

    /// Whether the document ends before this token, as the next three: what is on top is popped
    /// and the token given again.
    fn document(&mut self) -> bool {
        let token = self.token();
        let Some(Node::Document(document)) = self.stack.last_mut() else {
            return false;
        };
        if document.value.is_some() {
            return self.line_end();
        }
        match self.kind {
            Kind::DocStart => {
                if !all_empty(&document.start) {
                    return true;
                }
                document.start.push(token);
                return false;
            }
            Kind::Anchor | Kind::Tag | Kind::Space | Kind::Comment | Kind::Newline => {
                document.start.push(token);
                return false;
            }
            _ => {}
        }
        match self.start_block_value() {
            Some(value) => self.push(value),
            None => self.give(Given::Error(token, Wrong::InDocument(self.kind))),
        }
        false
    }

    /// `getPrevProps`: what stands before the first key of a map that starts in what is `down`
    /// from the top of the stack.
    fn props_before(&mut self, down: usize) -> Vec<Tok> {
        let Some(at) = self.stack.len().checked_sub(down) else {
            return Vec::new();
        };
        match &mut self.stack[at] {
            Node::Document(document) => first_key_props(&mut document.start),
            Node::Map(map) => match map.items.last_mut() {
                Some(item) => first_key_props(item.sep.as_mut().unwrap_or(&mut item.start)),
                None => Vec::new(),
            },
            Node::Seq(seq) => match seq.items.last_mut() {
                Some(item) => first_key_props(&mut item.start),
                None => Vec::new(),
            },
            _ => Vec::new(),
        }
    }

    /// What was built turns out to be the first key of a map.
    fn as_first_key(&mut self, start: Vec<Tok>, sep: Vec<Tok>) {
        let Some(key) = self.stack.pop() else { return };
        self.on_key_line = true;
        self.stack.push(Node::Map(Block {
            offset: key.offset(),
            indent: key.indent().unwrap_or(0),
            items: vec![Item {
                start,
                key: Some(key),
                sep: Some(sep),
                ..Item::default()
            }],
        }));
    }

    fn scalar(&mut self) -> bool {
        if self.kind != Kind::MapValue {
            return self.line_end();
        }
        let start = self.props_before(2);
        let token = self.token();
        let mut sep = match self.stack.last_mut() {
            Some(Node::Flat(flat)) => flat.end.take().unwrap_or_default(),
            _ => Vec::new(),
        };
        sep.push(token);
        self.as_first_key(start, sep);
        false
    }

    /// Counts the lines that start within the token.
    fn count_lines(&mut self) {
        let text = self.slice(self.source);
        let offset = self.offset;
        self.lines.extend(
            text.iter()
                .enumerate()
                .filter(|(_, c)| **c == u('\n'))
                .map(|(at, _)| offset + at + 1),
        );
    }

    fn block_scalar(&mut self) -> bool {
        let token = self.token();
        let Some(Node::BlockScalar(scalar)) = self.stack.last_mut() else {
            return false;
        };
        match self.kind {
            Kind::Space | Kind::Comment | Kind::Newline => {
                scalar.props.push(token);
                false
            }
            Kind::Scalar => {
                scalar.start = token.start;
                scalar.len = token.len;
                self.at_new_line = true;
                self.indent = 0;
                self.count_lines();
                self.pop(None);
                false
            }
            _ => true,
        }
    }

    /// `atIndentedComment`.
    fn at_indented_comment(&self, start: &[Tok], indent: usize) -> bool {
        self.kind == Kind::Comment
            && self.indent > indent
            && start
                .iter()
                .all(|token| matches!(token.kind, Kind::Newline | Kind::Space))
    }

    /// White space, a comment or a line break in a block collection.
    fn empty_in_block(&mut self) {
        let token = self.token();
        let is_map = matches!(self.stack.last(), Some(Node::Map(_)));
        let indented = match self.stack.last() {
            Some(Node::Map(block) | Node::Seq(block)) => block
                .items
                .last()
                .is_some_and(|item| self.at_indented_comment(&item.start, block.indent)),
            _ => return,
        };
        let Some(Node::Map(block) | Node::Seq(block)) = self.stack.last_mut() else {
            return;
        };
        let count = block.items.len();
        let Some(item) = block.items.last_mut() else {
            return;
        };
        if let Some(value) = &mut item.value {
            if token.kind == Kind::Newline
                && let Some(end) = value.end_list()
                && end.last().is_some_and(|last| last.kind == Kind::Comment)
            {
                end.push(token);
            } else {
                block.items.push(Item {
                    start: vec![token],
                    ..Item::default()
                });
            }
            return;
        }
        if is_map && let Some(sep) = &mut item.sep {
            sep.push(token);
            return;
        }
        // A comment further in belongs to the value before it.
        if indented && count >= 2 {
            let start = std::mem::take(&mut item.start);
            if let Some(end) = block.items[count - 2]
                .value
                .as_mut()
                .and_then(Node::end_list)
            {
                end.extend(start);
                end.push(token);
                block.items.pop();
                return;
            }
            block.items[count - 1].start = start;
        }
        block.items[count - 1].start.push(token);
    }

    fn block_map(&mut self) -> bool {
        if self.kind == Kind::Newline {
            self.on_key_line = false;
        }
        if self.kind.is_empty() {
            self.empty_in_block();
            return false;
        }
        let token = self.token();
        let on_key_line = self.on_key_line;
        let Some(Node::Map(map)) = self.stack.last_mut() else {
            return false;
        };
        if self.indent < map.indent {
            return true;
        }
        let map_indent = map.indent;
        let Some(item) = map.items.last_mut() else {
            return false;
        };
        let at_map_indent = !on_key_line && self.indent == map_indent;
        let at_next_item = at_map_indent
            && (item.sep.is_some() || item.explicit_key)
            && token.kind != Kind::SeqItem;
        // The empty lines before the next key are that key's.
        let mut start = Vec::new();
        if at_next_item
            && item.value.is_none()
            && let Some(sep) = &mut item.sep
        {
            let mut newlines = Vec::new();
            for (at, token) in sep.iter().enumerate() {
                match token.kind {
                    Kind::Newline => newlines.push(at),
                    Kind::Space => {}
                    Kind::Comment if token.indent <= map_indent => {}
                    _ => newlines.clear(),
                }
            }
            if let Some(second) = newlines.get(1) {
                start = sep.split_off(*second);
            }
        }
        let (offset, indent) = (self.offset, self.indent);
        let block = |item: Item| {
            Node::Map(Block {
                offset,
                indent,
                items: vec![item],
            })
        };
        match token.kind {
            Kind::Anchor | Kind::Tag => {
                if at_next_item || item.value.is_some() {
                    start.push(token);
                    map.items.push(Item {
                        start,
                        ..Item::default()
                    });
                    self.on_key_line = true;
                } else if let Some(sep) = &mut item.sep {
                    sep.push(token);
                } else {
                    item.start.push(token);
                }
                false
            }
            Kind::ExplicitKey => {
                if item.sep.is_none() && !item.explicit_key {
                    item.start.push(token);
                    item.explicit_key = true;
                } else if at_next_item || item.value.is_some() {
                    start.push(token);
                    map.items.push(Item {
                        start,
                        explicit_key: true,
                        ..Item::default()
                    });
                } else {
                    let inner = block(Item {
                        start: vec![token],
                        explicit_key: true,
                        ..Item::default()
                    });
                    self.push(inner);
                }
                self.on_key_line = true;
                false
            }
            Kind::MapValue => {
                let keyless = |start: Vec<Tok>| Item {
                    start,
                    sep: Some(vec![token]),
                    ..Item::default()
                };
                let mut inner = None;
                if item.explicit_key {
                    match &mut item.sep {
                        None if includes(&item.start, Kind::Newline) => {
                            item.key = None;
                            item.sep = Some(vec![token]);
                        }
                        None => inner = Some(keyless(first_key_props(&mut item.start))),
                        Some(_) if item.value.is_some() => map.items.push(keyless(Vec::new())),
                        Some(sep) if includes(sep, Kind::MapValue) => inner = Some(keyless(start)),
                        Some(sep)
                            if is_flow_token(item.key.as_ref())
                                && !includes(sep, Kind::Newline) =>
                        {
                            sep.push(token);
                            inner = Some(Item {
                                start: first_key_props(&mut item.start),
                                key: item.key.take(),
                                sep: item.sep.take(),
                                ..Item::default()
                            });
                        }
                        Some(sep) => {
                            sep.extend(start);
                            sep.push(token);
                        }
                    }
                } else {
                    match &mut item.sep {
                        None => {
                            item.key = None;
                            item.sep = Some(vec![token]);
                        }
                        Some(_) if item.value.is_some() || at_next_item => {
                            map.items.push(keyless(start));
                        }
                        Some(sep) if includes(sep, Kind::MapValue) => {
                            inner = Some(keyless(Vec::new()));
                        }
                        Some(sep) => sep.push(token),
                    }
                }
                if let Some(inner) = inner {
                    let inner = block(inner);
                    self.push(inner);
                }
                self.on_key_line = true;
                false
            }
            kind if kind.is_flow_scalar() => {
                let flat = flat(self.text, token);
                if at_next_item || item.value.is_some() {
                    map.items.push(Item {
                        start,
                        key: Some(flat),
                        sep: Some(Vec::new()),
                        ..Item::default()
                    });
                    self.on_key_line = true;
                } else if item.sep.is_some() {
                    self.push(flat);
                } else {
                    item.key = Some(flat);
                    item.sep = Some(Vec::new());
                    self.on_key_line = true;
                }
                self.count_lines();
                false
            }
            _ => {
                let Some(value) = self.start_block_value() else {
                    return true;
                };
                let Some(Node::Map(map)) = self.stack.last_mut() else {
                    return false;
                };
                let seq_on_key_line = map.items.last().is_some_and(|item| {
                    !item.explicit_key
                        && item
                            .sep
                            .as_ref()
                            .is_some_and(|sep| !includes(sep, Kind::Newline))
                });
                if matches!(value, Node::Seq(_)) {
                    if seq_on_key_line {
                        let token = self.token_of(Kind::Error);
                        self.pop(Some(Node::Error(token, Wrong::SeqOnKeyLine)));
                        return false;
                    }
                } else if at_map_indent {
                    map.items.push(Item {
                        start,
                        ..Item::default()
                    });
                }
                self.push(value);
                false
            }
        }
    }

    fn block_seq(&mut self) -> bool {
        if self.kind.is_empty() {
            self.empty_in_block();
            return false;
        }
        let token = self.token();
        let Some(Node::Seq(seq)) = self.stack.last_mut() else {
            return false;
        };
        let seq_indent = seq.indent;
        let Some(item) = seq.items.last_mut() else {
            return false;
        };
        match token.kind {
            Kind::Anchor | Kind::Tag if item.value.is_none() && self.indent > seq_indent => {
                item.start.push(token);
                return false;
            }
            Kind::SeqItem if self.indent == seq_indent => {
                if item.value.is_some() || includes(&item.start, Kind::SeqItem) {
                    seq.items.push(Item {
                        start: vec![token],
                        ..Item::default()
                    });
                } else {
                    item.start.push(token);
                }
                return false;
            }
            _ => {}
        }
        if self.indent > seq_indent
            && let Some(value) = self.start_block_value()
        {
            self.push(value);
            return false;
        }
        true
    }

    fn flow_collection(&mut self) -> bool {
        if self.kind == Kind::FlowErrorEnd {
            loop {
                self.pop(None);
                if self.stopped || !matches!(self.stack.last(), Some(Node::Flow(_))) {
                    return false;
                }
            }
        }
        let token = self.token();
        let parent = self.stack.len().checked_sub(2).map(|at| &self.stack[at]);
        // Whether what holds it is a block map: at which indentation, and whether at a value.
        let in_map = match parent {
            Some(Node::Map(map)) => Some((
                map.indent,
                map.items.last().is_some_and(|item| item.sep.is_some()),
            )),
            _ => None,
        };
        let in_flow = matches!(parent, Some(Node::Flow(_)));
        let Some(Node::Flow(flow)) = self.stack.last_mut() else {
            return false;
        };
        if !flow.end.is_empty() {
            if in_map.is_some_and(|(indent, at_value)| {
                (token.kind == Kind::MapValue && indent == flow.indent)
                    || (token.kind == Kind::Newline && !at_value)
            }) {
                return true;
            }
            if token.kind == Kind::MapValue && !in_flow {
                fix_flow_items(flow);
                let mut sep = flow.end.split_off(1);
                sep.push(token);
                let start = self.props_before(2);
                self.as_first_key(start, sep);
                return false;
            }
            return self.line_end();
        }
        let item = flow.items.last_mut();
        match token.kind {
            Kind::Comma | Kind::ExplicitKey => match item {
                Some(item) if item.sep.is_none() => item.start.push(token),
                _ => flow.items.push(Item {
                    start: vec![token],
                    ..Item::default()
                }),
            },
            Kind::MapValue => match item {
                Some(item) if item.value.is_none() => match &mut item.sep {
                    Some(sep) => sep.push(token),
                    None => {
                        item.key = None;
                        item.sep = Some(vec![token]);
                    }
                },
                _ => flow.items.push(Item {
                    sep: Some(vec![token]),
                    ..Item::default()
                }),
            },
            Kind::Space | Kind::Comment | Kind::Newline | Kind::Anchor | Kind::Tag => match item {
                Some(item) if item.value.is_none() => match &mut item.sep {
                    Some(sep) => sep.push(token),
                    None => item.start.push(token),
                },
                _ => flow.items.push(Item {
                    start: vec![token],
                    ..Item::default()
                }),
            },
            kind if kind.is_flow_scalar() => {
                let flat = flat(self.text, token);
                match item {
                    Some(item) if item.value.is_none() => {
                        if item.sep.is_some() {
                            self.push(flat);
                        } else {
                            item.key = Some(flat);
                            item.sep = Some(Vec::new());
                        }
                    }
                    _ => flow.items.push(Item {
                        key: Some(flat),
                        sep: Some(Vec::new()),
                        ..Item::default()
                    }),
                }
                self.count_lines();
            }
            Kind::FlowMapEnd | Kind::FlowSeqEnd => flow.end.push(token),
            _ => match self.start_block_value() {
                Some(value) => self.push(value),
                None => return true,
            },
        }
        false
    }

    /// `startBlockValue`: the node that starts with this token; none when none does.
    fn start_block_value(&mut self) -> Option<Node> {
        let token = self.token();
        let (offset, indent) = (self.offset, self.indent);
        Some(match self.kind {
            kind if kind.is_flow_scalar() => {
                self.count_lines();
                flat(self.text, token)
            }
            Kind::BlockScalarHeader => Node::BlockScalar(BlockScalar {
                offset,
                indent,
                props: vec![token],
                start: 0,
                len: 0,
            }),
            Kind::FlowMapStart | Kind::FlowSeqStart => Node::Flow(Box::new(Flow {
                offset,
                indent,
                start: token,
                items: Vec::new(),
                end: Vec::new(),
            })),
            Kind::SeqItem => Node::Seq(Block {
                offset,
                indent,
                items: vec![Item {
                    start: vec![token],
                    ..Item::default()
                }],
            }),
            Kind::ExplicitKey => {
                self.on_key_line = true;
                let mut start = self.props_before(1);
                start.push(token);
                Node::Map(Block {
                    offset,
                    indent,
                    items: vec![Item {
                        start,
                        explicit_key: true,
                        ..Item::default()
                    }],
                })
            }
            Kind::MapValue => {
                self.on_key_line = true;
                let start = self.props_before(1);
                Node::Map(Block {
                    offset,
                    indent,
                    items: vec![Item {
                        start,
                        sep: Some(vec![token]),
                        ..Item::default()
                    }],
                })
            }
            _ => return None,
        })
    }

    fn document_end(&mut self) {
        if self.kind == Kind::DocMode {
            return;
        }
        let token = self.token();
        if let Some(Node::DocEnd(_, end)) = self.stack.last_mut() {
            end.get_or_insert_default().push(token);
        }
        if self.kind == Kind::Newline {
            self.pop(None);
        }
    }

    /// `lineEnd`: what stands after a value on its line.
    fn line_end(&mut self) -> bool {
        match self.kind {
            Kind::Comma
            | Kind::DocStart
            | Kind::DocEnd
            | Kind::FlowSeqEnd
            | Kind::FlowMapEnd
            | Kind::MapValue => return true,
            Kind::Newline => self.on_key_line = false,
            _ => {}
        }
        let token = self.token();
        match self.stack.last_mut() {
            Some(Node::Flat(flat)) => flat.end.get_or_insert_default().push(token),
            Some(Node::Flow(flow)) => flow.end.push(token),
            Some(Node::Document(document)) => document.end.get_or_insert_default().push(token),
            _ => {}
        }
        if self.kind == Kind::Newline {
            self.pop(None);
        }
        false
    }
}
