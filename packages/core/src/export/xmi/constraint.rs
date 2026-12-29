//! `uml/xmiConstraint.ts`: OCL constraints, a `uml:Constraint` for each clause, kept by what it constrains.

use serde_json::Value;

use super::clauses::{Clause, clauses};
use super::context::{Context, name, uml, uml_list};
use super::node::{Id, element};
use super::parts::{NAMED, has_only};
use crate::export::words::{id, list, metaclass, text};

/// What UML keeps rules in.
const NAMESPACES: &[&str] = &[
    "Class",
    "Interface",
    "DataType",
    "PrimitiveType",
    "Enumeration",
    "Stereotype",
    "Package",
    "Model",
    "Profile",
    "Component",
    "Node",
    "Device",
    "ExecutionEnvironment",
    "Artifact",
    "Actor",
    "UseCase",
    "Association",
    "StateMachine",
    "Activity",
    "Interaction",
    "State",
    "Operation",
];

pub(super) fn takes_box(one: &Value, context: &Context) -> bool {
    metaclass(one) == Some("Constraint")
        && has_only(one, &[NAMED, &["specification"]])
        && !context.is_joined_as_classifier(id(one))
}

/// Where a clause is written, and what it constrains.
#[derive(Default)]
struct Placed {
    owner: Option<String>,
    owner_attribute: Option<&'static str>,
    constrained: Option<String>,
    /// Its kind, where UML has no place that says it.
    kind: Option<&'static str>,
}

/// The id of an operation as the classifiers write it.
fn operation_of(context: &Context, of: &str, named: &str) -> Option<String> {
    let operations = uml_list(context.box_of(of)?, "operations");
    let at = operations
        .iter()
        .position(|one| text(one, "name") == Some(named))?;
    Some(format!("{of}.operation.{}", at + 1))
}

fn place(context: &Context, one: &Value, clause: Option<&Clause>, line: Option<usize>) -> Placed {
    let on = text(one, "attachedTo");
    let stuck = on.filter(|on| context.is_element(on) && context.is_a(on, NAMESPACES));
    let named = clause
        .and_then(|clause| context.named(clause.context.classifier.as_deref()?, NAMESPACES))
        .map(id);
    // Where UML keeps an operation's rule of each kind.
    let role = clause.and_then(|clause| match clause.kind {
        "pre" => Some("precondition"),
        "post" => Some("postcondition"),
        "body" => Some("bodyCondition"),
        _ => None,
    });
    if let (Some(role), Some(clause), Some(of)) = (role, clause, named.or(stuck))
        && let Some(operation) = &clause.context.operation
        && let Some(operation) = operation_of(context, of, operation)
    {
        return Placed {
            owner: Some(operation.clone()),
            owner_attribute: Some(role),
            constrained: Some(operation),
            kind: None,
        };
    }
    let kind = clause
        .map(|clause| clause.kind)
        .filter(|kind| *kind != "inv");
    if let Some(at) = line {
        let id = context.line_ids[at].clone();
        let rules = metaclass(&context.lines[at])
            .is_some_and(|of| matches!(of, "Association" | "CommunicationPath"));
        return Placed {
            owner: rules.then(|| id.clone()),
            constrained: Some(id),
            kind,
            ..Placed::default()
        };
    }
    Placed {
        owner: stuck.map(str::to_string),
        constrained: named.or(stuck).or(on).map(str::to_string),
        kind,
        ..Placed::default()
    }
}

pub(super) fn write(context: &Context, boxes: &[usize]) -> Vec<Id> {
    let mut written = Vec::new();
    for one in boxes.iter().map(|at| &context.boxes[*at]) {
        let whole = uml(one, "specification").unwrap_or_default();
        let clauses = clauses(whole);
        let line = context.lines.iter().position(|line| {
            let mut constraints = list(line, "constraints").iter();
            constraints.any(|by| by.as_str() == Some(id(one)))
        });
        // A text with no clause it can read off is written whole, as it is.
        for at in 0..clauses.len().max(1) {
            let clause = clauses.get(at);
            let of = match at {
                0 => id(one).to_string(),
                _ => format!("{}.{}", id(one), at + 1),
            };
            let placed = place(context, one, clause, line);
            let body = clause.map_or(whole, |clause| &clause.expression);
            let specification = element(
                "specification",
                "OpaqueExpression",
                &format!("{of}.specification"),
            )
            .holding([
                context.nodes.body(body),
                context.nodes.text("language", "OCL"),
            ]);
            let tag = if placed.owner.is_some() {
                "ownedRule"
            } else {
                "packagedElement"
            };
            let made = element(tag, "Constraint", &of);
            let made = if at == 0 {
                made.with("name", name(one))
                    .with("visibility", uml(one, "visibility"))
                    .keeping("specification", (body != whole).then_some(whole))
            } else {
                made.with("name", clause.and_then(|clause| clause.name.as_deref()))
                    .keeping("clauseOf", id(one))
            };
            let mut made = made
                .with("constrainedElement", placed.constrained)
                .holding([context.add(specification)])
                .keeping("clause", placed.kind)
                .owned_by(placed.owner);
            made.owner_attribute = placed.owner_attribute;
            written.push(context.add(made));
        }
    }
    written
}
