//! The Mermaid the web writes (`export/text.ts` `textOf`): C4's diagrams (`c4.rs`), a class diagram and a state
//! diagram, a flowchart for an activity and for a communication diagram, a sequence diagram for a flow and for
//! an interaction.

pub(super) mod c4;
pub(super) mod class;
pub(super) mod graph;
pub(super) mod sequence;
pub(super) mod state;

use super::words::unbroken;

/// `quotable`: a text on one line with no double quote, as Mermaid can write it between quotes.
fn quotable(text: &str) -> String {
    crate::js::trim(&unbroken(&text.replace('"', "'"))).to_string()
}

/// `mermaidTitle`: a title as Mermaid's front matter writes it, in double quotes.
fn title_line(title: &str) -> String {
    let title = unbroken(title).replace('\\', "\\\\").replace('"', "\\\"");
    format!("title: \"{title}\"")
}

/// The lines under a header, and the title in a front matter.
fn titled(title: Option<&str>, header: &str, lines: Vec<String>) -> String {
    let title = title.map(quotable).filter(|title| !title.is_empty());
    let front = title.map(|title| format!("---\ntitle: {title}\n---\n"));
    let lines: String = lines.iter().map(|line| format!("  {line}\n")).collect();
    format!("{}{header}\n{lines}", front.unwrap_or_default())
}
