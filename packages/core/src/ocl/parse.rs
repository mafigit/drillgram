//! OCL read (`ocl.ts`): a text as a constraint or as one expression, or where it does not fit.
//!
//! The reference writes its grammar for Chevrotain with three tokens to look ahead, but one
//! decides everywhere (its own tables say so), so this is one procedure a rule. The first token
//! that does not fit is the answer: what was expected there is what the rule at that place takes.
//!
//! The nodes of a text are kept in one list and name each other by their places in it, so that
//! neither reading nor letting go of a long chain of operators goes into the depth.

use std::rc::Rc;

use super::lex::{Tok, Token, tokens};
use super::limits::{self, Stop};
use crate::js;

pub(crate) type Id = usize;

/// Where a text does not parse, and why: the line and column from 1, the offset from 0, in the
/// units JavaScript counts text by.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Problem {
    pub message: String,
    pub line: usize,
    pub column: usize,
    pub offset: usize,
}

/// Why a text gives no tree: it does not parse, or the core does not read it.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Unread {
    Problem(Problem),
    Stop(Stop),
}

impl From<Stop> for Unread {
    fn from(stop: Stop) -> Unread {
        Unread::Stop(stop)
    }
}

/// A variable as declared: by a let, an iterator, a parameter.
#[derive(Clone, Debug)]
pub(crate) struct Variable {
    pub name: Rc<str>,
    pub of_type: Option<Rc<str>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Op {
    Implies,
    Or,
    Xor,
    And,
    Equal,
    NotEqual,
    Less,
    Greater,
    LessEq,
    GreaterEq,
    Plus,
    Minus,
    Times,
    Over,
    Div,
    Mod,
}

impl Op {
    fn of(tok: Tok) -> Option<Op> {
        Some(match tok {
            Tok::Implies => Op::Implies,
            Tok::Or => Op::Or,
            Tok::Xor => Op::Xor,
            Tok::And => Op::And,
            Tok::Equals => Op::Equal,
            Tok::NotEq => Op::NotEqual,
            Tok::Less => Op::Less,
            Tok::Greater => Op::Greater,
            Tok::LessEq => Op::LessEq,
            Tok::GreaterEq => Op::GreaterEq,
            Tok::Plus => Op::Plus,
            Tok::Minus => Op::Minus,
            Tok::Star => Op::Times,
            Tok::Slash => Op::Over,
            Tok::Div => Op::Div,
            Tok::Mod => Op::Mod,
            _ => return None,
        })
    }

    /// How tight it binds: the levels of the grammar, `implies` the loosest.
    fn level(self) -> u8 {
        match self {
            Op::Implies => 0,
            Op::Or | Op::Xor => 1,
            Op::And => 2,
            Op::Equal | Op::NotEqual => 3,
            Op::Less | Op::Greater | Op::LessEq | Op::GreaterEq => 4,
            Op::Plus | Op::Minus => 5,
            Op::Times | Op::Over | Op::Div | Op::Mod => 6,
        }
    }

    pub fn said(self) -> &'static str {
        match self {
            Op::Implies => "implies",
            Op::Or => "or",
            Op::Xor => "xor",
            Op::And => "and",
            Op::Equal => "=",
            Op::NotEqual => "<>",
            Op::Less => "<",
            Op::Greater => ">",
            Op::LessEq => "<=",
            Op::GreaterEq => ">=",
            Op::Plus => "+",
            Op::Minus => "-",
            Op::Times => "*",
            Op::Over => "/",
            Op::Div => "div",
            Op::Mod => "mod",
        }
    }
}

/// A kind of collection; `Collection`, as written, is a bag when it is worked out.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CollectionKind {
    Set,
    Bag,
    Sequence,
    OrderedSet,
    Collection,
}

impl CollectionKind {
    fn of(said: &str) -> CollectionKind {
        match said {
            "Set" => CollectionKind::Set,
            "Bag" => CollectionKind::Bag,
            "Sequence" => CollectionKind::Sequence,
            "OrderedSet" => CollectionKind::OrderedSet,
            _ => CollectionKind::Collection,
        }
    }

