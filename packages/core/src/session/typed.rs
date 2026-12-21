//! What a box or a relationship is in UML (J89) and in SysML v2 (J140), given whole, as
//! apps/web lib/agentTools.ts's schemas take it with zod (`umlBox`, `umlRelationship`, `sysmlBox`,
//! `sysmlRelationship`): what `add_box`, `edit_box`, `add_relationship`, `edit_relationship`,
//! `change_box_kind` and `define_stereotype` check before the model tidies it.

use super::schema::{Schema, ids, object};

/// `UML_CONNECTION_METACLASSES`, in the model's order.
const UML_CONNECTION_METACLASSES: &[&str] = &[
    "Association",
    "Generalization",
    "Realization",
    "Dependency",
    "Include",
    "Extend",
    "Transition",
    "ControlFlow",
    "ObjectFlow",
    "Connector",
    "Manifestation",
    "Deployment",
    "CommunicationPath",
    "PackageImport",
    "PackageMerge",
    "Link",
    "Extension",
    "ProfileApplication",
];

/// `SYSML_CONNECTION_METACLASSES`, in the model's order.
const SYSML_CONNECTION_METACLASSES: &[&str] = &[
    "Specialization",
    "FeatureTyping",
    "Subsetting",
    "Redefinition",
    "Dependency",
    "FeatureMembership",
    "ConnectionUsage",
    "InterfaceUsage",
    "BindingConnectorAsUsage",
    "FlowUsage",
    "SuccessionFlowUsage",
    "EndFeatureMembership",
    "Succession",
    "Transition",
    "Satisfy",
    "Verify",
    "Derivation",
    "Refinement",
    "Require",
    "Assume",
    "Include",
    "AllocationUsage",
    "AllocationDefinition",
];

/// `SYSML_METACLASSES`: its definitions, usages and other elements, in the model's order.
pub(crate) const SYSML_METACLASSES: &[&str] = &[
    "PartDefinition",
    "PortDefinition",
    "AttributeDefinition",
    "ItemDefinition",
    "ConnectionDefinition",
    "InterfaceDefinition",
    "FlowDefinition",
    "ActionDefinition",
    "StateDefinition",
    "RequirementDefinition",
    "ConstraintDefinition",
    "ConcernDefinition",
    "ViewpointDefinition",
    "UseCaseDefinition",
    "AnalysisCaseDefinition",
    "VerificationCaseDefinition",
    "OccurrenceDefinition",
    "PartUsage",
    "PortUsage",
    "AttributeUsage",
    "ItemUsage",
    "ConnectionUsage",
    "InterfaceUsage",
    "ActionUsage",
    "PerformActionUsage",
    "SendActionUsage",
    "AcceptActionUsage",
    "StateUsage",
    "RequirementUsage",
    "ConstraintUsage",
    "ConcernUsage",
    "ViewpointUsage",
    "UseCaseUsage",
    "AnalysisCaseUsage",
    "VerificationCaseUsage",
    "ActorUsage",
    "OccurrenceUsage",
    "Package",
    "StartNode",
    "DoneNode",
    "ForkNode",
    "JoinNode",
    "DecisionNode",
    "MergeNode",
];

const UML_VISIBILITIES: &[&str] = &["public", "private", "protected", "package"];
const PARAMETER_DIRECTIONS: &[&str] = &["in", "out", "inout"];
const UML_AGGREGATIONS: &[&str] = &["shared", "composite"];
const IMPORT_VISIBILITIES: &[&str] = &["public", "private"];
const CONNECTOR_KINDS: &[&str] = &["assembly", "delegation"];
const SYSML_DIRECTIONS: &[&str] = &["in", "out", "inout"];
const LINE_FLOW_KINDS: &[&str] = &["flow", "message"];

/// `umlText`: a name of UML, `z.string().trim().min(1).max(200)`.
pub(crate) fn uml_text() -> Schema {
    Schema::text(Some(1.0), 200.0)
}

fn multiplicity() -> Schema {
    Schema::text(Some(1.0), 40.0)
}

fn flag() -> Schema {
    Schema::Bool.optional()
}

/// A list of at most so many.
fn list(item: Schema, max: f64) -> Schema {
    Schema::Array {
        item: Box::new(item),
        min: None,
        max: Some(max),
        refines: Vec::new(),
    }
}

