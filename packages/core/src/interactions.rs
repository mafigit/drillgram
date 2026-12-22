//! The interactions of a workspace (J107, J112, J115): `uml/interaction.ts`, what a sequence
//! diagram changes, and `uml/sequenceDiagram.ts`, how the views of an interaction keep to it.
//! What a timing diagram adds is `timing.rs`.
//!
//! An interaction is the workspace's, by an id (`Workspace.interactions`); a view shows one by
//! naming that id (`View.interaction`), and its cards are the interaction's lifelines. They stay
//! JSON (`Value`), walked as JavaScript walks them, the order of keys kept: the model compares a
//! changed message or fragment with the old one as JSON text. What is not shaped as the model
//! writes an interaction (`shaped`) is not ported, never guessed.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use crate::boxes::{self, PointArg, is_sticky_note};
use crate::event::{Applied, NotApplied, truthy};
use crate::model::{Record, View, Workspace};
use crate::{js, timing};

/// `INTERACTION_NOTATIONS`: the notations that draw an interaction.
pub const INTERACTION_NOTATIONS: &[&str] = &["umlSequence", "umlCommunication", "umlTiming"];

/// `MESSAGE_KINDS`: UML's sorts of message.
const MESSAGE_KINDS: &[&str] = &["sync", "async", "reply", "create", "destroy"];

/// `INTERACTION_OPERATORS`: the operators of a combined fragment.
const INTERACTION_OPERATORS: &[&str] = &["alt", "opt", "loop", "par", "break", "critical", "ref"];

/// The fields of an object of an interaction, as JSON keeps them, in their order.
pub(crate) type Fields = Map<String, Value>;

pub(crate) fn unported(what: &str) -> NotApplied {
    NotApplied::Unported(format!("an interaction {what}"))
}

/// A field that `.trim()` is called on: a `TypeError` in the reference for what is no text.
fn odd(what: &str) -> NotApplied {
    NotApplied::Odd(format!("{what} is no text"))
}

// ---------------------------------------------------------------------------------------------
// What an interaction is.

fn is_text(value: Option<&Value>) -> bool {
    matches!(value, Some(Value::String(_)))
}

fn absent_or_text(value: Option<&Value>) -> bool {
    value.is_none() || is_text(value)
}

/// Whether an interaction is shaped as the model writes it, as far as the core reads it: lifelines
/// of boxes by their ids, a tree of fragments with ids (messages with their text, combined
/// fragments with operands), state changes and constraints with ids and times. Else not ported.
pub(crate) fn shaped(interaction: &Value) -> Applied<()> {
    let Some(fields) = interaction.as_object() else {
        return Err(unported("that is no object"));
    };
    let lifelines = fields
        .get("lifelines")
        .and_then(Value::as_array)
        .ok_or_else(|| unported("without a list of lifelines"))?;
    if !lifelines.iter().all(|l| is_text(l.get("object"))) {
        return Err(unported("with a lifeline of no box"));
    }
    let fragments = fields
        .get("fragments")
        .and_then(Value::as_array)
        .ok_or_else(|| unported("without a list of fragments"))?;
    shaped_fragments(fragments)?;
    timing::shaped_timing(fields)
}

