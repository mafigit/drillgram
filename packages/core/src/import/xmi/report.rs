//! What reading XMI gives besides the diagram (`uml/xmiReport.ts`): a tally of what was read
//! otherwise than as written, or skipped, and the report in words.

use indexmap::IndexMap;
use serde_json::{Value, json};

use super::elements::ENTRY;
use super::tree::Tree;
use crate::import::Fields;

/// `XmiNotes`: in the order first met.
#[derive(Default)]
pub(super) struct Notes(IndexMap<(String, String), usize>);

impl Notes {
    /// `what` in the singular, `how` what happened to it, `count` times.
    pub(super) fn add_all(&mut self, tree: &Tree, count: usize, what: &str, how: &str) {
        if count == 0 {
            return;
        }
        let key = (what.to_owned(), how.to_owned());
        *self.0.entry(key).or_insert_with(|| {
            tree.grow(what.len() + how.len() + ENTRY);
            0
        }) += count;
    }

    pub(super) fn add(&mut self, tree: &Tree, what: &str, how: &str) {
        self.add_all(tree, 1, what, how);
    }
}

/// `XmiReport`.
pub(super) struct Report {
    pub(super) flavour: String,
    pub(super) elements: usize,
    pub(super) relationships: usize,
    /// How many messages were read, of an interaction read for a sequence diagram.
    pub(super) messages: Option<usize>,
    /// Where the places came from.
    pub(super) layout: &'static str,
    pub(super) notes: Notes,
}

/// `pluralOf`: `Classes`, `Dependencies`, `Gateways`, `ends`.
fn plural_of(word: &str) -> String {
    if let Some(stem) = word.strip_suffix('y')
        && stem
            .chars()
            .next_back()
            .is_some_and(|c| !"aeiouAEIOU".contains(c))
    {
        return format!("{stem}ies");
    }
    let hisses = ["s", "x", "z", "ch", "sh"];
    if hisses.iter().any(|end| word.ends_with(end)) {
        return format!("{word}es");
    }
    format!("{word}s")
}

fn plural(n: usize, one: &str) -> String {
    if n == 1 {
        format!("1 {one}")
    } else {
        format!("{n} {}", plural_of(one))
    }
}

impl Report {
    pub(super) fn value(&self) -> Value {
        let notes = &self.notes.0;
        let notes: Vec<Value> = notes
            .iter()
            .map(|((what, how), count)| json!({ "count": count, "what": what, "how": how }))
            .collect();
        Fields::default()
            .set("flavour", self.flavour.as_str())
            .set("elements", self.elements)
            .set("relationships", self.relationships)
            .maybe("messages", self.messages)
            .set("layout", self.layout)
            .set("notes", notes)
            .done()
    }

    /// `xmiReportText`: the report in words, for a person and an agent.
    pub(super) fn words(&self) -> String {
        let mut said = vec![format!(
            "{} and {} read{}.",
            plural(self.elements, "element"),
            plural(self.relationships, "relationship"),
            if self.layout == "none" {
                ""
            } else {
                ", laid out as in the file"
            }
        )];
        let messages = self.messages;
        said.extend(messages.map(|messages| format!("{} read.", plural(messages, "message"))));
        for ((what, how), count) in &self.notes.0 {
            said.push(format!("{} {how}.", plural(*count, what)));
        }
        said.join(" ")
    }
}
