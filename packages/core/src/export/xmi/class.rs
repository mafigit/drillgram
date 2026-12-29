//! `uml/xmiClass.ts`: the classifiers of a class diagram and their relationships, and every box and line that is
//! no UML element.

use serde_json::Value;

use super::context::{CLASSIFIERS_ONLY, Context, ends, name, uml, uml_is, uml_list};
use super::node::{Id, Node, element, node};
use super::parts::{
    CLASSIFIER, NAMED, TYPES, ends_kept, flag, has_only, interfaces_kept, line_has_only,
};
use crate::export::words::{id, is, list, metaclass, text};
use crate::uml_data::element_parts;

const CLASSIFIERS: &[&str] = &["Class", "Interface", "Enumeration", "DataType"];
const RELATIONSHIPS: &[&str] = &["Association", "Generalization", "Realization", "Dependency"];

fn attribute(context: &Context, owner: &str, feature: &Value, at: usize) -> Id {
    let id = format!("{owner}.attribute.{}", at + 1);
    let of = context.type_of(text(feature, "type"));
    let (bounds, written) = context.multiplicity(text(feature, "multiplicity"), &id);
    let default = default_value(context, feature, &id);
    context.add(
        element("ownedAttribute", "Property", &id)
            .with("name", text(feature, "name"))
            .with("visibility", text(feature, "visibility"))
            .with("isStatic", flag(is(feature, "isStatic")))
            .with("isReadOnly", flag(is(feature, "isReadOnly")))
            .with("isDerived", flag(is(feature, "isDerived")))
            .with("type", of.attribute)
            .holding(of.child)
            .holding(bounds)
            .holding(default)
            .keeping("multiplicity", written),
    )
}

fn default_value(context: &Context, feature: &Value, id: &str) -> Option<Id> {
    let said = text(feature, "defaultValue")?;
    Some((context.nodes).opaque("defaultValue", &format!("{id}.default"), said))
}

fn parameter(context: &Context, id: &str, feature: &Value) -> Id {
    let of = context.type_of(text(feature, "type"));
    let (bounds, written) = context.multiplicity(text(feature, "multiplicity"), id);
    let default = default_value(context, feature, id);
    context.add(
        element("ownedParameter", "Parameter", id)
            .with("name", text(feature, "name"))
            .with("direction", text(feature, "direction"))
            .with("type", of.attribute)
            .holding(of.child)
            .holding(bounds)
            .holding(default)
            .keeping("multiplicity", written),
    )
}

fn operation(context: &Context, owner: &str, feature: &Value, at: usize) -> Id {
    let id = format!("{owner}.operation.{}", at + 1);
    let mut parameters: Vec<Id> = Vec::new();
    for (at, one) in list(feature, "parameters").iter().enumerate() {
        parameters.push(parameter(
            context,
            &format!("{id}.parameter.{}", at + 1),
            one,
        ));
    }
    if let Some(returned) = text(feature, "returnType") {
        let of = context.type_of(Some(returned));
        let id = format!("{id}.return");
        parameters.push(
            context.add(
                element("ownedParameter", "Parameter", &id)
                    .with("direction", "return")
                    .with("type", of.attribute)
                    .holding(of.child),
            ),
        );
    }
    context.add(
        element("ownedOperation", "Operation", &id)
            .with("name", text(feature, "name"))
            .with("visibility", text(feature, "visibility"))
            .with("isStatic", flag(is(feature, "isStatic")))
            .with("isAbstract", flag(is(feature, "isAbstract")))
            .with("isQuery", flag(is(feature, "isQuery")))
            .holding(parameters),
    )
}

/// `xmiClassifier`: a box as a packaged element of a metaclass, with its features.
pub(super) fn classifier(context: &Context, one: &Value, metaclass: &str) -> Node {
    let owner = id(one);
    let mut children = Vec::new();
    for (at, feature) in uml_list(one, "attributes").iter().enumerate() {
        children.push(attribute(context, owner, feature, at));
    }
    for (at, feature) in uml_list(one, "operations").iter().enumerate() {
        children.push(operation(context, owner, feature, at));
    }
    let mut parts = Vec::new();
    for (at, literal) in uml_list(one, "literals").iter().enumerate() {
        let name = literal.as_str();
        if metaclass == "Enumeration" {
            let id = format!("{owner}.literal.{}", at + 1);
            let made = element("ownedLiteral", "EnumerationLiteral", &id).with("name", name);
            children.push(context.add(made));
        } else {
            parts.push(context.add(node("literal").with("name", name)));
        }
    }
    parts.extend(interfaces_kept(context, one));
    element("packagedElement", metaclass, owner)
        .with("name", name(one))
        .with("visibility", uml(one, "visibility"))
        .with("isAbstract", flag(uml_is(one, "isAbstract")))
        .holding(children)
        .parts(parts)
}

