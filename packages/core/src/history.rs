//! The change log of a workspace with a cursor for undo and redo, as `diagram/history.ts` keeps
//! it, and the entries of the log as the server keeps them (`diagram/log.ts`): what an editor
//! adds up to (`replay`).
//!
//! The reference keeps every state between the changes, sharing their parts; Rust would copy each
//! whole. So the core keeps some (the base, one every [`EVERY`] changes or so, where the cursor is
//! and the newest) and replays the log to the rest: the reducer gives the same workspace for the
//! same events every time. A copy of a history shares the states kept with the one it came from.

use std::borrow::Cow;
use std::collections::VecDeque;
use std::sync::Arc;

use serde_json::{Map, Value, json};

use crate::between::{Between, Way};
use crate::comments::apply_comment;
use crate::event::{Applied, NotApplied};
use crate::events::apply_event;
use crate::from_text::from_text;
use crate::js;
use crate::loaded;
use crate::model::Workspace;

/// `MAX_LOG`: the log keeps this many changes; older ones become part of the base.
pub const MAX_LOG: usize = 1000;

/// About how many changes apart the states kept are where the steps between them are not.
pub const EVERY: usize = 16;

/// How many bytes the steps of a history take at most, about (`Between::weight`). A change takes a
/// few hundred, so all of the most a log keeps have room; one that made thousands of boxes other
/// ones takes up to some megabytes.
pub const ROOM: usize = 8_000_000;

/// Who made a change other than the person at the editor: an agent over MCP (J7).
pub const AGENT: &str = "agent";

/// `History`: the workspace before the first change, the changes, how many of them are applied,
/// and the comments made beside them.
#[derive(Clone, Debug)]
pub struct History {
    /// The entries of the log, as JSON: `{ at, event, by?, who? }`, and what a saved one held more.
    log: Vec<Value>,
    cursor: usize,
    /// What people said about the diagrams (J17), the threads as JSON.
    comments: Vec<Value>,
    /// Some states: the one after `i` changes with `i`, in their order. The base (0) is always there.
    kept: Vec<(usize, Arc<Workspace>)>,
    /// What is between the newest states, the last of them the last change of the log: with these
    /// any of those states is made from the newest, whatever they are kept of.
    steps: VecDeque<Arc<Between>>,
    /// What the steps take, and may at most ([`ROOM`]).
    weight: usize,
    room: usize,
    /// Where it is kept on: the entries of the log that what was done since says, without their
    /// ids, for a client that writes them where the history came from (`noted`). Off: `None`.
    journal: Option<Vec<Value>>,
}

/// The members of an object made with `json!`.
fn json_map(value: Value) -> Map<String, Value> {
    match value {
        Value::Object(map) => map,
        _ => Map::new(),
    }
}

/// Why a history was not read (`parseHistory` throws `DiagramFormatError`).
#[derive(Debug, Clone, PartialEq)]
pub enum Unread {
    /// The reference refuses it: no history.
    Refused(&'static str),
    /// The core cannot tell what the reference makes of it.
    Unported(String),
}

impl History {
    /// `startHistory`.
    pub fn start(base: Workspace) -> History {
        History {
            log: Vec::new(),
            cursor: 0,
            comments: Vec::new(),
            kept: vec![(0, Arc::new(base))],
            steps: VecDeque::new(),
            weight: 0,
            room: ROOM,
            journal: None,
        }
    }

    /// `emptyWorkspace()`'s history: the start of every log the server keeps.
    pub fn empty() -> History {
        History::start(empty_workspace())
    }

    pub fn log(&self) -> &[Value] {
        &self.log
    }

    pub fn cursor(&self) -> usize {
        self.cursor
    }

    pub fn comments(&self) -> &[Value] {
        &self.comments
    }

    pub fn base(&self) -> &Workspace {
        &self.kept[0].1
    }

    /// `states[i]`: the workspace after `i` changes.
    pub fn state(&mut self, i: usize) -> &Workspace {
        let ws = self.shared(i);
        let at = self.keep(i, ws);
        &self.kept[at].1
    }

    /// Where the first state kept after at least `i` changes is.
    fn from(&self, i: usize) -> usize {
        self.kept.partition_point(|(at, _)| *at < i)
    }

    /// Keeps a state, and says where.
    fn keep(&mut self, i: usize, ws: Arc<Workspace>) -> usize {
        let at = self.from(i);
        if self.kept.get(at).is_none_or(|(there, _)| *there != i) {
            self.kept.insert(at, (i, ws));
        }
        at
    }

