//! What a person is told after two logs were brought together, in words: `broughtNotice` of the model
//! (diagram/broughtNotice.ts), which says what is in it. What was left out is said by what it did on
//! its own side, from that side's log.

use serde_json::{Map, Value, json};

use super::facts::text;
use super::type_of;
use crate::describe::describe_event;
use crate::event::{Applied, NotApplied};
use crate::from_text::from_text;
use crate::history::History;
use crate::js;
use crate::quick::{HashMap, HashSet};

/// `OPEN_THE_COPY`: what opens the copy of the other side.
const OPEN_THE_COPY: &str = "Open as a workspace";

/// Where the first side was changed, for a reader who made the second.
const IN_THE_REPOSITORY: &str = "in the repository";

/// `{second, leftOut, overwritten, own?}` → `BroughtNotice`, `null` where there is nothing to tell,
/// `{unported: why}` for a log with a change the core does not say in words, or `{error}`.
pub fn brought_notice_json(input: &str) -> String {
    let asked: Value = match from_text(input) {
        Ok(asked) => asked,
        Err(error) => {
            return json!({ "error": format!("the request is nothing brought together: {error}") })
                .to_string();
        }
    };
    let list = |key: &str| asked.get(key).and_then(Value::as_array);
    let (Some(second), Some(left_out), Some(overwritten)) =
        (list("second"), list("leftOut"), list("overwritten"))
    else {
        return json!({ "error": "the request is nothing brought together" }).to_string();
    };
    let own = asked.get("own") == Some(&json!(true));
    match brought_notice(second, left_out, overwritten, own) {
        Ok(notice) => notice.unwrap_or_default().to_string(),
        Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => {
            json!({ "unported": why }).to_string()
        }
    }
}

fn brought_notice(
    second: &[Value],
    left_out: &[Value],
    overwritten: &[Value],
    own: bool,
) -> Applied<Option<Value>> {
    let missed: Vec<&Value> = left_out
        .iter()
        .filter(|one| one.get("noEffect") != Some(&json!(true)))
        .collect();
    let over = json!({
        "title": counted(overwritten.len(), ["value was", "values were"], "written over"),
        "says": overwritten.iter().map(overwritten_words).collect::<Vec<_>>(),
    });
    if missed.is_empty() {
        return Ok((!overwritten.is_empty()).then(|| {
            json!({
                "title": over["title"],
                "says": format!("Both sides changed them. What {} counts, and the history has both.", if own { "was changed here" } else { "the other side says" }),
                "leftOut": [],
                "overwritten": over,
            })
        }));
    }
    let wanted = missed.iter().filter_map(|one| text(one, "entry")).collect();
    let says = entry_words(second, &wanted)?;
    let (they, them) = if missed.len() == 1 {
        ("It", "it")
    } else {
        ("They", "them")
    };
    let (here, copy) = if own {
        (IN_THE_REPOSITORY, "this workspace as it was")
    } else {
        ("here", "the other side")
    };
    let listed: Vec<Value> = missed
        .iter()
        .map(|one| {
            let id = text(one, "entry").unwrap_or_default();
            let mut said = Map::new();
            said.insert("entry".into(), json!(id));
            if let Some(says) = says.get(id) {
                said.insert("says".into(), json!(says));
            }
            said.insert("why".into(), json!(reason_words(one, own)));
            Value::Object(said)
        })
        .collect();
    let mut notice = json!({
        "title": counted(missed.len(), ["change was", "changes were"], "left out"),
        "says": format!("{they} did not fit what was changed {here} in the meantime. The copy of {copy} still has {them}."),
        "leftOut": listed,
        "open": OPEN_THE_COPY,
    });
    if !overwritten.is_empty() {
        notice["overwritten"] = over;
    }
    Ok(Some(notice))
}

fn counted(count: usize, [one, more]: [&str; 2], what: &str) -> String {
    format!("{count} {} {what}", if count == 1 { one } else { more })
}

/// `entryWords`: what the entries of these ids did on their own side.
fn entry_words(log: &[Value], wanted: &HashSet<&str>) -> Applied<HashMap<String, String>> {
    let mut words = HashMap::default();
    let mut history = History::empty();
    for entry in log {
        if let Some(id) = text(entry, "id").filter(|id| wanted.contains(id)) {
            let said = match entry.get("event") {
                Some(event) if type_of(entry) == "change" => {
                    one_line(&describe_event(history.now(), event)?)
                }
                event => other_words(type_of(entry), event),
            };
            words.insert(id.to_string(), said);
        }
        history.replay_one(entry)?;
    }
    Ok(words)
}

