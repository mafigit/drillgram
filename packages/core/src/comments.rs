//! Comments (J17): what people say about a diagram, pinned to a place on it or to a card, as
//! `diagram/comments.ts` keeps them. They are kept in the workspace's log like its changes, but
//! they are no change of the diagram: undo, redo and the timeline leave them alone.
//!
//! The threads stay JSON, each built with its keys in the order the reference writes them.

use serde_json::{Map, Value, json};

use crate::js::{clip, collapse_spaces, length, trim};

/// A thread's fields, as an edit of `change` takes and gives them.
type Fields = Map<String, Value>;

/// `MAX_COMMENT`: the characters (code points) a comment keeps.
pub const MAX_COMMENT: usize = 4000;
/// `MAX_AUTHOR`: the characters (code points) of an author's name.
pub const MAX_AUTHOR: usize = 40;
/// `MAX_ID`: the UTF-16 units of an id the browser made.
const MAX_ID: usize = 100;

/// `authorOf`: a name fit to be shown: no edges of blanks, one blank between words, not endless,
/// never empty.
fn author_of(said: Option<&Value>) -> String {
    let name = match said {
        Some(Value::String(text)) => clip(&collapse_spaces(trim(text)), MAX_AUTHOR),
        _ => String::new(),
    };
    if name.is_empty() {
        "Guest".to_string()
    } else {
        name
    }
}

/// `textOf`: what was typed, without the blank lines around it; empty: nothing was said.
fn text_of(said: Option<&Value>) -> String {
    match said {
        Some(Value::String(text)) => clip(trim(text), MAX_COMMENT),
        _ => String::new(),
    }
}

/// `isId`: text of 1 to `MAX_ID` UTF-16 units.
fn is_id(said: Option<&Value>) -> bool {
    matches!(said, Some(Value::String(id)) if !id.is_empty() && length(id) <= MAX_ID)
}

/// `isPoint`: an object whose `x` and `y` are finite numbers.
fn is_point(said: Option<&Value>) -> bool {
    let finite = |v: Option<&Value>| v.and_then(Value::as_f64).is_some_and(f64::is_finite);
    match said {
        Some(Value::Object(point)) => finite(point.get("x")) && finite(point.get("y")),
        _ => false,
    }
}

/// `{ x: said.x, y: said.y }` of a point.
fn point(said: &Value) -> Value {
    json!({ "x": said["x"], "y": said["y"] })
}

/// `thread.id === id`: strict equality, so an id that is no text finds none.
fn has_id(thread: &Value, id: Option<&Value>) -> bool {
    matches!((thread.get("id"), id), (Some(Value::String(a)), Some(Value::String(b))) if a == b)
}

