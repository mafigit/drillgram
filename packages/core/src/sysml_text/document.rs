//! The typed elements over the tree of a SysML v2 text (`packages/model/src/sysml/text/document.ts`):
//! each element with its name, its modifiers, its members and the names it is written with, and
//! what those names resolve to within the text (`Resolver`).
//!
//! What a name resolves to may depend on what was asked before: the reference keeps each answer, a
//! name asked for again while it is looked up is nothing, and what is found meanwhile is kept too.
//! So the core keeps the answers in the same way, and asks in the reference's order.

use std::cell::{Cell, OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde_json::{Value, json};

use super::cst::{
    Child, Kind, NodeId, Offsets, ROOT, Tree, comment_body, name_value, string_value,
};
use super::errors::Fault;
use super::parser::{Language, parse_tree};
use crate::js;

/// An element by its place in the document's list: in the order of the text, an owner before its
/// members.
pub type ElementId = usize;

/// A name an element is written with (`SysmlTextReference`).
#[derive(Clone, Debug)]
pub struct Reference {
    pub role: &'static str,
    /// As written, notes inside it included.
    pub text: String,
    /// The names of each step of a feature chain, unquoted.
    pub path: Vec<Vec<String>>,
    /// `$::A`: from the root.
    pub global: bool,
    /// `: ~Port`: typed by the conjugate.
    pub conjugated: bool,
    pub node: NodeId,
    pub owner: ElementId,
}

/// `SysmlTextModifiers`.
#[derive(Clone, Debug, Default)]
pub struct Modifiers {
    pub is_abstract: bool,
    pub is_variation: bool,
    pub is_composite: bool,
    pub is_portion: bool,
    pub is_variable: bool,
    pub is_sufficient: bool,
    pub is_individual: bool,
    pub is_derived: bool,
    pub is_constant: bool,
    pub is_reference: bool,
    pub is_end: bool,
    pub is_ordered: bool,
    pub is_nonunique: bool,
    pub is_parallel: bool,
    pub is_negated: bool,
    pub is_standard: bool,
    pub is_all: bool,
    pub direction: Option<String>,
    pub portion: Option<String>,
}

impl Modifiers {
    /// Whether any of them is said, but a direction or a portion.
    pub fn any_flag(&self) -> bool {
        self.is_abstract
            || self.is_variation
            || self.is_composite
            || self.is_portion
            || self.is_variable
            || self.is_sufficient
            || self.is_individual
            || self.is_derived
            || self.is_constant
            || self.is_reference
            || self.is_end
            || self.is_ordered
            || self.is_nonunique
            || self.is_parallel
            || self.is_negated
            || self.is_standard
            || self.is_all
    }
}

/// `SysmlTextMultiplicity`: the bounds as written.
#[derive(Clone, Debug)]
pub struct Multiplicity {
    pub text: String,
    pub lower: Option<String>,
    pub upper: String,
    pub node: NodeId,
}

/// `SysmlTextValue`: how it is given (`=`, `default :=`) and the expression.
#[derive(Clone, Debug)]
pub struct Given {
    pub operator: String,
    pub text: String,
    pub expression: NodeId,
}

/// `SysmlTextAnnotation`: the text of a comment, a documentation, a textual representation.
#[derive(Clone, Debug)]
pub struct Annotation {
    pub body: String,
    pub locale: Option<String>,
    pub language: Option<String>,
}

/// `SysmlTextImport`: what an import or an expose brings.
#[derive(Clone, Debug)]
pub struct Import {
    /// `A::*`: the members of A, not A.
    pub namespace: bool,
    /// `::**`: and their members, all the way down.
    pub recursive: bool,
    pub filters: Vec<NodeId>,
}

/// `SysmlTextElement`.
#[derive(Clone, Debug)]
pub struct Element {
    pub node: NodeId,
    pub metaclass: &'static str,
    pub category: &'static str,
    pub owner: Option<ElementId>,
    pub members: Vec<ElementId>,
    pub name: Option<String>,
    pub short_name: Option<String>,
    pub name_token: Option<usize>,
    pub qualified_name: Option<String>,
    pub visibility: Option<String>,
    pub membership: Option<String>,
    pub after_then: bool,
    pub modifiers: Modifiers,
    pub references: Vec<Reference>,
    pub multiplicity: Option<Multiplicity>,
    pub value: Option<Given>,
    pub annotation: Option<Annotation>,
    pub import: Option<Import>,
    pub body: Option<NodeId>,
}

impl Element {
    /// The first reference of a role.
    pub fn reference(&self, role: &str) -> Option<&Reference> {
        self.references.iter().find(|one| one.role == role)
    }

    /// `effectiveName`: its own name, or for `:>> mass` the name of what it redefines.
    pub fn effective_name(&self) -> Option<&str> {
        if self.name.is_some() || self.category != "usage" {
            return self.name.as_deref();
        }
        let last = self.reference("redefinition")?.path.last()?.last()?;
        Some(last)
    }

    /// `calledName`: the name SysML finds it by, its own, or, where it has none, that of what it
    /// stands for (`perform Tasks::steer;`), else its effective name.
    pub fn called_name(&self) -> Option<&str> {
        let last = self.stands_by().and_then(|one| one.path.last()?.last());
        last.map_or_else(|| self.effective_name(), |last| Some(last))
    }

    /// `standsBy`: the name it is written with in place of one of its own, which it is called by:
    /// that of a perform and its kinds, a variant, a requirement's constraint, a view's rendering.
    fn stands_by(&self) -> Option<&Reference> {
        let member = self.membership.as_deref();
        let stands = STANDING_FOR.contains(&self.metaclass)
            || self.category == "usage"
                && member.is_some_and(|member| MEMBERS_STANDING_FOR.contains(&member));
        if !stands || self.name.is_some() || self.short_name.is_some() {
            return None;
        }
        self.reference("referenceSubsetting")
    }

    fn is_called(&self, name: &str) -> bool {
        self.called_name() == Some(name) || self.short_name.as_deref() == Some(name)
    }
}

const VISIBILITIES: &[&str] = &["public", "private", "protected"];
/// `STANDING_FOR` and `MEMBERS_STANDING_FOR`: the usages, and the members by their keyword, that are
/// called as what they refer to where they have no name of their own.
const STANDING_FOR: &[&str] = &[
    "PerformActionUsage",
    "ExhibitStateUsage",
    "IncludeUseCaseUsage",
];
const MEMBERS_STANDING_FOR: &[&str] =
    &["variant", "require", "assume", "frame", "verify", "render"];
const MEMBERSHIPS: &[&str] = &[
    "member",
    "variant",
    "return",
    "subject",
    "actor",
    "stakeholder",
    "objective",
    "require",
    "assume",
    "frame",
    "verify",
    "render",
    "entry",
    "do",
    "exit",
];
/// `PREFIX_WORDS` besides the visibilities and the memberships.
const PREFIX_WORDS: &[&str] = &[
    "then",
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
    "composite",
    "portion",
    "var",
    "const",
];

/// `sysmlCategory`: the category of an element's metaclass.
pub fn category(kind: &str) -> &'static str {
    match kind {
        "Package" | "LibraryPackage" | "Namespace" => "package",
        "Comment"
        | "Documentation"
        | "TextualRepresentation"
        | "MetadataUsage"
        | "MetadataFeature" => "annotation",
        "Dependency" | "Specialization" | "Subclassification" | "FeatureTyping" | "Subsetting"
        | "Redefinition" | "Conjugation" | "Disjoining" | "FeatureInverting" | "TypeFeaturing" => {
            "relationship"
        }
        "Import" | "Alias" | "Expose" | "ElementFilter" | "InitialNode" => "membership",
        "Type"
        | "Classifier"
        | "DataType"
        | "Class"
        | "Structure"
        | "Association"
        | "AssociationStructure"
        | "Behavior"
        | "Function"
        | "Predicate"
        | "Interaction"
        | "Metaclass" => "definition",
        _ if kind.ends_with("Definition") => "definition",
        _ => "usage",
    }
}