    /// The same, shared with the history where it keeps it, and not kept where it does not.
    pub fn shared(&self, i: usize) -> Arc<Workspace> {
        assert!(i <= self.log.len(), "no state after {i} changes");
        let at = self.from(i);
        let after = self.kept.get(at);
        if let Some((_, ws)) = after.filter(|(there, _)| *there == i) {
            return ws.clone();
        }
        let (below, before) = &self.kept[at - 1];
        let below = *below;
        let first = self.first_step();
        // Back from a state after it, where the steps lead there and that is no farther.
        if i >= first
            && let Some((above, after)) = after
            && (below < first || above - i <= i - below)
        {
            let mut ws = Workspace::clone(after);
            for step in self.steps.range(i - first..*above - first).rev() {
                step.make(&mut ws, Way::Back);
            }
            return Arc::new(ws);
        }
        let mut ws = Workspace::clone(before);
        for at in below..i {
            self.on(&mut ws, at);
        }
        Arc::new(ws)
    }

    /// Makes the state before the change at a place the one after it.
    fn on(&self, ws: &mut Workspace, at: usize) {
        if at >= self.first_step() {
            return self.steps[at - self.first_step()].make(ws, Way::On);
        }
        // Every change of the log applied once already: it applies again, alike.
        match apply_event(ws, &self.log[at]["event"]) {
            Ok(Cow::Owned(next)) => *ws = next,
            Ok(Cow::Borrowed(_)) => {}
            Err(why) => panic!("a change of the log does not apply again: {why:?}"),
        }
    }

    /// Goes along a stretch of the log: each change with the state before it.
    pub fn along(&self, from: usize, to: usize, mut act: impl FnMut(&Workspace, &Value)) {
        if from >= to {
            return;
        }
        let mut ws = Workspace::clone(&self.shared(from));
        for at in from..to {
            act(&ws, &self.log[at]["event"]);
            if at + 1 < to {
                self.on(&mut ws, at);
            }
        }
    }

    /// The place of the first change whose step is kept; the log's length where none is.
    fn first_step(&self) -> usize {
        self.log.len() - self.steps.len()
    }

    /// The workspace the editor shows: `states[cursor]`.
    pub fn now(&mut self) -> &Workspace {
        self.state(self.cursor)
    }

    /// Adds a change to the log and the state it made of the one before.
    fn push(&mut self, entry: Value, state: Workspace) {
        let before = self.shared(self.log.len());
        let step = Between::of(&before, &state);
        self.weight += step.weight;
        self.steps.push_back(Arc::new(step));
        self.log.push(entry);
        self.keep(self.log.len(), Arc::new(state));
        // The oldest steps go where all take too much. The states they led to are kept about
        // `EVERY` apart from then on, made while the steps are still there.
        while self.weight > self.room {
            let next = self.first_step() + 1;
            if next - self.kept[self.from(next + 1) - 1].0 >= EVERY {
                let state = self.shared(next);
                self.keep(next, state);
            }
            self.drop_step();
        }
    }

    fn drop_step(&mut self) {
        if let Some(step) = self.steps.pop_front() {
            self.weight -= step.weight;
        }
    }

    /// Keeps the base, the cursor's state, the newest, and states about [`EVERY`] apart up to where
    /// the steps begin, which lead to all after.
    fn thin(&mut self) {
        let (cursor, head, first) = (self.cursor, self.log.len(), self.first_step());
        let mut last = 0;
        self.kept.retain(|(i, ws)| {
            let i = *i;
            if i != cursor && i != head {
                ws.model.places.forget();
            }
            if i > head {
                return false;
            }
            let keep = i == 0 || i == cursor || i == head || (i <= first && i - last >= EVERY);
            if keep {
                last = i;
            }
            keep
        });
    }

    /// Drops the changes after the first `count` and their states. That one is the newest then, and
    /// always kept: the steps lead back from it.
    fn cut(&mut self, count: usize) {
        self.state(count);
        while self.log.len() > count {
            self.log.pop();
            if let Some(step) = self.steps.pop_back() {
                self.weight -= step.weight;
            }
        }
        self.kept.truncate(self.from(count + 1));
    }

