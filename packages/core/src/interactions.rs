//! The interactions of a workspace (J107, J112, J115), as `uml/sequenceDiagram.ts`,
//! `uml/interaction.ts` and `uml/timing.ts` keep them after every change.
//!
//! An interaction is the workspace's, by an id (`Workspace.interactions`); a view shows one by
//! naming that id (`View.interaction`), and its cards are the interaction's lifelines. They stay
//! JSON (`Value`), walked as JavaScript walks them: what is not shaped as the model writes it (a
//! lifeline without its box's id, fragments that are no list) is not ported, never guessed.

use std::borrow::Cow;
use std::collections::HashSet;

use serde_json::{Map, Value, json};

use crate::boxes::{self, PointArg, is_sticky_note};
use crate::event::{Applied, NotApplied};
use crate::model::{Record, View, Workspace};

/// `INTERACTION_NOTATIONS`: the notations that draw an interaction.
pub const INTERACTION_NOTATIONS: &[&str] = &["umlSequence", "umlCommunication", "umlTiming"];

fn unported(what: &str) -> NotApplied {
    NotApplied::Unported(format!("an interaction {what}"))
}

/// `keptInteractionsAfter`: the interactions go along with a change made by the model's functions,
/// which do not know them, and every view of one is kept to it (`kept_interactions`).
pub fn kept_interactions_after<'a>(
    before: &Workspace,
    after: Cow<'a, Workspace>,
) -> Applied<Cow<'a, Workspace>> {
    if after.interactions.is_some() || before.interactions.is_none() {
        return kept_interactions(after);
    }
    let mut carried = after.into_owned();
    carried.interactions = before.interactions.clone();
    kept_interactions(Cow::Owned(carried))
}

/// The cards of a view that are lifelines, in their order there: not its sticky notes.
fn lifeline_cards(ws: &Workspace, view: &View) -> Vec<String> {
    view.positions
        .keys()
        .filter(|id| !is_sticky_note(boxes::object(ws, id)))
        .cloned()
        .collect()
}

/// The boxes of an interaction's lifelines, in their order (`lifelines.map((l) => l.object)`).
fn lifeline_objects(interaction: &Value) -> Applied<Vec<String>> {
    interaction
        .get("lifelines")
        .and_then(Value::as_array)
        .ok_or_else(|| unported("without a list of lifelines"))?
        .iter()
        .map(|lifeline| {
            lifeline
                .get("object")
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| unported("with a lifeline of no box"))
        })
        .collect()
}