fn shaped_fragments(fragments: &[Value]) -> Applied<()> {
    for fragment in fragments {
        let Some(f) = fragment.as_object() else {
            return Err(unported("with a fragment that is no object"));
        };
        if !is_text(f.get("id")) {
            return Err(unported("with a fragment of no id"));
        }
        if is_message(f) {
            let well = is_text(f.get("from"))
                && is_text(f.get("to"))
                && is_text(f.get("text"))
                && absent_or_text(f.get("operation"))
                && absent_or_text(f.get("connection"))
                && f.get("at").is_none_or(Value::is_number);
            if !well {
                return Err(unported("with a message not as the model writes one"));
            }
            continue;
        }
        let covers = f.get("covers").is_none_or(|c| {
            c.as_array()
                .is_some_and(|c| c.iter().all(|id| id.is_string()))
        });
        if !covers || !absent_or_text(f.get("text")) {
            return Err(unported(
                "with a combined fragment not as the model writes one",
            ));
        }
        let operands = f
            .get("operands")
            .and_then(Value::as_array)
            .ok_or_else(|| unported("with a combined fragment without operands"))?;
        for operand in operands {
            let inside = operand
                .as_object()
                .filter(|o| absent_or_text(o.get("guard")))
                .and_then(|o| o.get("fragments"))
                .and_then(Value::as_array)
                .ok_or_else(|| unported("with an operand not as the model writes one"))?;
            shaped_fragments(inside)?;
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Reading one (after `shaped`).

/// `isMessage`: `'kind' in fragment`.
pub(crate) fn is_message(fragment: &Fields) -> bool {
    fragment.contains_key("kind")
}

fn id_of(fragment: &Fields) -> &str {
    fragment
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

pub(crate) fn fragments_of(interaction: &Value) -> &[Value] {
    interaction
        .get("fragments")
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

pub(crate) fn lifelines_of(interaction: &Value) -> &[Value] {
    interaction
        .get("lifelines")
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

pub(crate) fn operands_of(fragment: &Fields) -> &[Value] {
    fragment
        .get("operands")
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

/// The box of a lifeline, when it names one.
pub(crate) fn lifeline_object(lifeline: &Value) -> Option<&str> {
    lifeline.get("object").and_then(Value::as_str)
}

/// `interactionMessages`: every message, top to bottom.
pub(crate) fn messages(fragments: &[Value]) -> Vec<&Fields> {
    let mut found = Vec::new();
    fn walk<'v>(fragments: &'v [Value], found: &mut Vec<&'v Fields>) {
        for f in fragments.iter().filter_map(Value::as_object) {
            if is_message(f) {
                found.push(f);
            } else {
                for operand in operands_of(f) {
                    walk(
                        operand
                            .get("fragments")
                            .and_then(Value::as_array)
                            .map_or(&[], Vec::as_slice),
                        found,
                    );
                }
            }
        }
    }
    walk(fragments, &mut found);
    found
}

/// `combinedFragments`: every combined fragment, outer ones before those inside them, top to bottom.
pub(crate) fn combined(fragments: &[Value]) -> Vec<&Fields> {
    let mut found = Vec::new();
    fn walk<'v>(fragments: &'v [Value], found: &mut Vec<&'v Fields>) {
        for f in fragments.iter().filter_map(Value::as_object) {
            if is_message(f) {
                continue;
            }
            found.push(f);
            for operand in operands_of(f) {
                walk(
                    operand
                        .get("fragments")
                        .and_then(Value::as_array)
                        .map_or(&[], Vec::as_slice),
                    found,
                );
            }
        }
    }
    walk(fragments, &mut found);
    found
}

/// `hasLifeline`: whether a box (by its id) is a lifeline of the interaction.
pub(crate) fn has_lifeline(interaction: &Value, object: Option<&Value>) -> bool {
    let Some(object) = object.and_then(Value::as_str) else {
        return false;
    };
    lifelines_of(interaction)
        .iter()
        .any(|l| lifeline_object(l) == Some(object))
}

/// The number at the end of an id after its prefix, as `Number(/^p(\d+)$/.exec(id)?.[1] ?? 0)` reads it.
pub(crate) fn number_after(id: &str, prefix: &str) -> f64 {
    id.strip_prefix(prefix)
        .filter(|digits| !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()))
        .and_then(|digits| digits.parse::<f64>().ok())
        .unwrap_or(0.0)
}

/// `${prefix}${Math.max(0, ...numbers) + 1}`; past what counts exactly is not ported.
pub(crate) fn next_numbered(prefix: &str, numbers: impl Iterator<Item = f64>) -> Applied<String> {
    let highest = numbers.fold(0.0_f64, f64::max);
    if highest >= 9_007_199_254_740_991.0 {
        return Err(unported("with an id numbered past what counts exactly"));
    }
    Ok(format!("{prefix}{}", highest as u64 + 1))
}

/// `nextId` of interaction.ts: past the number of every message and combined fragment with the prefix.
fn next_id(interaction: &Value, prefix: &str) -> Applied<String> {
    let fragments = fragments_of(interaction);
    let ids = messages(fragments)
        .into_iter()
        .chain(combined(fragments))
        .map(id_of)
        .map(|id| number_after(id, prefix));
    next_numbered(prefix, ids.collect::<Vec<_>>().into_iter())
}

/// `isTime`: a finite number, 0 or more.
pub(crate) fn is_time(value: Option<&Value>) -> bool {
    value
        .and_then(Value::as_f64)
        .is_some_and(|n| n.is_finite() && n >= 0.0)
}

/// Whether two values are the same as JSON text: `JSON.stringify(a) === JSON.stringify(b)`, where
/// the order of an object's keys counts.
pub(crate) fn same_json(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(a, b)| same_json(a, b))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len()
                && x.iter()
                    .zip(y)
                    .all(|((ka, va), (kb, vb))| ka == kb && same_json(va, vb))
        }
        _ => a == b,
    }
}

/// `value?.trim()`: none for what is absent or `null`, the text trimmed, odd for anything else.
fn trimmed_maybe(value: Option<&Value>, what: &str) -> Applied<Option<String>> {
    match value {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) => Ok(Some(js::trim(text).to_string())),
        Some(_) => Err(odd(what)),
    }
}

/// `a ?? b`: `b` where `a` is absent or `null`.
fn either<'v>(a: Option<&'v Value>, b: Option<&'v Value>) -> Option<&'v Value> {
    match a {
        None | Some(Value::Null) => b,
        said => said,
    }
}

/// The interaction with these fields changed, the others where they were.
fn with_fields(
    interaction: &Value,
    changes: impl IntoIterator<Item = (&'static str, Value)>,
) -> Value {
    let mut fields = interaction.as_object().cloned().unwrap_or_default();
    for (key, value) in changes {
        fields.insert(key.to_string(), value);
    }
    Value::Object(fields)
}

/// `mapTree`: the fragments with each changed by `change` into none, one or more, those inside a
/// combined fragment's operands first.
fn map_tree(
    fragments: &[Value],
    change: &mut dyn FnMut(Fields) -> Applied<Vec<Fields>>,
) -> Applied<Vec<Value>> {
    let mut out = Vec::with_capacity(fragments.len());
    for fragment in fragments {
        let Some(fields) = fragment.as_object() else {
            return Err(unported("with a fragment that is no object"));
        };
        let mut inner = fields.clone();
        if !is_message(fields) {
            let mut mapped = Vec::new();
            for operand in operands_of(fields) {
                // `{ ...operand, fragments: mapTree(operand.fragments, change) }`.
                let mut copy = operand.as_object().cloned().unwrap_or_default();
                let inside = operand
                    .get("fragments")
                    .and_then(Value::as_array)
                    .map_or(&[][..], Vec::as_slice);
                copy.insert("fragments".into(), Value::Array(map_tree(inside, change)?));
                mapped.push(Value::Object(copy));
            }
            inner.insert("operands".into(), Value::Array(mapped));
        }
        out.extend(change(inner)?.into_iter().map(Value::Object));
    }
    Ok(out)
}

// ---------------------------------------------------------------------------------------------
// In the workspace (sequenceDiagram.ts).

/// `ws.interactions?.[id]` as a truthy interaction: none where it is not there or falsy. A name
/// every object has (`toString`) finds what the reference would take for one: not ported.
pub(crate) fn interaction_of<'w>(ws: &'w Workspace, id: &str) -> Applied<Option<&'w Value>> {
    let Some(all) = &ws.interactions else {
        return Ok(None);
    };
    match all.get(id) {
        Some(found) => Ok(truthy(Some(found)).then_some(found)),
        None if js::inherited(id) => Err(unported("named as what every object has")),
        None => Ok(None),
    }
}

