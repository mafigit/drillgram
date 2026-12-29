//! D2's sequence diagram, in a container that carries the title: of a flow (J97, `sequenceAsD2` of the model's
//! `diagram/sequence.ts`) and of an interaction (J107, `uml/d2Sequence.ts`).

use std::collections::HashMap;

use serde_json::Value;

use super::super::words::{filled, id, list, text, unbroken};
use super::super::{checked, no_timing};
use super::quote;
use crate::model::{View, Workspace};
use crate::scene::sequence::Told;
use crate::session::Fault;

const DASHED: &str = " {style.stroke-dash: 3}";

fn participant(id: &str, name: &str, person: bool) -> String {
    let shape = if person { " {shape: person}" } else { "" };
    format!("  {}: {}{shape}", quote(id), quote(name))
}

/// `sequenceAsD2`: the cards as actors, a reply dashed.
pub(in crate::export) fn flow(
    ws: &Workspace,
    view: &View,
    participants: &[String],
    steps: &[Told],
) -> String {
    let title = crate::scene::diagram_title(ws, view);
    let mut lines = vec![
        format!("# {}: a flow, as a sequence diagram", unbroken(&title)),
        "flow: {".into(),
        format!("  label: {}", quote(&title)),
        "  shape: sequence_diagram".into(),
    ];
    let cards = participants.iter();
    let cards = cards.filter_map(|id| crate::boxes::object(ws, id));
    lines.extend(cards.map(|o| participant(&o.id, &o.name, o.kind == "person")));
    for step in steps {
        let style = if step.reply { DASHED } else { "" };
        let [from, to, label] = [&step.from, &step.to, &step.label].map(|said| quote(said));
        lines.push(format!("  {from} -> {to}: {label}{style}"));
    }
    lines.join("\n") + "\n}\n"
}

/// Messages in their rows, a combined fragment as a group with its operands' groups in it, a `ref` as a note on
/// the first lifeline it covers.
fn write_items(items: &[Value], first: Option<&str>, indent: &str, lines: &mut Vec<String>) {
    for item in items {
        let said = text(item, "text").unwrap_or_default();
        if let Some(kind) = text(item, "kind") {
            let said = match kind {
                "create" | "destroy" => format!("«{kind}» {said}"),
                _ => said.to_string(),
            };
            let style = match kind {
                "reply" | "create" => DASHED,
                _ => "",
            };
            let [from, to] = ["from", "to"].map(|end| quote(text(item, end).unwrap_or_default()));
            lines.push(format!("{indent}{from} -> {to}: {}{style}", quote(&said)));
            continue;
        }
        let operator = text(item, "operator").unwrap_or_default();
        if operator == "ref" {
            let covers = list(item, "covers").first().and_then(Value::as_str);
            if let Some(on) = covers.or(first) {
                let said = quote(&format!("ref {said}"));
                lines.push(format!("{indent}{}.{}: {said}", quote(on), quote(id(item))));
            }
            continue;
        }
        lines.push(format!("{indent}{}: {{", quote(id(item))));
        lines.push(format!("{indent}  label: {}", quote(operator)));
        for (at, operand) in list(item, "operands").iter().enumerate() {
            let key = quote(&format!("{}_{}", id(item), at + 1));
            let guard = filled(operand, "guard").map(|guard| format!("[{guard}]"));
            let guard = quote(guard.as_deref().unwrap_or(" "));
            lines.push(format!("{indent}  {key}: {{"));
            lines.push(format!("{indent}    label: {guard}"));
            let inside = format!("{indent}    ");
            write_items(list(operand, "fragments"), first, &inside, lines);
            lines.push(format!("{indent}  }}"));
        }
        lines.push(format!("{indent}}}"));
    }
}

/// `sequenceDiagramAsD2`: a view with an interaction.
pub(in crate::export) fn write(diagram: &Value) -> Result<String, Fault> {
    checked(diagram)?;
    no_timing(diagram, "D2")?;
    let interaction = &diagram["interaction"];
    let elements = list(diagram, "elements").iter();
    let elements: HashMap<&str, &Value> = elements.map(|e| (id(e), e)).collect();
    let title = text(diagram, "title").unwrap_or("Sequence diagram");
    let mut lines = vec![
        format!("# {}: a UML sequence diagram", unbroken(title)),
        "sequence: {".into(),
        format!("  label: {}", quote(title)),
        "  shape: sequence_diagram".into(),
    ];
    let lifelines = list(interaction, "lifelines").iter();
    let lifelines: Vec<&str> = lifelines.filter_map(|l| text(l, "object")).collect();
    for lifeline in &lifelines {
        let element = elements.get(lifeline);
        let name = element.and_then(|e| text(e, "name")).unwrap_or(lifeline);
        let person = element.is_some_and(|e| text(e, "kind") == Some("person"));
        lines.push(participant(lifeline, name, person));
    }
    let first = lifelines.first().copied();
    write_items(list(interaction, "fragments"), first, "  ", &mut lines);
    Ok(lines.join("\n") + "\n}\n")
}
