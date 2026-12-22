//! The parser of SysML v2's textual notation, with the KerML it uses, and of KerML's own notation
//! (`packages/model/src/sysml/text/parser.ts`): the same recursive descent, the same tries and steps
//! back, so that the tree and what it says of a text that does not read are the reference's.
//!
//! How deep a text may nest: the reference reads on until its engine's stack is full and then says
//! "The text nests too deeply to read here.", or stops in an error of its own once the text is
//! read; where that is depends on the engine and on who called it. So the core counts how deep it
//! stands and answers "not ported" well before the reference's stack ends (`DEEPEST`,
//! `DEEPEST_TREE`; measured in Node 26 on 2026-12-21: 339 brackets inside each other at the least).

use super::cst::{Child, Kind, Node, NodeId, ROOT, Token, Tree};
use super::errors::{Fault, TOO_DEEP, Unread, line_column};
use super::lexer::{KERML_KEYWORDS, SYSML_KEYWORDS, lex};
use crate::js;

/// Which notation a text is in: SysML's, or KerML's own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Language {
    Sysml,
    Kerml,
}

/// How deep the parser goes, in steps: `FULL` for an expression inside another (the reference takes
/// some 20 calls for each), `MEMBER` for a member inside another, `ELEMENT` for an element after a
/// word of its own (`then`, `return`, `variant`), one for what calls itself. The core's own stack
/// must hold too, on V8's baseline tier and on arm64, whose frames are the largest: `element`'s frame
/// is large, and `then` 2,900 deep at one step each filled it (`sysmlTextDeep.spec.ts`; measured
/// 2026-12-22, it holds about 2,800 of them, at three steps each it reads 994).
const DEEPEST: u32 = 3000;
const FULL: u32 = 20;
const MEMBER: u32 = 8;
const ELEMENT: u32 = 3;
const SMALL: u32 = 2;
/// How many nodes inside each other the tree may have: `1 + 1 + …` grows one with each `+`, which no
/// call of the parser counts; the reference walks the tree by calls.
const DEEPEST_TREE: u32 = 1000;

/// What a body may hold beyond members.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Body {
    Package,
    Default,
    Calc,
    Enum,
    Metadata,
    Interface,
    State,
}

/// What does not fit, said in words only when it is the answer.
#[derive(Clone, Debug)]
enum What {
    Words(&'static str),
    /// `Expected {0}, found …`
    Expected(std::borrow::Cow<'static, str>),
    /// `Expected a name after '.', found …`: the token after the dot.
    AfterDot,
    /// The body opened at this byte is not closed.
    Open(usize),
}

#[derive(Clone, Debug)]
struct Mismatch {
    what: What,
    /// The token found there, by its place among those that count.
    found: usize,
    offset: usize,
}

/// Why the parser stops: what it reads does not fit, or it stands too deep.
enum Stop {
    Mismatch(Mismatch),
    TooDeep,
}

type Read<T = ()> = Result<T, Stop>;

struct Checkpoint {
    p: usize,
    emitted: usize,
    depth: usize,
    count: usize,
    nodes: usize,
    steps: u32,
}

const KERML_MODIFIERS: &[&str] = &[
    "abstract",
    "in",
    "out",
    "inout",
    "derived",
    "composite",
    "portion",
    "var",
    "const",
    "end",
    "standard",
    "library",
];

fn kerml_type(keyword: &str) -> Option<&'static str> {
    Some(match keyword {
        "type" => "Type",
        "classifier" => "Classifier",
        "datatype" => "DataType",
        "class" => "Class",
        "struct" => "Structure",
        "assoc" => "Association",
        "behavior" => "Behavior",
        "function" => "Function",
        "predicate" => "Predicate",
        "interaction" => "Interaction",
        "metaclass" => "Metaclass",
        _ => return None,
    })
}

fn kerml_feature(keyword: &str) -> Option<&'static str> {
    Some(match keyword {
        "feature" => "Feature",
        "step" => "Step",
        "expr" => "Expression",
        "bool" => "BooleanExpression",
        "inv" => "Invariant",
        _ => return None,
    })
}

const KERML_DECLARATION_WORDS: &[&str] = &[
    "all",
    "typed",
    "subsets",
    "redefines",
    "references",
    "crosses",
    "ordered",
    "nonunique",
    "default",
    "conjugates",
    "disjoint",
    "unions",
    "intersects",
    "differences",
    "chains",
    "inverse",
    "featured",
];

/// The relationships written on their own, by their keyword.
fn kerml_relationship(keyword: &str) -> Option<&'static str> {
    Some(match keyword {
        "subtype" => "Specialization",
        "subclassifier" => "Subclassification",
        "typing" => "FeatureTyping",
        "subset" => "Subsetting",
        "redefinition" => "Redefinition",
        "conjugate" => "Conjugation",
        "disjoint" => "Disjoining",
        "inverse" => "FeatureInverting",
        _ => return None,
    })
}

/// The keywords a declaration of a relationship is followed by.
fn kerml_declared(keyword: &str) -> Option<&'static [&'static str]> {
    Some(match keyword {
        "specialization" => &[
            "subtype",
            "subclassifier",
            "typing",
            "subset",
            "redefinition",
        ],
        "conjugation" => &["conjugate"],
        "disjoining" => &["disjoint"],
        "inverting" => &["inverse"],
        _ => return None,
    })
}

const KERML_RELATIONSHIP_OPERATORS: &[&str] = &[
    ":>",
    "specializes",
    "subsets",
    ":",
    "typed",
    ":>>",
    "redefines",
    "~",
    "conjugates",
    "from",
    "of",
];

/// The second word of a relationship written in two: `defined by`, `disjoint from`.
fn second_word(first: &str) -> Option<&'static str> {
    Some(match first {
        "defined" | "typed" | "featured" => "by",
        "disjoint" => "from",
        "inverse" => "of",
        _ => return None,
    })
}

const VISIBILITY: &[&str] = &["public", "private", "protected"];
const MODIFIERS: &[&str] = &[
    "abstract",
    "variation",
    "individual",
    "derived",
    "constant",
    "ref",
    "end",
    "snapshot",
    "timeslice",
    "in",
    "out",
    "inout",
    "standard",
    "library",
];

/// The metaclasses of the definition and the usage a keyword makes.
fn definition_keyword(keyword: &str) -> Option<(&'static str, &'static str)> {
    Some(match keyword {
        "attribute" => ("AttributeDefinition", "AttributeUsage"),
        "enum" => ("EnumerationDefinition", "EnumerationUsage"),
        "occurrence" => ("OccurrenceDefinition", "OccurrenceUsage"),
        "item" => ("ItemDefinition", "ItemUsage"),
        "part" => ("PartDefinition", "PartUsage"),
        "port" => ("PortDefinition", "PortUsage"),
        "connection" => ("ConnectionDefinition", "ConnectionUsage"),
        "flow" => ("FlowDefinition", "FlowUsage"),
        "interface" => ("InterfaceDefinition", "InterfaceUsage"),
        "allocation" => ("AllocationDefinition", "AllocationUsage"),
        "action" => ("ActionDefinition", "ActionUsage"),
        "calc" => ("CalculationDefinition", "CalculationUsage"),
        "state" => ("StateDefinition", "StateUsage"),
        "constraint" => ("ConstraintDefinition", "ConstraintUsage"),
        "requirement" => ("RequirementDefinition", "RequirementUsage"),
        "concern" => ("ConcernDefinition", "ConcernUsage"),
        "case" => ("CaseDefinition", "CaseUsage"),
        "analysis" => ("AnalysisCaseDefinition", "AnalysisCaseUsage"),
        "verification" => ("VerificationCaseDefinition", "VerificationCaseUsage"),
        "use" => ("UseCaseDefinition", "UseCaseUsage"),
        "view" => ("ViewDefinition", "ViewUsage"),
        "viewpoint" => ("ViewpointDefinition", "ViewpointUsage"),
        "rendering" => ("RenderingDefinition", "RenderingUsage"),
        "metadata" => ("MetadataDefinition", "MetadataUsage"),
        _ => return None,
    })
}

/// The keywords of the definitions whose body ends in a result expression (of `CALC_KEYWORDS`,
/// those that have a definition).
const CALC_KEYWORDS: &[&str] = &[
    "calc",
    "constraint",
    "requirement",
    "concern",
    "case",
    "analysis",
    "verification",
    "use",
    "viewpoint",
];

const ACTION_NODE_KEYWORDS: &[&str] = &[
    "send",
    "accept",
    "assign",
    "terminate",
    "if",
    "while",
    "loop",
    "for",
];

fn control_node(keyword: &str) -> Option<&'static str> {
    Some(match keyword {
        "merge" => "MergeNode",
        "decide" => "DecisionNode",
        "join" => "JoinNode",
        "fork" => "ForkNode",
        _ => return None,
    })
}

