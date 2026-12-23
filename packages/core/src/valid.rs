//! The form of UML, SysML and interactions in a workspace that comes whole, as `validateWorkspace`
//! checks it: `umlElementProblem` and `umlConnectionProblem` (`uml/model.ts`),
//! `sysmlElementProblem`, `sysmlConnectionProblem` and `sysmlSourceProblem` (`sysml/model.ts` and
//! the files of its slices), `sysmlViewProblem` (`sysml/viewData.ts`), `validateInteractions` and
//! `validateInteractionView` (`uml/interactions.ts`, `uml/interaction.ts`, `uml/timing.ts`).
//!
//! Only whether the form is right: the reference says what is wrong in words, which a load does
//! not show. A value that is absent in JavaScript (`undefined`) is a key that is not there; a
//! `null` is there, and so is no text, flag or list.

use serde_json::{Map, Value};

use crate::js;
use crate::model::{View, Workspace};
use crate::quick::HashSet;
use crate::sysml_data;
use crate::uml_data;

type Fields = Map<String, Value>;

/// `said`: a text with more than spaces, on one line.
pub(crate) fn said(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_str)
        .is_some_and(|text| !js::trim(text).is_empty() && !text.contains(['\r', '\n']))
}

/// `optional`: absent, or said.
pub(crate) fn optional(value: Option<&Value>) -> bool {
    value.is_none() || said(value)
}

/// `flag`: absent, or `true`.
pub(crate) fn flag(value: Option<&Value>) -> bool {
    value.is_none_or(|v| *v == Value::Bool(true))
}

/// `isText`: a text with more than spaces, on as many lines as it likes.
pub(crate) fn is_text(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_str)
        .is_some_and(|text| !js::trim(text).is_empty())
}

/// Absent, or a text with more than spaces.
pub(crate) fn absent_or_text(value: Option<&Value>) -> bool {
    value.is_none() || is_text(value)
}

pub(crate) fn among(list: &[&str], value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_str)
        .is_some_and(|said| list.contains(&said))
}

/// Absent, or one of the list.
pub(crate) fn absent_or_among(list: &[&str], value: Option<&Value>) -> bool {
    value.is_none() || among(list, value)
}

/// `listProblem`: absent, or a list whose every item is right.
fn list(value: Option<&Value>, each: impl Fn(&Value) -> bool) -> bool {
    match value {
        None => true,
        Some(Value::Array(items)) => items.iter().all(each),
        Some(_) => false,
    }
}

/// `Number.isInteger`.
fn is_integer(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_f64)
        .is_some_and(|n| n.is_finite() && n.fract() == 0.0)
}

/// `isTime`: a number, finite, not below 0.
pub(crate) fn is_time(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_f64)
        .is_some_and(|n| n.is_finite() && n >= 0.0)
}

/// Whether a text is made of these characters only, one at least: a regular expression `^[…]+$`.
fn made_of(value: Option<&Value>, ok: impl Fn(char) -> bool) -> bool {
    value
        .and_then(Value::as_str)
        .is_some_and(|text| !text.is_empty() && text.chars().all(ok))
}

