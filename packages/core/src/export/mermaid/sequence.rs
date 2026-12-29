//! Mermaid's sequence diagram: of a flow (J97, `sequenceAsMermaid` of the model's `diagram/sequence.ts`) and of
//! an interaction (J107, `uml/mermaidSequence.ts`).

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::super::words::{filled, id, list, text, unbroken};
use super::super::{checked, no_timing};
use super::title_line;
use crate::js::lower;
use crate::model::{View, Workspace};
use crate::scene::sequence::Told;
use crate::session::Fault;

/// `MERMAID_WORDS`: the words of Mermaid's sequence diagrams, which cannot be the name of a participant.
const WORDS: [&str; 30] = [
    "participant",
    "actor",
    "as",
    "end",
    "loop",
    "alt",
    "else",
    "opt",
    "par",
    "and",
    "critical",
    "break",
    "rect",
    "note",
    "over",
    "left",
    "right",
    "of",
    "activate",
    "deactivate",
    "autonumber",
    "title",
    "box",
    "create",
    "destroy",
    "link",
    "links",
    "properties",
    "details",
    "option",
];

fn is_word(id: &str) -> bool {
    WORDS.contains(&lower(id).as_str())
}

/// `mermaidText`: on one line, with what would end a statement as its entity codes.
fn said(text: &str) -> String {
    let coded = |c| match c {
        '#' => "#35;".to_string(),
        ';' => "#59;".to_string(),
        other => String::from(other),
    };
    unbroken(text).chars().map(coded).collect()
}

/// `mermaidParticipantIds`: a word of Mermaid gets an underscore, and more while it is another's.
struct Ids<'v>(HashMap<&'v str, String>);

