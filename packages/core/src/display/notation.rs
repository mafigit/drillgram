//! What a card says in words, as apps/web and the model write it for the canvas and the picture:
//! its type line (`cardType`, scene/kinds.ts), a code element's badge (`codeBadge`,
//! canvas/codeLanguages.ts), UML's keywords, features, slots and tagged values (canvas/umlForm.ts,
//! uml/members.ts, uml/instance.ts), SysML's compartments, subjects and junctions
//! (sysml/features.ts, sysml/requirements.ts, sysml/cases.ts, sysml/interconnection.ts).

use serde_json::Value;

use crate::js::{is_space, trim, value_string};
use crate::scene::cards::{CardData, code_of};

use super::signs::truthy;

fn text<'v>(value: &'v Value, key: &str) -> Option<&'v str> {
    value.get(key).and_then(Value::as_str)
}

/// `${value}` of a field: as a template literal writes it, `undefined` for one not there.
fn template(value: Option<&Value>) -> String {
    match value {
        None => "undefined".into(),
        Some(Value::Null) => "null".into(),
        Some(said) => value_string(said),
    }
}

fn list(value: Option<&Value>) -> &[Value] {
    value.and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

/// `cardType`: the last line of a card: the kind, "external" for what is not ours, and the
/// technology where there is one ("Container: Vue"); nothing for a plain box.
pub(crate) fn card_type(card: &CardData) -> String {
    type_said(&card.kind, card.external, card.technology.as_deref())
}

/// `cardType` of what it reads of a card.
pub(crate) fn type_said(kind: &str, external: bool, technology: Option<&str>) -> String {
    if kind == "box" {
        return String::new();
    }
    if kind == "code" {
        return technology.unwrap_or("Code").into();
    }
    let named = match kind {
        "person" => "person",
        "softwareSystem" => "system",
        "container" => "container",
        "component" => "component",
        "infrastructureNode" => "infrastructure node",
        "deploymentNode" => "deployment node",
        _ => "undefined",
    };
    let said = if external {
        format!("external {named}")
    } else if kind == "softwareSystem" {
        "software system".into()
    } else {
        named.into()
    };
    // `kind.charAt(0).toUpperCase() + kind.slice(1)`: the words are ASCII.
    let said = format!("{}{}", said[..1].to_uppercase(), &said[1..]);
    match technology {
        Some(technology) if !technology.is_empty() => format!("{said}: {technology}"),
        _ => said,
    }
}

/// `codeBadge`: the letter in the badge of a code element's card: what the code is, in one letter.
pub(crate) fn code_badge(technology: Option<&str>) -> String {
    let (language, _, construct) = code_of(technology);
    let words: Vec<&str> = construct
        .split(is_space)
        .filter(|w| !w.is_empty())
        .collect();
    let word = if language == "Other" {
        words.last()
    } else {
        words.first()
    };
    match word.and_then(|w| w.chars().next()) {
        Some(first) if first.is_ascii_alphabetic() => first.to_ascii_uppercase().to_string(),
        _ => "C".into(),
    }
}

/// `isAbstractCode`: an interface, a trait, a protocol, a concept: UML writes its name slanted.
pub(crate) fn is_abstract_code(technology: Option<&str>) -> bool {
    matches!(
        code_of(technology).2.as_str(),
        "interface" | "trait" | "protocol" | "concept"
    )
}

/// `CLASSIFIER_KEYWORD`: the keyword UML writes over the name of a classifier that is no plain class.
pub(crate) fn classifier_keyword(metaclass: Option<&str>) -> Option<&'static str> {
    Some(match metaclass? {
        "Interface" => "interface",
        "Enumeration" => "enumeration",
        "DataType" => "dataType",
        "Actor" => "actor",
        "UseCase" => "useCase",
        "Component" => "component",
        "ExecutionEnvironment" => "executionEnvironment",
        "Artifact" => "artifact",
        "Stereotype" => "stereotype",
        "Metaclass" => "metaclass",
        "Profile" => "profile",
        _ => return None,
    })
}

/// `umlKeywords`: the keywords over a classifier's name: «interface», then its stereotypes.
pub(crate) fn uml_keywords(uml: &Value) -> Vec<String> {
    let mut keywords: Vec<String> = classifier_keyword(text(uml, "metaclass"))
        .map(str::to_string)
        .into_iter()
        .collect();
    keywords.extend(list(uml.get("stereotypes")).iter().map(value_string));
    keywords
}

/// The keywords in guillemets, one after the other: `«interface» «Entity»`.
pub(crate) fn guillemets(keywords: &[String]) -> String {
    keywords
        .iter()
        .map(|keyword| format!("«{keyword}»"))
        .collect::<Vec<_>>()
        .join(" ")
}