/// One end of an association; the diamond of the other end is its aggregation.
fn association_end(
    context: &Context,
    id: &str,
    association: &str,
    of: &str,
    [end, other]: [Option<&Value>; 2],
) -> Id {
    let (bounds, written) = context.multiplicity(end.and_then(|e| text(e, "multiplicity")), id);
    let closed = end.and_then(|e| e.get("navigable")) == Some(&Value::Bool(false));
    context.add(
        element("ownedEnd", "Property", id)
            .with("name", end.and_then(|e| text(e, "role")))
            .with("type", of)
            .with("association", association)
            .with("aggregation", other.and_then(|e| text(e, "aggregation")))
            .holding(bounds)
            .keeping("navigable", closed.then_some("false"))
            .keeping("multiplicity", written),
    )
}

/// `xmiAssociation`: an association, or a kind of it, with its two ends, the source's first.
pub(super) fn association(context: &Context, line: &Value, id: &str, metaclass: &str) -> Id {
    let (from, to) = ends(line);
    let end = |key: &str| line.get("uml").and_then(|uml| uml.get(key));
    let (source, target) = (end("source"), end("target"));
    let ids = [format!("{id}.source"), format!("{id}.target")];
    let mut navigable = Vec::new();
    for (end, id) in [source, target].into_iter().zip(&ids) {
        if end.is_some_and(|end| is(end, "navigable")) {
            navigable.push(id.as_str());
        }
    }
    let made = element("packagedElement", metaclass, id)
        .with("name", text(line, "label"))
        .with("memberEnd", ids.join(" "))
        .with("navigableOwnedEnd", joined(&navigable));
    let held = [
        association_end(context, &ids[0], id, from, [source, target]),
        association_end(context, &ids[1], id, to, [target, source]),
    ];
    context.add(made.holding(held))
}

/// `words.join(' ') || undefined`.
pub(super) fn joined(words: &[&str]) -> Option<String> {
    Some(words.join(" ")).filter(|said| !said.is_empty())
}

fn relationship(context: &Context, line: &Value, id: &str) -> Id {
    let (from, to) = ends(line);
    let label = text(line, "label");
    let named = |tag: &str, metaclass: &str| {
        element(tag, metaclass, id)
            .with("name", label)
            .with("client", from)
            .with("supplier", to)
    };
    if line.get("uml").is_none() {
        return context.add(named("packagedElement", "Usage"));
    }
    let made = match metaclass(line) {
        Some("Association") => return association(context, line, id, "Association"),
        Some("Generalization") => element("generalization", "Generalization", id)
            .owned_by(from)
            .with("general", to)
            .keeping("label", label),
        Some("Realization")
            if context.is_a(from, &["Class"]) && context.is_a(to, &["Interface"]) =>
        {
            named("interfaceRealization", "InterfaceRealization")
                .owned_by(from)
                .with("contract", to)
                .with("implementingClassifier", from)
        }
        Some("Realization") => named("packagedElement", "Realization"),
        _ => named("packagedElement", "Dependency"),
    };
    context.add(made.parts(ends_kept(context, line)))
}

pub(super) fn takes_box(one: &Value) -> bool {
    let Some(of) = one.get("uml").map(|_| metaclass(one).unwrap_or_default()) else {
        return true;
    };
    CLASSIFIERS.contains(&of) && has_only(one, &[NAMED, CLASSIFIER, element_parts(of)])
}

pub(super) fn takes_line(line: &Value, context: &Context) -> bool {
    let Some(of) = line.get("uml").map(|_| metaclass(line).unwrap_or_default()) else {
        return true;
    };
    let (from, to) = ends(line);
    // An association and a generalization join classifiers; a realization anything.
    let joins = CLASSIFIERS_ONLY[..2].contains(&of);
    RELATIONSHIPS.contains(&of)
        && line_has_only(line)
        && (!joins || [from, to].iter().all(|end| context.is_a(end, TYPES)))
}

pub(super) fn write(context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
    let mut written = Vec::new();
    for one in boxes.iter().map(|at| &context.boxes[*at]) {
        let of = metaclass(one).unwrap_or("Class");
        written.push(context.add(classifier(context, one, of)));
    }
    for at in lines {
        written.push(relationship(
            context,
            &context.lines[*at],
            &context.line_ids[*at],
        ));
    }
    written
}