impl<'v> Ids<'v> {
    fn of(participants: &[&'v str]) -> Self {
        let own = participants.iter().filter(|id| !is_word(id));
        let mut taken: HashSet<String> = own.map(|id| id.to_string()).collect();
        let mut ids = HashMap::new();
        for id in participants.iter().filter(|id| is_word(id)) {
            let mut safe = format!("{id}_");
            while !taken.insert(safe.clone()) {
                safe.push('_');
            }
            ids.insert(*id, safe);
        }
        Ids(ids)
    }

    fn id<'a>(&'a self, id: &'a str) -> &'a str {
        self.0.get(id).map_or(id, String::as_str)
    }
}

/// `sequenceAsMermaid`: people as actors, a reply as a dashed message.
pub(in crate::export) fn flow(
    ws: &Workspace,
    view: &View,
    participants: &[String],
    steps: &[Told],
) -> String {
    let ids = Ids::of(&participants.iter().map(String::as_str).collect::<Vec<_>>());
    let title = title_line(&crate::scene::diagram_title(ws, view));
    let mut lines = vec!["---".into(), title, "---".into(), "sequenceDiagram".into()];
    for o in participants
        .iter()
        .filter_map(|id| crate::boxes::object(ws, id))
    {
        let who = if o.kind == "person" {
            "actor"
        } else {
            "participant"
        };
        lines.push(format!("  {who} {} as {}", ids.id(&o.id), said(&o.name)));
    }
    for step in steps {
        let arrow = if step.reply { "-->>" } else { "->>" };
        let (from, to) = (ids.id(&step.from), ids.id(&step.to));
        lines.push(format!("  {from}{arrow}{to}: {}", said(&step.label)));
    }
    lines.join("\n") + "\n"
}

fn is_message(item: &Value) -> bool {
    item.get("kind").is_some()
}

/// The lifelines a message creates before anything else happens with them.
fn created<'v>(items: &'v [Value], found: &mut HashSet<&'v str>, seen: &mut HashSet<&'v str>) {
    for item in items {
        if !is_message(item) {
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

struct Writing<'v> {
    elements: HashMap<&'v str, &'v Value>,
    lifelines: Vec<&'v str>,
    ids: Ids<'v>,
    created: HashSet<&'v str>,
    lines: Vec<String>,
}

impl<'v> Writing<'v> {
    fn declared(&self, id: &str) -> String {
        let element = self.elements.get(id);
        let person = element.is_some_and(|e| text(e, "kind") == Some("person"));
        let who = if person { "actor" } else { "participant" };
        let name = element.and_then(|e| text(e, "name")).unwrap_or(id);
        format!("{who} {} as {}", self.ids.id(id), said(name))
    }

    fn message(&mut self, item: &'v Value, indent: &str) {
        let [from, to] = ["from", "to"].map(|end| text(item, end).unwrap_or_default());
        let kind = text(item, "kind").unwrap_or_default();
        if kind == "create" && self.created.remove(to) {
            self.lines
                .push(format!("{indent}create {}", self.declared(to)));
        }
        let (from, to) = (self.ids.id(from), self.ids.id(to));
        if kind == "destroy" {
            self.lines.push(format!("{indent}destroy {to}"));
        }
        let arrow = match kind {
            "async" => "-)",
            "reply" => "-->>",
            "destroy" => "-x",
            _ => "->>",
        };
        let words = said(text(item, "text").unwrap_or_default());
        self.lines
            .push(format!("{indent}{from}{arrow}{to}: {words}"));
    }

    /// The first and the last lifeline a `ref` covers.
    fn covered(&self, fragment: &'v Value) -> String {
        let covers = list(fragment, "covers").iter().filter_map(Value::as_str);
        let mut ids: Vec<&str> = covers.collect();
        if ids.is_empty() {
            ids.clone_from(&self.lifelines);
        }
        let last = ids.iter().skip(1).last();
        let ends: Vec<&str> = (ids.first().into_iter().chain(last))
            .map(|id| self.ids.id(id))
            .collect();
        ends.join(",")
    }

    fn write(&mut self, items: &'v [Value], indent: &str) {
        for item in items {
            if is_message(item) {
                self.message(item, indent);
                continue;
            }
            let operator = text(item, "operator").unwrap_or_default();
            if operator == "ref" {
                let name = said(text(item, "text").unwrap_or_default());
                let line = format!("{indent}Note over {}: ref {name}", self.covered(item));
                self.lines.push(line);
                continue;
            }
            for (at, operand) in list(item, "operands").iter().enumerate() {
                let word = match operator {
                    _ if at == 0 => operator,
                    "par" => "and",
                    "critical" => "option",
                    _ => "else",
                };
                let guard = filled(operand, "guard").map(|guard| format!(" {}", said(guard)));
                self.lines
                    .push(format!("{indent}{word}{}", guard.unwrap_or_default()));
                self.write(list(operand, "fragments"), &format!("{indent}  "));
            }
            self.lines.push(format!("{indent}end"));
        }
    }
}

/// `mermaidSequenceFormat.serialize`: a lifeline that a message creates is declared there.
pub(in crate::export) fn write(diagram: &Value) -> Result<String, Fault> {
    checked(diagram)?;
    no_timing(diagram, "Mermaid")?;
    let interaction = &diagram["interaction"];
    let fragments = list(interaction, "fragments");
    let lifelines = list(interaction, "lifelines").iter();
    let lifelines: Vec<&str> = lifelines.filter_map(|l| text(l, "object")).collect();
    let mut first = HashSet::new();
    created(fragments, &mut first, &mut HashSet::new());
    let title = title_line(text(diagram, "title").unwrap_or("Sequence diagram"));
    let mut writing = Writing {
        elements: (list(diagram, "elements").iter().map(|e| (id(e), e))).collect(),
        ids: Ids::of(&lifelines),
        lifelines,
        created: first,
        lines: vec!["---".into(), title, "---".into(), "sequenceDiagram".into()],
    };
    for lifeline in writing.lifelines.clone() {
        if !writing.created.contains(lifeline) {
            let line = format!("  {}", writing.declared(lifeline));
            writing.lines.push(line);
        }
    }
    writing.write(fragments, "  ");
    Ok(writing.lines.join("\n") + "\n")
}
