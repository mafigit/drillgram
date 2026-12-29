//! An interaction as PlantUML: a sequence diagram (J107, `uml/plantumlSequence.ts` of the model), its activations
//! after the messages, and a timing diagram (J115, `uml/plantumlTiming.ts`).

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::super::created;
use super::super::words::{filled, id, list, quotable, text};
use super::boxes::named;
use crate::js::number_string;

fn part<'v>(of: &'v Value, key: &str) -> &'v str {
    text(of, key).unwrap_or_default()
}

fn lifelines(interaction: &Value) -> Vec<&str> {
    let lifelines = list(interaction, "lifelines").iter();
    lifelines.map(|l| part(l, "object")).collect()
}

struct Sequence<'v> {
    elements: HashMap<&'v str, &'v Value>,
    lifelines: Vec<&'v str>,
    created: HashSet<&'v str>,
    /// How often each lifeline is active.
    active: HashMap<&'v str, usize>,
    lines: Vec<String>,
}

impl<'v> Sequence<'v> {
    fn is_person(&self, id: &str) -> bool {
        let element = self.elements.get(id);
        element.is_some_and(|e| text(e, "kind") == Some("person"))
    }

    fn name(&self, id: &str) -> String {
        let element = self.elements.get(id);
        named(id, element.and_then(|e| text(e, "name")).unwrap_or(id))
    }

    fn message(&mut self, item: &'v Value, indent: &str) {
        let [from, to, kind] = ["from", "to", "kind"].map(|key| part(item, key));
        if kind == "create" && self.created.remove(to) {
            let who = if self.is_person(to) { "actor " } else { "" };
            let line = format!("{indent}create {who}{}", self.name(to));
            self.lines.push(line);
        }
        let arrow = match kind {
            "async" => "->>",
            "reply" | "create" => "-->",
            _ => "->",
        };
        let said = quotable(part(item, "text"));
        self.lines
            .push(format!("{indent}{from} {arrow} {to} : {said}"));
        match kind {
            "sync" if from != to => {
                self.lines.push(format!("{indent}activate {to}"));
                *self.active.entry(to).or_default() += 1;
            }
            "reply" => {
                if let Some(active) = self.active.get_mut(from).filter(|active| **active > 0) {
                    *active -= 1;
                    self.lines.push(format!("{indent}deactivate {from}"));
                }
            }
            "destroy" => {
                self.lines.push(format!("{indent}destroy {to}"));
                self.active.remove(to);
            }
            _ => {}
        }
    }

    fn write(&mut self, items: &'v [Value], indent: &str) {
        for item in items {
            if item.get("kind").is_some() {
                self.message(item, indent);
                continue;
            }
            let operator = part(item, "operator");
            if operator == "ref" {
                let covers = list(item, "covers").iter().filter_map(Value::as_str);
                let mut covers: Vec<&str> = covers.collect();
                if covers.is_empty() {
                    covers.clone_from(&self.lifelines);
                }
                let (over, said) = (covers.join(", "), quotable(part(item, "text")));
                self.lines.push(format!("{indent}ref over {over} : {said}"));
                continue;
            }
            for (at, operand) in list(item, "operands").iter().enumerate() {
                let guard = filled(operand, "guard").map(|guard| format!(" {}", quotable(guard)));
                let word = if at == 0 { operator } else { "else" };
                self.lines
                    .push(format!("{indent}{word}{}", guard.unwrap_or_default()));
                self.write(list(operand, "fragments"), &format!("{indent}  "));
            }
            self.lines.push(format!("{indent}end"));
        }
    }
}