/// `withInteraction`: the workspace with one interaction in place of what it had under that id.
fn with_interaction(ws: &Workspace, id: &str, interaction: Value) -> Workspace {
    let mut out = ws.clone();
    out.interactions
        .get_or_insert_with(Record::new)
        .insert(id.to_string(), interaction);
    out
}

/// `onInteraction`: a view's interaction changed by `edit` (none: it changes nothing); the
/// workspace as it was when that changes nothing.
pub(crate) fn on_interaction<'a>(
    ws: &'a Workspace,
    view: Option<&Value>,
    edit: impl FnOnce(&Value) -> Applied<Option<Value>>,
) -> Applied<Cow<'a, Workspace>> {
    // `findView(ws, view)`: what is no text names no view.
    let Some(view) = view.and_then(Value::as_str) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(id) = boxes::find_view(ws, view).and_then(|v| v.interaction.as_deref()) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(interaction) = interaction_of(ws, id)? else {
        return Ok(Cow::Borrowed(ws));
    };
    shaped(interaction)?;
    Ok(match edit(interaction)? {
        None => Cow::Borrowed(ws),
        Some(changed) => Cow::Owned(with_interaction(ws, id, changed)),
    })
}

/// `nextInteractionId`: `interaction-` and a number past every one there.
pub(crate) fn next_interaction_id(interactions: Option<&Record<Value>>) -> Applied<String> {
    let numbers: Vec<f64> = interactions
        .into_iter()
        .flat_map(|all| all.keys())
        .map(|id| number_after(id, "interaction-"))
        .collect();
    next_numbered("interaction-", numbers.into_iter())
}

/// The view added last, made to draw an interaction in a notation.
fn drawing(mut ws: Workspace, interaction: &str, notation: &str) -> (Workspace, String) {
    let made = ws.views.last_mut().expect("a view was added");
    made.interaction = Some(interaction.to_string());
    made.notation = Some(notation.to_string());
    let id = made.id.clone();
    (ws, id)
}

/// `addInteraction`: one more view of the box a view is about, a sequence diagram of a new
/// interaction, in UML's notation or SysML's sequence view's, the boxes `lifelines` names on it
/// as its lifelines, in that order.
pub fn add_interaction<'a>(
    ws: &'a Workspace,
    like: &str,
    name: &str,
    lifelines: &[Value],
    notation: &str,
) -> Applied<Cow<'a, Workspace>> {
    let Cow::Owned(added) = boxes::add_view(ws, like, name, false)? else {
        return Ok(Cow::Borrowed(ws));
    };
    let id = next_interaction_id(added.interactions.as_ref())?;
    let (mut next, view) = drawing(added, &id, notation);
    next.interactions
        .get_or_insert_with(Record::new)
        .insert(id, json!({ "lifelines": [], "fragments": [] }));
    let mut next = Cow::Owned(next);
    for object in lifelines.iter().filter_map(Value::as_str) {
        if let Cow::Owned(placed) = boxes::place_object(&next, &view, object, PointArg::None)? {
            next = Cow::Owned(placed);
        }
    }
    Ok(Cow::Owned(kept_interactions(next)?.into_owned()))
}

/// `showInteraction`: one more view of the box a view is about that draws an interaction that is
/// there, in a notation of an interaction (a communication diagram unless it says another), its
/// lifelines its cards. Refused for an interaction that is not there, and where a lifeline cannot stand.
pub fn show_interaction<'a>(
    ws: &'a Workspace,
    like: &str,
    name: Option<&Value>,
    interaction_id: &str,
    notation: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    // `!interaction || !Object.hasOwn(ws.interactions, id)`: what every object has is no own one.
    let Some(interaction) = ws
        .interactions
        .as_ref()
        .and_then(|all| all.get(interaction_id))
        .filter(|found| truthy(Some(found)))
    else {
        return Ok(Cow::Borrowed(ws));
    };
    let notation = match notation {
        None => "umlCommunication",
        Some(Value::String(n)) if INTERACTION_NOTATIONS.contains(&n.as_str()) => n.as_str(),
        Some(_) => return Ok(Cow::Borrowed(ws)),
    };
    let name = name.and_then(Value::as_str).ok_or_else(|| odd("name"))?;
    shaped(interaction)?;
    let Cow::Owned(added) = boxes::add_view(ws, like, name, false)? else {
        return Ok(Cow::Borrowed(ws));
    };
    let (next, view) = drawing(added, interaction_id, notation);
    let mut next = next;
    for object in lifelines_of(interaction).iter().filter_map(lifeline_object) {
        match boxes::place_object(&next, &view, object, PointArg::None)? {
            Cow::Owned(placed) => next = placed,
            Cow::Borrowed(_) => return Ok(Cow::Borrowed(ws)),
        }
    }
    Ok(Cow::Owned(
        kept_interactions(Cow::Owned(next))?.into_owned(),
    ))
}

