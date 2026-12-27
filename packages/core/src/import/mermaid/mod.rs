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

use super::pattern::pattern;
use super::{Stop, validate};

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

/// `notWhatWasChosen`: why a text is not read as the format named, when it plainly is something else.
pub(super) fn not_what_was_chosen(format: &str, source: &str) -> Option<String> {
    let first = text::first_statement(source);
    let word = text::kind_of(&first);
    if let Some((article, kind)) = not_read(word) {
        return Some(format!(
            "This is a Mermaid {kind}. The import reads Mermaid flowcharts, class diagrams, sequence diagrams, state diagrams and C4 diagrams (C4Context, C4Container, C4Component, C4Dynamic, C4Deployment) and D2; {article} {kind} is not read yet."
        ));
    }
    (format == "d2" && c4::HEADERS.contains(&word)).then(|| {
        "This is a Mermaid C4 diagram, not D2: choose \"Mermaid\" in the import menu.".into()
    })
}

/// A reader of one kind.
type Reader = fn(&str) -> Result<Made, Stop>;

/// `unfencedMermaid`: a text without the Markdown round its fence.
fn unfenced(source: &str) -> String {
    let fence = pattern!(r"```mermaid\s*\n([\s\S]*?)```").exec(source);
    fence.map_or(source, |found| found.or(1)).to_owned()
}

/// The reader of the kinds that are read whatever format was named: all but C4.
fn other_than_c4(source: &str, unfenced: &str) -> Option<Reader> {
    let first = text::first_statement(source);
    if communication::has_outline(unfenced) && is_flowchart(&text::first_statement(unfenced)) {
        Some(communication::read)
    } else if is_flowchart(&first) {
        Some(flowchart::read)
    } else if pattern!(r"^classDiagram(-v2)?(\s|$)").test(&first) {
        Some(class::read)
    } else if text::kind_of(&first) == "sequenceDiagram" {
        Some(sequence::read)
    } else if pattern!(r"^stateDiagram(-v2)?(\s|$)").test(&first) {
        Some(state::read)
    } else {
        None
    }
}

/// `isOtherMermaid`: whether a text is of a kind that is read whatever format was named.
pub(super) fn is_other_than_c4(source: &str) -> bool {
    other_than_c4(source, &unfenced(source)).is_some()
}

/// A text of Mermaid's read whatever format was named; none for one that is none, given as another
/// format: that format's reader has it.
pub(super) fn read(format: &str, source: &str) -> Result<Option<Made>, Stop> {
    if let Some(words) = not_what_was_chosen(format, source) {
        return Err(Stop::whole(words));
    }
    let unfenced = unfenced(source);
    match other_than_c4(source, &unfenced) {
        Some(read) => read(&unfenced).map(Some),
        None if format == "mermaid" => c4::read(&unfenced).map(Some),
        None => Ok(None),
    }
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
