//! The key of a view (apps/web `scene/key.ts`, #112, J92): every colour, shape, icon and line on
//! the diagram, each once, worked out from what the view draws.

use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};

use super::cards::{CardData, ViewCard, tag_colour};
use super::frames::{Boundary, Enclosure, GroupFrame};
use super::lines::ViewLine;
use crate::boxes::{ELEMENT_KINDS, FILL_COLOURS, LINE_COLOURS, LINE_STYLES};
use crate::model::TagGroup;
use crate::sysml_data;

/// What the key of a view is made from (`KeyInput`), for a view of boxes and lines.
pub struct KeyInput<'a> {
    pub cards: &'a [ViewCard],
    pub lines: &'a [ViewLine],
    /// The view is a flow (J13); a communication diagram (J112).
    pub flow: bool,
    pub communication: bool,
    pub boundary: Option<&'a Boundary>,
    /// Lines run to the frame of the opened box (#72).
    pub to_frame: bool,
    pub enclosure: Option<&'a Enclosure>,
    pub groups: &'a [GroupFrame],
    /// The title of an icon by its name, as the icon library has it.
    pub icon_title: &'a dyn Fn(&str) -> String,
    /// The tag group the reader looks through (J12).
    pub perspective: Option<&'a TagGroup>,
    /// A flow drawn as a sequence (J97).
    pub sequence: Option<&'a super::sequence::SequenceLayout>,
    /// A sequence diagram (J107) and a timing diagram (J115).
    pub interaction: Option<&'a super::interaction::InteractionLayout>,
    pub timing: Option<&'a super::timing::TimingLayout>,
    /// SysML's event occurrences on the lifelines (SysML 7/10).
    pub events: &'a [super::interaction::EventMark],
}

/// The UML classifiers (`UML_CLASSIFIERS`): a class diagram's, a use case diagram's, a component,
/// an artifact, a profile's.
pub(crate) const UML_CLASSIFIERS: &[&str] = &[
    "Class",
    "Interface",
    "Enumeration",
    "DataType",
    "Actor",
    "UseCase",
    "Component",
    "Artifact",
    "Stereotype",
    "Metaclass",
];

/// The elements of deployment, package and object diagrams the key lists (`UML_STRUCTURE_KEY`).
const UML_STRUCTURE_KEY: &[&str] = &[
    "Node",
    "ExecutionEnvironment",
    "Artifact",
    "Package",
    "InstanceSpecification",
];

/// The nodes of an activity (`UML_ACTIVITY_NODES`), in the library's order.
pub(crate) const UML_ACTIVITY_NODES: &[&str] = &[
    "Action",
    "CallBehaviorAction",
    "ObjectNode",
    "InitialNode",
    "ActivityFinalNode",
    "FlowFinalNode",
    "DecisionNode",
    "MergeNode",
    "ForkNode",
    "JoinNode",
];

/// The edges of an activity (`UML_ACTIVITY_EDGES`).
const UML_ACTIVITY_EDGES: &[&str] = &["ControlFlow", "ObjectFlow"];

/// The kinds of message the key of a sequence or timing diagram lists (`MESSAGE_KINDS` of key.ts).
const KEY_MESSAGE_KINDS: &[&str] = &["sync", "async", "create", "destroy"];

/// An interaction overview's nodes (`UML_INTERACTION_NODES`).
pub(crate) const UML_INTERACTION_NODES: &[&str] = &["InteractionUse", "Interaction"];

/// The signs of a component diagram and a composite structure (`STRUCTURE_KEY_SIGNS`).
const STRUCTURE_KEY_SIGNS: &[&str] = &[
    "component",
    "part",
    "port",
    "provided",
    "required",
    "assembly",
    "delegation",
    "connector",
];

/// The relationships of SysML v2 (`SYSML_CONNECTION_METACLASSES`), in the model's order.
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

/// SysML's control nodes (`SYSML_CONTROL_NODES`).
const SYSML_CONTROL_NODES: &[&str] = &[
    "StartNode",
    "DoneNode",
    "ForkNode",
    "JoinNode",
    "DecisionNode",
    "MergeNode",
];

