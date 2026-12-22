//! What people of a room say to each other, looked at before it is believed (apps/web
//! collab/session.ts), and what is shown of them (selection.ts, name.ts).

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::js;

const MAX_NAME: usize = 40;
/// A selection names this many cards at most: more is nobody's selection.
const MAX_SELECTED: usize = 1000;
/// The longest id of a view or a card.
const MAX_ID: usize = 200;
/// A guest writes this many entries at once at most.
const MAX_BATCH: usize = 500;
const MAX_ENTRY_ID: usize = 100;

/// The colours people get, in the order they come: the line colours, red last (it also says
/// "wrong").
pub(super) const PEOPLE_COLOURS: [&str; 8] = [
    "blue", "pink", "green", "orange", "purple", "teal", "yellow", "red",
];

/// Somebody in a room. `role`: what they may do, where a server says.
#[derive(Clone, Debug, Serialize)]
pub(super) struct Person {
    pub id: String,
    pub name: String,
    pub colour: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
}

/// `tidyName`: a name as somebody typed it, fit to be shown: no edges of blanks, not endless,
/// never empty.
pub(super) fn tidy_name(typed: Option<&str>) -> String {
    let name = js::collapse_spaces(js::trim(typed.unwrap_or_default()));
    let name: String = name.chars().take(MAX_NAME).collect();
    if name.is_empty() {
        "Guest".into()
    } else {
        name
    }
}

fn is_id(said: &Value) -> bool {
    said.as_str().is_some_and(|id| js::length(id) <= MAX_ID)
}

/// `selectionOf`: cards of one diagram, by their ids.
pub(super) fn selection_of(said: &Value) -> Option<Value> {
    let (view, cards) = (said.get("view")?, said.get("cards")?.as_array()?);
    let fine = is_id(view) && (1..=MAX_SELECTED).contains(&cards.len()) && cards.iter().all(is_id);
    fine.then(|| json!({ "view": view, "cards": cards }))
}

/// `pointerOf`: where a pointer is, on which diagram.
pub(super) fn pointer_of(said: &Value) -> Option<Value> {
    let (view, x, y) = (said.get("view")?, said.get("x")?, said.get("y")?);
    (is_id(view) && x.is_number() && y.is_number()).then(|| json!({ "view": view, "x": x, "y": y }))
}

/// `entriesOf`: what a guest may write, and another browser say it wrote: changes, comments, steps
/// along the timeline and a version restored. Clearing is the host's.
pub(super) fn entries_of(said: Option<&Value>) -> Option<&Vec<Value>> {
    let entries = said?.as_array()?;
    let fine = (1..=MAX_BATCH).contains(&entries.len())
        && entries.iter().all(|entry| {
            let id = entry.get("id").and_then(Value::as_str);
            let kind = entry.get("type").and_then(Value::as_str);
            id.is_some_and(|id| js::length(id) <= MAX_ENTRY_ID)
                && matches!(kind, Some("change" | "comment" | "wentTo" | "restored"))
        });
    fine.then_some(entries)
}

/// What a message says of `at`: not at all (nowhere, nothing selected), or what `read` makes of
/// it; none where that is nothing: the message is not taken.
pub(super) fn place(message: &Value, read: fn(&Value) -> Option<Value>) -> Option<Option<Value>> {
    match message.get("at") {
        None => Some(None),
        Some(at) => read(at).map(Some),
    }
}

/// `{do, from, at?}`: where somebody points, or what they have selected; nowhere without `at`.
pub(super) fn shown(what: &str, from: &str, at: Option<Value>) -> Value {
    let mut shown = json!({ "do": what, "from": from });
    if let Some(at) = at {
        shown["at"] = at;
    }
    shown
}

#[derive(Deserialize)]
pub(super) struct Shown {
    /// Who is there, in the order the server has them.
    people: Vec<Somebody>,
    /// What each of them has selected, by person.
    selections: Map<String, Value>,
    /// This client.
    you: String,
    /// The diagram open here.
    view: String,
}

#[derive(Deserialize)]
struct Somebody {
    id: String,
}

/// `selectionsShown`: each card of the open diagram that another person has selected, with that
/// person (their place among the people), never one's own.
pub(super) fn selections_shown(asked: &Shown) -> Value {
    let mut shown = Vec::new();
    for (at, person) in asked.people.iter().enumerate() {
        let Some(selection) = asked.selections.get(&person.id) else {
            continue;
        };
        if person.id == asked.you || selection["view"] != asked.view.as_str() {
            continue;
        }
        let cards = selection["cards"].as_array().into_iter().flatten();
        let mut seen = HashSet::new();
        for card in cards.filter_map(Value::as_str) {
            if seen.insert(card) {
                shown.push(json!({ "person": at, "card": card }));
            }
        }
    }
    Value::Array(shown)
}
