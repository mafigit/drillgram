//! The histories a client keeps in the core: each under a handle, in the module's memory, so
//! that only operations cross the boundary and a workspace comes out only when it is asked for
//! (#109: a whole workspace across per change costs most of a frame at 2 MB).
//!
//! A client that keeps a history as a value (the web app's `History`) forks the core's before each
//! operation and frees what it lets go of. Every request and answer is JSON text, as the rest of
//! the boundary's (`wasm.rs`).

use std::cell::RefCell;

use serde::Deserialize;
use serde_json::{Value, json};

use crate::event::NotApplied;
use crate::history::History;
use crate::js;
use crate::model::Workspace;

thread_local! {
    /// The histories by handle; a freed handle's place is empty and taken again.
    static HISTORIES: RefCell<Vec<Option<History>>> = const { RefCell::new(Vec::new()) };
}

fn keep(history: History) -> usize {
    HISTORIES.with_borrow_mut(|all| match all.iter().position(Option::is_none) {
        Some(free) => {
            all[free] = Some(history);
            free
        }
        None => {
            all.push(Some(history));
            all.len() - 1
        }
    })
}

pub(crate) fn with<T>(handle: usize, act: impl FnOnce(&mut History) -> T) -> Option<T> {
    HISTORIES.with_borrow_mut(|all| all.get_mut(handle).and_then(Option::as_mut).map(act))
}

fn error(text: impl std::fmt::Display) -> String {
    json!({ "error": text.to_string() }).to_string()
}

#[derive(Deserialize)]
struct Opened {
    /// The workspace it starts from; none: the empty one.
    base: Option<Workspace>,
}

/// `{base?}` → `{handle}`: `startHistory(base)`.
pub fn open_json(input: &str) -> String {
    match serde_json::from_str::<Opened>(input) {
        Ok(Opened { base }) => {
            let history = base.map_or_else(History::empty, History::start);
            json!({ "handle": keep(history) }).to_string()
        }
        Err(why) => error(format!("no base to start from: {why}")),
    }
}

#[derive(Deserialize)]
struct Adopted {
    base: Workspace,
    log: Vec<Value>,
    cursor: usize,
    #[serde(default)]
    comments: Vec<Value>,
}

/// `{base, log, cursor, comments}` → `{handle}`, `{unported}` or `{odd}`: a history the client
/// made without the core, its log applied again from its base.
pub fn adopt_json(input: &str) -> String {
    let Adopted {
        base,
        log,
        cursor,
        comments,
    } = match serde_json::from_str(input) {
        Ok(adopted) => adopted,
        Err(why) => return error(format!("no history to adopt: {why}")),
    };
    match History::adopted(base, log, cursor, comments) {
        Ok(history) => json!({ "handle": keep(history) }).to_string(),
        Err(NotApplied::Unported(why)) => json!({ "unported": why }).to_string(),
        Err(NotApplied::Odd(why)) => json!({ "odd": why }).to_string(),
    }
}

#[derive(Deserialize)]
struct Handle {
    handle: usize,
}

/// `{handle}` → `{handle}`: a copy, to change while the one it came from stays.
pub fn fork_json(input: &str) -> String {
    let Ok(Handle { handle }) = serde_json::from_str(input) else {
        return error("no handle");
    };
    match with(handle, |history| history.clone()) {
        Some(copy) => json!({ "handle": keep(copy) }).to_string(),
        None => error(format!("no history {handle}")),
    }
}

/// `{handle}` → `{}`: the history is let go of.
pub fn free_json(input: &str) -> String {
    let Ok(Handle { handle }) = serde_json::from_str(input) else {
        return error("no handle");
    };
    HISTORIES.with_borrow_mut(|all| {
        if let Some(place) = all.get_mut(handle) {
            *place = None;
        }
    });
    "{}".to_string()
}

/// How many histories are kept: for a client's tests, that what it lets go of is freed.
pub fn kept_json(_input: &str) -> String {
    let count = HISTORIES.with_borrow(|all| all.iter().filter(|h| h.is_some()).count());
    json!({ "kept": count }).to_string()
}

enum Operation {
    /// `changeEntry`.
    Change {
        event: Value,
        at: String,
        id: String,
        by: Option<String>,
        who: Option<String>,
    },
    /// `commentEntry`.
    Comment {
        event: Value,
        at: String,
        id: String,
    },
    /// `moveEntry`.
    Move { position: f64, id: String },
    /// `restoreEntry`.
    Restore { id: String },
    /// `replay`, after the history as it is.
    Replay { entries: Vec<Value> },
}

/// An operation as it is written, `op` says which: all fields any of them has. Not serde's own
/// tagged enum, for its size (`Written` in `workspace_log.rs`).
#[derive(Deserialize)]
struct Written {
    handle: usize,
    op: String,
    #[serde(default, deserialize_with = "js::given")]
    event: Option<Value>,
    at: Option<String>,
    id: Option<String>,
    by: Option<String>,
    who: Option<String>,
    position: Option<f64>,
    entries: Option<Vec<Value>>,
}