/// What a message says, as an event gives it: each field as it came, absent when it did not.
#[derive(Clone, Copy, Default)]
pub struct MessageInput<'v> {
    pub kind: Option<&'v Value>,
    pub from: Option<&'v Value>,
    pub to: Option<&'v Value>,
    pub text: Option<&'v Value>,
    pub operation: Option<&'v Value>,
    pub connection: Option<&'v Value>,
    pub at: Option<&'v Value>,
}

/// Where a new message goes: a row, or the end of an operand of a fragment.
#[derive(Clone, Copy, Default)]
pub struct MessagePlace<'v> {
    pub position: Option<&'v Value>,
    pub fragment: Option<&'v Value>,
    pub operand: Option<&'v Value>,
}

/// `addInteractionMessage`: a message on a view of an interaction; its ends come onto it when they
/// are not on it yet, the one it goes from first. Refused as `addMessage` refuses.
pub fn add_interaction_message<'a>(
    ws: &'a Workspace,
    view: Option<&Value>,
    input: MessageInput,
    place: MessagePlace,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view_id) = view.and_then(Value::as_str) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(id) = boxes::find_view(ws, view_id).and_then(|v| v.interaction.as_deref()) else {
        return Ok(Cow::Borrowed(ws));
    };
    if interaction_of(ws, id)?.is_none() {
        return Ok(Cow::Borrowed(ws));
    }
    let mut placed = Cow::Borrowed(ws);
    // What is no text is no box: `placeObject` finds none, wherever it stands.
    for end in [input.from, input.to]
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
    {
        let on = boxes::find_view(&placed, view_id).is_some_and(|v| v.positions.contains_key(end));
        if !on && let Cow::Owned(next) = boxes::place_object(&placed, view_id, end, PointArg::None)?
        {
            placed = Cow::Owned(next);
        }
    }
    let kept = kept_interactions(placed)?;
    match on_interaction(&kept, view, |i| add_message(i, input, place))? {
        Cow::Borrowed(_) => Ok(Cow::Borrowed(ws)),
        Cow::Owned(added) => Ok(Cow::Owned(added)),
    }
}

// ---------------------------------------------------------------------------------------------
// Changes of an interaction (interaction.ts). Each gives the interaction changed, or none when it
// changes nothing.

/// `moveLifeline`: a lifeline at another place, 0 the leftmost.
pub fn move_lifeline(
    interaction: &Value,
    object: Option<&Value>,
    position: Option<&Value>,
) -> Applied<Option<Value>> {
    let lifelines = lifelines_of(interaction);
    let object = object.and_then(Value::as_str);
    let Some(from) = lifelines
        .iter()
        .position(|l| object.is_some() && lifeline_object(l) == object)
    else {
        return Ok(None);
    };
    let Some(position) = position.and_then(Value::as_f64) else {
        return Ok(None);
    };
    let to = position.floor().min((lifelines.len() - 1) as f64).max(0.0) as usize;
    if to == from {
        return Ok(None);
    }
    let mut moved = lifelines.to_vec();
    let lifeline = moved.remove(from);
    moved.insert(to, lifeline);
    Ok(Some(with_fields(
        interaction,
        [("lifelines", Value::Array(moved))],
    )))
}

/// `tidyMessage`: a message as kept, its text trimmed, nothing empty kept; none when it is no
/// message. Its keys in the order the model writes them.
fn tidy_message(id: &str, input: MessageInput) -> Applied<Option<Fields>> {
    let text = match input.text {
        Some(Value::String(text)) => js::trim(text).to_string(),
        _ => return Err(odd("a message's text")),
    };
    let kind = input
        .kind
        .and_then(Value::as_str)
        .filter(|k| MESSAGE_KINDS.contains(k));
    let Some(kind) = kind.filter(|_| !text.is_empty()) else {
        return Ok(None);
    };
    if input.at.is_some() && !is_time(input.at) {
        return Ok(None);
    }
    let operation = trimmed_maybe(input.operation, "a message's operation")?;
    let connection = trimmed_maybe(input.connection, "a message's connection")?;
    let mut message = Fields::new();
    message.insert("id".into(), json!(id));
    message.insert("kind".into(), json!(kind));
    // `from: input.from`: what is absent stays out of the JSON, and is no lifeline.
    for (key, value) in [("from", input.from), ("to", input.to)] {
        if let Some(value) = value {
            message.insert(key.into(), value.clone());
        }
    }
    message.insert("text".into(), json!(text));
    for (key, value) in [("operation", operation), ("connection", connection)] {
        if let Some(value) = value.filter(|v| !v.is_empty()) {
            message.insert(key.into(), json!(value));
        }
    }
    if let Some(at) = input.at {
        message.insert("at".into(), at.clone());
    }
    Ok(Some(message))
}