/// The cases of SysML (`isSysmlCase`): an actor is none.
const SYSML_CASES: &[&str] = &[
    "UseCaseDefinition",
    "UseCaseUsage",
    "AnalysisCaseDefinition",
    "AnalysisCaseUsage",
    "VerificationCaseDefinition",
    "VerificationCaseUsage",
];

/// Whether a value is truthy, as JavaScript reads it.
fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|n| n != 0.0 && !n.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// `x?.length ?? 0 > 0`: a list or a text with something in it.
fn has_length(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Array(a)) => !a.is_empty(),
        Some(Value::String(s)) => !s.is_empty(),
        _ => false,
    }
}

/// `Object.keys(x ?? {}).length > 0`.
fn has_keys(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Object(o)) => !o.is_empty(),
        Some(Value::Array(a)) => !a.is_empty(),
        Some(Value::String(s)) => !s.is_empty(),
        _ => false,
    }
}

/// `x.part !== undefined` on an object that may not be one.
fn said(value: Option<&Value>, part: &str) -> bool {
    value
        .and_then(Value::as_object)
        .is_some_and(|o| o.contains_key(part))
}

fn metaclass(data: Option<&Value>) -> Option<&str> {
    data?.get("metaclass")?.as_str()
}

fn shaped(card: &CardData) -> bool {
    card.shape.as_deref().is_some_and(|s| !s.is_empty())
}

fn is_sticky_note(card: &CardData) -> bool {
    card.shape.as_deref() == Some("stickyNote")
}

/// `isConstraint`.
fn is_constraint(card: &CardData) -> bool {
    metaclass(card.uml.as_ref()) == Some("Constraint")
}

/// `drawnAsClassifier`: a UML classifier drawn with its compartments; an actor that is a person is no box.
pub(crate) fn drawn_as_classifier(card: &CardData) -> bool {
    let Some(uml) = card.uml.as_ref() else {
        return false;
    };
    let m = metaclass(Some(uml));
    if shaped(card) || !m.is_some_and(|m| UML_CLASSIFIERS.contains(&m)) {
        return false;
    }
    !(m == Some("Actor") && card.kind == "person")
}

/// `relationshipKindOf`: the kind of relationship a UML line is.
fn relationship_kind_of(uml: &Value) -> Value {
    let kind = match metaclass(Some(uml)) {
        Some("PackageImport") => {
            if uml.get("visibility").and_then(Value::as_str) == Some("private") {
                "Access"
            } else {
                "Import"
            }
        }
        Some("PackageMerge") => "Merge",
        Some("Connector") => match uml.get("kind").and_then(Value::as_str) {
            Some("assembly") => "AssemblyConnector",
            Some("delegation") => "DelegationConnector",
            _ => "Connector",
        },
        Some("Association") => {
            let end = |side: &str| {
                uml.get(side)
                    .and_then(|e| e.get("aggregation"))
                    .filter(|a| !a.is_null())
            };
            match end("source")
                .or_else(|| end("target"))
                .and_then(Value::as_str)
            {
                Some("composite") => "Composition",
                Some("shared") => "Aggregation",
                _ => "Association",
            }
        }
        _ => return uml.get("metaclass").cloned().unwrap_or(Value::Null),
    };
    Value::String(kind.to_string())
}

/// `sysmlSign(m) !== undefined`: a SysML box drawn as a sign alone, no card.
fn has_sysml_sign(metaclass: Option<&str>) -> bool {
    sysml_data::is_junction(metaclass) || sysml_data::is_control_node(metaclass)
}

/// `drawnAsSysml`: a box drawn as SysML draws it, its keyword over its name.
pub(crate) fn drawn_as_sysml(card: &CardData) -> bool {
    if card.sysml.is_none() || shaped(card) || has_sysml_sign(metaclass(card.sysml.as_ref())) {
        return false;
    }
    !drawn_as_classifier(card)
}

/// `drawnInSysmlOutline`: a send or an accept in the outline SysML gives it.
pub(crate) fn drawn_in_sysml_outline(card: &CardData) -> bool {
    if card.sysml.is_none() || card.uml.is_some() || !shaped(card) {
        return false;
    }
    let outline = match metaclass(card.sysml.as_ref()) {
        Some("SendActionUsage") => "tag",
        Some("AcceptActionUsage") => "odd",
        _ => return false,
    };
    card.shape.as_deref() == Some(outline)
}

