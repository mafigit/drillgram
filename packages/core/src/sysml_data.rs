//! SysML v2's data on boxes and lines (SysML 1/10 to 8/10, `sysml/model.ts` and the files it takes
//! its lists from): the metaclasses, the parts each keeps, and the tidying the model does to what a
//! form, an agent or a file gives, kept as JSON (`Value`) in the order the model writes its keys.

use serde_json::{Map, Value};

use crate::js;
use crate::model::Size;
use crate::uml_data::{text, tidy_multiplicity};

type Fields = Map<String, Value>;

/// The definitions (`SYSML_DEFINITIONS`): the general view's, the interconnection view's,
/// behaviour's, requirements', cases', occurrences'.
const DEFINITIONS: &[&str] = &[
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
];

/// The usages (`SYSML_USAGES`), in the same order of slices.
const USAGES: &[&str] = &[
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
];

/// What is neither (`SYSML_OTHER_ELEMENTS`): a package, the control nodes of behaviour.
const OTHERS: &[&str] = &[
    "Package",
    "StartNode",
    "DoneNode",
    "ForkNode",
    "JoinNode",
    "DecisionNode",
    "MergeNode",
];

/// `isSysmlMetaclass`.
pub fn is_metaclass(said: &str) -> bool {
    DEFINITIONS.contains(&said) || USAGES.contains(&said) || OTHERS.contains(&said)
}

/// `isSysmlDefinition`: drawn with square corners, «… def».
pub fn is_definition(metaclass: Option<&str>) -> bool {
    metaclass.is_some_and(|m| DEFINITIONS.contains(&m))
}

/// `isSysmlUsage`: drawn with rounded corners, its name `name : Type`.
pub fn is_usage(metaclass: Option<&str>) -> bool {
    metaclass.is_some_and(|m| USAGES.contains(&m))
}

