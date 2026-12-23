//! The tools that bring boxes in from elsewhere (slice 4a of #119), as apps/web's `runAgentTool`
//! (lib/agentEditor.ts) runs them on a `sessionEditor`: an example of the catalogue (J90), and a
//! landscape gathered from the user's other workspaces and brought up to date (J99). The other
//! workspaces are the client's: it names them, and gives what those chosen say (`client.rs`).

use std::collections::HashSet;

use serde_json::{Value, json};

use super::client::Given;
use super::edit::{event, value};
use super::read::workspace_sources;
use super::schema::{Schema, object, parse_args};
use super::{Answered, ROOT_VIEW_ID, Session, refused};
use crate::describe::interaction_diagram;
use crate::overview::interaction_notation;

/// The tools `run` runs, in the reference's order.
#[cfg(test)]
pub(crate) const TOOLS: [&str; 3] = ["load_example", "gather_workspaces", "update_from_sources"];

/// Runs a tool of slice 4a; `None` for one that is not of it.
pub(crate) fn run(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    given: &Given,
) -> Option<Answered> {
    let ran = match tool {
        "load_example" => load_example(session, args, given),
        "gather_workspaces" => gather_workspaces(session, args, given),
        "update_from_sources" => update_from_sources(session, args, given),
        _ => return None,
    };
    Some(ran)
}

fn load_example(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    let schema = object(vec![(
        "example",
        Schema::Enum(crate::examples::EXAMPLE_IDS).optional(),
    )]);
    let args = parse_args("load_example", &schema, args)?;
    let example = args
        .get("example")
        .and_then(Value::as_str)
        .unwrap_or("bookshop");
    let edition = crate::examples::edition_of(example);
    let opened = session.opened()?;
    let view = opened.view();
    let change = if opened.workspace.model.objects.is_empty() {
        json!({ "type": "exampleLoaded", "example": example, "edition": edition })
    } else {
        // A workspace that has something: the example comes onto this view, beside what is there.
        if view.flow.is_some() || view.context.is_some() {
            return refused(
                "An example goes onto a diagram of boxes, not a flow or a System Context view. Open another view.",
            );
        }
        if let Some(drawn) = interaction_notation(view).and_then(interaction_diagram) {
            return refused(format!(
                "An example goes onto a diagram of boxes: a {drawn} draws an interaction, its cards are its lifelines. Open another view."
            ));
        }
        json!({ "type": "exampleAdded", "view": opened.view_id, "example": example, "edition": edition })
    };
    if session.commit(&change, given.at)? {
        Ok(json!({ "view_id": opened.view_id }))
    } else {
        Ok(json!({ "changed": false }))
    }
}

fn gather_workspaces(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    let schema = object(vec![(
        "workspaces",
        Schema::Array {
            item: Box::new(Schema::text(Some(1.0), 200.0)),
            min: Some(1.0),
            max: Some(50.0),
            refines: Vec::new(),
        },
    )]);
    let args = parse_args("gather_workspaces", &schema, args)?;
    let known = given.client.workspaces()?;
    let mut chosen = Vec::new();
    for asked in super::edit::texts(&args, "workspaces") {
        let found = known
            .iter()
            .find(|one| one.id == asked)
            .or_else(|| known.iter().find(|one| one.name == asked));
        let Some(found) = found else {
            let others: Vec<&str> = known.iter().map(|one| one.name.as_str()).collect();
            let others = others.join(", ");
            let others = if others.is_empty() { "none" } else { &others };
            return refused(format!(
                "Unknown workspace: {asked}. The others are: {others}."
            ));
        };
        chosen.push(json!({ "workspace": found.id, "name": found.name }));
    }
    bring_landscapes(session, &chosen, false, given)
}

fn update_from_sources(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    parse_args("update_from_sources", &object(vec![]), args)?;
    let chosen = workspace_sources(&session.opened()?.workspace);
    if chosen.is_empty() {
        return refused("Nothing was gathered from another workspace yet: use gather_workspaces.");
    }
    bring_landscapes(session, &chosen, true, given)
}

/// What the workspaces chosen say now, brought onto the Overview as one change: the sources the
/// workspace has after it, and the boxes linked to one of those chosen.
fn bring_landscapes(
    session: &mut Session,
    chosen: &[Value],
    update: bool,
    given: &Given,
) -> Answered {
    let said = given.client.landscapes(chosen)?;
    if !said.unread.is_empty() {
        return refused(format!(
            "Could not read {}: it is gone, or no longer shared with you.",
            said.unread.join(", ")
        ));
    }
    if !said.later.is_empty() {
        return refused(format!(
            "Could not read {}: it holds a change that this version of Drillgram cannot read.",
            said.later.join(", ")
        ));
    }
    if !said.broken.is_empty() {
        return refused(format!(
            "Could not read {}: something in Drillgram broke over it.",
            said.broken.join(", ")
        ));
    }
    let change = event(vec![
        ("type", Some(json!("workspacesGathered"))),
        ("view", Some(json!(ROOT_VIEW_ID))),
        ("sources", Some(json!(said.sources))),
        ("update", update.then(|| json!(true))),
    ]);
    if !session.commit(&change, given.at)? {
        return Ok(json!({ "changed": false }));
    }
    let from: HashSet<&str> = chosen
        .iter()
        .filter_map(|c| c["workspace"].as_str())
        .collect();
    let now = session.opened()?.workspace;
    let boxes: Vec<Value> = now
        .model
        .objects
        .iter()
        .filter(|o| {
            o.sources
                .iter()
                .flatten()
                .any(|link| from.contains(link.workspace.as_str()))
        })
        .map(value)
        .collect();
    Ok(json!({ "sources": workspace_sources(&now), "boxes": boxes }))
}