pub(super) fn sequence(diagram: &Value) -> Vec<String> {
    let Some(interaction) = diagram.get("interaction") else {
        return Vec::new();
    };
    let fragments = list(interaction, "fragments");
    let mut first = HashSet::new();
    created(fragments, &mut first, &mut HashSet::new());
    let mut writing = Sequence {
        elements: (list(diagram, "elements").iter().map(|e| (id(e), e))).collect(),
        lifelines: lifelines(interaction),
        created: first,
        active: HashMap::new(),
        lines: Vec::new(),
    };
    for lifeline in writing.lifelines.clone() {
        if !writing.created.contains(lifeline) {
            let person = writing.is_person(lifeline);
            let who = if person { "actor" } else { "participant" };
            let line = format!("{who} {}", writing.name(lifeline));
            writing.lines.push(line);
        }
    }
    writing.write(fragments, "");
    writing.lines
}

/// Every message, top to bottom.
fn messages<'v>(items: &'v [Value], found: &mut Vec<&'v Value>) {
    for item in items {
        if item.get("kind").is_some() {
            found.push(item);
            continue;
        }
        for operand in list(item, "operands") {
            messages(list(operand, "fragments"), found);
        }
    }
}

/// A state as PlantUML reads it: a word as it is, anything else in quotes.
fn state(said: &str) -> String {
    let said = quotable(said);
    let word = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-');
    if !said.is_empty() && said.chars().all(word) {
        said
    } else {
        format!("\"{said}\"")
    }
}

/// Each lifeline declared, then each time once with the states it brings and the messages sent then, then the
/// constraints under the lifeline each stands over.
pub(super) fn timing(diagram: &Value) -> Vec<String> {
    let Some(interaction) = diagram.get("interaction") else {
        return Vec::new();
    };
    let elements = list(diagram, "elements").iter();
    let names: HashMap<&str, String> = elements
        .map(|e| (id(e), quotable(part(e, "name"))))
        .collect();
    let order = lifelines(interaction);
    let mut lines: Vec<String> = Vec::new();
    for lifeline in list(interaction, "lifelines") {
        let own = part(lifeline, "object");
        let values = text(lifeline, "timeline") == Some("value");
        let style = if values { "concise" } else { "robust" };
        let name = names.get(own).filter(|name| !name.is_empty());
        let name = name.map_or(own, String::as_str);
        lines.push(format!("{style} \"{name}\" as {own}"));
    }
    let time = |of: &Value, key: &str| of.get(key).and_then(Value::as_f64);
    // By time, the states first in the order of the lifelines, then the messages in their rows.
    let mut moments: Vec<(f64, usize, String)> = Vec::new();
    for change in list(interaction, "stateChanges") {
        let lifeline = part(change, "lifeline");
        let row = order.iter().position(|one| *one == lifeline);
        let line = format!("{lifeline} is {}", state(part(change, "state")));
        let at = time(change, "at").unwrap_or_default();
        moments.push((at, row.map_or(0, |row| row + 1), line));
    }
    let mut sent = Vec::new();
    messages(list(interaction, "fragments"), &mut sent);
    for (row, message) in sent.into_iter().enumerate() {
        let reply = text(message, "kind") == Some("reply");
        let arrow = if reply { "-->" } else { "->" };
        let [from, to, said] = ["from", "to", "text"].map(|key| part(message, key));
        let line = format!("{from} {arrow} {to} : {}", quotable(said));
        let at = time(message, "at").unwrap_or((row + 1) as f64);
        moments.push((at, usize::MAX, line));
    }
    moments.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    let mut now = None;
    for (at, _, line) in moments {
        if now != Some(at) {
            lines.push(format!("@{}", number_string(at)));
            now = Some(at);
        }
        lines.push(line);
    }
    for lifeline in order {
        let own = list(interaction, "timeConstraints").iter();
        let own = own.filter(|c| text(c, "lifeline") == Some(lifeline));
        let own: Vec<String> = own
            .map(|c| {
                let from = time(c, "from").unwrap_or_default();
                let to = time(c, "to").unwrap_or(from);
                let [from, to] = [from, to].map(number_string);
                format!("@{from} <-> @{to} : {}", quotable(part(c, "text")))
            })
            .collect();
        if !own.is_empty() {
            lines.push(format!("@{lifeline}"));
            lines.extend(own);
        }
    }
    lines
}