    /// `undoFloor`: the fewest changes undo leaves applied: 1 where the workspace was made from an
    /// example (J175), its first change; else 0.
    pub fn undo_floor(&self) -> usize {
        let first = self.log.first().map(|entry| &entry["event"]);
        let started = first.is_some_and(|event| {
            event.get("type").and_then(Value::as_str) == Some("exampleLoaded")
                && event.get("start") == Some(&Value::Bool(true))
        });
        usize::from(started)
    }

    /// `record`: applies a change and logs it. A change that changes nothing is not logged
    /// (`false`); one the reference refuses is `Odd`, and leaves the history as it was.
    pub fn record(
        &mut self,
        event: &Value,
        at: &str,
        by: Option<&str>,
        who: Option<&str>,
    ) -> Applied<bool> {
        let cursor = self.cursor;
        let after = match apply_event(self.state(cursor), event)? {
            Cow::Borrowed(_) => return Ok(false),
            Cow::Owned(after) => after,
        };
        // The label typed right after drawing a connection belongs to that change.
        let drawn = cursor
            .checked_sub(1)
            .and_then(|i| self.log.get(i))
            .and_then(|last| {
                let drawn = &last["event"];
                let joins = event.get("type").and_then(Value::as_str) == Some("connectionLabelled")
                    && drawn.get("type").and_then(Value::as_str) == Some("connected")
                    && drawn.get("label").is_none()
                    && drawn.get("technology").is_none();
                joins.then(|| (last.clone(), drawn.clone()))
            })
            .filter(|_| {
                let shown = self.shared(cursor);
                let newest = shown.model.connections.last();
                matches!((newest, event.get("connection")), (Some(c), Some(Value::String(id))) if c.id == *id)
            });
        let (kept, entry, state) = match drawn {
            Some((last, Value::Object(mut joined))) => {
                // `{ ...last.event, label: event.label, ...(technology) }`: the line had no label,
                // and an absent one stays absent.
                if let Some(label) = event.get("label") {
                    joined.insert("label".into(), label.clone());
                }
                if let Some(technology) = event.get("technology") {
                    joined.insert("technology".into(), technology.clone());
                }
                let joined = Value::Object(joined);
                let before = self.state(cursor - 1);
                let state = match apply_event(before, &joined)? {
                    Cow::Owned(state) => state,
                    Cow::Borrowed(same) => same.clone(),
                };
                let mut entry = last;
                entry["event"] = joined;
                (cursor - 1, entry, state)
            }
            _ => {
                let mut entry = Map::new();
                entry.insert("at".into(), json!(at));
                entry.insert("event".into(), event.clone());
                if let Some(by) = by.filter(|by| !by.is_empty()) {
                    entry.insert("by".into(), json!(by));
                }
                if let Some(who) = who.filter(|who| !who.is_empty()) {
                    entry.insert("who".into(), json!(who));
                }
                (cursor, Value::Object(entry), after)
            }
        };
        self.cut(kept);
        self.push(entry, state);
        if self.log.len() > MAX_LOG {
            let (_, before) = self.kept.remove(0);
            let base = match self.kept.first() {
                Some((1, next)) => next.clone(),
                // Made of the one before, which nobody asks for again, and not of a copy of it.
                _ => {
                    let mut next = Arc::unwrap_or_clone(before);
                    self.on(&mut next, 0);
                    Arc::new(next)
                }
            };
            if self.first_step() == 0 {
                self.drop_step();
            }
            self.log.remove(0);
            self.kept.retain(|(i, _)| *i > 1);
            for (i, _) in &mut self.kept {
                *i -= 1;
            }
            self.kept.insert(0, (0, base));
        }
        self.cursor = self.log.len();
        self.thin();
        // The change as it was asked for, not as it was joined to the line before it: played
        // again, it joins the same way.
        self.note(|| {
            let mut entry = Map::new();
            entry.insert("type".into(), json!("change"));
            entry.insert("at".into(), json!(at));
            entry.insert("event".into(), event.clone());
            if let Some(by) = by.filter(|by| !by.is_empty()) {
                entry.insert("by".into(), json!(by));
            }
            if let Some(who) = who.filter(|who| !who.is_empty()) {
                entry.insert("who".into(), json!(who));
            }
            entry
        });
        Ok(true)
    }

    /// Keeps the entries of what is done from now on (`noted`).
    pub fn keep_notes(&mut self) {
        self.journal.get_or_insert_with(Vec::new);
    }

