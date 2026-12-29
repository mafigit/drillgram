//! `uml/xmiStructure.ts`: components, ports and parts in their boxes, and the connectors between them.

use std::collections::HashSet;

use serde_json::Value;

use super::class::classifier;
use super::context::{Context, ends, name, uml};
use super::node::{Id, element};
use super::parts::{
    CLASSIFIER, NAMED, ends_kept, has_only, interfaces_kept, is_structured, line_has_only,
};
use crate::export::words::{id, metaclass, text};
use crate::uml_data::element_parts;

/// The class of the file's own that owns the connectors between the ports of two boxes.
const OWN: &str = "drillgram-context";

/// The box a port or a part belongs to: the one a port is stuck on, else the one it stands in.
fn holder_of<'d>(one: &'d Value, context: &Context<'d>) -> Option<&'d str> {
    let on = text(one, "attachedTo").filter(|_| metaclass(one) == Some("Port"));
    on.or_else(|| context.owner_of(id(one)))
}

/// The part a port is stuck on, when the box it is stuck on is written as a part.
fn part_of<'d>(one: &'d Value, context: &Context<'d>) -> Option<&'d str> {
    let on = text(one, "attachedTo").filter(|_| metaclass(one) == Some("Port"))?;
    context.is_a(on, &["Property"]).then_some(on)
}

/// The classifier that owns a port or a part: a port of a part is its type's.
fn owner_of(one: &Value, context: &Context) -> Option<String> {
    let Some(part) = part_of(one, context) else {
        return holder_of(one, context).map(str::to_string);
    };
    match context.box_of(part).and_then(|part| uml(part, "type")) {
        None => context.part_type_of(part, true),
        Some(of) => context.classifier_of(of),
    }
}

/// The classifier whose role a connector's end is, and the part it is reached through.
fn end_of<'d>(end: &str, context: &Context<'d>) -> (Option<&'d str>, Option<&'d str>) {
    let Some(one) = context.box_of(end) else {
        return (None, None);
    };
    match part_of(one, context) {
        None => (holder_of(one, context), None),
        Some(part) => (context.owner_of(part), Some(part)),
    }
}

/// Who owns a connector, through which part each end is reached, and the boxes whose ports it joins when the
/// class of the context owns it.
struct Placed<'d> {
    owner: String,
    parts: [Option<String>; 2],
    joined: Option<[&'d str; 2]>,
}

fn placed<'d>(line: &Value, context: &Context<'d>) -> Option<Placed<'d>> {
    let (from, to) = ends(line);
    let [first, second] = [from, to].map(|end| end_of(end, context));
    if let Some(owner) = first.0
        && first.0 == second.0
    {
        return Some(Placed {
            owner: owner.to_string(),
            parts: [first.1, second.1].map(|part| part.map(str::to_string)),
            joined: None,
        });
    }
    let of_box = |end: &str, (role, part): (Option<&'d str>, Option<&str>)| {
        role.filter(|_| part.is_none() && context.is_a(end, &["Port"]))
    };
    let joined = [of_box(from, first)?, of_box(to, second)?];
    Some(Placed {
        owner: OWN.to_string(),
        parts: joined.map(|one| Some(context_part(one))),
        joined: Some(joined),
    })
}

/// The part of the class of the context for a box.
fn context_part(of: &str) -> String {
    format!("{OWN}-{of}")
}

/// The name of the class of the context, unlike any box's.
fn context_name(context: &Context) -> String {
    let taken: HashSet<&str> = context.boxes[..context.elements].iter().map(name).collect();
    let title = crate::js::trim(context.title().unwrap_or_default());
    let base = format!(
        "{} context",
        if title.is_empty() { "Diagram" } else { title }
    );
    let mut name = base.clone();
    let mut n = 2;
    while taken.contains(name.as_str()) {
        name = format!("{base} {n}");
        n += 1;
    }
    name
}

fn feature(one: &Value, context: &Context) -> Id {
    let of = metaclass(one).unwrap_or_default();
    let named = uml(one, "type");
    let typed = context.type_of(named);
    let (bounds, written) = context.multiplicity(uml(one, "multiplicity"), id(one));
    // A part of no type whose ports are written is typed by the class of its own that owns them.
    let own = (of == "Property" && named.is_none())
        .then(|| context.part_type_of(id(one), false))
        .flatten();
    context.add(
        element("ownedAttribute", of, id(one))
            .owned_by(owner_of(one, context))
            .with("name", name(one))
            .with("visibility", uml(one, "visibility"))
            .with("aggregation", "composite")
            .with("type", own.or(typed.attribute))
            .holding(typed.child)
            .holding(bounds)
            .keeping("multiplicity", written)
            .parts(interfaces_kept(context, one)),
    )
}

pub(super) fn takes_box(one: &Value, context: &Context) -> bool {
    let of = match metaclass(one) {
        Some("Component") => {
            return has_only(one, &[NAMED, CLASSIFIER, element_parts("Component")]);
        }
        Some(of @ ("Port" | "Property")) => of,
        _ => return false,
    };
    if !has_only(one, &[NAMED, element_parts(of)]) {
        return false;
    }
    if part_of(one, context).is_some() {
        return owner_of(one, context).is_some();
    }
    let holder = holder_of(one, context);
    holder != Some(id(one)) && is_structured(holder.and_then(|holder| context.box_of(holder)))
}

pub(super) fn takes_line(line: &Value, context: &Context) -> bool {
    let (from, to) = ends(line);
    metaclass(line) == Some("Connector")
        && line_has_only(line)
        && [from, to]
            .iter()
            .all(|end| context.is_a(end, &["Port", "Property"]))
        && placed(line, context).is_some()
}

pub(super) fn write(context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
    let connectors: Vec<(usize, Placed)> = (lines.iter())
        .filter_map(|at| Some((*at, placed(&context.lines[*at], context)?)))
        .collect();
    let mut written = Vec::new();
    for one in boxes.iter().map(|at| &context.boxes[*at]) {
        written.push(match metaclass(one) {
            Some("Component") => context.add(classifier(context, one, "Component")),
            _ => feature(one, context),
        });
    }
    // The class of the context, when a connector needs it: a part for each box whose port it joins, in their order.
    let mut seen = HashSet::new();
    let mut parts = Vec::new();
    for one in connectors.iter().filter_map(|(_, at)| at.joined).flatten() {
        if seen.insert(one) {
            parts.push(
                context.add(
                    element("ownedAttribute", "Property", &context_part(one))
                        .with("name", context.box_of(one).map(name))
                        .with("aggregation", "composite")
                        .with("type", one),
                ),
            );
        }
    }
    if !parts.is_empty() {
        written.push(
            context.add(
                element("packagedElement", "Class", OWN)
                    .with("name", context_name(context))
                    .keeping("role", "context")
                    .holding(parts),
            ),
        );
    }
    for (at, placed) in connectors {
        let (line, id) = (&context.lines[at], &context.line_ids[at]);
        let (from, to) = ends(line);
        let [first, second] = placed.parts;
        let end = |side: &str, role: &str, part: Option<String>| {
            context.add(
                element("end", "ConnectorEnd", &format!("{id}.{side}"))
                    .with("role", role)
                    .with("partWithPort", part),
            )
        };
        written.push(
            context.add(
                element("ownedConnector", "Connector", id)
                    .owned_by(placed.owner)
                    .with("name", text(line, "label"))
                    .holding([end("source", from, first), end("target", to, second)])
                    .keeping("kind", uml(line, "kind"))
                    .parts(ends_kept(context, line)),
            ),
        );
    }
    written
}
