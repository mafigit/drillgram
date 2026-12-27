//! How much a change may weigh (J197): the numbers of apps/web's lib/largeChange.ts, where the
//! reasons stand.

use serde::Deserialize;
use serde_json::Value;

use crate::js;

/// What a log is held to: `LARGEST_CHANGE` and `LEAST_LIMIT`, and less in the tests that would have
/// to move megabytes about.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Limits {
    /// The heaviest change made, and the most that is sent in one request, unless one entry is more.
    pub largest: usize,
    /// A request under this is not refused for its size: a server that does is not well.
    pub least: usize,
}

impl Default for Limits {
    fn default() -> Limits {
        Limits {
            largest: 16_000_000,
            least: 512_000,
        }
    }
}

/// `weightOf`: the bytes of its JSON in UTF-8, as it is sent.
pub fn weight_of(value: &Value) -> usize {
    js::stringify(value).len()
}

/// `weightOf` of a list of entries, without a copy of them.
pub fn weight_of_all(entries: &[Value]) -> usize {
    // The brackets, and a comma after each but the last.
    let around = 2 + entries.len().saturating_sub(1);
    around + entries.iter().map(weight_of).sum::<usize>()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Bytes as sent, not characters: what `JSON.stringify` writes, in UTF-8.
    #[test]
    fn it_weighs_what_is_sent() {
        for (value, text) in [
            (json!("Shop"), r#""Shop""#),
            (json!("Caf\u{e9}"), "\"Caf\u{e9}\""),
            (json!("\u{1F600}"), "\"\u{1F600}\""),
            (json!("\n\"\u{1}"), r#""\n\"\u0001""#),
            (json!({ "x": 1.0, "y": 0.5 }), r#"{"x":1,"y":0.5}"#),
        ] {
            assert_eq!(weight_of(&value), text.len(), "{text}");
        }
        for list in [json!([]), json!(["a"]), json!(["a", { "b": "\u{e9}" }, 3])] {
            let entries = list.as_array().expect("a list");
            assert_eq!(weight_of_all(entries), weight_of(&list), "{list}");
        }
    }
}