/// `SYSML_ELEMENT_PARTS`: the parts of a box's data its metaclass has, besides the metaclass.
fn element_parts(metaclass: &str) -> &'static [&'static str] {
    const DEFINITION: &[&str] = &[
        "isAbstract",
        "shortName",
        "doc",
        "attributes",
        "ports",
        "origin",
        "unmapped",
    ];
    const USAGE: &[&str] = &[
        "isAbstract",
        "shortName",
        "type",
        "multiplicity",
        "direction",
        "doc",
        "attributes",
        "ports",
        "inherited",
        "origin",
        "unmapped",
    ];
    const PORT_USAGE: &[&str] = &[
        "isAbstract",
        "shortName",
        "type",
        "multiplicity",
        "direction",
        "doc",
        "attributes",
        "ports",
        "inherited",
        "origin",
        "unmapped",
        "isConjugated",
    ];
    const HELD: &[&str] = &[
        "isAbstract",
        "shortName",
        "doc",
        "attributes",
        "origin",
        "unmapped",
    ];
    const PIN: &[&str] = &[
        "isAbstract",
        "shortName",
        "type",
        "multiplicity",
        "direction",
        "doc",
        "attributes",
        "isParameter",
        "origin",
        "unmapped",
    ];
    const JUNCTION: &[&str] = &[
        "type",
        "multiplicity",
        "flows",
        "origin",
        "unmapped",
        "inherited",
    ];
    const REQUIREMENT: &[&str] = &[
        "isAbstract",
        "shortName",
        "doc",
        "attributes",
        "origin",
        "unmapped",
        "subject",
        "require",
        "assume",
        "stakeholders",
        "concerns",
        "frames",
    ];
    const REQUIREMENT_USED: &[&str] = &[
        "isAbstract",
        "shortName",
        "doc",
        "attributes",
        "origin",
        "unmapped",
        "subject",
        "require",
        "assume",
        "stakeholders",
        "concerns",
        "frames",
        "type",
        "multiplicity",
    ];
    const CONSTRAINT: &[&str] = &[
        "isAbstract",
        "shortName",
        "doc",
        "attributes",
        "origin",
        "unmapped",
        "expression",
    ];
    const CONSTRAINT_USED: &[&str] = &[
        "isAbstract",
        "shortName",
        "doc",
        "attributes",
        "origin",
        "unmapped",
        "expression",
        "type",
        "multiplicity",
    ];
    const CASE: &[&str] = &[
        "isAbstract",
        "shortName",
        "doc",
        "attributes",
        "origin",
        "unmapped",
        "subject",
        "objective",
        "concerns",
        "frames",
    ];
    const CASE_USED: &[&str] = &[
        "isAbstract",
        "shortName",
        "doc",
        "attributes",
        "origin",
        "unmapped",
        "subject",
        "objective",
        "concerns",
        "frames",
        "type",
        "multiplicity",
    ];
    const OCCURRENCE_USAGE: &[&str] = &[
        "isAbstract",
        "shortName",
        "type",
        "multiplicity",
        "direction",
        "doc",
        "attributes",
        "origin",
        "unmapped",
    ];
    const NODE: &[&str] = &["shortName", "doc", "origin", "unmapped"];
    match metaclass {
        "PartDefinition" | "PortDefinition" => DEFINITION,
        "AttributeDefinition" | "ItemDefinition" => HELD,
        "PartUsage" => USAGE,
        "PortUsage" => PORT_USAGE,
        "AttributeUsage" | "ItemUsage" => PIN,
        "Package" => NODE,
        "ConnectionDefinition" | "InterfaceDefinition" | "FlowDefinition" => DEFINITION,
        "ConnectionUsage" | "InterfaceUsage" => JUNCTION,
        "ActionDefinition" => &[
            "isAbstract",
            "shortName",
            "doc",
            "parameters",
            "origin",
            "unmapped",
        ],
        "StateDefinition" => &[
            "isAbstract",
            "shortName",
            "doc",
            "isParallel",
            "entry",
            "do",
            "exit",
            "parameters",
            "origin",
            "unmapped",
        ],
        "ActionUsage" => &[
            "isAbstract",
            "shortName",
            "type",
            "multiplicity",
            "doc",
            "parameters",
            "origin",
            "unmapped",
        ],
        "PerformActionUsage" => &[
            "shortName",
            "type",
            "multiplicity",
            "doc",
            "parameters",
            "performs",
            "origin",
            "unmapped",
        ],
        "SendActionUsage" => &[
            "shortName",
            "doc",
            "payload",
            "via",
            "receiver",
            "origin",
            "unmapped",
        ],
        "AcceptActionUsage" => &["shortName", "doc", "payload", "via", "origin", "unmapped"],
        "StateUsage" => &[
            "isAbstract",
            "shortName",
            "type",
            "multiplicity",
            "doc",
            "isParallel",
            "entry",
            "do",
            "exit",
            "origin",
            "unmapped",
        ],
        "StartNode" => &["origin"],
        "DoneNode" => &[],
        "ForkNode" | "JoinNode" | "DecisionNode" | "MergeNode" => NODE,
        "RequirementDefinition" | "ConcernDefinition" | "ViewpointDefinition" => REQUIREMENT,
        "RequirementUsage" | "ConcernUsage" | "ViewpointUsage" => REQUIREMENT_USED,
        "ConstraintDefinition" => CONSTRAINT,
        "ConstraintUsage" => CONSTRAINT_USED,
        "UseCaseDefinition" | "AnalysisCaseDefinition" | "VerificationCaseDefinition" => CASE,
        "UseCaseUsage" | "AnalysisCaseUsage" | "VerificationCaseUsage" => CASE_USED,
        "ActorUsage" => &[
            "shortName",
            "type",
            "multiplicity",
            "doc",
            "attributes",
            "origin",
            "unmapped",
        ],
        "OccurrenceDefinition" => HELD,
        "OccurrenceUsage" => OCCURRENCE_USAGE,
        _ => &[],
    }
}

/// `sysmlElementHas`.
pub fn element_has(metaclass: &str, part: &str) -> bool {
    element_parts(metaclass).contains(&part)
}

/// The metaclasses of lines and the parts each keeps (`SYSML_CONNECTION_PARTS`).
const CONNECTIONS: &[(&str, &[&str])] = &[
    ("Specialization", &[]),
    ("FeatureTyping", &[]),
    ("Subsetting", &[]),
    ("Redefinition", &[]),
    ("Dependency", &[]),
    ("FeatureMembership", &[]),
    (
        "ConnectionUsage",
        &["sourceChain", "targetChain", "type", "flows", "inherited"],
    ),
    (
        "InterfaceUsage",
        &["sourceChain", "targetChain", "type", "flows", "inherited"],
    ),
    (
        "BindingConnectorAsUsage",
        &["sourceChain", "targetChain", "inherited"],
    ),
    (
        "FlowUsage",
        &["sourceChain", "targetChain", "type", "item", "inherited"],
    ),
    (
        "SuccessionFlowUsage",
        &["sourceChain", "targetChain", "type", "item", "inherited"],
    ),
    (
        "EndFeatureMembership",
        &["targetChain", "multiplicity", "inherited"],
    ),
    ("Succession", &["guard"]),
    ("Transition", &["trigger", "guard", "effect"]),
    ("Satisfy", &[]),
    ("Verify", &[]),
    ("Derivation", &[]),
    ("Refinement", &[]),
    ("Require", &["multiplicity"]),
    ("Assume", &["multiplicity"]),
    ("Include", &[]),
    ("AllocationUsage", &["sourceChain", "targetChain", "type"]),
    ("AllocationDefinition", &["sourceEnd", "targetEnd"]),
];