    /// Becomes a copy of another history. What was noted here stays to be asked for.
    #[cfg(feature = "canvas")]
    pub(crate) fn follow(&mut self, other: &History) {
        let journal = self.journal.take();
        *self = History {
            journal,
            ..other.clone()
        };
    }

    fn note(&mut self, entry: impl FnOnce() -> Map<String, Value>) {
        if let Some(journal) = &mut self.journal {
            journal.push(Value::Object(entry()));
        }
    }

    /// The entries noted so far, the oldest first, as many as there are `ids`, each with its id
    /// first as `changeEntry`, `moveEntry`, `restoreEntry` and `commentEntry` write them, and
    /// how many are left.
    pub fn noted(&mut self, ids: &[String]) -> (Vec<Value>, usize) {
        let Some(journal) = &mut self.journal else {
            return (Vec::new(), 0);
        };
        let taken: Vec<Value> = journal.drain(..ids.len().min(journal.len())).collect();
        let entries = taken
            .into_iter()
            .zip(ids)
            .map(|(entry, id)| {
                let mut with = Map::new();
                with.insert("id".into(), json!(id));
                if let Value::Object(rest) = entry {
                    with.extend(rest);
                }
                Value::Object(with)
            })
            .collect();
        (entries, journal.len())
    }

    /// `Math.min(Math.max(Math.round(position), 0), log.length)`.
    fn clamped(&self, position: f64) -> usize {
        let rounded = js::round(position);
        if rounded.is_nan() || rounded <= 0.0 {
            0
        } else if rounded >= self.log.len() as f64 {
            self.log.len()
        } else {
            rounded as usize
        }
    }

    /// `goTo`: the workspace as it was after `position` changes; the log stays, redo leads
    /// forward. `false`: it is there already.
    pub fn go_to(&mut self, position: f64) -> bool {
        let cursor = self.clamped(position);
        if cursor == self.cursor {
            return false;
        }
        self.cursor = cursor;
        self.thin();
        self.note(|| json_map(json!({ "type": "wentTo", "position": cursor })));
        true
    }

    pub fn undo(&mut self) -> bool {
        self.go_to(self.cursor as f64 - 1.0)
    }

    pub fn redo(&mut self) -> bool {
        self.go_to(self.cursor as f64 + 1.0)
    }

    /// `restore` (J149): the history goes to `position` and the changes after it are dropped for
    /// good. `false`: nothing comes after and it is there already.
    pub fn restore(&mut self, position: f64) -> bool {
        let cursor = self.clamped(position);
        if cursor == self.log.len() {
            let moved = cursor != self.cursor;
            self.cursor = cursor;
            self.thin();
            if moved {
                self.note(|| json_map(json!({ "type": "restored", "position": cursor })));
            }
            return moved;
        }
        self.cut(cursor);
        self.cursor = cursor;
        self.thin();
        self.note(|| json_map(json!({ "type": "restored", "position": cursor })));
        true
    }

    /// A comment (J17): `false` where the reference keeps the threads it had.
    pub fn comment(&mut self, event: &Value, at: &str) -> bool {
        match apply_comment(&self.comments, event, at) {
            Some(threads) => {
                self.comments = threads;
                self.note(|| json_map(json!({ "type": "comment", "at": at, "event": event })));
                true
            }
            None => false,
        }
    }

    /// `changeEntry`: a change applied, and the entry that says it; none for a change that
    /// changes nothing.
    pub fn change_entry(
        &mut self,
        event: &Value,
        at: &str,
        id: &str,
        by: Option<&str>,
        who: Option<&str>,
    ) -> Applied<Option<Value>> {
        if !self.record(event, at, by, who)? {
            return Ok(None);
        }
        let mut entry = Map::new();
        entry.insert("id".into(), json!(id));
        entry.insert("type".into(), json!("change"));
        entry.insert("at".into(), json!(at));
        entry.insert("event".into(), event.clone());
        if let Some(by) = by.filter(|by| !by.is_empty()) {
            entry.insert("by".into(), json!(by));
        }
        if let Some(who) = who.filter(|who| !who.is_empty()) {
            entry.insert("who".into(), json!(who));
        }
        Ok(Some(Value::Object(entry)))
    }

    /// `commentEntry`.
    pub fn comment_entry(&mut self, event: &Value, at: &str, id: &str) -> Option<Value> {
        self.comment(event, at)
            .then(|| json!({ "id": id, "type": "comment", "at": at, "event": event }))
    }