/// `addMessage`: a message between two lifelines, at a row or at the end of an operand of a
/// fragment, by default last. Refused for an end that is no lifeline and for an empty text.
fn add_message(
    interaction: &Value,
    input: MessageInput,
    place: MessagePlace,
) -> Applied<Option<Value>> {
    let id = next_id(interaction, "m")?;
    let Some(message) = tidy_message(&id, input)? else {
        return Ok(None);
    };
    if !has_lifeline(interaction, message.get("from"))
        || !has_lifeline(interaction, message.get("to"))
    {
        return Ok(None);
    }
    let fragments = fragments_of(interaction);
    if place.fragment.is_some() {
        let wanted = place.fragment.and_then(Value::as_str);
        let Some(into) = combined(fragments)
            .into_iter()
            .find(|f| Some(id_of(f)) == wanted)
        else {
            return Ok(None);
        };
        // `place.operand ?? 0`, then `into.operands[at]`.
        let at = match place.operand {
            None | Some(Value::Null) => 0.0,
            Some(Value::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
            Some(_) => return Err(unported("message put in an operand named by no number")),
        };
        let count = operands_of(into).len();
        if !(at >= 0.0 && at.fract() == 0.0 && at < count as f64) {
            return Ok(None);
        }
        let (into_id, at) = (id_of(into).to_string(), at as usize);
        let fragments = map_tree(fragments, &mut |mut f| {
            if id_of(&f) == into_id && !is_message(&f) {
                let operands: Vec<Value> = operands_of(&f)
                    .iter()
                    .enumerate()
                    .map(|(i, operand)| {
                        if i != at {
                            return operand.clone();
                        }
                        let mut operand = operand.as_object().cloned().unwrap_or_default();
                        let mut inside = operand
                            .get("fragments")
                            .and_then(Value::as_array)
                            .cloned()
                            .unwrap_or_default();
                        inside.push(Value::Object(message.clone()));
                        operand.insert("fragments".into(), Value::Array(inside));
                        Value::Object(operand)
                    })
                    .collect();
                f.insert("operands".into(), Value::Array(operands));
            }
            Ok(vec![f])
        })?;
        return Ok(Some(with_fields(
            interaction,
            [("fragments", Value::Array(fragments))],
        )));
    }
    let mut appended = fragments.to_vec();
    appended.push(Value::Object(message));
    let added = with_fields(interaction, [("fragments", Value::Array(appended))]);
    let rows = messages(fragments_of(&added)).len() as f64;
    match place.position.and_then(Value::as_f64) {
        Some(position) if position.floor() < rows - 1.0 => {
            let moved = move_message(&added, Some(&json!(id)), place.position)?;
            Ok(Some(moved.unwrap_or(added)))
        }
        _ => Ok(Some(added)),
    }
}

/// `editMessage`: what a message says or between which lifelines it goes; `operation` and
/// `connection` `''` take them away, left out they stay. Refused for an end that is no lifeline
/// and an empty text; the same when it says what it said.
pub fn edit_message(
    interaction: &Value,
    id: Option<&Value>,
    changes: MessageInput,
) -> Applied<Option<Value>> {
    let Some(id) = id.and_then(Value::as_str) else {
        return Ok(None);
    };
    let fragments = fragments_of(interaction);
    let Some(old) = messages(fragments).into_iter().find(|m| id_of(m) == id) else {
        return Ok(None);
    };
    let input = MessageInput {
        kind: either(changes.kind, old.get("kind")),
        from: either(changes.from, old.get("from")),
        to: either(changes.to, old.get("to")),
        text: either(changes.text, old.get("text")),
        operation: either(changes.operation, old.get("operation")),
        connection: either(changes.connection, old.get("connection")),
        at: either(changes.at, old.get("at")),
    };
    let Some(mut changed) = tidy_message(id, input)? else {
        return Ok(None);
    };
    if !has_lifeline(interaction, changed.get("from"))
        || !has_lifeline(interaction, changed.get("to"))
    {
        return Ok(None);
    }
    // Its gate (#45) stays: the lifeline at that end is the one it reaches through it.
    if let Some(gate) = old.get("gate").filter(|g| truthy(Some(g))) {
        changed.insert("gate".into(), gate.clone());
    }
    if same_json(&Value::Object(changed.clone()), &Value::Object(old.clone())) {
        return Ok(None);
    }
    let fragments = map_tree(fragments, &mut |f| {
        Ok(vec![if id_of(&f) == id { changed.clone() } else { f }])
    })?;
    Ok(Some(with_fields(
        interaction,
        [("fragments", Value::Array(fragments))],
    )))
}

/// `moveMessage`: a message at another row (0 the first), where it takes the place of the message
/// that is there and joins the operand that one is in: moved up, before it; moved down, after it.
pub fn move_message(
    interaction: &Value,
    id: Option<&Value>,
    position: Option<&Value>,
) -> Applied<Option<Value>> {
    let fragments = fragments_of(interaction);
    let rows = messages(fragments);
    let id = id.and_then(Value::as_str);
    let Some(from) = rows.iter().position(|m| Some(id_of(m)) == id) else {
        return Ok(None);
    };
    let Some(position) = position.and_then(Value::as_f64) else {
        return Ok(None);
    };
    let to = position.floor().min((rows.len() - 1) as f64).max(0.0) as usize;
    if to == from {
        return Ok(None);
    }
    let message = rows[from].clone();
    let rest: Vec<&Fields> = rows
        .iter()
        .enumerate()
        .filter(|(i, _)| *i != from)
        .map(|(_, m)| *m)
        .collect();
    let (anchor, after) = if to < from {
        (id_of(rest[to]), false)
    } else {
        (id_of(rest[to - 1]), true)
    };
    let anchor = anchor.to_string();
    let id = id.unwrap_or_default();
    let without = map_tree(fragments, &mut |f| {
        Ok(if id_of(&f) == id { vec![] } else { vec![f] })
    })?;
    let moved = map_tree(&without, &mut |f| {
        Ok(if id_of(&f) != anchor {
            vec![f]
        } else if after {
            vec![f, message.clone()]
        } else {
            vec![message.clone(), f]
        })
    })?;
    Ok(Some(with_fields(
        interaction,
        [("fragments", Value::Array(moved))],
    )))
}

/// `removeMessage`: a message deleted; a fragment it was in stays.
pub fn remove_message(interaction: &Value, id: Option<&Value>) -> Applied<Option<Value>> {
    let fragments = fragments_of(interaction);
    let Some(id) = id
        .and_then(Value::as_str)
        .filter(|id| messages(fragments).iter().any(|m| id_of(m) == *id))
    else {
        return Ok(None);
    };
    let kept = map_tree(fragments, &mut |f| {
        Ok(if id_of(&f) == id { vec![] } else { vec![f] })
    })?;
    Ok(Some(with_fields(
        interaction,
        [("fragments", Value::Array(kept))],
    )))
}

/// `interactionIdOf`: an interaction's id as a ref keeps it, trimmed; none for what is no id.
fn interaction_id_of(value: Option<&Value>) -> Option<String> {
    let id = js::trim(value.and_then(Value::as_str)?);
    let well = !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    well.then(|| id.to_string())
}

/// The messages an operand of a new fragment names (`operand.messages`).
fn named_of(operand: &Value) -> &[Value] {
    operand
        .get("messages")
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

/// What else a combined fragment says, as an event gives it.
#[derive(Clone, Copy, Default)]
pub struct FragmentDetails<'v> {
    pub text: Option<&'v Value>,
    pub covers: Option<&'v Value>,
    pub interaction: Option<&'v Value>,
}

/// `details.covers?.filter((id) => hasLifeline(interaction, id))`: odd for what has no `filter`.
fn covered(interaction: &Value, covers: Option<&Value>) -> Applied<Option<(Vec<Value>, usize)>> {
    match covers {
        None => Ok(None),
        Some(Value::Array(said)) => Ok(Some((
            said.iter()
                .filter(|id| has_lifeline(interaction, Some(id)))
                .cloned()
                .collect(),
            said.len(),
        ))),
        Some(_) => Err(NotApplied::Odd("covers are no list".into())),
    }
}

/// `addFragment`: a combined fragment around messages, each operand taking the messages it names
/// out of wherever they were, in their order; it stands where the first of them stood, one around
/// none (a `ref`) last. Refused for an unknown operator, a `ref` without a text, any other without
/// operands, a message that is not there or named twice, and lifelines it cannot cover.
/// `operands`: objects with a list of `messages` each (`applyInteractionEvent` checked them).
pub fn add_fragment(
    interaction: &Value,
    operator: Option<&Value>,
    operands: &[Value],
    details: FragmentDetails,
) -> Applied<Option<Value>> {
    let Some(operator) = operator
        .and_then(Value::as_str)
        .filter(|o| INTERACTION_OPERATORS.contains(o))
    else {
        return Ok(None);
    };
    let text = trimmed_maybe(details.text, "a fragment's text")?;
    let has_text = text.as_deref().is_some_and(|t| !t.is_empty());
    let refused = if operator == "ref" {
        !has_text || !operands.is_empty()
    } else {
        operands.is_empty()
    };
    if refused {
        return Ok(None);
    }
    let fragments = fragments_of(interaction);
    let rows = messages(fragments);
    let named: Vec<&Value> = operands.iter().flat_map(named_of).collect();
    // What is no text is no message's id; a text named twice is refused.
    let Some(named) = named
        .iter()
        .map(|id| id.as_str())
        .collect::<Option<Vec<&str>>>()
    else {
        return Ok(None);
    };
    let unique: HashSet<&str> = named.iter().copied().collect();
    if unique.len() != named.len() || named.iter().any(|id| !rows.iter().any(|m| id_of(m) == *id)) {
        return Ok(None);
    }
    // `null?.filter` is nothing; a list must name lifelines only.
    let covers = match details.covers {
        Some(Value::Null) => None,
        said => covered(interaction, said)?,
    };
    if covers
        .as_ref()
        .is_some_and(|(left, said)| left.len() != *said)
    {
        return Ok(None);
    }
    let by_id: HashMap<&str, &Fields> = rows.iter().map(|m| (id_of(m), *m)).collect();
    let ordered = |ids: &[Value]| -> Vec<Value> {
        rows.iter()
            .filter(|m| ids.iter().any(|id| id.as_str() == Some(id_of(m))))
            .map(|m| Value::Object(by_id[id_of(m)].clone()))
            .collect()
    };
    let mut fragment = Fields::new();
    fragment.insert("id".into(), json!(next_id(interaction, "f")?));
    fragment.insert("operator".into(), json!(operator));
    let mut made = Vec::with_capacity(operands.len());
    for operand in operands {
        let guard = trimmed_maybe(operand.get("guard"), "a guard")?;
        let mut one = Fields::new();
        if let Some(guard) = guard.filter(|g| !g.is_empty()) {
            one.insert("guard".into(), json!(guard));
        }
        one.insert("fragments".into(), Value::Array(ordered(named_of(operand))));
        made.push(Value::Object(one));
    }
    fragment.insert("operands".into(), Value::Array(made));
    if let Some(text) = text.filter(|t| !t.is_empty()) {
        fragment.insert("text".into(), json!(text));
    }
    if operator == "ref"
        && let Some(id) = interaction_id_of(details.interaction)
    {
        fragment.insert("interaction".into(), json!(id));
    }
    if let Some((covers, _)) = covers.filter(|(c, _)| !c.is_empty()) {
        fragment.insert("covers".into(), Value::Array(covers));
    }
    let Some(first) = rows
        .iter()
        .find(|m| named.contains(&id_of(m)))
        .map(|m| id_of(m).to_string())
    else {
        let mut appended = fragments.to_vec();
        appended.push(Value::Object(fragment));
        return Ok(Some(with_fields(
            interaction,
            [("fragments", Value::Array(appended))],
        )));
    };
    // The fragment takes the first message's place, then the messages leave theirs: one walk, the
    // new fragment left as it is.
    fn placed(fragments: &[Value], first: &str, taken: &[&str], fragment: &Fields) -> Vec<Value> {
        let mut out = Vec::new();
        for f in fragments.iter().filter_map(Value::as_object) {
            let mut inner = f.clone();
            if !is_message(f) {
                let operands: Vec<Value> = operands_of(f)
                    .iter()
                    .map(|operand| {
                        let mut copy = operand.as_object().cloned().unwrap_or_default();
                        let inside = operand
                            .get("fragments")
                            .and_then(Value::as_array)
                            .map_or(&[][..], Vec::as_slice);
                        copy.insert(
                            "fragments".into(),
                            Value::Array(placed(inside, first, taken, fragment)),
                        );
                        Value::Object(copy)
                    })
                    .collect();
                inner.insert("operands".into(), Value::Array(operands));
            }
            if id_of(f) == first {
                out.push(Value::Object(fragment.clone()));
            }
            if !(is_message(f) && taken.contains(&id_of(f))) {
                out.push(Value::Object(inner));
            }
        }
        out
    }
    let fragments = placed(fragments, &first, &named, &fragment);
    Ok(Some(with_fields(
        interaction,
        [("fragments", Value::Array(fragments))],
    )))
}

/// A combined fragment's changes, as an event gives them.
#[derive(Clone, Copy, Default)]
pub struct FragmentChanges<'v> {
    pub operator: Option<&'v Value>,
    pub guards: Option<&'v Value>,
    pub text: Option<&'v Value>,
    pub covers: Option<&'v Value>,
    pub interaction: Option<&'v Value>,
}