/// The operators of KerML's expressions by precedence, loosest first.
const BINARY_LEVELS: &[&[&str]] = &[
    &["??"],
    &["implies"],
    &["or", "|"],
    &["xor"],
    &["and", "&"],
    &["==", "!=", "===", "!=="],
    CLASSIFICATION_OPERATORS,
    &["<", ">", "<=", ">="],
    &[".."],
    &["+", "-"],
    &["*", "/", "%"],
    &["**", "^"],
];
const CLASSIFICATION_OPERATORS: &[&str] = &["istype", "hastype", "@", "as", "@@", "meta"];
const CLASSIFICATION_LEVEL: usize = 6;
const ADDITIVE_LEVEL: usize = 9;
const EXPONENT_LEVEL: usize = 11;
const UNARY_OPERATORS: &[&str] = &["+", "-", "~", "not"];
const EXPRESSION_KEYWORDS: &[&str] = &[
    "true", "false", "null", "new", "if", "not", "all", "istype", "hastype", "as",
];
/// `EXPRESSION_SYMBOLS` but the `@`, which starts metadata in a body.
const EXPRESSION_SYMBOLS: &[&str] = &["(", "{", "-", "+", "~", "*", "$"];

/// The words a usage's declaration goes on with, and a payload's.
const DECLARATION_WORDS: &[&str] = &[
    "defined",
    "subsets",
    "redefines",
    "references",
    "crosses",
    "ordered",
    "nonunique",
    "default",
];

struct Parser<'t> {
    text: &'t str,
    tokens: Vec<Token>,
    /// The tokens that are not trivia.
    significant: Vec<usize>,
    p: usize,
    /// The first token not yet in the tree.
    emitted: usize,
    nodes: Vec<Node>,
    stack: Vec<NodeId>,
    furthest: Option<Mismatch>,
    kerml: bool,
    /// How deep the parser stands (`DEEPEST`).
    steps: u32,
}

/// `parseSysmlTree`: the concrete syntax tree of a text, or where it does not read.
pub fn parse_tree(text: &str, language: Language) -> Result<Tree, Fault> {
    let kerml = language == Language::Kerml;
    let tokens = lex(
        text,
        if kerml {
            KERML_KEYWORDS
        } else {
            SYSML_KEYWORDS
        },
    )
    .map_err(Fault::Unread)?;
    let significant = (0..tokens.len())
        .filter(|i| !tokens[*i].kind.is_trivia())
        .collect();
    let mut parser = Parser {
        text,
        tokens,
        significant,
        p: 0,
        emitted: 0,
        nodes: vec![node("Root", 0)],
        stack: vec![ROOT],
        furthest: None,
        kerml,
        steps: 0,
    };
    while !parser.at_end() {
        match parser.member(Body::Package) {
            Ok(()) => {}
            Err(Stop::TooDeep) => return Err(TOO_DEEP),
            Err(Stop::Mismatch(error)) => {
                let worst = parser
                    .furthest
                    .take()
                    .filter(|furthest| furthest.offset > error.offset)
                    .unwrap_or(error);
                return Err(Fault::Unread(Unread {
                    message: parser.said(&worst),
                    offset: worst.offset,
                }));
            }
        }
    }
    for i in parser.emitted..parser.tokens.len() {
        parser.nodes[ROOT].children.push(Child::Token(i));
    }
    parser.nodes[ROOT].end = text.len();
    let deepest = parser.depth_of(ROOT);
    parser.nodes[ROOT].depth = deepest;
    if deepest > DEEPEST_TREE {
        return Err(TOO_DEEP);
    }
    Ok(Tree {
        text: text.into(),
        tokens: parser.tokens,
        nodes: parser.nodes,
    })
}

fn node(kind: &'static str, offset: usize) -> Node {
    Node {
        kind,
        children: Vec::new(),
        offset,
        end: offset,
        element: false,
        depth: 1,
    }
}

impl<'t> Parser<'t> {
    // ---- Tokens ------------------------------------------------------------------------------

    /// The token k ahead that counts; none past the end of the text.
    fn peek(&self, k: usize) -> Option<Token> {
        self.significant.get(self.p + k).map(|i| self.tokens[*i])
    }

    /// Its kind and text; past the end an empty symbol, as the reference's.
    fn ahead(&self, k: usize) -> (Kind, &'t str) {
        self.peek(k).map_or((Kind::Symbol, ""), |token| {
            (token.kind, &self.text[token.start..token.end])
        })
    }

    fn offset(&self, k: usize) -> usize {
        self.peek(k).map_or(self.text.len(), |token| token.start)
    }

    fn at_end(&self) -> bool {
        self.p >= self.significant.len()
    }