/// `INTERACTION_ID`: `/^[A-Za-z0-9_-]+$/`.
pub(crate) fn is_interaction_id(value: Option<&Value>) -> bool {
    made_of(value, |c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// `CONNECTION_ID` (`uml/constraint.ts`): `/^[A-Za-z0-9_.-]+$/`.
pub(crate) fn is_connection_id(value: Option<&Value>) -> bool {
    made_of(value, |c| {
        c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-'
    })
}

// ---------------------------------------------------------------------------------------------
// UML (`uml/model.ts`)

pub(crate) const UML_VISIBILITIES: &[&str] = &["public", "private", "protected", "package"];
pub(crate) const PARAMETER_DIRECTIONS: &[&str] = &["in", "out", "inout"];
pub(crate) const IMPORT_VISIBILITIES: &[&str] = &["public", "private"];
pub(crate) const AGGREGATIONS: &[&str] = &["shared", "composite"];
pub(crate) const CONNECTOR_KINDS: &[&str] = &["assembly", "delegation"];
/// The parts only some metaclasses have (`PART_SAID`'s keys).
pub(crate) const UML_PARTS: &[&str] = &[
    "kind",
    "classifier",
    "slots",
    "applied",
    "type",
    "multiplicity",
    "provided",
    "required",
    "interaction",
    "specification",
    "connection",
];

/// UML's `featureProblem`: a named feature, its type kept under `type_key`.
fn uml_feature_ok(feature: &Value, type_key: &str) -> bool {
    let Some(feature) = feature.as_object() else {
        return false;
    };
    said(feature.get("name"))
        && optional(feature.get(type_key))
        && absent_or_among(UML_VISIBILITIES, feature.get("visibility"))
        && optional(feature.get("multiplicity"))
        && optional(feature.get("defaultValue"))
}

/// `taggedValuesProblem`: a value each, said, by stereotype and tag.
fn tagged_values_ok(tagged: Option<&Value>) -> bool {
    let Some(tagged) = tagged else {
        return true;
    };
    let Some(tagged) = tagged.as_object() else {
        return false;
    };
    tagged.iter().all(|(stereotype, values)| {
        said(Some(&Value::String(stereotype.clone())))
            && values.as_object().is_some_and(|values| {
                values.iter().all(|(tag, value)| {
                    said(Some(&Value::String(tag.clone()))) && said(Some(value))
                })
            })
    })
}

/// `slotProblem` (`uml/instance.ts`).
fn slot_ok(slot: &Value) -> bool {
    let Some(slot) = slot.as_object() else {
        return false;
    };
    said(slot.get("feature")) && optional(slot.get("value"))
}

/// `umlElementProblem`: whether the `uml` data of a box is well formed.
pub fn uml_element_ok(uml: &Value) -> bool {
    let Some(uml) = uml.as_object() else {
        return false;
    };
    let Some(metaclass) = uml
        .get("metaclass")
        .and_then(Value::as_str)
        .filter(|m| uml_data::UML_METACLASSES.contains(m))
    else {
        return false;
    };
    if metaclass == "Pseudostate" && !among(uml_data::PSEUDOSTATE_KINDS, uml.get("kind")) {
        return false;
    }
    if UML_PARTS
        .iter()
        .any(|part| uml.contains_key(*part) && !uml_data::element_has(metaclass, part))
    {
        return false;
    }
    let attribute = |attribute: &Value| {
        uml_feature_ok(attribute, "type")
            && ["isStatic", "isReadOnly", "isDerived"]
                .iter()
                .all(|f| flag(attribute.get(*f)))
    };
    let parameter = |parameter: &Value| {
        uml_feature_ok(parameter, "type")
            && absent_or_among(PARAMETER_DIRECTIONS, parameter.get("direction"))
    };
    let operation = |operation: &Value| {
        uml_feature_ok(operation, "returnType")
            && ["isStatic", "isAbstract", "isQuery"]
                .iter()
                .all(|f| flag(operation.get(*f)))
            && list(operation.get("parameters"), parameter)
    };
    let names = |value: &Value| said(Some(value));
    absent_or_among(UML_VISIBILITIES, uml.get("visibility"))
        && flag(uml.get("isAbstract"))
        && optional(uml.get("classifier"))
        && flag(uml.get("applied"))
        && tagged_values_ok(uml.get("taggedValues"))
        && list(uml.get("slots"), slot_ok)
        && list(uml.get("stereotypes"), names)
        && list(uml.get("attributes"), attribute)
        && list(uml.get("operations"), operation)
        && list(uml.get("literals"), names)
        && optional(uml.get("type"))
        && optional(uml.get("multiplicity"))
        && absent_or_text(uml.get("specification"))
        && (uml.get("connection").is_none() || is_connection_id(uml.get("connection")))
        && list(uml.get("provided"), names)
        && list(uml.get("required"), names)
        && (uml.get("interaction").is_none() || is_interaction_id(uml.get("interaction")))
}

/// `endProblem`.
fn end_ok(end: Option<&Value>) -> bool {
    let Some(end) = end else {
        return true;
    };
    let Some(end) = end.as_object() else {
        return false;
    };
    optional(end.get("multiplicity"))
        && optional(end.get("role"))
        && end.get("navigable").is_none_or(Value::is_boolean)
        && absent_or_among(AGGREGATIONS, end.get("aggregation"))
}

/// `umlConnectionProblem`: whether the `uml` data of a connection is well formed.
pub fn uml_connection_ok(uml: &Value) -> bool {
    let Some(uml) = uml.as_object() else {
        return false;
    };
    uml.get("metaclass")
        .and_then(Value::as_str)
        .is_some_and(uml_data::is_connection_metaclass)
        && optional(uml.get("extensionPoint"))
        && ["trigger", "guard", "effect"]
            .iter()
            .all(|part| optional(uml.get(*part)))
        && flag(uml.get("interrupting"))
        && absent_or_among(IMPORT_VISIBILITIES, uml.get("visibility"))
        && optional(uml.get("association"))
        && absent_or_among(CONNECTOR_KINDS, uml.get("kind"))
        && end_ok(uml.get("source"))
        && end_ok(uml.get("target"))
}

// ---------------------------------------------------------------------------------------------
// SysML (`sysml/model.ts` and its slices)

const SYSML_DIRECTIONS: &[&str] = &["in", "out", "inout"];
/// Every part of a box's SysML data (`PART_SAID`'s keys): one its metaclass has not is refused.
const SYSML_PARTS: &[&str] = &[
    "isAbstract",
    "shortName",
    "type",
    "multiplicity",
    "direction",
    "isConjugated",
    "doc",
    "attributes",
    "ports",
    "origin",
    "unmapped",
    "inherited",
    "flows",
    "parameters",
    "isParameter",
    "isParallel",
    "entry",
    "do",
    "exit",
    "payload",
    "via",
    "receiver",
    "performs",
    "subject",
    "require",
    "assume",
    "expression",
    "stakeholders",
    "concerns",
    "frames",
    "objective",
];
/// `SYSML_BEHAVIOUR_TEXT_PARTS`.
const BEHAVIOUR_TEXTS: &[&str] = &[
    "entry", "do", "exit", "payload", "via", "receiver", "performs",
];
/// `LINE_FLOW_KINDS`.
const LINE_FLOW_KINDS: &[&str] = &["flow", "message"];
/// The parts of a line of the interconnection view (`PART_SAID` of `interconnection.ts`).
const INTERCONNECTION_PARTS: &[&str] = &[
    "sourceChain",
    "targetChain",
    "type",
    "item",
    "multiplicity",
    "flows",
    "inherited",
];
/// The parts of a line of allocation (`PART_SAID` of `allocation.ts`), and those only it has.
const ALLOCATION_PARTS: &[&str] = &[
    "sourceChain",
    "targetChain",
    "type",
    "sourceEnd",
    "targetEnd",
];
const ALLOCATION_OWN_PARTS: &[&str] = &["sourceEnd", "targetEnd"];

/// SysML's `featureProblem`.
fn sysml_feature_ok(feature: &Value) -> bool {
    let Some(feature) = feature.as_object() else {
        return false;
    };
    said(feature.get("name"))
        && optional(feature.get("shortName"))
        && optional(feature.get("type"))
        && optional(feature.get("multiplicity"))
        && absent_or_among(SYSML_DIRECTIONS, feature.get("direction"))
        && flag(feature.get("isConjugated"))
}

/// `originProblem`: a text named, a path of member indexes, a qualified name not empty.
fn origin_ok(origin: Option<&Value>) -> bool {
    let Some(origin) = origin else {
        return true;
    };
    let Some(origin) = origin.as_object() else {
        return false;
    };
    path_ok(origin)
        && origin
            .get("qualifiedName")
            .is_none_or(|name| name.as_str().is_some_and(|name| !name.is_empty()))
}

/// An origin's text and its path of member indexes, one at least.
fn path_ok(origin: &Fields) -> bool {
    said(origin.get("source"))
        && origin
            .get("path")
            .and_then(Value::as_array)
            .is_some_and(|path| {
                !path.is_empty()
                    && path.iter().all(|index| {
                        is_integer(Some(index)) && index.as_f64().is_some_and(|n| n >= 0.0)
                    })
            })
}

/// `keptTextProblem`: a list of texts, none empty.
fn kept_text_ok(kept: Option<&Value>) -> bool {
    kept.is_none_or(|kept| {
        kept.as_array()
            .is_some_and(|texts| texts.iter().all(|text| is_text(Some(text))))
    })
}

/// `flowsProblem`: the flows a line carries.
fn flows_ok(flows: &Value) -> bool {
    let Some(flows) = flows.as_array() else {
        return false;
    };
    flows.iter().all(|flow| {
        flow.as_object().is_some_and(|flow| {
            among(LINE_FLOW_KINDS, flow.get("kind"))
                && ["name", "type", "item"]
                    .iter()
                    .all(|part| optional(flow.get(*part)))
                && flag(flow.get("isReversed"))
                && absent_or_text(flow.get("text"))
        })
    })
}

/// `junctionFlowsProblem`: flows between two ends a junction names, no message.
fn junction_flows_ok(flows: Option<&Value>) -> bool {
    let Some(flows) = flows else {
        return true;
    };
    flows_ok(flows)
        && flows.as_array().is_some_and(|flows| {
            flows.iter().all(|flow| {
                flow.get("kind").and_then(Value::as_str) == Some("flow")
                    && said(flow.get("from"))
                    && said(flow.get("to"))
            })
        })
}

/// `requirementPartsProblem` (`sysml/requirements.ts`).
fn requirement_parts_ok(sysml: &Fields) -> bool {
    if let Some(subject) = sysml.get("subject") {
        let Some(subject) = subject.as_object() else {
            return false;
        };
        if !said(subject.get("name")) || !optional(subject.get("type")) {
            return false;
        }
    }
    let constraint = |row: &Value| {
        row.as_object().is_some_and(|row| {
            ["name", "type", "expression", "written"]
                .iter()
                .any(|part| row.contains_key(*part))
                && optional(row.get("name"))
                && optional(row.get("type"))
                && absent_or_text(row.get("expression"))
                && absent_or_text(row.get("written"))
        })
    };
    let feature = |row: &Value| {
        row.as_object().is_some_and(|row| {
            said(row.get("name"))
                && optional(row.get("type"))
                && optional(row.get("multiplicity"))
                && absent_or_text(row.get("written"))
        })
    };
    let frame = |frame: &Value| {
        said(Some(frame))
            || frame.as_object().is_some_and(|frame| {
                said(frame.get("name")) && absent_or_text(frame.get("written"))
            })
    };
    list(sysml.get("require"), constraint)
        && list(sysml.get("assume"), constraint)
        && absent_or_text(sysml.get("expression"))
        && list(sysml.get("stakeholders"), feature)
        && list(sysml.get("concerns"), feature)
        && list(sysml.get("frames"), frame)
}

/// `sysmlElementProblem`: whether the `sysml` data of a box is well formed.
pub fn sysml_element_ok(sysml: &Value) -> bool {
    let Some(sysml) = sysml.as_object() else {
        return false;
    };
    let Some(metaclass) = sysml
        .get("metaclass")
        .and_then(Value::as_str)
        .filter(|m| sysml_data::is_metaclass(m))
    else {
        return false;
    };
    if SYSML_PARTS
        .iter()
        .any(|part| sysml.contains_key(*part) && !sysml_data::element_has(metaclass, part))
    {
        return false;
    }
    flag(sysml.get("isAbstract"))
        && flag(sysml.get("isConjugated"))
        && ["shortName", "type", "multiplicity", "inherited"]
            .iter()
            .all(|part| optional(sysml.get(*part)))
        && absent_or_among(SYSML_DIRECTIONS, sysml.get("direction"))
        && absent_or_text(sysml.get("doc"))
        && list(sysml.get("attributes"), sysml_feature_ok)
        && list(sysml.get("ports"), sysml_feature_ok)
        && list(sysml.get("parameters"), sysml_feature_ok)
        && flag(sysml.get("isParallel"))
        && flag(sysml.get("isParameter"))
        && BEHAVIOUR_TEXTS
            .iter()
            .all(|part| optional(sysml.get(*part)))
        && origin_ok(sysml.get("origin"))
        && requirement_parts_ok(sysml)
        && absent_or_text(sysml.get("objective"))
        && junction_flows_ok(sysml.get("flows"))
        && kept_text_ok(sysml.get("unmapped"))
}

/// The parts a line keeps of the interconnection view's (`INTERCONNECTION_CONNECTION_PARTS`).
fn interconnection_parts_of(metaclass: &str) -> &'static [&'static str] {
    match metaclass {
        "ConnectionUsage" | "InterfaceUsage" => {
            &["sourceChain", "targetChain", "type", "flows", "inherited"]
        }
        "BindingConnectorAsUsage" => &["sourceChain", "targetChain", "inherited"],
        "FlowUsage" | "SuccessionFlowUsage" => {
            &["sourceChain", "targetChain", "type", "item", "inherited"]
        }
        "EndFeatureMembership" => &["targetChain", "multiplicity", "inherited"],
        _ => &[],
    }
}

/// `sysmlConnectionProblem`: whether the `sysml` data of a connection is well formed.
pub fn sysml_connection_ok(sysml: &Value) -> bool {
    let Some(sysml) = sysml.as_object() else {
        return false;
    };
    let Some(metaclass) = sysml
        .get("metaclass")
        .and_then(Value::as_str)
        .filter(|m| sysml_data::is_connection_metaclass(m))
    else {
        return false;
    };
    let allocation = matches!(metaclass, "AllocationUsage" | "AllocationDefinition");
    let requirement_line = matches!(metaclass, "Require" | "Assume");
    // A multiplicity: a connection end's, a require's and an assume's.
    if sysml.contains_key("multiplicity")
        && !matches!(metaclass, "EndFeatureMembership" | "Require" | "Assume")
    {
        return false;
    }
    // `interconnectionPartsProblem`, without a require's multiplicity and an allocation's parts.
    let interconnection = INTERCONNECTION_PARTS.iter().all(|part| {
        let Some(value) = sysml.get(*part) else {
            return true;
        };
        if (requirement_line && *part == "multiplicity")
            || (allocation && ALLOCATION_PARTS.contains(part))
        {
            return true;
        }
        if !interconnection_parts_of(metaclass).contains(part) {
            return false;
        }
        if *part == "flows" {
            flows_ok(value)
        } else {
            said(Some(value))
        }
    });
    // `sysmlBehaviourLineProblem`.
    let behaviour_parts: &[&str] = match metaclass {
        "Succession" => &["guard"],
        "Transition" => &["trigger", "guard", "effect"],
        _ => &[],
    };
    let behaviour = ["trigger", "guard", "effect"].iter().all(|part| {
        sysml
            .get(*part)
            .is_none_or(|value| behaviour_parts.contains(part) && said(Some(value)))
    });
    // `allocationPartsProblem`.
    let allocation_parts: &[&str] = match metaclass {
        "AllocationUsage" => &["sourceChain", "targetChain", "type"],
        "AllocationDefinition" => &["sourceEnd", "targetEnd"],
        _ => &[],
    };
    let allocations = ALLOCATION_PARTS.iter().all(|part| {
        let Some(value) = sysml.get(*part) else {
            return true;
        };
        if !allocation && !ALLOCATION_OWN_PARTS.contains(part) {
            return true;
        }
        allocation_parts.contains(part) && said(Some(value))
    });
    // `requirementLinePartsProblem`.
    let requirement = !requirement_line || optional(sysml.get("multiplicity"));
    interconnection && behaviour && allocations && requirement
}

/// `sysmlViewProblem` (`sysml/viewData.ts`): whether a view's SysML data is well formed.
pub fn sysml_view_ok(sysml: &Value) -> bool {
    let Some(sysml) = sysml.as_object() else {
        return false;
    };
    let texts = |value: &Value| {
        value
            .as_array()
            .is_some_and(|items| items.iter().all(|text| is_text(Some(text))))
    };
    among(&["ViewUsage", "ViewDefinition"], sysml.get("metaclass"))
        && ["type", "render", "within"]
            .iter()
            .all(|part| optional(sysml.get(*part)))
        && flag(sysml.get("moved"))
        && absent_or_text(sysml.get("doc"))
        && ["filters", "viewpoints", "aliases", "unmapped"]
            .iter()
            .all(|part| sysml.get(*part).is_none_or(texts))
        && list(sysml.get("undecided"), |one| {
            one.as_object().is_some_and(|one| {
                said(one.get("box")) && said(one.get("filter")) && said(one.get("why"))
            })
        })
        && sysml.get("origin").is_none_or(|origin| {
            origin
                .as_object()
                .is_some_and(|origin| path_ok(origin) && optional(origin.get("qualifiedName")))
        })
}

/// `sysmlSourceProblem`: whether a SysML text the workspace keeps is well formed.
pub(crate) fn sysml_source_ok(source: &Value) -> bool {
    let Some(source) = source.as_object() else {
        return false;
    };
    let Some(text) = source.get("text").and_then(Value::as_str) else {
        return false;
    };
    said(source.get("id"))
        && optional(source.get("view"))
        && source.get("layout").is_none_or(Value::is_string)
        && source.get("context").is_none_or(|context| {
            context
                .as_array()
                .is_some_and(|texts| texts.iter().all(Value::is_string))
        })
        && source_files_ok(source.get("files"), js::length(text) as f64)
        && kept_text_ok(source.get("unmapped"))
}

/// `sourceFilesProblem`: names and starts, the first at 0, one after the other, none past the end.
fn source_files_ok(files: Option<&Value>, length: f64) -> bool {
    let Some(files) = files else {
        return true;
    };
    let Some(files) = files.as_array() else {
        return false;
    };
    if !files.iter().all(|file| {
        file.as_object()
            .is_some_and(|file| said(file.get("name")) && is_integer(file.get("start")))
    }) {
        return false;
    }
    let starts: Vec<f64> = files
        .iter()
        .filter_map(|file| file.get("start").and_then(Value::as_f64))
        .collect();
    starts.first() == Some(&0.0)
        && starts
            .iter()
            .enumerate()
            .all(|(at, start)| *start <= length && (at == 0 || *start >= starts[at - 1]))
}

/// `validateSysmlSources`: each text well formed, ids one of a kind.
pub fn sysml_sources_ok(ws: &Workspace) -> bool {
    let Some(sources) = &ws.sysml_sources else {
        return true;
    };
    let mut ids: HashSet<&str> = HashSet::default();
    sources.iter().all(|source| {
        sysml_source_ok(source) && source["id"].as_str().is_some_and(|id| ids.insert(id))
    })
}

// ---------------------------------------------------------------------------------------------
// Interactions (`uml/interactions.ts`, `uml/interaction.ts`, `uml/timing.ts`)

pub(crate) const MESSAGE_KINDS: &[&str] = &["sync", "async", "reply", "create", "destroy"];
pub(crate) const INTERACTION_OPERATORS: &[&str] =
    &["alt", "opt", "loop", "par", "break", "critical", "ref"];
pub(crate) const GATE_ENDS: &[&str] = &["from", "to"];

/// `validateInteractions`: every interaction by an id, well formed, its lifelines boxes of the model.
pub fn interactions_ok(ws: &Workspace) -> bool {
    let Some(interactions) = &ws.interactions else {
        return true;
    };
    let objects: HashSet<&str> = ws.model.objects.iter().map(|o| o.id.as_str()).collect();
    interactions.iter().all(|(id, interaction)| {
        is_interaction_id(Some(&Value::String(id.clone()))) && interaction_ok(interaction, &objects)
    })
}

/// What `interactionProblem` gathers while it reads the fragments.
struct Read<'v> {
    objects: HashSet<&'v str>,
    ids: HashSet<&'v str>,
    refs: HashSet<&'v str>,
    gated: Vec<&'v str>,
}

