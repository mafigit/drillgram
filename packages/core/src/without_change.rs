//! A change that the server does not take is taken back (J197), and what the user did after it stays
//! where it does not need it: `withoutChange` of apps/web (lib/withoutChange.ts), which says why it
//! goes by the ids that a change makes and names.

use std::rc::Rc;

use serde_json::{Value, json};

use crate::event::Applied;
use crate::history::{History, MAX_LOG};
use crate::model::Workspace;
use crate::quick::HashSet;

type Ids = HashSet<String>;

/// Where a state of the history with the change is in the one without it.
#[derive(Clone)]
struct Mark {
    /// The place there of what this state is without the change.
    at: usize,
    /// The ids that stand for something here that is not there, as `ids_of` names them.
    lost: Rc<Ids>,
}

/// Two histories played side by side: with the change that is taken back, and without it.
struct Both {
    all: History,
    left: History,
    /// One for each state of `all`.
    marks: Vec<Mark>,
}

/// The entries that stay of `later`, which were made after `refused`, when that one is taken back.
/// Places in the timeline are counted without what is gone. And whether something the user changed or
/// said went too. `before`: the history that `refused` was made on, as it is shown now.
pub fn without_change(
    before: &History,
    refused: &Value,
    later: &[Value],
) -> Applied<(Vec<Value>, bool)> {
    let mark = |at| Mark {
        at,
        lost: Rc::default(),
    };
    let mut both = Both {
        all: before.clone(),
        left: before.clone(),
        marks: (0..=before.log().len()).map(mark).collect(),
    };
    if type_of(refused) == Some("change") {
        both.change(refused, false)?;
    } else {
        both.all.replay_one(refused)?;
    }
    let mut entries = Vec::new();
    let mut more = false;
    for entry in later {
        match type_of(entry) {
            Some("wentTo" | "restored") => entries.extend(both.moved(entry)?),
            Some("change") => {
                if both.change(entry, true)? {
                    entries.push(entry.clone());
                } else {
                    more = true;
                }
            }
            _ => {
                if both.said(entry)? {
                    entries.push(entry.clone());
                } else {
                    more = true;
                }
            }
        }
    }
    Ok((entries, more))
}

impl Both {
    fn mark(&self) -> &Mark {
        &self.marks[self.all.cursor()]
    }

    /// The ids, as a change writes them, that stand for something else now than was meant.
    fn others(&self) -> Ids {
        let lost = &self.mark().lost;
        if lost.is_empty() {
            return Ids::default();
        }
        others(lost, &ids_now(&self.left))
    }

    /// A change goes into the history with the refused one, and into the other if it can stay.
    fn change(&mut self, entry: &Value, may: bool) -> Applied<bool> {
        let (cursor, had) = (self.all.cursor(), ids_now(&self.all));
        if !self.all.replay_one(entry)? {
            // It does nothing any more (somebody else's change came before it), or this version
            // cannot read it: it goes on as it is, if it does nothing without the other either.
            return Ok(may && !self.left.clone().replay_one(entry)?);
        }
        let mark = self.marks[cursor].clone();
        let there = ids_now(&self.all);
        let made = missing(&there, &had);
        let left = if may {
            self.stays(entry, &made, &mark.lost)?
        } else {
            None
        };
        let stays = left.is_some();
        if let Some(left) = left {
            // The oldest change of a full log went into its base.
            if !joined(entry, &left) && self.left.cursor() == MAX_LOG {
                for mark in &mut self.marks {
                    mark.at = mark.at.saturating_sub(1);
                }
            }
            self.left = left;
        }
        let mut lost = if stays {
            missing(&mark.lost, &made)
        } else {
            mark.lost.iter().cloned().chain(made).collect()
        };
        lost.retain(|id| there.contains(id));
        let kept = if joined(entry, &self.all) {
            cursor - 1
        } else {
            cursor
        };
        self.marks.truncate(kept + 1);
        self.marks.push(Mark {
            at: self.left.cursor(),
            lost: Rc::new(lost),
        });
        if kept == MAX_LOG {
            self.marks.remove(0);
        }
        Ok(stays)
    }

    /// The history without the refused change, with this one: none where it cannot stay.
    fn stays(&self, entry: &Value, made: &Ids, lost: &Ids) -> Applied<Option<History>> {
        let had = ids_now(&self.left);
        if names(&entry["event"], &others(lost, &had)) {
            return Ok(None);
        }
        let mut tried = self.left.clone();
        // A label that would only now go into the change that drew its line is no step of its own any
        // more: undone on its own, it would still be there.
        let stays = tried.replay_one(entry)?
            && joined(entry, &tried) == joined(entry, &self.all)
            && missing(&ids_now(&tried), &had) == *made;
        Ok(stays.then_some(tried))
    }

