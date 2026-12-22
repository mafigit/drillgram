//! Mermaid's diagrams read for an import: C4 (`c4.rs`), a flowchart (`flowchart.rs`), a class
//! diagram (`class.rs`), a state diagram (`state.rs`), a sequence diagram (`sequence.rs`) and a
//! communication diagram as the export writes it, a flowchart with its interaction in a comment
//! (`communication.rs`). Each as the reference's reader of that name reads it, bugs included.

mod c4;
mod class;
mod communication;
mod flowchart;
mod front_matter;
mod sequence;
mod state;
mod text;

use serde_json::Value;

pub(super) use state::transition_of;

use super::pattern::{give_up, pattern};
use super::{Stop, validate};
use crate::js::inherited;

/// The diagram, and what was left out.
type Made = (Value, Vec<String>);

/// How deep boundaries, subgraphs, namespaces and states may stand in one another: the checks of a
/// diagram walk up from each box, as the reference's do.
const DEEPEST: usize = 1000;
/// How deep the blocks of an interaction may: what reads its fragments calls itself for each.
pub(super) const DEEPEST_FRAGMENT: usize = 100;

/// Stops a reading whose blocks stand deeper in one another than the core follows: at once, as what
/// it would build is read by functions that call themselves.
fn no_deeper(depth: usize, most: usize, what: &str) -> Result<(), Stop> {
    if depth > most {
        return Err(Stop::Unported(format!("{what} too deep in one another")));
    }
    Ok(())
}

/// `MERMAID_KINDS` (lib/pastedKind.ts): the kinds that are not read, each with its article.
fn not_read(word: &str) -> Option<(&'static str, &'static str)> {
    Some(match word {
        "erDiagram" => ("an", "entity relationship diagram"),
        "gantt" => ("a", "Gantt chart"),
        "mindmap" => ("a", "mind map"),
        "architecture-beta" => ("an", "architecture diagram"),
        "pie" => ("a", "pie chart"),
        "journey" => ("a", "user journey"),
        "gitGraph" => ("a", "Git graph"),
        "timeline" => ("a", "timeline"),
        "quadrantChart" => ("a", "quadrant chart"),
        "sankey-beta" => ("a", "Sankey diagram"),
        "xychart-beta" => ("an", "XY chart"),
        "block-beta" => ("a", "block diagram"),
        "packet-beta" => ("a", "packet diagram"),
        "kanban" => ("a", "Kanban board"),
        "zenuml" => ("a", "ZenUML diagram"),
        "radar-beta" => ("a", "radar chart"),
        "treemap-beta" => ("a", "treemap"),
        "requirementDiagram" => ("a", "requirement diagram"),
        _ => return None,
    })
}

/// `isFlowchart`, of the first statement.
fn is_flowchart(first: &str) -> bool {
    pattern!(r"^(flowchart(-elk)?|graph)(\s|;|$)").test(first)
}

/// A text of Mermaid's read whatever format was named; none for one that is none, given as another
/// format: that format's reader has it.
pub(super) fn read(format: &str, source: &str) -> Result<Option<Made>, Stop> {
    let first = text::first_statement(source);
    let word = text::kind_of(&first);
    if inherited(word) {
        give_up("a text that starts with the name of what every object of JavaScript has");
    }
    // `notWhatWasChosen`.
    if let Some((article, kind)) = not_read(word) {
        return Err(Stop::whole(format!(
            "This is a Mermaid {kind}. The import reads Mermaid flowcharts, class diagrams, sequence diagrams, state diagrams and C4 diagrams (C4Context, C4Container, C4Component, C4Dynamic, C4Deployment) and D2; {article} {kind} is not read yet."
        )));
    }
    if format == "d2" && c4::HEADERS.contains(&word) {
        return Err(Stop::whole(
            "This is a Mermaid C4 diagram, not D2: choose \"Mermaid\" in the import menu.",
        ));
    }
    let fence = pattern!(r"```mermaid\s*\n([\s\S]*?)```").exec(source);
    let unfenced = fence.as_ref().map_or(source, |found| found.or(1));
    let is_communication =
        || communication::has_outline(unfenced) && is_flowchart(&text::first_statement(unfenced));
    Ok(Some(if is_communication() {
        communication::read(unfenced)?
    } else if is_flowchart(&first) {
        flowchart::read(unfenced)?
    } else if pattern!(r"^classDiagram(-v2)?(\s|$)").test(&first) {
        class::read(unfenced)?
    } else if word == "sequenceDiagram" {
        sequence::read(unfenced)?
    } else if pattern!(r"^stateDiagram(-v2)?(\s|$)").test(&first) {
        state::read(unfenced)?
    } else if format == "mermaid" {
        c4::read(unfenced)?
    } else {
        return Ok(None);
    }))
}

/// A diagram made, held against the rules of a diagram as the reference's readers end.
fn checked(diagram: Value, left: Vec<Option<String>>) -> Result<Made, Stop> {
    match validate::problem(&diagram) {
        Some(problem) => Err(Stop::whole(problem)),
        None => Ok((diagram, left.into_iter().flatten().collect())),
    }
}

/// `the direction "LR"`: one other than top to bottom, which is how an import is laid out.
fn other_way(way: &str) -> Option<String> {
    let way = way.to_uppercase();
    (way != "TB" && way != "TD").then_some(way)
}