/// `taggedValueRows`: the rows of a box's compartment of tagged values, `table = orders`, each
/// said with its stereotype where the box has values of more than one.
pub(crate) fn tagged_value_rows(uml: &Value) -> Vec<String> {
    let Some(of) = uml.get("taggedValues").and_then(Value::as_object) else {
        return Vec::new();
    };
    of.iter()
        .flat_map(|(stereotype, values)| {
            values
                .as_object()
                .into_iter()
                .flatten()
                .map(move |(tag, value)| {
                    let by = if of.len() > 1 {
                        format!("«{stereotype}» ")
                    } else {
                        String::new()
                    };
                    format!("{by}{tag} = {}", template(Some(value)))
                })
        })
        .collect()
}

/// `VISIBILITY_SIGN`.
pub(crate) fn sign(visibility: Option<&str>) -> &'static str {
    match visibility {
        Some("public") => "+",
        Some("private") => "-",
        Some("protected") => "#",
        Some("package") => "~",
        _ => "",
    }
}

/// `printTyped`: `name: Type [0..1] = default`.
fn print_typed(feature: &Value) -> String {
    let mut said = template(feature.get("name"));
    if let Some(t) = feature.get("type") {
        said.push_str(&format!(": {}", template(Some(t))));
    }
    if let Some(m) = feature.get("multiplicity") {
        said.push_str(&format!(" [{}]", template(Some(m))));
    }
    if let Some(d) = feature.get("defaultValue") {
        said.push_str(&format!(" = {}", template(Some(d))));
    }
    said
}

/// `printAttribute(attribute, { marks: false })`: as the card shows it, `+/total: Money [0..1] {readOnly}`.
pub(crate) fn print_attribute(attribute: &Value) -> String {
    format!(
        "{}{}{}{}",
        sign(text(attribute, "visibility")),
        if truthy(attribute.get("isDerived")) {
            "/"
        } else {
            ""
        },
        print_typed(attribute),
        if truthy(attribute.get("isReadOnly")) {
            " {readOnly}"
        } else {
            ""
        }
    )
}

/// `printParameter`: `inout items: Item [*]`.
fn print_parameter(parameter: &Value) -> String {
    let direction = match parameter.get("direction") {
        Some(d) if truthy(Some(d)) => format!("{} ", value_string(d)),
        _ => String::new(),
    };
    format!("{direction}{}", print_typed(parameter))
}

/// `printOperation(operation, { marks: false })`: `+place(items: Item [*]): Order {query}`.
pub(crate) fn print_operation(operation: &Value) -> String {
    let parameters: Vec<String> = list(operation.get("parameters"))
        .iter()
        .map(print_parameter)
        .collect();
    format!(
        "{}{}({}){}{}",
        sign(text(operation, "visibility")),
        template(operation.get("name")),
        parameters.join(", "),
        operation
            .get("returnType")
            .map(|t| format!(": {}", template(Some(t))))
            .unwrap_or_default(),
        if truthy(operation.get("isQuery")) {
            " {query}"
        } else {
            ""
        }
    )
}

/// `printSlot`: `total = 42`, or its feature alone without a value.
pub(crate) fn print_slot(slot: &Value) -> String {
    match slot.get("value") {
        None => template(slot.get("feature")),
        Some(value) => format!(
            "{} = {}",
            template(slot.get("feature")),
            template(Some(value))
        ),
    }
}

/// `isInstance`: an object (J110).
pub(crate) fn is_instance(metaclass: Option<&str>) -> bool {
    metaclass == Some("InstanceSpecification")
}

/// `instanceTitle`: an object's title as UML writes it, `order1 : Order`; any other box's name.
pub(crate) fn instance_title(name: &str, uml: Option<&Value>) -> String {
    match uml {
        Some(uml) if is_instance(text(uml, "metaclass")) && uml.get("classifier").is_some() => {
            format!("{name} : {}", template(uml.get("classifier")))
        }
        _ => name.to_string(),
    }
}

/// `typedName`: what a part or a port says on its card, `engine : Engine [2]`.
pub(crate) fn typed_name(name: &str, uml: Option<&Value>) -> String {
    let said = |key: &str| uml.and_then(|u| u.get(key)).filter(|v| truthy(Some(v)));
    let typed = said("type")
        .map(|t| format!(" : {}", value_string(t)))
        .unwrap_or_default();
    let many = said("multiplicity")
        .map(|m| format!(" [{}]", value_string(m)))
        .unwrap_or_default();
    format!("{name}{typed}{many}")
}