/// `editFragment`: a combined fragment's operator, the guard of each operand in order (`''` takes
/// one away), its text, the lifelines it covers, a `ref`'s interaction. Refused for a `ref`
/// without a text and an operator that does not fit its operands; the same when it says what it said.
pub fn edit_fragment(
    interaction: &Value,
    id: Option<&Value>,
    changes: FragmentChanges,
) -> Applied<Option<Value>> {
    let Some(id) = id.and_then(Value::as_str) else {
        return Ok(None);
    };
    let fragments = fragments_of(interaction);
    let Some(old) = combined(fragments).into_iter().find(|f| id_of(f) == id) else {
        return Ok(None);
    };
    let Some(operator) = either(changes.operator, old.get("operator")) else {
        return Ok(None);
    };
    let is_ref = |op: Option<&Value>| op.and_then(Value::as_str) == Some("ref");
    let known = operator
        .as_str()
        .is_some_and(|o| INTERACTION_OPERATORS.contains(&o));
    if !known || is_ref(Some(operator)) != is_ref(old.get("operator")) {
        return Ok(None);
    }
    let text = trimmed_maybe(either(changes.text, old.get("text")), "a fragment's text")?;
    let has_text = text.as_deref().is_some_and(|t| !t.is_empty());
    if is_ref(Some(operator)) && !has_text {
        return Ok(None);
    }
    // `changes.covers === undefined ? old.covers : changes.covers.filter(…)`: `null` has no filter.
    let covers: Option<Vec<Value>> = match changes.covers {
        None => old.get("covers").and_then(Value::as_array).cloned(),
        Some(Value::Array(said)) => Some(
            said.iter()
                .filter(|o| has_lifeline(interaction, Some(o)))
                .cloned()
                .collect(),
        ),
        Some(_) => return Err(NotApplied::Odd("covers are no list".into())),
    };
    let refers_to: Option<Value> = match changes.interaction {
        None => old.get("interaction").cloned(),
        Some(Value::String(said)) if js::trim(said).is_empty() => None,
        Some(Value::String(_)) => match interaction_id_of(changes.interaction) {
            Some(id) => Some(json!(id)),
            None => return Ok(None),
        },
        Some(_) => return Err(odd("a ref's interaction")),
    };
    let guards: Option<&[Value]> = match changes.guards {
        None | Some(Value::Null) => None,
        Some(Value::Array(guards)) => Some(guards),
        Some(_) => return Err(unported("guards that are no list")),
    };
    let mut operands = Vec::new();
    for (i, operand) in operands_of(old).iter().enumerate() {
        let Some(said) = guards.and_then(|g| g.get(i)) else {
            operands.push(operand.clone());
            continue;
        };
        let said = said.as_str().map(js::trim).ok_or_else(|| odd("a guard"))?;
        let mut rest = operand.as_object().cloned().unwrap_or_default();
        rest.shift_remove("guard");
        if !said.is_empty() {
            rest.insert("guard".into(), json!(said));
        }
        operands.push(Value::Object(rest));
    }
    let mut changed = Fields::new();
    changed.insert("id".into(), json!(id));
    changed.insert("operator".into(), operator.clone());
    changed.insert("operands".into(), Value::Array(operands));
    if let Some(text) = text.filter(|t| !t.is_empty()) {
        changed.insert("text".into(), json!(text));
    }
    if is_ref(Some(operator))
        && let Some(refers_to) = refers_to
    {
        changed.insert("interaction".into(), refers_to);
    }
    if let Some(covers) = covers.filter(|c| !c.is_empty()) {
        changed.insert("covers".into(), Value::Array(covers));
    }
    if same_json(&Value::Object(changed.clone()), &Value::Object(old.clone())) {
        return Ok(None);
    }
    let fragments = map_tree(fragments, &mut |f| {
        Ok(vec![if id_of(&f) == id { changed.clone() } else { f }])
    })?;
    Ok(Some(with_fields(
        interaction,
        [("fragments", Value::Array(fragments))],
    )))
}

