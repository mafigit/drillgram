//! The lists of a box's form (apps/web `session/boxFormMenu.ts`): its shapes, the languages of code
//! (`canvas/codeLanguages.ts`) and the kinds of UML and SysML. All but a few stand in the libraries of
//! "Add shape" (`shape_table.rs`), by whose names they are called.

use std::collections::HashSet;

use serde_json::{Value, json};

use super::super::shape_table::{LIBRARIES, Shape};
use crate::uml_data::PSEUDOSTATE_KINDS;

/// The outlines no library offers for a plain box, after Flowchart's own.
const ONLY_HERE: [(&str, &str); 9] = [
    ("stickyNote", "Sticky note"),
    ("finalState", "Final state"),
    ("bar", "Fork or join"),
    ("shallowHistory", "Shallow history"),
    ("deepHistory", "Deep history"),
    ("entryPoint", "Entry point"),
    ("exitPoint", "Exit point"),
    ("terminate", "Terminate"),
    ("cube", "Node"),
];

/// `SYSML_FORM_GROUPS`.
const SYSML_GROUPS: [(&str, &[&str]); 5] = [
    (
        "Structure",
        &[
            "PartDefinition",
            "PartUsage",
            "PortDefinition",
            "PortUsage",
            "AttributeDefinition",
            "AttributeUsage",
            "ItemDefinition",
            "ItemUsage",
            "Package",
        ],
    ),
    (
        "Interconnection",
        &[
            "ConnectionDefinition",
            "InterfaceDefinition",
            "FlowDefinition",
        ],
    ),
    (
        "Requirements",
        &[
            "RequirementDefinition",
            "RequirementUsage",
            "ConstraintDefinition",
            "ConstraintUsage",
            "ConcernDefinition",
            "ConcernUsage",
            "ViewpointDefinition",
            "ViewpointUsage",
        ],
    ),
    (
        "Cases and occurrences",
        &[
            "UseCaseDefinition",
            "UseCaseUsage",
            "ActorUsage",
            "AnalysisCaseDefinition",
            "AnalysisCaseUsage",
            "VerificationCaseDefinition",
            "VerificationCaseUsage",
            "OccurrenceDefinition",
            "OccurrenceUsage",
        ],
    ),
    (
        "Behaviour",
        &[
            "ActionDefinition",
            "ActionUsage",
            "PerformActionUsage",
            "SendActionUsage",
            "AcceptActionUsage",
            "StartNode",
            "DoneNode",
            "ForkNode",
            "JoinNode",
            "DecisionNode",
            "MergeNode",
            "StateDefinition",
            "StateUsage",
        ],
    ),
];

/// `OTHER_LANGUAGE`: what the code is, is written out in full then.
pub(super) const OTHER: &str = "Other";

pub(super) fn choice(value: &str, label: &str, group: Option<&str>) -> Value {
    match group {
        Some(group) => json!({ "value": value, "label": label, "group": group }),
        None => json!({ "value": value, "label": label }),
    }
}

fn shapes_of(library: &str) -> &'static [Shape<'static>] {
    (LIBRARIES.iter())
        .find(|(name, ..)| *name == library)
        .map_or(&[], |(.., shapes)| shapes)
}

/// Every outline a box can have, a rectangle first, each once.
pub(super) fn shapes() -> Vec<Value> {
    let mut seen = HashSet::new();
    let mut all = vec![choice("", "Rectangle", None)];
    for group in ["Basic", "Flowchart", "Network"] {
        for of in shapes_of(group) {
            if let Some(shape) = of.shape.filter(|shape| seen.insert(*shape)) {
                all.push(choice(shape, of.label, Some(group)));
            }
        }
        if group == "Flowchart" {
            all.extend(
                ONLY_HERE
                    .iter()
                    .map(|(shape, label)| choice(shape, label, Some(group))),
            );
        }
    }
    all
}