fn other_words(kind: &str, event: Option<&Value>) -> String {
    match kind {
        "comment" => match event.and_then(|event| text(event, "text")) {
            Some(said) => format!("A comment: \"{}\"", one_line(said)),
            None => "A change to a comment".into(),
        },
        "restored" => "A version restored".into(),
        _ => "A step in the history".into(),
    }
}

fn reason_words(one: &Value, own: bool) -> String {
    if one.get("needs").is_some() {
        return "It needs another change that was left out.".into();
    }
    let here = if own { IN_THE_REPOSITORY } else { "here" };
    let what = one.get("thing").map(thing_words);
    match (text(one, "reason").unwrap_or_default(), what) {
        ("deleted", None) => format!("It is about something that was deleted {here}."),
        ("deleted", Some(what)) => format!("It is about {what}, which was deleted {here}."),
        ("takesAlong", None) => format!("It would delete what was changed {here}."),
        ("takesAlong", Some(what)) => format!("It would delete what was changed {here}: {what}."),
        ("writesBack", None) => "It would put back an old value.".into(),
        ("writesBack", Some(what)) => {
            format!("It would put back an old value of {what}, which was changed {here}.")
        }
        ("undoesShared", _) => format!("It goes back past what was changed {here}."),
        ("redoesDropped", _) => format!(
            "What it does again is out of reach {}.",
            if own { "by now" } else { "here" }
        ),
        _ if own => "It would do something else in the repository than it did here.".into(),
        _ => "It would do something else here than it did there.".into(),
    }
}

/// `NOUNS`.
fn noun(kind: &str) -> &str {
    match kind {
        "object" => "box",
        "connection" => "line",
        "view" => "diagram",
        "tagGroup" => "group of tags",
        "interaction" => "sequence",
        "stateChange" => "state",
        "timeConstraint" => "time constraint",
        "source" => "SysML text",
        "iconSet" => "set of icons",
        "thread" => "comment",
        same => same,
    }
}

/// `thingWords`: a box by its name alone, anything else with what it is.
fn thing_words(thing: &Value) -> String {
    let kind = text(thing, "kind").unwrap_or_default();
    let called = text(thing, "name").map(one_line).unwrap_or_default();
    if !called.is_empty() {
        return if kind == "object" {
            format!("\"{called}\"")
        } else {
            format!("the {} \"{called}\"", noun(kind))
        };
    }
    if let (Some(from), Some(to)) = (text(thing, "from"), text(thing, "to")) {
        let (from, to) = (one_line(from), one_line(to));
        return format!("the {} from \"{from}\" to \"{to}\"", noun(kind));
    }
    match kind {
        "workspace" => "the workspace".into(),
        "view" => "the Overview".into(),
        _ => format!("a {}", noun(kind)),
    }
}

/// `TEXTS`: fields that say something in words of the person's own: both are shown.
const TEXTS: [&str; 6] = [
    "name",
    "label",
    "technology",
    "description",
    "text",
    "title",
];

fn overwritten_words(one: &Value) -> String {
    let field = text(one, "field").unwrap_or_default();
    let called = match field {
        "stuckOn" => "box under".into(),
        "parent" => "box around".into(),
        "external" => "external mark".into(),
        _ => spaced(field.rsplit('.').next().unwrap_or_default()),
    };
    let what = format!("The {called} of {}", thing_words(&one["thing"]));
    if !TEXTS.contains(&field) {
        return what;
    }
    let value = |key: &str| match text(one, key).filter(|said| !js::trim(said).is_empty()) {
        Some(said) => format!("\"{}\"", one_line(said)),
        None => "empty".into(),
    };
    format!("{what}: {} before, {} now", value("first"), value("second"))
}

/// `lineStyle` as "line style".
fn spaced(field: &str) -> String {
    let mut said = String::new();
    for letter in field.chars() {
        if letter.is_ascii_uppercase() {
            said.push(' ');
        }
        said.push(letter.to_ascii_lowercase());
    }
    said
}

/// `oneLine`: a text of somebody's on one line of a list, not all of a long one.
fn one_line(text: &str) -> String {
    let words = text.split(js::is_space).filter(|word| !word.is_empty());
    let said = words.collect::<Vec<_>>().join(" ");
    if said.chars().count() <= 80 {
        return said;
    }
    said.chars().take(79).chain(['…']).collect()
}
