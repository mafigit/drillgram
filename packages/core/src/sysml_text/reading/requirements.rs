//! Requirements read into boxes and lines (`importRequirements.ts`, SysML 5/10): which are boxes,
//! which members are rows of one, what a statement of requirements draws.

use serde_json::{Value, json};

use super::{BoxOf, Fields, has_words, trimmed_start};
use crate::js;
use crate::sysml_data;
use crate::sysml_text::cst::{Child, NodeId};
use crate::sysml_text::document::{Document, Element, ElementId, Reference};

/// `REQUIREMENT_BOXES`.
pub const BOXES: &[&str] = &[
    "RequirementDefinition",
    "RequirementUsage",
    "ConstraintDefinition",
    "ConstraintUsage",
    "ConcernDefinition",
    "ConcernUsage",
    "ViewpointDefinition",
    "ViewpointUsage",
];

/// `isRequirementText`: a requirement whose box keeps the rows.
fn is_requirement(element: &Element) -> bool {
    BOXES.contains(&element.metaclass) && !is_constraint(element)
}

fn is_constraint(element: &Element) -> bool {
    matches!(
        element.metaclass,
        "ConstraintDefinition" | "ConstraintUsage"
    )
}

/// `requirementIsBox`: not one that is a member by a keyword, and no concern that is a row.
pub fn is_box(document: &Document, id: ElementId) -> bool {
    let element = document.element(id);
    if !BOXES.contains(&element.metaclass) {
        return true;
    }
    if let Some(owner) = element.owner
        && is_requirement(document.element(owner))
        && other_row(document, id).is_some()
    {
        return false;
    }
    element.membership.is_none()
}

/// The nodes of a body that are no member and no token: its expression.
pub fn expression_nodes(document: &Document, element: &Element) -> Vec<NodeId> {
    let tree = &document.tree;
    element.body.map_or_else(Vec::new, |body| {
        tree.child_nodes(body)
            .filter(|child| !tree.node(*child).element)
            .collect()
    })
}

/// Whether a body's own tokens are its braces, its `;` and what is no part of the model.
pub fn only_braces(document: &Document, element: &Element) -> bool {
    let tree = &document.tree;
    element.body.is_none_or(|body| {
        tree.child_tokens(body)
            .all(|at| matches!(tree.token_text(at), "{" | "}" | ";"))
    })
}

/// A piece of the text, its lines after the first as deep as they are below the line it starts on.
fn as_written(document: &Document, (start, end): (usize, usize)) -> String {
    let text = &document.tree.text;
    let line = text[..start].rfind(['\n', '\r']).map_or(0, |at| at + 1);
    let indent = |text: &str| text.len() - text.trim_start_matches([' ', '\t']).len();
    let base = &text[line..line + indent(&text[line..start])];
    let mut out = String::new();
    let mut rest = &text[start..end];
    while let Some(at) = rest.find(['\r', '\n']) {
        out.push_str(&rest[..at]);
        out.push('\n');
        rest = &rest[at + if rest[at..].starts_with("\r\n") { 2 } else { 1 }..];
        let deep = &rest[..indent(rest)];
        out.push_str(deep.strip_prefix(base).unwrap_or(""));
        rest = &rest[deep.len()..];
    }
    out.push_str(rest);
    out
}

/// `sysmlBodyExpression`: the expression at the end of an element's body, as written.
fn body_expression(document: &Document, element: &Element) -> Option<String> {
    match expression_nodes(document, element)[..] {
        [one] => Some(as_written(document, document.tree.span(Child::Node(one)))),
        _ => None,
    }
}

fn holds_only_an_expression(document: &Document, element: &Element) -> bool {
    element.members.is_empty()
        && expression_nodes(document, element).len() <= 1
        && only_braces(document, element)
}

/// Whether nothing modifies an element beyond what a row says, but a `then` before it; a
/// multiplicity too, where `multiplied`.
pub fn plain(element: &Element, multiplied: bool) -> bool {
    let m = &element.modifiers;
    element.visibility.is_none()
        && (multiplied || element.multiplicity.is_none())
        && element.value.is_none()
        && element.short_name.is_none()
        && m.direction.is_none()
        && m.portion.is_none()
        && !(m.is_abstract
            || m.is_variation
            || m.is_individual
            || m.is_derived
            || m.is_constant
            || m.is_reference
            || m.is_end
            || m.is_ordered
            || m.is_nonunique
            || m.is_negated)
}

