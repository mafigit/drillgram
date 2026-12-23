//! What a UML timing diagram (J115) adds to an interaction, as `uml/timing.ts` changes it: state
//! changes (at a time, a lifeline enters a state; kept in the order of time), duration and time
//! constraints, and how a lifeline's band is drawn. The interaction stays JSON (`interactions.rs`).

use std::collections::HashSet;

use serde_json::{Value, json};

use crate::event::{Applied, NotApplied};
use crate::interactions::{Fields, has_lifeline, is_time, next_numbered, number_after, unported};
use crate::js;

/// `TIMELINE_STYLES`: a state line, or a value lifeline.
const TIMELINE_STYLES: &[&str] = &["state", "value"];

/// Whether the state changes and constraints of an interaction are shaped as the model writes
/// them: lists of objects with ids and the lifelines they are of; a state change at a time with
/// its state, a constraint from a time with its text.
pub(crate) fn shaped_timing(fields: &Fields) -> Applied<()> {
    for key in ["stateChanges", "timeConstraints"] {
        let Some(list) = fields.get(key) else {
            continue;
        };
        let Some(items) = list.as_array() else {
            return Err(unported("whose state changes or constraints are no list"));
        };
        let well = items.iter().all(|item| {
            let text = |k: &str| item.get(k).is_some_and(Value::is_string);
            let number = |k: &str| item.get(k).is_some_and(Value::is_number);
            text("id")
                && text("lifeline")
                && if key == "stateChanges" {
                    number("at") && text("state")
                } else {
                    number("from") && item.get("to").is_none_or(Value::is_number) && text("text")
                }
        });
        if !well {
            return Err(unported(
                "with a state change or constraint not as the model writes one",
            ));
        }
    }
    Ok(())
}

/// The items of a list of the interaction: none where it has none (after `shaped`).
fn list<'v>(interaction: &'v Value, key: &str) -> &'v [Value] {
    interaction
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

fn at(item: &Value, key: &str) -> f64 {
    item.get(key).and_then(Value::as_f64).unwrap_or(f64::NAN)
}

fn text_of<'v>(item: &'v Value, key: &str) -> Option<&'v str> {
    item.get(key).and_then(Value::as_str)
}

