//! A workspace's file as it is written (`writeWorkspaceFile`, `workspaceFileName`,
//! diagram/workspaceFile.ts): byte for byte as the web app writes it, so that the same log is the
//! same file, whichever client wrote it.

use serde_json::{Map, Value, json};
use unicode_normalization::UnicodeNormalization;

use crate::js;
use crate::together::{read_log_file, write_log_file};
use crate::workspace_file::{
    LOG_FILE_VERSION, Unread, WORKSPACE_FILE, WORKSPACE_FILE_VERSION, WorkspaceFile, is_left_out,
    kept_entries, read_versioned,
};

pub(super) const SUFFIX: &str = ".drillgram.json";

/// The time of the last change of a log, not of the writing: the same log is the same file.
fn changed_at(entries: &[Value]) -> Value {
    entries
        .iter()
        .rev()
        .find(|entry| entry.get("type").and_then(Value::as_str) == Some("change"))
        .and_then(|entry| entry.get("at"))
        .cloned()
        .unwrap_or_else(|| json!(super::LONG_AGO))
}

/// `writeWorkspaceFile`: a workspace's name and its log, an entry a line. `at`: when it is written.
pub(super) fn written(name: &str, entries: &[Value], at: Value) -> String {
    let mut head: Map<String, Value> = Map::new();
    head.insert("format".into(), json!(WORKSPACE_FILE));
    let left_out = kept_entries(entries).any(is_left_out);
    let version = if left_out {
        LOG_FILE_VERSION
    } else {
        WORKSPACE_FILE_VERSION
    };
    head.insert("version".into(), json!(version));
    head.insert("name".into(), json!(name));
    head.insert("exported".into(), at);
    let mut out = js::stringify(&Value::Object(head));
    out.pop();
    out.push_str(",\"entries\":[");
    let mut any = false;
    for entry in kept_entries(entries) {
        out.push_str(if any { ",\n" } else { "\n" });
        out.push_str(&js::stringify(entry));
        any = true;
    }
    out.push_str(if any { "\n]}\n" } else { "]}\n" });
    out
}

/// `readFolderFile`: the file of a workspace in a folder, and whether it is kept whole, every entry of it.
pub(super) fn read_in_folder(text: &str) -> Result<(WorkspaceFile, bool), Unread> {
    let (file, whole) = read_versioned(text)?;
    if !whole {
        return Ok((file, false));
    }
    let (name, entries) = read_log_file(text)?;
    Ok((WorkspaceFile { name, entries }, true))
}

/// `writeFolderFile`: whole where it was read so, or says what was left out.
pub(super) fn written_in_folder(
    name: &str,
    entries: &[Value],
    whole: bool,
) -> Result<String, Unread> {
    if whole || entries.iter().any(is_left_out) {
        write_log_file(Some(&json!(name)), entries)
    } else {
        Ok(written(name, entries, changed_at(entries)))
    }
}

/// A workspace's file with entries added to its log, for a client that keeps changes in the file
/// it opened (the Apple apps, #105): every member and every entry of the file stays as it was read,
/// unknown ones too, `exported` says `at`, and the file is written as `written` writes one, so a
/// file the web app wrote comes out as `written` would write it with the entries added. A file
/// that is none, or of a later version, is refused in the reader's words and never written. A whole
/// log (version 2) stays one: the same bytes whoever writes it, without a time.
pub(crate) fn appended(text: &str, entries: &[Value], at: Value) -> Result<String, Unread> {
    rewritten(text, None, entries, at)
}

/// A workspace's file under another name, everything else kept as `appended` keeps it.
pub(crate) fn renamed(text: &str, name: &str, at: Value) -> Result<String, Unread> {
    rewritten(text, Some(name), &[], at)
}

