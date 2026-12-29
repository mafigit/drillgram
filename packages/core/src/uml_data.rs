//! UML data as the model keeps it (`uml/model.ts`): what a form, an agent or an event gives, tidied.
//! Texts are trimmed, an empty one is nothing, a flag is `true` or absent, an empty list is absent,
//! a row without a name is none; what has no metaclass of ours is no UML data at all. Built as JSON
//! with its keys in the order the model writes them, since the model compares UML data as JSON
//! text (`sameUml`).

use std::collections::BTreeMap;

use serde_json::{Map, Value};

use crate::js;

type Fields = Map<String, Value>;

/// The metaclasses a box can have (`UML_METACLASSES`).
pub const UML_METACLASSES: &[&str] = &[
    // The classifiers: a class diagram's, a use case diagram's, a component, an artifact, a profile's.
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
    // A state machine's vertices (J105).
    "State",
    "FinalState",
    "Pseudostate",
    // An activity's nodes (J106).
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
    // A composite structure's (J109).
    "Port",
    "Property",
    // A deployment diagram's, a package diagram's, an object diagram's (J110), a profile (J111).
    "Node",
    "ExecutionEnvironment",
    "Package",
    "InstanceSpecification",
    "Profile",
    // An interaction overview's nodes (J116), a constraint (UML 10/15).
    "InteractionUse",
    "Interaction",
    "Constraint",
];

/// The metaclasses a connection can have, each with the parts it keeps (`CONNECTION_PARTS`).
const CONNECTION_PARTS: &[(&str, &[&str])] = &[
    ("Association", &["source", "target"]),
    ("Generalization", &["source", "target"]),
    ("Realization", &["source", "target"]),
    ("Dependency", &["source", "target"]),
    ("Include", &["source", "target"]),
    ("Extend", &["source", "target", "extensionPoint"]),
    ("Transition", &["trigger", "guard", "effect"]),
    ("ControlFlow", &["guard", "interrupting"]),
    ("ObjectFlow", &["guard", "interrupting"]),
    ("Connector", &["source", "target", "kind"]),
    ("Manifestation", &[]),
    ("Deployment", &[]),
    ("CommunicationPath", &["source", "target"]),
    ("PackageImport", &["visibility"]),
    ("PackageMerge", &[]),
    ("Link", &["source", "target", "association"]),
    ("Extension", &[]),
    ("ProfileApplication", &[]),
];

/// The parts of a box's data only some metaclasses have (`ELEMENT_PARTS`).
pub(crate) fn element_parts(metaclass: &str) -> &'static [&'static str] {
    match metaclass {
        "Pseudostate" => &["kind"],
        "Class" | "Component" => &["provided", "required"],
        "Port" => &["type", "multiplicity", "provided", "required"],
        "Property" => &["type", "multiplicity"],
        "InstanceSpecification" => &["classifier", "slots"],
        "Profile" => &["applied"],
        "InteractionUse" | "Interaction" => &["interaction"],
        "Constraint" => &["specification", "connection"],
        _ => &[],
    }
}

pub(crate) fn element_has(metaclass: &str, part: &str) -> bool {
    element_parts(metaclass).contains(&part)
}

/// The parts a connection of this metaclass has; none for one that is no metaclass of a connection.
#[cfg(feature = "full")]
pub(crate) fn connection_parts(metaclass: &str) -> Option<&'static [&'static str]> {
    let found = CONNECTION_PARTS.iter().find(|(m, _)| *m == metaclass)?;
    Some(found.1)
}

/// `UML_CONNECTION_METACLASSES`: the metaclasses a connection can have.
pub(crate) fn is_connection_metaclass(metaclass: &str) -> bool {
    CONNECTION_PARTS.iter().any(|(m, _)| *m == metaclass)
}

pub const PSEUDOSTATE_KINDS: &[&str] = &[
    "initial",
    "choice",
    "fork",
    "join",
    "shallowHistory",
    "deepHistory",
    "entryPoint",
    "exitPoint",
    "terminate",
];
const VISIBILITIES: &[&str] = &["public", "private", "protected", "package"];
const DIRECTIONS: &[&str] = &["in", "out", "inout"];
const AGGREGATIONS: &[&str] = &["shared", "composite"];
const CONNECTOR_KINDS: &[&str] = &["assembly", "delegation"];