/// `UML_METACLASS_GROUPS`: each kind under the first library that has it, a port with the components.
pub(super) fn uml_kinds() -> Vec<Value> {
    let mut seen = HashSet::new();
    let mut all = vec![choice("", "UML kind: none", None)];
    for (library, _, shapes) in LIBRARIES {
        for of in *shapes {
            if let Some(kind) = of.uml.filter(|kind| seen.insert(*kind)) {
                all.push(choice(kind, uml_name(kind), Some(library)));
            }
        }
        if *library == "UML component" {
            all.push(choice("Port", uml_name("Port"), Some(library)));
        }
    }
    all
}

/// `sysmlFormGroups`. A connection of three ends or more comes from an import or an agent: its own form
/// alone offers it, to the box that `was` one.
pub(super) fn sysml_kinds(was: &str) -> Vec<Value> {
    let mut all = vec![choice("", "None", None)];
    for (group, kinds) in SYSML_GROUPS {
        let own = (group == "Interconnection" && is_junction(was)).then_some(was);
        for kind in kinds.iter().copied().chain(own) {
            all.push(choice(kind, sysml_name(kind), Some(group)));
        }
    }
    all
}

/// `isInterconnectionJunction`.
fn is_junction(kind: &str) -> bool {
    matches!(kind, "ConnectionUsage" | "InterfaceUsage")
}

/// Each kind of pseudostate by its name (`PSEUDOSTATE_LABEL`): the libraries offer it as a shape of its own.
pub(super) fn pseudostates() -> Vec<Value> {
    let name = |kind| named(kind, |shape| shape.pseudostate == Some(kind));
    let all = PSEUDOSTATE_KINDS.iter();
    all.map(|kind| choice(kind, name(kind), None)).collect()
}

fn named(kind: &str, of: impl Fn(&Shape<'static>) -> bool) -> &str {
    let mut all = LIBRARIES.iter().flat_map(|(.., shapes)| *shapes);
    all.find(|shape| shape.pin.is_none() && of(shape))
        .map_or(kind, |shape| shape.label)
}

/// What the form calls a kind of UML. The libraries offer a pseudostate as each of its kinds.
pub(super) fn uml_name(kind: &str) -> &str {
    if kind == "Pseudostate" {
        return kind;
    }
    named(kind, |shape| shape.uml == Some(kind))
}

/// `SYSML_LABEL`.
pub(super) fn sysml_name(kind: &str) -> &str {
    match kind {
        "AttributeUsage" => "Attribute",
        "ConnectionUsage" => "Connection (n-ary)",
        "InterfaceUsage" => "Interface (n-ary)",
        _ => named(kind, |shape| shape.sysml == Some(kind)),
    }
}

/// `CODE_LANGUAGES`, `OTHER` last.
pub(super) fn languages() -> Vec<Value> {
    let all = shapes_of("Code").iter();
    all.map(|of| choice(of.label, of.label, None)).collect()
}

/// What a piece of code can be in a language, the most usual first; nothing for any other.
pub(super) fn constructs(language: &str) -> &'static [&'static str] {
    let mut all = shapes_of("Code").iter();
    all.find(|of| of.label == language)
        .map_or(&[], |of| of.constructs)
}

pub(super) fn construct_choices(language: &str) -> Vec<Value> {
    let all = constructs(language).iter();
    all.map(|one| choice(one, one, None)).collect()
}

/// `codeOf`: a technology taken apart, the language it names and the rest.
pub(super) fn code_of(technology: &str) -> (String, String) {
    let text = crate::js::trim(technology);
    // The longest name first: "C++" and "C#" before "C".
    let language = shapes_of("Code")
        .iter()
        .map(|of| of.label)
        .filter(|name| *name != OTHER)
        .filter(|name| {
            (text.strip_prefix(name)).is_some_and(|rest| rest.is_empty() || rest.starts_with(' '))
        })
        .max_by_key(|name| name.len());
    if let Some(language) = language {
        let construct = crate::js::trim(&text[language.len()..]);
        if construct.is_empty() || constructs(language).contains(&construct) {
            return (language.to_string(), construct.to_string());
        }
    }
    (OTHER.to_string(), text.to_string())
}

/// `codeTechnology`: a language and what it is there, "Go struct".
pub(super) fn code_technology(language: &str, construct: &str) -> String {
    if language == OTHER {
        return crate::js::trim(construct).to_string();
    }
    crate::js::trim(&format!("{language} {construct}")).to_string()
}