fn typed_once(element: &Element) -> bool {
    element.references.len() <= 1
        && (element.references.iter()).all(|one| one.role == "typing" && !one.conjugated)
}

/// Whether a member is the first of its owner's by this keyword.
pub fn is_first(document: &Document, id: ElementId, owner: ElementId, membership: &str) -> bool {
    let of = |id: &ElementId| document.element(*id).membership.as_deref();
    let mut members = document.element(owner).members.iter();
    members.find(|one| of(one) == Some(membership)) == Some(&id)
}

/// `isSubjectRow`: the first subject, a name and at most a type.
pub fn is_subject_row(document: &Document, id: ElementId, owner: ElementId) -> bool {
    let element = document.element(id);
    element.membership.as_deref() == Some("subject")
        && element.metaclass == "ReferenceUsage"
        && is_first(document, id, owner, "subject")
        && element.name.is_some()
        && !element.after_then
        && plain(element, false)
        && typed_once(element)
        && element.members.is_empty()
        && expression_nodes(document, element).is_empty()
}

/// The subject of a box, as its row keeps it.
pub fn subject_of(document: &Document, owner: ElementId) -> Option<Value> {
    let members = document.element(owner).members.iter();
    let subject = members
        .copied()
        .find(|id| is_subject_row(document, *id, owner))?;
    let subject = document.element(subject);
    let given = json!({ "name": subject.name, "type": first_text(subject) });
    sysml_data::tidy_feature(&given, true).map(Value::Object)
}

fn first_text(element: &Element) -> Option<&str> {
    element.references.first().map(|one| one.text.as_str())
}

/// `constraintRowKind`: the keyword of a require or an assume that is a row.
fn constraint_row(document: &Document, id: ElementId) -> Option<&str> {
    let element = document.element(id);
    let kind = element.membership.as_deref()?;
    (element.metaclass == "ConstraintUsage"
        && matches!(kind, "require" | "assume")
        && has_words(document.text_of(id), &[kind])
        && !names_what_it_requires(document, id))
    .then_some(kind)
}

/// `isPlainConstraintRow`: no more than a name, a type and an expression.
fn is_plain_constraint(document: &Document, id: ElementId) -> bool {
    let (element, text) = (document.element(id), document.text_of(id));
    (has_words(text, &["require", "constraint"]) || has_words(text, &["assume", "constraint"]))
        && !element.after_then
        && plain(element, false)
        && typed_once(element)
        && holds_only_an_expression(document, element)
}

/// The rows of a requirement besides its subject and constraints.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Row {
    Stakeholders,
    Concerns,
    Frames,
}

/// `otherRowKind`.
pub fn other_row(document: &Document, id: ElementId) -> Option<Row> {
    let (element, text) = (document.element(id), document.text_of(id));
    let (word, row) = match (element.metaclass, element.membership.as_deref()) {
        ("PartUsage", Some("stakeholder")) => ("stakeholder", Row::Stakeholders),
        ("ConcernUsage", None) => ("concern", Row::Concerns),
        ("ConcernUsage", Some("frame")) => ("frame", Row::Frames),
        _ => return None,
    };
    has_words(text, &[word]).then_some(row)
}

/// `isPlainRow`: a row that says no more than its parts.
fn is_plain_row(document: &Document, id: ElementId, row: Row) -> bool {
    let (element, text) = (document.element(id), document.text_of(id));
    let bodiless = element.members.is_empty()
        && expression_nodes(document, element).is_empty()
        && holds_only_an_expression(document, element);
    let plain = !element.after_then && plain(element, true) && bodiless;
    if row != Row::Frames {
        return element.name.is_some() && plain && typed_once(element);
    }
    // `/^frame\s+(concern\b|#)/`
    let marked = trimmed_start(&text["frame".len()..]).is_some_and(|rest| rest.starts_with('#'));
    !has_words(text, &["frame", "concern"])
        && !marked
        && element.name.is_none()
        && element.references.len() == 1
        && element.references[0].role == "referenceSubsetting"
        && plain
}

/// `writtenOf`: a member as written.
fn written_of(document: &Document, id: ElementId) -> String {
    as_written(document, document.span_of(id))
}