fn rewritten(
    text: &str,
    name: Option<&str>,
    entries: &[Value],
    at: Value,
) -> Result<String, Unread> {
    let (_, whole) = read_versioned(text)?;
    if whole {
        let (was, mut kept) = read_log_file(text)?;
        kept.extend_from_slice(entries);
        return write_log_file(Some(&json!(name.unwrap_or(&was))), &kept);
    }
    let Ok(Value::Object(file)) = js::parse(text) else {
        return Err(Unread::Unported(
            "a file that reads otherwise a second time".into(),
        ));
    };
    let mut head: Map<String, Value> = Map::new();
    let mut kept: Vec<Value> = Vec::new();
    for (key, value) in file {
        match key.as_str() {
            "entries" => kept = value.as_array().cloned().unwrap_or_default(),
            "exported" => {
                head.insert(key, at.clone());
            }
            "name" => {
                head.insert(key, name.map_or(value, |name| json!(name)));
            }
            _ => {
                head.insert(key, value);
            }
        }
    }
    if let Some(name) = name {
        head.entry("name").or_insert(json!(name));
    }
    head.entry("exported").or_insert(at);
    let mut out = js::stringify(&Value::Object(head));
    out.pop();
    out.push_str(",\"entries\":[");
    let mut any = false;
    for entry in kept.iter().chain(entries) {
        out.push_str(if any { ",\n" } else { "\n" });
        out.push_str(&js::stringify(entry));
        any = true;
    }
    out.push_str(if any { "\n]}\n" } else { "]}\n" });
    Ok(out)
}