/// The role of the names inside a node of this kind; the outermost such node decides.
fn role_of(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "Specialization" => "specialization",
        "Typing" => "typing",
        "Subsetting" => "subsetting",
        "Redefinition" => "redefinition",
        "ReferenceSubsetting" => "referenceSubsetting",
        "CrossSubsetting" => "crossSubsetting",
        "ConnectorEnd" | "FlowEnd" | "MessageEvent" => "end",
        "Source" => "source",
        "Payload" => "payload",
        "PrefixMetadata" => "metadata",
        "About" => "about",
        "DependencyClients" => "client",
        "DependencySuppliers" => "supplier",
        "ImportTarget" => "import",
        "AliasTarget" => "alias",
        "SatisfactionSubject" => "satisfactionSubject",
        "CrossFeature" => "crossFeature",
        "Conjugation" => "conjugation",
        "Disjoining" => "disjoining",
        "Unioning" => "unioning",
        "Intersecting" => "intersecting",
        "Differencing" => "differencing",
        "Chaining" => "chaining",
        "Inverting" => "inverting",
        "Featuring" => "featuring",
        "RelationshipSource" => "specific",
        "RelationshipTarget" => "general",
        _ => return None,
    })
}

/// The kinds of members a name does not find.
fn is_membership(metaclass: &str) -> bool {
    category(metaclass) == "membership"
}

/// The roles by which a namespace inherits members.
pub(super) fn inherits(role: &str) -> bool {
    matches!(
        role,
        "specialization"
            | "typing"
            | "subsetting"
            | "redefinition"
            | "referenceSubsetting"
            | "conjugation"
    )
}

/// `expressionChain`: the `QualifiedName`s of a feature chain written as an expression (`a.b.c`);
/// none when it starts with anything but a name.
fn expression_chain(tree: &Tree, id: NodeId) -> Option<Vec<NodeId>> {
    let parts: Vec<NodeId> = tree.child_nodes(id).collect();
    let is_name = |id: NodeId| tree.node(id).kind == "QualifiedName";
    match tree.node(id).kind {
        "FeatureReferenceExpression" => parts
            .first()
            .filter(|first| is_name(**first))
            .map(|first| vec![*first]),
        "FeatureChainExpression" if parts.len() == 2 && is_name(parts[1]) => {
            let mut before = expression_chain(tree, parts[0])?;
            before.push(parts[1]);
            Some(before)
        }
        _ => None,
    }
}