fn among<'v>(list: &[&str], value: Option<&'v Value>) -> Option<&'v str> {
    value
        .and_then(Value::as_str)
        .filter(|said| list.contains(said))
}

/// The JavaScript object these entries make: keys that are array indices first, in the order of
/// their numbers, then the others in the order they were set, a key set twice where it was first.
pub fn js_object(entries: impl IntoIterator<Item = (String, Value)>) -> Fields {
    let mut indices: BTreeMap<u32, (String, Value)> = BTreeMap::new();
    let mut named = Fields::new();
    for (key, value) in entries {
        match array_index(&key) {
            Some(n) => {
                indices.insert(n, (key, value));
            }
            None => {
                named.insert(key, value);
            }
        }
    }
    let mut out = Fields::new();
    out.extend(indices.into_values());
    out.extend(named);
    out
}

/// A key that is an array index to JavaScript: a number from 0 to 2³² − 2 written as it prints.
pub(crate) fn array_index(key: &str) -> Option<u32> {
    let n: u32 = key.parse().ok()?;
    (n < u32::MAX && n.to_string() == key).then_some(n)
}

/// `text`: a string with each run of white space that holds a line break made one space, trimmed;
/// none when nothing is left or it is no string.
pub fn text(value: Option<&Value>) -> Option<String> {
    let said = value?.as_str()?;
    let joined = one_line(said);
    let trimmed = js::trim(&joined);
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

/// `value.replace(/\s*[\r\n]+\s*/g, ' ')`: a run of white space with a line break in it, one space.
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

/// `yes`: `true` only for `true`.
fn yes(value: Option<&Value>) -> Option<Value> {
    (value == Some(&Value::Bool(true))).then_some(Value::Bool(true))
}

/// `list`: each item of an array kept as `each` makes it, none for what is no array.
fn list(value: Option<&Value>, each: impl Fn(&Value) -> Option<Value>) -> Vec<Value> {
    value
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(each).collect())
        .unwrap_or_default()
}

/// The items once each, the first of each kept (`[...new Set(...)]` of strings).
fn once(items: Vec<Value>) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    for item in items {
        if !out.contains(&item) {
            out.push(item);
        }
    }
    out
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

fn string(said: Option<String>) -> Option<Value> {
    said.map(Value::String)
}

