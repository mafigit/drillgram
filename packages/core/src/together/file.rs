//! A workspace's whole log as a file, version 2 of the workspace's: `writeLogFile` and `readLogFile`
//! of the model (diagram/logFile.ts), which says what it is for. Every entry is kept, without the name
//! of the account that made it, and the same log is the same bytes, whichever client wrote it.

use serde_json::{Value, json};

use super::facts::{canonical, text};
use super::without_who;
use crate::js;
use crate::workspace_file::{Unread, WORKSPACE_FILE, name_of};

const LOG_FILE_VERSION: f64 = 2.0;
/// What a file may say. `exported` is version 1's.
const MEMBERS: [&str; 5] = ["format", "version", "name", "exported", "entries"];

fn refused<T>(why: &str) -> Result<T, Unread> {
    Err(Unread::Refused(why.to_string()))
}

/// `nameOf`: one that is read again as it is, nothing at its end where it was cut.
fn name_read_again(name: Option<&Value>) -> String {
    let name = name_of(name);
    let end = name.trim_end_matches(js::is_space).len();
    name[..end].to_string()
}

/// `writeLogFile`.
pub fn write_log_file(name: Option<&Value>, entries: &[Value]) -> Result<String, Unread> {
    if !entries.iter().all(Value::is_object) {
        return refused("This is not a workspace of Drillgram.");
    }
    let mut out = format!(
        "{{\"format\":\"{WORKSPACE_FILE}\",\"version\":{LOG_FILE_VERSION},\"name\":{},\"entries\":[",
        Value::from(name_read_again(name))
    );
    for (at, entry) in entries.iter().enumerate() {
        out.push_str(if at > 0 { ",\n" } else { "\n" });
        out.push_str(&canonical(&without_who(entry)));
    }
    out.push_str(if entries.is_empty() { "]}\n" } else { "\n]}\n" });
    Ok(out)
}

/// `readLogFile`: the name and every entry, none believed about who made it.
pub fn read_log_file(input: &str) -> Result<(String, Vec<Value>), Unread> {
    let file = match js::parse(input) {
        Ok(file) => file,
        Err(js::Unparsed::Unported(why)) => return Err(Unread::Unported(why)),
        Err(js::Unparsed::Odd(_)) => {
            return refused("This file is not a workspace of Drillgram: it cannot be read.");
        }
    };
    let Value::Object(mut file) = file else {
        return refused("This file is not a workspace of Drillgram.");
    };
    let entries = match file.get_mut("entries").map(Value::take) {
        Some(Value::Array(entries))
            if file.get("format").and_then(Value::as_str) == Some(WORKSPACE_FILE) =>
        {
            entries
        }
        _ => return refused("This file is not a workspace of Drillgram."),
    };
    let version = file.get("version").and_then(Value::as_f64);
    if !(version == Some(1.0) || version == Some(LOG_FILE_VERSION))
        || file
            .keys()
            .any(|member| !MEMBERS.contains(&member.as_str()))
    {
        return refused(
            "This workspace was saved by a newer version of Drillgram. Reload the app to get the newest one, then try again.",
        );
    }
    if !entries.iter().all(Value::is_object) {
        return refused(
            "This file is not a workspace of Drillgram: it holds something that is no change.",
        );
    }
    let entries = entries.iter().map(|entry| without_who(entry).into_owned());
    Ok((name_read_again(file.get("name")), entries.collect()))
}

/// `{op: "write", name, entries}` → `{text}`, `{op: "read", text}` → `{name, entries}`; either
/// `{refused: why}` in the reference's words, `{unported: why}` for what the core cannot hold, or `{error}`.
pub fn log_file_json(input: &str) -> String {
    let asked = match js::parse(input) {
        Ok(asked) => asked,
        Err(js::Unparsed::Unported(why)) => return json!({ "unported": why }).to_string(),
        Err(js::Unparsed::Odd(why)) => {
            return json!({ "error": format!("the request is no log and no file: {why}") })
                .to_string();
        }
    };
    let answer = match (
        text(&asked, "op"),
        asked.get("entries").and_then(Value::as_array),
        text(&asked, "text"),
    ) {
        (Some("write"), Some(entries), _) => {
            write_log_file(asked.get("name"), entries).map(|text| json!({ "text": text }))
        }
        (Some("read"), _, Some(text)) => {
            read_log_file(text).map(|(name, entries)| json!({ "name": name, "entries": entries }))
        }
        _ => Ok(json!({ "error": "the request is no log and no file" })),
    };
    match answer {
        Ok(answer) => answer,
        Err(Unread::Refused(why)) => json!({ "refused": why }),
        Err(Unread::Unported(why)) => json!({ "unported": why }),
    }
    .to_string()
}