/// `INTERACTION_ID`: `/^[A-Za-z0-9_-]+$/`.
fn interaction_id(text: &str) -> bool {
    !text.is_empty()
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// `interactionId`: an interaction of the workspace by its id (J116),
/// `z.string().trim().regex(INTERACTION_ID).max(200)`.
pub(crate) fn interaction() -> Schema {
    Schema::Matching {
        trim: true,
        pattern: (interaction_id, "^[A-Za-z0-9_-]+$"),
        max: Some(200.0),
    }
}

/// `SYSML_VIEW_METACLASSES`.
const SYSML_VIEW_METACLASSES: &[&str] = &["ViewUsage", "ViewDefinition"];

/// `sysmlView`: what a view is in SysML v2 (SysML 8/10), as `create_view` takes it.
pub(crate) fn sysml_view() -> Schema {
    let texts = || Schema::Array {
        item: Box::new(uml_text()),
        min: None,
        max: None,
        refines: Vec::new(),
    };
    Schema::Object {
        fields: vec![
            ("metaclass", Schema::Enum(SYSML_VIEW_METACLASSES).optional()),
            ("expose", ids().optional()),
            ("type", uml_text().optional()),
            ("render", uml_text().optional()),
            ("filters", texts().optional()),
            ("viewpoints", texts().optional()),
            ("doc", Schema::text(None, 20_000.0).nullable().optional()),
            ("aliases", texts().optional()),
        ],
        refines: Vec::new(),
    }
}

/// `umlAttribute`: an attribute of a classifier, a tag of a stereotype.
pub(crate) fn uml_attribute() -> Schema {
    object(vec![
        ("name", uml_text()),
        ("type", uml_text().optional()),
        ("visibility", Schema::Enum(UML_VISIBILITIES).optional()),
        ("multiplicity", multiplicity().optional()),
        ("defaultValue", uml_text().optional()),
        ("isStatic", flag()),
        ("isReadOnly", flag()),
        ("isDerived", flag()),
    ])
}

fn uml_operation() -> Schema {
    let parameter = object(vec![
        ("name", uml_text()),
        ("type", uml_text().optional()),
        ("direction", Schema::Enum(PARAMETER_DIRECTIONS).optional()),
        ("multiplicity", multiplicity().optional()),
        ("defaultValue", uml_text().optional()),
    ]);
    object(vec![
        ("name", uml_text()),
        ("parameters", list(parameter, 30.0).optional()),
        ("returnType", uml_text().optional()),
        ("visibility", Schema::Enum(UML_VISIBILITIES).optional()),
        ("isStatic", flag()),
        ("isAbstract", flag()),
        ("isQuery", flag()),
    ])
}

/// `umlBox`: what a box is in UML, its pseudostate's kind given with a Pseudostate alone.
pub(crate) fn uml_box() -> Schema {
    let slot = object(vec![
        ("feature", uml_text()),
        ("value", uml_text().optional()),
    ]);
    Schema::Object {
        fields: vec![
            ("metaclass", Schema::Enum(crate::uml_data::UML_METACLASSES)),
            (
                "kind",
                Schema::Enum(crate::uml_data::PSEUDOSTATE_KINDS).optional(),
            ),
            ("visibility", Schema::Enum(UML_VISIBILITIES).optional()),
            ("isAbstract", flag()),
            ("stereotypes", list(uml_text(), 20.0).optional()),
            ("attributes", list(uml_attribute(), 100.0).optional()),
            ("operations", list(uml_operation(), 100.0).optional()),
            ("literals", list(uml_text(), 200.0).optional()),
            ("classifier", uml_text().optional()),
            ("slots", list(slot, 100.0).optional()),
            (
                "taggedValues",
                Schema::Record(
                    Box::new(uml_text()),
                    Box::new(Schema::Record(Box::new(uml_text()), Box::new(uml_text()))),
                )
                .optional(),
            ),
            ("applied", flag()),
            ("type", uml_text().optional()),
            ("multiplicity", multiplicity().optional()),
            ("provided", list(uml_text(), 50.0).optional()),
            ("required", list(uml_text(), 50.0).optional()),
            ("interaction", interaction().optional()),
        ],
        refines: vec![(
            |uml| {
                (uml.get("metaclass").and_then(|m| m.as_str()) == Some("Pseudostate"))
                    == uml.get("kind").is_some()
            },
            "A Pseudostate needs its kind, and only a Pseudostate has one.",
        )],
    }
}

fn uml_end() -> Schema {
    object(vec![
        ("multiplicity", multiplicity().optional()),
        ("role", uml_text().optional()),
        ("navigable", flag()),
        ("aggregation", Schema::Enum(UML_AGGREGATIONS).optional()),
    ])
}

/// `umlRelationship`: what a relationship is in UML.
pub(crate) fn uml_relationship() -> Schema {
    object(vec![
        ("metaclass", Schema::Enum(UML_CONNECTION_METACLASSES)),
        ("source", uml_end().optional()),
        ("target", uml_end().optional()),
        ("extensionPoint", uml_text().optional()),
        ("trigger", uml_text().optional()),
        ("guard", uml_text().optional()),
        ("effect", uml_text().optional()),
        ("interrupting", flag()),
        ("visibility", Schema::Enum(IMPORT_VISIBILITIES).optional()),
        ("association", uml_text().optional()),
        ("kind", Schema::Enum(CONNECTOR_KINDS).optional()),
    ])
}

fn sysml_feature() -> Schema {
    object(vec![
        ("name", uml_text()),
        ("shortName", uml_text().optional()),
        ("type", uml_text().optional()),
        ("multiplicity", multiplicity().optional()),
        ("direction", Schema::Enum(SYSML_DIRECTIONS).optional()),
        ("isConjugated", flag()),
    ])
}

/// A text of SysML of up to 2,000 characters: a doc, an expression, an objective.
fn sysml_long() -> Schema {
    Schema::text(Some(1.0), 2000.0)
}

/// `sysmlBox`: what a box is in SysML v2.
pub(crate) fn sysml_box() -> Schema {
    let constraint = object(vec![
        ("name", uml_text().optional()),
        ("type", uml_text().optional()),
        ("expression", sysml_long().optional()),
    ]);
    let row = || {
        object(vec![
            ("name", uml_text()),
            ("type", uml_text().optional()),
            ("multiplicity", multiplicity().optional()),
        ])
    };
    let subject = object(vec![("name", uml_text()), ("type", uml_text().optional())]);
    let flow = object(vec![
        ("name", uml_text().optional()),
        ("type", uml_text().optional()),
        ("item", uml_text().optional()),
        ("from", uml_text()),
        ("to", uml_text()),
    ]);
    object(vec![
        ("metaclass", Schema::Enum(SYSML_METACLASSES)),
        ("isAbstract", flag()),
        ("shortName", uml_text().optional()),
        ("type", uml_text().optional()),
        ("multiplicity", multiplicity().optional()),
        ("direction", Schema::Enum(SYSML_DIRECTIONS).optional()),
        ("isConjugated", flag()),
        ("doc", sysml_long().optional()),
        ("attributes", list(sysml_feature(), 100.0).optional()),
        ("ports", list(sysml_feature(), 100.0).optional()),
        ("subject", subject.optional()),
        ("require", list(constraint, 100.0).optional()),
        (
            "assume",
            list(
                object(vec![
                    ("name", uml_text().optional()),
                    ("type", uml_text().optional()),
                    ("expression", sysml_long().optional()),
                ]),
                100.0,
            )
            .optional(),
        ),
        ("stakeholders", list(row(), 100.0).optional()),
        ("concerns", list(row(), 100.0).optional()),
        ("frames", list(uml_text(), 100.0).optional()),
        ("expression", sysml_long().optional()),
        ("parameters", list(sysml_feature(), 100.0).optional()),
        ("isParameter", flag()),
        ("isParallel", flag()),
        ("entry", uml_text().optional()),
        ("do", uml_text().optional()),
        ("exit", uml_text().optional()),
        ("payload", uml_text().optional()),
        ("via", uml_text().optional()),
        ("receiver", uml_text().optional()),
        ("performs", uml_text().optional()),
        ("objective", sysml_long().optional()),
        ("flows", list(flow, 50.0).optional()),
    ])
}

/// `sysmlRelationship`: what a relationship is in SysML v2.
pub(crate) fn sysml_relationship() -> Schema {
    let flow = object(vec![
        ("kind", Schema::Enum(LINE_FLOW_KINDS)),
        ("name", uml_text().optional()),
        ("type", uml_text().optional()),
        ("item", uml_text().optional()),
        ("isReversed", flag()),
    ]);
    object(vec![
        ("metaclass", Schema::Enum(SYSML_CONNECTION_METACLASSES)),
        ("sourceChain", uml_text().optional()),
        ("targetChain", uml_text().optional()),
        ("type", uml_text().optional()),
        ("item", uml_text().optional()),
        ("multiplicity", multiplicity().optional()),
        ("flows", list(flow, 50.0).optional()),
        ("trigger", uml_text().optional()),
        ("guard", uml_text().optional()),
        ("effect", uml_text().optional()),
        ("sourceEnd", uml_text().optional()),
        ("targetEnd", uml_text().optional()),
    ])
}

/// `about`: the boxes and relationships a decision is about.
pub(crate) fn about() -> [(&'static str, Schema); 2] {
    [
        ("box_ids", ids().optional()),
        ("relationship_ids", ids().optional()),
    ]
}