/// `interactionProblem`: whether an interaction is well formed, its lifelines among `lifelines`.
pub fn interaction_ok(value: &Value, lifelines: &HashSet<&str>) -> bool {
    let Some(value) = value.as_object() else {
        return false;
    };
    let (Some(Value::Array(lines)), Some(fragments)) =
        (value.get("lifelines"), value.get("fragments"))
    else {
        return false;
    };
    if !fragments.is_array() {
        return false;
    }
    let mut read = Read {
        objects: HashSet::default(),
        ids: HashSet::default(),
        refs: HashSet::default(),
        gated: Vec::new(),
    };
    for lifeline in lines {
        let Some(object) = lifeline.get("object").and_then(Value::as_str) else {
            return false;
        };
        if !lifeline.is_object()
            || lifeline
                .get("timeline")
                .is_some_and(|t| t.as_str() != Some("value"))
            || !lifelines.contains(object)
            || !read.objects.insert(object)
        {
            return false;
        }
    }
    fragments_ok(fragments, &mut read)
        && read.gated.iter().all(|r| read.refs.contains(r))
        && timing_ok(value, &read.objects)
}

fn fragments_ok<'v>(fragments: &'v Value, read: &mut Read<'v>) -> bool {
    let Some(fragments) = fragments.as_array() else {
        return false;
    };
    for f in fragments {
        let Some(f) = f.as_object() else {
            return false;
        };
        let Some(id) = f
            .get("id")
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty())
        else {
            return false;
        };
        if !read.ids.insert(id) {
            return false;
        }
        if f.contains_key("kind") {
            if !message_ok(f, read) {
                return false;
            }
            continue;
        }
        let operator = f.get("operator").and_then(Value::as_str);
        if operator == Some("ref") {
            read.refs.insert(id);
        }
        if !among(INTERACTION_OPERATORS, f.get("operator")) {
            return false;
        }
        let Some(operands) = f.get("operands").and_then(Value::as_array) else {
            return false;
        };
        let shaped = if operator == Some("ref") {
            operands.is_empty() && is_text(f.get("text"))
        } else {
            !operands.is_empty()
        };
        let covers = f.get("covers").is_none_or(|covers| {
            covers.as_array().is_some_and(|covers| {
                !covers.is_empty()
                    && covers
                        .iter()
                        .all(|id| id.as_str().is_some_and(|id| read.objects.contains(id)))
            })
        });
        if !shaped
            || !absent_or_text(f.get("text"))
            || (f.contains_key("interaction") && operator != Some("ref"))
            || (f.contains_key("interaction") && !is_interaction_id(f.get("interaction")))
            || !covers
        {
            return false;
        }
        for operand in operands {
            let Some(operand) = operand.as_object() else {
                return false;
            };
            if !absent_or_text(operand.get("guard")) {
                return false;
            }
            let Some(inner) = operand.get("fragments") else {
                return false;
            };
            if !fragments_ok(inner, read) {
                return false;
            }
        }
    }
    true
}

