//! What `export_diagram` writes as text (#105): the open view, or the whole workspace, to the letter as the
//! web's writers do (`packages/model`). In the full build alone: the web app has these in its own code.

mod d2;
pub(crate) mod llm;
mod members;
mod mermaid;
mod states;
mod views;
mod words;

use serde_json::Value;

use crate::import::refusal;
use crate::model::{View, Workspace};
use crate::scene::sequence::flow_sequence;
use crate::session::{Fault, diagram::exported_diagram};
use words::text;

/// `validateDiagram`: refused in its words what no writer writes.
fn checked(diagram: &Value) -> Result<(), Fault> {
    match refusal(diagram) {
        Ok(None) => Ok(()),
        Ok(Some(words)) => Err(Fault::Refused(words)),
        Err(why) => Err(Fault::Unported(why)),
    }
}

/// `refuseTimingDiagram`: neither Mermaid nor D2 has a timing diagram.
fn no_timing(diagram: &Value, format: &str) -> Result<(), Fault> {
    if text(diagram, "notation") != Some("umlTiming") {
        return Ok(());
    }
    let words = format!("{format} has no timing diagram: export it as PlantUML");
    Err(Fault::Refused(words))
}

/// `textOf` (apps/web export/text.ts) for Mermaid: a flow and an interaction as a sequence diagram, a state
/// machine, a class diagram and an activity in their own, any other view as C4's.
pub(crate) fn as_mermaid(ws: &Workspace, view: &View) -> Result<String, Fault> {
    if let Some((participants, steps)) = flow_sequence(ws, view) {
        return Ok(mermaid::sequence::flow(ws, view, &participants, &steps));
    }
    if let Some(states) = views::state_diagram(ws, view) {
        return mermaid::state::write(&states);
    }
    let diagram = exported_diagram(ws, view)?;
    if diagram.get("interaction").is_some() {
        return mermaid::sequence::write(&diagram);
    }
    if let Some(deployment) = views::deployment_diagram(ws, view) {
        return mermaid::c4::write(&deployment);
    }
    match text(&diagram, "notation") {
        Some("umlClass") => mermaid::class::write(&diagram),
        Some("umlActivity") => mermaid::graph::activity(&diagram),
        Some("umlCommunication") => mermaid::graph::communication(&diagram),
        _ => mermaid::c4::write(&diagram),
    }
}

/// `textOf` for D2: a flow and an interaction as a sequence diagram, any other view as its cards.
pub(crate) fn as_d2(ws: &Workspace, view: &View) -> Result<String, Fault> {
    if let Some((participants, steps)) = flow_sequence(ws, view) {
        return Ok(d2::sequence::flow(ws, view, &participants, &steps));
    }
    let diagram = exported_diagram(ws, view)?;
    if diagram.get("interaction").is_some() {
        return d2::sequence::write(&diagram);
    }
    d2::write(&diagram)
}
