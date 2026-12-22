//! The filters of SysML v2's views and imports evaluated (`packages/model/src/sysml/text/filters.ts`):
//! on one element at a time, by its metadata and its metaclass. What cannot be evaluated is
//! undecided, with the reason in words; nothing is refused.

use std::cell::OnceCell;
use std::collections::HashSet;
use std::rc::Rc;

use super::cst::{Child, Kind, NodeId, Tree};
use super::document::{Document, ElementId, Reference, parse};
use super::errors::Fault;
use super::parser::Language;
use crate::js;

/// What a filter says of one element: kept or not, or undecided and why.
#[derive(Clone, Debug, PartialEq)]
pub enum Verdict {
    Kept(bool),
    Undecided(String),
}

/// A node with the text it stands in: a condition may be of another text than the element.
#[derive(Clone)]
pub struct At {
    pub document: Rc<Document>,
    pub node: NodeId,
}

/// How a filter's names are found.
#[derive(Clone, Copy, Debug)]
pub enum Names {
    /// `namesIn`: as the text it stands in resolves them, by the references of this element.
    In(ElementId),
    /// `namesByName`: an element of the text whose qualified name ends with it, where one does.
    ByName,
    /// None is found.
    Nothing,
}

/// The element a filter is evaluated on: one of the document, or a box drawn, by its metaclass
/// alone.
#[derive(Clone, Copy, Debug)]
pub enum Judged<'a> {
    Read(ElementId),
    Drawn(&'a str),
}

/// A metadata annotation of an element, as a filter sees it.
#[derive(Clone, Debug)]
struct Metadata {
    /// The metadata def it is typed by, where the text has it.
    type_: Option<ElementId>,
    /// Its type as written.
    type_name: String,
    /// The usage, for the values it sets; none for prefix metadata (`#Safety`).
    usage: Option<ElementId>,
}

#[derive(Clone, Debug)]
enum Value {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
    Metadata(Metadata),
    Metaclass(String),
}

/// Why there is no value: undecided, with the reason; or an error of the reference's own, which it
/// says as "not evaluated by the app" of the whole condition.
enum Stop {
    Undecided(String),
    Thrown,
}

type Valued<T = Value> = Result<T, Stop>;

fn undecided<T>(why: impl Into<String>) -> Valued<T> {
    Err(Stop::Undecided(why.into()))
}

/// `GENERAL`: SysML's metaclasses, each with the ones it specializes directly.
fn general(metaclass: &str) -> Option<&'static [&'static str]> {
    Some(match metaclass {
        "Namespace" => &["Element"],
        "Package" | "Type" => &["Namespace"],
        "LibraryPackage" => &["Package"],
        "Classifier" | "Feature" => &["Type"],
        "Definition" => &["Classifier"],
        "Usage" => &["Feature"],
        "ReferenceUsage" | "AttributeUsage" | "OccurrenceUsage" | "ConnectorAsUsage" => &["Usage"],
        "EnumerationUsage" => &["AttributeUsage"],
        "EventOccurrenceUsage" | "ItemUsage" | "PortUsage" | "ActionUsage" | "ConstraintUsage" => {
            &["OccurrenceUsage"]
        }
        "PartUsage" | "MetadataUsage" => &["ItemUsage"],
        "BindingConnectorAsUsage" | "SuccessionAsUsage" => &["ConnectorAsUsage"],
        "ConnectionUsage" => &["ConnectorAsUsage", "PartUsage"],
        "InterfaceUsage" | "AllocationUsage" => &["ConnectionUsage"],
        "FlowUsage" => &["ConnectorAsUsage", "ActionUsage"],
        "SuccessionFlowUsage" => &["FlowUsage"],
        "PerformActionUsage" => &["ActionUsage", "EventOccurrenceUsage"],
        "SendActionUsage"
        | "AcceptActionUsage"
        | "AssignmentActionUsage"
        | "TerminateActionUsage"
        | "IfActionUsage"
        | "ForLoopActionUsage"
        | "WhileLoopActionUsage"
        | "DecisionNode"
        | "MergeNode"
        | "ForkNode"
        | "JoinNode"
        | "StateUsage"
        | "TransitionUsage"
        | "CalculationUsage" => &["ActionUsage"],
        "ExhibitStateUsage" => &["StateUsage", "PerformActionUsage"],
        "CaseUsage" => &["CalculationUsage"],
        "AnalysisCaseUsage" | "VerificationCaseUsage" | "UseCaseUsage" => &["CaseUsage"],
        "IncludeUseCaseUsage" => &["UseCaseUsage", "PerformActionUsage"],
        "AssertConstraintUsage" | "RequirementUsage" => &["ConstraintUsage"],
        "SatisfyRequirementUsage" => &["RequirementUsage", "AssertConstraintUsage"],
        "ConcernUsage" | "ViewpointUsage" => &["RequirementUsage"],
        "ViewUsage" | "RenderingUsage" => &["PartUsage"],
        "AttributeDefinition" | "OccurrenceDefinition" => &["Definition"],
        "EnumerationDefinition" => &["AttributeDefinition"],
        "ItemDefinition" | "PortDefinition" | "ActionDefinition" | "ConstraintDefinition" => {
            &["OccurrenceDefinition"]
        }
        "PartDefinition" | "MetadataDefinition" => &["ItemDefinition"],
        "ConnectionDefinition" | "ViewDefinition" | "RenderingDefinition" => &["PartDefinition"],
        "InterfaceDefinition" | "AllocationDefinition" => &["ConnectionDefinition"],
        "FlowDefinition" | "StateDefinition" | "CalculationDefinition" => &["ActionDefinition"],
        "CaseDefinition" => &["CalculationDefinition"],
        "AnalysisCaseDefinition" | "VerificationCaseDefinition" | "UseCaseDefinition" => {
            &["CaseDefinition"]
        }
        "RequirementDefinition" => &["ConstraintDefinition"],
        "ConcernDefinition" | "ViewpointDefinition" => &["RequirementDefinition"],
        _ => return None,
    })
}