/// A message of an interaction: its kind, its lifelines, its text, its event occurrences, its gate.
fn message_ok<'v>(f: &'v Fields, read: &mut Read<'v>) -> bool {
    let lifeline = |end: &str| {
        f.get(end)
            .and_then(Value::as_str)
            .is_some_and(|id| read.objects.contains(id))
    };
    let sysml = f.get("sysml").is_none_or(|sysml| {
        sysml.as_object().is_some_and(|sysml| {
            sysml.iter().all(|(end, name)| {
                end == "follows"
                    || (end == "byEvents" && *name == Value::Bool(true))
                    || (matches!(end.as_str(), "fromEvent" | "toEvent") && is_text(Some(name)))
            }) && sysml.get("follows").is_none_or(|follows| {
                follows.as_array().is_some_and(|follows| {
                    !follows.is_empty() && follows.iter().all(|name| is_text(Some(name)))
                })
            })
        })
    });
    if !(among(MESSAGE_KINDS, f.get("kind"))
        && lifeline("from")
        && lifeline("to")
        && is_text(f.get("text"))
        && absent_or_text(f.get("operation"))
        && absent_or_text(f.get("connection"))
        && (f.get("at").is_none() || is_time(f.get("at")))
        && sysml)
    {
        return false;
    }
    let Some(gate) = f.get("gate") else {
        return true;
    };
    let Some(gate) = gate.as_object() else {
        return false;
    };
    if !among(GATE_ENDS, gate.get("end")) || !is_text(gate.get("name")) {
        return false;
    }
    match gate.get("ref") {
        None => true,
        Some(Value::String(r)) => {
            read.gated.push(r);
            true
        }
        Some(_) => false,
    }
}

