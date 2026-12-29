//! `uml/xmiUnmapped.ts`: what no other mapping has a place for: a class or a dependency, with its metaclass and
//! parts kept.

use super::class::classifier;
use super::context::{Context, ends, uml, uml_is};
use super::node::{Id, element};
use super::object::slots_kept;
use super::parts::{ends_kept, flag};
use crate::export::words::text;

pub(super) fn write(context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
    let mut written = Vec::new();
    for one in boxes.iter().map(|at| &context.boxes[*at]) {
        let mut made = classifier(context, one, "Class");
        for part in ["metaclass", "kind", "classifier", "type", "multiplicity"] {
            made = made.keeping(part, uml(one, part));
        }
        let made = made
            .keeping("applied", flag(uml_is(one, "applied")))
            .keeping("interaction", uml(one, "interaction"))
            .keeping("specification", uml(one, "specification"))
            .parts(slots_kept(context, one));
        written.push(context.add(made));
    }
    for at in lines {
        let line = &context.lines[*at];
        let (from, to) = ends(line);
        let mut made = element("packagedElement", "Dependency", &context.line_ids[*at])
            .with("name", text(line, "label"))
            .with("client", from)
            .with("supplier", to);
        for part in ["metaclass", "extensionPoint", "trigger", "guard", "effect"] {
            made = made.keeping(part, uml(line, part));
        }
        made = made.keeping("interrupting", flag(uml_is(line, "interrupting")));
        for part in ["visibility", "association", "kind"] {
            made = made.keeping(part, uml(line, part));
        }
        written.push(context.add(made.parts(ends_kept(context, line))));
    }
    written
}
