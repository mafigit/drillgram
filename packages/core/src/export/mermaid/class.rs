//! `uml/mermaidClass.ts` of the model: a UML class diagram (J89) as Mermaid's.

use serde_json::Value;

use super::super::checked;
use super::super::members::{quoted_name, sign};
use super::super::words::{filled, id, is, list, spaced, text, unbroken};
use super::{quotable, titled};
use crate::display::notation::classifier_keyword;
use crate::js::trim;
use crate::session::Fault;

/// A type as Mermaid writes its parameters: `List~Item~`.
fn generic(said: &str) -> String {
    said.replace(['<', '>'], "~")
}

/// A member on one line, with no brace that would end the class.
fn member(said: &str) -> String {
    unbroken(said).replace(['{', '}'], "")
}

fn typed(feature: &Value) -> String {
    let part = |key: &str, before: &str, after: &str| {
        text(feature, key).map_or(String::new(), |said| format!("{before}{said}{after}"))
    };
    let of = text(feature, "type").map_or(String::new(), |of| format!(" : {}", generic(of)));
    format!(
        "{}{of}{}{}",
        quoted_name(text(feature, "name").unwrap_or_default()),
        part("multiplicity", "[", "]"),
        part("defaultValue", " = ", ""),
    )
}

fn attribute(of: &Value) -> String {
    let derived = if is(of, "isDerived") { "/" } else { "" };
    let said = member(&format!("{}{derived}{}", sign(of), typed(of)));
    said + if is(of, "isStatic") { "$" } else { "" }
}

fn operation(of: &Value) -> String {
    let parameter = |p: &Value| {
        let direction = filled(p, "direction").map_or(String::new(), |d| format!("{d} "));
        format!("{direction}{}", typed(p))
    };
    let parameters: Vec<String> = list(of, "parameters").iter().map(parameter).collect();
    let returned = text(of, "returnType").map_or(String::new(), |r| format!(" {}", generic(r)));
    let said = member(&format!(
        "{}{}({}){returned}",
        sign(of),
        quoted_name(text(of, "name").unwrap_or_default()),
        parameters.join(", ")
    ));
    let fixed = if is(of, "isStatic") { "$" } else { "" };
    let open = if is(of, "isAbstract") { "*" } else { "" };
    format!("{said}{fixed}{open}")
}

/// The lines inside a class's braces: its annotations, then its literals, attributes and operations.
fn body(uml: &Value) -> Vec<String> {
    let texts = |key| list(uml, key).iter().filter_map(Value::as_str);
    let mut lines = Vec::new();
    if let Some(keyword) = classifier_keyword(text(uml, "metaclass")) {
        lines.push(format!("<<{keyword}>>"));
    }
    if is(uml, "isAbstract") {
        lines.push("<<abstract>>".into());
    }
    lines.extend(texts("stereotypes").map(|one| format!("<<{}>>", quotable(one))));
    lines.extend(texts("literals").map(member));
    lines.extend(list(uml, "attributes").iter().map(attribute));
    lines.extend(list(uml, "operations").iter().map(operation));
    lines
}

fn class(e: &Value) -> Vec<String> {
    let (id, name) = (id(e), text(e, "name").unwrap_or_default());
    let label = match quotable(name).as_str() {
        _ if name == id => String::new(),
        "" => format!("[\"{id}\"]"),
        name => format!("[\"{name}\"]"),
    };
    let mut lines = vec![format!("class {id}{label}")];
    let inside = e.get("uml").map(body).unwrap_or_default();
    if !inside.is_empty() {
        lines[0].push_str(" {");
        lines.extend(inside.into_iter().map(|line| format!("  {line}")));
        lines.push("}".into());
    }
    let description = text(e, "description").unwrap_or_default();
    let description = description.replace('"', "'").replace("\r\n", "\\n");
    let description = description.replace('\n', "\\n");
    let description = trim(&description);
    if !description.is_empty() {
        lines.push(format!("note for {id} \"{description}\""));
    }
    lines
}

/// What stands at an end: a diamond, or an arrow when it is navigable (and has none).
fn mark(end: Option<&Value>, arrow: &'static str) -> &'static str {
    let Some(end) = end else { return "" };
    match text(end, "aggregation") {
        Some("composite") => "*",
        Some("shared") => "o",
        _ if is(end, "navigable") => arrow,
        _ => "",
    }
}

/// The arrow between two classes; one that is no UML relationship is drawn with its arrow.
fn arrow(uml: Option<&Value>) -> String {
    let Some(uml) = uml else { return "-->".into() };
    let kind = text(uml, "metaclass").unwrap_or_default();
    let line = match kind {
        "Realization" | "Dependency" => "..",
        _ => "--",
    };
    let right = match kind {
        "Generalization" | "Realization" => "|>",
        "Dependency" => ">",
        _ => mark(uml.get("target"), ">"),
    };
    format!("{}{line}{right}", mark(uml.get("source"), "<"))
}

fn relationship(r: &Value) -> String {
    let uml = r.get("uml");
    let multiplicity = |end: &str| {
        let said = uml?.get(end)?.get("multiplicity")?.as_str()?;
        Some(format!("\"{}\"", quotable(said)))
    };
    let technology = text(r, "technology").map(|t| format!("[{t}]"));
    let said = [text(r, "label"), technology.as_deref()].map(Option::unwrap_or_default);
    let label = quotable(&spaced(&said));
    format!(
        "{}{} {} {}{}{}",
        text(r, "from").unwrap_or_default(),
        multiplicity("source").map_or(String::new(), |m| format!(" {m}")),
        arrow(uml),
        multiplicity("target").map_or(String::new(), |m| format!("{m} ")),
        text(r, "to").unwrap_or_default(),
        if label.is_empty() {
            label
        } else {
            format!(" : {label}")
        },
    )
}

/// `mermaidClassFormat.serialize`: without the frame of the box the view is inside, and what runs to it.
pub(in crate::export) fn write(diagram: &Value) -> Result<String, Fault> {
    checked(diagram)?;
    let boundary = diagram.get("boundary").map(id);
    let ends = |r: &Value| ["from", "to"].iter().any(|end| text(r, end) == boundary);
    let relationships = list(diagram, "relationships").iter();
    let relationships = relationships.filter(|r| boundary.is_none() || !ends(r));
    let mut lines: Vec<String> = list(diagram, "elements").iter().flat_map(class).collect();
    lines.extend(relationships.map(relationship));
    Ok(titled(text(diagram, "title"), "classDiagram", lines))
}