impl Written {
    /// The operation, or what is missing of it.
    fn operation(self) -> Result<Operation, String> {
        let need = js::missing;
        Ok(match self.op.as_str() {
            "change" => Operation::Change {
                event: self.event.ok_or_else(need("event"))?,
                at: self.at.ok_or_else(need("at"))?,
                id: self.id.ok_or_else(need("id"))?,
                by: self.by,
                who: self.who,
            },
            "comment" => Operation::Comment {
                event: self.event.ok_or_else(need("event"))?,
                at: self.at.ok_or_else(need("at"))?,
                id: self.id.ok_or_else(need("id"))?,
            },
            "move" => Operation::Move {
                position: self.position.ok_or_else(need("position"))?,
                id: self.id.ok_or_else(need("id"))?,
            },
            "restore" => Operation::Restore {
                id: self.id.ok_or_else(need("id"))?,
            },
            "replay" => Operation::Replay {
                entries: self.entries.ok_or_else(need("entries"))?,
            },
            other => return Err(format!("unknown operation `{other}`")),
        })
    }
}

/// `{handle, op, …}` → `{entry?}` (the history changed in place; no entry: it did not change),
/// `{unported}` or `{odd}` (it is as it was).
pub fn do_json(input: &str) -> String {
    let written = serde_json::from_str::<Written>(input).map_err(|why| why.to_string());
    let (handle, operation) = match written.and_then(|w| Ok((w.handle, w.operation()?))) {
        Ok(done) => done,
        Err(why) => return error(format!("no operation: {why}")),
    };
    let answer = with(handle, |history| match operation {
        Operation::Change {
            event,
            at,
            id,
            by,
            who,
        } => history.change_entry(&event, &at, &id, by.as_deref(), who.as_deref()),
        Operation::Comment { event, at, id } => Ok(history.comment_entry(&event, &at, &id)),
        Operation::Move { position, id } => Ok(history.move_entry(position, &id)),
        Operation::Restore { id } => Ok(history.restore_entry(&id)),
        Operation::Replay { entries } => {
            // All or nothing: a replay the core cannot finish leaves the history as it was.
            let mut next = history.clone();
            next.replay(&entries).map(|()| {
                *history = next;
                None
            })
        }
    });
    match answer {
        None => error(format!("no history {handle}")),
        Some(Ok(Some(entry))) => json!({ "entry": entry }).to_string(),
        Some(Ok(None)) => "{}".to_string(),
        Some(Err(NotApplied::Unported(why))) => json!({ "unported": why }).to_string(),
        Some(Err(NotApplied::Odd(why))) => json!({ "odd": why }).to_string(),
    }
}

#[derive(Deserialize)]
struct Viewed {
    handle: usize,
    /// The first entry of the log to give; none: all.
    #[serde(default)]
    from: usize,
}