/// `isConjugated`: `~P`, the name in a `ConjugatedTyping`.
fn is_conjugated(tree: &Tree, root: NodeId, target: NodeId) -> bool {
    fn find(tree: &Tree, id: NodeId, target: NodeId, conjugated: bool) -> Option<bool> {
        for child in tree.child_nodes(id) {
            if child == target {
                return Some(conjugated);
            }
            let node = tree.node(child);
            if node.element {
                continue;
            }
            let found = find(
                tree,
                child,
                target,
                conjugated || node.kind == "ConjugatedTyping",
            );
            if found.is_some() {
                return found;
            }
        }
        None
    }
    root != target && find(tree, root, target, false).unwrap_or(false)
}

/// Reads an element's header off its node.
struct Reader<'t> {
    tree: &'t Tree,
    id: ElementId,
    element: Element,
}

fn read_element(tree: &Tree, node: NodeId, owner: Option<ElementId>, id: ElementId) -> Element {
    let metaclass = tree.node(node).kind;
    let mut reader = Reader {
        tree,
        id,
        element: Element {
            node,
            metaclass,
            category: category(metaclass),
            owner,
            members: Vec::new(),
            name: None,
            short_name: None,
            name_token: None,
            qualified_name: None,
            visibility: None,
            membership: None,
            after_then: false,
            modifiers: Modifiers::default(),
            references: Vec::new(),
            multiplicity: None,
            value: None,
            annotation: None,
            import: None,
            body: None,
        },
    };
    reader.read_header();
    reader.element
}

