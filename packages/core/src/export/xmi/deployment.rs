//! `uml/xmiDeployment.ts`: nodes, execution environments and artifacts, and the manifestations, deployments and
//! communication paths between them.

use serde_json::Value;

use super::class::{association, classifier};
use super::context::{Context, ends};
use super::node::{Id, element};
use super::parts::{CLASSIFIER, NAMED, TYPES, has_only, line_has_only};
use crate::export::words::{id, metaclass, text};

const NODES: &[&str] = &["Node", "ExecutionEnvironment"];

pub(super) fn takes_box(one: &Value) -> bool {
    matches!(
        metaclass(one),
        Some("Node" | "ExecutionEnvironment" | "Artifact")
    ) && has_only(one, &[NAMED, CLASSIFIER])
}

pub(super) fn takes_line(line: &Value, context: &Context) -> bool {
    if !line_has_only(line) {
        return false;
    }
    let (from, to) = ends(line);
    match metaclass(line) {
        // What may be a packaged element (`PACKAGEABLE_METACLASSES`).
        Some("Manifestation") => {
            context.is_a(from, &["Artifact"])
                && (context.is_a(to, TYPES)
                    || context.is_a(to, &["Package", "Profile", "InstanceSpecification"]))
        }
        Some("Deployment") => {
            context.is_a(from, &["Artifact", "InstanceSpecification"])
                && context.is_a(
                    to,
                    &["Node", "ExecutionEnvironment", "InstanceSpecification"],
                )
        }
        Some("CommunicationPath") => context.is_a(from, TYPES) && context.is_a(to, TYPES),
        _ => false,
    }
}

pub(super) fn write(context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
    let mut written = Vec::new();
    for one in boxes.iter().map(|at| &context.boxes[*at]) {
        let of = metaclass(one).unwrap_or_default();
        let mut made = classifier(context, one, of);
        let owner = context.owner_of(id(one)).filter(|_| NODES.contains(&of));
        if let Some(owner) = owner.filter(|owner| context.is_a(owner, NODES)) {
            made.tag = "nestedNode".into();
            made = made.owned_by(owner);
        }
        written.push(context.add(made));
    }
    for at in lines {
        let (line, id) = (&context.lines[*at], &context.line_ids[*at]);
        let (from, to) = ends(line);
        let made = |tag: &str, of: &str, client: &str, supplier: &str| {
            element(tag, of, id)
                .owned_by(client)
                .with("name", text(line, "label"))
                .with("client", client)
                .with("supplier", supplier)
        };
        written.push(match metaclass(line) {
            Some("Manifestation") => context
                .add(made("manifestation", "Manifestation", from, to).with("utilizedElement", to)),
            Some("Deployment") => context
                .add(made("deployment", "Deployment", to, from).with("deployedArtifact", from)),
            _ => association(context, line, id, "CommunicationPath"),
        });
    }
    written
}