/// `perspectiveFadedOf(...).size > 0`: a card without a tag of the group, no sticky note.
fn perspective_fades(cards: &[ViewCard]) -> bool {
    cards
        .iter()
        .any(|card| card.data.perspective.is_none() && !is_sticky_note(&card.data))
}

/// `perspectiveKeyOf`: its group, the tags on the view with their colours, and whether a card fades.
fn perspective_key_of(cards: &[ViewCard], group: Option<&TagGroup>) -> Option<Value> {
    let group = group?;
    let shown: IndexSet<&str> = cards
        .iter()
        .filter_map(|card| card.data.perspective.as_ref().map(|p| p.tag.as_str()))
        .collect();
    let tags: Vec<Value> = group
        .tags
        .iter()
        .filter(|tag| shown.contains(tag.name.as_str()))
        .map(|tag| json!({ "name": tag.name, "colour": tag_colour(group, &tag.id) }))
        .collect();
    Some(json!({ "group": group.name, "tags": tags, "untagged": perspective_fades(cards) }))
}

/// `frameKeyOf`: the frames of groups, plain, in their own styles, in their colours.
fn frame_key_of(frames: &[GroupFrame], key: &mut Map<String, Value>) {
    fn coloured_of(frame: &GroupFrame) -> Option<&str> {
        frame.colour.as_deref().filter(|c| !c.is_empty())
    }
    let own: Vec<&GroupFrame> = frames
        .iter()
        .filter(|frame| coloured_of(frame).is_none())
        .collect();
    // A Map keeps where a key first came, and the value it was given last.
    let mut coloured: IndexMap<String, Value> = IndexMap::new();
    for frame in frames {
        let Some(colour) = coloured_of(frame) else {
            continue;
        };
        let id = frame
            .style
            .as_ref()
            .and_then(|s| s.get("id"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let mut entry = Map::new();
        if let Some(style) = &frame.style {
            entry.insert("style".into(), style.clone());
        }
        entry.insert("colour".into(), Value::String(colour.to_string()));
        coloured.insert(format!("{id}-{colour}"), Value::Object(entry));
    }
    let mut styles: IndexMap<String, Value> = IndexMap::new();
    for frame in &own {
        if let Some(style) = &frame.style {
            let id = style
                .get("id")
                .map(crate::js::value_string)
                .unwrap_or_default();
            styles.insert(id, style.clone());
        }
    }
    key.insert(
        "groups".into(),
        Value::Bool(own.iter().any(|frame| frame.style.is_none())),
    );
    key.insert(
        "groupStyles".into(),
        Value::Array(styles.into_values().collect()),
    );
    key.insert(
        "groupColours".into(),
        Value::Array(coloured.into_values().collect()),
    );
}

/// `umlKeyOf`: the UML notation on the diagram (J89).
fn uml_key_of(cards: &[&CardData], lines: &[ViewLine]) -> Value {
    // The flows of an activity are the activity's key's (J106), the connectors a composite structure's (J109).
    let relationships: Vec<(Value, &Value)> = lines
        .iter()
        .filter_map(|line| line.uml.as_ref())
        .filter(|uml| {
            let m = metaclass(Some(uml));
            !m.is_some_and(|m| UML_ACTIVITY_EDGES.contains(&m)) && m != Some("Connector")
        })
        .map(|uml| (relationship_kind_of(uml), uml))
        .collect();
    // An artifact (J110) is drawn as a classifier, and said by an entry of its own.
    let classifiers: Vec<&CardData> = cards
        .iter()
        .copied()
        .filter(|card| {
            drawn_as_classifier(card)
                && !metaclass(card.uml.as_ref()).is_some_and(|m| UML_STRUCTURE_KEY.contains(&m))
        })
        .collect();
    let own_look: Vec<Option<&str>> = cards
        .iter()
        .filter(|card| card.uml.is_some() && !drawn_as_classifier(card))
        .map(|card| metaclass(card.uml.as_ref()))
        .collect();
    let mut kinds: Vec<Value> = Vec::new();
    for (kind, _) in &relationships {
        if !kinds.contains(kind) {
            kinds.push(kind.clone());
        }
    }
    let mut pseudostates: Vec<Value> = Vec::new();
    for card in cards {
        let found = if metaclass(card.uml.as_ref()) == Some("FinalState") {
            Some(Value::String("final".into()))
        } else {
            card.uml
                .as_ref()
                .and_then(|u| u.get("kind"))
                .filter(|k| truthy(Some(k)))
                .cloned()
        };
        if let Some(found) = found.filter(|f| !pseudostates.contains(f)) {
            pseudostates.push(found);
        }
    }
    let any_metaclass = |m: &str| {
        cards
            .iter()
            .any(|card| metaclass(card.uml.as_ref()) == Some(m))
    };
    let elements: Vec<&str> = UML_STRUCTURE_KEY
        .iter()
        .copied()
        .filter(|m| any_metaclass(m))
        .collect();
    json!({
        "classifiers": !classifiers.is_empty(),
        "abstract": classifiers.iter().any(|card| truthy(card.uml.as_ref().and_then(|u| u.get("isAbstract")))),
        "actors": own_look.contains(&Some("Actor")),
        "useCases": own_look.contains(&Some("UseCase")),
        "relationships": kinds,
        "multiplicities": relationships.iter().any(|(_, uml)| said(uml.get("source"), "multiplicity") || said(uml.get("target"), "multiplicity")),
        // A state machine (J105): its states, and each kind of pseudostate there is, a final state too.
        "states": any_metaclass("State"),
        // The deployment, package and object diagrams (J110): each of their elements there is.
        "elements": elements,
        "pseudostates": pseudostates,
        // Tagged values of a stereotype (UML 15/15), in a compartment of a classifier.
        "taggedValues": classifiers.iter().any(|card| has_keys(card.uml.as_ref().and_then(|u| u.get("taggedValues")))),
        // An OCL constraint (UML 10/15): a note, its OCL in braces.
        "constraints": any_metaclass("Constraint"),
    })
}

/// `structureKeyOf`: a component diagram and a composite structure (J109).
fn structure_key_of(cards: &[&CardData], lines: &[ViewLine]) -> Vec<&'static str> {
    let umls: Vec<&Value> = cards.iter().filter_map(|card| card.uml.as_ref()).collect();
    let connectors: Vec<&Value> = lines
        .iter()
        .filter_map(|line| line.uml.as_ref())
        .filter(|uml| metaclass(Some(uml)) == Some("Connector"))
        .collect();
    let of_kind = |kind: Option<&str>| {
        connectors.iter().any(|uml| match kind {
            Some(kind) => uml.get("kind").and_then(Value::as_str) == Some(kind),
            None => !said(Some(uml), "kind"),
        })
    };
    let there = |sign: &str| match sign {
        "component" => cards.iter().any(|card| {
            metaclass(card.uml.as_ref()) == Some("Component") && drawn_as_classifier(card)
        }),
        "part" => umls
            .iter()
            .any(|uml| metaclass(Some(uml)) == Some("Property")),
        "port" => umls.iter().any(|uml| metaclass(Some(uml)) == Some("Port")),
        "provided" => umls.iter().any(|uml| has_length(uml.get("provided"))),
        "required" => umls.iter().any(|uml| has_length(uml.get("required"))),
        "assembly" => of_kind(Some("assembly")),
        "delegation" => of_kind(Some("delegation")),
        _ => of_kind(None),
    };
    STRUCTURE_KEY_SIGNS
        .iter()
        .copied()
        .filter(|sign| there(sign))
        .collect()
}

/// `activityKeyOf`: a UML activity (J106), its nodes in the library's order, its flows, guards and lightnings.
fn activity_key_of(cards: &[&CardData], lines: &[ViewLine]) -> Option<Value> {
    let nodes: IndexSet<&str> = cards
        .iter()
        .filter(|card| !shaped(card))
        .filter_map(|card| metaclass(card.uml.as_ref()))
        .filter(|m| UML_ACTIVITY_NODES.contains(m))
        .collect();
    let flows: Vec<&Value> = lines
        .iter()
        .filter_map(|line| line.uml.as_ref())
        .filter(|uml| metaclass(Some(uml)).is_some_and(|m| UML_ACTIVITY_EDGES.contains(&m)))
        .collect();
    if nodes.is_empty() && flows.is_empty() {
        return None;
    }
    let nodes: Vec<&str> = UML_ACTIVITY_NODES
        .iter()
        .copied()
        .filter(|n| nodes.contains(n))
        .collect();
    let kinds: Vec<&str> = UML_ACTIVITY_EDGES
        .iter()
        .copied()
        .filter(|kind| flows.iter().any(|uml| metaclass(Some(uml)) == Some(kind)))
        .collect();
    Some(json!({
        "nodes": nodes,
        "flows": kinds,
        "guards": flows.iter().any(|uml| said(Some(uml), "guard")),
        "interrupting": flows.iter().any(|uml| truthy(uml.get("interrupting"))),
    }))
}

/// `sysmlKeyOf`: what of SysML v2's notation the diagram shows (J140).
fn sysml_key_of(plain: &[&CardData], lines: &[ViewLine]) -> Map<String, Value> {
    let sysml_cards: Vec<&CardData> = plain
        .iter()
        .copied()
        .filter(|card| card.sysml.is_some())
        .collect();
    let drawn: Vec<&CardData> = sysml_cards
        .iter()
        .copied()
        .filter(|card| drawn_as_sysml(card))
        .collect();
    fn m(card: &CardData) -> Option<&str> {
        metaclass(card.sysml.as_ref())
    }
    fn part<'c>(card: &'c CardData, name: &str) -> Option<&'c Value> {
        card.sysml.as_ref().and_then(|s| s.get(name))
    }
    let is_pin = |card: &CardData| sysml_data::is_pin(card.sysml.as_ref());
    // What SysML says on a line that is no UML line.
    fn line_sysml(line: &ViewLine) -> Option<&Value> {
        if line.uml.is_none() {
            line.sysml.as_ref()
        } else {
            None
        }
    }
    let relationships: Vec<&str> = SYSML_CONNECTION_METACLASSES
        .iter()
        .copied()
        .filter(|kind| {
            lines
                .iter()
                .any(|line| metaclass(line_sysml(line)) == Some(kind))
        })
        .collect();
    let bare = |card: &CardData| card.uml.is_none() && !shaped(card);
    let nodes: Vec<&str> = SYSML_CONTROL_NODES
        .iter()
        .copied()
        .filter(|node| {
            sysml_cards
                .iter()
                .any(|card| bare(card) && m(card) == Some(node))
        })
        .collect();
    let signals: Vec<&str> = ["SendActionUsage", "AcceptActionUsage"]
        .into_iter()
        .filter(|signal| {
            sysml_cards
                .iter()
                .any(|card| m(card) == Some(signal) && drawn_in_sysml_outline(card))
        })
        .collect();
    let said_json = json!({
        "definitions": drawn.iter().any(|card| sysml_data::is_definition(m(card))),
        "usages": drawn.iter().any(|card| sysml_data::is_usage(m(card)) && m(card) != Some("PortUsage") && !is_pin(card)),
        "abstract": drawn.iter().any(|card| truthy(part(card, "isAbstract"))),
        "packages": sysml_cards.iter().any(|card| m(card) == Some("Package")),
        "ports": sysml_cards.iter().any(|card| m(card) == Some("PortUsage")),
        // A parameter's pin shows its direction as a port does (SysML 6/10).
        "directions": sysml_cards.iter().any(|card| (m(card) == Some("PortUsage") || is_pin(card)) && said(card.sysml.as_ref(), "direction")),
        // SysML 7/10: an actor's stick figure.
        "actors": drawn.iter().any(|card| m(card) == Some("ActorUsage")),
        // `sysmlSubjectFrame`: a case of a subject.
        "subjects": drawn.iter().any(|card| m(card).is_some_and(|m| SYSML_CASES.contains(&m)) && said(card.sysml.as_ref(), "subject")),
        "inherited": sysml_cards.iter().any(|card| said(card.sysml.as_ref(), "inherited")),
        "relationships": relationships,
        // Behaviour (SysML 6/10): its control nodes, an action's pins, a guard on a line.
        "nodes": nodes,
        // SysML 4/10: the diamond of an n-ary connection.
        "junctions": sysml_cards.iter().any(|card| bare(card) && sysml_data::is_junction(m(card))),
        "carried": lines.iter().any(|line| has_length(line_sysml(line).and_then(|s| s.get("flows")))),
        "pins": drawn.iter().any(|card| has_length(part(card, "parameters"))) || sysml_cards.iter().any(|card| is_pin(card)),
        "guards": lines.iter().any(|line| said(line_sysml(line), "guard")),
        "signals": signals,
    });
    match said_json {
        Value::Object(map) => map,
        _ => Map::new(),
    }
}