/// The parts a line of this metaclass has (`SYSML_CONNECTION_PARTS`), none where it is none of ours.
pub fn line_parts(metaclass: Option<&str>) -> &'static [&'static str] {
    let found = CONNECTIONS.iter().find(|(m, _)| Some(*m) == metaclass);
    found.map_or(&[], |(_, parts)| parts)
}

/// `isSysmlConnectionMetaclass`.
pub fn is_connection_metaclass(said: &str) -> bool {
    CONNECTIONS.iter().any(|(m, _)| *m == said)
}

/// The lines of the interconnection view and a junction's line to an end (`INTERCONNECTION_CONNECTIONS`).
const INTERCONNECTION_CONNECTIONS: &[&str] = &[
    "ConnectionUsage",
    "InterfaceUsage",
    "BindingConnectorAsUsage",
    "FlowUsage",
    "SuccessionFlowUsage",
    "EndFeatureMembership",
];

/// Whether a line is one of `INTERCONNECTION_CONNECTIONS`.
pub fn is_interconnection_connection(metaclass: Option<&str>) -> bool {
    metaclass.is_some_and(|m| INTERCONNECTION_CONNECTIONS.contains(&m))
}

/// `isInterconnectionLine`: the lines of the interconnection view, no junction's line to an end.
pub fn is_interconnection_line(metaclass: Option<&str>) -> bool {
    matches!(
        metaclass,
        Some(
            "ConnectionUsage"
                | "InterfaceUsage"
                | "BindingConnectorAsUsage"
                | "FlowUsage"
                | "SuccessionFlowUsage"
        )
    )
}

/// `isInterconnectionJunction`: the box of a connection of more than two ends.
pub fn is_junction(metaclass: Option<&str>) -> bool {
    matches!(metaclass, Some("ConnectionUsage" | "InterfaceUsage"))
}

/// `isSysmlControlNode`.
pub fn is_control_node(metaclass: Option<&str>) -> bool {
    matches!(
        metaclass,
        Some("StartNode" | "DoneNode" | "ForkNode" | "JoinNode" | "DecisionNode" | "MergeNode")
    )
}

/// `isSysmlAction`.
pub fn is_action(metaclass: Option<&str>) -> bool {
    matches!(
        metaclass,
        Some(
            "ActionDefinition"
                | "ActionUsage"
                | "PerformActionUsage"
                | "SendActionUsage"
                | "AcceptActionUsage"
        )
    )
}

/// `isSysmlState`.
pub fn is_state(metaclass: Option<&str>) -> bool {
    matches!(metaclass, Some("StateDefinition" | "StateUsage"))
}

/// The metaclass of a box's or a line's SysML data, as it is said.
pub fn metaclass(sysml: Option<&Value>) -> Option<&str> {
    sysml?.get("metaclass")?.as_str()
}

/// `isSysmlPin`: a parameter of an action drawn as a pin, stuck on its border as a port is.
pub fn is_pin(sysml: Option<&Value>) -> bool {
    matches!(metaclass(sysml), Some("ItemUsage" | "AttributeUsage"))
        && sysml.and_then(|s| s.get("isParameter")) == Some(&Value::Bool(true))
}

/// `sysmlShape`: a package a folder, a send a tag, an accept the shape with a notch.
pub fn shape(sysml: Option<&Value>) -> Option<&'static str> {
    match metaclass(sysml)? {
        "Package" => Some("folder"),
        "SendActionUsage" => Some("tag"),
        "AcceptActionUsage" => Some("odd"),
        _ => None,
    }
}

const fn size(width: f64, height: f64) -> Size {
    Size { width, height }
}

