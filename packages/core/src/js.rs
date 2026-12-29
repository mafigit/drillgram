//! What JavaScript does to text, done the same way: the TypeScript code is the reference, and a
//! Rust function that differs from it in one character gives another workspace.

use std::cmp::Ordering;

use crate::from_text::from_text;

use serde::de::DeserializeOwned;
use serde_json::Value;

/// A part of the model read from JSON that is parsed already; none where it is no such part. Read
/// by way of its text: `serde_json::from_value` needs a second reader of every struct it is asked
/// for, 110 kB of the small build for the two places that ask.
pub fn read<T: DeserializeOwned>(value: &Value) -> Option<T> {
    from_text(&value.to_string()).ok()
}

/// Sorts a list, what is alike as it stood (JavaScript's `sort`). One sort of places does it for
/// lists of all kinds: Rust's own is made anew for each of them, 8 kB of the small build a time.
pub(crate) fn sort_by<T>(list: &mut Vec<T>, by: impl Fn(&T, &T) -> Ordering) {
    let places = sorted_places(list.len(), &|a, b| by(&list[a], &list[b]));
    let mut items: Vec<Option<T>> = std::mem::take(list).into_iter().map(Some).collect();
    list.extend(places.into_iter().filter_map(|at| items[at].take()));
}

fn sorted_places(count: usize, by: &dyn Fn(usize, usize) -> Ordering) -> Vec<usize> {
    let mut places: Vec<usize> = (0..count).collect();
    places.sort_by(|a, b| by(*a, *b));
    places
}

/// Reads a field that may hold `null`, which is not the same as no field (`deserialize_with`,
/// beside `default`).
pub(crate) fn given<'d, D: serde::Deserializer<'d>>(from: D) -> Result<Option<Value>, D::Error> {
    serde::Deserialize::deserialize(from).map(Some)
}

/// What is said of a field that is not there, in serde's words.
pub(crate) fn missing(field: &'static str) -> impl FnOnce() -> String {
    move || format!("missing field `{field}`")
}

/// White space as JavaScript's `trim` and `\s` know it: WhiteSpace and LineTerminator of
/// ECMAScript. Not Rust's `char::is_whitespace`, which takes U+0085 and leaves U+FEFF.
pub fn is_space(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'
            ..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
    )
}

/// Whether a plain object of JavaScript has a property of this name without being given it: what
/// `Object.prototype` holds, so `record[name]` is no `undefined`, and `__proto__`, no key at all.
pub fn inherited(name: &str) -> bool {
    matches!(
        name,
        "__proto__"
            | "constructor"
            | "hasOwnProperty"
            | "isPrototypeOf"
            | "propertyIsEnumerable"
            | "toLocaleString"
            | "toString"
            | "valueOf"
            | "__defineGetter__"
            | "__defineSetter__"
            | "__lookupGetter__"
            | "__lookupSetter__"
    )
}

/// `text.trim()`.
pub fn trim(text: &str) -> &str {
    text.trim_matches(is_space)
}

/// `text.toLowerCase()`: Unicode's full lower-case mapping, as both languages do it.
pub fn lower(text: &str) -> String {
    text.to_lowercase()
}

/// `text.replace(/\s+/g, ' ')`.
pub fn collapse_spaces(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_space = false;
    for c in text.chars() {
        if is_space(c) {
            if !in_space {
                out.push(' ');
            }
            in_space = true;
        } else {
            out.push(c);
            in_space = false;
        }
    }
    out
}

/// `[...text].slice(0, max).join('')`: at most `max` code points.
pub fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

/// `text.slice(0, max)`: at most `max` UTF-16 code units; none when that cuts a character in two,
/// which JavaScript keeps as half of one and no Rust string can hold.
pub fn slice_utf16(text: &str, max: usize) -> Option<String> {
    let mut units = 0;
    let mut out = String::new();
    for c in text.chars() {
        let width = c.len_utf16();
        if units + width > max {
            return (units == max).then_some(out);
        }
        units += width;
        out.push(c);
    }
    Some(out)
}

/// `text.length`: in UTF-16 code units, as JavaScript counts.
pub fn length(text: &str) -> usize {
    text.encode_utf16().count()
}

/// A name as names are compared: without the spaces around it, upper and lower case alike.
pub fn same_name(a: &str, b: &str) -> bool {
    lower(trim(a)) == lower(trim(b))
}

/// `Math.round(n)`: halves go up, towards positive infinity.
pub fn round(n: f64) -> f64 {
    let floor = n.floor();
    if n - floor >= 0.5 { floor + 1.0 } else { floor }
}

