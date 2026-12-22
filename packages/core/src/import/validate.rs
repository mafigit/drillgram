//! `validateDiagram` (`diagram/model.ts`) for what a reader made of a text: what the reference
//! would refuse, in its words. Worded here is what a text of Mermaid's or PlantUML's can
//! come to; the whole of the rules, without words, is `imported::is_valid`, which the import onto a
//! view asks too. Where that says no and nothing here says why, the reading is given up rather than
//! answered in other words.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::pattern::give_up;
use crate::boxes::can_have_shape;
use crate::imported;
use crate::js::{trim, value_string};
use crate::valid::{MESSAGE_KINDS, said, uml_element_ok};

/// The items of a list of the diagram.
fn items<'v>(of: &'v Value, key: &str) -> impl Iterator<Item = &'v Value> {
    of.get(key).and_then(Value::as_array).into_iter().flatten()
}

fn text<'v>(of: &'v Value, key: &str) -> &'v str {
    of.get(key).and_then(Value::as_str).unwrap_or("")
}

/// Why the reference refuses a diagram a reader made; none when it takes it.
pub(crate) fn problem(diagram: &Value) -> Option<String> {
    let found = worded(diagram);
    if found.is_none() && !imported::read_file(diagram).is_ok_and(|read| imported::is_valid(&read))
    {
        give_up("a diagram the reference would refuse in words the core does not have yet");
    }
    found
}

fn worded(diagram: &Value) -> Option<String> {
    for element in items(diagram, "elements").filter(|element| element.get("shape").is_some()) {
        let kind = text(element, "kind");
        if !can_have_shape(kind) {
            return Some(format!(
                "A {kind} has no shape of its own to choose: {}",
                text(element, "id")
            ));
        }
    }
    let notes: HashMap<&str, bool> = items(diagram, "elements")
        .map(|element| (text(element, "id"), text(element, "shape") == "stickyNote"))
        .collect();
    if let Some(found) = items(diagram, "elements").find_map(|one| stuck_problem(&notes, one)) {
        return Some(found);
    }
    for element in items(diagram, "elements") {
        let Some(uml) = element.get("uml") else {
            continue;
        };
        // A stereotype a reader of PlantUML's gives a note or a frame, which are no UML.
        if uml.get("metaclass").is_none() {
            return Some(format!(
                "Element {}: it has an unknown UML metaclass: undefined",
                text(element, "id")
            ));
        }
        if !uml_element_ok(uml) {
            give_up(
                "UML data of a box the reference would refuse in words the core does not have yet",
            );
        }
        if uml.get("connection").is_some() {
            return Some(format!(
                "Element {} names a connection: its relationship names it instead",
                text(element, "id")
            ));
        }
    }
    let ids: HashSet<&str> = items(diagram, "elements")
        .map(|element| text(element, "id"))
        .collect();
    if let Some(problem) = diagram
        .get("interaction")
        .and_then(|interaction| interaction_problem(interaction, &ids))
    {
        return Some(format!("The interaction {problem}"));
    }
    items(diagram, "relationships").find_map(|relationship| {
        let problem = connection_problem(relationship.get("uml")?)?;
        Some(format!(
            "Relationship {} -> {}: {problem}",
            text(relationship, "from"),
            text(relationship, "to")
        ))
    })
}

/// Why a box that is stuck on another cannot be: only a sticky note is, and a port of UML's, on
/// what is there and no sticky note; `notes` says of each box whether it is one.
fn stuck_problem(notes: &HashMap<&str, bool>, element: &Value) -> Option<String> {
    let on = element.get("attachedTo")?.as_str()?;
    let id = text(element, "id");
    let is_port = element
        .get("uml")
        .is_some_and(|uml| text(uml, "metaclass") == "Port");
    if text(element, "shape") != "stickyNote" && !is_port {
        return Some(format!(
            "Element {id} is stuck on another but is no sticky note or port"
        ));
    }
    match notes.get(on) {
        Some(is_note) if on != id => {
            is_note.then(|| format!("Sticky note {id} is stuck on another sticky note"))
        }
        _ => Some(format!(
            "Sticky note {id} is stuck on an unknown element: {on}"
        )),
    }
}

/// `umlConnectionProblem`, for what the readers write: the parts of a transition. An end of theirs
/// has a multiplicity that says something, or none.
fn connection_problem(uml: &Value) -> Option<String> {
    let part = ["trigger", "guard", "effect"]
        .into_iter()
        .find(|part| uml.get(*part).is_some() && !said(uml.get(*part)))?;
    Some(format!("its {part} is empty"))
}

const OPERATORS: &[&str] = &["alt", "opt", "loop", "par", "break", "critical", "ref"];

/// `interactionProblem` (`uml/interaction.ts`), for an interaction whose ids a reader gave and that
/// has no gates and no times.
pub(crate) fn interaction_problem(interaction: &Value, boxes: &HashSet<&str>) -> Option<String> {
    let mut objects: HashSet<&str> = HashSet::new();
    for lifeline in interaction.get("lifelines")?.as_array()? {
        let object = text(lifeline, "object");
        if !boxes.contains(object) {
            return Some(format!("has a lifeline that is no card of it: {object}"));
        }
        if !objects.insert(object) {
            return Some(format!("has two lifelines of {object}"));
        }
    }
    fragments_problem(interaction.get("fragments")?, &objects)
}

fn fragments_problem(fragments: &Value, objects: &HashSet<&str>) -> Option<String> {
    let is_text = |value: Option<&Value>| {
        value
            .and_then(Value::as_str)
            .is_some_and(|said| !trim(said).is_empty())
    };
    let empty = |of: &Value, key: &str| of.get(key).is_some() && !is_text(of.get(key));
    for f in fragments.as_array()? {
        let id = text(f, "id");
        if let Some(kind) = f.get("kind") {
            if !kind
                .as_str()
                .is_some_and(|kind| MESSAGE_KINDS.contains(&kind))
            {
                return Some(format!(
                    "has a message of an unknown kind: {}",
                    value_string(kind)
                ));
            }
            if !objects.contains(text(f, "from")) || !objects.contains(text(f, "to")) {
                return Some(format!(
                    "has a message between what are no lifelines of it: {id}"
                ));
            }
            if !is_text(f.get("text")) {
                return Some(format!("has a message without text: {id}"));
            }
            if empty(f, "operation") {
                return Some(format!("has a message with an invalid operation: {id}"));
            }
            continue;
        }
        let operator = text(f, "operator");
        if !OPERATORS.contains(&operator) {
            return Some(format!(
                "has a fragment with an unknown operator: {operator}"
            ));
        }
        let operands = f.get("operands")?.as_array()?;
        let shaped = if operator == "ref" {
            operands.is_empty() && is_text(f.get("text"))
        } else {
            !operands.is_empty()
        };
        if !shaped {
            return Some(format!("has an invalid {operator} fragment: {id}"));
        }
        if empty(f, "text") {
            return Some(format!("has a fragment with an invalid text: {id}"));
        }
        if let Some(covers) = f.get("covers").and_then(Value::as_array)
            && (covers.is_empty()
                || covers
                    .iter()
                    .any(|one| !one.as_str().is_some_and(|one| objects.contains(one))))
        {
            return Some(format!(
                "has a fragment that covers what are no lifelines of it: {id}"
            ));
        }
        for operand in operands {
            if empty(operand, "guard") {
                return Some(format!("has an operand with an invalid guard in {id}"));
            }
            if let Some(problem) = fragments_problem(operand.get("fragments")?, objects) {
                return Some(problem);
            }
        }
    }
    None
}