    pub fn said(self) -> &'static str {
        match self {
            CollectionKind::Set => "Set",
            CollectionKind::Bag => "Bag",
            CollectionKind::Sequence => "Sequence",
            CollectionKind::OrderedSet => "OrderedSet",
            CollectionKind::Collection => "Collection",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) enum Item {
    One(Id),
    Range(Id, Id),
}

#[derive(Clone, Debug)]
pub(crate) enum Node {
    Integer(f64),
    Real(f64),
    Text(Rc<str>),
    Boolean(bool),
    Null,
    Invalid,
    Variable {
        name: Rc<str>,
        pre: bool,
    },
    Enum(Vec<Rc<str>>),
    Property {
        source: Id,
        name: Rc<str>,
        pre: bool,
    },
    /// Without a source it is called on the implicit object (`fee(30)`).
    Call {
        source: Option<Id>,
        name: Rc<str>,
        args: Vec<Id>,
        pre: bool,
    },
    Arrow {
        source: Id,
        name: Rc<str>,
        args: Vec<Id>,
    },
    Iterator {
        source: Id,
        name: Rc<str>,
        variables: Vec<Variable>,
        accumulator: Option<(Variable, Id)>,
        body: Id,
    },
    Unary {
        not: bool,
        operand: Id,
    },
    Binary {
        op: Op,
        left: Id,
        right: Id,
    },
    If {
        condition: Id,
        then: Id,
        otherwise: Id,
    },
    Let {
        variables: Vec<(Variable, Id)>,
        body: Id,
    },
    Collection {
        kind: CollectionKind,
        items: Vec<Item>,
    },
    Tuple(Vec<(Variable, Id)>),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ClauseKind {
    Inv,
    Pre,
    Post,
    Body,
    Derive,
    Init,
    Def,
}

impl ClauseKind {
    pub fn said(self) -> &'static str {
        match self {
            ClauseKind::Inv => "inv",
            ClauseKind::Pre => "pre",
            ClauseKind::Post => "post",
            ClauseKind::Body => "body",
            ClauseKind::Derive => "derive",
            ClauseKind::Init => "init",
            ClauseKind::Def => "def",
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Clause {
    pub kind: ClauseKind,
    pub name: Option<Rc<str>>,
    pub parameters: Option<Vec<Variable>>,
    pub of_type: Option<Rc<str>>,
    pub expression: Id,
}

#[derive(Clone, Debug)]
pub(crate) struct Operation {
    pub name: Rc<str>,
    pub parameters: Vec<Variable>,
    pub return_type: Option<Rc<str>>,
}

/// One `context` declaration, or the clauses of a text without one.
#[derive(Clone, Debug, Default)]
pub(crate) struct Context {
    pub classifier: Option<Rc<str>>,
    pub besides_self: Option<Rc<str>>,
    pub operation: Option<Operation>,
    pub property: Option<(Rc<str>, Rc<str>)>,
    pub clauses: Vec<Clause>,
}

/// A text read: its nodes, and the declarations of a constraint, or none of one expression.
#[derive(Debug)]
pub(crate) struct Document {
    source: String,
    nodes: Vec<(Node, usize, usize)>,
    pub contexts: Vec<Context>,
}

impl Document {
    pub fn node(&self, id: Id) -> &Node {
        &self.nodes[id].0
    }

    /// A node's text as written.
    pub fn text(&self, id: Id) -> &str {
        let (_, start, end) = &self.nodes[id];
        &self.source[*start..*end]
    }
}

/// A constraint's text (`parseOcl`): its context declarations, or the clauses alone.
pub(crate) fn parse_document(text: &str) -> Result<Document, Unread> {
    let mut parser = Parser::new(text)?;
    let contexts = parser.document()?;
    parser.all_taken()?;
    Ok(parser.read(contexts))
}

/// One expression (`parseOclExpression`), and its node.
pub(crate) fn parse_expression(text: &str) -> Result<(Document, Id), Unread> {
    let mut parser = Parser::new(text)?;
    let expression = parser.expression()?;
    parser.all_taken()?;
    Ok((parser.read(Vec::new()), expression))
}

/// The iterators of a collection: `->forAll(x | …)` declares its variables before `|`.
fn is_iterator(name: &str) -> bool {
    matches!(
        name,
        "forAll"
            | "exists"
            | "select"
            | "reject"
            | "collect"
            | "collectNested"
            | "any"
            | "one"
            | "isUnique"
            | "sortedBy"
            | "closure"
            | "iterate"
    )
}

/// A string's value: without its quotes, `''` and `\'` a quote, `\n` a new line.
fn unquote(image: &str) -> String {
    let mut out = String::with_capacity(image.len());
    let mut chars = image[1..image.len() - 1].chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\'' if chars.peek() == Some(&'\'') => {
                chars.next();
                out.push('\'');
            }
            '\\' => match chars.next() {
                Some('n') => out.push('\n'),
                Some('t') => out.push('\t'),
                Some('r') => out.push('\r'),
                Some('b') => out.push('\u{8}'),
                Some('f') => out.push('\u{c}'),
                Some(other) => out.push(other),
                None => out.push('\\'),
            },
            c => out.push(c),
        }
    }
    out
}

/// The line and column of a place in a text, from 1, and its offset: lines end at `\r\n`, `\r`, `\n`.
fn place(text: &str, at: usize) -> (usize, usize, usize) {
    let before = &text[..at];
    let mut line = 1;
    let mut from = 0;
    let bytes = before.as_bytes();
    for (i, b) in bytes.iter().enumerate() {
        if *b == b'\n' || (*b == b'\r' && bytes.get(i + 1) != Some(&b'\n')) {
            line += 1;
            from = i + 1;
        }
    }
    (line, js::length(&before[from..]) + 1, js::length(before))
}

type Read<T> = Result<T, Unread>;

struct Parser<'t> {
    text: &'t str,
    tokens: Vec<Token>,
    at: usize,
    depth: u32,
    nodes: Vec<(Node, usize, usize)>,
}

const AN_EXPRESSION: &str = "an expression";
const CLAUSES: &str = "'inv', 'pre', 'post', 'body', 'derive', 'init' or 'def'";
const A_CONSTRAINT: &str =
    "'package', 'context', 'inv', 'pre', 'post', 'body', 'derive', 'init' or 'def'";
const A_TYPE: &str = "CollectionKind, 'Tuple' or Identifier";

impl<'t> Parser<'t> {
    fn new(text: &'t str) -> Read<Parser<'t>> {
        let tokens = tokens(text).map_err(|stray| {
            let (line, column, offset) = place(text, stray.start);
            Unread::Problem(Problem {
                message: format!(
                    "found '{}', which is no part of OCL",
                    &text[stray.start..stray.end]
                ),
                line,
                column,
                offset,
            })
        })?;
        Ok(Parser {
            text,
            tokens,
            at: 0,
            depth: 0,
            nodes: Vec::new(),
        })
    }

    fn read(self, contexts: Vec<Context>) -> Document {
        Document {
            source: self.text.to_string(),
            nodes: self.nodes,
            contexts,
        }
    }

    /// The token `n` places on (`LA(1 + n)`).
    fn ahead(&self, n: usize) -> Tok {
        self.tokens.get(self.at + n).map_or(Tok::End, |t| t.tok)
    }

    fn tok(&self) -> Tok {
        self.ahead(0)
    }

    fn start(&self) -> usize {
        self.tokens
            .get(self.at)
            .map_or(self.text.len(), |t| t.start)
    }

    /// Where the last token taken ends.
    fn end(&self) -> usize {
        self.tokens[self.at - 1].end
    }

    fn image(&self) -> &'t str {
        self.tokens
            .get(self.at)
            .map_or("", |t| &self.text[t.start..t.end])
    }