impl Reader<'_> {
    fn read_header(&mut self) {
        let tree = self.tree;
        let kind = self.element.metaclass;
        let mut prefix = true;
        for child in &tree.node(self.element.node).children {
            let at = match *child {
                Child::Token(at) => at,
                Child::Node(id) => {
                    let inner = tree.node(id).kind;
                    if matches!(inner, "PrefixMetadata" | "CrossFeature") {
                        self.collect(id, role_of(inner));
                        continue;
                    }
                    prefix = false;
                    self.read_node(id, inner);
                    continue;
                }
            };
            let token = tree.token(at);
            if token.kind.is_trivia() {
                continue;
            }
            let text = tree.token_text(at);
            if prefix && token.kind == Kind::Keyword && self.read_prefix(text) {
                continue;
            }
            prefix = false;
            let modifiers = &mut self.element.modifiers;
            match text {
                "ordered" => modifiers.is_ordered = true,
                "nonunique" => modifiers.is_nonunique = true,
                "not" => modifiers.is_negated = true,
                "all" if kind == "Import" => modifiers.is_all = true,
                "all" => modifiers.is_sufficient = true,
                "false" if kind == "Invariant" => modifiers.is_negated = true,
                _ if token.kind == Kind::Comment => {
                    self.element.annotation = Some(Annotation {
                        body: comment_body(text),
                        locale: None,
                        language: None,
                    });
                }
                _ => {}
            }
        }
        self.read_annotation();
    }

    /// A word before the element's own: its visibility, its membership, a modifier. False for none.
    fn read_prefix(&mut self, text: &str) -> bool {
        let element = &mut self.element;
        let modifiers = &mut element.modifiers;
        let membership = MEMBERSHIPS.contains(&text);
        if VISIBILITIES.contains(&text) {
            element.visibility = Some(text.to_string());
        } else if membership && element.membership.is_none() && !modifiers.is_end {
            element.membership = Some(text.to_string());
        } else if !membership && !PREFIX_WORDS.contains(&text) {
            return false;
        } else {
            match text {
                "then" => element.after_then = true,
                "in" | "out" | "inout" => modifiers.direction = Some(text.to_string()),
                "snapshot" | "timeslice" => modifiers.portion = Some(text.to_string()),
                "abstract" => modifiers.is_abstract = true,
                "variation" => modifiers.is_variation = true,
                "individual" => modifiers.is_individual = true,
                "derived" => modifiers.is_derived = true,
                "constant" | "const" => modifiers.is_constant = true,
                "composite" => modifiers.is_composite = true,
                "portion" => modifiers.is_portion = true,
                "var" => modifiers.is_variable = true,
                "ref" => modifiers.is_reference = true,
                "end" => modifiers.is_end = true,
                "standard" => modifiers.is_standard = true,
                _ => {}
            }
        }
        true
    }

    fn read_node(&mut self, id: NodeId, inner: &str) {
        let tree = self.tree;
        match inner {
            "Identification" => self.read_identification(id),
            "Multiplicity" => {
                if self.element.multiplicity.is_none() {
                    self.element.multiplicity = Some(read_multiplicity(tree, id));
                }
            }
            "FeatureValue" => {
                self.element.value = read_value(tree, id);
                self.collect(id, Some("expression"));
            }
            "Body" => {
                self.element.body = Some(id);
                let first = tree
                    .child_tokens(id)
                    .find(|at| tree.token(*at).kind == Kind::Keyword);
                if first.is_some_and(|at| tree.token_text(at) == "parallel") {
                    self.element.modifiers.is_parallel = true;
                }
            }
            "ImportTarget" => {
                self.element.import = Some(read_import(tree, id, self.element.node));
                self.collect(id, Some("import"));
            }
            _ if tree.node(id).element => {}
            "ConnectorEnd" if self.element.metaclass == "TransitionUsage" => {
                self.collect(id, Some("target"));
            }
            _ => self.collect(id, role_of(inner)),
        }
    }

    fn read_identification(&mut self, id: NodeId) {
        let mut short = false;
        for at in self.tree.child_tokens(id) {
            let text = self.tree.token_text(at);
            match text {
                "<" => short = true,
                ">" => short = false,
                _ if self.tree.token(at).kind != Kind::Name => {}
                _ if short => self.element.short_name = Some(name_value(text)),
                _ => {
                    self.element.name = Some(name_value(text));
                    self.element.name_token = Some(at);
                }
            }
        }
    }

    fn read_annotation(&mut self) {
        let Some(annotation) = self.element.annotation.as_mut() else {
            return;
        };
        let tokens: Vec<usize> = self.tree.child_tokens(self.element.node).collect();
        for pair in tokens.windows(2) {
            if self.tree.token(pair[1]).kind != Kind::String {
                continue;
            }
            let said = || Some(string_value(self.tree.token_text(pair[1])));
            match self.tree.token_text(pair[0]) {
                "locale" => annotation.locale = said(),
                "language" => annotation.language = said(),
                _ => {}
            }
        }
    }

    /// `collectReferences`: the names inside a node of the header, with the role its outermost node
    /// with a role gives.
    fn collect(&mut self, id: NodeId, role: Option<&'static str>) {
        let tree = self.tree;
        let node = tree.node(id);
        let chained = node.kind == "FeatureChainExpression" && expression_chain(tree, id).is_some();
        if matches!(node.kind, "QualifiedName" | "FeatureChain") || (chained && !node.element) {
            let reference = self.read_reference(id, role.unwrap_or("expression"));
            self.element.references.push(reference);
            return;
        }
        if node.element {
            return;
        }
        for (index, child) in tree.child_nodes(id).enumerate() {
            let inner = tree.node(child).kind;
            // In `a.b.c` as an expression, only `a` is found from here; `b` and `c` are features of
            // what comes before.
            if node.kind == "FeatureChainExpression" && index > 0 && inner == "QualifiedName" {
                continue;
            }
            if inner == "BodyExpression" {
                continue;
            }
            self.collect(child, role.or_else(|| role_of(inner)));
        }
    }

    fn read_reference(&self, id: NodeId, role: &'static str) -> Reference {
        let tree = self.tree;
        let steps = match tree.node(id).kind {
            "FeatureChain" => tree.child_nodes(id).collect(),
            "FeatureChainExpression" => expression_chain(tree, id).unwrap_or_default(),
            _ => vec![id],
        };
        let path = steps
            .iter()
            .map(|step| {
                tree.child_tokens(*step)
                    .filter(|at| tree.token(*at).kind == Kind::Name)
                    .map(|at| name_value(tree.token_text(at)))
                    .collect()
            })
            .collect();
        let global = steps.first().is_some_and(|step| {
            tree.child_tokens(*step)
                .any(|at| tree.token_text(at) == "$")
        });
        Reference {
            role,
            text: tree.print(Child::Node(id)),
            path,
            global,
            conjugated: is_conjugated(tree, self.element.node, id),
            node: id,
            owner: self.id,
        }
    }
}

fn source(tree: &Tree, id: NodeId) -> String {
    let (start, end) = tree.span(Child::Node(id));
    tree.text[start..end].to_string()
}

fn read_multiplicity(tree: &Tree, id: NodeId) -> Multiplicity {
    let inner: Vec<Child> = tree
        .node(id)
        .children
        .iter()
        .filter(|child| match child {
            Child::Token(at) => {
                !tree.token(*at).kind.is_trivia() && !matches!(tree.token_text(*at), "[" | "]")
            }
            Child::Node(_) => true,
        })
        .copied()
        .collect();
    let range = inner
        .iter()
        .position(|child| matches!(child, Child::Token(at) if tree.token_text(*at) == ".."));
    let said = |children: &[Child]| {
        let text: String = children.iter().map(|child| tree.print(*child)).collect();
        js::trim(&text).to_string()
    };
    Multiplicity {
        text: source(tree, id),
        lower: range.map(|at| said(&inner[..at])),
        upper: said(&inner[range.map_or(0, |at| at + 1)..]),
        node: id,
    }
}

fn read_value(tree: &Tree, id: NodeId) -> Option<Given> {
    let operator: Vec<&str> = tree
        .child_tokens(id)
        .map(|at| tree.token_text(at))
        .collect();
    let expression = tree.child_nodes(id).next()?;
    Some(Given {
        operator: operator.join(" "),
        text: source(tree, expression),
        expression,
    })
}

fn read_import(tree: &Tree, target: NodeId, element: NodeId) -> Import {
    let has = |symbol: &str| {
        tree.child_tokens(target)
            .any(|at| tree.token_text(at) == symbol)
    };
    Import {
        namespace: has("*"),
        recursive: has("**"),
        filters: tree
            .child_nodes(element)
            .filter(|id| tree.node(*id).kind == "FilterCondition")
            .collect(),
    }
}

