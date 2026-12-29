//! `uml/xmiPackage.ts` and `uml/xmiPackageImport.ts`: packages, the profiles they apply, their imports and merges.

use serde_json::Value;

use super::context::{Context, ends, name, uml, uml_is, uml_list};
use super::node::{Id, element};
use super::parts::{flag, line_has_only};
use crate::export::words::{id, metaclass, text};

/// A package without features, which a `uml:Package` has no place for, and that no line joins as a classifier.
pub(super) fn takes_box(one: &Value, context: &Context) -> bool {
    metaclass(one) == Some("Package")
        && ["attributes", "operations", "literals"]
            .iter()
            .all(|part| uml_list(one, part).is_empty())
        && !context.is_joined_as_classifier(id(one))
}

fn joins(line: &Value, context: &Context, to: &str) -> bool {
    let (from, at) = ends(line);
    context.is_a(from, &["Package"]) && context.is_a(at, &[to])
}

pub(super) fn takes_applied(line: &Value, context: &Context) -> bool {
    metaclass(line) == Some("ProfileApplication") && joins(line, context, "Profile")
}

pub(super) fn takes_import(line: &Value, context: &Context) -> bool {
    matches!(metaclass(line), Some("PackageImport" | "PackageMerge"))
        && line_has_only(line)
        && joins(line, context, "Package")
}

pub(super) fn write(context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
    let mut written = Vec::new();
    for one in boxes.iter().map(|at| &context.boxes[*at]) {
        written.push(
            context.add(
                element("packagedElement", "Package", id(one))
                    .with("name", name(one))
                    .with("visibility", uml(one, "visibility"))
                    .keeping("isAbstract", flag(uml_is(one, "isAbstract"))),
            ),
        );
    }
    for at in lines {
        let (from, to) = ends(&context.lines[*at]);
        written.push(
            context.add(
                element(
                    "profileApplication",
                    "ProfileApplication",
                    &context.line_ids[*at],
                )
                .owned_by(from)
                .with("appliedProfile", to)
                .keeping("label", text(&context.lines[*at], "label")),
            ),
        );
    }
    written
}

pub(super) fn write_imports(context: &Context, lines: &[usize]) -> Vec<Id> {
    let import = |at: &usize| {
        let (line, id) = (&context.lines[*at], &context.line_ids[*at]);
        let (from, to) = ends(line);
        let made = if metaclass(line) == Some("PackageImport") {
            element("packageImport", "PackageImport", id)
                .with("importedPackage", to)
                .with("visibility", uml(line, "visibility"))
        } else {
            element("packageMerge", "PackageMerge", id).with("mergedPackage", to)
        };
        context.add(made.owned_by(from).keeping("label", text(line, "label")))
    };
    lines.iter().map(import).collect()
}

/// `nestInPackages`: each packaged element of a box is kept by the package it stands in.
pub(super) fn nest(context: &Context, written: &[Id]) {
    for at in written {
        let owner = context.nodes.read(*at, |node| {
            let id = node.id()?;
            if node.owner.is_some() || node.tag != "packagedElement" {
                return None;
            }
            context.box_of(id)?;
            let owner = context.owner_of(id)?;
            (owner != id && context.is_a(owner, &["Package"])).then_some(owner)
        });
        if let Some(owner) = owner {
            (context.nodes).change(*at, |node| node.owner = Some(owner.to_string()));
        }
    }
}