/// `Math.hypot(a, b)` as V8 computes it: scaled by the larger, summed with compensation, so that
/// distances compare as they do in the reference.
pub fn hypot(a: f64, b: f64) -> f64 {
    let (a, b) = (a.abs(), b.abs());
    if a == f64::INFINITY || b == f64::INFINITY {
        return f64::INFINITY;
    }
    if a.is_nan() || b.is_nan() {
        return f64::NAN;
    }
    let max = a.max(b);
    if max == 0.0 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    let mut compensation = 0.0_f64;
    for n in [a / max, b / max] {
        let summand = n * n - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    sum.sqrt() * max
}

/// `String(n)`: a number as JavaScript prints it, the fewest digits that read back as it, in
/// exponent form from 10²¹ up and below 10⁻⁶.
pub fn number_string(n: f64) -> String {
    if n.is_nan() {
        return "NaN".into();
    }
    if n.is_infinite() {
        return if n > 0.0 { "Infinity" } else { "-Infinity" }.into();
    }
    if n == 0.0 {
        return "0".into();
    }
    // The shortest digits that read back as it. Where two are as near to it, JavaScript takes the
    // even one, and so does what serde_json writes numbers with; Rust's own `{:e}` does not.
    let written = Value::from(n.abs()).to_string();
    let (mantissa, exponent) = written.split_once('e').unwrap_or((&written, "0"));
    let (whole, fraction) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let all = format!("{whole}{fraction}");
    let zeros = all.len() - all.trim_start_matches('0').len();
    let digits = all.trim_matches('0');
    let k = digits.len() as i64;
    let e: i64 = exponent.parse().unwrap_or(0);
    // `n` in the specification's terms: the place of the decimal point after the first digit.
    let point = whole.len() as i64 - zeros as i64 + e;
    let body = if k <= point && point <= 21 {
        format!("{digits}{}", "0".repeat((point - k) as usize))
    } else if 0 < point && point <= 21 {
        format!(
            "{}.{}",
            &digits[..point as usize],
            &digits[point as usize..]
        )
    } else if -6 < point && point <= 0 {
        format!("0.{}{digits}", "0".repeat((-point) as usize))
    } else {
        let sign = if point - 1 < 0 { '-' } else { '+' };
        let rest = if k == 1 {
            String::new()
        } else {
            format!(".{}", &digits[1..])
        };
        format!("{}{rest}e{sign}{}", &digits[..1], (point - 1).abs())
    };
    if n < 0.0 { format!("-{body}") } else { body }
}

/// `String(value)` of what JSON holds, as a template literal or `join` writes it: a number as
/// JavaScript prints it, nothing for null (`join`'s way).
pub fn value_string(value: &serde_json::Value) -> String {
    match value {
        serde_json::Value::Null => String::new(),
        serde_json::Value::Bool(b) => b.to_string(),
        serde_json::Value::Number(n) => number_string(n.as_f64().unwrap_or(f64::NAN)),
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Array(items) => {
            items.iter().map(value_string).collect::<Vec<_>>().join(",")
        }
        serde_json::Value::Object(_) => "[object Object]".into(),
    }
}

/// `/[\p{L}\p{N}]/u`: Rust's alphanumeric characters less those that are letters for the alphabet's
/// order alone: marks, and letters in circles and squares, which are symbols.
#[cfg(feature = "canvas")]
pub(crate) fn is_letter_or_number(c: char) -> bool {
    let symbol = matches!(
        c,
        '\u{24B6}'..='\u{24E9}' | '\u{1F130}'..='\u{1F149}' | '\u{1F150}'..='\u{1F169}' | '\u{1F170}'..='\u{1F189}'
    );
    c.is_alphanumeric() && !symbol && !unicode_normalization::char::is_combining_mark(c)
}

/// Whether one text comes before another as JavaScript's `<` compares them: by UTF-16 code units.
pub fn utf16_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

/// Why a text was not read as JSON.
#[derive(Clone, Debug, PartialEq)]
pub enum Unparsed {
    /// `JSON.parse` throws too.
    Odd(String),
    /// `JSON.parse` reads it and serde_json does not.
    Unported(String),
}

/// `JSON.parse`.
pub fn parse(text: &str) -> Result<Value, Unparsed> {
    from_text(text).map_err(|error| {
        let said = error.to_string();
        // serde_json's words for what JavaScript reads: a number beyond a double (Infinity
        // there), values deeper than serde_json goes, and a surrogate without its pair
        // (`UnexpectedEndOfHexEscape` comes only from a leading one; a broken escape is an
        // "invalid escape").
        let unread = [
            "number out of range",
            "recursion limit exceeded",
            "lone leading surrogate",
            "unexpected end of hex escape",
        ];
        if unread.iter().any(|words| said.contains(words)) {
            Unparsed::Unported(said)
        } else {
            Unparsed::Odd(said)
        }
    })
}

/// The key of an object that JavaScript takes for the place in a list: those come first, by number.
fn index_of(key: &str) -> Option<u32> {
    let number: u32 = key.parse().ok()?;
    (number != u32::MAX && number.to_string() == key).then_some(number)
}

/// `Object.keys` of what `JSON.parse` read.
pub(crate) fn keys(fields: &serde_json::Map<String, Value>) -> Vec<&String> {
    let mut places: Vec<(u32, &String)> = fields
        .keys()
        .filter_map(|key| Some((index_of(key)?, key)))
        .collect();
    places.sort_unstable();
    let named = fields.keys().filter(|key| index_of(key).is_none());
    places
        .into_iter()
        .map(|(_, key)| key)
        .chain(named)
        .collect()
}

/// `JSON.stringify` of what `JSON.parse` read: numbers as JavaScript prints them, and the keys of an
/// object in its order.
pub fn stringify(value: &Value) -> String {
    let mut out = String::new();
    write(value, &mut out);
    out
}

fn write(value: &Value, out: &mut String) {
    match value {
        Value::Number(n) => {
            out.push_str(&number_string(n.as_f64().unwrap_or_default()));
        }
        Value::Array(items) => {
            out.push('[');
            for (at, item) in items.iter().enumerate() {
                if at > 0 {
                    out.push(',');
                }
                write(item, out);
            }
            out.push(']');
        }
        Value::Object(fields) => {
            out.push('{');
            for (at, key) in keys(fields).into_iter().enumerate() {
                if at > 0 {
                    out.push(',');
                }
                out.push_str(&Value::String(key.clone()).to_string());
                out.push(':');
                write(&fields[key], out);
            }
            out.push('}');
        }
        said => out.push_str(&said.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_list_is_sorted_and_what_is_alike_stays_as_it_stood() {
        // Longer than what Rust sorts by putting each in its place (20).
        for count in [0, 1, 2, 3, 20, 21, 400] {
            let list: Vec<(usize, String)> =
                (0..count).map(|n| (n * 7919 % 13, n.to_string())).collect();
            let mut sorted = list.clone();
            sort_by(&mut sorted, |a, b| b.0.cmp(&a.0));
            let mut expected = list;
            expected.sort_by_key(|one| std::cmp::Reverse(one.0));
            assert_eq!(sorted, expected);
        }
    }

    #[test]
    fn a_value_is_read_as_serde_reads_it() {
        #[derive(Debug, PartialEq, serde::Deserialize)]
        struct Card {
            x: f64,
            name: Option<String>,
            more: Option<Value>,
        }
        let numbers = [
            0.0,
            -0.0,
            0.1,
            1e21,
            5e-324,
            f64::MAX,
            9_007_199_254_740_993.0,
        ];
        for x in numbers {
            let value = serde_json::json!({ "x": x, "more": { "b": [x, null], "a": "\u{1}😀\"" } });
            let card: Card = read(&value).expect("a card");
            assert_eq!(card.x.to_bits(), x.to_bits());
            assert_eq!(Some(card), serde_json::from_value(value).ok());
        }
        for value in [
            serde_json::json!({ "x": 1, "name": null }),
            serde_json::json!({ "x": u64::MAX, "name": "a" }),
            serde_json::json!({ "x": "1" }),
            serde_json::json!({ "name": "a" }),
            Value::Null,
        ] {
            assert_eq!(read::<Card>(&value), serde_json::from_value(value).ok());
        }
        // But not from a list of its fields (`from_text`).
        assert_eq!(read::<Card>(&serde_json::json!([1, "a", null])), None);
    }

    #[test]
    fn trims_as_javascript_does() {
        assert_eq!(trim("\u{FEFF} a \u{00A0}"), "a");
        assert_eq!(trim("\u{0085}a"), "\u{0085}a");
    }

    #[test]
    fn collapses_runs_of_space() {
        assert_eq!(collapse_spaces("a \n\t b  c"), "a b c");
    }

    #[test]
    fn counts_as_javascript_does() {
        assert_eq!(length("a😀"), 3);
        assert_eq!(clip("a😀b", 2), "a😀");
    }

    #[test]
    fn numbers_print_as_javascript_prints_them() {
        for (n, said) in [
            (40.0, "40"),
            (-0.5, "-0.5"),
            (12.34, "12.34"),
            (0.1 + 0.2, "0.30000000000000004"),
            (1e21, "1e+21"),
            (1.5e21, "1.5e+21"),
            (123456789012345680000.0, "123456789012345680000"),
            (0.000001, "0.000001"),
            (0.0000001, "1e-7"),
            (-1.25e-7, "-1.25e-7"),
            (f64::INFINITY, "Infinity"),
            (-0.0, "0"),
            // Half way between two of the shortest: the even one.
            (777_377_472_259_104.0 + 0.25, "777377472259104.2"),
            (5e-324, "5e-324"),
            (1.7976931348623157e308, "1.7976931348623157e+308"),
            (100.0, "100"),
            (9007199254740993.0, "9007199254740992"),
        ] {
            assert_eq!(number_string(n), said, "{n}");
        }
    }

    #[test]
    fn writes_json_as_javascript_does() {
        let read: Value = serde_json::from_str(
            r#"{"b":1.0,"10":-0.0,"2":1e21,"01":0.0000001,"a":[null,true,"\u0007\u2028é\""],"4294967295":9007199254740993}"#,
        )
        .unwrap();
        assert_eq!(
            stringify(&read),
            "{\"2\":1e+21,\"10\":0,\"b\":1,\"01\":1e-7,\"a\":[null,true,\"\\u0007\u{2028}é\\\"\"],\"4294967295\":9007199254740992}"
        );
    }
}