    fn unexpected<T>(&self, expected: &str) -> Read<T> {
        let found = match self.tok() {
            Tok::End => "the end".to_string(),
            _ => format!("'{}'", self.image()),
        };
        // At the end it is the end of the text, the white space after its last token too.
        let (line, column, offset) = place(self.text, self.start());
        Err(Unread::Problem(Problem {
            message: format!("expected {expected} but found {found}"),
            line,
            column,
            offset,
        }))
    }

    fn take(&mut self, tok: Tok) -> Read<()> {
        if self.tok() != tok {
            return self.unexpected(tok.label());
        }
        self.at += 1;
        Ok(())
    }

    fn maybe(&mut self, tok: Tok) -> bool {
        let there = self.tok() == tok;
        self.at += usize::from(there);
        there
    }

    fn all_taken(&self) -> Read<()> {
        match self.tok() {
            Tok::End => Ok(()),
            _ => self.unexpected("the end"),
        }
    }

    fn nested<T>(&mut self, cost: u32, rule: impl FnOnce(&mut Self) -> Read<T>) -> Read<T> {
        self.depth += cost;
        if self.depth > limits::NESTING {
            return Err(limits::TOO_DEEP.into());
        }
        let read = rule(self);
        self.depth -= cost;
        read
    }

    fn node(&mut self, node: Node, start: usize) -> Id {
        self.nodes.push((node, start, self.end()));
        self.nodes.len() - 1
    }