/// `sysmlNodeSize`: a junction's diamond, a control node's sign.
pub fn node_size(sysml: Option<&Value>) -> Option<Size> {
    match metaclass(sysml)? {
        "ConnectionUsage" | "InterfaceUsage" => Some(size(32.0, 32.0)),
        "StartNode" | "DoneNode" => Some(size(40.0, 40.0)),
        "ForkNode" | "JoinNode" => Some(size(160.0, 20.0)),
        "DecisionNode" | "MergeNode" => Some(size(60.0, 60.0)),
        _ => None,
    }
}

/// `sysmlNotationInside`: an action's view inside is an action flow, a state's a state
/// transition view, any other's the general view.
pub fn notation_inside(sysml: Option<&Value>) -> Option<&'static str> {
    let said = sysml?;
    let metaclass = said.get("metaclass").and_then(Value::as_str);
    Some(if is_action(metaclass) {
        "sysmlActionFlow"
    } else if is_state(metaclass) {
        "sysmlStateTransition"
    } else {
        "sysmlGeneral"
    })
}

// --- tidying

fn among<'v>(list: &[&str], value: Option<&'v Value>) -> Option<&'v str> {
    value
        .and_then(Value::as_str)
        .filter(|said| list.contains(said))
}

const DIRECTIONS: &[&str] = &["in", "out", "inout"];

fn yes(value: Option<&Value>) -> Option<Value> {
    (value == Some(&Value::Bool(true))).then_some(Value::Bool(true))
}

fn string(said: Option<String>) -> Option<Value> {
    said.map(Value::String)
}

/// `compact`: the fields without those absent and the empty lists, in the order given.
fn compact(fields: Vec<(&str, Option<Value>)>) -> Fields {
    let mut out = Fields::new();
    for (key, value) in fields {
        match value {
            None => {}
            Some(Value::Array(items)) if items.is_empty() => {}
            Some(value) => {
                out.insert(key.to_string(), value);
            }
        }
    }
    out
}

/// A line terminator to JavaScript's `.`, which it does not match.
fn ends_line(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

/// `/^<open>(.*)<close>$/.exec(said)?.[1]`: what stands between, when nothing between ends a line.
pub(crate) fn between(said: &str, open: char, close: char) -> Option<&str> {
    said.strip_prefix(open)
        .and_then(|rest| rest.strip_suffix(close))
        .filter(|inner| !inner.contains(ends_line))
}

/// `value.replace(/\r\n?/g, '\n').trim()`, none when empty: a doc, an objective, a member as written.
fn lines_kept(value: Option<&Value>) -> Option<String> {
    let said = value?.as_str()?;
    let lines = said.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = js::trim(&lines);
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

/// `tidyShortName`: without the `<` `>` and the quotes around it.
pub fn tidy_short_name(value: Option<&Value>) -> Option<String> {
    let trimmed = text(value)?;
    let bare = match between(&trimmed, '<', '>') {
        Some(inner) => js::trim(inner).to_string(),
        None => trimmed.clone(),
    };
    let unquoted = between(&bare, '\'', '\'').unwrap_or(&bare).to_string();
    text(Some(&Value::String(unquoted)))
}

/// `tidyType`: the type without the `~`s before it, and whether one stood there.
fn tidy_type(value: Option<&Value>) -> (Option<String>, bool) {
    let Some(trimmed) = text(value) else {
        return (None, false);
    };
    let conjugated = trimmed.starts_with('~');
    let rest = trimmed.trim_start_matches(|c: char| c == '~' || js::is_space(c));
    let typed = text(Some(&Value::String(rest.to_string())));
    let conjugated = conjugated && typed.is_some();
    (typed, conjugated)
}

/// `tidySysmlFeature`: a row of a compartment; none without a name.
pub fn tidy_feature(value: &Value, conjugable: bool) -> Option<Fields> {
    let value = value.as_object()?;
    let name = text(value.get("name"))?;
    let (typed, conjugated) = tidy_type(value.get("type"));
    let is_conjugated = if conjugable && typed.is_some() {
        yes(value.get("isConjugated")).or_else(|| conjugated.then_some(Value::Bool(true)))
    } else {
        None
    };
    Some(compact(vec![
        ("name", Some(Value::String(name))),
        ("shortName", string(tidy_short_name(value.get("shortName")))),
        ("type", string(typed)),
        (
            "multiplicity",
            string(tidy_multiplicity(value.get("multiplicity"))),
        ),
        (
            "direction",
            among(DIRECTIONS, value.get("direction")).map(Value::from),
        ),
        ("isConjugated", is_conjugated),
    ]))
}

fn features(value: Option<&Value>, conjugable: bool) -> Value {
    Value::Array(
        value
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|item| tidy_feature(item, conjugable).map(Value::Object))
            .collect(),
    )
}

/// `requirementRows`: stakeholders or concerns, each with its member as written where it says more.
fn requirement_rows(value: Option<&Value>) -> Value {
    Value::Array(
        value
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|item| {
                let mut feature = tidy_feature(item, false)?;
                let said = item.as_object().and_then(|o| lines_kept(o.get("written")));
                if let Some(said) = said {
                    feature.insert("written".into(), Value::String(said));
                }
                Some(Value::Object(feature))
            })
            .collect(),
    )
}

