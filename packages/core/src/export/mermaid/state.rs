//! `uml/mermaidState.ts` of the model: a state machine (J105) as Mermaid's state diagram.

use std::collections::HashMap;

use serde_json::Value;

use super::super::checked;
use super::super::states::{Region, StateTree, is_end, is_start};
use super::super::words::{id, metaclass, text};
use super::{quotable, titled};
use crate::session::Fault;

/// A transition, `[*]` where it starts at the initial state of its region or ends at a final one.
fn transition(t: &Value, here: &HashMap<&str, &Value>) -> String {
    let end = |key: &str, open: fn(Option<&Value>) -> bool| {
        let id = text(t, key).unwrap_or_default();
        if open(here.get(id).copied()) {
            "[*]"
        } else {
            id
        }
    };
    let label = quotable(text(t, "label").unwrap_or_default());
    let label = match label.as_str() {
        "" => String::new(),
        label => format!(" : {label}"),
    };
    format!("{} --> {}{label}", end("from", is_start), end("to", is_end))
}

/// `writeState` of a state without regions.
fn simple(element: &Value, named: Option<&str>) -> Vec<String> {
    let id = id(element);
    let kind = text(&element["uml"], "kind").filter(|_| metaclass(element) == Some("Pseudostate"));
    if let Some(kind) = kind.filter(|kind| matches!(*kind, "choice" | "fork" | "join")) {
        let state = named.map_or_else(|| format!("state {id}"), str::to_string);
        return vec![format!("{state} <<{kind}>>")];
    }
    let description = quotable(text(element, "description").unwrap_or_default());
    if !description.is_empty() {
        let named = named.map(str::to_string);
        return (named.into_iter())
            .chain([format!("{id} : {description}")])
            .collect();
    }
    vec![named.unwrap_or(id).to_string()]
}

/// What is still to be written, the next last: by a list, as states nest to any depth.
enum Next {
    Region(usize, usize),
    State(usize, usize),
    Line(String),
}

/// `mermaidStateFormat.serialize`.
pub(in crate::export) fn write(diagram: &Value) -> Result<String, Fault> {
    checked(diagram)?;
    let tree = StateTree::of(diagram);
    let mut lines = Vec::new();
    let mut left = vec![Next::Region(0, 0)];
    while let Some(next) = left.pop() {
        match next {
            Next::Line(line) => lines.push(line),
            Next::Region(at, depth) => {
                let Region {
                    states,
                    transitions,
                    ..
                } = &tree.regions[at];
                let indent = "  ".repeat(depth);
                let elements = states.iter().map(|i| &tree.elements[*i]);
                let here: HashMap<&str, &Value> = elements.map(|e| (id(e), e)).collect();
                let transitions = transitions.iter().rev();
                left.extend(
                    transitions.map(|t| Next::Line(format!("{indent}{}", transition(t, &here)))),
                );
                let drawn = states.iter().rev().filter(|i| {
                    let element = Some(&tree.elements[**i]);
                    !tree.inside[**i].is_empty() || !(is_start(element) || is_end(element))
                });
                left.extend(drawn.map(|i| Next::State(*i, depth)));
            }
            Next::State(at, depth) => {
                let (element, regions) = (&tree.elements[at], &tree.inside[at]);
                let indent = "  ".repeat(depth);
                let name = quotable(text(element, "name").unwrap_or_default());
                let own = id(element);
                let named =
                    (!name.is_empty() && name != own).then(|| format!("state \"{name}\" as {own}"));
                if regions.is_empty() {
                    let said = simple(element, named.as_deref()).into_iter();
                    lines.extend(said.map(|line| format!("{indent}{line}")));
                    continue;
                }
                let state = named.unwrap_or_else(|| format!("state {own}"));
                lines.push(format!("{indent}{state} {{"));
                left.push(Next::Line(format!("{indent}}}")));
                for (nth, region) in regions.iter().enumerate().rev() {
                    left.push(Next::Region(*region, depth + 1));
                    if nth > 0 {
                        left.push(Next::Line(format!("{indent}  --")));
                    }
                }
            }
        }
    }
    Ok(titled(text(diagram, "title"), "stateDiagram-v2", lines))
}
