//! `uml/xmiUseCase.ts`: actors and use cases, and the includes and extends between use cases.

use indexmap::IndexMap;
use serde_json::Value;

use super::class::classifier;
use super::context::{Context, ends, uml};
use super::node::{Id, element};
use super::parts::{NAMED, TYPES, ends_kept, has_only, line_has_only};
use crate::export::words::{id, metaclass, text};

pub(super) fn takes_box(one: &Value) -> bool {
    matches!(metaclass(one), Some("Actor" | "UseCase"))
        && has_only(one, &[NAMED, &["isAbstract", "literals"]])
}

pub(super) fn takes_line(line: &Value, context: &Context) -> bool {
    let (from, to) = ends(line);
    matches!(metaclass(line), Some("Include" | "Extend"))
        && line_has_only(line)
        && [from, to].iter().all(|end| context.is_a(end, &["UseCase"]))
}

pub(super) fn write(context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
    let mut written: IndexMap<&str, Id> = IndexMap::new();
    for one in boxes.iter().map(|at| &context.boxes[*at]) {
        let of = metaclass(one).unwrap_or_default();
        let mut made = classifier(context, one, of);
        let subject = context.owner_of(id(one)).filter(|_| of == "UseCase");
        if let Some(subject) = subject.filter(|subject| context.is_a(subject, TYPES)) {
            made = made.with("subject", subject);
        }
        written.insert(id(one), context.add(made));
    }
    // The extension points of each extended use case, by name, in the order of the extends.
    let mut points: IndexMap<&str, Vec<&str>> = IndexMap::new();
    let point = |of: &str, at: usize| format!("{of}.extensionPoint.{}", at + 1);
    let mut links = Vec::new();
    for at in lines {
        let (line, id) = (&context.lines[*at], &context.line_ids[*at]);
        let (from, to) = ends(line);
        let label = text(line, "label");
        let made = if metaclass(line) == Some("Include") {
            element("include", "Include", id)
                .with("name", label)
                .with("addition", to)
        } else {
            let location = uml(line, "extensionPoint").map(|name| {
                let names = points.entry(to).or_default();
                let found = names.iter().position(|one| *one == name);
                point(
                    to,
                    found.unwrap_or_else(|| {
                        names.push(name);
                        names.len() - 1
                    }),
                )
            });
            element("extend", "Extend", id)
                .with("name", label)
                .with("extendedCase", to)
                .with("extensionLocation", location)
        };
        links.push(context.add(made.owned_by(from).parts(ends_kept(context, line))));
    }
    for (of, names) in points {
        let made: Vec<Id> = (names.iter().enumerate())
            .map(|(at, name)| {
                context.add(
                    element("extensionPoint", "ExtensionPoint", &point(of, at)).with("name", *name),
                )
            })
            .collect();
        (context.nodes).change(written[of], |node| node.children.extend(made));
    }
    written.into_values().chain(links).collect()
}