/// `tidySysmlExpression`: its lines kept, the braces around it taken off when they close as they open.
pub fn tidy_expression(value: Option<&Value>) -> Option<String> {
    let mut trimmed = lines_kept(value)?;
    if trimmed.len() >= 2 && trimmed.starts_with('{') && trimmed.ends_with('}') {
        let inner = &trimmed[1..trimmed.len() - 1];
        if balanced(inner) {
            trimmed = js::trim(inner).to_string();
        }
    }
    (!trimmed.is_empty()).then_some(trimmed)
}

fn balanced(text: &str) -> bool {
    let mut depth = 0i64;
    for c in text.chars() {
        if c == '{' {
            depth += 1;
        } else if c == '}' {
            depth -= 1;
            if depth < 0 {
                return false;
            }
        }
    }
    depth == 0
}

/// `tidySysmlConstraint`: none for one that says nothing.
pub(crate) fn tidy_constraint(value: &Value) -> Option<Value> {
    let value = value.as_object()?;
    let tidy = compact(vec![
        ("name", string(text(value.get("name")))),
        ("type", string(text(value.get("type")))),
        (
            "expression",
            string(tidy_expression(value.get("expression"))),
        ),
        ("written", string(lines_kept(value.get("written")))),
    ]);
    (!tidy.is_empty()).then_some(Value::Object(tidy))
}

fn constraints(value: Option<&Value>) -> Option<Value> {
    let rows: Vec<Value> = value?
        .as_array()?
        .iter()
        .filter_map(tidy_constraint)
        .collect();
    (!rows.is_empty()).then_some(Value::Array(rows))
}

/// `tidySysmlFrames`: each a name on one line, or a frame as written.
fn frames(value: Option<&Value>) -> Option<Value> {
    let rows: Vec<Value> = value?
        .as_array()?
        .iter()
        .filter_map(|row| match row.as_object() {
            None => text(Some(row)).map(Value::String),
            Some(o) => {
                let name = text(o.get("name"))?;
                Some(match lines_kept(o.get("written")) {
                    None => Value::String(name),
                    Some(said) => {
                        let mut frame = Fields::new();
                        frame.insert("name".into(), Value::String(name));
                        frame.insert("written".into(), Value::String(said));
                        Value::Object(frame)
                    }
                })
            }
        })
        .collect();
    (!rows.is_empty()).then_some(Value::Array(rows))
}

/// `tidyOrigin`: whole, or none when it is not well formed (`originProblem`).
fn tidy_origin(value: Option<&Value>) -> Option<Value> {
    let origin = value?.as_object()?;
    let source = origin.get("source").and_then(Value::as_str)?;
    if js::trim(source).is_empty() || source.contains(['\r', '\n']) {
        return None;
    }
    let path = origin.get("path")?.as_array()?;
    if path.is_empty() {
        return None;
    }
    let mut indexes = Vec::with_capacity(path.len());
    for index in path {
        let n = index.as_f64()?;
        if n.fract() != 0.0 || n < 0.0 || !n.is_finite() {
            return None;
        }
        indexes.push(match index.as_u64() {
            Some(whole) => Value::from(whole),
            // Written as JavaScript writes an integer that came as a float.
            None => Value::from(n as u64),
        });
    }
    let qualified = match origin.get("qualifiedName") {
        None => None,
        Some(Value::String(name)) if !name.is_empty() => Some(Value::String(name.clone())),
        Some(_) => return None,
    };
    let mut out = Fields::new();
    out.insert("source".into(), Value::String(source.to_string()));
    out.insert("path".into(), Value::Array(indexes));
    if let Some(qualified) = qualified {
        out.insert("qualifiedName".into(), qualified);
    }
    Some(Value::Object(out))
}

/// `keptTexts`: every text that says something, as it is.
fn kept_texts(value: Option<&Value>) -> Option<Value> {
    let items = value?.as_array()?;
    Some(Value::Array(
        items
            .iter()
            .filter(|t| t.as_str().is_some_and(|s| !js::trim(s).is_empty()))
            .cloned()
            .collect(),
    ))
}