/// `withStateChanges`: these state changes in the order of their times (the same time: as they
/// were); none left out.
fn with_state_changes(fields: &mut Fields, changes: Vec<Value>) {
    let mut sorted = changes;
    // A stable sort, as `a.at - b.at || a.i - b.i` sorts.
    js::sort_by(&mut sorted, |a, b| {
        at(a, "at")
            .partial_cmp(&at(b, "at"))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    fields.shift_remove("stateChanges");
    if !sorted.is_empty() {
        fields.insert("stateChanges".into(), Value::Array(sorted));
    }
}

/// `withConstraints`.
fn with_constraints(fields: &mut Fields, constraints: Vec<Value>) {
    fields.shift_remove("timeConstraints");
    if !constraints.is_empty() {
        fields.insert("timeConstraints".into(), Value::Array(constraints));
    }
}

/// The interaction's fields, to change.
fn fields_of(interaction: &Value) -> Fields {
    interaction.as_object().cloned().unwrap_or_default()
}

/// `nextId` of timing.ts: past every number of an id `s1`, `c2`, …
fn next_id(items: &[Value], prefix: &str) -> Applied<String> {
    let numbers: Vec<f64> = items
        .iter()
        .map(|item| text_of(item, "id").map_or(0.0, |id| number_after(id, prefix)))
        .collect();
    next_numbered(prefix, numbers.into_iter())
}

/// `keptTiming`: the state changes and constraints of the lifelines that stay, the state changes
/// in the order of their times. Whether anything went.
pub(crate) fn kept_timing(fields: &mut Fields, stays: &HashSet<String>) -> bool {
    let of_stays = |item: &&Value| text_of(item, "lifeline").is_some_and(|l| stays.contains(l));
    let take = |fields: &Fields, key: &str| -> (Vec<Value>, usize) {
        let items = fields
            .get(key)
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice);
        (
            items.iter().filter(of_stays).cloned().collect(),
            items.len(),
        )
    };
    let (changes, had_changes) = take(fields, "stateChanges");
    let (constraints, had_constraints) = take(fields, "timeConstraints");
    let changes_went = changes.len() != had_changes;
    let constraints_went = constraints.len() != had_constraints;
    if changes_went {
        with_state_changes(fields, changes);
    }
    if constraints_went {
        with_constraints(fields, constraints);
    }
    changes_went || constraints_went
}

/// `addStateChange`: from a time on, a lifeline is in a state: a new state change, or the state
/// of the one its lifeline has at that time changed. Refused for what is no lifeline, an empty
/// state and a time that is none.
pub fn add_state_change(
    interaction: &Value,
    lifeline: Option<&Value>,
    time: Option<&Value>,
    state: Option<&Value>,
) -> Applied<Option<Value>> {
    let state = state
        .and_then(Value::as_str)
        .map(js::trim)
        .unwrap_or_default();
    if state.is_empty() || !is_time(time) || !has_lifeline(interaction, lifeline) {
        return Ok(None);
    }
    let lifeline = lifeline.and_then(Value::as_str);
    let when = time.and_then(Value::as_f64).unwrap_or(f64::NAN);
    let changes = list(interaction, "stateChanges");
    let there = changes
        .iter()
        .position(|c| text_of(c, "lifeline") == lifeline && at(c, "at") == when);
    let mut fields = fields_of(interaction);
    let mut next = changes.to_vec();
    match there {
        Some(i) if text_of(&changes[i], "state") == Some(state) => return Ok(None),
        Some(i) => {
            next[i]["state"] = json!(state);
        }
        None => next.push(json!({
            "id": next_id(changes, "s")?,
            "lifeline": lifeline,
            "at": time.cloned().unwrap_or_default(),
            "state": state,
        })),
    }
    with_state_changes(&mut fields, next);
    Ok(Some(Value::Object(fields)))
}

/// `editStateChange`: a state change at another time, or in another state. Refused onto the time
/// of another of its lifeline.
pub fn edit_state_change(
    interaction: &Value,
    id: Option<&Value>,
    time: Option<&Value>,
    state: Option<&Value>,
) -> Applied<Option<Value>> {
    let all = list(interaction, "stateChanges");
    let id = id.and_then(Value::as_str);
    let Some(index) = all
        .iter()
        .position(|c| id.is_some() && text_of(c, "id") == id)
    else {
        return Ok(None);
    };
    let old = &all[index];
    // `changes.at ?? old.at`, `(changes.state ?? old.state).trim()`.
    let time = match time {
        None | Some(Value::Null) => old.get("at"),
        said => said,
    };
    let state = match state {
        None | Some(Value::Null) => text_of(old, "state").unwrap_or_default(),
        Some(Value::String(said)) => said.as_str(),
        Some(_) => return Err(NotApplied::Odd("a state is no text".into())),
    };
    let state = js::trim(state);
    if !is_time(time) || state.is_empty() {
        return Ok(None);
    }
    let said_time = time.cloned().unwrap_or_default();
    let time = said_time.as_f64().unwrap_or(f64::NAN);
    if time == at(old, "at") && Some(state) == text_of(old, "state") {
        return Ok(None);
    }
    let lifeline = text_of(old, "lifeline");
    let taken = all
        .iter()
        .enumerate()
        .any(|(i, c)| i != index && text_of(c, "lifeline") == lifeline && at(c, "at") == time);
    if taken {
        return Ok(None);
    }
    let mut next = all.to_vec();
    next[index]["at"] = said_time;
    next[index]["state"] = json!(state);
    let mut fields = fields_of(interaction);
    with_state_changes(&mut fields, next);
    Ok(Some(Value::Object(fields)))
}

/// `removeStateChange`.
pub fn remove_state_change(interaction: &Value, id: Option<&Value>) -> Applied<Option<Value>> {
    let all = list(interaction, "stateChanges");
    let id = id.and_then(Value::as_str);
    if !all.iter().any(|c| id.is_some() && text_of(c, "id") == id) {
        return Ok(None);
    }
    let mut fields = fields_of(interaction);
    let left = all
        .iter()
        .filter(|c| text_of(c, "id") != id)
        .cloned()
        .collect();
    with_state_changes(&mut fields, left);
    Ok(Some(Value::Object(fields)))
}

/// `timeConstraintText`: a constraint's text as UML writes it, in braces.
pub(crate) fn time_constraint_text(text: &str) -> String {
    let said = js::trim(text);
    if said.is_empty() || (said.starts_with('{') && said.ends_with('}')) {
        said.to_string()
    } else {
        format!("{{{said}}}")
    }
}

/// `addTimeConstraint`: a duration constraint (`to`), or a time constraint. Refused for what is no
/// lifeline, an empty text and an end before its start.
pub fn add_time_constraint(
    interaction: &Value,
    lifeline: Option<&Value>,
    from: Option<&Value>,
    to: Option<&Value>,
    text: Option<&Value>,
) -> Applied<Option<Value>> {
    let text = text
        .and_then(Value::as_str)
        .map(time_constraint_text)
        .unwrap_or_default();
    if text.is_empty() || !is_time(from) || !has_lifeline(interaction, lifeline) {
        return Ok(None);
    }
    let start = from.and_then(Value::as_f64).unwrap_or(f64::NAN);
    if let Some(end) = to
        && (!is_time(Some(end)) || end.as_f64().unwrap_or(f64::NAN) < start)
    {
        return Ok(None);
    }
    let constraints = list(interaction, "timeConstraints");
    let mut made = Fields::new();
    made.insert("id".into(), json!(next_id(constraints, "c")?));
    made.insert("lifeline".into(), lifeline.cloned().unwrap_or_default());
    made.insert("from".into(), from.cloned().unwrap_or_default());
    if let Some(end) = to {
        made.insert("to".into(), end.clone());
    }
    made.insert("text".into(), json!(text));
    let mut next = constraints.to_vec();
    next.push(Value::Object(made));
    let mut fields = fields_of(interaction);
    with_constraints(&mut fields, next);
    Ok(Some(Value::Object(fields)))
}

/// `removeTimeConstraint`.
pub fn remove_time_constraint(interaction: &Value, id: Option<&Value>) -> Applied<Option<Value>> {
    let all = list(interaction, "timeConstraints");
    let id = id.and_then(Value::as_str);
    if !all.iter().any(|c| id.is_some() && text_of(c, "id") == id) {
        return Ok(None);
    }
    let mut fields = fields_of(interaction);
    let left = all
        .iter()
        .filter(|c| text_of(c, "id") != id)
        .cloned()
        .collect();
    with_constraints(&mut fields, left);
    Ok(Some(Value::Object(fields)))
}

/// `setTimelineStyle`: a lifeline's band drawn as a state line or a value lifeline.
pub fn set_timeline_style(
    interaction: &Value,
    object: Option<&Value>,
    style: Option<&Value>,
) -> Applied<Option<Value>> {
    let lifelines = interaction
        .get("lifelines")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let object = object.and_then(Value::as_str);
    let Some(index) = lifelines
        .iter()
        .position(|l| object.is_some() && text_of(l, "object") == object)
    else {
        return Ok(None);
    };
    let Some(style) = style
        .and_then(Value::as_str)
        .filter(|s| TIMELINE_STYLES.contains(s))
    else {
        return Ok(None);
    };
    // `timelineStyle`: `lifeline.timeline ?? 'state'`.
    let drawn = match lifelines[index].get("timeline") {
        None | Some(Value::Null) => Some("state"),
        Some(said) => said.as_str(),
    };
    if drawn == Some(style) {
        return Ok(None);
    }
    let mut next = lifelines.to_vec();
    next[index] = if style == "value" {
        let mut l = lifelines[index].as_object().cloned().unwrap_or_default();
        l.insert("timeline".into(), json!("value"));
        Value::Object(l)
    } else {
        json!({ "object": object })
    };
    let mut fields = fields_of(interaction);
    fields.insert("lifelines".into(), Value::Array(next));
    Ok(Some(Value::Object(fields)))
}