/// A line terminator to JavaScript's `.`, which it does not match.
fn ends_line(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

/// `tidyMultiplicity`: trimmed, without brackets around it or spaces around the `..`.
pub fn tidy_multiplicity(value: Option<&Value>) -> Option<String> {
    let trimmed = text(value)?;
    // `/^\[(.*)\]$/`: `.` takes no line terminator.
    let bare = match trimmed
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
    {
        Some(inner) if !inner.contains(ends_line) => js::trim(inner).to_string(),
        _ => trimmed,
    };
    if bare.is_empty() {
        return None;
    }
    Some(dots_closed(&bare))
}

/// `replace(/\s*\.\.\s*/g, '..')`.
fn dots_closed(said: &str) -> String {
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

pub fn tidy_attribute(value: &Value) -> Option<Value> {
    let value = value.as_object()?;
    let name = text(value.get("name"))?;
    Some(Value::Object(compact(vec![
        ("name", Some(Value::String(name))),
        ("type", string(text(value.get("type")))),
        (
            "visibility",
            among(VISIBILITIES, value.get("visibility")).map(Value::from),
        ),
        (
            "multiplicity",
            string(tidy_multiplicity(value.get("multiplicity"))),
        ),
        ("defaultValue", string(text(value.get("defaultValue")))),
        ("isStatic", yes(value.get("isStatic"))),
        ("isReadOnly", yes(value.get("isReadOnly"))),
        ("isDerived", yes(value.get("isDerived"))),
    ])))
}

pub fn tidy_parameter(value: &Value) -> Option<Value> {
    let value = value.as_object()?;
    let name = text(value.get("name"))?;
    Some(Value::Object(compact(vec![
        ("name", Some(Value::String(name))),
        ("type", string(text(value.get("type")))),
        (
            "direction",
            among(DIRECTIONS, value.get("direction")).map(Value::from),
        ),
        (
            "multiplicity",
            string(tidy_multiplicity(value.get("multiplicity"))),
        ),
        ("defaultValue", string(text(value.get("defaultValue")))),
    ])))
}

pub fn tidy_operation(value: &Value) -> Option<Value> {
    let value = value.as_object()?;
    let name = text(value.get("name"))?;
    Some(Value::Object(compact(vec![
        ("name", Some(Value::String(name))),
        (
            "parameters",
            Some(Value::Array(list(value.get("parameters"), tidy_parameter))),
        ),
        ("returnType", string(text(value.get("returnType")))),
        (
            "visibility",
            among(VISIBILITIES, value.get("visibility")).map(Value::from),
        ),
        ("isStatic", yes(value.get("isStatic"))),
        ("isAbstract", yes(value.get("isAbstract"))),
        ("isQuery", yes(value.get("isQuery"))),
    ])))
}

/// `stereotypeName`: trimmed, without the guillemets (or `<<`, `>>`) around it.
pub fn stereotype_name(value: &Value) -> Option<String> {
    let Some(said) = value.as_str() else {
        return text(Some(value));
    };
    let trimmed = js::trim(said);
    let inner = trimmed
        .strip_prefix('«')
        .or_else(|| trimmed.strip_prefix("<<"))
        .and_then(|rest| rest.strip_suffix('»').or_else(|| rest.strip_suffix(">>")));
    // `/^(«|<<)\s*(.*?)\s*(»|>>)$/`: what stands between, trimmed, on one line.
    let name = match inner {
        Some(inner) if !js::trim(inner).contains(ends_line) => js::trim(inner),
        _ => trimmed,
    };
    text(Some(&Value::String(name.to_string())))
}

/// `tidyTaggedValues`: of the stereotypes a box has only, in their order, each value trimmed, an
/// empty one none; none when none is left.
pub fn tidy_tagged_values(value: Option<&Value>, stereotypes: &[Value]) -> Option<Value> {
    let given_in = value?.as_object()?;
    // `given`: a Map, by the stereotype's name, the values of one named twice merged.
    let mut given: Vec<(String, Fields)> = Vec::new();
    for (stereotype, values) in given_in {
        let (Some(name), Some(values)) = (
            stereotype_name(&Value::String(stereotype.clone())),
            values.as_object(),
        ) else {
            continue;
        };
        match given.iter_mut().find(|(n, _)| *n == name) {
            Some((_, was)) => {
                let merged = js_object(
                    was.iter()
                        .chain(values.iter())
                        .map(|(k, v)| (k.clone(), v.clone())),
                );
                *was = merged;
            }
            None => given.push((name, values.clone())),
        }
    }
    let mut kept: Vec<(String, Value)> = Vec::new();
    for stereotype in stereotypes.iter().filter_map(Value::as_str) {
        let Some((_, values)) = given.iter().find(|(n, _)| n == stereotype) else {
            continue;
        };
        let values: Vec<(String, Value)> = values
            .iter()
            .filter_map(|(tag, said)| {
                let name = text(Some(&Value::String(tag.clone())))?;
                let written = text(Some(said))?;
                Some((name, Value::String(written)))
            })
            .collect();
        if !values.is_empty() {
            kept.push((stereotype.to_string(), Value::Object(js_object(values))));
        }
    }
    (!kept.is_empty()).then(|| Value::Object(js_object(kept)))
}

/// `tidySlot`: trimmed, a value only when one is said; none without a feature.
pub fn tidy_slot(value: &Value) -> Option<Value> {
    let value = value.as_object()?;
    let feature = text(value.get("feature"))?;
    let mut out = Fields::new();
    out.insert("feature".into(), Value::String(feature));
    if let Some(given) = text(value.get("value")) {
        out.insert("value".into(), Value::String(given));
    }
    Some(Value::Object(out))
}

/// `tidySpecification`: trimmed, its lines kept, `\r\n` and `\r` made `\n`; none when it says nothing.
pub fn tidy_specification(value: Option<&Value>) -> Option<String> {
    let said = value?.as_str()?;
    let lines = said.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = js::trim(&lines);
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}

/// `tidyConnection`: the connection a constraint constrains (#42), an id; none for what is none.
pub fn tidy_connection(value: Option<&Value>) -> Option<String> {
    let said = js::trim(value?.as_str()?);
    (!said.is_empty()
        && said
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-')))
    .then(|| said.to_string())
}

/// `INTERACTION_ID`: an interaction's id.
fn is_interaction_id(said: &str) -> bool {
    !said.is_empty()
        && said
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
}

/// `tidyUmlElement`: the `uml` data of a box as the model keeps it; none for what has no metaclass
/// of ours.
pub fn tidy_uml_element(value: Option<&Value>) -> Option<Value> {
    let value = value?.as_object()?;
    let metaclass = among(UML_METACLASSES, value.get("metaclass"))?;
    let kind = among(PSEUDOSTATE_KINDS, value.get("kind"));
    // A pseudostate is nothing without its kind; nothing else has one.
    if metaclass == "Pseudostate" && kind.is_none() {
        return None;
    }
    let stereotypes = once(list(value.get("stereotypes"), |s| {
        stereotype_name(s).map(Value::String)
    }));
    let has = |part: &str| element_has(metaclass, part);
    let names = |given: Option<&Value>| {
        Value::Array(once(list(given, |n| text(Some(n)).map(Value::String))))
    };
    let tagged = tidy_tagged_values(value.get("taggedValues"), &stereotypes);
    let interaction = value
        .get("interaction")
        .and_then(Value::as_str)
        .map(js::trim)
        .filter(|id| has("interaction") && is_interaction_id(id))
        .map(Value::from);
    Some(Value::Object(compact(vec![
        ("metaclass", Some(Value::from(metaclass))),
        ("kind", kind.filter(|_| has("kind")).map(Value::from)),
        (
            "visibility",
            among(VISIBILITIES, value.get("visibility")).map(Value::from),
        ),
        ("isAbstract", yes(value.get("isAbstract"))),
        ("stereotypes", Some(Value::Array(stereotypes))),
        (
            "attributes",
            Some(Value::Array(list(value.get("attributes"), tidy_attribute))),
        ),
        (
            "operations",
            Some(Value::Array(list(value.get("operations"), tidy_operation))),
        ),
        (
            "literals",
            Some(Value::Array(list(value.get("literals"), |l| {
                text(Some(l)).map(Value::String)
            }))),
        ),
        (
            "classifier",
            string(text(value.get("classifier"))).filter(|_| has("classifier")),
        ),
        (
            "slots",
            has("slots").then(|| Value::Array(list(value.get("slots"), tidy_slot))),
        ),
        ("taggedValues", tagged),
        (
            "applied",
            yes(value.get("applied")).filter(|_| has("applied")),
        ),
        (
            "type",
            string(text(value.get("type"))).filter(|_| has("type")),
        ),
        (
            "multiplicity",
            string(tidy_multiplicity(value.get("multiplicity"))).filter(|_| has("multiplicity")),
        ),
        (
            "provided",
            has("provided").then(|| names(value.get("provided"))),
        ),
        (
            "required",
            has("required").then(|| names(value.get("required"))),
        ),
        ("interaction", interaction),
        (
            "specification",
            string(tidy_specification(value.get("specification"))).filter(|_| has("specification")),
        ),
        (
            "connection",
            string(tidy_connection(value.get("connection"))).filter(|_| has("connection")),
        ),
    ])))
}

fn tidy_end(value: Option<&Value>) -> Option<Value> {
    let value = value?.as_object()?;
    let end = compact(vec![
        (
            "multiplicity",
            string(tidy_multiplicity(value.get("multiplicity"))),
        ),
        ("role", string(text(value.get("role")))),
        (
            "navigable",
            value.get("navigable").filter(|n| n.is_boolean()).cloned(),
        ),
        (
            "aggregation",
            among(AGGREGATIONS, value.get("aggregation")).map(Value::from),
        ),
    ]);
    (!end.is_empty()).then_some(Value::Object(end))
}

/// `tidyGuard`: trimmed, without the brackets UML draws around it.
pub fn tidy_guard(value: Option<&Value>) -> Option<String> {
    let trimmed = text(value)?;
    let inner = trimmed
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .filter(|inner| !inner.contains(ends_line));
    match inner {
        Some(inner) => text(Some(&Value::String(inner.to_string()))),
        None => text(Some(&Value::String(trimmed))),
    }
}

/// `tidyEffect`: trimmed, without the slash UML writes before it.
pub fn tidy_effect(value: Option<&Value>) -> Option<String> {
    let trimmed = text(value)?;
    let inner = trimmed
        .strip_prefix('/')
        .filter(|inner| !inner.contains(ends_line));
    match inner {
        Some(inner) => text(Some(&Value::String(inner.to_string()))),
        None => text(Some(&Value::String(trimmed))),
    }
}

/// `tidyUmlConnection`: the `uml` data of a connection as the model keeps it; none for what has no
/// metaclass of ours.
pub fn tidy_uml_connection(value: Option<&Value>) -> Option<Value> {
    let value = value?.as_object()?;
    let said = value.get("metaclass").and_then(Value::as_str)?;
    let (metaclass, parts) = CONNECTION_PARTS.iter().find(|(m, _)| *m == said)?;
    let has = |part: &str| parts.contains(&part);
    Some(Value::Object(compact(vec![
        ("metaclass", Some(Value::from(*metaclass))),
        (
            "source",
            tidy_end(value.get("source")).filter(|_| has("source")),
        ),
        (
            "target",
            tidy_end(value.get("target")).filter(|_| has("target")),
        ),
        (
            "extensionPoint",
            string(text(value.get("extensionPoint"))).filter(|_| has("extensionPoint")),
        ),
        (
            "trigger",
            string(text(value.get("trigger"))).filter(|_| has("trigger")),
        ),
        (
            "guard",
            string(tidy_guard(value.get("guard"))).filter(|_| has("guard")),
        ),
        (
            "effect",
            string(tidy_effect(value.get("effect"))).filter(|_| has("effect")),
        ),
        (
            "interrupting",
            yes(value.get("interrupting")).filter(|_| has("interrupting")),
        ),
        // Public is what an import is without saying (J110).
        (
            "visibility",
            (has("visibility")
                && value.get("visibility").and_then(Value::as_str) == Some("private"))
            .then(|| Value::from("private")),
        ),
        (
            "association",
            string(text(value.get("association"))).filter(|_| has("association")),
        ),
        (
            "kind",
            among(CONNECTOR_KINDS, value.get("kind"))
                .filter(|_| has("kind"))
                .map(Value::from),
        ),
    ])))
}

/// `sameUml`: whether two pieces of UML data say the same, as JSON text.
pub fn same_uml(a: Option<&Value>, b: Option<&Value>) -> bool {
    let text =
        |v: Option<&Value>| serde_json::to_string(v.unwrap_or(&Value::Null)).unwrap_or_default();
    text(a) == text(b)
}

/// `transitionLabel`: what a transition's line says, `trigger [guard] / effect`; none for nothing.
pub fn transition_label(uml: Option<&Value>) -> Option<String> {
    let part = |key: &str| uml.and_then(|u| u.get(key)).and_then(Value::as_str);
    let said: Vec<String> = [
        part("trigger").map(str::to_string),
        part("guard").map(|g| format!("[{g}]")),
        part("effect").map(|e| format!("/ {e}")),
    ]
    .into_iter()
    .flatten()
    .collect();
    let said = said.join(" ");
    (!said.is_empty()).then_some(said)
}