/// `tidyLineFlows`: the flows and messages a line carries; none when none.
fn tidy_line_flows(value: Option<&Value>) -> Option<Vec<Fields>> {
    let items = value?.as_array()?;
    let flows: Vec<Fields> = items
        .iter()
        .filter_map(|flow| {
            let flow = flow.as_object()?;
            let kind = among(&["flow", "message"], flow.get("kind"))?;
            let said = flow
                .get("text")
                .and_then(Value::as_str)
                .filter(|t| !js::trim(t).is_empty());
            Some(compact(vec![
                ("kind", Some(Value::from(kind))),
                ("name", string(text(flow.get("name")))),
                ("type", string(text(flow.get("type")))),
                ("item", string(text(flow.get("item")))),
                ("isReversed", yes(flow.get("isReversed"))),
                ("text", said.map(Value::from)),
            ]))
        })
        .collect();
    (!flows.is_empty()).then_some(flows)
}

/// `tidyJunctionFlows`: the flows a junction carries between two ends it names; none when none.
fn tidy_junction_flows(value: Option<&Value>) -> Option<Value> {
    let items = value?.as_array()?;
    let flows: Vec<Value> = items
        .iter()
        .filter_map(|flow| {
            let given = flow.as_object()?;
            if given.get("kind").is_some_and(|k| k != "flow") {
                return None;
            }
            let from = given.get("from").and_then(Value::as_str)?;
            let to = given.get("to").and_then(Value::as_str)?;
            let (from, to) = (js::trim(from), js::trim(to));
            if from.is_empty() || to.is_empty() {
                return None;
            }
            let mut as_flow = given.clone();
            as_flow.insert("kind".into(), Value::from("flow"));
            let line = tidy_line_flows(Some(&Value::Array(vec![Value::Object(as_flow)])))?
                .into_iter()
                .next()?;
            let mut out = Fields::new();
            out.insert("kind".into(), Value::from("flow"));
            for (key, value) in line {
                if key != "kind" && key != "isReversed" {
                    out.insert(key, value);
                }
            }
            out.insert("from".into(), Value::from(from));
            out.insert("to".into(), Value::from(to));
            Some(Value::Object(out))
        })
        .collect();
    (!flows.is_empty()).then_some(Value::Array(flows))
}

/// `tidySysmlElement`: the `sysml` data of a box as the model keeps it; none for what has no
/// metaclass of ours.
pub fn tidy_element(value: Option<&Value>) -> Option<Value> {
    let value = value?.as_object()?;
    let metaclass = value
        .get("metaclass")
        .and_then(Value::as_str)
        .filter(|m| is_metaclass(m))?;
    let has = |part: &str| element_has(metaclass, part);
    let (typed, conjugated) = if has("type") {
        tidy_type(value.get("type"))
    } else {
        (None, false)
    };
    let is_conjugated = if has("isConjugated") && typed.is_some() {
        yes(value.get("isConjugated")).or_else(|| conjugated.then_some(Value::Bool(true)))
    } else {
        None
    };
    let when = |part: &str, made: Option<Value>| made.filter(|_| has(part));
    let text_of = |part: &str| when(part, string(text(value.get(part))));
    let mut fields: Vec<(&str, Option<Value>)> = vec![
        ("metaclass", Some(Value::from(metaclass))),
        (
            "isAbstract",
            when("isAbstract", yes(value.get("isAbstract"))),
        ),
        (
            "shortName",
            when("shortName", string(tidy_short_name(value.get("shortName")))),
        ),
        ("type", string(typed)),
        (
            "multiplicity",
            when(
                "multiplicity",
                string(tidy_multiplicity(value.get("multiplicity"))),
            ),
        ),
        (
            "direction",
            when(
                "direction",
                among(DIRECTIONS, value.get("direction")).map(Value::from),
            ),
        ),
        ("isConjugated", is_conjugated),
        ("doc", when("doc", string(lines_kept(value.get("doc"))))),
        (
            "attributes",
            when("attributes", Some(features(value.get("attributes"), false))),
        ),
        (
            "ports",
            when("ports", Some(features(value.get("ports"), true))),
        ),
        (
            "parameters",
            when("parameters", Some(features(value.get("parameters"), false))),
        ),
        (
            "isParallel",
            when("isParallel", yes(value.get("isParallel"))),
        ),
        (
            "isParameter",
            when("isParameter", yes(value.get("isParameter"))),
        ),
    ];
    for part in [
        "entry", "do", "exit", "payload", "via", "receiver", "performs",
    ] {
        fields.push((part, text_of(part)));
    }
    fields.extend([
        ("origin", when("origin", tidy_origin(value.get("origin")))),
        (
            "unmapped",
            when("unmapped", kept_texts(value.get("unmapped"))),
        ),
        ("inherited", text_of("inherited")),
        (
            "subject",
            when(
                "subject",
                value
                    .get("subject")
                    .and_then(|s| tidy_feature(s, false))
                    .map(Value::Object),
            ),
        ),
        (
            "require",
            when("require", constraints(value.get("require"))),
        ),
        ("assume", when("assume", constraints(value.get("assume")))),
        (
            "expression",
            when(
                "expression",
                string(tidy_expression(value.get("expression"))),
            ),
        ),
        (
            "stakeholders",
            when(
                "stakeholders",
                Some(requirement_rows(value.get("stakeholders"))),
            ),
        ),
        (
            "concerns",
            when("concerns", Some(requirement_rows(value.get("concerns")))),
        ),
        ("frames", when("frames", frames(value.get("frames")))),
        (
            "objective",
            when("objective", string(lines_kept(value.get("objective")))),
        ),
        (
            "flows",
            when("flows", tidy_junction_flows(value.get("flows"))),
        ),
    ]);

    Some(Value::Object(compact(fields)))
}