/// `rowName`: what a row that says more is named by.
fn row_name(element: &Element) -> String {
    let general = element.references.iter().find(|one| one.role != "typing");
    let named = (element.name.as_deref())
        .or_else(|| element.effective_name())
        .or_else(|| general.map(|one| one.text.as_str()))
        .or_else(|| first_text(element));
    let kind = match element.membership.as_deref() {
        Some("stakeholder") => "stakeholder",
        _ => "concern",
    };
    named.unwrap_or(kind).to_string()
}

fn multiplicity_text(element: &Element) -> Option<&str> {
    element.multiplicity.as_ref().map(|one| one.text.as_str())
}

/// `rowFeatureOf`: a stakeholder or a concern as its row keeps it.
fn feature_row(document: &Document, id: ElementId, row: Row) -> Option<Value> {
    let element = document.element(id);
    if !is_plain_row(document, id, row) {
        return Some(json!({ "name": row_name(element), "written": written_of(document, id) }));
    }
    let given = json!({ "name": element.name, "type": first_text(element), "multiplicity": multiplicity_text(element) });
    sysml_data::tidy_feature(&given, false).map(Value::Object)
}

/// `frameOf`: the concern by its name as written and how many, or the member as written.
fn frame_row(document: &Document, id: ElementId) -> Value {
    let element = document.element(id);
    if !is_plain_row(document, id, Row::Frames) {
        return json!({ "name": row_name(element), "written": written_of(document, id) });
    }
    let many = multiplicity_text(element).unwrap_or_default();
    json!(format!("{}{many}", element.references[0].text))
}

/// `stakeholderRows`: the stakeholders, concerns and frames among the members of an owner.
pub fn other_rows(document: &Document, owner: ElementId, into: &mut Fields, wanted: &[Row]) {
    for row in wanted {
        let members = document.element(owner).members.iter().copied();
        let members = members.filter(|id| other_row(document, *id) == Some(*row));
        let rows: Vec<Value> = match row {
            Row::Frames => members.map(|id| frame_row(document, id)).collect(),
            _ => members
                .filter_map(|id| feature_row(document, id, *row))
                .collect(),
        };
        let key = match row {
            Row::Stakeholders => "stakeholders",
            Row::Concerns => "concerns",
            Row::Frames => "frames",
        };
        if !rows.is_empty() {
            into.insert(key.into(), Value::Array(rows));
        }
    }
}

/// `requirementRowTexts`: the members of a requirement a part of its rows was read from.
#[cfg(feature = "full")]
pub fn row_texts(document: &Document, owner: ElementId, part: &str) -> Vec<ElementId> {
    let members = document.element(owner).members.iter().copied();
    let is_of = |id: ElementId| match part {
        "subject" => is_subject_row(document, id, owner),
        "require" | "assume" => constraint_row(document, id) == Some(part),
        "stakeholders" => other_row(document, id) == Some(Row::Stakeholders),
        "concerns" => other_row(document, id) == Some(Row::Concerns),
        _ => other_row(document, id) == Some(Row::Frames),
    };
    members.filter(|id| is_of(*id)).collect()
}

/// `isRequirementRow`: a member the box of its owner keeps as one of its rows.
pub fn is_row(document: &Document, id: ElementId, owner: ElementId) -> bool {
    is_requirement(document.element(owner))
        && (is_subject_row(document, id, owner)
            || constraint_row(document, id).is_some()
            || other_row(document, id).is_some())
}

/// `constraintOf`: a constraint of a requirement as its row keeps it.
fn constraint(document: &Document, id: ElementId) -> Option<Value> {
    let element = document.element(id);
    let given = if is_plain_constraint(document, id) {
        json!({ "name": element.name, "type": first_text(element), "expression": body_expression(document, element) })
    } else {
        json!({ "name": element.name.as_deref().or_else(|| element.effective_name()), "written": written_of(document, id) })
    };
    sysml_data::tidy_constraint(&given)
}