/// `constraintText`: what a constraint's note says, its OCL in braces; nothing for any other box.
pub(crate) fn constraint_text(uml: Option<&Value>) -> Option<String> {
    let uml = uml?;
    (text(uml, "metaclass") == Some("Constraint")).then(|| match uml.get("specification") {
        None | Some(Value::Null) => "{}".to_string(),
        Some(spec) => format!("{{{}}}", value_string(spec)),
    })
}

/// `flowWords`: a flow a line carries in words, `flow fuel : FuelFlow of Fuel`.
fn flow_words(flow: &Value) -> String {
    let mut declaration: Vec<String> = Vec::new();
    if let Some(name) = flow.get("name") {
        declaration.push(template(Some(name)));
    }
    if let Some(t) = flow.get("type") {
        declaration.push(format!(": {}", template(Some(t))));
    }
    let declaration = declaration.join(" ");
    let mut words: Vec<String> = flow
        .get("kind")
        .map(|kind| template(Some(kind)))
        .into_iter()
        .collect();
    if !declaration.is_empty() {
        words.push(declaration);
    }
    if let Some(item) = flow.get("item") {
        words.push(format!("of {}", template(Some(item))));
    }
    words.join(" ")
}

/// `isInterconnectionJunction`: the box of a connection of more than two ends.
pub(crate) fn is_junction(metaclass: Option<&str>) -> bool {
    matches!(metaclass, Some("ConnectionUsage" | "InterfaceUsage"))
}

/// `junctionTitle`: what a junction says beside its diamond, `«interface» hub : Hub; flow of Fuel`.
pub(crate) fn junction_title(name: &str, sysml: &Value) -> String {
    let metaclass = text(sysml, "metaclass");
    if !is_junction(metaclass) {
        return name.to_string();
    }
    let keyword = if metaclass == Some("ConnectionUsage") {
        "connection"
    } else {
        "interface"
    };
    let mut declaration: Vec<String> = Vec::new();
    if name != keyword {
        declaration.push(name.to_string());
    }
    if let Some(t) = sysml.get("type") {
        declaration.push(format!(": {}", template(Some(t))));
    }
    let mut declaration = declaration.join(" ");
    if let Some(m) = sysml.get("multiplicity") {
        declaration.push_str(&format!("[{}]", template(Some(m))));
    }
    let mut title: Vec<String> = Vec::new();
    if metaclass == Some("InterfaceUsage") {
        title.push("«interface»".into());
    }
    if !declaration.is_empty() {
        title.push(declaration);
    }
    let title = title.join(" ");
    let mut all: Vec<String> = Vec::new();
    if !title.is_empty() {
        all.push(title);
    }
    all.extend(list(sysml.get("flows")).iter().map(flow_words));
    all.join("; ")
}

/// `sysmlName` of sysml/features.ts: a basic name plain, any other in single quotes.
pub(crate) fn feature_name(name: &str) -> String {
    if crate::sysml::is_basic_name(name) {
        return name.to_string();
    }
    format!("'{}'", name.replace('\\', "\\\\").replace('\'', "\\'"))
}

/// `printSysmlFeature(feature, { quoted: false })`: `in <m> mass : Real[1]`.
pub(crate) fn print_sysml_feature(feature: &Value) -> String {
    let mut pieces: Vec<String> = Vec::new();
    if let Some(direction) = feature.get("direction") {
        pieces.push(template(Some(direction)));
    }
    if let Some(short) = feature.get("shortName") {
        pieces.push(format!("<{}>", feature_name(&template(Some(short)))));
    }
    pieces.push(template(feature.get("name")));
    let typed = feature
        .get("type")
        .map(|t| {
            let conjugated = if truthy(feature.get("isConjugated")) {
                "~"
            } else {
                ""
            };
            format!(" : {conjugated}{}", template(Some(t)))
        })
        .unwrap_or_default();
    let many = feature
        .get("multiplicity")
        .map(|m| format!("[{}]", template(Some(m))))
        .unwrap_or_default();
    format!("{}{typed}{many}", pieces.join(" "))
}