    fn name(&mut self) -> Read<Rc<str>> {
        let image = self.image();
        self.take(Tok::Identifier)?;
        Ok(image.into())
    }

    // The declarations.

    fn document(&mut self) -> Read<Vec<Context>> {
        match self.tok() {
            Tok::Package | Tok::Context => {
                if self.maybe(Tok::Package) {
                    self.path()?;
                }
                if self.tok() != Tok::Context {
                    return self.unexpected(Tok::Context.label());
                }
                let mut contexts = Vec::new();
                while self.maybe(Tok::Context) {
                    contexts.push(self.context()?);
                }
                self.maybe(Tok::EndPackage);
                Ok(contexts)
            }
            tok if starts_clause(tok) => Ok(vec![Context {
                clauses: self.clauses()?,
                ..Context::default()
            }]),
            _ => self.unexpected(A_CONSTRAINT),
        }
    }

    fn context(&mut self) -> Read<Context> {
        let mut path = self.path()?;
        let mut operation = None;
        let mut property = None;
        let last = |path: &[Rc<str>]| path.last().expect("a path has a name").clone();
        if self.maybe(Tok::LParen) {
            let parameters = self.parameters()?;
            self.take(Tok::RParen)?;
            let return_type = match self.maybe(Tok::Colon) {
                true => Some(self.type_name()?),
                false => None,
            };
            operation = Some(Operation {
                name: last(&path),
                parameters,
                return_type,
            });
        } else if self.maybe(Tok::Colon) {
            property = Some((last(&path), self.type_name()?));
        }
        let clauses = self.clauses()?;
        // `context p : Person`: a name of one part before a type is what self is called besides.
        let mut besides_self = None;
        if path.len() == 1
            && let Some((name, of_type)) = property.take()
        {
            besides_self = Some(name);
            path = of_type
                .split("::")
                .map(|part| js::trim(part).into())
                .collect();
        }
        let back = if operation.is_some() || property.is_some() {
            2
        } else {
            1
        };
        let classifier = path.len().checked_sub(back).map(|at| path[at].clone());
        Ok(Context {
            classifier,
            besides_self,
            operation,
            property,
            clauses,
        })
    }

    fn clauses(&mut self) -> Read<Vec<Clause>> {
        if !starts_clause(self.tok()) {
            return self.unexpected(CLAUSES);
        }
        let mut clauses = Vec::new();
        while starts_clause(self.tok()) {
            clauses.push(self.clause()?);
        }
        Ok(clauses)
    }

