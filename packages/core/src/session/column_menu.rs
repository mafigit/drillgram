//! The columns of a table in its form (J56), for a native editor (#105), as apps/web `session/columnMenu.ts`
//! has it: the keys and types a row offers, the columns read off lines pasted into a name
//! (`columnsFromText`, apps/web `components/canvas/columns.ts`) and where they go among the rows, and
//! what of the rows the tools `add_box` and `edit_box` take.

use serde_json::{Value, json};

use super::Fault;
use crate::boxes::{COLUMN_KEYS, tidy_columns};
use crate::display::cards::key_sign;
use crate::js::{is_space, trim};

/// `COLUMN_TYPES`: the types offered; any other can be typed.
const TYPES: [&str; 13] = [
    "uuid",
    "int",
    "bigint",
    "serial",
    "text",
    "varchar(255)",
    "boolean",
    "numeric",
    "date",
    "timestamp",
    "timestamptz",
    "jsonb",
    "bytea",
];
/// The words that end a type (`AFTER_TYPE`).
const AFTER_TYPE: [&[&str]; 15] = [
    &["primary", "key"],
    &["references"],
    &["foreign", "key"],
    &["unique"],
    &["not", "null"],
    &["null"],
    &["default"],
    &["check"],
    &["generated"],
    &["auto_increment"],
    &["autoincrement"],
    &["collate"],
    &["pk"],
    &["fk"],
    &["uq"],
];
/// The words that say a key, the first found of these.
const KEYS: [(&str, &[&[&str]]); 3] = [
    ("primary", &[&["primary", "key"], &["pk"]]),
    ("foreign", &[&["references"], &["foreign", "key"], &["fk"]]),
    ("unique", &[&["unique"], &["uq"]]),
];

fn trim_start(text: &str) -> &str {
    text.trim_start_matches(is_space)
}

/// What stands after these words at the start of a text, in capitals or not, with space between them.
fn after<'a>(text: &'a str, words: &[&str]) -> Option<&'a str> {
    let mut rest = text;
    for (at, word) in words.iter().enumerate() {
        if at > 0 {
            rest = rest.strip_prefix(is_space)?;
            rest = trim_start(rest);
        }
        let start = rest.get(..word.len())?;
        if !start.eq_ignore_ascii_case(word) {
            return None;
        }
        rest = &rest[word.len()..];
    }
    Some(rest)
}

/// `\w`.
fn in_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// The same, where the last word ends there (`\b`).
fn after_whole<'a>(text: &'a str, words: &[&str]) -> Option<&'a str> {
    after(text, words).filter(|rest| !rest.starts_with(in_word))
}

/// `NO_COLUMN`: the frame around the columns, a constraint of the table.
fn no_column(line: &str) -> bool {
    let bracket =
        |words: &[&str]| after(line, words).is_some_and(|r| trim_start(r).starts_with('('));
    line.starts_with(['(', ')'])
        || after_whole(line, &["create", "table"]).is_some()
        || after_whole(line, &["constraint"]).is_some()
        || after_whole(line, &["index"]).is_some()
        || after(line, &["key"]).is_some_and(|rest| rest.starts_with(is_space))
        || bracket(&["primary", "key"])
        || bracket(&["foreign", "key"])
        || bracket(&["unique"])
        || bracket(&["check"])
}

/// A line's name, in the quotes of a database or its first word, and what follows it. What JavaScript's
/// `.` takes for the end of a line within that is no column.
fn named(line: &str) -> Option<(&str, &str)> {
    let quoted = |open: char, close: char| {
        let (name, rest) = line.strip_prefix(open)?.split_once(close)?;
        (!name.is_empty()).then_some((name, rest))
    };
    let first = || {
        let end = line.find(|c| is_space(c) || c == ':').unwrap_or(line.len());
        (end > 0).then(|| line.split_at(end))
    };
    [
        quoted('"', '"'),
        quoted('`', '`'),
        quoted('[', ']'),
        first(),
    ]
    .into_iter()
    .flatten()
    .map(|(name, rest)| {
        let rest = trim_start(rest);
        (name, trim_start(rest.strip_prefix(':').unwrap_or(rest)))
    })
    .find(|(_, rest)| !rest.contains(['\n', '\r', '\u{2028}', '\u{2029}']))
}

