//! A workspace's file as it is written (`writeWorkspaceFile`, `workspaceFileName`,
//! diagram/workspaceFile.ts): byte for byte as the web app writes it, so that the same log is the
//! same file, whichever client wrote it.

use serde_json::{Map, Value, json};
use unicode_normalization::UnicodeNormalization;

use crate::js;
use crate::workspace_file::{WORKSPACE_FILE, WORKSPACE_FILE_VERSION, kept_entries};

pub(super) const SUFFIX: &str = ".drillgram.json";

/// The time of the last change of a log, not of the writing: the same log is the same file.
pub(super) fn changed_at(entries: &[Value]) -> Value {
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
    head.insert("version".into(), json!(WORKSPACE_FILE_VERSION));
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