    fn clause(&mut self) -> Read<Clause> {
        let kind = match self.tok() {
            Tok::Inv => ClauseKind::Inv,
            Tok::Pre => ClauseKind::Pre,
            Tok::Post => ClauseKind::Post,
            Tok::Body => ClauseKind::Body,
            Tok::Derive => ClauseKind::Derive,
            Tok::Init => ClauseKind::Init,
            _ => ClauseKind::Def,
        };
        self.at += 1;
        let mut name = match self.tok() {
            Tok::Identifier => Some(self.name()?),
            _ => None,
        };
        self.take(Tok::Colon)?;
        let mut parameters = None;
        let mut of_type = None;
        if kind == ClauseKind::Def {
            // A definition names what it defines, with its parameters and type, then `=`.
            name = Some(self.name()?);
            if self.maybe(Tok::LParen) {
                parameters = Some(self.parameters()?);
                self.take(Tok::RParen)?;
            }
            if self.maybe(Tok::Colon) {
                of_type = Some(self.type_name()?);
            }
            self.take(Tok::Equals)?;
        }
        let expression = self.expression()?;
        Ok(Clause {
            kind,
            name,
            parameters,
            of_type,
            expression,
        })
    }

    fn parameters(&mut self) -> Read<Vec<Variable>> {
        match self.tok() {
            Tok::Identifier => self.separated(Self::variable),
            _ => Ok(Vec::new()),
        }
    }

    /// One and more of a rule, commas between.
    fn separated<T>(&mut self, rule: fn(&mut Self) -> Read<T>) -> Read<Vec<T>> {
        let mut all = vec![rule(self)?];
        while self.maybe(Tok::Comma) {
            all.push(rule(self)?);
        }
        Ok(all)
    }

    fn variable(&mut self) -> Read<Variable> {
        let name = self.name()?;
        let of_type = match self.maybe(Tok::Colon) {
            true => Some(self.type_name()?),
            false => None,
        };
        Ok(Variable { name, of_type })
    }

    /// `name : T = expression`, of a let, a tuple, an accumulator.
    fn defined(&mut self) -> Read<(Variable, Id)> {
        let declared = self.variable()?;
        self.take(Tok::Equals)?;
        Ok((declared, self.expression()?))
    }

    /// A type as written: `Integer`, `Shop::Order`, `Set(Integer)`, `Tuple(a : Integer)`.
    fn type_name(&mut self) -> Read<Rc<str>> {
        self.nested(limits::NESTED_TYPE, |p| {
            let start = p.start();
            match p.tok() {
                Tok::Kind => {
                    p.at += 1;
                    p.take(Tok::LParen)?;
                    p.type_name()?;
                    p.take(Tok::RParen)?;
                }
                Tok::Tuple => {
                    p.at += 1;
                    p.take(Tok::LParen)?;
                    p.parameters()?;
                    p.take(Tok::RParen)?;
                }
                Tok::Identifier => {
                    p.path()?;
                }
                _ => return p.unexpected(A_TYPE),
            }
            Ok(p.text[start..p.end()].into())
        })
    }

    fn path(&mut self) -> Read<Vec<Rc<str>>> {
        let mut path = vec![self.name()?];
        while self.maybe(Tok::DoubleColon) {
            path.push(self.name()?);
        }
        Ok(path)
    }

    // The expressions.

    /// The levels of binary operators, each from the left: an operator waits with what is left of
    /// it until one that binds as loosely follows what is right of it.
    fn expression(&mut self) -> Read<Id> {
        self.nested(limits::NESTED_EXPRESSION, |p| {
            let mut waiting: Vec<(usize, Id, Op)> = Vec::new();
            loop {
                let mut start = p.start();
                let mut value = p.unary()?;
                let op = Op::of(p.tok());
                while let Some((from, left, before)) = waiting
                    .pop_if(|(_, _, before)| op.is_none_or(|op| before.level() >= op.level()))
                {
                    let node = Node::Binary {
                        op: before,
                        left,
                        right: value,
                    };
                    value = p.node(node, from);
                    start = from;
                }
                let Some(op) = op else {
                    return Ok(value);
                };
                waiting.push((start, value, op));
                p.at += 1;
            }
        })
    }