/// `keptInteractions`: every interaction as the cards of its views and the model say now, and
/// every view of one with its lifelines as its cards. A lifeline stays while each view of its
/// interaction has its card and its box is there; a card that is no lifeline on one view is a new
/// lifeline, last; then each view gets the cards it lacks and loses those of no lifeline. A
/// message forgets a connection that is gone. The same workspace when nothing changes.
pub fn kept_interactions(ws: Cow<'_, Workspace>) -> Applied<Cow<'_, Workspace>> {
    let Some(all) = ws.interactions.clone() else {
        return Ok(ws);
    };
    let objects: HashSet<String> = ws.model.objects.iter().map(|o| o.id.clone()).collect();
    let connections: HashSet<String> = ws.model.connections.iter().map(|c| c.id.clone()).collect();
    let mut next = ws;
    let mut moved = false;
    let mut interactions: Option<Record<Value>> = None;
    for (id, interaction) in &all {
        // The views as they are now: each is changed in its own turn only.
        let showing: Vec<View> = next
            .views
            .iter()
            .filter(|view| view.interaction.as_deref() == Some(id.as_str()))
            .cloned()
            .collect();
        let cards: Vec<Vec<String>> = showing.iter().map(|v| lifeline_cards(&next, v)).collect();
        let had = lifeline_objects(interaction)?;
        let mut lifelines: Vec<String> = had
            .iter()
            .filter(|object| {
                objects.contains(*object) && cards.iter().all(|on| on.contains(object))
            })
            .cloned()
            .collect();
        let mut seen: HashSet<&str> = HashSet::new();
        for object in cards.iter().flatten() {
            if seen.insert(object) && !had.contains(object) {
                lifelines.push(object.clone());
            }
        }
        if let Some(kept) = kept_interaction(interaction, &lifelines, &connections)? {
            interactions
                .get_or_insert_with(|| all.clone())
                .insert(id.clone(), kept);
        }
        for view in &showing {
            let on = lifeline_cards(&next, view);
            let off: Vec<String> = on
                .iter()
                .filter(|object| !lifelines.contains(object))
                .cloned()
                .collect();
            if !off.is_empty()
                && let Cow::Owned(taken) = boxes::take_cards_off(&next, &view.id, &off)
            {
                next = Cow::Owned(taken);
                moved = true;
            }
            for object in lifelines.iter().filter(|object| !on.contains(object)) {
                if let Cow::Owned(placed) =
                    boxes::place_object(&next, &view.id, object, PointArg::None)?
                {
                    next = Cow::Owned(placed);
                    moved = true;
                }
            }
        }
    }
    if !moved && interactions.is_none() {
        return Ok(next);
    }
    let mut out = next.into_owned();
    out.interactions = Some(interactions.unwrap_or(all));
    Ok(Cow::Owned(out))
}

/// `keptInteraction`: an interaction with `cards` as its lifelines, those it had first in their
/// order, the others after them; a message between what is no lifeline goes, a message forgets a
/// connection that is gone, a fragment covers only lifelines; then `keptTiming`. `None` when
/// nothing changes.
fn kept_interaction(
    interaction: &Value,
    cards: &[String],
    connections: &HashSet<String>,
) -> Applied<Option<Value>> {
    let Some(fields) = interaction.as_object() else {
        return Err(unported("that is no object"));
    };
    let old = interaction
        .get("lifelines")
        .and_then(Value::as_array)
        .ok_or_else(|| unported("without a list of lifelines"))?;
    let object_of = lifeline_object;
    let on: HashSet<&str> = cards.iter().map(String::as_str).collect();
    let kept: Vec<&Value> = old
        .iter()
        .filter(|l| object_of(l).is_some_and(|o| on.contains(o)))
        .collect();
    let known: HashSet<&str> = kept.iter().filter_map(|l| object_of(l)).collect();
    let mut lifelines: Vec<Value> = kept.into_iter().cloned().collect();
    lifelines.extend(
        cards
            .iter()
            .filter(|id| !known.contains(id.as_str()))
            .map(|id| json!({ "object": id })),
    );
    let stays: HashSet<String> = lifelines
        .iter()
        .filter_map(|l| object_of(l).map(str::to_string))
        .collect();
    let mut changed = lifelines.len() != old.len()
        || lifelines
            .iter()
            .enumerate()
            .any(|(i, l)| object_of(l) != old.get(i).and_then(object_of));
    let fragments = interaction
        .get("fragments")
        .ok_or_else(|| unported("without a list of fragments"))?;
    let fragments = map_tree(fragments, &mut |fragment| {
        kept_fragment(fragment, &stays, connections, &mut changed)
    })?;
    let mut fields = fields.clone();
    if changed {
        fields.insert("lifelines".into(), Value::Array(lifelines));
        fields.insert("fragments".into(), Value::Array(fragments));
    }
    // A timing diagram's state changes and constraints (J115) go with their lifelines.
    let timed = kept_timing(&mut fields, &stays)?;
    Ok((changed || timed).then_some(Value::Object(fields)))
}

/// One fragment of the tree after `keptInteraction`: none for a message that goes.
fn kept_fragment(
    fragment: Map<String, Value>,
    stays: &HashSet<String>,
    connections: &HashSet<String>,
    changed: &mut bool,
) -> Applied<Option<Map<String, Value>>> {
    let stays_has = |value: Option<&Value>| {
        value
            .and_then(Value::as_str)
            .is_some_and(|id| stays.contains(id))
    };
    if !is_message(&fragment) {
        // `!f.covers`: what is falsy covers what its messages cover.
        let Some(covers) = fragment
            .get("covers")
            .filter(|c| crate::event::truthy(Some(c)))
        else {
            return Ok(Some(fragment));
        };
        let Some(covers) = covers.as_array() else {
            return Err(unported("with a fragment that covers what is no list"));
        };
        if covers.iter().all(|id| stays_has(Some(id))) {
            return Ok(Some(fragment));
        }
        *changed = true;
        let left: Vec<Value> = covers
            .iter()
            .filter(|id| stays_has(Some(id)))
            .cloned()
            .collect();
        let mut rest = fragment;
        rest.shift_remove("covers");
        if !left.is_empty() {
            rest.insert("covers".into(), Value::Array(left));
        }
        return Ok(Some(rest));
    }
    if !stays_has(fragment.get("from")) || !stays_has(fragment.get("to")) {
        *changed = true;
        return Ok(None);
    }
    // `f.connection !== undefined && !connections.has(f.connection)`.
    if let Some(connection) = fragment.get("connection")
        && !connection.as_str().is_some_and(|c| connections.contains(c))
    {
        *changed = true;
        let mut rest = fragment;
        rest.shift_remove("connection");
        return Ok(Some(rest));
    }
    Ok(Some(fragment))
}

/// The box of a lifeline, when it names one.
fn lifeline_object(lifeline: &Value) -> Option<&str> {
    lifeline.get("object").and_then(Value::as_str)
}

/// The fields of a fragment, as JSON keeps them.
type Fields = Map<String, Value>;

/// `isMessage`: `'kind' in fragment`.
fn is_message(fragment: &Map<String, Value>) -> bool {
    fragment.contains_key("kind")
}

/// `mapTree`: the fragments with each changed by `change`, those inside a combined fragment's
/// operands first; what `change` gives none of goes.
fn map_tree(
    fragments: &Value,
    change: &mut dyn FnMut(Fields) -> Applied<Option<Fields>>,
) -> Applied<Vec<Value>> {
    let Some(fragments) = fragments.as_array() else {
        return Err(unported("with fragments that are no list"));
    };
    let mut out = Vec::with_capacity(fragments.len());
    for fragment in fragments {
        let Some(fields) = fragment.as_object() else {
            return Err(unported("with a fragment that is no object"));
        };
        let mut inner = fields.clone();
        if !is_message(fields) {
            let Some(operands) = fields.get("operands").and_then(Value::as_array) else {
                return Err(unported(
                    "with a combined fragment without a list of operands",
                ));
            };
            let mut mapped = Vec::with_capacity(operands.len());
            for operand in operands {
                // `{ ...operand, fragments: mapTree(operand.fragments, change) }`.
                let mut copy = operand.as_object().cloned().unwrap_or_default();
                let inside = operand.get("fragments").unwrap_or(&Value::Null);
                copy.insert("fragments".into(), Value::Array(map_tree(inside, change)?));
                mapped.push(Value::Object(copy));
            }
            inner.insert("operands".into(), Value::Array(mapped));
        }
        if let Some(kept) = change(inner)? {
            out.push(Value::Object(kept));
        }
    }
    Ok(out)
}

/// A list an interaction may have (`interaction.stateChanges ?? []`): its items, none for what is absent.
fn list_of<'v>(fields: &'v Map<String, Value>, key: &str) -> Applied<&'v [Value]> {
    match fields.get(key) {
        None | Some(Value::Null) => Ok(&[]),
        Some(Value::Array(items)) => Ok(items),
        Some(_) => Err(unported(&format!("whose {key} are no list"))),
    }
}