fn is_metaclass_name(name: &str) -> bool {
    name == "Element" || general(name).is_some()
}

/// `specializesMetaclass`.
fn specializes_metaclass(metaclass: &str, wanted: &str) -> bool {
    metaclass == wanted
        || general(metaclass)
            .unwrap_or_default()
            .iter()
            .any(|one| specializes_metaclass(one, wanted))
}

/// `namesOf`: the names of a qualified name as written, unquoted.
fn names_of(text: &str) -> Vec<&str> {
    text.split("::")
        .map(|name| {
            let name = js::trim(name);
            name.strip_prefix('\'')
                .and_then(|rest| rest.strip_suffix('\''))
                .unwrap_or(name)
        })
        .collect()
}

fn last_of(text: &str) -> &str {
    names_of(text).last().copied().unwrap_or_default()
}

/// What a name of a filter means as a type: a metaclass of SysML, or an element of the text.
enum Named {
    Metaclass(String),
    Element(Option<ElementId>, String),
}

/// How far up a definition's generals are followed, and how many values may be defined by each
/// other: the reference goes on to the end of its engine's stack.
const DEEPEST_GENERAL: usize = 500;
const DEEPEST_VALUE: usize = 50;

/// The definitions a definition specializes, it first, however far up; and their names as written
/// where the text has no element for them.
fn generals_of(document: &Document, definition: ElementId) -> (Vec<ElementId>, HashSet<String>) {
    fn visit(
        document: &Document,
        at: ElementId,
        elements: &mut Vec<ElementId>,
        written: &mut HashSet<String>,
        depth: usize,
    ) {
        if elements.contains(&at) {
            return;
        }
        if depth >= DEEPEST_GENERAL {
            document.give_up();
            return;
        }
        elements.push(at);
        for reference in &document.element(at).references {
            if !matches!(reference.role, "specialization" | "subsetting") {
                continue;
            }
            match document.resolve(reference) {
                None => {
                    written.insert(last_of(&reference.text).to_string());
                }
                Some(general) => visit(document, general, elements, written, depth + 1),
            }
        }
    }
    let (mut elements, mut written) = (Vec::new(), HashSet::new());
    visit(document, definition, &mut elements, &mut written, 0);
    (elements, written)
}