/// `requirementData`: the parts of a requirement's or a constraint's box.
pub fn data(document: &Document, id: ElementId, into: &mut Fields) {
    let element = document.element(id);
    if is_constraint(element) {
        let written = body_expression(document, element).map(Value::String);
        if let Some(expression) = sysml_data::tidy_expression(written.as_ref()) {
            into.insert("expression".into(), json!(expression));
        }
        return;
    }
    if !is_requirement(element) {
        return;
    }
    if let Some(subject) = subject_of(document, id) {
        into.insert("subject".into(), subject);
    }
    for kind in ["require", "assume"] {
        let members = element.members.iter().copied();
        let rows: Vec<Value> = members
            .filter(|member| constraint_row(document, *member) == Some(kind))
            .filter_map(|member| constraint(document, member))
            .collect();
        if !rows.is_empty() {
            into.insert(kind.into(), Value::Array(rows));
        }
    }
    let all = [Row::Stakeholders, Row::Concerns, Row::Frames];
    other_rows(document, id, into, &all);
}

/// A line of requirements as read (`RequirementLine`).
pub struct RequirementLine {
    pub from: String,
    pub to: String,
    pub metaclass: &'static str,
    pub label: Option<String>,
    pub multiplicity: Option<String>,
}

/// `markedAs`: marked by exactly one metadata, one of these names.
fn marked_as(element: &Element, names: &[&str]) -> bool {
    let mut metadata = element.references.iter().filter(|r| r.role == "metadata");
    let (Some(one), None) = (metadata.next(), metadata.next()) else {
        return false;
    };
    let last = one.path.last().and_then(|step| step.last());
    last.is_some_and(|last| names.contains(&last.as_str()))
}

/// `bare`: nothing beyond a keyword and names.
fn bare(document: &Document, id: ElementId, keyword: &str) -> bool {
    let element = document.element(id);
    let said = document.text_of(id).strip_prefix(keyword);
    said.is_some_and(|rest| rest.starts_with(js::is_space))
        && element.name.is_none()
        && element.short_name.is_none()
        && (keyword == "verification" || element.members.is_empty())
        && expression_nodes(document, element).is_empty()
        && !element.modifiers.is_negated
}

fn names_one(element: &Element) -> bool {
    element.references.len() == 1 && element.references[0].role == "referenceSubsetting"
}

/// `namesWhatItRequires`: `require r1;`, `assume c2 [0..*];`.
fn names_what_it_requires(document: &Document, id: ElementId) -> bool {
    let element = document.element(id);
    let m = &element.modifiers;
    let Some(kind) = element.membership.as_deref() else {
        return false;
    };
    element.metaclass == "ConstraintUsage"
        && matches!(kind, "require" | "assume")
        && bare(document, id, kind)
        && names_one(element)
        && element.visibility.is_none()
        && element.value.is_none()
        && !element.after_then
        && !m.any_flag()
        && m.direction.is_none()
        && m.portion.is_none()
}

/// `isVerify`: `verify R;`, and no more.
fn is_verify(document: &Document, id: ElementId) -> bool {
    let element = document.element(id);
    element.metaclass == "RequirementUsage"
        && element.membership.as_deref() == Some("verify")
        && bare(document, id, "verify")
        && names_one(element)
}

/// The boxes some references name, each asked for; none where one of them is no box.
fn boxes(references: Vec<&Reference>, box_of: BoxOf) -> Option<Vec<String>> {
    let found: Vec<Option<String>> = references.into_iter().map(box_of).collect();
    found.into_iter().collect()
}