/// `keptTiming`: the state changes and constraints of the lifelines that stay, the state changes
/// in the order of their times. Whether anything went.
fn kept_timing(fields: &mut Map<String, Value>, stays: &HashSet<String>) -> Applied<bool> {
    let of_stays = |item: &Value| -> Applied<bool> {
        if !item.is_object() {
            return Err(unported(
                "with a state change or constraint that is no object",
            ));
        }
        Ok(item
            .get("lifeline")
            .and_then(Value::as_str)
            .is_some_and(|l| stays.contains(l)))
    };
    let keep = |items: &[Value]| -> Applied<Vec<Value>> {
        let mut kept = Vec::new();
        for item in items {
            if of_stays(item)? {
                kept.push(item.clone());
            }
        }
        Ok(kept)
    };
    let changes = list_of(fields, "stateChanges")?;
    let kept_changes = keep(changes)?;
    let changes_went = kept_changes.len() != changes.len();
    let constraints = list_of(fields, "timeConstraints")?;
    let kept_constraints = keep(constraints)?;
    let constraints_went = kept_constraints.len() != constraints.len();
    if changes_went {
        // `withStateChanges`: sorted by `at`, a stable sort; a time that is no number is not ported.
        let mut timed: Vec<(f64, Value)> = Vec::with_capacity(kept_changes.len());
        for change in kept_changes {
            let at = change
                .get("at")
                .and_then(Value::as_f64)
                .ok_or_else(|| unported("with a state change at no time"))?;
            timed.push((at, change));
        }
        timed.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
        fields.shift_remove("stateChanges");
        if !timed.is_empty() {
            let sorted = timed.into_iter().map(|(_, change)| change).collect();
            fields.insert("stateChanges".into(), Value::Array(sorted));
        }
    }
    if constraints_went {
        fields.shift_remove("timeConstraints");
        if !kept_constraints.is_empty() {
            fields.insert("timeConstraints".into(), Value::Array(kept_constraints));
        }
    }
    Ok(changes_went || constraints_went)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn keeps_an_interaction_as_it_is_when_its_cards_are_its_lifelines() {
        let interaction = json!({ "lifelines": [{ "object": "a" }, { "object": "b" }], "fragments": [
            { "id": "m1", "kind": "sync", "from": "a", "to": "b", "text": "go()" }
        ] });
        let kept = kept_interaction(&interaction, &ids(&["a", "b"]), &HashSet::new()).unwrap();
        assert_eq!(kept, None);
    }

    #[test]
    fn takes_a_message_along_with_its_lifeline_and_frees_a_fragment_of_it() {
        let interaction = json!({ "lifelines": [{ "object": "a" }, { "object": "b", "timeline": "value" }, { "object": "c" }], "fragments": [
            { "id": "f1", "operator": "alt", "covers": ["a", "c"], "operands": [{ "guard": "ok", "fragments": [
                { "id": "m1", "kind": "sync", "from": "a", "to": "c", "text": "x" },
                { "id": "m2", "kind": "sync", "from": "a", "to": "b", "text": "y", "connection": "gone" }
            ] }] }
        ], "stateChanges": [
            { "id": "s1", "lifeline": "c", "at": 1, "state": "On" },
            { "id": "s2", "lifeline": "b", "at": 3, "state": "Off" },
            { "id": "s3", "lifeline": "a", "at": 2, "state": "On" }
        ] });
        let kept = kept_interaction(&interaction, &ids(&["a", "b"]), &HashSet::new())
            .unwrap()
            .unwrap();
        assert_eq!(
            kept,
            json!({ "lifelines": [{ "object": "a" }, { "object": "b", "timeline": "value" }], "fragments": [
                { "id": "f1", "operator": "alt", "covers": ["a"], "operands": [{ "guard": "ok", "fragments": [
                    { "id": "m2", "kind": "sync", "from": "a", "to": "b", "text": "y" }
                ] }] }
            ], "stateChanges": [
                { "id": "s3", "lifeline": "a", "at": 2, "state": "On" },
                { "id": "s2", "lifeline": "b", "at": 3, "state": "Off" }
            ] })
        );
    }
}