/// `metadataOf`: the metadata usages in an element's body and about it, its prefix metadata.
fn metadata_of(document: &Document, id: ElementId) -> Vec<Metadata> {
    let element = document.element(id);
    let mut found = Vec::new();
    let typed = |usage: ElementId| {
        let typing = document.element(usage).reference("typing")?;
        Some(Metadata {
            type_: document.resolve(typing),
            type_name: typing.text.clone(),
            usage: Some(usage),
        })
    };
    for member in element.members.iter().copied() {
        let usage = document.element(member);
        if usage.metaclass != "MetadataUsage" {
            continue;
        }
        let abouts: Vec<&Reference> = usage
            .references
            .iter()
            .filter(|r| r.role == "about")
            .collect();
        if !abouts.is_empty() && !abouts.iter().any(|r| document.resolve(r) == Some(id)) {
            continue;
        }
        found.extend(typed(member));
    }
    for reference in element.references.iter().filter(|r| r.role == "metadata") {
        found.push(Metadata {
            type_: document.resolve(reference),
            type_name: reference.text.clone(),
            usage: None,
        });
    }
    for other in document.about(id) {
        if document.element(*other).owner != Some(id) {
            found.extend(typed(*other));
        }
    }
    found
}

/// `isOfType`: whether a metadata annotation is of a type: that type, or (unless `exactly`) one
/// that specializes it. A name the text does not have (the standard library's): by its last name.
fn is_of_type(
    document: &Document,
    metadata: &Metadata,
    wanted: Option<ElementId>,
    text: &str,
    exactly: bool,
) -> bool {
    match (metadata.type_, wanted) {
        (Some(type_), Some(wanted)) => {
            type_ == wanted || (!exactly && generals_of(document, type_).0.contains(&wanted))
        }
        (None, _) => last_of(&metadata.type_name) == last_of(text),
        (Some(type_), None) => !exactly && generals_of(document, type_).1.contains(last_of(text)),
    }
}

/// `namesIn` and `namesByName`: the element a name of a filter names, if any.
fn named(document: &Document, names: Names, at: &At) -> Option<ElementId> {
    match names {
        Names::Nothing => None,
        Names::In(owner) => {
            let span = at.document.tree.span(Child::Node(at.node));
            let references = &document.element(owner).references;
            let same = |r: &&Reference| document.tree.span(Child::Node(r.node)) == span;
            document.resolve(references.iter().rfind(same)?)
        }
        Names::ByName => {
            let text = at.print();
            let wanted = names_of(js::trim(&text));
            let mut found = document.all.iter().enumerate().filter(|(_, element)| {
                element
                    .qualified_name
                    .as_deref()
                    .is_some_and(|name| names_of(name).ends_with(&wanted))
            });
            let first = found.next()?.0;
            found.next().is_none().then_some(first)
        }
    }
}

impl At {
    fn tree(&self) -> &Tree {
        &self.document.tree
    }

    fn print(&self) -> String {
        self.tree().print(Child::Node(self.node))
    }

    fn at(&self, node: NodeId) -> At {
        At {
            document: Rc::clone(&self.document),
            node,
        }
    }

    /// `significant`: the children but for trivia.
    fn parts(&self) -> Vec<Child> {
        let children = self.tree().node(self.node).children.iter().copied();
        children
            .filter(|child| match child {
                Child::Token(at) => !self.tree().token(*at).kind.is_trivia(),
                Child::Node(_) => true,
            })
            .collect()
    }

    /// The text of a part that is a token.
    fn token(&self, part: Option<&Child>) -> Option<&str> {
        match part {
            Some(Child::Token(at)) => Some(self.tree().token_text(*at)),
            _ => None,
        }
    }

    /// `said`: a part as a message names it, on one line.
    fn said(&self, part: Child) -> String {
        format!(
            "'{}'",
            js::collapse_spaces(js::trim(&self.tree().print(part)))
        )
    }

    fn not_evaluated<T>(&self, part: Child) -> Valued<T> {
        undecided(format!("{} is not evaluated by the app", self.said(part)))
    }

    /// Not evaluated, itself.
    fn unknown<T>(&self) -> Valued<T> {
        self.not_evaluated(Child::Node(self.node))
    }
}

/// One of two sides of an operator: its value, or why it is undecided, for the logic of three
/// values.
type Side = Result<Value, String>;
/// Whether a side holds, or why that is undecided.
type Holds = Result<bool, String>;

