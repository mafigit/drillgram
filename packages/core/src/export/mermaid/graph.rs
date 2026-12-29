//! What Mermaid has no diagram for and its flowchart draws: a UML activity (J106, `uml/mermaidActivity.ts` of
//! the model) and a communication diagram (J112, `uml/mermaidCommunication.ts`).

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value};

use super::super::checked;
use super::super::words::{filled, id, is, list, metaclass, spaced, text};
use super::quotable;
use crate::js::{lower, stringify};
use crate::session::Fault;

/// Words Mermaid's flowchart takes as its own, which no node can be called.
const KEYWORDS: [&str; 11] = [
    "end",
    "graph",
    "subgraph",
    "flowchart",
    "style",
    "class",
    "classdef",
    "click",
    "default",
    "direction",
    "linkstyle",
];

fn called(id: &str) -> String {
    if KEYWORDS.contains(&lower(id).as_str()) {
        format!("{id}_")
    } else {
        id.to_string()
    }
}

fn quoted(said: &str) -> String {
    format!("\"{}\"", quotable(said))
}

fn end(of: &Value, key: &str) -> String {
    called(text(of, key).unwrap_or_default())
}

/// A node of an activity in the shape UML gives it, by Mermaid's name for it.
fn node(e: &Value) -> String {
    let (id, name) = (called(id(e)), quoted(text(e, "name").unwrap_or_default()));
    let shape = match metaclass(e).unwrap_or("Action") {
        "CallBehaviorAction" => "fr-rect",
        "InitialNode" => "f-circ",
        "ActivityFinalNode" => "fr-circ",
        "FlowFinalNode" => "cross-circ",
        "DecisionNode" | "MergeNode" => "diam",
        "ForkNode" => "fork",
        "JoinNode" => "join",
        "ObjectNode" => return format!("{id}[{name}]"),
        _ => return format!("{id}({name})"),
    };
    format!("{id}@{{ shape: {shape}, label: {name} }}")
}

/// A flow: its guard in brackets, then its label, on the arrow.
fn arrow(flow: &Value) -> String {
    let uml = &flow["uml"];
    let guard = filled(uml, "guard").map(|guard| format!("[{guard}]"));
    let said = [guard.as_deref(), text(flow, "label")].map(Option::unwrap_or_default);
    let said = spaced(&said);
    let line = if is(uml, "interrupting") {
        "==>"
    } else if text(uml, "metaclass") == Some("ObjectFlow") {
        "-.->"
    } else {
        "-->"
    };
    let said = if said.is_empty() {
        said
    } else {
        format!("|{}|", quoted(&said))
    };
    format!("{} {line}{said} {}", end(flow, "from"), end(flow, "to"))
}

/// `mermaidActivityFormat.serialize`: each frame a subgraph with its nodes.
pub(in crate::export) fn activity(diagram: &Value) -> Result<String, Fault> {
    checked(diagram)?;
    let (elements, frames) = (list(diagram, "elements"), list(diagram, "frames"));
    let known: HashSet<&str> = frames.iter().map(id).collect();
    let mut inside: HashMap<Option<&str>, Vec<&Value>> = HashMap::new();
    for frame in frames {
        let parent = text(frame, "parent").filter(|parent| known.contains(parent));
        inside.entry(parent).or_default().push(frame);
    }
    enum Next<'v> {
        Open(&'v Value, usize),
        Close(usize),
    }
    let within = |parent: Option<&str>, depth: usize| -> Vec<Next> {
        let held = inside.get(&parent).into_iter().flatten().rev();
        held.map(|frame| Next::Open(frame, depth)).collect()
    };
    let mut framed: HashSet<&str> = HashSet::new();
    let mut lines = vec!["flowchart TD".to_string()];
    let mut left = within(None, 1);
    while let Some(next) = left.pop() {
        match next {
            Next::Close(depth) => lines.push(format!("{}end", "  ".repeat(depth))),
            Next::Open(frame, depth) => {
                let indent = "  ".repeat(depth);
                let name = quoted(text(frame, "name").unwrap_or_default());
                lines.push(format!("{indent}subgraph frame_{} [{name}]", id(frame)));
                let members = list(frame, "members").iter().filter_map(Value::as_str);
                let members: HashSet<&str> = members.collect();
                let held = elements.iter().filter(|e| members.contains(id(e)));
                lines.extend(held.map(|e| format!("{indent}  {}", node(e))));
                left.push(Next::Close(depth));
                left.extend(within(Some(id(frame)), depth + 1));
            }
        }
    }
    for frame in frames {
        framed.extend(list(frame, "members").iter().filter_map(Value::as_str));
    }
    let free = elements.iter().filter(|e| !framed.contains(id(e)));
    lines.extend(free.map(|e| format!("  {}", node(e))));
    let flows = list(diagram, "relationships").iter();
    lines.extend(flows.map(|flow| format!("  {}", arrow(flow))));
    Ok(lines.join("\n") + "\n")
}

