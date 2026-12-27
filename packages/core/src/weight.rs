//! How much a change may weigh (J197): the numbers of apps/web's lib/largeChange.ts, where the
//! reasons stand.

use serde_json::{Number, Value};

use crate::js;

/// What a log is held to: `LARGEST_CHANGE` and `LEAST_LIMIT`, and less in the tests that would have
/// to move megabytes about.
#[derive(Clone, Copy, Debug)]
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

impl Limits {
    /// `{largest, least}`, or what the app is held to. Read by hand: a reader of its own is 1 kB of
    /// the builds a page loads, for the tests alone.
    pub fn read(said: Option<&Value>) -> Limits {
        let number = |key: &str| said?.get(key)?.as_f64().map(|n| n as usize);
        let usual = Limits::default();
        Limits {
            largest: number("largest").unwrap_or(usual.largest),
            least: number("least").unwrap_or(usual.least),
        }
    }
}

/// `weightOf`: the bytes of its JSON in UTF-8, as it is sent. Counted and not written: that copies no
/// image, and `js::stringify`, which puts the fields in JavaScript's order, brings a sort with it,
/// 8 kB of the builds a page loads.
pub fn weight_of(value: &Value) -> usize {
    match value {
        Value::Null | Value::Bool(true) => 4,
        Value::Bool(false) => 5,
        Value::Number(number) => number_text(number).len(),
        Value::String(text) => weight_of_text(text),
        Value::Array(all) => weight_of_all(all),
        Value::Object(fields) => {
            let each = fields.iter();
            // The colon.
            let each = each.map(|(key, one)| weight_of_text(key) + 1 + weight_of(one));
            around(fields.len()) + each.sum::<usize>()
        }
    }
}

/// Between its quotes: a quote, a backslash and the usual control characters take a backslash more,
/// the others are `\u0000`.
fn weight_of_text(text: &str) -> usize {
    let more = text.bytes().map(|byte| match byte {
        b'"' | b'\\' | 0x08 | b'\t' | b'\n' | 0x0C | b'\r' => 1,
        0x00..=0x1F => 5,
        _ => 0,
    });
    2 + text.len() + more.sum::<usize>()
}

/// The brackets of so many, and a comma after each but the last.
fn around(count: usize) -> usize {
    2 + count.saturating_sub(1)
}

/// A number as JavaScript writes it.
pub(crate) fn number_text(number: &Number) -> String {
    js::number_string(number.as_f64().unwrap_or_default())
}

/// `weightOf` of a list of entries.
pub fn weight_of_all(entries: &[Value]) -> usize {
    around(entries.len()) + entries.iter().map(weight_of).sum::<usize>()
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
        // Whatever it holds: counted as `js::stringify` writes it.
        let every: String = (0..0x180).filter_map(char::from_u32).collect();
        let numbers = [0.0, -0.0, 0.1, -2.5, 1e21, 1e-7, 123_456_789_012.0, 5e-324];
        let held = json!({
            "10": numbers, "2": [i64::MAX, u64::MAX, -7], "\n\u{1}\"\u{e9}": every, "": {}, "not": null,
            "deep": [[], [true, false], { "a": [{ "b": "\u{2028}\u{7f}\u{1F600}" }] }],
        });
        assert_eq!(weight_of(&held), js::stringify(&held).len());
        for list in [json!([]), json!(["a"]), json!(["a", { "b": "\u{e9}" }, 3])] {
            let entries = list.as_array().expect("a list");
            assert_eq!(weight_of_all(entries), weight_of(&list), "{list}");
        }
    }
}