/// What a name of a namespace was found to be: looked up now, or an answer.
#[derive(Clone, Copy)]
enum Found {
    Pending,
    Answer(Option<ElementId>),
}

/// A name asked for: of a namespace, and the element it must not find, where it would.
type Asked = (Option<ElementId>, String, Option<ElementId>);

/// How many names may be looked up for each other: the reference goes on to the end of its stack.
const DEEPEST_NAME: usize = 200;

/// `SysmlTextDocument`: a text read, its elements and what their names resolve to.
pub struct Document {
    pub tree: Tree,
    /// The elements at the top of the text, in order.
    pub elements: Vec<ElementId>,
    /// `all()`: every element, in the order of the text.
    pub all: Vec<Element>,
    by_name: RefCell<HashMap<Asked, Found>>,
    standing: Cell<usize>,
    too_deep: Cell<bool>,
    about: OnceCell<HashMap<ElementId, Vec<ElementId>>>,
}

/// `parseSysml`.
pub fn parse(text: &str, language: Language) -> Result<Rc<Document>, Fault> {
    Ok(Rc::new(Document::of(parse_tree(text, language)?)))
}

impl Document {
    fn of(tree: Tree) -> Document {
        let (mut all, mut top) = (Vec::new(), Vec::new());
        visit(&tree, ROOT, None, &mut all, &mut top);
        Document {
            tree,
            elements: top,
            all,
            by_name: RefCell::default(),
            standing: Cell::new(0),
            too_deep: Cell::new(false),
            about: OnceCell::new(),
        }
    }

    pub fn element(&self, id: ElementId) -> &Element {
        &self.all[id]
    }

    /// The text of an element as written.
    pub fn text_of(&self, id: ElementId) -> &str {
        let (start, end) = self.span_of(id);
        &self.tree.text[start..end]
    }

    /// The bytes from its first token to its last.
    pub fn span_of(&self, id: ElementId) -> (usize, usize) {
        self.tree.span(Child::Node(self.all[id].node))
    }

    pub(super) fn members(&self, namespace: Option<ElementId>) -> &[ElementId] {
        namespace.map_or(&self.elements, |id| &self.all[id].members)
    }

    /// Whether a name was looked up deeper than the core goes: what it was found to be is no answer.
    pub fn too_deep(&self) -> bool {
        self.too_deep.get()
    }

    /// What the document is asked goes deeper than the core goes.
    pub(super) fn give_up(&self) {
        self.too_deep.set(true);
    }

    /// `aboutIndex`: the metadata usages about an element (`metadata M about x;`), wherever they
    /// stand; found once.
    pub fn about(&self, element: ElementId) -> &[ElementId] {
        let index = self.about.get_or_init(|| {
            let mut index: HashMap<ElementId, Vec<ElementId>> = HashMap::new();
            for (id, usage) in self.all.iter().enumerate() {
                if usage.metaclass != "MetadataUsage" {
                    continue;
                }
                for reference in usage.references.iter().filter(|r| r.role == "about") {
                    if let Some(about) = self.resolve(reference) {
                        index.entry(about).or_default().push(id);
                    }
                }
            }
            index
        });
        index.get(&element).map_or(&[], Vec::as_slice)
    }

    // ---- Resolution (KerML 8.2.3.5, read leniently): among the members of the namespace a name is
    // written in, those it inherits, its aliases and imports, then in the namespaces around it.

    /// `resolve`: the element a reference names.
    pub fn resolve(&self, reference: &Reference) -> Option<ElementId> {
        self.steps(reference).last().copied().flatten()
    }

    /// `resolveTo`: what a name finds of the elements `is_wanted` says, the boxes of a drawing: the
    /// element itself, else the one it stands for in the text, however far on.
    pub(super) fn resolve_to(
        &self,
        reference: &Reference,
        is_wanted: &dyn Fn(ElementId) -> bool,
    ) -> Option<ElementId> {
        self.standing_for(self.resolve(reference)?, is_wanted)
    }

    /// `standingFor`: the element, or the one it stands for that is wanted.
    pub(super) fn standing_for(
        &self,
        element: ElementId,
        is_wanted: &dyn Fn(ElementId) -> bool,
    ) -> Option<ElementId> {
        let mut seen = HashSet::new();
        let mut at = element;
        while seen.insert(at) {
            if is_wanted(at) {
                return Some(at);
            }
            at = self.resolve(self.all[at].stands_by()?)?;
        }
        None
    }

    /// `stepsTo`: `resolveSteps`, the first step the wanted one it stands for.
    pub(super) fn steps_to(
        &self,
        reference: &Reference,
        is_wanted: &dyn Fn(ElementId) -> bool,
    ) -> Vec<Option<ElementId>> {
        let mut steps = self.steps(reference);
        if let Some(first) = steps.first().copied().flatten() {
            steps[0] = self.standing_for(first, is_wanted).or(steps[0]);
        }
        steps
    }