/// A link as its lines: one each way it carries messages, a label's row for each; without them, as it says.
fn link(link: &Value) -> Vec<String> {
    let (from, to) = (end(link, "from"), end(link, "to"));
    let Some(messages) = link.get("messages").and_then(Value::as_array) else {
        let label = text(link, "label").map(|label| format!("|{}|", quoted(label)));
        return vec![format!("{from} ---{} {to}", label.unwrap_or_default())];
    };
    let way = |back: bool, from: &str, to: &str| {
        let said: Vec<String> = (messages.iter())
            .filter(|m| is(m, "back") == back)
            .map(|m| {
                let [number, said] = ["number", "text"].map(|key| text(m, key).unwrap_or_default());
                quotable(&format!("{number}: {said}"))
            })
            .collect();
        (!said.is_empty()).then(|| format!("{from} -->|\"{}\"| {to}", said.join("<br>")))
    };
    let lines = [way(false, &from, &to), way(true, &to, &from)];
    lines.into_iter().flatten().collect()
}

/// A box, and after it the comment of what it does not draw: its kind, its UML.
fn boxed(e: &Value) -> Vec<String> {
    let own = called(id(e));
    let name = quoted(text(e, "name").unwrap_or_default());
    let mut kept = Map::new();
    if text(e, "kind") != Some("box") {
        kept.insert("kind".into(), e["kind"].clone());
    }
    if let Some(uml) = e.get("uml") {
        kept.insert("uml".into(), uml.clone());
    }
    let mut lines = vec![format!("{own}[{name}]")];
    if !kept.is_empty() {
        lines.push(format!("%% UML {own} {}", stringify(&Value::Object(kept))));
    }
    lines
}

/// `mermaidCommunicationFormat.serialize`: the interaction beyond its lines in a comment.
pub(in crate::export) fn communication(diagram: &Value) -> Result<String, Fault> {
    checked(diagram)?;
    let mut lines = vec!["flowchart LR".to_string()];
    let title =
        crate::js::trim(&super::unbroken(text(diagram, "title").unwrap_or_default())).to_string();
    if !title.is_empty() {
        lines.push(format!("  accTitle: {title}"));
    }
    if let Some(outline) = diagram.get("communication") {
        let lifelines = list(outline, "lifelines").iter().filter_map(Value::as_str);
        let lifelines = lifelines.map(|id| Value::String(called(id))).collect();
        let outline = Map::from_iter([
            ("lifelines".to_string(), Value::Array(lifelines)),
            ("fragments".to_string(), outline["fragments"].clone()),
        ]);
        let outline = stringify(&Value::Object(outline));
        lines.push(format!("  %% UML interaction {outline}"));
    }
    let boxes = list(diagram, "elements").iter().flat_map(boxed);
    let links = list(diagram, "relationships").iter().flat_map(link);
    lines.extend(boxes.chain(links).map(|line| format!("  {line}")));
    Ok(lines.join("\n") + "\n")
}