/// `{handle, from?}` → `{cursor, length, log, comments, undoFloor, workspace}`: what the editor
/// shows of it, the log from the entry `from` on and how long it is.
pub fn view_json(input: &str) -> String {
    let Ok(Viewed { handle, from }) = serde_json::from_str(input) else {
        return error("no handle");
    };
    with(handle, |history| {
        let cursor = history.cursor();
        let floor = history.undo_floor();
        let workspace = serde_json::to_value(history.now()).expect("a workspace is JSON");
        let log = history.log();
        json!({
            "cursor": cursor,
            "length": log.len(),
            "log": &log[from.min(log.len())..],
            "comments": history.comments(),
            "undoFloor": floor,
            "workspace": workspace,
        })
        .to_string()
    })
    .unwrap_or_else(|| error(format!("no history {handle}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn handle(answer: &str) -> usize {
        let value: Value = serde_json::from_str(answer).expect("JSON");
        value["handle"].as_u64().expect("a handle") as usize
    }

    fn view(handle: usize) -> Value {
        serde_json::from_str(&view_json(&json!({ "handle": handle }).to_string())).expect("JSON")
    }

    fn change(handle: usize, name: &str) -> Value {
        let request = json!({ "handle": handle, "op": "change", "id": name, "at": "t",
            "event": { "type": "objectAdded", "view": "landscape", "kind": "box", "name": name } });
        serde_json::from_str(&do_json(&request.to_string())).expect("JSON")
    }

    #[test]
    fn an_operation_not_as_agreed_is_refused_in_words_and_changes_nothing() {
        let first = handle(&open_json("{}"));
        change(first, "A");
        let was = view(first);
        let event = json!({ "type": "objectAdded", "view": "landscape", "kind": "box" });
        for (asked, why) in [
            (json!({ "op": "change", "id": "e", "at": "t" }), "`event`"),
            (json!({ "op": "change", "id": "e", "event": event }), "`at`"),
            (json!({ "op": "change", "at": "t", "event": event }), "`id`"),
            (json!({ "op": "comment", "id": "e", "at": "t" }), "`event`"),
            (
                json!({ "op": "comment", "id": "e", "event": event }),
                "`at`",
            ),
            (
                json!({ "op": "comment", "at": "t", "event": event }),
                "`id`",
            ),
            (json!({ "op": "move", "id": "e" }), "`position`"),
            (json!({ "op": "move", "position": 0 }), "`id`"),
            (json!({ "op": "restore" }), "`id`"),
            (json!({ "op": "replay" }), "`entries`"),
            (json!({ "op": "undo" }), "`undo`"),
            (json!({ "id": "e" }), "`op`"),
            (json!({ "op": "restore", "id": 1 }), "invalid type"),
        ] {
            let mut request = asked;
            request["handle"] = json!(first);
            let answer: Value = serde_json::from_str(&do_json(&request.to_string())).expect("JSON");
            let said = answer["error"].as_str().unwrap_or_default();
            assert!(said.starts_with("no operation: "), "{request}: {answer}");
            assert!(said.contains(why), "{request}: {answer}");
        }
        assert_eq!(view(first), was);
        // An event that is null is one that says nothing, not one that is missing.
        let nothing =
            json!({ "handle": first, "op": "change", "id": "e", "at": "t", "event": null });
        let answer: Value = serde_json::from_str(&do_json(&nothing.to_string())).expect("JSON");
        assert!(answer["error"].is_null(), "{answer}");
    }

    #[test]
    fn an_entry_says_who_made_the_change_and_by_what() {
        let first = handle(&open_json("{}"));
        let event =
            json!({ "type": "objectAdded", "view": "landscape", "kind": "box", "name": "A" });
        for said in [
            json!({ "by": "agent", "who": "Ann" }),
            json!({ "by": "agent" }),
            json!({ "who": "Ann" }),
            json!({}),
        ] {
            let mut request =
                json!({ "handle": first, "op": "change", "id": "e", "at": "t", "event": event });
            for (key, value) in said.as_object().expect("fields") {
                request[key] = value.clone();
            }
            let answer: Value = serde_json::from_str(&do_json(&request.to_string())).expect("JSON");
            for key in ["by", "who"] {
                assert_eq!(answer["entry"].get(key), said.get(key), "{answer}");
            }
        }
    }

    #[test]
    fn a_fork_changes_while_the_one_it_came_from_stays() {
        let first = handle(&open_json("{}"));
        assert!(change(first, "A")["entry"].is_object());
        let copy = handle(&fork_json(&json!({ "handle": first }).to_string()));
        change(copy, "B");
        assert_eq!(view(first)["log"].as_array().map(Vec::len), Some(1));
        assert_eq!(view(copy)["log"].as_array().map(Vec::len), Some(2));
        free_json(&json!({ "handle": copy }).to_string());
        assert!(view(copy)["error"].is_string());
        // The place of the one freed is taken again.
        assert_eq!(handle(&open_json("{}")), copy);
        free_json(&json!({ "handle": copy }).to_string());
        free_json(&json!({ "handle": first }).to_string());
    }

    #[test]
    fn a_replay_the_core_cannot_finish_leaves_the_history_as_it_was() {
        let it = handle(&open_json("{}"));
        change(it, "A");
        let entries = json!([
            { "type": "change", "at": "t", "event": { "type": "objectAdded", "view": "landscape", "kind": "box", "name": "B" } },
            { "type": "change", "at": "t", "event": { "type": "interactionAdded", "view": 1, "name": "x" } },
        ]);
        let answer =
            do_json(&json!({ "handle": it, "op": "replay", "entries": entries }).to_string());
        assert!(answer.contains("unported"), "{answer}");
        assert_eq!(view(it)["log"].as_array().map(Vec::len), Some(1));
        free_json(&json!({ "handle": it }).to_string());
    }

    #[test]
    fn a_history_made_elsewhere_is_taken_over_with_its_log_applied_again() {
        let base = json!({ "model": { "objects": [], "connections": [] },
            "views": [{ "id": "landscape", "positions": {}, "connections": [] }] });
        let added =
            json!({ "type": "objectAdded", "view": "landscape", "kind": "box", "name": "A" });
        let request = json!({ "base": base, "log": [{ "at": "t", "event": added }], "cursor": 0,
            "comments": [{ "id": "t1" }] });
        let it = handle(&adopt_json(&request.to_string()));
        let seen = view(it);
        assert_eq!(seen["cursor"], json!(0));
        assert_eq!(seen["comments"], json!([{ "id": "t1" }]));
        assert_eq!(seen["workspace"]["model"]["objects"], json!([]));
        free_json(&json!({ "handle": it }).to_string());
        assert!(do_json(r#"{"handle":99999,"op":"restore","id":"r"}"#).contains("error"));
    }
}
