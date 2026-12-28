//! A workspace's file read (`readWorkspaceFile` in `diagram/workspaceFile.ts`, #115): its name and
//! the entries of its log since the last "cleared", which `History::replay` then plays; a file that
//! is none refused in the reference's words.

use serde_json::{Map, Value};

use crate::js;

/// What a file says of itself, so that no other JSON file is taken for one.
pub(crate) const WORKSPACE_FILE: &str = "drillgram-workspace";
/// The version of the file the app writes. A file of a later one is refused, not guessed at.
pub(crate) const WORKSPACE_FILE_VERSION: f64 = 1.0;
/// That of a file whose log an app of before does not know all of (together/file.rs): it is to refuse
/// it in words, not to drop what says that an entry was left out.
pub(crate) const LOG_FILE_VERSION: f64 = 2.0;
/// `LOG_FILE_MEMBERS`: what a file of version 2 may say.
pub(crate) const LOG_FILE_MEMBERS: [&str; 5] = ["format", "version", "name", "exported", "entries"];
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

/// `entryOf`: an entry a log can hold again: a change, a comment, a step along the timeline, a
/// version restored (J149), or what says that one was left out.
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
        Some("leftOut") => text(found.get("entry")).is_some(),
        Some("wentTo" | "restored") => found
            .get("position")
            .and_then(Value::as_f64)
            .is_some_and(|p| p.fract() == 0.0 && p >= 0.0),
        _ => false,
    }
}

/// `sinceCleared`: the entries after the last "cleared", which wiped everything before it.
pub(crate) fn since_cleared(entries: &[Value]) -> &[Value] {
    let from = entries
        .iter()
        .rposition(|e| text(e.get("type")) == Some("cleared") && e.is_object())
        .map_or(0, |at| at + 1);
    &entries[from..]
}

/// The entries of a log a file keeps: those since the last "cleared" that a log can hold again.
pub(crate) fn kept_entries(entries: &[Value]) -> impl Iterator<Item = &Value> {
    since_cleared(entries).iter().filter(|e| is_entry(e))
}

/// Whether an entry says that another was left out where two logs were brought together.
pub(crate) fn is_left_out(entry: &Value) -> bool {
    text(entry.get("type")) == Some("leftOut")
}

/// `readWorkspaceFile`.
pub fn read_workspace_file(input: &str) -> Result<WorkspaceFile, Unread> {
    read_versioned(input).map(|(file, _)| file)
}

/// The same, and whether it is of version 2: the whole log of a workspace that is kept in step with others.
pub(crate) fn read_versioned(input: &str) -> Result<(WorkspaceFile, bool), Unread> {
    let file = match js::parse(input) {
        Ok(file) => file,
        Err(js::Unparsed::Unported(why)) => return Err(Unread::Unported(why)),
        Err(js::Unparsed::Odd(_)) => {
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
    let version = match file.get("version") {
        Some(Value::Number(version)) => version.as_f64(),
        _ => None,
    };
    let whole = version == Some(LOG_FILE_VERSION)
        && file
            .keys()
            .all(|member| LOG_FILE_MEMBERS.contains(&member.as_str()));
    let newer = !whole && version.is_none_or(|v| v > WORKSPACE_FILE_VERSION);
    if newer {
        return Err(refused(
            "This workspace was saved by a newer version of Drillgram. Reload the app to get the newest one, then try again.",
        ));
    }
    let read = WorkspaceFile {
        name: name_of(file.get("name")),
        entries: kept_entries(entries).cloned().collect(),
    };
    Ok((read, whole))
}

/// `workspaceNameOf`: the name a file gives a workspace, or one where it gives none.
pub(crate) fn name_of(name: Option<&Value>) -> String {
    let typed = text(name).map_or(String::new(), |name| js::clip(js::trim(name), MAX_NAME));
    if typed.is_empty() {
        "Workspace".to_string()
    } else {
        typed
    }
}

/// The entries of a file that says it is a workspace's.
fn workspace_entries(file: &Map<String, Value>) -> Option<&Vec<Value>> {
    if text(file.get("format")) != Some(WORKSPACE_FILE) {
        return None;
    }
    file.get("entries")?.as_array()
}