/// `keyOfView`: what the key of a view lists, only what is on the diagram, each once.
pub fn key_of_view(input: &KeyInput) -> Value {
    let cards: Vec<&CardData> = input.cards.iter().map(|card| &card.data).collect();
    let plain: Vec<&CardData> = cards
        .iter()
        .copied()
        .filter(|card| !is_sticky_note(card))
        .collect();
    let mut shapes: IndexMap<String, Value> = IndexMap::new();
    for card in &plain {
        if let Some(shape) = card.shape.as_deref().filter(|s| !s.is_empty())
            && card.uml.is_none()
            && card.sysml.is_none()
        {
            shapes.insert(
                format!("{}:{shape}", card.kind),
                json!({ "kind": card.kind, "shape": shape }),
            );
        }
    }
    let lines: &[ViewLine] = if input.flow || input.communication {
        &[]
    } else {
        input.lines
    };
    let sysml = sysml_key_of(&plain, lines);
    // A box that is a UML classifier is listed as one (J89), a person that is an actor as an actor (UML 3/15), a sticky note as a note (J92).
    let kinds: Vec<&str> = ELEMENT_KINDS
        .iter()
        .copied()
        .filter(|kind| {
            cards.iter().any(|card| {
                card.kind == *kind
                    && !(*kind == "box"
                        && (card.uml.is_some() || card.sysml.is_some() || is_sticky_note(card)))
                    && !(*kind == "person" && metaclass(card.uml.as_ref()) == Some("Actor"))
            })
        })
        .collect();
    let activity = activity_key_of(&cards, input.lines);
    let interaction_nodes: Vec<&str> = UML_INTERACTION_NODES
        .iter()
        .copied()
        .filter(|node| {
            cards
                .iter()
                .any(|card| !shaped(card) && metaclass(card.uml.as_ref()) == Some(node))
        })
        .collect();
    let structure = structure_key_of(&cards, input.lines);
    let perspective = perspective_key_of(input.cards, input.perspective);
    // A deployment node's count (J84), on a card or on the frame of the opened node.
    let count = cards
        .iter()
        .find_map(|card| card.instances.as_deref().filter(|i| !i.is_empty()))
        .or_else(|| input.boundary.and_then(|b| b.instances.as_deref()));

    let mut key = Map::new();
    key.insert("kinds".into(), json!(kinds));
    key.insert(
        "external".into(),
        Value::Bool(cards.iter().any(|card| card.external)),
    );
    key.insert(
        "relationships".into(),
        Value::Bool(
            lines
                .iter()
                .any(|line| line.uml.is_none() && line.sysml.is_none()),
        ),
    );
    // A flow drawn as a sequence (J97) counts its messages too.
    let sequence = input.sequence;
    key.insert(
        "steps".into(),
        Value::Bool(
            input.flow
                && (!input.lines.is_empty() || sequence.is_some_and(|s| !s.messages.is_empty())),
        ),
    );
    // A communication diagram (J112): its lines are links, its messages numbered by nesting.
    key.insert(
        "communication".into(),
        Value::Bool(input.communication && !input.lines.is_empty()),
    );
    // A flow drawn as a sequence (J97): replies dashed, a lifeline from each card; and a UML
    // sequence diagram (J107), whose messages, activations and fragments say more.
    let (interaction, timing) = (input.interaction, input.timing);
    key.insert(
        "replies".into(),
        Value::Bool(
            sequence.is_some_and(|s| s.messages.iter().any(|m| m.reply))
                || interaction.is_some_and(|l| l.messages.iter().any(|m| m.kind == "reply"))
                || timing.is_some_and(|l| l.messages.iter().any(|m| m.kind == "reply")),
        ),
    );
    key.insert(
        "lifelines".into(),
        Value::Bool(
            sequence.is_some_and(|s| !s.lifelines.is_empty())
                || interaction.is_some_and(|l| !l.lifelines.is_empty()),
        ),
    );
    let kinds_of = |kinds: Vec<&str>| -> Vec<&'static str> {
        KEY_MESSAGE_KINDS
            .iter()
            .copied()
            .filter(|kind| kinds.contains(kind))
            .collect()
    };
    if let Some(laid) = interaction {
        key.insert(
            "interaction".into(),
            json!({
                "messages": kinds_of(laid.messages.iter().map(|m| m.kind.as_str()).collect()),
                "activations": !laid.activations.is_empty(),
                "fragments": !laid.fragments.is_empty(),
                "events": !input.events.is_empty(),
            }),
        );
    }
    // A UML timing diagram (J115): its kinds of message, its state lines, value lifelines and constraints.
    if let Some(laid) = timing {
        key.insert(
            "interaction".into(),
            json!({
                "messages": kinds_of(laid.messages.iter().map(|m| m.kind.as_str()).collect()),
                "activations": false,
                "fragments": false,
            }),
        );
        let drawn = |style: &str| {
            laid.bands
                .iter()
                .any(|band| band.style.as_str() == Some(style) && !band.changes.is_empty())
        };
        key.insert(
            "timing".into(),
            json!({
                "states": drawn("state"),
                "values": drawn("value"),
                "constraints": !laid.constraints.is_empty(),
            }),
        );
    }
    // Gathered from other workspaces (J99): a card says where from.
    key.insert(
        "linked".into(),
        Value::Bool(cards.iter().any(|card| card.linked_from.is_some())),
    );
    // `decisions` (J101): the scene draws no badges of them and takes it out (`scene_key`).
    key.insert("toFrame".into(), Value::Bool(input.to_frame));
    if let Some(enclosure) = input.enclosure {
        key.insert("enclosing".into(), Value::String(enclosure.kind.clone()));
    }
    frame_key_of(input.groups, &mut key);
    let line_said = |of: fn(&ViewLine) -> Option<&str>, list: &[&'static str]| -> Value {
        json!(
            list.iter()
                .copied()
                .filter(|v| lines.iter().any(|line| of(line) == Some(v)))
                .collect::<Vec<_>>()
        )
    };
    key.insert(
        "lineStyles".into(),
        line_said(|line| line.line.as_deref(), LINE_STYLES),
    );
    key.insert(
        "lineColours".into(),
        line_said(|line| line.colour.as_deref(), LINE_COLOURS),
    );
    let fills: Vec<&str> = FILL_COLOURS
        .iter()
        .copied()
        .filter(|colour| {
            cards
                .iter()
                .any(|card| card.fill.as_deref() == Some(colour))
        })
        .collect();
    key.insert("fills".into(), json!(fills));
    let icons: IndexSet<&str> = cards
        .iter()
        .flat_map(|card| card.icons.iter().map(String::as_str))
        .collect();
    let icons: Vec<Value> = icons
        .into_iter()
        .map(|name| json!({ "name": name, "title": (input.icon_title)(name) }))
        .collect();
    key.insert("icons".into(), Value::Array(icons));
    key.insert(
        "shapes".into(),
        Value::Array(shapes.into_values().collect()),
    );
    // A constraint's note is said by an entry of its own (UML 10/15).
    key.insert(
        "notes".into(),
        Value::Bool(
            cards
                .iter()
                .any(|card| is_sticky_note(card) && !is_constraint(card)),
        ),
    );
    key.insert(
        "lifted".into(),
        Value::Bool(lines.iter().any(|line| line.lifted)),
    );
    if let Some(count) = count.filter(|c| !c.is_empty()) {
        key.insert("instances".into(), Value::String(count.to_string()));
    }
    key.insert("uml".into(), uml_key_of(&cards, input.lines));
    let shows_sysml = sysml.values().any(|said| match said {
        Value::Bool(b) => *b,
        Value::Array(a) => !a.is_empty(),
        _ => false,
    });
    if shows_sysml {
        key.insert("sysml".into(), Value::Object(sysml));
    }
    if let Some(activity) = activity {
        key.insert("activity".into(), activity);
    }
    if !interaction_nodes.is_empty() {
        key.insert("interactionNodes".into(), json!(interaction_nodes));
    }
    if !structure.is_empty() {
        key.insert("structure".into(), json!(structure));
    }
    if let Some(perspective) = perspective {
        key.insert("perspective".into(), perspective);
    }
    Value::Object(key)
}