    /// `apart`: names asked for apart: what a name in a ring finds may depend on what was asked
    /// before, and what is asked here changes no answer of the document.
    pub(super) fn apart<T>(&self, ask: impl FnOnce() -> T) -> T {
        let known = self.by_name.take();
        let answer = ask();
        self.by_name.replace(known);
        answer
    }

    /// `resolveSteps`: what each step of a reference resolves to. Any name of an element is found
    /// from the namespace around it, never the element itself.
    pub fn steps(&self, reference: &Reference) -> Vec<Option<ElementId>> {
        let owner = reference.owner;
        self.path_steps(
            self.all[owner].owner,
            &reference.path,
            reference.global,
            Some(owner),
            reference.role,
        )
    }

    fn path(&self, scope: Option<ElementId>, reference: &Reference) -> Option<ElementId> {
        self.path_steps(
            scope,
            &reference.path,
            reference.global,
            None,
            reference.role,
        )
        .last()
        .copied()
        .flatten()
    }

    /// Each step of a chain. A name never ends at `exclude`, the element it is written on, though an
    /// import or a header leads back to it (`part engine :> engine` is another engine); it may go
    /// through it (`part engine :> engine::spare`), and a chain may end at it, as the feature of
    /// another (`total = sum(parts.total)`). One of no name of its own is called as what it
    /// refers to (`require mass;`): no name of the chain finds it, but in an expression, which names
    /// nothing (`:>> total = sum(parts.total)`).
    fn path_steps(
        &self,
        scope: Option<ElementId>,
        path: &[Vec<String>],
        global: bool,
        exclude: Option<ElementId>,
        role: &str,
    ) -> Vec<Option<ElementId>> {
        let nameless = exclude.filter(|id| self.all[*id].name.is_none() && role != "expression");
        let mut steps: Vec<Option<ElementId>> = Vec::with_capacity(path.len());
        for (step, names) in path.iter().enumerate() {
            let mut current = steps.last().copied().flatten();
            for (at, name) in names.iter().enumerate() {
                let is_last = path.len() == 1 && at + 1 == names.len();
                let except = if is_last { exclude } else { nameless };
                current = if step > 0 || at > 0 {
                    current.and_then(|from| self.found(Some(from), name, except))
                } else if global {
                    self.found(None, name, except)
                } else {
                    self.outward(scope, name, except)
                };
            }
            steps.push(current.filter(|_| !names.is_empty()));
        }
        steps
    }

    fn outward(
        &self,
        scope: Option<ElementId>,
        name: &str,
        except: Option<ElementId>,
    ) -> Option<ElementId> {
        let mut current = scope;
        while let Some(at) = current {
            if let Some(found) = self.found(current, name, except) {
                return Some(found);
            }
            current = self.all[at].owner;
        }
        self.found(None, name, except)
    }

    /// `member`: a member of a namespace (the top of the text for none) by name.
    pub(super) fn member(&self, namespace: Option<ElementId>, name: &str) -> Option<ElementId> {
        self.found(namespace, name, None)
    }

    /// `member`; the next one where it is `except`.
    fn found(
        &self,
        namespace: Option<ElementId>,
        name: &str,
        except: Option<ElementId>,
    ) -> Option<ElementId> {
        let found = self.kept(namespace, name, None);
        if found.is_none() || found != except {
            return found;
        }
        self.kept(namespace, name, except)
    }

    /// `kept`: the answer to a name, looked for once; none while it is looked for.
    fn kept(
        &self,
        namespace: Option<ElementId>,
        name: &str,
        except: Option<ElementId>,
    ) -> Option<ElementId> {
        let key = (namespace, name.to_string(), except);
        match self.by_name.borrow().get(&key) {
            Some(Found::Pending) => return None,
            Some(Found::Answer(found)) => return *found,
            None => {}
        }
        self.by_name
            .borrow_mut()
            .insert(key.clone(), Found::Pending);
        let found = self.find_member(namespace, name, except);
        self.by_name.borrow_mut().insert(key, Found::Answer(found));
        found
    }

    /// `findMember`, as deep as the core goes.
    fn find_member(
        &self,
        namespace: Option<ElementId>,
        name: &str,
        except: Option<ElementId>,
    ) -> Option<ElementId> {
        let standing = self.standing.get();
        if standing >= DEEPEST_NAME {
            self.give_up();
            return None;
        }
        self.standing.set(standing + 1);
        let found = self.look_for(namespace, name, except);
        self.standing.set(standing);
        found
    }

    /// A member by name: owned, aliased, inherited or imported; not `except`.
    fn look_for(
        &self,
        namespace: Option<ElementId>,
        name: &str,
        except: Option<ElementId>,
    ) -> Option<ElementId> {
        let members = self.members(namespace);
        for id in members.iter().copied().filter(|id| Some(*id) != except) {
            let member = &self.all[id];
            if member.metaclass == "Alias" {
                if member.name.as_deref() == Some(name)
                    || member.short_name.as_deref() == Some(name)
                {
                    return member
                        .reference("alias")
                        .and_then(|target| self.path(namespace, target))
                        .filter(|found| Some(*found) != except);
                }
                continue;
            }
            if !is_membership(member.metaclass) && member.is_called(name) {
                return Some(id);
            }
        }
        if let Some(at) = namespace {
            for reference in self.all[at].references.iter().filter(|r| inherits(r.role)) {
                let general = self.resolve(reference).filter(|general| *general != at);
                let Some(general) = general else {
                    continue;
                };
                if let Some(found) = self.found(Some(general), name, except) {
                    return Some(found);
                }
            }
        }
        members
            .iter()
            .filter(|id| matches!(self.all[**id].metaclass, "Import" | "Expose"))
            .find_map(|id| self.imported(namespace, *id, name, except))
    }

