//! What `export_diagram` writes as text (#105): the open view, or the whole workspace, to the letter as the
//! web's writers do (`packages/model`). In the full build alone: the web app has these in its own code.

mod d2;
mod drawn;
pub(crate) mod llm;
mod members;
mod mermaid;
mod plantuml;
mod states;
mod views;
pub(crate) mod words;
mod xmi;

use std::collections::HashSet;

use serde_json::Value;

use crate::import::refusal;
use crate::model::{View, Workspace};
use crate::scene::{SceneInput, sequence::flow_sequence};
use crate::session::Fault;
use crate::session::diagram::{exported_diagram, exported_with_ids};
use words::{list, text};

/// `validateDiagram`: refused in its words what no writer writes.
pub(crate) fn checked(diagram: &Value) -> Result<(), Fault> {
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

/// The lifelines a message creates before anything else happens with them.
fn created<'v>(items: &'v [Value], found: &mut HashSet<&'v str>, seen: &mut HashSet<&'v str>) {
    for item in items {
        if item.get("kind").is_none() {
            for operand in list(item, "operands") {
                created(list(operand, "fragments"), found, seen);
            }
            continue;
        }
        let [from, to] = ["from", "to"].map(|end| text(item, end).unwrap_or_default());
        if text(item, "kind") == Some("create") && !seen.contains(to) && from != to {
            found.insert(to);
        }
        seen.extend([from, to]);
    }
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

/// `textOf` for PlantUML: a view in a notation it is written for, a state machine with all that is inside it.
pub(crate) fn as_plantuml(ws: &Workspace, view: &View) -> Result<String, Fault> {
    if view.flow.is_some() {
        return Err(Fault::Refused(
            "PlantUML is not written for a flow yet".into(),
        ));
    }
    match views::state_diagram(ws, view) {
        Some(states) => plantuml::write(&states),
        None => plantuml::write(&exported_diagram(ws, view)?),
    }
}

/// `sysmlFormat.serialize(sysmlDiagramOfView(ws, view))`: the model under the boxes of a view as SysML v2 text.
pub(crate) fn as_sysml(ws: &Workspace, view: &View) -> Result<String, Fault> {
    if flow_sequence(ws, view).is_some() {
        return Err(Fault::Refused("SysML v2 is not written for a flow.".into()));
    }
    crate::sysml_text::writing::write(ws, view)
}

/// `textOf` for XMI: the view as a UML model, with where it draws its boxes and lines.
pub(crate) fn as_xmi(ws: &Workspace, view: &View, input: &SceneInput) -> Result<String, Fault> {
    let (diagram, ids) = exported_with_ids(ws, view)?;
    let drawn = drawn::drawn_view_of(ws, view, input, &|id| ids.of_id(id))?;
    if view.flow.is_some() {
        return Err(Fault::Refused("XMI is not written for a flow yet".into()));
    }
    checked(&diagram)?;
    xmi::write(diagram, &drawn)
}