struct Evaluation<'a> {
    document: &'a Rc<Document>,
    element: Judged<'a>,
    names: Names,
    metadata: OnceCell<Vec<Metadata>>,
    /// The values of metadata this one is worked out for, from the first.
    asked: Vec<NodeId>,
}

impl<'a> Evaluation<'a> {
    fn new(document: &'a Rc<Document>, element: Judged<'a>, names: Names) -> Evaluation<'a> {
        Evaluation {
            document,
            element,
            names,
            metadata: OnceCell::new(),
            asked: Vec::new(),
        }
    }

    fn metaclass(&self) -> &'a str {
        match self.element {
            Judged::Read(id) => self.document.element(id).metaclass,
            Judged::Drawn(metaclass) => metaclass,
        }
    }

    fn annotations(&self) -> &[Metadata] {
        self.metadata.get_or_init(|| match self.element {
            Judged::Read(id) => metadata_of(self.document, id),
            Judged::Drawn(_) => Vec::new(),
        })
    }

    fn value(&self, at: &At) -> Valued {
        let parts = at.parts();
        match at.tree().node(at.node).kind {
            "FilterCondition" | "SequenceExpression" => {
                let mut inner = parts.iter().filter_map(|part| match part {
                    Child::Node(id) => Some(*id),
                    Child::Token(_) => None,
                });
                let one = inner.next().filter(|_| inner.next().is_none());
                let comma = parts.iter().any(|part| at.token(Some(part)) == Some(","));
                match one.filter(|_| !comma) {
                    Some(one) => self.value(&at.at(one)),
                    None => undecided(format!(
                        "{} is a sequence, not one value",
                        at.said(Child::Node(at.node))
                    )),
                }
            }
            "LiteralExpression" => literal(at, &parts),
            "ClassificationExpression" => self.classification(at, &parts),
            "OperatorExpression" => self.operator(at, &parts),
            "FeatureChainExpression" => self.feature_of(at, &parts),
            "FeatureReferenceExpression" => self.feature_named(at, &parts),
            _ => at.unknown(),
        }
    }

    /// What a qualified name of a filter means as a type: a metaclass of SysML, or an element of
    /// the text.
    fn type_named(&self, at: &At) -> Named {
        let printed = at.print();
        let text = js::trim(&printed);
        if let Some(element) = named(self.document, self.names, at) {
            return Named::Element(Some(element), text.to_string());
        }
        // `SysML::PartUsage`, `KerML::Feature`, or a metaclass named alone.
        match names_of(text)[..] {
            [last] | ["SysML" | "KerML", last] if is_metaclass_name(last) => {
                Named::Metaclass(last.to_string())
            }
            _ => Named::Element(None, text.to_string()),
        }
    }

    /// `@T`, `istype T`, `hastype T`, `as T`, of the element itself (no first operand).
    fn classification(&self, at: &At, parts: &[Child]) -> Valued {
        let (Some(operator), Some(Child::Node(type_)), 2) =
            (at.token(parts.first()), parts.get(1), parts.len())
        else {
            return undecided(format!(
                "{} tests another operand than the element",
                at.said(Child::Node(at.node))
            ));
        };
        let (cast, exactly) = (operator == "as", operator == "hastype");
        let (element, text) = match self.type_named(&at.at(*type_)) {
            Named::Element(element, text) => (element, text),
            Named::Metaclass(wanted) => {
                let own = self.metaclass();
                if cast {
                    if own != wanted && js::inherited(own) {
                        return Err(Stop::Thrown);
                    }
                    return Ok(if specializes_metaclass(own, &wanted) {
                        Value::Metaclass(own.to_string())
                    } else {
                        Value::Null
                    });
                }
                if !is_metaclass_name(own) {
                    return undecided(format!("the app does not know the metaclass {own}"));
                }
                return Ok(Value::Bool(if exactly {
                    own == wanted
                } else {
                    specializes_metaclass(own, &wanted)
                }));
            }
        };
        // Each annotation is asked, as the reference asks: what a name resolves to is kept.
        let matching: Vec<&Metadata> = self
            .annotations()
            .iter()
            .filter(|one| is_of_type(self.document, one, element, &text, exactly))
            .collect();
        if cast {
            return Ok(matching
                .first()
                .map_or(Value::Null, |one| Value::Metadata((*one).clone())));
        }
        Ok(Value::Bool(!matching.is_empty()))
    }

    fn operator(&self, at: &At, parts: &[Child]) -> Valued {
        if let [_, operand] = parts
            && let Some(op) = at.token(parts.first())
        {
            let value = self.operand(at, *operand)?;
            return match op {
                "not" => Ok(match value {
                    Value::Null => Value::Null,
                    value => Value::Bool(!truth(&value, at, *operand)?),
                }),
                "-" => Ok(Value::Number(-number(&value, at, *operand)?)),
                "+" => Ok(Value::Number(number(&value, at, *operand)?)),
                _ => at.unknown(),
            };
        }
        if parts.len() < 3 || parts.len().is_multiple_of(2) {
            return at.unknown();
        }
        // Left to right: `a or b or c`.
        let mut left = self.attempt(at, parts[0])?;
        for i in (1..parts.len()).step_by(2) {
            let Some(op) = at.token(parts.get(i)) else {
                return at.unknown();
            };
            left = self.binary(at, op, left, parts[i + 1], parts[i - 1])?;
        }
        left.map_err(Stop::Undecided)
    }

    /// A value, or why it is undecided.
    fn attempt(&self, at: &At, part: Child) -> Valued<Side> {
        match self.operand(at, part) {
            Ok(value) => Ok(Ok(value)),
            Err(Stop::Undecided(why)) => Ok(Err(why)),
            Err(Stop::Thrown) => Err(Stop::Thrown),
        }
    }

    fn operand(&self, at: &At, part: Child) -> Valued {
        match part {
            Child::Token(_) => at.not_evaluated(part),
            Child::Node(node) => self.value(&at.at(node)),
        }
    }

    fn binary(
        &self,
        at: &At,
        op: &str,
        left: Side,
        right_part: Child,
        left_part: Child,
    ) -> Valued<Side> {
        let holds = |side: Side, part: Child| -> Valued<Holds> {
            match side {
                Err(why) => Ok(Err(why)),
                Ok(value) => truth(&value, at, part).map(Ok),
            }
        };
        // `and`, `or` and `implies` decide without their right side where the left one does: the
        // value a left side of this decides, and what the whole is then; else a right side of that.
        let decides = match op {
            "and" | "&" => Some((false, false, false)),
            "or" | "|" => Some((true, true, true)),
            "implies" => Some((false, true, true)),
            _ => None,
        };
        if let Some((by_left, then, by_right)) = decides {
            let a = holds(left, left_part)?;
            if a == Ok(by_left) {
                return Ok(Ok(Value::Bool(then)));
            }
            let b = holds(self.attempt(at, right_part)?, right_part)?;
            if b == Ok(by_right) {
                return Ok(Ok(Value::Bool(by_right)));
            }
            return Ok(a.and(b).map(Value::Bool));
        }
        let Ok(left) = left else {
            return Ok(left);
        };
        let right = match self.attempt(at, right_part)? {
            Ok(right) => right,
            undecided => return Ok(undecided),
        };
        let value = match op {
            "xor" => Value::Bool(truth(&left, at, left_part)? != truth(&right, at, right_part)?),
            "==" | "===" => Value::Bool(self.same(&left, &right)?),
            "!=" | "!==" => Value::Bool(!self.same(&left, &right)?),
            _ if matches!(left, Value::Null) || matches!(right, Value::Null) => Value::Null,
            "<" | "<=" | ">" | ">=" => {
                let order = match (&left, &right) {
                    (Value::Text(a), Value::Text(b)) => Some(js::utf16_cmp(a, b)),
                    _ => {
                        number(&left, at, left_part)?.partial_cmp(&number(&right, at, right_part)?)
                    }
                };
                Value::Bool(order.is_some_and(|order| match op {
                    "<" => order.is_lt(),
                    "<=" => order.is_le(),
                    ">" => order.is_gt(),
                    _ => order.is_ge(),
                }))
            }
            "+" | "-" | "*" | "/" | "%" => match (op, &left, &right) {
                ("+", Value::Text(a), Value::Text(b)) => Value::Text(format!("{a}{b}")),
                _ => {
                    let a = number(&left, at, left_part)?;
                    let b = number(&right, at, right_part)?;
                    Value::Number(match op {
                        "+" => a + b,
                        "-" => a - b,
                        "*" => a * b,
                        "/" => a / b,
                        _ => a % b,
                    })
                }
            },
            _ => {
                return undecided(format!("the operator '{op}' is not evaluated by the app"));
            }
        };
        Ok(Ok(value))
    }

    /// `(as Safety).isMandatory`: a feature of the metadata a cast gives.
    fn feature_of(&self, at: &At, parts: &[Child]) -> Valued {
        let [base, _, Child::Node(feature)] = parts else {
            return at.unknown();
        };
        if at.token(parts.get(1)) != Some(".") {
            return at.unknown();
        }
        match self.operand(at, *base)? {
            Value::Null => Ok(Value::Null),
            Value::Metadata(metadata) => {
                let name = at.at(*feature).print();
                self.value_of(&metadata, last_of(js::trim(&name)), at)
            }
            _ => undecided(format!(
                "{} names a feature of what is no metadata",
                at.said(Child::Node(at.node))
            )),
        }
    }

    /// `Safety::isMandatory`: a feature of a metadata def, on the element's metadata of that def.
    fn feature_named(&self, at: &At, parts: &[Child]) -> Valued {
        let [Child::Node(name)] = parts else {
            return at.unknown();
        };
        let found = named(self.document, self.names, &at.at(*name)).and_then(|feature| {
            let feature = self.document.element(feature);
            let definition = self.document.element(feature.owner?);
            (definition.metaclass == "MetadataDefinition").then_some((
                feature,
                feature.owner?,
                definition,
            ))
        });
        let Some((feature, id, definition)) = found else {
            return undecided(format!(
                "{} names no feature of a metadata def in the file",
                at.said(Child::Node(at.node))
            ));
        };
        let text = definition.name.as_deref().unwrap_or_default();
        let metadata = self
            .annotations()
            .iter()
            .find(|one| is_of_type(self.document, one, Some(id), text, false));
        match metadata {
            None => Ok(Value::Null),
            Some(metadata) => {
                self.value_of(metadata, feature.effective_name().unwrap_or_default(), at)
            }
        }
    }

    /// The value a metadata annotation gives a feature: as its body sets it, else as its def's
    /// default.
    fn value_of(&self, metadata: &Metadata, feature: &str, at: &At) -> Valued {
        let member_of = |of: ElementId| {
            let members = &self.document.element(of).members;
            members
                .iter()
                .map(|id| self.document.element(*id))
                .find(|member| {
                    member.effective_name() == Some(feature)
                        || member.name.as_deref() == Some(feature)
                })
        };
        let set = metadata.usage.and_then(member_of);
        let value = set.and_then(|set| set.value.as_ref()).or_else(|| {
            // A feature the metadata def declares or inherits.
            let generals = generals_of(self.document, metadata.type_?).0;
            generals.into_iter().find_map(member_of)?.value.as_ref()
        });
        match value {
            Some(value) => self.constant(value.expression, at),
            None => undecided(format!("'{feature}' has no value")),
        }
    }

    /// A value set in a metadata body: literals and what they make, nothing of the element. One
    /// defined by itself (`a = (as M).a`) runs the reference's stack full, which it catches.
    fn constant(&self, expression: NodeId, at: &At) -> Valued {
        if self.asked.contains(&expression) {
            return Err(Stop::Thrown);
        }
        if self.asked.len() >= DEEPEST_VALUE {
            self.document.give_up();
            return Err(Stop::Thrown);
        }
        let mut evaluation = Evaluation::new(self.document, self.element, Names::Nothing);
        evaluation.asked.clone_from(&self.asked);
        evaluation.asked.push(expression);
        let expression = At {
            document: Rc::clone(self.document),
            node: expression,
        };
        match evaluation.value(&expression)? {
            Value::Metadata(_) | Value::Metaclass(_) => at.unknown(),
            value => Ok(value),
        }
    }

    /// `same`: two values alike. What a cast gives is compared as JSON text, which an element of
    /// the text has only when it stands at the top, with no members and no names in its header:
    /// any other names itself by its owner, and the reference throws.
    fn same(&self, a: &Value, b: &Value) -> Valued<bool> {
        let written = |value: &Value| match value {
            Value::Metadata(metadata) => {
                let circles = |id: ElementId| {
                    let element = self.document.element(id);
                    element.owner.is_some()
                        || !element.members.is_empty()
                        || !element.references.is_empty()
                };
                if metadata.usage.is_some() || metadata.type_.is_some_and(circles) {
                    return Err(Stop::Thrown);
                }
                Ok(Some((metadata.type_, metadata.type_name.clone())))
            }
            _ => Ok(None),
        };
        Ok(match (a, b) {
            (Value::Metadata(_), _) => written(a)? == written(b)?,
            (Value::Metaclass(a), Value::Metaclass(b)) => a == b,
            (Value::Metaclass(_), _) => {
                written(b)?;
                false
            }
            (Value::Null, Value::Null) => true,
            (Value::Bool(a), Value::Bool(b)) => a == b,
            (Value::Number(a), Value::Number(b)) => a == b,
            (Value::Text(a), Value::Text(b)) => a == b,
            _ => false,
        })
    }
}