    fn imported(
        &self,
        namespace: Option<ElementId>,
        element: ElementId,
        name: &str,
        except: Option<ElementId>,
    ) -> Option<ElementId> {
        let element = &self.all[element];
        let target = element.reference("import")?;
        let info = element.import.as_ref()?;
        let imported = self.path(namespace, target)?;
        if !info.namespace {
            if Some(imported) != except && self.all[imported].is_called(name) {
                return Some(imported);
            }
        } else if let Some(found) = self.found(Some(imported), name, except) {
            return Some(found);
        }
        if info.recursive {
            self.deep(imported, name, &mut HashSet::new(), except)
        } else {
            None
        }
    }

    /// `::**`: a member of any namespace inside, depth first.
    fn deep(
        &self,
        namespace: ElementId,
        name: &str,
        seen: &mut HashSet<ElementId>,
        except: Option<ElementId>,
    ) -> Option<ElementId> {
        if !seen.insert(namespace) {
            return None;
        }
        let members = &self.all[namespace].members;
        let named =
            (members.iter()).find(|id| Some(**id) != except && self.all[**id].is_called(name));
        named.copied().or_else(|| {
            let mut members = members.iter();
            members.find_map(|id| self.deep(*id, name, seen, except))
        })
    }

    // ---- Names for an edited text (`writing/into_text/names.rs`).

    /// `find`: the element of a qualified name, as it is read from the top of the text.
    #[cfg(feature = "full")]
    pub(super) fn find(&self, names: &[String]) -> Option<ElementId> {
        let found = self.path_steps(None, &[names.to_vec()], true, None, "import");
        found.last().copied().flatten()
    }

    /// `nameFrom`: the shortest name by which a name written where a reference is finds an element: its own, else
    /// with as many of its owners before it as it takes, at least one when `qualified`, else, or always with
    /// `from_top`, from the top of the text, which the answer says; its short name with `short`.
    #[cfg(feature = "full")]
    pub(super) fn name_from(
        &self,
        reference: &Reference,
        target: ElementId,
        (qualified, short, from_top): (bool, bool, bool),
    ) -> Option<(Vec<String>, bool)> {
        let mut names: Vec<String> = Vec::new();
        let mut is_whole = true;
        let mut at = Some(target);
        while let Some(id) = at {
            let element = &self.all[id];
            let short_name = element.short_name.as_deref();
            let own = short_name.filter(|_| short && id == target);
            let Some(name) = own.or(element.called_name()).or(short_name) else {
                is_whole = false;
                break;
            };
            names.insert(0, name.to_string());
            at = element.owner;
        }
        let owner = reference.owner;
        let finds = |scope: Option<ElementId>, tail: &[String], is_global: bool| {
            let path = [tail.to_vec()];
            let ask = || {
                let steps = self.path_steps(scope, &path, is_global, Some(owner), reference.role);
                steps.last().copied().flatten() == Some(target)
            };
            // Whatever was asked before, as the names of a ring of headers may find another then.
            ask() && self.apart(ask)
        };
        let count = names.len();
        let least = match (from_top, qualified) {
            (true, _) => count + 1,
            (_, true) => count.min(2),
            _ => 1,
        };
        for take in least..=count {
            let tail = &names[count - take..];
            if finds(self.all[owner].owner, tail, false) {
                return Some((tail.to_vec(), false));
            }
        }
        (is_whole && count > 0 && finds(None, &names, true)).then_some((names, true))
    }

    /// `featurePath`: the shortest way from a feature to an element through the features of each step, as a chain
    /// goes on, at most three in between.
    #[cfg(feature = "full")]
    pub(super) fn feature_path(&self, from: ElementId, target: ElementId) -> Option<Vec<String>> {
        const DEPTH: usize = 3;
        let name = self.all[target].called_name()?;
        let mut seen = HashSet::from([from]);
        let mut level: Vec<(ElementId, Vec<String>)> = vec![(from, Vec::new())];
        for depth in 0..=DEPTH {
            for (at, path) in &level {
                if self.member(Some(*at), name) == Some(target) {
                    let mut path = path.clone();
                    path.push(name.to_string());
                    return Some(path);
                }
            }
            if depth == DEPTH {
                break;
            }
            let mut next = Vec::new();
            for (at, path) in &level {
                for feature in self.features(*at, &mut HashSet::new(), 0) {
                    let Some(called) = self.all[feature].called_name() else {
                        continue;
                    };
                    if seen.contains(&feature) || self.member(Some(*at), called) != Some(feature) {
                        continue;
                    }
                    seen.insert(feature);
                    let mut path = path.clone();
                    path.push(called.to_string());
                    next.push((feature, path));
                }
            }
            level = next;
        }
        None
    }