/// `removeFragment`: a combined fragment deleted; what happens in its operands stays, in its
/// place; a message on a gate of a ref deleted is on none.
pub fn remove_fragment(interaction: &Value, id: Option<&Value>) -> Applied<Option<Value>> {
    let fragments = fragments_of(interaction);
    let Some(id) = id
        .and_then(Value::as_str)
        .filter(|id| combined(fragments).iter().any(|f| id_of(f) == *id))
    else {
        return Ok(None);
    };
    let kept = map_tree(fragments, &mut |mut f| {
        if !is_message(&f) {
            if id_of(&f) != id {
                return Ok(vec![f]);
            }
            return Ok(operands_of(&f)
                .iter()
                .flat_map(|operand| {
                    operand
                        .get("fragments")
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default()
                })
                .filter_map(|inner| inner.as_object().cloned())
                .collect());
        }
        let on_it = f
            .get("gate")
            .and_then(|g| g.get("ref"))
            .and_then(Value::as_str)
            == Some(id);
        if on_it {
            f.shift_remove("gate");
        }
        Ok(vec![f])
    })?;
    Ok(Some(with_fields(
        interaction,
        [("fragments", Value::Array(kept))],
    )))
}

// ---------------------------------------------------------------------------------------------
// Kept after every change.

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
        shaped(interaction)?;
        // The views as they are now: each is changed in its own turn only.
        let showing: Vec<View> = next
            .views
            .iter()
            .filter(|view| view.interaction.as_deref() == Some(id.as_str()))
            .cloned()
            .collect();
        let cards: Vec<Vec<String>> = showing.iter().map(|v| lifeline_cards(&next, v)).collect();
        let had: Vec<String> = lifelines_of(interaction)
            .iter()
            .filter_map(lifeline_object)
            .map(str::to_string)
            .collect();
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
    let old = lifelines_of(interaction);
    let on: HashSet<&str> = cards.iter().map(String::as_str).collect();
    let kept: Vec<&Value> = old
        .iter()
        .filter(|l| lifeline_object(l).is_some_and(|o| on.contains(o)))
        .collect();
    let known: HashSet<&str> = kept.iter().filter_map(|l| lifeline_object(l)).collect();
    let mut lifelines: Vec<Value> = kept.into_iter().cloned().collect();
    lifelines.extend(
        cards
            .iter()
            .filter(|id| !known.contains(id.as_str()))
            .map(|id| json!({ "object": id })),
    );
    let stays: HashSet<String> = lifelines
        .iter()
        .filter_map(|l| lifeline_object(l).map(str::to_string))
        .collect();
    let mut changed = lifelines.len() != old.len()
        || lifelines
            .iter()
            .enumerate()
            .any(|(i, l)| lifeline_object(l) != old.get(i).and_then(lifeline_object));
    let fragments = map_tree(fragments_of(interaction), &mut |fragment| {
        Ok(kept_fragment(fragment, &stays, connections, &mut changed)
            .into_iter()
            .collect())
    })?;
    let mut fields = interaction.as_object().cloned().unwrap_or_default();
    if changed {
        fields.insert("lifelines".into(), Value::Array(lifelines));
        fields.insert("fragments".into(), Value::Array(fragments));
    }
    // A timing diagram's state changes and constraints (J115) go with their lifelines.
    let timed = timing::kept_timing(&mut fields, &stays);
    Ok((changed || timed).then_some(Value::Object(fields)))
}