    /// A step along the timeline, or a version restored; none where that is no step any more.
    fn moved(&mut self, entry: &Value) -> Applied<Option<Value>> {
        self.all.replay_one(entry)?;
        self.marks.truncate(self.all.log().len() + 1);
        let mut there = entry.clone();
        there["position"] = json!(self.mark().at);
        Ok(self.left.replay_one(&there)?.then_some(there))
    }

    /// What somebody said stays, also about what is gone, as when that is deleted: but not on a card
    /// it was not put on, nor as an answer to nothing.
    fn said(&mut self, entry: &Value) -> Applied<bool> {
        let elsewhere = type_of(entry) == Some("comment")
            && names(&entry["event"]["card"]["object"], &self.others());
        let mut there = self.left.clone();
        let (here, stays) = (self.all.replay_one(entry)?, there.replay_one(entry)?);
        if elsewhere || (here && !stays) {
            return Ok(false);
        }
        self.left = there;
        Ok(true)
    }
}

fn type_of(value: &Value) -> Option<&str> {
    value.get("type").and_then(Value::as_str)
}

/// Whether a label went into the change that drew its line (`History::record`).
fn joined(entry: &Value, after: &History) -> bool {
    type_of(&entry["event"]) == Some("connectionLabelled")
        && after
            .log()
            .last()
            .map(|last| &last["event"])
            .and_then(type_of)
            == Some("connected")
}

fn ids_now(history: &History) -> Ids {
    ids_of(&history.shared(history.cursor()))
}

const INSIDE: &str = "inside-";

/// Everything in a workspace that a change can name, each by its kind and its id, which is the last
/// word.
fn ids_of(ws: &Workspace) -> Ids {
    let mut ids = Ids::default();
    let objects = ws.model.objects.iter().map(|o| format!("object {}", o.id));
    ids.extend(objects);
    let connections = ws.model.connections.iter();
    ids.extend(connections.map(|c| format!("connection {}", c.id)));
    for view in &ws.views {
        // The view inside a box is there once it was opened, always under the same id.
        if !view.id.starts_with(INSIDE) {
            ids.insert(format!("view {}", view.id));
        }
        for group in view.groups.iter().flat_map(|groups| groups.iter()) {
            ids.insert(format!("group {} {}", view.id, group.id));
        }
        for step in view.flow.iter().flat_map(|flow| &flow.steps) {
            ids.insert(format!("step {} {}", view.id, step.id));
        }
    }
    for group in ws.tags.iter().flatten() {
        ids.insert(format!("tags {}", group.id));
        ids.extend(group.tags.iter().map(|tag| format!("tag {}", tag.id)));
    }
    for decision in ws.decisions.iter().flatten() {
        ids.insert(format!("decision {}", decision.number));
    }
    for (id, interaction) in ws.interactions.iter().flatten() {
        ids.insert(format!("interaction {id}"));
        within(interaction, &format!("part {id}"), &mut ids);
    }
    for source in ws.sysml_sources.iter().flatten() {
        ids.insert(format!(
            "source {}",
            source["id"].as_str().unwrap_or_default()
        ));
    }
    ids
}

/// The ids of the messages and fragments of an interaction, and of what a timing diagram says of it.
fn within(value: &Value, under: &str, ids: &mut Ids) {
    match value {
        Value::Array(all) => all.iter().for_each(|one| within(one, under, ids)),
        Value::Object(fields) => {
            for (key, one) in fields {
                match one {
                    Value::String(id) if key == "id" => {
                        ids.insert(format!("{under} {id}"));
                    }
                    _ => within(one, under, ids),
                }
            }
        }
        _ => {}
    }
}

fn missing(from: &Ids, there: &Ids) -> Ids {
    from.difference(there).cloned().collect()
}

/// The ids, as a change writes them, that are there and stand for something else than was meant.
fn others(lost: &Ids, there: &Ids) -> Ids {
    let mut found = Ids::default();
    for id in lost.intersection(there) {
        let last = id.rsplit(' ').next().unwrap_or_default();
        found.insert(last.to_owned());
        if id.starts_with("object ") {
            found.insert(format!("{INSIDE}{last}"));
        }
    }
    found
}

/// Whether something of a change is one of these ids, or a text of it has one as a word (a hint is
/// named by the ids it is about). A name that reads like one counts too: rather too much goes than
/// something wrong stays.
fn names(value: &Value, ids: &Ids) -> bool {
    let in_text = |text: &str| {
        let apart = |c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-');
        ids.contains(text) || text.split(apart).any(|word| ids.contains(word))
    };
    if ids.is_empty() {
        return false;
    }
    match value {
        Value::String(text) => in_text(text),
        Value::Number(number) => ids.contains(&crate::js::stringify(&json!(number))),
        Value::Array(all) => all.iter().any(|one| names(one, ids)),
        Value::Object(fields) => {
            let mut fields = fields.iter();
            fields.any(|(key, one)| in_text(key) || names(one, ids))
        }
        Value::Null | Value::Bool(_) => false,
    }
}
