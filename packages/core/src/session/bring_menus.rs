//! What brings boxes in from the examples (J90) and from other workspaces (J99) says and offers on the
//! open view, for a native editor (#105): the entries of "Import", when they are offered, the words of
//! their dialogs, what the list of other workspaces shows, and what could not be read (apps/web
//! `session/bringMenus.ts`). The tools that bring them in are `bring.rs`, whose refusals are an agent's.

use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::read::workspace_sources;
use super::{Fault, ROOT_VIEW_ID};
use crate::describe::interaction_diagram;
use crate::js;
use crate::model::{View, Workspace};
use crate::overview::interaction_notation;

const GROUP: &str = "Examples and workspaces";

/// `exampleRefused`: why no example can come onto a view, beside what is there; none where it can.
fn example_refused(view: &View) -> Option<String> {
    let why = if view.flow.is_some() {
        "a flow shows its steps".to_string()
    } else if let Some(drawing) = interaction_notation(view).and_then(interaction_diagram) {
        format!("a {drawing} draws an interaction, its cards are its lifelines")
    } else if view.context.is_some() {
        "a System Context view fills itself".to_string()
    } else {
        return None;
    };
    Some(format!(
        "An example goes onto a diagram of boxes: {why}. Open another view and add it there."
    ))
}

/// `examplesMenu`: `{entry, title, says, here, refused?}`.
pub(super) fn examples(ws: &Workspace, view: &View) -> Value {
    let here = ws.model.objects.is_empty();
    let goes = if here {
        "The one you add fills this workspace; Undo takes it back."
    } else {
        "The one you add comes onto this diagram, beside what is there; Undo takes it back."
    };
    let mut menu = json!({
        "entry": { "label": "Examples", "hint": "C4, AWS, Google Cloud", "group": GROUP },
        "title": "Examples",
        "says": format!("Whole sets of diagrams to build on. {goes}"),
        "here": here,
    });
    if !here && let Some(refused) = example_refused(view) {
        menu["refused"] = json!(refused);
    }
    menu
}

/// A workspace of the user's, as the client lists them.
#[derive(Deserialize)]
struct Known {
    id: String,
    name: String,
}

#[derive(Deserialize)]
struct GatherAsked {
    guest: bool,
    /// The open workspace, which is no source of its own.
    current: String,
    workspaces: Vec<Known>,
}

/// What was asked, or that it lacks something an answer goes by.
fn asked_for<T: serde::de::DeserializeOwned>(asked: &Value, needs: &str) -> Result<T, Fault> {
    js::read(asked).ok_or_else(|| Fault::Refused(format!("This is asked with {needs}.")))
}

/// `gatherMenu`, where `gatherOffered`: on the Overview and not to a guest; else `null`.
pub(super) fn gather(ws: &Workspace, view: &View, asked: &Value) -> Result<Value, Fault> {
    let asked: GatherAsked = asked_for(
        asked,
        "guest, current (the open workspace's id) and workspaces (id and name of each)",
    )?;
    if view.id != ROOT_VIEW_ID || asked.guest {
        return Ok(Value::Null);
    }
    let sources = workspace_sources(ws);
    let others: Vec<&Known> = (asked.workspaces.iter())
        .filter(|one| one.id != asked.current)
        .collect();
    let mut menu = Map::new();
    menu.insert(
        "entry".into(),
        json!({ "label": "From other workspaces", "hint": "Their people and systems, here", "group": GROUP }),
    );
    menu.insert("title".into(), json!("Import from other workspaces"));
    menu.insert("says".into(), json!("The people and software systems on the Overview of each workspace come here as linked boxes, with what connects them. Their names and descriptions stay theirs; Undo takes it back."));
    let listed = others.iter().map(|one| {
        let gathered = sources.iter().any(|source| source["workspace"] == one.id);
        json!({ "id": one.id, "name": one.name, "gathered": gathered })
    });
    menu.insert("workspaces".into(), listed.collect());
    if others.is_empty() {
        menu.insert("none".into(), json!({
            "says": "There is no other workspace to gather from yet. Give each team a workspace of its own, its people and systems on its Overview; then gather them here.",
            "make": "New workspace",
        }));
    }
    // Read again under the name it has now; one that is gone keeps the one it had.
    let read = sources.iter().map(|source| {
        let now = (others.iter().find(|one| source["workspace"] == one.id))
            .map_or_else(|| source["name"].clone(), |one| json!(one.name));
        json!({ "workspace": source["workspace"], "name": source["name"], "now": now })
    });
    menu.insert("sources".into(), read.collect());
    menu.insert(
        "words".into(),
        json!({
            "workspaces": "Workspaces",
            "gathered": "gathered",
            "sources": "Sources",
            "update": "Update from sources",
            "gather": "Gather",
            "unlisted": "The list of workspaces could not be read. Try again in a moment.",
        }),
    );
    Ok(Value::Object(menu))
}

#[derive(Deserialize)]
struct Gathered {
    /// How many workspaces gave something.
    read: usize,
    unread: Vec<String>,
    later: Option<Vec<String>>,
    broken: Option<Vec<String>>,
}

/// `gatherSaid`: `{cards, problem?}`, a card for each way a workspace was not read.
pub(super) fn gather_said(asked: &Value) -> Result<Value, Fault> {
    let asked: Gathered = asked_for(
        asked,
        "read (how many were) and unread (the names of those gone)",
    )?;
    let stays = "What came from it stays as it was.";
    let mut cards = Vec::new();
    if !asked.unread.is_empty() {
        let names = asked.unread.join(", ");
        cards.push(format!(
            "{names} could not be read: it is gone, or no longer shared with you. {stays}"
        ));
    }
    if let Some(later) = &asked.later {
        let (names, hold) = (
            later.join(", "),
            if later.len() > 1 { "hold" } else { "holds" },
        );
        cards.push(format!(
            "{names} {hold} a change that this version of Drillgram cannot read. {stays}"
        ));
    }
    if let Some(broken) = &asked.broken {
        let names = broken.join(", ");
        cards.push(format!(
            "{names} could not be read: something in Drillgram broke over it. {stays}"
        ));
    }
    let mut said = json!({ "cards": cards });
    if asked.read == 0 {
        said["problem"] = json!("No workspace could be read. Try again in a moment.");
    }
    Ok(said)
}
