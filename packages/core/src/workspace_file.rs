//! A workspace's file read (`readWorkspaceFile` in `diagram/workspaceFile.ts`, #115): its name and
//! the entries of its log since the last "cleared", which `History::replay` then plays; a file that
//! is none refused in the reference's words.

use serde_json::{Map, Value};

use crate::js;

/// What a file says of itself, so that no other JSON file is taken for one.
const WORKSPACE_FILE: &str = "drillgram-workspace";
/// The version of the file the app writes. A file of a later one is refused, not guessed at.
const WORKSPACE_FILE_VERSION: f64 = 1.0;
const MAX_NAME: usize = 200;

/// Why a file was not read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Unread {
    /// The reference refuses it (`WorkspaceFileError`), in its words.
    Refused(String),
    /// The reference reads what the core cannot: a number beyond a double, a lone surrogate.
    Unported(String),
}

/// A file read: the workspace's name and the entries of its log.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct WorkspaceFile {
    pub name: String,
    pub entries: Vec<Value>,
}

fn refused(why: &str) -> Unread {
    Unread::Refused(why.to_string())
}

/// `typeof value === 'string'`, as the text.
fn text(value: Option<&Value>) -> Option<&str> {
    value.and_then(Value::as_str)
}

fn is_object(value: Option<&Value>) -> bool {
    value.is_some_and(Value::is_object)
}

/// `entryOf`: an entry a log can hold again: a change, a comment, a step along the timeline, or a
/// version restored (J149).
fn is_entry(found: &Value) -> bool {
    let Some(found) = found.as_object() else {
        return false;
    };
    if text(found.get("id")).is_none() {
        return false;
    }
    let kind = text(found.get("type"));
    let event = found.get("event");
    match kind {
        Some("comment" | "change") => {
            text(found.get("at")).is_some()
                && is_object(event)
                && text(event.and_then(|e| e.get("type"))).is_some()
        }
        Some("wentTo" | "restored") => found
            .get("position")
            .and_then(Value::as_f64)
            .is_some_and(|p| p.fract() == 0.0 && p >= 0.0),
        _ => false,
    }
}

/// `sinceCleared`: the entries after the last "cleared", which wiped everything before it.
fn since_cleared(entries: &[Value]) -> &[Value] {
    let from = entries
        .iter()
        .rposition(|e| text(e.get("type")) == Some("cleared") && e.is_object())
        .map_or(0, |at| at + 1);
    &entries[from..]
}

/// `readWorkspaceFile`.
pub fn read_workspace_file(input: &str) -> Result<WorkspaceFile, Unread> {
    let file: Value = match serde_json::from_str(input) {
        Ok(file) => file,
        Err(error) => {
            let said = error.to_string();
            // serde_json's words for what JavaScript reads: a number beyond a double (Infinity
            // there) and a surrogate without its pair (`UnexpectedEndOfHexEscape` comes only
            // from a leading one; a broken escape is an "invalid escape").
            let unread = [
                "number out of range",
                "lone leading surrogate",
                "unexpected end of hex escape",
            ];
            if unread.iter().any(|words| said.contains(words)) {
                return Err(Unread::Unported(said));
            }
            return Err(refused(
                "This file is not a workspace of Drillgram: it cannot be read.",
            ));
        }
    };
    let Some(file) = file.as_object() else {
        return Err(refused("This file is not a workspace of Drillgram."));
    };
    let Some(entries) = workspace_entries(file) else {
        return Err(refused("This file is not a workspace of Drillgram."));
    };
    let newer = match file.get("version") {
        Some(Value::Number(version)) => version.as_f64().is_none_or(|v| v > WORKSPACE_FILE_VERSION),
        _ => true,
    };
    if newer {
        return Err(refused(
            "This workspace was saved by a newer version of Drillgram. Reload the app to get the newest one, then try again.",
        ));
    }
    let typed =
        text(file.get("name")).map_or(String::new(), |name| js::clip(js::trim(name), MAX_NAME));
    Ok(WorkspaceFile {
        name: if typed.is_empty() {
            "Workspace".to_string()
        } else {
            typed
        },
        entries: since_cleared(entries)
            .iter()
            .filter(|e| is_entry(e))
            .cloned()
            .collect(),
    })
}

/// The entries of a file that says it is a workspace's.
fn workspace_entries(file: &Map<String, Value>) -> Option<&Vec<Value>> {
    if text(file.get("format")) != Some(WORKSPACE_FILE) {
        return None;
    }
    file.get("entries")?.as_array()
}