/// `applyComment`: the threads after a comment event, made at `at`. None where the reference
/// gives back the threads it was given (an empty comment, a thread that is not there, one more
/// with an id already taken).
pub fn apply_comment(threads: &[Value], event: &Value, at: &str) -> Option<Vec<Value>> {
    let field = |name: &str| event.get(name);
    let has = |id: Option<&Value>| threads.iter().any(|t| has_id(t, id));
    // `change`: the first thread of that id edited, or nothing.
    let change = |edit: &dyn Fn(&Fields) -> Option<Fields>| {
        let index = threads.iter().position(|t| has_id(t, field("thread")))?;
        let edited = edit(threads[index].as_object()?)?;
        let mut next = threads.to_vec();
        next[index] = Value::Object(edited);
        Some(next)
    };
    match field("type").and_then(Value::as_str) {
        Some("started") => {
            let text = text_of(field("text"));
            if !is_id(field("thread"))
                || !is_id(field("comment"))
                || !matches!(field("view"), Some(Value::String(_)))
                || !is_point(field("at"))
                || text.is_empty()
                || has(field("thread"))
            {
                return None;
            }
            let card = field("card")
                .filter(|card| is_id(card.get("object")) && is_point(card.get("offset")))
                .map(|card| json!({ "object": card["object"], "offset": point(&card["offset"]) }));
            let comment = json!({
                "id": field("comment"),
                "author": author_of(field("author")),
                "text": text,
                "at": at,
            });
            let mut thread = Map::new();
            thread.insert("id".into(), field("thread").cloned().unwrap_or_default());
            thread.insert("view".into(), field("view").cloned().unwrap_or_default());
            thread.insert("at".into(), point(&event["at"]));
            if let Some(card) = card {
                thread.insert("card".into(), card);
            }
            thread.insert("comments".into(), json!([comment]));
            let mut next = threads.to_vec();
            next.push(Value::Object(thread));
            Some(next)
        }
        Some("replied") => {
            let text = text_of(field("text"));
            if !is_id(field("comment")) || text.is_empty() {
                return None;
            }
            change(&|thread| {
                let comments = thread.get("comments")?.as_array()?;
                if comments.iter().any(|c| c.get("id") == field("comment")) {
                    return None;
                }
                let mut comments = comments.clone();
                comments.push(json!({
                    "id": field("comment"),
                    "author": author_of(field("author")),
                    "text": text,
                    "at": at,
                }));
                let mut edited = thread.clone();
                edited.insert("comments".into(), Value::Array(comments));
                Some(edited)
            })
        }
        Some("resolved") => change(&|thread| {
            if thread.get("resolved").is_some() {
                return None;
            }
            let mut edited = thread.clone();
            edited.insert(
                "resolved".into(),
                json!({ "by": author_of(field("author")), "at": at }),
            );
            Some(edited)
        }),
        Some("reopened") => change(&|thread| {
            thread.get("resolved")?;
            let mut open = thread.clone();
            open.shift_remove("resolved");
            Some(open)
        }),
        Some("deleted") => {
            if !has(field("thread")) {
                return None;
            }
            Some(
                threads
                    .iter()
                    .filter(|t| !has_id(t, field("thread")))
                    .cloned()
                    .collect(),
            )
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn started(thread: &str, text: &str) -> Value {
        json!({ "type": "started", "thread": thread, "comment": "c1", "view": "landscape",
                "at": { "x": 10, "y": 20 }, "author": "  Ann   Lee ", "text": text })
    }

    #[test]
    fn starts_a_thread_with_its_first_comment() {
        let threads = apply_comment(&[], &started("t1", " Why? \n"), "2026-12-20T10:00:00Z")
            .expect("a thread");
        assert_eq!(
            threads,
            vec![
                json!({ "id": "t1", "view": "landscape", "at": { "x": 10, "y": 20 },
                "comments": [{ "id": "c1", "author": "Ann Lee", "text": "Why?", "at": "2026-12-20T10:00:00Z" }] })
            ]
        );
    }

    #[test]
    fn says_nothing_twice_and_nothing_empty() {
        let threads = apply_comment(&[], &started("t1", "Why?"), "t").expect("a thread");
        assert_eq!(apply_comment(&threads, &started("t1", "Again"), "t"), None);
        assert_eq!(apply_comment(&[], &started("t2", " \u{FEFF} "), "t"), None);
    }

    #[test]
    fn resolves_and_reopens_once() {
        let threads = apply_comment(&[], &started("t1", "Why?"), "t").expect("a thread");
        let resolve = json!({ "type": "resolved", "thread": "t1", "author": "" });
        let resolved = apply_comment(&threads, &resolve, "u").expect("resolved");
        assert_eq!(resolved[0]["resolved"], json!({ "by": "Guest", "at": "u" }));
        assert_eq!(apply_comment(&resolved, &resolve, "v"), None);
        let reopen = json!({ "type": "reopened", "thread": "t1" });
        assert_eq!(
            apply_comment(&resolved, &reopen, "w"),
            Some(threads.clone())
        );
        assert_eq!(apply_comment(&threads, &reopen, "w"), None);
    }
}