fn literal(at: &At, parts: &[Child]) -> Valued {
    let [Child::Token(token)] = parts else {
        return at.unknown();
    };
    let text = at.tree().token_text(*token);
    Ok(match (at.tree().token(*token).kind, text) {
        (Kind::Integer | Kind::Real, _) => Value::Number(text.parse().unwrap_or(f64::NAN)),
        (Kind::String, _) => Value::Text(without_escapes(&text[1..text.len() - 1])),
        (_, "true") => Value::Bool(true),
        (_, "false") => Value::Bool(false),
        _ => return at.unknown(),
    })
}

/// `text.replace(/\\(.)/g, '$1')`: a line end is no `.`, so its backslash stays.
fn without_escapes(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        let escapes = c == '\\'
            && chars
                .peek()
                .is_some_and(|c| !matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}'));
        out.push(if escapes {
            chars.next().unwrap_or(c)
        } else {
            c
        });
    }
    out
}

fn truth(value: &Value, at: &At, part: Child) -> Valued<bool> {
    match value {
        Value::Bool(value) => Ok(*value),
        Value::Null => Ok(false),
        _ => undecided(format!("{} is no Boolean", at.said(part))),
    }
}

fn number(value: &Value, at: &At, part: Child) -> Valued<f64> {
    match value {
        Value::Number(value) => Ok(*value),
        _ => undecided(format!("{} is no number", at.said(part))),
    }
}