/// `\b` of JavaScript: between a word character (ASCII letters, digits, `_`) and another.
fn word_unit(c: Option<char>) -> bool {
    c.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// `^\s*(?:stakeholder|concern|frame|(?:require|assume)(?:\s+constraint\b)?)\b\s*`, as JavaScript
/// matches it: the length of the match, none where it does not.
fn written_keyword(text: &str) -> Option<usize> {
    let start = text.len() - text.trim_start_matches(is_space).len();
    let rest = &text[start..];
    let boundary = |at: usize| {
        word_unit(rest[..at].chars().next_back()) != word_unit(rest[at..].chars().next())
    };
    let spaces_after = |at: usize| rest[at..].len() - rest[at..].trim_start_matches(is_space).len();
    for word in ["stakeholder", "concern", "frame", "require", "assume"] {
        if !rest.starts_with(word) {
            continue;
        }
        let mut ends = Vec::new();
        if word == "require" || word == "assume" {
            // `(?:\s+constraint\b)?`, greedy: with it first, then without.
            let spaces = spaces_after(word.len());
            let after = word.len() + spaces;
            if spaces > 0 && rest[after..].starts_with("constraint") && boundary(after + 10) {
                ends.push(after + 10);
            }
        }
        ends.push(word.len());
        for end in ends {
            if boundary(end) {
                return Some(start + end + spaces_after(end));
            }
        }
    }
    None
}

/// `printWritten`: a member as written, its head with spaces collapsed and its keyword taken off,
/// `{ … }` for a body.
fn print_written(text: &str) -> String {
    let body = text.find(['{', ';']);
    let head = body.map_or(text, |at| &text[..at]);
    let head = match written_keyword(head) {
        Some(end) => &head[end..],
        None => head,
    };
    let head = trim(&crate::js::collapse_spaces(head)).to_string();
    match body {
        Some(at) if text[at..].starts_with('{') => format!("{head} {{ … }}"),
        _ => head,
    }
}

/// `printSysmlConstraint`: `name : Type { expression }`, each piece only where it is said.
pub(crate) fn print_sysml_constraint(constraint: &Value) -> String {
    if let Some(written) = constraint.get("written") {
        return print_written(&template(Some(written)));
    }
    let mut head: Vec<String> = Vec::new();
    if let Some(name) = constraint.get("name") {
        head.push(template(Some(name)));
    }
    if let Some(t) = constraint.get("type") {
        head.push(format!(": {}", template(Some(t))));
    }
    let head = head.join(" ");
    let body = constraint
        .get("expression")
        .map(|e| format!("{{ {} }}", template(Some(e))))
        .unwrap_or_default();
    [head, body]
        .into_iter()
        .filter(|piece| !piece.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// `printSysmlRequirementRow`: `se : 'Systems Engineer'`, `noise : Noise[0..1]`.
pub(crate) fn print_requirement_row(row: &Value) -> String {
    if let Some(written) = row.get("written") {
        return print_written(&template(Some(written)));
    }
    format!(
        "{}{}{}",
        template(row.get("name")),
        row.get("type")
            .map(|t| format!(" : {}", template(Some(t))))
            .unwrap_or_default(),
        row.get("multiplicity")
            .map(|m| format!("[{}]", template(Some(m))))
            .unwrap_or_default()
    )
}

/// `printSysmlFrame`: a concern framed, its name as written.
pub(crate) fn print_frame(frame: &Value) -> String {
    match frame {
        Value::String(name) => name.clone(),
        _ => print_written(&template(frame.get("written"))),
    }
}

/// `isRequirementMetaclass`.
fn is_requirement(metaclass: Option<&str>) -> bool {
    matches!(
        metaclass,
        Some(
            "RequirementDefinition"
                | "ConstraintDefinition"
                | "ConcernDefinition"
                | "ViewpointDefinition"
                | "RequirementUsage"
                | "ConstraintUsage"
                | "ConcernUsage"
                | "ViewpointUsage"
        )
    )
}

/// `isSysmlCase`: a use case, an analysis or a verification case; an actor is none.
fn is_case(metaclass: Option<&str>) -> bool {
    matches!(
        metaclass,
        Some(
            "UseCaseDefinition"
                | "UseCaseUsage"
                | "AnalysisCaseDefinition"
                | "AnalysisCaseUsage"
                | "VerificationCaseDefinition"
                | "VerificationCaseUsage"
        )
    )
}

/// A compartment of a SysML card: its name, its rows, the pins of its rows.
pub(crate) struct SysmlCompartment {
    pub name: &'static str,
    pub rows: Vec<String>,
    pub pins: Option<Vec<String>>,
}

fn compartment(name: &'static str, rows: Vec<String>) -> SysmlCompartment {
    SysmlCompartment {
        name,
        rows,
        pins: None,
    }
}

/// `stakeholderCompartments`: "stakeholders", then "concerns" and "frames", those with rows.
fn stakeholder_compartments(sysml: &Value) -> (Vec<SysmlCompartment>, Vec<SysmlCompartment>) {
    let rows = |key: &str, print: fn(&Value) -> String| -> Vec<String> {
        list(sysml.get(key)).iter().map(print).collect()
    };
    let mut stakeholders = Vec::new();
    if !list(sysml.get("stakeholders")).is_empty() {
        stakeholders.push(compartment(
            "stakeholders",
            rows("stakeholders", print_requirement_row),
        ));
    }
    let mut concerns = Vec::new();
    if !list(sysml.get("concerns")).is_empty() {
        concerns.push(compartment(
            "concerns",
            rows("concerns", print_requirement_row),
        ));
    }
    if !list(sysml.get("frames")).is_empty() {
        concerns.push(compartment("frames", rows("frames", print_frame)));
    }
    (stakeholders, concerns)
}

/// `sysmlCompartmentsOf`: the named compartments a SysML card shows, in order, a row each as
/// SysML writes it.
pub(crate) fn sysml_compartments_of(sysml: &Value) -> Vec<SysmlCompartment> {
    let metaclass = text(sysml, "metaclass");
    let mut before: Vec<SysmlCompartment> = Vec::new();
    let mut after: Vec<SysmlCompartment> = Vec::new();
    if is_requirement(metaclass) {
        if let Some(doc) = sysml.get("doc") {
            before.push(compartment("doc", vec![template(Some(doc))]));
        }
        if let Some(subject) = sysml.get("subject") {
            let typed = subject
                .get("type")
                .map(|t| format!(" : {}", template(Some(t))))
                .unwrap_or_default();
            before.push(compartment(
                "subject",
                vec![format!("{}{typed}", template(subject.get("name")))],
            ));
        }
        let (stakeholders, concerns) = stakeholder_compartments(sysml);
        after.extend(stakeholders);
        for (key, name) in [
            ("require", "require constraints"),
            ("assume", "assume constraints"),
        ] {
            if !list(sysml.get(key)).is_empty() {
                after.push(compartment(
                    name,
                    list(sysml.get(key))
                        .iter()
                        .map(print_sysml_constraint)
                        .collect(),
                ));
            }
        }
        after.extend(concerns);
        if let Some(expression) = sysml.get("expression") {
            after.push(compartment(
                "expression",
                vec![format!("{{ {} }}", template(Some(expression)))],
            ));
        }
    }
    let mut all = before;
    for name in ["attributes", "ports"] {
        let features = list(sysml.get(name));
        if !features.is_empty() {
            all.push(compartment(
                name,
                features.iter().map(print_sysml_feature).collect(),
            ));
        }
    }
    // Behaviour (SysML 6/10): an action's parameters, each a pin too; a state's actions.
    let parameters = list(sysml.get("parameters"));
    if !parameters.is_empty() {
        all.push(SysmlCompartment {
            name: "parameters",
            rows: parameters.iter().map(print_sysml_feature).collect(),
            pins: Some(
                parameters
                    .iter()
                    .map(|p| match p.get("direction") {
                        None | Some(Value::Null) => "in".to_string(),
                        Some(d) => value_string(d),
                    })
                    .collect(),
            ),
        });
    }
    let actions: Vec<String> = ["entry", "do", "exit"]
        .into_iter()
        .filter_map(|which| {
            sysml
                .get(which)
                .map(|said| format!("{which} {}", template(Some(said))))
        })
        .collect();
    if !actions.is_empty() {
        all.push(compartment("actions", actions));
    }
    all.extend(after);
    if is_case(metaclass) {
        if let Some(objective) = sysml.get("objective") {
            all.push(compartment("objective", vec![template(Some(objective))]));
        }
        let (stakeholders, concerns) = stakeholder_compartments(sysml);
        all.extend(stakeholders);
        all.extend(concerns);
    }
    all
}

/// `sysmlSubjectFrame`: what the frame around a case says, its subject; none for a box that is no
/// case or a case of no subject.
pub(crate) fn sysml_subject_frame(sysml: &Value) -> Option<String> {
    if !is_case(text(sysml, "metaclass")) {
        return None;
    }
    sysml.get("subject").map(print_sysml_feature)
}

/// `sysmlCorners`: a definition square, a usage rounded, anything else neither.
pub(crate) fn sysml_corners(sysml: &Value) -> &'static str {
    let metaclass = text(sysml, "metaclass");
    if crate::sysml_data::is_definition(metaclass) {
        "definition"
    } else if crate::sysml_data::is_usage(metaclass) {
        "usage"
    } else {
        "other"
    }
}

/// `frameTag`: the word in the corner of a node of an interaction overview: "ref", "sd".
pub(crate) fn frame_tag(metaclass: Option<&str>) -> Option<&'static str> {
    match metaclass {
        Some("InteractionUse") => Some("ref"),
        Some("Interaction") => Some("sd"),
        _ => None,
    }
}
