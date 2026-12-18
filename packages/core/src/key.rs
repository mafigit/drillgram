//! What the entries of the key mean (J92): `meanKeyEntry` and `keptKey` of `diagram/events.ts`.

use std::borrow::Cow;

use crate::js;
use crate::model::{KeySettings, Workspace};

/// The longest meaning of an entry of the key.
pub const MAX_KEY_MEANING: usize = 300;

/// The workspace with what an entry of the key means; a blank meaning takes it off.
pub fn mean_key_entry<'a>(
    ws: &'a Workspace,
    entry: &str,
    meaning: Option<&str>,
) -> Cow<'a, Workspace> {
    // meaning?.trim().slice(0, MAX_KEY_MEANING): slice counts UTF-16 units.
    let said = meaning
        .map(|m| slice_units(js::trim(m), MAX_KEY_MEANING))
        .filter(|s| !s.is_empty());
    let mut meanings = ws
        .key
        .as_ref()
        .map(|k| k.meanings.clone())
        .unwrap_or_default();
    if said.as_deref() == meanings.get(entry).map(String::as_str) {
        return Cow::Borrowed(ws);
    }
    match said {
        Some(said) => {
            meanings.insert(entry.to_string(), said);
        }
        None => {
            meanings.shift_remove(entry);
        }
    }
    let mut out = ws.clone();
    out.key = if meanings.is_empty() {
        None
    } else {
        Some(KeySettings { meanings })
    };
    Cow::Owned(out)
}

/// `text.slice(0, max)`: the first `max` UTF-16 code units. A surrogate pair cut in two leaves
/// its first half, which JavaScript keeps and Rust cannot: the replacement character stands in.
fn slice_units(text: &str, max: usize) -> String {
    let units: Vec<u16> = text.encode_utf16().take(max).collect();
    String::from_utf16_lossy(&units)
}

/// A change made by the model's functions keeps the key's meanings, unless it brings its own.
pub fn kept_key<'a>(before: &Workspace, after: Cow<'a, Workspace>) -> Cow<'a, Workspace> {
    if after.key.is_some() || before.key.is_none() {
        return after;
    }
    let mut out = after.into_owned();
    out.key = before.key.clone();
    Cow::Owned(out)
}