/// One fragment of the tree after `keptInteraction`: none for a message that goes.
fn kept_fragment(
    fragment: Fields,
    stays: &HashSet<String>,
    connections: &HashSet<String>,
    changed: &mut bool,
) -> Option<Fields> {
    let stays_has = |value: Option<&Value>| {
        value
            .and_then(Value::as_str)
            .is_some_and(|id| stays.contains(id))
    };
    if !is_message(&fragment) {
        // `!f.covers`: none covers what its messages cover (`shaped`: a list, or none).
        let Some(covers) = fragment.get("covers").and_then(Value::as_array) else {
            return Some(fragment);
        };
        if covers.iter().all(|id| stays_has(Some(id))) {
            return Some(fragment);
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
        return Some(rest);
    }
    if !stays_has(fragment.get("from")) || !stays_has(fragment.get("to")) {
        *changed = true;
        return None;
    }
    if let Some(connection) = fragment.get("connection")
        && !connection.as_str().is_some_and(|c| connections.contains(c))
    {
        *changed = true;
        let mut rest = fragment;
        rest.shift_remove("connection");
        return Some(rest);
    }
    Some(fragment)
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

    #[test]
    fn numbers_ids_as_the_model_does() {
        assert_eq!(number_after("m007", "m"), 7.0);
        assert_eq!(number_after("m", "m"), 0.0);
        assert_eq!(number_after("m1x", "m"), 0.0);
        assert_eq!(number_after("m١", "m"), 0.0);
        assert_eq!(next_numbered("m", [3.0, 1.0].into_iter()).unwrap(), "m4");
        assert!(next_numbered("m", [1e16].into_iter()).is_err());
    }

    #[test]
    fn tells_json_text_apart_by_the_order_of_keys() {
        assert!(same_json(
            &json!({ "a": 1, "b": [2.0] }),
            &json!({ "a": 1.0, "b": [2] })
        ));
        assert!(!same_json(
            &json!({ "a": 1, "b": 2 }),
            &json!({ "b": 2, "a": 1 })
        ));
    }
}
