//! What every writer of PlantUML writes alike (`uml/plantumlText.ts` of the model), and the diagrams that are
//! boxes, each named and in the frame of the box the view is inside, with their notes and lines: use cases
//! (`plantumlUseCase.ts`), a deployment (J110, `plantumlDeployment.ts`), a communication diagram (J112,
//! `plantumlCommunication.ts`).

use std::collections::HashSet;

use serde_json::Value;

use super::super::words::{id, list, metaclass, noted, quotable, text};
use super::class::{classifier_keywords, relationship};

/// `plantumlName`: a box's id, or its name in quotes `as` its id when the two differ.
pub(super) fn named(id: &str, name: &str) -> String {
    match quotable(name).as_str() {
        "" => id.to_string(),
        name if name == id => id.to_string(),
        name => format!("\"{name}\" as {id}"),
    }
}

pub(super) fn name(e: &Value) -> String {
    named(id(e), text(e, "name").unwrap_or_default())
}

/// `plantumlNote`: a box's description as a note under it.
pub(super) fn note(e: &Value) -> Option<String> {
    let said = noted(text(e, "description")?);
    (!said.is_empty()).then(|| format!("note bottom of {} : {said}", id(e)))
}

/// The boxes of a view outside the frame it is inside, and those in it.
pub(super) fn parted(diagram: &Value) -> (Vec<&Value>, Vec<&Value>) {
    let boundary = diagram.get("boundary").map(|b| list(b, "members"));
    let inside = boundary.unwrap_or_default().iter();
    let inside: HashSet<&str> = inside.filter_map(Value::as_str).collect();
    let elements = list(diagram, "elements").iter();
    elements.partition(|e| !inside.contains(id(e)))
}

pub(super) fn relationships(diagram: &Value) -> impl Iterator<Item = String> {
    list(diagram, "relationships").iter().map(relationship)
}

/// The boxes, those in the frame (`keyword`) in its braces, then the notes and the lines.
fn framed(diagram: &Value, keyword: &str, declaration: fn(&Value) -> String) -> Vec<String> {
    let (outside, inside) = parted(diagram);
    let mut lines: Vec<String> = outside.into_iter().map(declaration).collect();
    if let Some(boundary) = diagram.get("boundary") {
        lines.push(format!("{keyword} {} {{", name(boundary)));
        lines.extend(inside.iter().map(|e| format!("  {}", declaration(e))));
        lines.push("}".into());
    }
    lines.extend(list(diagram, "elements").iter().filter_map(note));
    lines.extend(relationships(diagram));
    lines
}

fn is_actor(e: &Value) -> bool {
    metaclass(e) == Some("Actor") || (e.get("uml").is_none() && text(e, "kind") == Some("person"))
}

pub(super) fn use_cases(diagram: &Value) -> Vec<String> {
    let lines = framed(diagram, "rectangle", |e| {
        let keyword = match metaclass(e) {
            _ if is_actor(e) => "actor",
            Some("UseCase") => "usecase",
            _ => "rectangle",
        };
        format!("{keyword} {}", name(e))
    });
    let direction = ["left to right direction".to_string()];
    direction.into_iter().chain(lines).collect()
}

pub(super) fn deployment(diagram: &Value) -> Vec<String> {
    framed(diagram, "node", |e| {
        let (kind, own) = (metaclass(e), text(e, "kind"));
        let keyword = match (kind, own) {
            (Some("Node" | "ExecutionEnvironment"), _) | (None, Some("deploymentNode")) => "node",
            (Some("Artifact"), _) => "artifact",
            (_, Some("component")) => "component",
            (_, Some("person")) => "actor",
            _ => "rectangle",
        };
        // What PlantUML's own keyword does not say, then the stereotypes.
        let keywords = classifier_keywords(e.get("uml"), kind != Some("Artifact"));
        format!("{keyword} {}{keywords}", name(e))
    })
}

pub(super) fn communication(diagram: &Value) -> Vec<String> {
    let elements = list(diagram, "elements");
    let mut lines = vec!["left to right direction".to_string()];
    lines.extend(elements.iter().map(|e| {
        let keyword = if is_actor(e) { "actor" } else { "rectangle" };
        format!("{keyword} {}", name(e))
    }));
    lines.extend(elements.iter().filter_map(note));
    lines.extend(list(diagram, "relationships").iter().map(|r| {
        let [from, to, label] = ["from", "to", "label"].map(|key| text(r, key).unwrap_or_default());
        format!("{from} -- {to}{}", labelled(label))
    }));
    lines
}

/// A label after its colon; nothing without one.
pub(super) fn labelled(label: &str) -> String {
    match quotable(label).as_str() {
        "" => String::new(),
        label => format!(" : {label}"),
    }
}