    /// `moveEntry`.
    pub fn move_entry(&mut self, position: f64, id: &str) -> Option<Value> {
        self.go_to(position)
            .then(|| json!({ "id": id, "type": "wentTo", "position": self.cursor }))
    }

    /// `restoreEntry`: no entry when nothing comes after.
    pub fn restore_entry(&mut self, id: &str) -> Option<Value> {
        if self.cursor == self.log.len() {
            return None;
        }
        let position = self.cursor;
        self.restore(position as f64);
        Some(json!({ "id": id, "type": "restored", "position": position }))
    }

    /// `replay`: the history entries add up to, after this one. What is no entry this version
    /// knows is passed over, and so is a change the reference cannot apply. A change the core
    /// does not take is `Unported`: it cannot say what comes after.
    pub fn replay(&mut self, entries: &[Value]) -> Applied<()> {
        for entry in entries {
            let Value::Object(fields) = entry else {
                continue;
            };
            let number = |key: &str| fields.get(key).and_then(Value::as_f64);
            let at = fields.get("at").and_then(Value::as_str);
            let event = fields.get("event").filter(|e| e.is_object());
            match fields.get("type").and_then(Value::as_str) {
                Some("cleared") => {
                    let journal = self.journal.take();
                    *self = History::empty();
                    self.journal = journal;
                }
                Some("wentTo") => {
                    if let Some(position) = number("position") {
                        self.go_to(position);
                    }
                }
                Some("restored") => {
                    if let Some(position) = number("position") {
                        self.restore(position);
                    }
                }
                Some("comment") => {
                    if let (Some(at), Some(event)) = (at, event) {
                        self.comment(event, at);
                    }
                }
                Some("change") => {
                    let (Some(at), Some(event)) = (at, event) else {
                        continue;
                    };
                    if event.get("type").and_then(Value::as_str).is_none() {
                        continue;
                    }
                    let by =
                        (fields.get("by").and_then(Value::as_str) == Some(AGENT)).then_some(AGENT);
                    let who = fields.get("who").and_then(Value::as_str);
                    match self.record(event, at, by, who) {
                        // An event this version cannot apply: the reference throws, and goes on.
                        Ok(_) | Err(NotApplied::Odd(_)) => {}
                        Err(unported) => return Err(unported),
                    }
                }
                _ => {}
            }
        }
        Ok(())
    }

    /// `serializeHistory`: `{ base, log, cursor }`.
    pub fn serialize(&self) -> Value {
        json!({ "base": self.base(), "log": self.log, "cursor": self.cursor })
    }

    /// `parseHistory`: a saved history, its log replayed.
    pub fn parse(text: &str) -> Result<History, Unread> {
        let Ok(value) = from_text::<Value>(text) else {
            return Err(Unread::Refused("Not a history: invalid JSON"));
        };
        let field = |key: &str| value.as_object().and_then(|fields| fields.get(key));
        let log = match field("log") {
            Some(Value::Array(log)) => log,
            _ => return Err(Unread::Refused("Not a history")),
        };
        let shaped = log.iter().all(|entry| {
            entry.is_object()
                && entry.get("at").is_some_and(Value::is_string)
                && entry.get("event").is_some_and(|event| {
                    event.is_object() && event.get("type").is_some_and(Value::is_string)
                })
        });
        let cursor = field("cursor")
            .and_then(Value::as_f64)
            .filter(|c| c.fract() == 0.0 && *c >= 0.0 && *c <= log.len() as f64);
        let (true, Some(cursor)) = (shaped, cursor) else {
            return Err(Unread::Refused("Not a history"));
        };
        // `parseWorkspace(JSON.stringify(base))`.
        let base = match loaded::brought(field("base")) {
            Ok(Some(base)) => base,
            Ok(None) => return Err(Unread::Refused("Not a workspace")),
            Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => {
                return Err(Unread::Unported(why));
            }
        };
        let mut history = match History::applied(base, log.clone()) {
            Ok(history) => history,
            Err(NotApplied::Odd(_)) => {
                return Err(Unread::Refused("Not a history: an event cannot be applied"));
            }
            Err(NotApplied::Unported(why)) => return Err(Unread::Unported(why)),
        };
        history.cursor = cursor as usize;
        history.thin();
        Ok(history)
    }

