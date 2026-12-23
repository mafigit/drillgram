//! A UML communication diagram (J112, `uml/communication.ts`): an interaction drawn as boxes and
//! links. Each pair of lifelines that exchange messages has one link, along which its messages are
//! listed by their numbers by nesting ("1", "1.1", "2"), each with an arrow towards its receiver.
//!
//! The interaction stays JSON (`Value`), walked as JavaScript walks it. An id or a lifeline is
//! used as the key JavaScript makes of it (`String(value)`), as a `Map` of the model keys by it in
//! all the model writes.

use std::collections::HashMap;

use indexmap::IndexMap;
use serde_json::Value;

use crate::boxes::is_placed;
use crate::interactions::is_message;
use crate::js;
use crate::line_labels::template;
use crate::model::{Point, View};

/// `isCommunicationView`: a view that shows an interaction drawn as a communication diagram.
pub fn is_communication_view(view: Option<&View>) -> bool {
    view.is_some_and(|v| {
        v.interaction.is_some() && v.notation.as_deref() == Some("umlCommunication")
    })
}

/// The key JavaScript makes of a value of an interaction: the text itself, else `String(value)`.
fn key(value: Option<&Value>) -> String {
    template(value)
}

fn operands(fragment: &serde_json::Map<String, Value>) -> impl Iterator<Item = &[Value]> {
    fragment
        .get("operands")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|operand| {
            operand
                .get("fragments")
                .and_then(Value::as_array)
                .map_or(&[][..], Vec::as_slice)
        })
}

/// The calls each lifeline handles, the innermost last, by their numbers.
type Open = HashMap<String, Vec<String>>;

/// `messageNumbers`: every message's number by nesting, by its id.
pub fn message_numbers(interaction: &Value) -> HashMap<String, String> {
    let mut numbers = HashMap::new();
    // How many messages each call holds so far, by its number; "" for the top.
    let mut held: HashMap<String, usize> = HashMap::new();
    let fragments = interaction
        .get("fragments")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    walk_numbers(fragments, Open::new(), &mut numbers, &mut held);
    numbers
}

fn walk_numbers(
    fragments: &[Value],
    start: Open,
    numbers: &mut HashMap<String, String>,
    held: &mut HashMap<String, usize>,
) -> Open {
    let mut open = start;
    for fragment in fragments {
        let Some(fragment) = fragment.as_object() else {
            continue;
        };
        if is_message(fragment) {
            let from = key(fragment.get("from"));
            let calls = open.get(&from).cloned().unwrap_or_default();
            let within = calls.last().cloned().unwrap_or_default();
            let count = held.get(&within).copied().unwrap_or(0) + 1;
            held.insert(within.clone(), count);
            let count = js::number_string(count as f64);
            let number = if within.is_empty() {
                count
            } else {
                format!("{within}.{count}")
            };
            numbers.insert(key(fragment.get("id")), number.clone());
            match fragment.get("kind").and_then(Value::as_str) {
                Some("sync") => {
                    let to = key(fragment.get("to"));
                    let mut receiving = open.get(&to).cloned().unwrap_or_default();
                    receiving.push(number);
                    open.insert(to, receiving);
                }
                Some("reply") => {
                    let kept = calls[..calls.len().saturating_sub(1)].to_vec();
                    open.insert(from, kept);
                }
                Some("destroy") => {
                    open.insert(key(fragment.get("to")), Vec::new());
                }
                _ => {}
            }
            continue;
        }
        if fragment.get("operator").and_then(Value::as_str) == Some("alt") {
            // The operands of an `alt` are alternatives: each starts from the calls open before it.
            let before = open.clone();
            for inside in operands(fragment) {
                open = walk_numbers(inside, before.clone(), numbers, held);
            }
        } else {
            for inside in operands(fragment) {
                open = walk_numbers(inside, open, numbers, held);
            }
        }
    }
    open
}

/// A message along a link of a communication diagram, with its number by nesting.
#[derive(Clone, Debug)]
pub struct LinkedMessage<'w> {
    pub number: String,
    pub message: &'w Value,
}

/// A link of a communication diagram: between two lifelines, `from` the sender of its first message.
#[derive(Clone, Debug)]
pub struct CommunicationLine<'w> {
    pub from: String,
    pub to: String,
    pub messages: Vec<LinkedMessage<'w>>,
}

/// `communicationLines` without their labels: one link per pair of lifelines that exchange
/// messages, in the order of their first message, between lifelines `shown` on `view`.
pub fn communication_lines<'w>(interaction: &'w Value, view: &View) -> Vec<CommunicationLine<'w>> {
    let numbers = message_numbers(interaction);
    let mut lines: IndexMap<String, CommunicationLine<'w>> = IndexMap::new();
    let fragments = interaction
        .get("fragments")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    walk_lines(fragments, view, &numbers, &mut lines);
    lines.into_values().collect()
}

fn walk_lines<'w>(
    fragments: &'w [Value],
    view: &View,
    numbers: &HashMap<String, String>,
    lines: &mut IndexMap<String, CommunicationLine<'w>>,
) {
    for message in fragments {
        let Some(fragment) = message.as_object() else {
            continue;
        };
        if !is_message(fragment) {
            for inside in operands(fragment) {
                walk_lines(inside, view, numbers, lines);
            }
            continue;
        }
        let (from, to) = (key(fragment.get("from")), key(fragment.get("to")));
        if !is_placed(view, &from) || !is_placed(view, &to) {
            continue;
        }
        // `[from, to].sort().join(' ')`: by UTF-16 code units.
        let mut pair = [from.as_str(), to.as_str()];
        if js::utf16_cmp(pair[0], pair[1]).is_gt() {
            pair.reverse();
        }
        let line = lines
            .entry(pair.join(" "))
            .or_insert_with(|| CommunicationLine {
                from: from.clone(),
                to: to.clone(),
                messages: Vec::new(),
            });
        line.messages.push(LinkedMessage {
            number: numbers
                .get(&key(fragment.get("id")))
                .cloned()
                .unwrap_or_else(|| "undefined".into()),
            message,
        });
    }
}

/// `communicationLabel`: a link's messages by number, joined by ` / `, each with an arrow towards
/// its receiver as the link runs from the middle of its `from` card to that of its `to` card
/// (`from` left of `to` without places: `Point(0, 0)` and `Point(1, 0)`).
pub fn communication_label(line: &CommunicationLine, from: Point, to: Point) -> String {
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    let across = dx.abs() >= dy.abs();
    let forward = if across {
        if dx >= 0.0 { "→" } else { "←" }
    } else if dy >= 0.0 {
        "↓"
    } else {
        "↑"
    };
    let back = match forward {
        "→" => "←",
        "←" => "→",
        "↓" => "↑",
        _ => "↓",
    };
    line.messages
        .iter()
        .map(|m| {
            let way = if key(m.message.get("from")) == line.from {
                forward
            } else {
                back
            };
            // `linkedMessageLabel`: "1.1: new".
            format!("{}: {} {way}", m.number, template(m.message.get("text")))
        })
        .collect::<Vec<_>>()
        .join(" / ")
}