    /// `-` and `not` bind tighter than any binary operator, looser than `.` and `->`.
    fn unary(&mut self) -> Read<Id> {
        let mut signs = Vec::new();
        while let tok @ (Tok::Minus | Tok::Not) = self.tok() {
            signs.push((tok == Tok::Not, self.start()));
            self.at += 1;
        }
        let cost = u32::try_from(signs.len()).unwrap_or(u32::MAX / 2) * limits::NESTED_SIGN;
        self.nested(cost, |p| {
            let mut value = p.postfix()?;
            for (not, start) in signs.into_iter().rev() {
                value = p.node(
                    Node::Unary {
                        not,
                        operand: value,
                    },
                    start,
                );
            }
            Ok(value)
        })
    }

    fn arguments(&mut self) -> Read<Vec<Id>> {
        if !starts_expression(self.tok()) {
            return Ok(Vec::new());
        }
        self.separated(Self::expression)
    }

    /// `@pre`, when it is there.
    fn at_pre(&mut self) -> Read<bool> {
        if !self.maybe(Tok::At) {
            return Ok(false);
        }
        self.take(Tok::Pre)?;
        Ok(true)
    }

    fn postfix(&mut self) -> Read<Id> {
        let start = self.start();
        let mut source = self.primary()?;
        loop {
            let node = if self.maybe(Tok::Dot) {
                let name = self.name()?;
                let args = match self.maybe(Tok::LParen) {
                    true => {
                        let args = self.arguments()?;
                        self.take(Tok::RParen)?;
                        Some(args)
                    }
                    false => None,
                };
                let pre = self.at_pre()?;
                match args {
                    None => Node::Property { source, name, pre },
                    Some(args) => Node::Call {
                        source: Some(source),
                        name,
                        args,
                        pre,
                    },
                }
            } else if self.maybe(Tok::Arrow) {
                let name = self.name()?;
                self.take(Tok::LParen)?;
                let node = self.arrow(source, name)?;
                self.take(Tok::RParen)?;
                node
            } else {
                return Ok(source);
            };
            source = self.node(node, start);
        }
    }

    fn arrow(&mut self, source: Id, name: Rc<str>) -> Read<Node> {
        if is_iterator(&name) && self.declares_iterators() {
            let variables = self.separated(Self::variable)?;
            let accumulator = match self.maybe(Tok::Semicolon) {
                true => Some(self.defined()?),
                false => None,
            };
            self.take(Tok::Pipe)?;
            let body = self.expression()?;
            return Ok(Node::Iterator {
                source,
                name,
                variables,
                accumulator,
                body,
            });
        }
        let args = self.arguments()?;
        // An iterator without variables iterates over an implicit one (`->select(total > 0)`).
        if is_iterator(&name)
            && let [body] = args[..]
        {
            return Ok(Node::Iterator {
                source,
                name,
                variables: Vec::new(),
                accumulator: None,
                body,
            });
        }
        Ok(Node::Arrow { source, name, args })
    }

    /// Whether the arguments of an iterator start with its variables: `x |`, `x, y : T |`, `x; acc : T = …`.
    fn declares_iterators(&self) -> bool {
        let mut at = 0;
        loop {
            if self.ahead(at) != Tok::Identifier {
                return false;
            }
            at += 1;
            if self.ahead(at) == Tok::Colon {
                at += 1;
                // A type: a path, or a kind of collection with its type in brackets.
                let mut depth = 0_usize;
                loop {
                    match self.ahead(at) {
                        Tok::End => break,
                        Tok::LParen => depth += 1,
                        Tok::RParen if depth == 0 => return false,
                        Tok::RParen => depth -= 1,
                        Tok::Identifier | Tok::DoubleColon | Tok::Kind | Tok::Tuple => {}
                        _ if depth == 0 => break,
                        _ => {}
                    }
                    at += 1;
                }
            }
            match self.ahead(at) {
                Tok::Pipe | Tok::Semicolon => return true,
                Tok::Comma => at += 1,
                _ => return false,
            }
        }
    }