/// A type and the words after it that say more, each run of space before a word tried.
fn type_and_more(rest: &str) -> (&str, &str) {
    let mut from = 0;
    let mut spaced = true;
    loop {
        let here = &rest[from..];
        let word = trim_start(here);
        // The first word has its space from the line.
        if (spaced || word.len() < here.len())
            && AFTER_TYPE
                .iter()
                .any(|words| after_whole(word, words).is_some())
        {
            return (trim(&rest[..from]), word);
        }
        spaced = false;
        let start = rest.len() - word.len();
        match rest[start..].find(is_space) {
            Some(next) => from = start + next,
            None => return (trim(rest), ""),
        }
    }
}

/// Whether one of these stands anywhere in a text, as whole words.
fn says(text: &str, any: &[&[&str]]) -> bool {
    let mut before = false;
    text.char_indices().any(|(at, c)| {
        let starts = !before && in_word(c);
        before = in_word(c);
        starts && (any.iter()).any(|words| after_whole(&text[at..], words).is_some())
    })
}

/// `columnsFromText`: a row a line, as the form holds it, what is not said a `''`.
fn from_text(text: &str) -> Vec<Value> {
    text.split('\n')
        .filter_map(|raw| {
            let line = trim(trim(raw).trim_end_matches([',', ';']));
            if line.is_empty() || no_column(line) {
                return None;
            }
            let (name, rest) = named(line)?;
            let (column_type, more) = type_and_more(rest);
            let key = (KEYS.iter()).find(|(_, any)| says(more, any));
            let key = key.map_or("", |(key, _)| key);
            Some(json!({ "name": name, "type": column_type, "key": key }))
        })
        .collect()
}

/// `columnsMenu`, with `take` where the form's rows are given: what the tools take of them.
pub(super) fn columns(asked: &Value) -> Result<Value, Fault> {
    let none = json!({ "key": "", "sign": "–" });
    let keys = COLUMN_KEYS.iter();
    let keys = keys.map(|key| json!({ "key": key, "sign": key_sign(key) }));
    let keys: Vec<Value> = std::iter::once(none).chain(keys).collect();
    let mut menu = json!({ "keys": keys, "types": TYPES });
    if let Some(rows) = asked.get("columns") {
        let Ok(take) = tidy_columns(Some(rows)) else {
            return Err(Fault::Refused("These are no rows of columns.".into()));
        };
        menu["take"] = json!(take);
    }
    Ok(menu)
}

/// `columnsPasted`: the rows once lines are pasted into the name of the row `at`, and the row that gets the
/// cursor; `null` where the field takes the text itself.
pub(super) fn pasted(asked: &Value) -> Result<Value, Fault> {
    let text = asked["text"].as_str().unwrap_or("");
    let rows = asked["columns"].as_array().map_or(&[][..], Vec::as_slice);
    let at = asked["at"].as_u64().map(|at| at as usize);
    let Some((at, row)) = at.and_then(|at| Some((at, rows.get(at)?))) else {
        return Err(Fault::Refused(format!(
            "The form has no row {}.",
            asked["at"]
        )));
    };
    if !trim(text).contains(['\r', '\n']) {
        return Ok(Value::Null);
    }
    let made = from_text(text);
    if made.is_empty() {
        return Ok(Value::Null);
    }
    let empty = |field: &str| row[field].as_str().unwrap_or("").is_empty();
    let from = if empty("name") && empty("type") {
        at
    } else {
        at + 1
    };
    let focus = from + made.len() - 1;
    let columns = [&rows[..from], &made, &rows[at + 1..]].concat();
    Ok(json!({ "columns": columns, "focus": focus }))
}
