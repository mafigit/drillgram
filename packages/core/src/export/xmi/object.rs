//! `uml/xmiObject.ts`: objects with their slots, and the links between them.

use serde_json::Value;

use super::class;
use super::context::{Context, ends, name, uml, uml_list};
use super::node::{Id, element, node};
use super::parts::{NAMED, TYPES, ends_kept, has_only, line_has_only};
use crate::export::words::{id, metaclass, text};
use crate::uml_data::element_parts;

const INSTANCE: &str = "InstanceSpecification";

pub(super) fn takes_box(one: &Value) -> bool {
    metaclass(one) == Some(INSTANCE) && has_only(one, &[NAMED, element_parts(INSTANCE)])
}

pub(super) fn takes_line(line: &Value, context: &Context) -> bool {
    let (from, to) = ends(line);
    metaclass(line) == Some("Link")
        && line_has_only(line)
        && [from, to].iter().all(|end| context.is_a(end, &[INSTANCE]))
        && association_of(context, line).is_some()
}

/// The association a link is an instance of: the first of its name the class diagram's mapping writes.
fn association_of(context: &Context, line: &Value) -> Option<usize> {
    let name = uml(line, "association");
    context.lines.iter().position(|one| {
        metaclass(one) == Some("Association")
            && text(one, "label") == name
            && class::takes_line(one, context)
    })
}

/// The elements that keep what a slot says, as Drillgram reads it back.
pub(super) fn slots_kept(context: &Context, one: &Value) -> Vec<Id> {
    let kept = |slot: &Value| {
        context.add(
            node("slot")
                .with("feature", text(slot, "feature"))
                .with("value", text(slot, "value")),
        )
    };
    uml_list(one, "slots").iter().map(kept).collect()
}

fn instance(context: &Context, one: &Value) -> Id {
    let of = uml(one, "classifier");
    let typed = context.type_of(of);
    let classifier = of.and_then(|of| context.named(of, TYPES));
    let attributes = classifier.map_or(&[][..], |of| uml_list(of, "attributes"));
    let slots = uml_list(one, "slots");
    let feature_of = |slot: &Value| {
        let named = text(slot, "feature");
        attributes.iter().position(|one| text(one, "name") == named)
    };
    let features: Option<Vec<usize>> = slots.iter().map(feature_of).collect();
    if let Some(child) = typed.child {
        (context.nodes).change(child, |node| node.tag = "classifier".into());
    }
    let made = element("packagedElement", INSTANCE, id(one))
        .with("name", name(one))
        .with("visibility", uml(one, "visibility"))
        .with("classifier", typed.attribute)
        .holding(typed.child);
    let Some(features) = features else {
        return context.add(made.parts(slots_kept(context, one)));
    };
    let mut held = Vec::new();
    for (at, (slot, feature)) in slots.iter().zip(features).enumerate() {
        let of = classifier.map(id).unwrap_or_default();
        let slot_id = format!("{}.slot.{}", id(one), at + 1);
        let value = text(slot, "value")
            .map(|value| (context.nodes).opaque("value", &format!("{slot_id}.value"), value));
        held.push(
            context.add(
                element("slot", "Slot", &slot_id)
                    .with("definingFeature", format!("{of}.attribute.{}", feature + 1))
                    .holding(value),
            ),
        );
    }
    context.add(made.holding(held))
}

fn link(context: &Context, line: &Value, id: &str) -> Option<Id> {
    let association = &context.line_ids[association_of(context, line)?];
    let (from, to) = ends(line);
    let slot = |at: &str, object: &str| {
        let value = element("value", "InstanceValue", &format!("{id}.{at}.value"));
        let value = context.add(value.with("instance", object));
        context.add(
            element("slot", "Slot", &format!("{id}.{at}"))
                .with("definingFeature", format!("{association}.{at}"))
                .holding([value]),
        )
    };
    Some(
        context.add(
            element("packagedElement", INSTANCE, id)
                .with("name", text(line, "label"))
                .with("classifier", association)
                .holding([slot("source", from), slot("target", to)])
                .parts(ends_kept(context, line)),
        ),
    )
}

pub(super) fn write(context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
    let boxes = boxes
        .iter()
        .map(|at| instance(context, &context.boxes[*at]));
    let mut written: Vec<Id> = boxes.collect();
    let links = lines.iter();
    written
        .extend(links.filter_map(|at| link(context, &context.lines[*at], &context.line_ids[*at])));
    written
}