    /// The features an element has, owned then inherited, each once.
    #[cfg(feature = "full")]
    fn features(
        &self,
        id: ElementId,
        seen: &mut HashSet<ElementId>,
        depth: usize,
    ) -> Vec<ElementId> {
        if depth > DEEPEST_NAME {
            self.give_up();
        }
        if depth > DEEPEST_NAME || !seen.insert(id) {
            return Vec::new();
        }
        let element = &self.all[id];
        let members = element.members.iter().copied();
        let mut found: Vec<ElementId> = members
            .filter(|member| self.all[*member].category == "usage")
            .collect();
        for reference in element.references.iter().filter(|r| inherits(r.role)) {
            if let Some(general) = self.resolve(reference) {
                found.extend(self.features(general, seen, depth + 1));
            }
        }
        let mut once = HashSet::new();
        found.retain(|one| once.insert(*one));
        found
    }

    // ---- What the checks compare.

    /// Every element as the reference's has it, each reference with what its steps resolve to, asked
    /// in the order of the text.
    pub fn json(&self) -> Value {
        let offsets = Offsets::of(&self.tree.text);
        let span = |(start, end): (usize, usize)| json!([offsets.utf16(start), offsets.utf16(end)]);
        let node_span = |id: NodeId| span(self.tree.span(Child::Node(id)));
        let elements = self.all.iter().enumerate().map(|(id, element)| {
            let m = &element.modifiers;
            let flags = [
                ("isAbstract", m.is_abstract),
                ("isVariation", m.is_variation),
                ("isComposite", m.is_composite),
                ("isPortion", m.is_portion),
                ("isVariable", m.is_variable),
                ("isSufficient", m.is_sufficient),
                ("isIndividual", m.is_individual),
                ("isDerived", m.is_derived),
                ("isConstant", m.is_constant),
                ("isReference", m.is_reference),
                ("isEnd", m.is_end),
                ("isOrdered", m.is_ordered),
                ("isNonunique", m.is_nonunique),
                ("isParallel", m.is_parallel),
                ("isNegated", m.is_negated),
                ("isStandard", m.is_standard),
                ("isAll", m.is_all),
            ];
            let mut modifiers: Vec<&str> = flags.iter().filter(|f| f.1).map(|f| f.0).collect();
            modifiers.extend(m.direction.as_deref());
            modifiers.extend(m.portion.as_deref());
            let references: Vec<Value> = element
                .references
                .iter()
                .map(|r| {
                    json!({
                        "role": r.role, "text": r.text, "path": r.path, "global": r.global,
                        "conjugated": r.conjugated, "span": node_span(r.node), "resolved": self.steps(r),
                    })
                })
                .collect();
            json!({
                "metaclass": element.metaclass,
                "category": element.category,
                "owner": element.owner,
                "members": element.members,
                "name": element.name,
                "shortName": element.short_name,
                "effectiveName": element.effective_name(),
                "calledName": element.called_name(),
                "nameSpan": element.name_token.map(|at| span(self.tree.span(Child::Token(at)))),
                "qualifiedName": element.qualified_name,
                "span": span(self.span_of(id)),
                "text": self.text_of(id),
                "visibility": element.visibility,
                "membership": element.membership,
                "afterThen": element.after_then,
                "modifiers": modifiers,
                "references": references,
                "multiplicity": element.multiplicity.as_ref().map(|m| json!({ "text": m.text, "lower": m.lower, "upper": m.upper, "span": node_span(m.node) })),
                "value": element.value.as_ref().map(|v| json!({ "operator": v.operator, "text": v.text, "span": node_span(v.expression) })),
                "annotation": element.annotation.as_ref().map(|a| json!({ "body": a.body, "locale": a.locale, "language": a.language })),
                "import": element.import.as_ref().map(|i| json!({ "namespace": i.namespace, "recursive": i.recursive, "filters": i.filters.iter().map(|f| node_span(*f)).collect::<Vec<_>>() })),
                "body": element.body.map(node_span),
            })
        });
        Value::Array(elements.collect())
    }
}

/// The elements under a node, each with its members. What an expression's body declares belongs to
/// the expression, not to the element around it.
fn visit(
    tree: &Tree,
    node: NodeId,
    owner: Option<ElementId>,
    all: &mut Vec<Element>,
    into: &mut Vec<ElementId>,
) {
    for child in tree.child_nodes(node) {
        let at = tree.node(child);
        if !at.element {
            if !at.kind.ends_with("Expression") {
                visit(tree, child, owner, all, into);
            }
            continue;
        }
        let id = all.len();
        let mut element = read_element(tree, child, owner, id);
        // `qualify`: the names from the top of the text down, where each has one.
        element.qualified_name = match (owner, &element.name) {
            (_, None) => None,
            (None, Some(name)) => Some(name.clone()),
            (Some(owner), Some(name)) => all[owner]
                .qualified_name
                .as_ref()
                .map(|around| format!("{around}::{name}")),
        };
        all.push(element);
        into.push(id);
        let mut members = Vec::new();
        visit(tree, child, Some(id), all, &mut members);
        all[id].members = members;
    }
}