/// `timingProblem`: an interaction's state changes and time constraints.
fn timing_ok(value: &Fields, lifelines: &HashSet<&str>) -> bool {
    ["stateChanges", "timeConstraints"].iter().all(|key| {
        let Some(items) = value.get(*key) else {
            return true;
        };
        let Some(items) = items.as_array().filter(|items| !items.is_empty()) else {
            return false;
        };
        let mut ids: HashSet<&str> = HashSet::default();
        items.iter().all(|item| {
            let Some(item) = item.as_object() else {
                return false;
            };
            let Some(id) = item
                .get("id")
                .and_then(Value::as_str)
                .filter(|id| !id.is_empty())
            else {
                return false;
            };
            if !ids.insert(id)
                || !item
                    .get("lifeline")
                    .and_then(Value::as_str)
                    .is_some_and(|l| lifelines.contains(l))
            {
                return false;
            }
            if *key == "stateChanges" {
                return is_time(item.get("at")) && is_text(item.get("state"));
            }
            let from = item.get("from");
            is_time(from)
                && item.get("to").is_none_or(|to| {
                    is_time(Some(to)) && to.as_f64() >= from.and_then(Value::as_f64)
                })
                && is_text(item.get("text"))
        })
    })
}

/// `validateInteractionView`: an added view that shows an interaction there is, no flow, no
/// connection of the model.
pub fn interaction_view_ok(ws: &Workspace, view: &View) -> bool {
    let Some(interaction) = &view.interaction else {
        return true;
    };
    ws.interactions
        .as_ref()
        .is_some_and(|all| all.contains_key(interaction))
        && view.name.is_some()
        && view.flow.is_none()
        && view.connections.is_empty()
}
