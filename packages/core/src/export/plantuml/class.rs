//! A UML class diagram as PlantUML (`uml/plantumlClass.ts` of the model), and what is written on it: a package
//! diagram (`plantumlPackage.ts`) and an object diagram (`plantumlObject.ts`, J110).

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::super::words::{filled, id, is, list, metaclass, quotable, spaced, text};
use super::boxes::{labelled, name, note, parted, relationships};
use crate::display::notation::{
    classifier_keyword, constraint_text, instance_title, is_instance, print_attribute,
    print_operation, print_slot,
};
use crate::line_labels::marked_line_keyword;

/// What every class diagram begins with: no circle in a class's head, a visibility as its sign.
const HEAD: [&str; 2] = ["hide circle", "skinparam classAttributeIconSize 0"];

fn head() -> Vec<String> {
    HEAD.map(str::to_string).into()
}

/// The keywords after a name: the classifier's own, where it is asked for, then the stereotypes.
pub(super) fn classifier_keywords(uml: Option<&Value>, own: bool) -> String {
    let Some(uml) = uml else {
        return String::new();
    };
    let own = classifier_keyword(text(uml, "metaclass").filter(|_| own));
    let stereotypes = list(uml, "stereotypes").iter().filter_map(Value::as_str);
    let said = |name| format!(" <<{}>>", quotable(name).replace(['<', '>'], ""));
    own.into_iter().chain(stereotypes).map(said).collect()
}

/// The lines of a classifier's body: with literals, its literals, attributes and operations parted by a line.
fn body(uml: &Value) -> Vec<String> {
    let member = |of: &Value, print: fn(&Value) -> String, abstracts: bool| {
        let fixed = if is(of, "isStatic") { "{static} " } else { "" };
        let open = abstracts && is(of, "isAbstract");
        let open = if open { "{abstract} " } else { "" };
        format!("{fixed}{open}{}", print(of))
    };
    let literals = list(uml, "literals").iter().filter_map(Value::as_str);
    let literals: Vec<String> = literals.map(quotable).collect();
    let attributes = list(uml, "attributes").iter();
    let attributes: Vec<String> = attributes
        .map(|a| member(a, print_attribute, false))
        .collect();
    let operations = list(uml, "operations").iter();
    let operations: Vec<String> = operations
        .map(|o| member(o, print_operation, true))
        .collect();
    let parted = !literals.is_empty();
    let mut lines = Vec::new();
    for part in [literals, attributes, operations] {
        if parted && !part.is_empty() && !lines.is_empty() {
            lines.push("--".into());
        }
        lines.extend(part);
    }
    lines
}

/// A head with what stands in its braces; without braces when nothing does.
fn braced(head: String, inside: Vec<String>) -> Vec<String> {
    if inside.is_empty() {
        return vec![head];
    }
    let mut lines = vec![format!("{head} {{")];
    lines.extend(inside.iter().map(|line| format!("  {line}")));
    lines.push("}".into());
    lines
}

/// `plantumlClassifier`: a constraint as a note that says its OCL in braces, tied to the box it is stuck on.
fn classifier(e: &Value) -> Vec<String> {
    let uml = e.get("uml");
    if let Some(constraint) = constraint_text(uml) {
        let mut lines = vec![format!("note \"{}\" as {}", quotable(&constraint), id(e))];
        lines.extend(text(e, "attachedTo").map(|on| format!("{} .. {on}", id(e))));
        return lines;
    }
    let keyword = match metaclass(e) {
        Some("Interface") => "interface",
        Some("Enumeration") => "enum",
        _ if uml.is_some_and(|uml| is(uml, "isAbstract")) => "abstract class",
        _ => "class",
    };
    let head = format!("{keyword} {}{}", name(e), classifier_keywords(uml, true));
    let mut lines = braced(head, uml.map(body).unwrap_or_default());
    lines.extend(note(e));
    lines
}

