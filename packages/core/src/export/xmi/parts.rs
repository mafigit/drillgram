//! What the mappings share (`uml/xmiParts.ts`): what a box or a line may hold to be written whole, and
//! multiplicities.

use serde_json::Value;

use super::context::{Context, uml_list};
use super::node::{Id, node};
use crate::export::words::{metaclass, text};
use crate::uml_data::connection_parts;

/// `UML_TYPE_METACLASSES`: the concrete classifiers of UML 2.5.1, what a feature's type can be.
pub(super) const TYPES: &[&str] = &[
    "Class",
    "Interface",
    "Enumeration",
    "DataType",
    "PrimitiveType",
    "Signal",
    "Component",
    "Actor",
    "UseCase",
    "Artifact",
    "Node",
    "Device",
    "ExecutionEnvironment",
    "Collaboration",
    "Association",
    "AssociationClass",
    "StateMachine",
    "Activity",
    "Interaction",
    "OpaqueBehavior",
    "ProtocolStateMachine",
    "InformationItem",
    "Stereotype",
];

/// `STRUCTURED_METACLASSES`: what may own ports, parts and connectors.
pub(super) const STRUCTURED: &[&str] = &["Class", "Component", "Node", "ExecutionEnvironment"];

/// `NAMED_PARTS`: what any named element may hold.
pub(super) const NAMED: &[&str] = &["visibility", "stereotypes", "taggedValues"];

/// What a classifier may hold besides (`CLASSIFIER_PARTS`).
pub(super) const CLASSIFIER: &[&str] = &["isAbstract", "attributes", "operations", "literals"];

/// `hasOnly`: whether the UML data of a box or a line holds nothing but its metaclass and these parts.
pub(super) fn has_only(of: &Value, parts: &[&[&str]]) -> bool {
    of.get("uml").and_then(Value::as_object).is_some_and(|uml| {
        uml.keys()
            .all(|key| key == "metaclass" || parts.iter().any(|some| some.contains(&key.as_str())))
    })
}

/// `connectionHasOnly`: whether a line holds no part but those its metaclass has.
pub(super) fn line_has_only(line: &Value) -> bool {
    let parts = metaclass(line).and_then(connection_parts);
    parts.is_some_and(|parts| has_only(line, &[parts]))
}

/// `isStructured`: whether a box is written as a structured classifier; one of no UML is a class.
pub(super) fn is_structured(one: Option<&Value>) -> bool {
    one.is_some_and(|one| {
        one.get("uml").is_none() || metaclass(one).is_some_and(|m| STRUCTURED.contains(&m))
    })
}

/// `interfacesKept`: the interfaces a box provides and requires, by name.
pub(super) fn interfaces_kept(context: &Context, one: &Value) -> Vec<Id> {
    let mut kept = Vec::new();
    for way in ["provided", "required"] {
        for name in uml_list(one, way) {
            let name = name.as_str();
            kept.push(context.add(node("interface").with("way", way).with("name", name)));
        }
    }
    kept
}

/// `xmiEndsKept`: the ends of a relationship that is no association, as they were said.
pub(super) fn ends_kept(context: &Context, line: &Value) -> Vec<Id> {
    let mut kept = Vec::new();
    for at in ["source", "target"] {
        let Some(end) = line.get("uml").and_then(|uml| uml.get(at)) else {
            continue;
        };
        let navigable = end.get("navigable").and_then(Value::as_bool);
        kept.push(
            context.add(
                node("end")
                    .with("at", at)
                    .with("multiplicity", text(end, "multiplicity"))
                    .with("role", text(end, "role"))
                    .with("navigable", navigable.map(|yes| yes.to_string()))
                    .with("aggregation", text(end, "aggregation")),
            ),
        );
    }
    kept
}

/// `xmiFlag`.
pub(super) fn flag(set: bool) -> Option<&'static str> {
    set.then_some("true")
}

/// `printMultiplicity`: a multiplicity in its shortest form.
pub(super) fn printed(lower: u32, upper: Option<u32>) -> String {
    match upper {
        None if lower == 0 => "*".to_string(),
        None => format!("{lower}..*"),
        Some(upper) if upper == lower => lower.to_string(),
        Some(upper) => format!("{lower}..{upper}"),
    }
}

pub(super) use crate::session::checks::uml::parse_multiplicity as multiplicity_bounds;