/// `evaluateSysmlFilter`: what a filter condition says of an element of a document.
pub fn evaluate(document: &Rc<Document>, condition: &At, element: Judged, names: Names) -> Verdict {
    let evaluation = Evaluation::new(document, element, names);
    let kept = evaluation
        .value(condition)
        .and_then(|value| truth(&value, condition, Child::Node(condition.node)));
    match kept {
        Ok(kept) => Verdict::Kept(kept),
        Err(Stop::Undecided(why)) => Verdict::Undecided(why),
        // Never refused: what the evaluation does not know how to read is undecided too.
        Err(Stop::Thrown) => Verdict::Undecided(format!(
            "{} is not evaluated by the app",
            condition.said(Child::Node(condition.node))
        )),
    }
}

/// `parseSysmlFilter`: a filter condition as written after `filter`, read on its own; none when it
/// does not read.
pub fn parse_filter(text: &str) -> Result<Option<At>, Fault> {
    let document = match parse(
        &format!("package F {{\n    filter {text};\n}}\n"),
        Language::Sysml,
    ) {
        Err(Fault::Unread(_)) => return Ok(None),
        read => read?,
    };
    let first = document.elements.first();
    let [filter] = first.map_or(&[][..], |id| &document.element(*id).members) else {
        return Ok(None);
    };
    let filter = document.element(*filter);
    if filter.metaclass != "ElementFilter" || !filter.members.is_empty() {
        return Ok(None);
    }
    let node = condition_of(&document, filter.node);
    Ok(node.map(|node| At { document, node }))
}

/// The `FilterCondition` of a `filter`.
pub fn condition_of(document: &Document, node: NodeId) -> Option<NodeId> {
    let tree = &document.tree;
    tree.child_nodes(node)
        .find(|id| tree.node(*id).kind == "FilterCondition")
}