/// `keptSysmlSource`: a box's data after an edit keeps its origin and kept text from before
/// when the edit says nothing of those.
pub fn kept_source(next: Option<Value>, before: Option<&Value>) -> Option<Value> {
    let (Some(next), Some(before)) = (next.as_ref(), before) else {
        return next;
    };
    if next.get("origin").is_some() || next.get("unmapped").is_some() {
        return Some(next.clone());
    }
    let mut merged = next.as_object().cloned().unwrap_or_default();
    // `{ ...next, origin: before.origin, unmapped: before.unmapped }`: an absent one stays absent.
    for key in ["origin", "unmapped"] {
        if let Some(kept) = before.get(key) {
            merged.insert(key.into(), kept.clone());
        }
    }
    tidy_element(Some(&Value::Object(merged)))
}

/// The one-line parts of an interconnection line or an allocation, as `tidyInterconnectionParts`
/// and `tidyAllocationParts` keep them.
fn one_line_part(value: Option<&Value>) -> Option<String> {
    text(value)
}

/// `tidySysmlConnection`: the `sysml` data of a line as the model keeps it; none for what has no
/// metaclass of ours.
pub fn tidy_connection(value: Option<&Value>) -> Option<Value> {
    let value = value?.as_object()?;
    let said = value.get("metaclass").and_then(Value::as_str)?;
    let (metaclass, _) = CONNECTIONS.iter().find(|(m, _)| *m == said)?;
    let mut out = Fields::new();
    out.insert("metaclass".into(), Value::from(*metaclass));
    // `tidyInterconnectionParts`.
    if INTERCONNECTION_CONNECTIONS.contains(metaclass) {
        let (_, parts) = CONNECTIONS.iter().find(|(m, _)| m == metaclass)?;
        for part in parts.iter() {
            if *part == "flows" {
                if let Some(flows) = tidy_line_flows(value.get("flows")) {
                    out.insert(
                        "flows".into(),
                        Value::Array(flows.into_iter().map(Value::Object).collect()),
                    );
                }
                continue;
            }
            let Some(mut trimmed) = value.get(*part).and_then(Value::as_str).map(|given| {
                let joined = one_line(given);
                js::trim(&joined).to_string()
            }) else {
                continue;
            };
            if *part == "multiplicity" {
                let bare = between(&trimmed, '[', ']').unwrap_or(&trimmed);
                trimmed = dots_closed(js::trim(bare));
            }
            if !trimmed.is_empty() {
                out.insert((*part).into(), Value::String(trimmed));
            }
        }
    }
    // `tidySysmlBehaviourLine`.
    let line_parts: &[&str] = match *metaclass {
        "Succession" => &["guard"],
        "Transition" => &["trigger", "guard", "effect"],
        _ => &[],
    };
    let has = |part: &str| line_parts.contains(&part);
    if has("trigger")
        && let Some(trigger) = one_line_part(value.get("trigger"))
    {
        out.insert("trigger".into(), Value::String(trigger));
    }
    if has("guard")
        && let Some(guard) = one_line_part(value.get("guard"))
    {
        // `/^\[(.*)\]$/s`: the dot takes a line end too.
        let inner = guard
            .strip_prefix('[')
            .and_then(|rest| rest.strip_suffix(']'))
            .unwrap_or(&guard);
        if let Some(bare) = text(Some(&Value::String(inner.to_string()))) {
            out.insert("guard".into(), Value::String(bare));
        }
    }
    if has("effect")
        && let Some(effect) = one_line_part(value.get("effect"))
    {
        let rest = effect.strip_prefix('/').unwrap_or(&effect);
        if let Some(done) = text(Some(&Value::String(rest.to_string()))) {
            out.insert("effect".into(), Value::String(done));
        }
    }
    // `tidyAllocationParts`.
    let allocation: &[&str] = match *metaclass {
        "AllocationUsage" => &["sourceChain", "targetChain", "type"],
        "AllocationDefinition" => &["sourceEnd", "targetEnd"],
        _ => &[],
    };
    for part in allocation {
        if let Some(said) = value.get(*part).and_then(Value::as_str) {
            let joined = one_line(said);
            let trimmed = js::trim(&joined);
            if !trimmed.is_empty() {
                out.insert((*part).into(), Value::from(trimmed));
            }
        }
    }
    // `tidyRequirementLineParts`.
    if matches!(*metaclass, "Require" | "Assume")
        && let Some(said) = value.get("multiplicity").and_then(Value::as_str)
    {
        let spaced = spaces_one(said);
        let trimmed = js::trim(&spaced);
        let bare = match trimmed
            .strip_prefix('[')
            .and_then(|rest| rest.strip_suffix(']'))
        {
            Some(inner) => js::trim(inner),
            None => trimmed,
        };
        if !bare.is_empty() {
            out.insert("multiplicity".into(), Value::from(bare));
        }
    }
    Some(Value::Object(out))
}

