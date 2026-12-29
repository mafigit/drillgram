//! `uml/plantumlState.ts` of the model: a state machine (J105), the regions of a composite state in its block.

use std::collections::HashMap;

use serde_json::Value;

use super::super::states::{StateTree, is_end, is_start};
use super::super::words::{id, metaclass, quotable, text};
use super::boxes::{labelled, name};

/// What is still to be written, the next last: by a list, as states nest to any depth.
enum Next {
    Region(usize, usize),
    State(usize, usize),
    Line(String),
}

fn stereotype(e: &Value) -> String {
    let kind = text(&e["uml"], "kind").filter(|_| metaclass(e) == Some("Pseudostate"));
    match kind {
        None | Some("initial") => String::new(),
        Some("shallowHistory") => " <<history>>".into(),
        Some("deepHistory") => " <<history*>>".into(),
        Some(kind) => format!(" <<{kind}>>"),
    }
}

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
    let label = labelled(text(t, "label").unwrap_or_default());
    format!("{} --> {}{label}", end("from", is_start), end("to", is_end))
}

pub(super) fn diagram(diagram: &Value) -> Vec<String> {
    let tree = StateTree::of(diagram);
    let mut lines = Vec::new();
    let mut left = vec![Next::Region(0, 0)];
    while let Some(next) = left.pop() {
        match next {
            Next::Line(line) => lines.push(line),
            Next::Region(at, depth) => {
                let (region, indent) = (&tree.regions[at], "  ".repeat(depth));
                let elements = region.states.iter().map(|i| &tree.elements[*i]);
                let here: HashMap<&str, &Value> = elements.map(|e| (id(e), e)).collect();
                let transitions = region.transitions.iter().rev();
                left.extend(
                    transitions.map(|t| Next::Line(format!("{indent}{}", transition(t, &here)))),
                );
                let drawn = region.states.iter().rev().filter(|i| tree.is_drawn(**i));
                left.extend(drawn.map(|i| Next::State(*i, depth)));
            }
            Next::State(at, depth) => {
                let (element, regions) = (&tree.elements[at], &tree.inside[at]);
                let indent = "  ".repeat(depth);
                let state = format!("{indent}state {}", name(element));
                if regions.is_empty() {
                    let said = quotable(text(element, "description").unwrap_or_default());
                    let said = labelled(&said);
                    lines.push(format!("{state}{}{said}", stereotype(element)));
                    continue;
                }
                lines.push(format!("{state} {{"));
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
    lines
}