    /// The keyword or symbol k ahead; nothing for any other token.
    fn word(&self, k: usize) -> &'t str {
        match self.ahead(k) {
            (Kind::Keyword | Kind::Symbol, text) => text,
            _ => "",
        }
    }

    fn at(&self, text: &str) -> bool {
        self.word(0) == text
    }

    fn at_k(&self, text: &str, k: usize) -> bool {
        self.word(k) == text
    }

    fn at_any(&self, texts: &[&str]) -> bool {
        texts.contains(&self.word(0))
    }

    fn at_name(&self, k: usize) -> bool {
        self.ahead(k).0 == Kind::Name
    }

    fn top(&mut self) -> &mut Node {
        let top = *self.stack.last().expect("the root is open");
        &mut self.nodes[top]
    }

    fn flush(&mut self) {
        let next = self
            .significant
            .get(self.p)
            .copied()
            .unwrap_or(self.tokens.len());
        let emitted = self.emitted;
        self.top()
            .children
            .extend((emitted..next).map(Child::Token));
        self.emitted = next;
    }

    fn bump(&mut self) -> Read<&'t str> {
        let Some(&index) = self.significant.get(self.p) else {
            return Err(self.words("Expected more, found the end of the text."));
        };
        self.flush();
        self.top().children.push(Child::Token(index));
        self.emitted = index + 1;
        self.p += 1;
        Ok(&self.text[self.tokens[index].start..self.tokens[index].end])
    }

    fn expect(&mut self, text: &str) -> Read {
        if !self.at(text) {
            return Err(self.expected(format!("'{text}'")));
        }
        self.bump().map(drop)
    }

    fn eat(&mut self, text: &str) -> Read<bool> {
        if !self.at(text) {
            return Ok(false);
        }
        self.bump().map(|_| true)
    }

    fn expect_name(&mut self) -> Read {
        if !self.at_name(0) {
            return Err(self.expected("a name"));
        }
        self.bump().map(drop)
    }

    // ---- Nodes -------------------------------------------------------------------------------

    fn open(&mut self, kind: &'static str) -> NodeId {
        self.flush();
        let offset = self.offset(0);
        let id = self.nodes.len();
        self.nodes.push(node(kind, offset));
        self.top().children.push(Child::Node(id));
        self.stack.push(id);
        id
    }

    fn close(&mut self) -> NodeId {
        let id = self.stack.pop().expect("a node is open");
        let ends = self.nodes[id]
            .children
            .first()
            .zip(self.nodes[id].children.last());
        if let Some((first, last)) = ends {
            let (offset, end) = (self.span(*first).0, self.span(*last).1);
            self.nodes[id].offset = offset;
            self.nodes[id].end = end;
        }
        let depth = self.depth_of(id);
        self.nodes[id].depth = depth;
        id
    }

    fn span(&self, child: Child) -> (usize, usize) {
        match child {
            Child::Token(at) => (self.tokens[at].start, self.tokens[at].end),
            Child::Node(id) => (self.nodes[id].offset, self.nodes[id].end),
        }
    }

    fn depth_of(&self, id: NodeId) -> u32 {
        let inside = self.nodes[id].children.iter().map(|child| match child {
            Child::Node(id) => self.nodes[*id].depth,
            Child::Token(_) => 0,
        });
        1 + inside.max().unwrap_or(0)
    }

    /// Where the next node starts among the children of the current one.
    fn mark(&mut self) -> usize {
        self.flush();
        self.top().children.len()
    }

    /// Puts the children since `mark` into a new node, left open.
    fn wrap(&mut self, mark: usize, kind: &'static str) {
        let children = self.top().children.split_off(mark);
        let id = self.nodes.len();
        self.nodes.push(Node {
            children,
            ..node(kind, 0)
        });
        self.top().children.push(Child::Node(id));
        self.stack.push(id);
    }

    /// A node with what `parse` reads in it.
    fn node(&mut self, kind: &'static str, parse: impl FnOnce(&mut Self) -> Read) -> Read<NodeId> {
        self.open(kind);
        parse(self)?;
        Ok(self.close())
    }

    // ---- Errors and trying -------------------------------------------------------------------

    /// `describe`, `mismatch` and `expected`, as the words they make; none where the reference cuts
    /// a character in two.
    fn said(&self, mismatch: &Mismatch) -> Option<String> {
        let found = |at: usize| match self.significant.get(at) {
            None => Some("the end of the text".to_string()),
            Some(i) => {
                let text = &self.text[self.tokens[*i].start..self.tokens[*i].end];
                if js::length(text) > 24 {
                    js::slice_utf16(text, 21).map(|cut| format!("'{cut}…'"))
                } else {
                    Some(format!("'{text}'"))
                }
            }
        };
        Some(match &mismatch.what {
            What::Words(words) => (*words).to_string(),
            What::Expected(what) => format!("Expected {what}, found {}.", found(mismatch.found)?),
            What::AfterDot => {
                format!(
                    "Expected a name after '.', found {}.",
                    found(mismatch.found)?
                )
            }
            What::Open(open) => {
                let (line, column) = line_column(self.text, *open);
                format!(
                    "Expected '}}' to close the '{{' at line {line}, column {column}, found the end of the text."
                )
            }
        })
    }

    fn mismatch(&self, what: What, k: usize) -> Stop {
        Stop::Mismatch(Mismatch {
            what,
            found: self.p + k,
            offset: self.offset(k),
        })
    }

    fn words(&self, words: &'static str) -> Stop {
        self.mismatch(What::Words(words), 0)
    }

    fn expected(&self, what: impl Into<std::borrow::Cow<'static, str>>) -> Stop {
        self.mismatch(What::Expected(what.into()), 0)
    }

    fn save(&mut self) -> Checkpoint {
        Checkpoint {
            p: self.p,
            emitted: self.emitted,
            depth: self.stack.len(),
            count: self.top().children.len(),
            nodes: self.nodes.len(),
            steps: self.steps,
        }
    }

    fn restore(&mut self, checkpoint: &Checkpoint) {
        self.stack.truncate(checkpoint.depth);
        self.top().children.truncate(checkpoint.count);
        self.nodes.truncate(checkpoint.nodes);
        self.p = checkpoint.p;
        self.emitted = checkpoint.emitted;
        self.steps = checkpoint.steps;
    }

    /// Runs `parse`; when it does not fit or says no, steps back to where it started.
    fn attempt(&mut self, parse: impl FnOnce(&mut Self) -> Read<bool>) -> Read<bool> {
        let checkpoint = self.save();
        match parse(self) {
            Ok(true) => return Ok(true),
            Ok(false) => {}
            Err(Stop::TooDeep) => return Err(Stop::TooDeep),
            Err(Stop::Mismatch(error)) => {
                if self
                    .furthest
                    .as_ref()
                    .is_none_or(|furthest| error.offset > furthest.offset)
                {
                    self.furthest = Some(error);
                }
            }
        }
        self.restore(&checkpoint);
        Ok(false)
    }

    /// Goes `steps` deeper for what `parse` reads.
    fn deeper<T>(&mut self, steps: u32, parse: impl FnOnce(&mut Self) -> Read<T>) -> Read<T> {
        if self.steps + steps > DEEPEST {
            return Err(Stop::TooDeep);
        }
        self.steps += steps;
        let read = parse(self)?;
        self.steps -= steps;
        Ok(read)
    }

    // ---- Names -------------------------------------------------------------------------------

    fn at_qualified_name(&self, k: usize) -> bool {
        self.at_name(k) || (self.at_k("$", k) && self.at_k("::", k + 1))
    }

    /// `A::B::C`, or `$::A` from the root: stops before `::*` and `::**` of an import.
    fn qualified_name(&mut self) -> Read {
        self.open("QualifiedName");
        if self.eat("$")? {
            self.expect("::")?;
        }
        self.expect_name()?;
        while self.at("::") && self.at_name(1) {
            self.bump()?;
            self.bump()?;
        }
        self.close();
        Ok(())
    }

    /// A qualified name, or a feature chain of them: `vehicle.engine::mass`.
    fn name_or_chain(&mut self) -> Read {
        let start = self.mark();
        self.qualified_name()?;
        if !(self.at(".") && self.at_qualified_name(1)) {
            return Ok(());
        }
        self.wrap(start, "FeatureChain");
        while self.at(".") && self.at_qualified_name(1) {
            self.bump()?;
            self.qualified_name()?;
        }
        self.close();
        Ok(())
    }

    /// `<x>`: a short name.
    fn at_short_name(&self) -> bool {
        self.at("<") && self.at_name(1) && self.at_k(">", 2)
    }

    /// `<shortName> name`, either part optional: false when neither is there.
    fn identification(&mut self) -> Read<bool> {
        let short = self.at_short_name();
        if !short && !self.at_name(0) {
            return Ok(false);
        }
        self.open("Identification");
        if short {
            self.bump()?;
            self.bump()?;
            self.bump()?;
        }
        if self.at_name(0) {
            self.bump()?;
        }
        self.close();
        Ok(true)
    }

    // ---- Members -----------------------------------------------------------------------------

    fn body(&mut self, context: Body) -> Read {
        self.body_of(context, false)
    }

    fn body_of(&mut self, context: Body, parallel: bool) -> Read {
        self.open("Body");
        if parallel {
            self.eat("parallel")?;
        }
        if self.at(";") {
            self.bump()?;
        } else if self.at("{") {
            let open = self.offset(0);
            self.bump()?;
            self.members(context, open)?;
            self.bump()?;
        } else {
            return Err(self.expected("';' or a body in '{ }'"));
        }
        self.close();
        Ok(())
    }

    /// The members up to the `}` that closes the `{` at `open`, left to be read.
    fn members(&mut self, context: Body, open: usize) -> Read {
        while !self.at("}") {
            if self.at_end() {
                return Err(self.mismatch(What::Open(open), 0));
            }
            if context == Body::Calc
                && self.can_start_expression()
                && self.attempt(Self::result_expression)?
            {
                break;
            }
            self.member(context)?;
        }
        Ok(())
    }

    fn can_start_expression(&self) -> bool {
        match self.ahead(0) {
            (Kind::Name | Kind::String | Kind::Integer | Kind::Real, _) => true,
            (Kind::Keyword, text) => EXPRESSION_KEYWORDS.contains(&text),
            (Kind::Symbol, text) => EXPRESSION_SYMBOLS.contains(&text),
            _ => false,
        }
    }

    /// The expression at the end of a calculation's body: it must be followed by the `}`.
    fn result_expression(&mut self) -> Read<bool> {
        self.open("ResultExpression");
        self.expression()?;
        self.close();
        Ok(self.at("}"))
    }

    /// One member of a namespace or a body, with its visibility, membership and modifiers.
    fn member(&mut self, context: Body) -> Read {
        if self.ahead(0).0 == Kind::Comment {
            let id = self.node("Comment", |p| p.bump().map(drop))?;
            self.nodes[id].element = true;
            return Ok(());
        }
        let id = self.open("Element");
        self.nodes[id].element = true;
        if self.at_any(VISIBILITY) {
            self.bump()?;
        }
        let kind = self.deeper(MEMBER, |p| {
            if p.kerml {
                p.kerml_element(context)
            } else {
                p.element(context)
            }
        })?;
        self.nodes[id].kind = kind;
        self.close();
        Ok(())
    }

    /// The element after a word that says how it is a member: `return`, `variant`, `then`.
    fn element_after(&mut self, context: Body) -> Read<&'static str> {
        self.deeper(ELEMENT, |p| {
            if p.kerml {
                p.kerml_element(context)
            } else {
                p.element(context)
            }
        })
    }

    /// The rest of a member after its visibility; says its metaclass.
    fn element(&mut self, context: Body) -> Read<&'static str> {
        let (kind, text) = self.ahead(0);
        if kind == Kind::Comment {
            self.bump()?;
            return Ok("Comment");
        }
        if kind == Kind::Keyword {
            match text {
                "import" => {
                    self.bump()?;
                    self.eat("all")?;
                    self.import_declaration()?;
                    self.body(Body::Default)?;
                    return Ok("Import");
                }
                "expose" => {
                    self.bump()?;
                    self.import_declaration()?;
                    self.body(Body::Default)?;
                    return Ok("Expose");
                }
                "alias" => {
                    self.bump()?;
                    self.identification()?;
                    self.expect("for")?;
                    self.node("AliasTarget", Self::qualified_name)?;
                    self.body(Body::Default)?;
                    return Ok("Alias");
                }
                "filter" => {
                    self.bump()?;
                    self.node("FilterCondition", Self::expression)?;
                    self.expect(";")?;
                    return Ok("ElementFilter");
                }
                "comment" | "locale" => {
                    self.comment()?;
                    return Ok("Comment");
                }
                "doc" => {
                    self.bump()?;
                    self.identification()?;
                    self.locale()?;
                    self.expect_comment()?;
                    return Ok("Documentation");
                }
                "rep" | "language" => {
                    if self.eat("rep")? {
                        self.identification()?;
                    }
                    self.expect("language")?;
                    self.expect_string()?;
                    self.expect_comment()?;
                    return Ok("TextualRepresentation");
                }
                "variant" => {
                    self.bump()?;
                    if self.at_qualified_name(0) {
                        self.reference_subsetting()?;
                        self.specializations(false)?;
                        self.body(Body::Default)?;
                        return Ok("ReferenceUsage");
                    }
                    return self.element_after_in_sysml(context);
                }
                "return" => {
                    self.bump()?;
                    return self.element_after_in_sysml(context);
                }
                "subject" | "actor" | "stakeholder" => {
                    self.bump()?;
                    self.prefix_metadata()?;
                    self.usage(Body::Default)?;
                    return Ok(if text == "subject" {
                        "ReferenceUsage"
                    } else {
                        "PartUsage"
                    });
                }
                "objective" => {
                    self.bump()?;
                    self.prefix_metadata()?;
                    self.usage(Body::Calc)?;
                    return Ok("RequirementUsage");
                }
                "require" | "assume" => {
                    self.bump()?;
                    return self.requirement_constraint("constraint", "ConstraintUsage");
                }
                "frame" => {
                    self.bump()?;
                    return self.requirement_constraint("concern", "ConcernUsage");
                }
                "verify" => {
                    self.bump()?;
                    return self.requirement_constraint("requirement", "RequirementUsage");
                }
                "render" => {
                    self.bump()?;
                    return self.requirement_constraint("rendering", "RenderingUsage");
                }
                "entry" | "do" | "exit" => {
                    self.bump()?;
                    if self.eat(";")? {
                        return Ok("ActionUsage");
                    }
                    return self.effect_usage(true);
                }
                "then" => {
                    self.bump()?;
                    if self.at_any(VISIBILITY) {
                        self.bump()?;
                    }
                    if self.at_qualified_name(0) || self.at("[") {
                        self.connector_end()?;
                        self.body(Body::Default)?;
                        return Ok("SuccessionAsUsage");
                    }
                    return self.element_after_in_sysml(context);
                }
                "else" => {
                    self.bump()?;
                    self.connector_end()?;
                    self.body(Body::Default)?;
                    return Ok("TransitionUsage");
                }
                "first" => return self.first_member(),
                "transition" => {
                    self.bump()?;
                    return self.transition();
                }
                "accept" => return self.accept_or_transition(),
                "if" => return self.if_or_transition(),
                "dependency" => {
                    self.dependency()?;
                    return Ok("Dependency");
                }
                _ => {}
            }
        }
        if self.at("[") && self.multiplicity_then() {
            self.multiplicity()?;
            self.expect("then")?;
            self.connector_end()?;
            self.body(Body::Default)?;
            return Ok("SuccessionAsUsage");
        }
        self.prefixed_element(context)
    }

    /// `element` again after a word of its own, one deeper: SysML's even in a KerML text, as the
    /// reference calls itself there.
    fn element_after_in_sysml(&mut self, context: Body) -> Read<&'static str> {
        self.deeper(ELEMENT, |p| p.element(context))
    }

    /// `[1] then x;`: a target succession whose source end has a multiplicity.
    fn multiplicity_then(&self) -> bool {
        let mut k = 1;
        while k < 12 && !self.at_k("]", k) && self.peek(k).is_some() {
            k += 1;
        }
        self.at_k("]", k) && self.at_k("then", k + 1)
    }

    /// The modifiers and the prefix metadata of a member, and an end's cross feature: which
    /// modifiers there are, and whether there is metadata.
    fn modifiers(&mut self, words: &[&str]) -> Read<(Vec<&'t str>, bool)> {
        let mut seen = Vec::new();
        let mut metadata = false;
        let mut cross_feature = false;
        loop {
            if self.at_any(words) {
                seen.push(self.bump()?);
            } else if self.at("#") {
                self.prefix_metadata_1()?;
                metadata = true;
            } else if seen.contains(&"end") && !cross_feature && self.starts_cross_feature()? {
                // `end [1] part x`: what stands between `end` and the keyword is the end's cross
                // feature.
                let start = self.mark();
                self.usage_declaration()?;
                self.wrap(start, "CrossFeature");
                self.close();
                cross_feature = true;
            } else {
                return Ok((seen, metadata));
            }
        }
    }

    /// A member with modifiers, prefix metadata and the keyword that says what it is.
    fn prefixed_element(&mut self, context: Body) -> Read<&'static str> {
        let (seen, metadata) = self.modifiers(MODIFIERS)?;
        let individual = seen.contains(&"individual");
        let (token, text) = self.ahead(0);
        if (token == Kind::Keyword || self.at("@"))
            && let Some(kind) = self.keyword_element(&seen)?
        {
            return Ok(kind);
        }
        if token == Kind::Keyword && text == "def" && (metadata || individual) {
            self.bump()?;
            self.definition(Body::Default)?;
            return Ok(if metadata && !individual {
                "Definition"
            } else {
                "OccurrenceDefinition"
            });
        }
        // No keyword: a reference usage (`x : T;`, `:>> mass = 2;`), or what the body makes of one.
        if seen.is_empty() && !metadata && token != Kind::Name && !self.starts_usage_declaration() {
            return Err(
                self.expected("a member: a package, a definition, a usage, an import or a comment")
            );
        }
        if context == Body::Metadata {
            self.metadata_body_usage()?;
            return Ok("ReferenceUsage");
        }
        self.usage(Body::Default)?;
        Ok(if context == Body::Enum {
            "EnumerationUsage"
        } else if seen.contains(&"end") && context == Body::Interface {
            "PortUsage"
        } else if individual || seen.contains(&"snapshot") || seen.contains(&"timeslice") {
            "OccurrenceUsage"
        } else if metadata {
            "Usage"
        } else {
            "ReferenceUsage"
        })
    }

    /// A member of a KerML file after its visibility: what it shares with SysML as SysML reads it;
    /// then types, features and the relationships written on their own.
    fn kerml_element(&mut self, context: Body) -> Read<&'static str> {
        let (kind, text) = self.ahead(0);
        if kind == Kind::Keyword {
            match text {
                "import" | "alias" | "filter" | "comment" | "locale" | "doc" | "rep"
                | "language" | "dependency" => return self.element(context),
                "return" | "member" => {
                    self.bump()?;
                    return self.element_after(context);
                }
                "featuring" => {
                    self.bump()?;
                    if (self.at_name(0) && self.at_k("of", 1)) || self.at("<") {
                        self.identification()?;
                        self.expect("of")?;
                    }
                    self.node("RelationshipSource", Self::name_or_chain)?;
                    self.expect("by")?;
                    self.node("RelationshipTarget", Self::name_or_chain)?;
                    self.body(Body::Default)?;
                    return Ok("TypeFeaturing");
                }
                _ => {}
            }
            if let Some(declared) = kerml_declared(text) {
                self.bump()?;
                self.identification()?;
                if !self.at_any(declared) {
                    let words: Vec<String> =
                        declared.iter().map(|word| format!("'{word}'")).collect();
                    return Err(self.expected(words.join(" or ")));
                }
                return self.standalone_relationship();
            }
            if kerml_relationship(text).is_some() {
                return self.standalone_relationship();
            }
        } else if kind == Kind::Comment {
            return self.element(context);
        }
        let (seen, metadata) = self.modifiers(KERML_MODIFIERS)?;
        let keyword = if self.ahead(0).0 == Kind::Keyword || self.at("@") {
            self.ahead(0).1
        } else {
            ""
        };
        if context == Body::Metadata && matches!(keyword, "feature" | "" | "redefines") {
            // In the body of metadata, `feature x = 1;` and `x = 1;` set a feature of its metaclass.
            self.metadata_body_usage()?;
            return Ok("Feature");
        }
        match keyword {
            "package" | "namespace" => {
                self.bump()?;
                self.identification()?;
                self.body(Body::Package)?;
                return Ok(if keyword == "namespace" {
                    "Namespace"
                } else if seen.contains(&"library") {
                    "LibraryPackage"
                } else {
                    "Package"
                });
            }
            "@" | "metadata" => {
                self.metadata_usage()?;
                return Ok("MetadataFeature");
            }
            "dependency" => {
                self.dependency()?;
                return Ok("Dependency");
            }
            _ => {}
        }
        if let Some(type_) = kerml_type(keyword) {
            self.bump()?;
            let structure = keyword == "assoc" && self.eat("struct")?;
            self.eat("all")?;
            self.identification()?;
            self.specializations(true)?;
            self.body(if matches!(keyword, "function" | "predicate") {
                Body::Calc
            } else {
                Body::Default
            })?;
            return Ok(if structure {
                "AssociationStructure"
            } else {
                type_
            });
        }
        if let Some(feature) = kerml_feature(keyword) {
            self.bump()?;
            if keyword == "inv" && !self.eat("true")? {
                self.eat("false")?;
            }
            self.usage(if matches!(keyword, "feature" | "step") {
                Body::Default
            } else {
                Body::Calc
            })?;
            return Ok(feature);
        }
        match keyword {
            "connector" => {
                self.bump()?;
                self.kerml_connector()?;
                self.body(Body::Default)?;
                return Ok("Connector");
            }
            "binding" => {
                self.bump()?;
                self.kerml_binary("of", "=")?;
                self.body(Body::Default)?;
                return Ok("BindingConnector");
            }
            "succession" => {
                self.bump()?;
                if self.eat("flow")? {
                    self.eat("all")?;
                    self.flow_declaration("FlowEnd")?;
                    self.body(Body::Default)?;
                    return Ok("SuccessionFlow");
                }
                self.kerml_binary("first", "then")?;
                self.body(Body::Default)?;
                return Ok("Succession");
            }
            "flow" => {
                self.bump()?;
                self.eat("all")?;
                self.flow_declaration("FlowEnd")?;
                self.body(Body::Default)?;
                return Ok("Flow");
            }
            "multiplicity" => {
                self.bump()?;
                self.identification()?;
                if self.at(":>") || self.at("subsets") {
                    self.relationship("Subsetting", false)?;
                } else {
                    self.multiplicity()?;
                }
                self.body(Body::Default)?;
                return Ok("Multiplicity");
            }
            _ => {}
        }
        // No keyword: a feature (`x : T;`, `in x;`, `:>> y = 1;`, `#M f;`).
        if seen.is_empty() && !metadata && !self.starts_usage_declaration() {
            return Err(
                self.expected("a member: a package, a type, a feature, an import or a comment")
            );
        }
        self.usage(Body::Default)?;
        Ok("Feature")
    }

    /// `subtype A :> B;`, `typing x : T;`, `disjoint A from B;`: the two sides and what stands
    /// between them.
    fn standalone_relationship(&mut self) -> Read<&'static str> {
        let metaclass = kerml_relationship(self.bump()?).expect("a relationship's keyword");
        self.node("RelationshipSource", Self::name_or_chain)?;
        if !self.at_any(KERML_RELATIONSHIP_OPERATORS) {
            return Err(self.expected("':>', ':', ':>>', '~', 'from' or 'of'"));
        }
        if self.bump()? == "typed" {
            self.expect("by")?;
        }
        self.node("RelationshipTarget", Self::name_or_chain)?;
        self.body(Body::Default)?;
        Ok(metaclass)
    }

    /// A KerML connector: `c : T from a to b`, `a to b`, `n (a, b, c)`, or a declaration alone.
    fn kerml_connector(&mut self) -> Read {
        self.eat("all")?;
        if self.eat("from")? || self.at("(") {
            return self.connector_part();
        }
        if (self.at_qualified_name(0) || self.at("[")) && self.attempt(|p| p.binary_ends("to"))? {
            return Ok(());
        }
        self.usage_declaration()?;
        if self.eat("from")? || self.at("(") {
            self.connector_part()
        } else {
            self.value_part()
        }
    }

    /// `b of x = y`, `x = y`; `s first a then b`, `a then b`; or a declaration alone.
    fn kerml_binary(&mut self, first: &str, between: &str) -> Read {
        self.eat("all")?;
        if self.eat(first)? {
            return self.binary_ends(between).map(drop);
        }
        if (self.at_qualified_name(0) || self.at("["))
            && self.attempt(|p| p.binary_ends(between))?
        {
            return Ok(());
        }
        self.usage_declaration()?;
        if self.eat(first)? {
            self.binary_ends(between)?;
        }
        Ok(())
    }

    fn binary_ends(&mut self, between: &str) -> Read<bool> {
        self.connector_end()?;
        if !self.eat(between)? {
            return Ok(false);
        }
        self.connector_end()?;
        Ok(true)
    }

    fn starts_cross_feature(&mut self) -> Read<bool> {
        let (kind, text) = self.ahead(0);
        let modifiers = if self.kerml {
            KERML_MODIFIERS
        } else {
            MODIFIERS
        };
        if (kind == Kind::Keyword && !modifiers.contains(&text)) || self.at("#") {
            return Ok(false);
        }
        // A declaration followed by a keyword: try it without keeping it.
        let checkpoint = self.save();
        let crosses = match self.usage_declaration() {
            Ok(()) => {
                let (kind, text) = self.ahead(0);
                (kind == Kind::Keyword && !matches!(text, "ordered" | "nonunique" | "default"))
                    || text == "#"
            }
            Err(Stop::TooDeep) => return Err(Stop::TooDeep),
            Err(Stop::Mismatch(_)) => false,
        };
        self.restore(&checkpoint);
        Ok(crosses)
    }

    fn starts_usage_declaration(&self) -> bool {
        let (kind, text) = self.ahead(0);
        if kind == Kind::Name {
            return true;
        }
        if self.kerml && (text == "~" || KERML_DECLARATION_WORDS.contains(&text)) {
            return kind != Kind::String;
        }
        match kind {
            Kind::Symbol => matches!(
                text,
                ":" | ":>" | ":>>" | "::>" | "=>" | "<" | "[" | "=" | ":="
            ),
            Kind::Keyword => DECLARATION_WORDS.contains(&text),
            _ => false,
        }
    }

    /// The element that starts with a keyword (after the modifiers); none when there is none.
    fn keyword_element(&mut self, seen: &[&str]) -> Read<Option<&'static str>> {
        let keyword = self.ahead(0).1;
        match keyword {
            "package" => {
                self.bump()?;
                self.identification()?;
                self.body(Body::Package)?;
                return Ok(Some(if seen.contains(&"library") {
                    "LibraryPackage"
                } else {
                    "Package"
                }));
            }
            "@" => {
                self.metadata_usage()?;
                return Ok(Some("MetadataUsage"));
            }
            "metadata" if !self.at_k("def", 1) => {
                self.metadata_usage()?;
                return Ok(Some("MetadataUsage"));
            }
            "dependency" => {
                self.dependency()?;
                return Ok(Some("Dependency"));
            }
            _ => {}
        }
        if let Some((definition, usage)) = definition_keyword(keyword) {
            let is_use = keyword == "use";
            if is_use && !self.at_k("case", 1) {
                return Err(self.mismatch(What::Words("Expected 'case' after 'use'."), 1));
            }
            if self.at_k("def", if is_use { 2 } else { 1 }) {
                self.bump()?;
                if is_use {
                    self.bump()?;
                }
                self.bump()?;
                self.definition(match keyword {
                    "enum" => Body::Enum,
                    "interface" => Body::Interface,
                    "state" => Body::State,
                    _ if CALC_KEYWORDS.contains(&keyword) => Body::Calc,
                    _ => Body::Default,
                })?;
                return Ok(Some(definition));
            }
            return self.keyword_usage(keyword, usage).map(Some);
        }
        let kind = match keyword {
            "event" => {
                self.bump()?;
                if self.eat("occurrence")? {
                    self.usage_declaration()?;
                } else {
                    self.reference_subsetting()?;
                    self.specializations(false)?;
                }
                self.value_part()?;
                self.body(Body::Default)?;
                "EventOccurrenceUsage"
            }
            "message" => {
                self.bump()?;
                self.flow_declaration("MessageEvent")?;
                self.body(Body::Default)?;
                "FlowUsage"
            }
            "succession" => {
                self.bump()?;
                if self.eat("flow")? {
                    self.flow_declaration("FlowEnd")?;
                    self.body(Body::Default)?;
                    return Ok(Some("SuccessionFlowUsage"));
                }
                self.usage_declaration()?;
                if self.at("first") {
                    return self.first_member().map(Some);
                }
                self.body(Body::Default)?;
                "SuccessionAsUsage"
            }
            "connect" | "allocate" => {
                self.bump()?;
                self.connector_part()?;
                self.body(Body::Default)?;
                if keyword == "connect" {
                    "ConnectionUsage"
                } else {
                    "AllocationUsage"
                }
            }
            "binding" | "bind" => {
                if self.eat("binding")? {
                    self.usage_declaration()?;
                }
                if self.eat("bind")? {
                    self.connector_end()?;
                    self.expect("=")?;
                    self.connector_end()?;
                }
                self.body(Body::Default)?;
                "BindingConnectorAsUsage"
            }
            "perform" => {
                self.bump()?;
                self.reference_or_declaration("action")?;
                self.value_part()?;
                self.body(Body::Default)?;
                "PerformActionUsage"
            }
            "exhibit" => {
                self.bump()?;
                self.reference_or_declaration("state")?;
                self.value_part()?;
                self.body_of(Body::State, true)?;
                "ExhibitStateUsage"
            }
            "include" => {
                self.bump()?;
                if self.eat("use")? {
                    self.expect("case")?;
                    self.usage_declaration()?;
                } else {
                    self.reference_subsetting()?;
                    self.specializations(false)?;
                }
                self.value_part()?;
                self.body(Body::Calc)?;
                "IncludeUseCaseUsage"
            }
            "assert" => {
                self.bump()?;
                self.eat("not")?;
                if self.at("satisfy") {
                    return self.satisfy().map(Some);
                }
                self.reference_or_declaration("constraint")?;
                self.value_part()?;
                self.body(Body::Calc)?;
                "AssertConstraintUsage"
            }
            "satisfy" => return self.satisfy().map(Some),
            "not" => {
                // `not satisfy r;`: negated without `assert`, as the spec's examples write it too.
                if !self.at_k("satisfy", 1) {
                    return Ok(None);
                }
                self.bump()?;
                return self.satisfy().map(Some);
            }
            "accept" => return self.accept_or_transition().map(Some),
            "if" => return self.if_or_transition().map(Some),
            "send" | "assign" | "terminate" | "while" | "loop" | "for" => {
                return self.action_node().map(Some);
            }
            "first" => return self.first_member().map(Some),
            "transition" => {
                self.bump()?;
                return self.transition().map(Some);
            }
            _ => {
                let Some(control) = control_node(keyword) else {
                    return Ok(None);
                };
                self.bump()?;
                self.usage_declaration()?;
                self.body(Body::Default)?;
                control
            }
        };
        Ok(Some(kind))
    }

    /// A definition after its `def`: its name, what it specializes and its body.
    fn definition(&mut self, body: Body) -> Read {
        self.identification()?;
        self.specializations(true)?;
        self.body_of(body, body == Body::State)
    }

    /// A usage after its keyword, by the keyword.
    fn keyword_usage(&mut self, keyword: &str, metaclass: &'static str) -> Read<&'static str> {
        self.bump()?;
        match keyword {
            "use" => {
                self.bump()?;
                self.usage(Body::Calc)?;
            }
            "action" => {
                self.usage_declaration()?;
                if self.at_any(ACTION_NODE_KEYWORDS) {
                    return self.action_node();
                }
                self.value_part()?;
                self.body(Body::Default)?;
            }
            "state" => {
                self.usage_declaration()?;
                self.value_part()?;
                self.body_of(Body::State, true)?;
            }
            "calc" | "constraint" | "requirement" | "concern" | "case" | "analysis"
            | "verification" | "viewpoint" => self.usage(Body::Calc)?,
            "connection" => {
                self.usage_declaration()?;
                self.value_part()?;
                if self.eat("connect")? {
                    self.connector_part()?;
                }
                self.body(Body::Default)?;
            }
            "interface" => {
                if !self.attempt(Self::interface_part_first)? {
                    self.usage_declaration()?;
                    self.value_part()?;
                    if self.eat("connect")? {
                        self.connector_part()?;
                    }
                }
                self.body(Body::Interface)?;
            }
            "allocation" => {
                self.usage_declaration()?;
                if self.eat("allocate")? {
                    self.connector_part()?;
                }
                self.body(Body::Default)?;
            }
            "flow" => {
                self.flow_declaration("FlowEnd")?;
                self.body(Body::Default)?;
            }
            _ => self.usage(Body::Default)?,
        }
        Ok(metaclass)
    }

    fn interface_part_first(&mut self) -> Read<bool> {
        if self.at("(") {
            self.connector_part()?;
            return Ok(true);
        }
        self.binary_ends("to")
    }

    /// `Identification FeatureSpecializationPart? ValuePart? Body`.
    fn usage(&mut self, body: Body) -> Read {
        self.usage_declaration()?;
        self.value_part()?;
        self.body(body)
    }

    /// A name, the short name before it, and what it is defined by, subsets, redefines and its
    /// multiplicity.
    fn usage_declaration(&mut self) -> Read {
        if self.kerml {
            self.eat("all")?;
        }
        self.identification()?;
        self.specializations(false)
    }

    /// `#Safety #Security`: metadata written as a keyword.
    fn prefix_metadata(&mut self) -> Read {
        while self.at("#") {
            self.prefix_metadata_1()?;
        }
        Ok(())
    }

    fn prefix_metadata_1(&mut self) -> Read {
        self.open("PrefixMetadata");
        self.bump()?;
        self.qualified_name()?;
        self.close();
        Ok(())
    }

    /// The specializations of a definition or a usage, and a usage's multiplicity, in any order. A
    /// definition's `:>` is a specialization, a usage's a subsetting.
    fn specializations(&mut self, definition: bool) -> Read {
        loop {
            match self.word(0) {
                ":" | "defined" | "typed" => self.relationship("Typing", true)?,
                "~" | "conjugates" => {
                    if !self.kerml {
                        return Ok(());
                    }
                    self.relationship("Conjugation", false)?;
                }
                "disjoint" => self.relationship("Disjoining", true)?,
                "unions" => self.relationship("Unioning", true)?,
                "intersects" => self.relationship("Intersecting", true)?,
                "differences" => self.relationship("Differencing", true)?,
                "chains" => self.relationship("Chaining", false)?,
                "inverse" => self.relationship("Inverting", false)?,
                "featured" => self.relationship("Featuring", true)?,
                ":>" | "subsets" | "specializes" => self.relationship(
                    if definition {
                        "Specialization"
                    } else {
                        "Subsetting"
                    },
                    true,
                )?,
                ":>>" | "redefines" => self.relationship("Redefinition", true)?,
                "::>" | "references" => self.relationship("ReferenceSubsetting", false)?,
                "=>" | "crosses" => self.relationship("CrossSubsetting", false)?,
                "[" => self.multiplicity()?,
                "ordered" | "nonunique" => {
                    self.bump()?;
                }
                _ => return Ok(()),
            }
        }
    }

    /// One kind of relationship with its targets: `: A, B`, `:> x`, `defined by T`.
    fn relationship(&mut self, kind: &'static str, list: bool) -> Read {
        self.open(kind);
        let first = self.bump()?;
        if let Some(second) = second_word(first) {
            self.expect(second)?;
        }
        self.relationship_target(kind)?;
        while list && self.eat(",")? {
            self.relationship_target(kind)?;
        }
        self.close();
        Ok(())
    }

    fn relationship_target(&mut self, kind: &str) -> Read {
        if kind == "Typing" && self.at("~") {
            self.open("ConjugatedTyping");
            self.bump()?;
            self.qualified_name()?;
            self.close();
            return Ok(());
        }
        self.named("a name")
    }

    /// A name or a feature chain, or what was expected of one.
    fn named(&mut self, what: &'static str) -> Read {
        if !self.at_qualified_name(0) {
            return Err(self.expected(what));
        }
        self.name_or_chain()
    }

    /// `[1]`, `[0..*]`, `[n]`: its bounds as expressions above a range.
    fn multiplicity(&mut self) -> Read {
        self.open("Multiplicity");
        self.expect("[")?;
        self.deeper(FULL, |p| {
            p.binary(ADDITIVE_LEVEL)?;
            if p.eat("..")? {
                p.binary(ADDITIVE_LEVEL)?;
            }
            Ok(())
        })?;
        self.expect("]")?;
        self.close();
        Ok(())
    }

    /// `= value`, `:= initial value`, `default = value`.
    fn value_part(&mut self) -> Read {
        if !self.at_any(&["=", ":=", "default"]) {
            return Ok(());
        }
        self.open("FeatureValue");
        if self.eat("default")? {
            if !self.eat("=")? {
                self.eat(":=")?;
            }
        } else {
            self.bump()?;
        }
        self.expression()?;
        self.close();
        Ok(())
    }

    /// The reference a usage starts with instead of a name: `perform providePower;`.
    fn reference_subsetting(&mut self) -> Read {
        self.open("ReferenceSubsetting");
        self.named("a name")?;
        self.close();
        Ok(())
    }

    /// `perform action a : A` or `perform a.b`: a declaration after the keyword, else a reference.
    fn reference_or_declaration(&mut self, keyword: &str) -> Read {
        if self.eat(keyword)? {
            return self.usage_declaration();
        }
        self.reference_subsetting()?;
        self.specializations(false)
    }

    /// `require constraint { … }`, `frame c;`, `verify requirement r : R;`, `render asTree;`.
    fn requirement_constraint(
        &mut self,
        keyword: &str,
        metaclass: &'static str,
    ) -> Read<&'static str> {
        if self.at(keyword) || self.at("#") {
            self.prefix_metadata()?;
            self.eat(keyword)?;
            self.usage_declaration()?;
            self.value_part()?;
        } else {
            self.reference_subsetting()?;
            self.specializations(false)?;
        }
        self.body(if keyword == "rendering" {
            Body::Default
        } else {
            Body::Calc
        })?;
        Ok(metaclass)
    }

    fn satisfy(&mut self) -> Read<&'static str> {
        self.expect("satisfy")?;
        self.reference_or_declaration("requirement")?;
        self.value_part()?;
        if self.at("by") {
            self.open("SatisfactionSubject");
            self.bump()?;
            self.name_or_chain()?;
            self.close();
        }
        self.body(Body::Calc)?;
        Ok("SatisfyRequirementUsage")
    }

    /// `@Safety;`, `metadata m : M about a, b { … }`.
    fn metadata_usage(&mut self) -> Read {
        self.bump()?;
        let named = (self.at_name(0) && (self.at_k(":", 1) || self.typed_by(1)))
            || self.at_short_name()
            || self.at(":")
            || self.typed_by(0);
        if named {
            self.identification()?;
            self.open("Typing");
            if self.at(":") {
                self.bump()?;
            } else if self.typed_by(0) {
                self.bump()?;
                self.bump()?;
            } else {
                return Err(self.expected("':'"));
            }
            self.name_or_chain()?;
        } else {
            self.open("Typing");
            self.named("the name of a metadata definition")?;
        }
        self.close();
        self.about()?;
        self.body(Body::Metadata)
    }

    fn typed_by(&self, k: usize) -> bool {
        let (kind, text) = self.ahead(k);
        matches!(kind, Kind::Name | Kind::Keyword) && text == "typed" && self.at_k("by", k + 1)
    }

    /// `about a, b`: what a comment or metadata is about.
    fn about(&mut self) -> Read {
        if !self.at("about") {
            return Ok(());
        }
        self.open("About");
        self.bump()?;
        self.qualified_names()?;
        self.close();
        Ok(())
    }

    /// Qualified names, commas between them.
    fn qualified_names(&mut self) -> Read {
        self.qualified_name()?;
        while self.eat(",")? {
            self.qualified_name()?;
        }
        Ok(())
    }

    /// In the body of metadata: `x = 1;`, `:>> x = 1;`, `ref x : T;` redefine the features of its
    /// definition.
    fn metadata_body_usage(&mut self) -> Read {
        if self.kerml {
            self.eat("feature")?;
        }
        self.open("Redefinition");
        if !self.eat(":>>")? {
            self.eat("redefines")?;
        }
        self.name_or_chain()?;
        self.close();
        self.specializations(false)?;
        self.value_part()?;
        self.body(Body::Metadata)
    }

    fn comment(&mut self) -> Read {
        if self.eat("comment")? {
            self.identification()?;
            self.about()?;
        }
        self.locale()?;
        self.expect_comment()
    }

    fn locale(&mut self) -> Read {
        if self.eat("locale")? {
            self.expect_string()?;
        }
        Ok(())
    }

    fn expect_comment(&mut self) -> Read {
        if self.ahead(0).0 != Kind::Comment {
            return Err(self.expected("a comment in /* */"));
        }
        self.bump().map(drop)
    }

    fn expect_string(&mut self) -> Read {
        if self.ahead(0).0 != Kind::String {
            return Err(self.expected("a string in double quotes"));
        }
        self.bump().map(drop)
    }

    /// `dependency d from a, b to c;` or `dependency a to c;`.
    fn dependency(&mut self) -> Read {
        self.expect("dependency")?;
        if self.at("from") || (self.at_name(0) && self.at_k("from", 1)) || self.at_short_name() {
            self.identification()?;
            self.expect("from")?;
        }
        self.node("DependencyClients", Self::qualified_names)?;
        self.expect("to")?;
        self.node("DependencySuppliers", Self::qualified_names)?;
        self.body(Body::Default)
    }

    /// `A::B`, `A::*`, `A::**`, `A::*::**`, with filters: `A::*[@Safety]`.
    fn import_declaration(&mut self) -> Read {
        self.open("ImportTarget");
        self.qualified_name()?;
        for star in ["*", "**"] {
            if self.at("::") && self.at_k(star, 1) {
                self.bump()?;
                self.bump()?;
            }
        }
        self.close();
        while self.at("[") {
            self.open("FilterCondition");
            self.bump()?;
            self.expression()?;
            self.expect("]")?;
            self.close();
        }
        Ok(())
    }

    // ---- Connections, flows, successions -----------------------------------------------------

    /// An end of a connection: `[1] name ::> a.b`, or just `a.b`.
    fn connector_end(&mut self) -> Read<NodeId> {
        self.open("ConnectorEnd");
        if self.at("[") {
            self.multiplicity()?;
        }
        if self.at_name(0) && (self.at_k("::>", 1) || self.at_k("references", 1)) {
            self.bump()?;
            self.bump()?;
        }
        self.named("the name of what the end connects")?;
        Ok(self.close())
    }

    /// `a to b`, or `(a, b, c)`.
    fn connector_part(&mut self) -> Read {
        if self.eat("(")? {
            self.connector_end()?;
            self.expect(",")?;
            self.connector_end()?;
            while self.eat(",")? {
                self.connector_end()?;
            }
            return self.expect(")");
        }
        self.connector_end()?;
        self.expect("to")?;
        self.connector_end()?;
        Ok(())
    }

    /// A flow's or a message's declaration: `f of T from a.x to b.y`, or just `a.x to b.y`.
    fn flow_declaration(&mut self, end: &'static str) -> Read {
        if self.at_qualified_name(0)
            && self.attempt(|p| {
                p.node(end, Self::name_or_chain)?;
                if !p.eat("to")? {
                    return Ok(false);
                }
                p.node(end, Self::name_or_chain)?;
                Ok(true)
            })?
        {
            return Ok(());
        }
        self.usage_declaration()?;
        self.value_part()?;
        if self.at("of") {
            self.open("Payload");
            self.bump()?;
            self.payload()?;
            self.close();
        }
        if self.eat("from")? {
            self.node(end, Self::name_or_chain)?;
            self.expect("to")?;
            self.node(end, Self::name_or_chain)?;
        }
        Ok(())
    }

    /// What a flow carries or an action accepts: `x : T`, `T`, `[1] T`, `T [1]`.
    fn payload(&mut self) -> Read {
        if self.at("[") {
            self.multiplicity()?;
            return self.node("Typing", Self::name_or_chain).map(drop);
        }
        if (self.at_name(0) && self.starts_specialization_at(1))
            || self.at_short_name()
            || self.starts_specialization_at(0)
        {
            self.usage_declaration()?;
            return self.value_part();
        }
        self.node("Typing", Self::name_or_chain)?;
        if self.at("[") {
            self.multiplicity()?;
        }
        Ok(())
    }

    fn starts_specialization_at(&self, k: usize) -> bool {
        match self.ahead(k) {
            (Kind::Symbol, text) => {
                matches!(text, ":" | ":>" | ":>>" | "::>" | "=>" | "=" | ":=")
                    || (text == "[" && k == 0)
            }
            (Kind::Keyword, text) => DECLARATION_WORDS.contains(&text),
            _ => false,
        }
    }

    /// `first start;`, `first a then b;`, `first a if g then b;`, after `succession s` too.
    fn first_member(&mut self) -> Read<&'static str> {
        self.expect("first")?;
        let first = self.connector_end()?;
        if self.eat("then")? {
            self.connector_end()?;
            self.body(Body::Default)?;
            return Ok("SuccessionAsUsage");
        }
        if self.at("if") {
            self.nodes[first].kind = "Source";
            self.guard()?;
            self.then_target()?;
            return Ok("TransitionUsage");
        }
        self.body(Body::Default)?;
        Ok("InitialNode")
    }

    /// `then s;`: where a transition goes, and its body.
    fn then_target(&mut self) -> Read {
        self.expect("then")?;
        self.connector_end()?;
        self.body(Body::Default)
    }

    // ---- Actions and states ------------------------------------------------------------------

    /// An action node after its optional `action` declaration.
    fn action_node(&mut self) -> Read<&'static str> {
        match self.word(0) {
            "send" => {
                self.send(false)?;
                self.body(Body::Default)?;
                Ok("SendActionUsage")
            }
            "accept" => self.accept_or_transition(),
            "assign" => {
                self.assign()?;
                self.body(Body::Default)?;
                Ok("AssignmentActionUsage")
            }
            "terminate" => {
                self.bump()?;
                if !self.at(";") && !self.at("{") {
                    self.node_parameter("Payload", false)?;
                }
                self.body(Body::Default)?;
                Ok("TerminateActionUsage")
            }
            "if" => self.if_or_transition(),
            "while" | "loop" => {
                if self.eat("while")? {
                    self.node("Condition", Self::expression)?;
                } else {
                    self.bump()?;
                }
                self.action_body_parameter()?;
                if self.at("until") {
                    self.open("Until");
                    self.bump()?;
                    self.expression()?;
                    self.expect(";")?;
                    self.close();
                }
                Ok("WhileLoopActionUsage")
            }
            "for" => {
                self.bump()?;
                self.node("ForVariable", |p| {
                    if !p.identification()? {
                        return Err(p.expected("the name of the loop variable"));
                    }
                    p.specializations(false)
                })?;
                self.expect("in")?;
                self.node_parameter("Collection", false)?;
                self.action_body_parameter()?;
                Ok("ForLoopActionUsage")
            }
            _ => Err(self.expected("an action")),
        }
    }

    /// `send x via p to q`; before a transition's `then` nothing may be sent.
    fn send(&mut self, before_then: bool) -> Read {
        self.bump()?;
        if !self.at_any(&["via", "to", ";", "{"]) && !(before_then && self.at("then")) {
            self.node_parameter("Payload", false)?;
        }
        if self.at("via") {
            self.node_parameter("Via", true)?;
        }
        if self.at("to") {
            self.node_parameter("To", true)?;
        }
        Ok(())
    }

    /// `assign a := b`.
    fn assign(&mut self) -> Read {
        self.bump()?;
        self.node("AssignmentTarget", Self::primary)?;
        self.expect(":=")?;
        self.node_parameter("Value", false)
    }

    fn node_parameter(&mut self, kind: &'static str, keyword: bool) -> Read {
        self.open(kind);
        if keyword {
            self.bump()?;
        }
        self.expression()?;
        self.close();
        Ok(())
    }

    /// `{ … }` or `action a { … }`: the body of an if or a loop.
    fn action_body_parameter(&mut self) -> Read {
        self.open("ActionBodyParameter");
        if self.eat("action")? {
            self.usage_declaration()?;
        }
        if !self.at("{") {
            return Err(self.expected("a body in '{ }'"));
        }
        let open = self.offset(0);
        self.bump()?;
        self.members(Body::Default, open)?;
        self.bump()?;
        self.close();
        Ok(())
    }

    /// `if c { … } else { … }`, or in a state or an action: `if c then s;`.
    fn if_or_transition(&mut self) -> Read<&'static str> {
        self.guard()?;
        if self.at("then") || self.at("do") {
            self.effect()?;
            self.then_target()?;
            return Ok("TransitionUsage");
        }
        self.action_body_parameter()?;
        if self.at("else") {
            self.open("Else");
            self.bump()?;
            if self.at("if") {
                let id = self.node("IfActionUsage", |p| {
                    p.deeper(SMALL, Self::if_or_transition).map(drop)
                })?;
                self.nodes[id].element = true;
            } else {
                self.action_body_parameter()?;
            }
            self.close();
        }
        Ok("IfActionUsage")
    }

    fn guard(&mut self) -> Read {
        self.open("Guard");
        self.expect("if")?;
        self.expression()?;
        self.close();
        Ok(())
    }

    fn effect(&mut self) -> Read {
        if !self.at("do") {
            return Ok(());
        }
        self.open("Effect");
        self.bump()?;
        let effect = self.open("Element");
        self.nodes[effect].element = true;
        let kind = self.effect_usage(false)?;
        self.nodes[effect].kind = kind;
        self.close();
        self.close();
        Ok(())
    }

    /// `accept s : Signal via p` as an action, or followed by `then`, `if` or `do` as a transition.
    fn accept_or_transition(&mut self) -> Read<&'static str> {
        self.trigger()?;
        if self.at_any(&["if", "do", "then"]) {
            if self.at("if") {
                self.guard()?;
            }
            self.effect()?;
            self.then_target()?;
            return Ok("TransitionUsage");
        }
        self.body(Body::Default)?;
        Ok("AcceptActionUsage")
    }

    /// `accept Signal`, `accept s : Signal via port`, `accept after 5 [s]`, `accept when hot`.
    fn trigger(&mut self) -> Read {
        const TIMES: [&str; 3] = ["at", "after", "when"];
        self.open("Trigger");
        self.expect("accept")?;
        if !self.at_any(&TIMES) {
            self.open("Payload");
            if self.at_name(0) && TIMES.contains(&self.word(1)) {
                self.identification()?;
            } else {
                self.payload()?;
            }
            self.close();
        }
        if self.at_any(&TIMES) {
            self.node_parameter("TriggerValue", true)?;
        }
        if self.at("via") {
            self.node_parameter("Via", true)?;
        }
        self.close();
        Ok(())
    }

    /// What an `entry`, a `do` or an `exit` does, or a transition's effect. A state's own needs `;`
    /// or a body; a transition's may have a body.
    fn effect_usage(&mut self, body_required: bool) -> Read<&'static str> {
        let metaclass = if self.at_any(&["send", "assign", "accept"]) {
            self.action_node_without_body()?
        } else if self.eat("action")? {
            self.usage_declaration()?;
            if self.at_any(ACTION_NODE_KEYWORDS) {
                self.action_node_without_body()?
            } else {
                self.value_part()?;
                "PerformActionUsage"
            }
        } else {
            self.reference_subsetting()?;
            self.specializations(false)?;
            self.value_part()?;
            "PerformActionUsage"
        };
        if body_required || self.at("{") {
            self.body(Body::Default)?;
        }
        Ok(metaclass)
    }

    fn action_node_without_body(&mut self) -> Read<&'static str> {
        match self.word(0) {
            "send" => {
                self.send(true)?;
                Ok("SendActionUsage")
            }
            "assign" => {
                self.assign()?;
                Ok("AssignmentActionUsage")
            }
            "accept" => {
                self.trigger()?;
                Ok("AcceptActionUsage")
            }
            _ => Err(self.expected("'send', 'accept' or 'assign'")),
        }
    }

    /// After `transition`: `t first s1 accept e if g do a then s2;`, most parts optional.
    fn transition(&mut self) -> Read<&'static str> {
        if self.eat("first")?
            || (self.at_qualified_name(0) || self.at("<") || self.starts_specialization_at(0))
                && !self.attempt(|p| {
                    p.usage_declaration()?;
                    if !p.eat("first")? {
                        return Ok(false);
                    }
                    p.node("Source", Self::name_or_chain)?;
                    Ok(true)
                })?
        {
            self.node("Source", Self::name_or_chain)?;
        }
        if self.at("accept") {
            self.trigger()?;
        }
        if self.at("if") {
            self.guard()?;
        }
        self.effect()?;
        self.then_target()?;
        Ok("TransitionUsage")
    }

    // ---- Expressions -------------------------------------------------------------------------

    fn expression(&mut self) -> Read {
        self.deeper(FULL, |p| {
            if !p.at("if") {
                return p.binary(0);
            }
            p.open("ConditionalExpression");
            p.bump()?;
            p.binary(0)?;
            p.expect("?")?;
            p.expression()?;
            p.expect("else")?;
            p.expression()?;
            p.close();
            Ok(())
        })
    }

    /// The binary operators from `level` on, by precedence; all group to the left but `**` and `^`.
    fn binary(&mut self, level: usize) -> Read {
        let Some(operators) = BINARY_LEVELS.get(level) else {
            return self.unary();
        };
        let start = self.mark();
        self.binary(level + 1)?;
        while self.at_any(operators) {
            if level == CLASSIFICATION_LEVEL {
                self.wrap(
                    start,
                    if self.at_any(&["@@", "meta"]) {
                        "MetaclassificationExpression"
                    } else {
                        "ClassificationExpression"
                    },
                );
                self.bump()?;
                self.type_reference()?;
                self.close();
                continue;
            }
            self.wrap(start, "OperatorExpression");
            self.bump()?;
            if level == EXPONENT_LEVEL {
                self.deeper(1, |p| p.binary(level))?;
                self.close();
                break;
            }
            self.binary(level + 1)?;
            self.close();
        }
        Ok(())
    }

    fn type_reference(&mut self) -> Read {
        self.named("the name of a type")
    }

    /// An operator before the name of a type, as an expression of this kind.
    fn of_type(&mut self, kind: &'static str) -> Read {
        self.open(kind);
        self.bump()?;
        self.type_reference()?;
        self.close();
        Ok(())
    }

    fn unary(&mut self) -> Read {
        if self.at_any(UNARY_OPERATORS) {
            self.open("OperatorExpression");
            self.bump()?;
            self.deeper(1, Self::unary)?;
            self.close();
            return Ok(());
        }
        // `istype T`, `@T`: a classification of the context.
        if self.at_any(&["istype", "hastype", "@", "as"]) {
            return self.of_type("ClassificationExpression");
        }
        if self.at("all") {
            return self.of_type("ExtentExpression");
        }
        self.primary()
    }

    /// A base expression and what follows it: `.x`, `.{ … }`, `.?{ … }`, `->f(…)`, `[ … ]`,
    /// `#( … )`, `.metadata`.
    fn primary(&mut self) -> Read {
        let start = self.mark();
        self.base()?;
        loop {
            match self.word(0) {
                "." => {
                    if self.ahead(1) == (Kind::Keyword, "metadata") {
                        self.wrap(start, "MetadataAccessExpression");
                        self.bump()?;
                        self.bump()?;
                        self.close();
                    } else if self.at_k("{", 1) {
                        self.wrap(start, "CollectExpression");
                        self.bump()?;
                        self.body_expression()?;
                        self.close();
                    } else if self.at_qualified_name(1) {
                        self.wrap(start, "FeatureChainExpression");
                        self.bump()?;
                        self.qualified_name()?;
                        self.close();
                        if self.at("(") {
                            self.wrap(start, "InvocationExpression");
                            self.argument_list()?;
                            self.close();
                        }
                    } else {
                        return Err(self.mismatch(What::AfterDot, 1));
                    }
                }
                ".?" => {
                    self.wrap(start, "SelectExpression");
                    self.bump()?;
                    self.body_expression()?;
                    self.close();
                }
                "->" => {
                    self.wrap(start, "FunctionOperationExpression");
                    self.bump()?;
                    self.type_reference()?;
                    if self.at("{") {
                        self.body_expression()?;
                    } else if self.at("(") {
                        self.argument_list()?;
                    } else {
                        self.named(
                            "an argument list in '( )', a body in '{ }' or the name of a function",
                        )?;
                    }
                    self.close();
                }
                "[" => {
                    self.wrap(start, "BracketExpression");
                    self.bump()?;
                    self.sequence("]")?;
                    self.close();
                }
                "#" if self.at_k("(", 1) => {
                    self.wrap(start, "IndexExpression");
                    self.bump()?;
                    self.bump()?;
                    self.sequence(")")?;
                    self.close();
                }
                _ => return Ok(()),
            }
        }
    }

    /// Expressions separated by commas, a comma at the end allowed, and what closes them.
    fn sequence(&mut self, close: &str) -> Read {
        self.expression()?;
        while self.eat(",")? && !self.at(close) {
            self.expression()?;
        }
        self.expect(close)
    }

    /// A token that is an expression of this kind.
    fn literal(&mut self, kind: &'static str) -> Read {
        self.node(kind, |p| p.bump().map(drop)).map(drop)
    }

    fn base(&mut self) -> Read {
        match self.ahead(0) {
            (Kind::Integer | Kind::Real | Kind::String, _)
            | (Kind::Keyword, "true" | "false")
            | (Kind::Symbol, "*") => self.literal("LiteralExpression"),
            (Kind::Keyword, "null") => self.literal("NullExpression"),
            (Kind::Name, _) | (Kind::Symbol, "$") => self.feature_reference_or_invocation(),
            (Kind::Keyword, "new") => {
                self.open("ConstructorExpression");
                self.bump()?;
                self.type_reference()?;
                self.argument_list()?;
                self.close();
                Ok(())
            }
            (Kind::Symbol, "{") => self.body_expression(),
            (Kind::Symbol, "(") if self.at_k(")", 1) => {
                self.open("NullExpression");
                self.bump()?;
                self.bump()?;
                self.close();
                Ok(())
            }
            (Kind::Symbol, "(") => {
                self.open("SequenceExpression");
                self.bump()?;
                self.sequence(")")?;
                self.close();
                Ok(())
            }
            _ => Err(self.expected("an expression")),
        }
    }

    fn feature_reference_or_invocation(&mut self) -> Read {
        let start = self.mark();
        self.qualified_name()?;
        if self.at("(") {
            self.wrap(start, "InvocationExpression");
            self.argument_list()?;
        } else {
            self.wrap(start, "FeatureReferenceExpression");
        }
        self.close();
        Ok(())
    }

    /// `(1, 2)` or `(x = 1, y = 2)`.
    fn argument_list(&mut self) -> Read {
        self.open("ArgumentList");
        self.expect("(")?;
        if !self.at(")") {
            self.argument()?;
            while self.eat(",")? {
                self.argument()?;
            }
        }
        self.expect(")")?;
        self.close();
        Ok(())
    }

    fn argument(&mut self) -> Read {
        if self.at_name(0) && self.at_k("=", 1) {
            self.open("NamedArgument");
            self.bump()?;
            self.bump()?;
            self.expression()?;
            self.close();
            return Ok(());
        }
        self.expression()
    }

    /// `{ in x; x > 0 }`: a body with parameters and a result.
    fn body_expression(&mut self) -> Read {
        self.open("BodyExpression");
        let open = self.offset(0);
        self.expect("{")?;
        self.members(Body::Calc, open)?;
        self.bump()?;
        self.close();
        Ok(())
    }
}