/// `value.replace(/\s*[\r\n]+\s*/g, ' ')`.
fn one_line(said: &str) -> String {
    let mut out = String::with_capacity(said.len());
    let mut run = String::new();
    let flush = |run: &mut String, out: &mut String| {
        if run.contains(['\r', '\n']) {
            out.push(' ');
        } else {
            out.push_str(run);
        }
        run.clear();
    };
    for c in said.chars() {
        if js::is_space(c) {
            run.push(c);
        } else {
            flush(&mut run, &mut out);
            out.push(c);
        }
    }
    flush(&mut run, &mut out);
    out
}

/// `value.replace(/\s+/g, ' ')`.
fn spaces_one(said: &str) -> String {
    let mut out = String::with_capacity(said.len());
    let mut space = false;
    for c in said.chars() {
        if js::is_space(c) {
            if !space {
                out.push(' ');
            }
            space = true;
        } else {
            out.push(c);
            space = false;
        }
    }
    out
}

/// `replace(/\s*\.\.\s*/g, '..')`.
pub(crate) fn dots_closed(said: &str) -> String {
    let chars: Vec<char> = said.chars().collect();
    let mut out = String::with_capacity(said.len());
    let mut at = 0;
    while at < chars.len() {
        let mut end = at;
        while end < chars.len() && js::is_space(chars[end]) {
            end += 1;
        }
        if end + 1 < chars.len() && chars[end] == '.' && chars[end + 1] == '.' {
            end += 2;
            while end < chars.len() && js::is_space(chars[end]) {
                end += 1;
            }
            out.push_str("..");
            at = end;
        } else {
            out.push(chars[at]);
            at += 1;
        }
    }
    out
}

/// `sysmlLineLabel`: `trigger [guard] / effect`; none when it says nothing, or is no line of behaviour.
pub fn line_label(sysml: Option<&Value>) -> Option<String> {
    let said = sysml?;
    if !matches!(metaclass(Some(said)), Some("Succession" | "Transition")) {
        return None;
    }
    let part = |key: &str| said.get(key).and_then(Value::as_str);
    let words: Vec<String> = [
        part("trigger").map(str::to_string),
        part("guard").map(|g| format!("[{g}]")),
        part("effect").map(|e| format!("/ {e}")),
    ]
    .into_iter()
    .flatten()
    .collect();
    let said = words.join(" ");
    (!said.is_empty()).then_some(said)
}

/// `isSysmlBehaviourLine`.
pub fn is_behaviour_line(metaclass: Option<&str>) -> bool {
    matches!(metaclass, Some("Succession" | "Transition"))
}