/// What stands at an association's end: a diamond, else an arrow when it is navigable, a cross when not.
fn association_end(end: Option<&Value>, arrow: &'static str) -> &'static str {
    let Some(end) = end else { return "" };
    match (text(end, "aggregation"), end.get("navigable")) {
        (Some("composite"), _) => "*",
        (Some("shared"), _) => "o",
        (_, Some(Value::Bool(true))) => arrow,
        (_, Some(Value::Bool(false))) => "x",
        _ => "",
    }
}

fn arrow(uml: Option<&Value>) -> String {
    let Some(uml) = uml else { return "-->".into() };
    let arrow = match text(uml, "metaclass").unwrap_or_default() {
        "Generalization" => "--|>",
        "Realization" => "..|>",
        "Dependency" | "Include" | "Extend" | "ObjectFlow" | "Manifestation" | "Deployment"
        | "PackageImport" | "PackageMerge" | "ProfileApplication" => "..>",
        "Association" => {
            let source = association_end(uml.get("source"), "<");
            let target = association_end(uml.get("target"), ">");
            return format!("{source}--{target}");
        }
        "CommunicationPath" | "Link" => "--",
        "Connector" if text(uml, "kind") != Some("delegation") => "--",
        _ => "-->",
    };
    arrow.into()
}

/// The role and the multiplicity of an end, in quotes, one over the other; nothing when it has neither.
fn end_text(end: Option<&Value>) -> Option<String> {
    let said = ["role", "multiplicity"].map(|key| text(end?, key).map(quotable));
    let said: Vec<String> = (said.into_iter().flatten())
        .filter(|said| !said.is_empty())
        .collect();
    (!said.is_empty()).then(|| format!("\"{}\"", said.join("\\n")))
}

/// What a relationship's label says: its keyword, its own words, its technology in brackets.
pub(super) fn label(r: &Value) -> String {
    let keyword = marked_line_keyword(r.get("uml"), ["<<", ">>"]).unwrap_or_default();
    let technology = text(r, "technology").map(|technology| format!("[{technology}]"));
    let own = filled(r, "label").unwrap_or_default();
    labelled(&spaced(&[&keyword, own, &technology.unwrap_or_default()]))
}

/// `plantumlRelationship`.
pub(super) fn relationship(r: &Value) -> String {
    let uml = r.get("uml");
    let [from, to] = ["from", "to"].map(|end| text(r, end).unwrap_or_default());
    let [left, right] = ["source", "target"].map(|end| end_text(uml.and_then(|uml| uml.get(end))));
    let left = left.map(|said| format!(" {said}")).unwrap_or_default();
    let right = right.map(|said| format!("{said} ")).unwrap_or_default();
    format!("{from}{left} {} {right}{to}{}", arrow(uml), label(r))
}

/// The relationships of a view but for those that run to the frame of the box it is inside.
fn within(diagram: &Value) -> impl Iterator<Item = &Value> {
    let boundary = diagram.get("boundary").map(id);
    let all = list(diagram, "relationships").iter();
    all.filter(move |r| {
        boundary.is_none() || (text(r, "from") != boundary && text(r, "to") != boundary)
    })
}

/// `plantumlClassDiagram`: a constraint on a relationship is a note on that link, right after it.
pub(super) fn diagram(diagram: &Value) -> Vec<String> {
    fn constraints(r: &Value) -> impl Iterator<Item = &str> {
        list(r, "constraints").iter().filter_map(Value::as_str)
    }
    let elements = list(diagram, "elements");
    let on_links: HashSet<&str> = within(diagram).flat_map(constraints).collect();
    let said: HashMap<&str, String> = elements
        .iter()
        .filter(|e| on_links.contains(id(e)))
        .filter_map(|e| Some((id(e), quotable(&constraint_text(e.get("uml"))?))))
        .collect();
    let mut lines = head();
    let boxes = elements.iter().filter(|e| !on_links.contains(id(e)));
    lines.extend(boxes.flat_map(classifier));
    for r in within(diagram) {
        lines.push(relationship(r));
        let notes = constraints(r).filter_map(|id| said.get(id));
        lines.extend(notes.map(|said| format!("note on link : {said}")));
    }
    lines
}

fn package_head(e: &Value) -> String {
    let keywords = classifier_keywords(e.get("uml"), false);
    format!("package {}{keywords} {{", name(e))
}

/// `plantumlPackageDiagram`: a class diagram with packages, the box the view is inside around what is in it.
pub(super) fn packages(diagram: &Value) -> Vec<String> {
    let boxed = |e: &Value| {
        if metaclass(e) != Some("Package") {
            return classifier(e);
        }
        let lines = [package_head(e), "}".into()];
        lines.into_iter().chain(note(e)).collect()
    };
    let (outside, inside) = parted(diagram);
    let mut lines = head();
    lines.extend(outside.into_iter().flat_map(boxed));
    if let Some(boundary) = diagram.get("boundary") {
        lines.push(package_head(boundary));
        let inside = inside.into_iter().flat_map(boxed);
        lines.extend(inside.map(|line| format!("  {line}")));
        lines.push("}".into());
    }
    lines.extend(relationships(diagram));
    lines
}

/// `plantumlObjectDiagram`: an object titled `name : Class` with its slots, any other box as a class diagram's.
pub(super) fn objects(diagram: &Value) -> Vec<String> {
    let boxed = |e: &Value| {
        let Some(uml) = e.get("uml").filter(|_| is_instance(metaclass(e))) else {
            return classifier(e);
        };
        let title = instance_title(text(e, "name").unwrap_or_default(), Some(uml));
        let (title, own) = (quotable(&title), id(e));
        let head = if title == own {
            format!("object {own}")
        } else {
            format!("object \"{title}\" as {own}")
        };
        let slots = list(uml, "slots").iter();
        let slots = slots.map(|slot| quotable(&print_slot(slot))).collect();
        braced(head, slots).into_iter().chain(note(e)).collect()
    };
    let mut lines = head();
    lines.extend(list(diagram, "elements").iter().flat_map(boxed));
    lines.extend(within(diagram).map(relationship));
    lines
}