/// `workspaceFileName`, without what every file's name ends with: the name as an address would
/// write it.
pub(super) fn stem(name: &str) -> String {
    let plain: String = name
        .nfkd()
        .filter(|c| !matches!(c, '\u{300}'..='\u{36F}'))
        .collect();
    let mut slug = String::new();
    for c in js::lower(&plain).chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            slug.push(c);
        } else if !slug.ends_with('-') && !slug.is_empty() {
            slug.push('-');
        }
    }
    let slug = slug.trim_end_matches('-');
    let slug = &slug[..slug.len().min(60)];
    if slug.is_empty() { "workspace" } else { slug }.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::together::write_log_file;
    use crate::workspace_file::read_workspace_file;

    fn change(id: &str, name: &str) -> Value {
        json!({ "id": id, "type": "change", "at": "2026-12-22T10:00:00.000Z",
                "event": { "type": "objectAdded", "view": "landscape", "kind": "box", "name": name } })
    }

    /// A file the web app wrote, with entries added, is the file it would write with them.
    #[test]
    fn a_file_appended_to_is_the_file_written_with_its_entries() {
        for old in [
            vec![],
            vec![change("e1", "Shop")],
            vec![
                change("e1", "Shop"),
                json!({ "id": "w", "type": "wentTo", "position": 0 }),
            ],
        ] {
            let new = vec![
                change("e2", "Zoë \u{1F600} \"Café\""),
                json!({ "id": "e3", "type": "restored", "position": 1 }),
            ];
            let text = written("Shop", &old, json!("2026-12-01T00:00:00.000Z"));
            let at = json!("2026-12-22T11:00:00.000Z");
            let all: Vec<Value> = old.iter().chain(&new).cloned().collect();
            assert_eq!(
                appended(&text, &new, at.clone()),
                Ok(written("Shop", &all, at))
            );
        }
    }

    /// A whole log as a file (version 2) is the same bytes whoever writes it: no time, sorted fields.
    #[test]
    fn a_whole_log_appended_to_is_the_whole_log_written() {
        let old = vec![
            json!({ "type": "cleared" }),
            change("e1", "Shop"),
            json!({ "id": "left x", "type": "leftOut", "entry": "x" }),
        ];
        let text = write_log_file(Some(&json!("Shop")), &old).expect("a log");
        let all: Vec<Value> = old.iter().cloned().chain([change("e2", "Bank")]).collect();
        assert_eq!(
            appended(&text, &all[3..], json!("now")),
            write_log_file(Some(&json!("Shop")), &all)
        );
        assert_eq!(
            renamed(&text, "Store", json!("now")),
            write_log_file(Some(&json!("Store")), &old)
        );
    }

    /// What this version does not know stays: members, entries of kinds it passes over, what
    /// came before the last "cleared", a name as it was written.
    #[test]
    fn nothing_read_is_lost() {
        let text = concat!(
            r#"{"format":"drillgram-workspace","version":1,"name":"  Shop ","later":{"a":[1,2]},"exported":"x","entries":["#,
            r#"{"id":"e0","type":"change","at":"t","event":{"type":"objectAdded","view":"landscape","kind":"box","name":"Old"}},"#,
            r#"{"type":"cleared"},{"id":"p","type":"pinned","what":3},"#,
            r#"{"id":"e1","type":"change","at":"t","event":{"type":"objectAdded","view":"landscape","kind":"box","name":"A"}}"#,
            r#"],"after":true}"#
        );
        let out = appended(text, &[change("e2", "B")], json!("now")).expect("written");
        let read: Value = serde_json::from_str(&out).expect("JSON");
        assert_eq!(read["name"], "  Shop ");
        assert_eq!(read["later"], json!({ "a": [1, 2] }));
        assert_eq!(read["after"], true);
        assert_eq!(read["exported"], "now");
        let ids: Vec<&Value> = read["entries"]
            .as_array()
            .expect("entries")
            .iter()
            .map(|e| &e["id"])
            .collect();
        assert_eq!(
            ids,
            [
                &json!("e0"),
                &Value::Null,
                &json!("p"),
                &json!("e1"),
                &json!("e2")
            ]
        );
        assert!(out.ends_with("\n]}\n"));
        let again = read_workspace_file(&out).expect("a workspace's file");
        assert_eq!(
            again.entries.len(),
            2,
            "what the reader takes: since the last cleared, entries it knows"
        );
    }

    /// A file given another name is the file the web app would write under it, everything else of
    /// it kept as it was read; one without a name gets one.
    #[test]
    fn a_file_renamed_keeps_all_else() {
        let (then, at) = (
            json!("2026-12-01T00:00:00.000Z"),
            json!("2026-12-25T11:00:00.000Z"),
        );
        let entries = [change("e1", "Shop")];
        let text = written("Shop", &entries, then);
        assert_eq!(
            renamed(&text, "Zoë's \"Shop\"", at.clone()),
            Ok(written("Zoë's \"Shop\"", &entries, at.clone()))
        );
        let more = concat!(
            r#"{"format":"drillgram-workspace","version":1,"name":"Shop","later":{"a":[1,2]},"entries":["#,
            r#"{"type":"cleared"},{"id":"p","type":"pinned","what":3}],"after":true}"#
        );
        let read: Value =
            serde_json::from_str(&renamed(more, "Store", at.clone()).expect("written"))
                .expect("JSON");
        assert_eq!(
            read,
            json!({ "format": "drillgram-workspace", "version": 1, "name": "Store", "later": { "a": [1, 2] },
                "entries": [{ "type": "cleared" }, { "id": "p", "type": "pinned", "what": 3 }],
                "after": true, "exported": at })
        );
        let nameless = r#"{"format":"drillgram-workspace","version":1,"entries":[]}"#;
        let named = renamed(nameless, "Store", at.clone()).expect("written");
        assert_eq!(
            serde_json::from_str::<Value>(&named).expect("JSON")["name"],
            "Store"
        );
        let later = r#"{"format":"drillgram-workspace","version":3,"name":"Shop","entries":[]}"#;
        let asked = |name: &str| -> Value {
            let rule = json!({ "op": "rename", "text": text, "name": name, "at": at });
            serde_json::from_str(&crate::keeping::rule_json(&rule.to_string())).expect("JSON")
        };
        assert_eq!(
            asked("  Store ")["text"],
            written("Store", &entries, at.clone())
        );
        for name in ["  ", &"x".repeat(201)] {
            assert_eq!(
                asked(name)["refused"],
                "A workspace has a name of 1 to 200 characters."
            );
        }
        for none in [later, "notes"] {
            assert!(matches!(
                renamed(none, "Store", at.clone()),
                Err(Unread::Refused(_))
            ));
        }
    }

    /// A file that is none, or of a later version, is refused in the reader's words: not written.
    #[test]
    fn a_file_of_a_later_version_is_not_written() {
        let later = r#"{"format":"drillgram-workspace","version":3,"name":"Shop","entries":[]}"#;
        assert_eq!(
            appended(later, &[change("e1", "A")], json!("now")),
            Err(Unread::Refused("This workspace was saved by a newer version of Drillgram. Reload the app to get the newest one, then try again.".into()))
        );
        assert!(matches!(
            appended("notes", &[], json!("now")),
            Err(Unread::Refused(_))
        ));
    }

    #[test]
    fn names_a_file_as_an_address() {
        assert_eq!(stem("  Zoë's Shop & Café №5 "), "zoe-s-shop-cafe-no5");
        assert_eq!(stem("日本"), "workspace");
        // Cut after the hyphens at its ends went: one can end it again.
        assert_eq!(
            stem(&format!("{} b", "a".repeat(59))),
            format!("{}-", "a".repeat(59))
        );
    }
}