/// `requirementLines`: the lines a statement of requirements draws; none when it is no such
/// statement, or an end is no box. `owner` is the box it stands in.
pub fn lines(
    document: &Document,
    id: ElementId,
    owner: Option<&str>,
    box_of: BoxOf,
) -> Option<Vec<RequirementLine>> {
    let element = document.element(id);
    let line = |from: &str, to: &str, metaclass: &'static str| RequirementLine {
        from: from.to_string(),
        to: to.to_string(),
        metaclass,
        label: None,
        multiplicity: None,
    };
    let roles = |wanted: &[&str]| {
        element
            .references
            .iter()
            .map(|r| r.role)
            .eq(wanted.iter().copied())
    };
    match element.metaclass {
        "SatisfyRequirementUsage" => {
            if !bare(document, id, "satisfy")
                || !roles(&["referenceSubsetting", "satisfactionSubject"])
            {
                return None;
            }
            let ends = boxes(element.references.iter().collect(), box_of)?;
            Some(vec![line(&ends[1], &ends[0], "Satisfy")])
        }
        "RequirementUsage" => {
            let owner = owner.filter(|_| is_verify(document, id))?;
            let to = box_of(&element.references[0])?;
            Some(vec![line(owner, &to, "Verify")])
        }
        "ConstraintUsage" => {
            let owner = owner.filter(|_| names_what_it_requires(document, id))?;
            let assumes = element.membership.as_deref() == Some("assume");
            let metaclass = if assumes { "Assume" } else { "Require" };
            let to = box_of(&element.references[0])?;
            // `tidyRequirementLineParts`
            let tidied = sysml_data::tidy_connection(Some(
                &json!({ "metaclass": metaclass, "multiplicity": multiplicity_text(element) }),
            ));
            let many = tidied.as_ref().and_then(|line| line.get("multiplicity"));
            Some(vec![RequirementLine {
                multiplicity: many.and_then(Value::as_str).map(str::to_string),
                ..line(owner, &to, metaclass)
            }])
        }
        "VerificationCaseUsage" => {
            let owner = owner.filter(|_| bare(document, id, "verification"))?;
            let ([], [objective]) = (&element.references[..], &element.members[..]) else {
                return None;
            };
            let objective = document.element(*objective);
            if objective.membership.as_deref() != Some("objective")
                || objective.name.is_some()
                || !objective.references.is_empty()
                || !expression_nodes(document, objective).is_empty()
                || objective.members.is_empty()
                || !objective
                    .members
                    .iter()
                    .all(|one| is_verify(document, *one))
            {
                return None;
            }
            let of = |one: &ElementId| &document.element(*one).references[0];
            let targets = boxes(objective.members.iter().map(of).collect(), box_of)?;
            Some(targets.iter().map(|to| line(owner, to, "Verify")).collect())
        }
        "ConnectionUsage" => {
            if !marked_as(element, &["derivation", "DerivationMetadata"])
                || !roles(&["metadata"])
                || element.name.is_some()
                || element.short_name.is_some()
                || element.members.len() < 2
            {
                return None;
            }
            let marked = |names: &[&str]| -> Vec<&Element> {
                let members = element.members.iter().map(|one| document.element(*one));
                members.filter(|one| marked_as(one, names)).collect()
            };
            let mut ends = marked(&["original", "OriginalRequirementMetadata"]);
            let derived = marked(&["derive", "DerivedRequirementMetadata"]);
            if ends.len() != 1 || derived.is_empty() || derived.len() + 1 != element.members.len() {
                return None;
            }
            ends.extend(derived);
            let named: Option<Vec<&Reference>> = ends
                .into_iter()
                .map(|end| {
                    let second = end.references.get(1).filter(|_| {
                        end.modifiers.is_end
                            && end.name.is_none()
                            && end.members.is_empty()
                            && end.references.len() == 2
                    });
                    second.filter(|one| one.role == "referenceSubsetting")
                })
                .collect();
            let ends = boxes(named?, box_of)?;
            let (original, derived) = ends.split_first()?;
            Some(
                derived
                    .iter()
                    .map(|from| line(from, original, "Derivation"))
                    .collect(),
            )
        }
        "Dependency" => {
            if !marked_as(element, &["refinement", "Refinement"]) {
                return None;
            }
            let (clients, suppliers) = client_and_supplier(element, box_of)?;
            let mut lines = Vec::new();
            for from in &clients {
                for to in &suppliers {
                    lines.push(RequirementLine {
                        label: element.name.clone(),
                        ..line(from, to, "Refinement")
                    });
                }
            }
            Some(lines)
        }
        _ => None,
    }
}

/// The boxes at the ends of a dependency; none where it has none, or one is no box.
pub fn client_and_supplier(element: &Element, box_of: BoxOf) -> Option<(Vec<String>, Vec<String>)> {
    let of = |role: &str| -> Vec<Option<String>> {
        let ends = element.references.iter().filter(|one| one.role == role);
        ends.map(box_of).collect()
    };
    let (clients, suppliers) = (of("client"), of("supplier"));
    if clients.is_empty() || suppliers.is_empty() {
        return None;
    }
    let all = |ends: Vec<Option<String>>| ends.into_iter().collect::<Option<Vec<String>>>();
    Some((all(clients)?, all(suppliers)?))
}