    /// The base with every change of a log applied after it, as `parseHistory` applies them: none
    /// left out, also one that changes nothing.
    fn applied(base: Workspace, log: Vec<Value>) -> Applied<History> {
        let mut history = History::start(base);
        for (i, entry) in log.into_iter().enumerate() {
            let next = match apply_event(history.state(i), &entry["event"])? {
                Cow::Owned(next) => next,
                Cow::Borrowed(same) => same.clone(),
            };
            history.push(entry, next);
            history.cursor = history.log.len();
            history.thin();
        }
        Ok(history)
    }

    /// A history a client made without the core, from what it keeps of one: where it begins, its
    /// log, where the editor is in it and the comments.
    pub fn adopted(
        base: Workspace,
        log: Vec<Value>,
        cursor: usize,
        comments: Vec<Value>,
    ) -> Applied<History> {
        let mut history = History::applied(base, log)?;
        history.cursor = cursor.min(history.log.len());
        history.comments = comments;
        history.thin();
        Ok(history)
    }
}

/// `emptyWorkspace()`: no boxes, no lines, the Overview.
pub fn empty_workspace() -> Workspace {
    Workspace::empty()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::work::tests::{changes, large, work_of};

    fn added() -> Value {
        json!({ "type": "objectAdded", "view": "landscape", "kind": "box", "name": "Box" })
    }

    #[test]
    fn the_empty_workspace_has_the_overview_and_nothing_else() {
        assert_eq!(
            serde_json::to_string(&empty_workspace()).expect("JSON"),
            json!({
                "model": { "objects": [], "connections": [] },
                "views": [{ "id": "landscape", "positions": {}, "connections": [] }],
            })
            .to_string()
        );
    }

    #[test]
    fn an_entry_says_who_made_a_change_only_when_somebody_is_named() {
        let mut history = History::empty();
        let entry = history
            .change_entry(&added(), "t", "e1", Some(""), Some(""))
            .expect("applies")
            .expect("a change");
        assert_eq!(
            entry,
            json!({ "id": "e1", "type": "change", "at": "t", "event": added() })
        );
        assert_eq!(history.log()[0], json!({ "at": "t", "event": added() }));
        let entry = history
            .change_entry(&added(), "u", "e2", Some(AGENT), Some("Ann"))
            .expect("applies")
            .expect("a change");
        assert_eq!(entry["by"], json!("agent"));
        assert_eq!(
            history.log()[1],
            json!({ "at": "u", "event": added(), "by": "agent", "who": "Ann" })
        );
    }

    fn named(name: &str) -> Value {
        json!({ "type": "objectAdded", "view": "landscape", "kind": "box", "name": name })
    }

    /// Where the boxes stand is written down for the states a change or the editor asks, and let go
    /// of with them: the others are only kept for undo.
    #[test]
    fn states_kept_for_undo_hold_no_places_of_boxes() {
        let mut history = History::empty();
        let held = |history: &History| {
            let kept = history.kept.iter();
            kept.filter(|(_, ws)| ws.model.places.held()).count()
        };
        let ask = |ws: &Workspace| {
            for _ in 0..10 {
                for object in &ws.model.objects {
                    assert_eq!(ws.model.object(&object.id), Some(&**object));
                }
            }
            assert!(ws.model.places.held());
        };
        for i in 0..60 {
            let event = named(&format!("Box {i}"));
            history.record(&event, "t", None, None).expect("applies");
            ask(history.now());
            assert!(held(&history) <= 2, "after {i} changes");
        }
        for _ in 0..40 {
            assert!(history.undo());
            assert!(held(&history) <= 2);
            ask(history.now());
        }
    }

    /// A log of what a person does on a workspace of many boxes, each change on what the ones before
    /// left where it still applies, and the states a replay gives.
    fn played(room: usize, rounds: usize) -> (History, Vec<Value>) {
        let mut history = History::start(large(4));
        history.room = room;
        let json = |ws: &Workspace| serde_json::to_value(ws).expect("JSON");
        let mut states = vec![history.base().clone()];
        for round in 0..rounds {
            for mut event in changes(4 - round % 3) {
                if let Some(name) = event.get_mut("name") {
                    *name = json!(format!("Name {round}"));
                }
                let before = states.last().expect("a state");
                let after = match apply_event(before, &event) {
                    Ok(Cow::Owned(after)) => after,
                    _ => continue,
                };
                history.record(&event, "t", None, None).expect("applies");
                if history.log().len() == states.len() {
                    states.push(after);
                }
                assert!(history.weight <= room, "{} of {room}", history.weight);
                assert!(history.kept.len() <= 3 + states.len() / EVERY);
            }
        }
        (history, states.iter().map(json).collect())
    }

    /// Every state is what a replay makes of the log, wherever the history is and however many
    /// steps have room: all, some and none.
    #[test]
    fn states_are_the_same_whether_steps_or_the_changes_lead_there() {
        let all = played(ROOM, 3).0.weight;
        for room in [ROOM, all / 3, 0] {
            let (mut history, states) = played(room, 3);
            let head = history.log().len();
            assert!(head > 40, "{head} changes");
            assert_eq!(states.len(), head + 1);
            assert_eq!(history.steps.len() == head, room == ROOM);
            assert_eq!(history.steps.is_empty(), room == 0);
            let same = |history: &History, at: usize| {
                let ours = serde_json::to_string(&*history.shared(at)).expect("JSON");
                assert_eq!(ours, states[at].to_string(), "state {at}, room {room}");
            };
            for cursor in [head, head - 1, head / 2, 7, 0, 3, head] {
                history.go_to(cursor as f64);
                (0..=head).for_each(|at| same(&history, at));
                history.now();
                (0..=head).for_each(|at| same(&history, at));
            }
            for (from, to) in [(0, head), (3, 40), (head - 1, head), (5, 5)] {
                let mut at = from;
                history.along(from, to, |before, event| {
                    let before = serde_json::to_string(before).expect("JSON");
                    assert_eq!(before, states[at].to_string(), "before change {at}");
                    assert_eq!(event, &history.log()[at]["event"]);
                    at += 1;
                });
                assert_eq!(at, to);
            }
            // What comes after is dropped, and the rest leads on from there.
            assert!(history.restore((head / 2) as f64));
            (0..=head / 2).for_each(|at| same(&history, at));
            history
                .record(&changes(4)[6], "t", None, None)
                .expect("applies");
            (0..=head / 2).for_each(|at| same(&history, at));
            let weight: usize = history.steps.iter().map(|step| step.weight).sum();
            assert_eq!(history.weight, weight);
        }
    }

    /// Where only some steps have room, they lead to the states they reach at no change made again,
    /// a version just restored too, and the states before them stay about `EVERY` apart.
    #[test]
    fn steps_lead_as_far_as_they_reach_and_states_are_kept_before_them() {
        let all = played(ROOM, 3).0.weight;
        let (mut history, _) = played(all / 5, 3);
        let head = history.log().len();
        for cursor in [head, head - 2] {
            assert!(cursor == head || history.restore(cursor as f64));
            let first = history.first_step();
            assert!(first > 2 * EVERY && first < cursor, "{first} of {cursor}");
            assert_eq!(
                work_of(|| (first..=cursor).for_each(|at| drop(history.shared(at)))),
                0
            );
            let mut last = 0;
            for at in history
                .kept
                .iter()
                .map(|(at, _)| *at)
                .filter(|at| *at <= first)
                .chain([first])
            {
                assert!(at - last <= EVERY, "no state from {last} to {at}");
                last = at;
            }
        }
    }

    /// A log longer than it may be lets its oldest changes go, and their steps with them.
    #[test]
    fn states_are_the_same_once_the_oldest_changes_are_gone() {
        for room in [ROOM, 100_000, 0] {
            let mut history = History::empty();
            history.room = room;
            let mut states = vec![serde_json::to_string(history.base()).expect("JSON")];
            for i in 0..MAX_LOG + 40 {
                let event = if i < 20 {
                    added()
                } else {
                    json!({ "type": "objectRenamed", "object": "Box", "name": format!("Name {i}") })
                };
                history.record(&event, "t", None, None).expect("applies");
                states.push(serde_json::to_string(history.now()).expect("JSON"));
            }
            assert_eq!(history.log().len(), MAX_LOG);
            assert_eq!(history.steps.len() == MAX_LOG, room == ROOM);
            for at in [0, 1, 2, 15, 16, 17, 500, 960, 998, 999, 1000] {
                let ours = serde_json::to_string(&*history.shared(at)).expect("JSON");
                assert_eq!(ours, states[at + 40], "state {at}, room {room}");
            }
        }
    }

    /// A step back or on, and any state asked for, applies no change again, a log just read or not:
    /// with 2,000 boxes an undo after a reload took 25 ms, for 7 changes made anew.
    #[test]
    fn undo_and_redo_apply_no_change_again() {
        let (history, states) = played(ROOM, 3);
        let mut read = History::start(large(4));
        let entries: Vec<Value> = (history.log().iter())
            .map(|entry| json!({ "type": "change", "at": "t", "event": entry["event"] }))
            .collect();
        read.replay(&entries).expect("applies");
        assert_eq!(read.log().len(), states.len() - 1);
        for mut history in [history, read] {
            let work = work_of(|| {
                while history.undo() {
                    history.now();
                }
                while history.redo() {
                    history.now();
                }
                (0..states.len()).for_each(|at| drop(history.shared(at)));
                let mut gone = 0;
                history.along(0, states.len() - 1, |_, _| gone += 1);
                assert_eq!(gone, states.len() - 1);
            });
            assert_eq!(work, 0);
            assert!(
                history.kept.len() <= 3,
                "{} states kept",
                history.kept.len()
            );
        }
    }

    /// What a history kept its notes on did, played into a history from nothing, is that history:
    /// changes (one a label joined to the line drawn before it, one cutting off what an undo left
    /// to redo), undo, redo, a place on the timeline, a version restored and a comment.
    #[test]
    fn what_is_noted_plays_back_to_the_same_history() {
        let mut history = History::empty();
        history.keep_notes();
        history
            .record(&named("A"), "t1", None, None)
            .expect("applies");
        history
            .record(&named("B"), "t2", Some(AGENT), Some("Ann"))
            .expect("applies");
        let (a, b) = {
            let ws = history.now();
            (
                ws.model.objects[0].id.clone(),
                ws.model.objects[1].id.clone(),
            )
        };
        let drawn = json!({ "type": "connected", "view": "landscape", "from": a, "to": b });
        history.record(&drawn, "t3", None, None).expect("applies");
        let line = history.now().model.connections[0].id.clone();
        let label = json!({ "type": "connectionLabelled", "connection": line, "label": "Pays" });
        history.record(&label, "t4", None, None).expect("applies");
        assert_eq!(history.log().len(), 3, "the label joined the line's change");
        assert!(history.undo());
        assert!(history.undo());
        history
            .record(&named("C"), "t5", None, None)
            .expect("applies");
        assert!(history.go_to(0.0));
        assert!(history.redo());
        assert!(history.restore(1.0));
        let thread = json!({ "type": "started", "thread": "t1", "comment": "c1", "view": "landscape",
                             "at": { "x": 1, "y": 2 }, "author": "Ann", "text": "Why?" });
        assert!(history.comment(&thread, "t6"));
        // Nothing noted for what changes nothing.
        assert!(!history.go_to(1.0));
        let ids: Vec<String> = (0..20).map(|i| format!("e{i}")).collect();
        let (first, left) = history.noted(&ids[..3]);
        assert_eq!(first.len(), 3);
        assert_eq!(
            first[0],
            json!({ "id": "e0", "type": "change", "at": "t1", "event": named("A") })
        );
        assert_eq!(first[1]["by"], json!(AGENT));
        assert_eq!(first[1]["who"], json!("Ann"));
        let (rest, none) = history.noted(&ids[3..]);
        assert_eq!((left, none), (rest.len(), 0));
        assert_eq!(first[2]["event"], drawn, "as asked for, not as joined");
        assert_eq!(rest[0]["event"], label);
        let mut again = History::empty();
        again.replay(&[first, rest].concat()).expect("plays");
        assert_eq!(again.log(), history.log());
        assert_eq!(again.cursor(), history.cursor());
        assert_eq!(again.comments(), history.comments());
        assert_eq!(again.now(), history.now());
    }

    #[test]
    fn a_history_keeps_no_notes_unless_asked() {
        let mut history = History::empty();
        history.record(&added(), "t", None, None).expect("applies");
        assert_eq!(history.noted(&["e1".to_string()]), (Vec::new(), 0));
    }

    #[test]
    fn no_entry_for_what_changes_nothing() {
        let mut history = History::empty();
        let gone = json!({ "type": "deleted", "thread": "t1" });
        assert_eq!(history.comment_entry(&gone, "t", "c1"), None);
        let renamed = json!({ "type": "viewRenamed", "view": "nowhere", "name": "X" });
        assert_eq!(
            history.change_entry(&renamed, "t", "e1", None, None),
            Ok(None)
        );
        assert_eq!(history.move_entry(0.0, "w"), None);
        assert_eq!(history.restore_entry("r"), None);
        assert!(history.log().is_empty());
    }
}