    fn primary(&mut self) -> Read<Id> {
        let start = self.start();
        let image = self.image();
        // Every number the patterns take is one `Number` and Rust read alike.
        let number = || image.parse::<f64>().unwrap_or(f64::NAN);
        let node = match self.tok() {
            Tok::Integer => Node::Integer(number()),
            Tok::Real => Node::Real(number()),
            Tok::Text => Node::Text(unquote(image).into()),
            Tok::True => Node::Boolean(true),
            Tok::False => Node::Boolean(false),
            Tok::Null => Node::Null,
            Tok::Invalid => Node::Invalid,
            Tok::LParen => {
                self.at += 1;
                let inner = self.expression()?;
                self.take(Tok::RParen)?;
                return Ok(inner);
            }
            Tok::Kind => return self.collection(),
            Tok::Tuple => {
                self.at += 1;
                self.take(Tok::LCurly)?;
                let parts = self.separated(Self::defined)?;
                self.take(Tok::RCurly)?;
                return Ok(self.node(Node::Tuple(parts), start));
            }
            Tok::If => {
                self.at += 1;
                let condition = self.expression()?;
                self.take(Tok::Then)?;
                let then = self.expression()?;
                self.take(Tok::Else)?;
                let otherwise = self.expression()?;
                self.take(Tok::EndIf)?;
                let node = Node::If {
                    condition,
                    then,
                    otherwise,
                };
                return Ok(self.node(node, start));
            }
            Tok::Let => {
                self.at += 1;
                let variables = self.separated(Self::defined)?;
                self.take(Tok::In)?;
                let body = self.expression()?;
                return Ok(self.node(Node::Let { variables, body }, start));
            }
            Tok::Identifier => return self.named(),
            _ => return self.unexpected(AN_EXPRESSION),
        };
        self.at += 1;
        Ok(self.node(node, start))
    }

    /// A name, an enumeration's literal, or an operation called on the implicit object.
    fn named(&mut self) -> Read<Id> {
        let start = self.start();
        let mut path = self.path()?;
        let args = match self.maybe(Tok::LParen) {
            true => {
                let args = self.arguments()?;
                self.take(Tok::RParen)?;
                Some(args)
            }
            false => None,
        };
        let pre = self.at_pre()?;
        let node = match (path.len(), args) {
            (1, args) => {
                let name = path.remove(0);
                match args {
                    Some(args) => Node::Call {
                        source: None,
                        name,
                        args,
                        pre,
                    },
                    None => Node::Variable { name, pre },
                }
            }
            _ => Node::Enum(path),
        };
        Ok(self.node(node, start))
    }

    fn collection(&mut self) -> Read<Id> {
        let start = self.start();
        let kind = CollectionKind::of(self.image());
        self.at += 1;
        self.take(Tok::LCurly)?;
        let items = match starts_expression(self.tok()) {
            true => self.separated(|p| {
                let first = p.expression()?;
                Ok(match p.maybe(Tok::Range) {
                    true => Item::Range(first, p.expression()?),
                    false => Item::One(first),
                })
            })?,
            false => Vec::new(),
        };
        self.take(Tok::RCurly)?;
        Ok(self.node(Node::Collection { kind, items }, start))
    }
}

fn starts_clause(tok: Tok) -> bool {
    matches!(
        tok,
        Tok::Inv | Tok::Pre | Tok::Post | Tok::Body | Tok::Derive | Tok::Init | Tok::Def
    )
}

fn starts_expression(tok: Tok) -> bool {
    matches!(
        tok,
        Tok::Minus
            | Tok::Not
            | Tok::Integer
            | Tok::Real
            | Tok::Text
            | Tok::True
            | Tok::False
            | Tok::Null
            | Tok::Invalid
            | Tok::LParen
            | Tok::Kind
            | Tok::Tuple
            | Tok::If
            | Tok::Let
            | Tok::Identifier
    )
}
