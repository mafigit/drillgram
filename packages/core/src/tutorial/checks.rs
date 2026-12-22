//! The checks of a step (`tutorial/checks.ts`), each with the reason it fails in words. State
//! checks look at the workspace; action checks at what was done since the step began, read from
//! the change log.

use std::cell::OnceCell;

use serde_json::Value;

use super::matching::{ObjectMatch, find_connection, find_object, is_vague_label};
use super::plan::said;
use crate::event::Applied;
use crate::js::trim;
use crate::model::Workspace;
use crate::session::checks::c4_rules;
use crate::session::checks::parts::{About, Hint};

/// `Verdict`: why a check fails, in words for the learner; none when it passes.
pub(crate) type Verdict = Applied<Option<String>>;

/// A check that fails, in these words.
pub(crate) fn no(why: impl Into<String>) -> Verdict {
    Ok(Some(why.into()))
}

/// `Nav`: where the learner is, as much of it as a check asks after (the breadcrumb and the
/// perspective none does).
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Nav {
    /// The view that is open.
    pub view: String,
    /// The panel that is open beside the canvas, when one is.
    pub panel: Option<String>,
    /// How the canvas is previewed (`greyscale`, …); none: in full colour.
    pub preview: Option<String>,
}

/// `TutorialKeyEntry`: an entry of the key of the open view.
#[derive(Clone, Debug, PartialEq, serde::Deserialize, serde::Serialize)]
pub(crate) struct KeyEntry {
    pub id: String,
    pub words: String,
}

/// What a state check looks at: the workspace, where the learner is, and the key of the open
/// view, which is worked out only when a check asks for it.
pub(crate) struct Look<'a> {
    pub ws: &'a Workspace,
    pub nav: &'a Nav,
    key: OnceCell<Vec<KeyEntry>>,
    key_of: &'a dyn Fn() -> Applied<Vec<KeyEntry>>,
}

impl<'a> Look<'a> {
    pub(crate) fn new(
        ws: &'a Workspace,
        nav: &'a Nav,
        key_of: &'a dyn Fn() -> Applied<Vec<KeyEntry>>,
    ) -> Look<'a> {
        Look {
            ws,
            nav,
            key: OnceCell::new(),
            key_of,
        }
    }

    pub(crate) fn key(&self) -> Applied<&[KeyEntry]> {
        if self.key.get().is_none() {
            let _ = self.key.set((self.key_of)()?);
        }
        Ok(self.key.get().map_or(&[], Vec::as_slice))
    }
}

type StateTest = Box<dyn Fn(&Look) -> Verdict>;
type ActionTest = Box<dyn Fn(&[Value], &Workspace) -> Verdict>;

/// What a check asks (`Check`), without its id and its words, which the course file has.
pub(crate) enum Test {
    State(StateTest),
    Action(ActionTest),
}

/// `stateCheck`, of what is on the diagram alone.
pub(crate) fn state(test: impl Fn(&Workspace) -> Verdict + 'static) -> Test {
    Test::State(Box::new(move |look| test(look.ws)))
}

/// `stateCheck`, of where the learner is or of the key too.
pub(crate) fn looking(test: impl Fn(&Look) -> Verdict + 'static) -> Test {
    Test::State(Box::new(test))
}

/// `actionCheck`.
pub(crate) fn action(test: impl Fn(&[Value], &Workspace) -> Verdict + 'static) -> Test {
    Test::Action(Box::new(test))
}

/// `KIND` of checks.ts.
fn kind_words(kind: &str) -> &str {
    match kind {
        "softwareSystem" => "software system",
        "code" => "code element",
        "infrastructureNode" => "infrastructure node",
        "deploymentNode" => "deployment node",
        same => same,
    }
}

/// `wanted`: a box a match describes, in words: `software system "Ride Platform"`.
fn wanted(about: &ObjectMatch) -> String {
    let kind = about.kind.as_deref().map_or("box", kind_words);
    match about.name() {
        Some(name) => format!("{kind} \"{name}\""),
        None => kind.to_string(),
    }
}

/// `hasObject`: the box a match describes is there.
pub(crate) fn has_object(about: impl Fn() -> ObjectMatch + 'static) -> Test {
    state(move |ws| {
        let about = about();
        match find_object(ws, &about) {
            Some(_) => Ok(None),
            None => no(format!("There is no {} yet", wanted(&about))),
        }
    })
}

/// `described`: the box a match describes says what it does.
pub(crate) fn described(about: impl Fn() -> ObjectMatch + 'static) -> Test {
    state(move |ws| {
        let about = about();
        let Some(object) = find_object(ws, &about) else {
            return no(format!("There is no {} yet", wanted(&about)));
        };
        if said(object.description.as_ref()) {
            Ok(None)
        } else {
            no(format!("{} has no description yet", object.name))
        }
    })
}

/// `labelled`: the line between the boxes two matches describe says what it is for.
pub(crate) fn line_says(ws: &Workspace, from: &ObjectMatch, to: &ObjectMatch) -> Verdict {
    let line = find_connection(ws, from, to);
    let name_of = |id: Option<&String>, fallback: &ObjectMatch| {
        id.and_then(|id| crate::boxes::object(ws, id))
            .map(|o| o.name.as_str())
            .or(fallback.name())
            .unwrap_or("the box")
            .to_string()
    };
    let start = name_of(line.map(|l| &l.from), from);
    let end = name_of(line.map(|l| &l.to), to);
    let Some(line) = line else {
        return no(format!("There is no line from {start} to {end} yet"));
    };
    let label = trim(line.label.as_deref().unwrap_or_default());
    if label.is_empty() {
        return no(format!("The line from {start} to {end} says nothing yet"));
    }
    if is_vague_label(label) {
        return no(format!(
            "\"{label}\" tells nothing: say what {start} does with {end}"
        ));
    }
    Ok(None)
}

/// `noHint`, of C4's rules: none of them gives a hint about the box a match describes, or about a
/// line to or from it. About a box that is not there, it does not pass.
pub(crate) fn no_c4_hint(rule: &'static str, about: impl Fn() -> ObjectMatch + 'static) -> Test {
    state(move |ws| {
        let about = about();
        if find_object(ws, &about).is_none() {
            return no(format!("There is no {} yet", wanted(&about)));
        }
        let is_about = |id: &str| {
            // Two boxes of one id: the reference's map has the last.
            let object = ws.model.objects.iter().rfind(|o| o.id == id);
            object.is_some_and(|object| about.takes(ws, object))
        };
        let found = rule_hints(ws, rule).into_iter().filter(|hint| {
            if hint.about == About::Object {
                return is_about(&hint.id);
            }
            let line = ws.model.connections.iter().find(|c| c.id == hint.id);
            line.is_some_and(|line| is_about(&line.from) || is_about(&line.to))
        });
        Ok(faults(found.map(|hint| hint.message)))
    })
}

/// `ruleHints`, of C4's rules: a hint switched off or ignored in the workspace still counts, so
/// silencing it passes no check.
pub(crate) fn rule_hints(ws: &Workspace, rule: &str) -> Vec<Hint> {
    let mut found = c4_rules(ws);
    found.retain(|hint| hint.rule == rule);
    found
}

/// At most this many faults are named in one check's words; the rest are counted.
const NAMED: usize = 5;

/// `faults`: what is wrong, every fault in words, the same one once; none when nothing is.
pub(crate) fn faults(found: impl IntoIterator<Item = String>) -> Option<String> {
    let mut unique: Vec<String> = Vec::new();
    for one in found {
        if !unique.contains(&one) {
            unique.push(one);
        }
    }
    if unique.is_empty() {
        return None;
    }
    let named = unique[..unique.len().min(NAMED)].join("; ");
    Some(if unique.len() > NAMED {
        format!("{named}; and {} more", unique.len() - NAMED)
    } else {
        named
    })
}

/// `StepMark`: where the change log stood when a step began: what its action checks count from.
/// Two entries are one when their time and change are the same (`same`), so the entries before
/// the mark are kept as what says that.
#[derive(Clone, Debug, Default)]
pub(crate) struct StepMark {
    before: Vec<Entry>,
}

/// The time of an entry of the log and its change as text.
type Entry = (Option<Value>, String);

fn entry_of(entry: &Value) -> Entry {
    let event = entry.get("event").unwrap_or(&Value::Null);
    (entry.get("at").cloned(), event.to_string())
}

/// Whether an entry of the log is one the mark was made on.
fn same(entry: &Value, was: &Entry) -> bool {
    entry.get("at") == was.0.as_ref() && entry_of(entry).1 == was.1
}

impl StepMark {
    /// `markStep`: the mark of a step that begins now, of a log and how much of it is applied.
    pub(crate) fn of(log: &[Value], cursor: usize) -> StepMark {
        StepMark {
            before: log[..cursor.min(log.len())].iter().map(entry_of).collect(),
        }
    }

    /// `actionsSince`: the changes made since the step began, as they stand: what was undone is
    /// not among them, what was done after going back before the step began is.
    pub(crate) fn actions_since(&self, log: &[Value], cursor: usize) -> Vec<Value> {
        // Entries only move to the front, as the oldest go into the base: look for the last one
        // before the step began where it was and before.
        let last = self.before.last();
        let at = last.and_then(|last| {
            let upto = self.before.len().min(log.len());
            (0..upto).rev().find(|&at| same(&log[at], last))
        });
        let start = at.map_or_else(
            // It is gone: rewritten after going back before it (what is the same is from before
            // the step), or into the base (all of today's log is newer).
            || {
                let pairs = self.before.iter().zip(log);
                pairs.take_while(|(was, now)| same(now, was)).count()
            },
            |at| at + 1,
        );
        let events = log[start..start.max(cursor)].iter();
        let mut flat = Vec::new();
        for entry in events {
            flat_event(entry.get("event").unwrap_or(&Value::Null), &mut flat);
        }
        flat
    }

    /// `stillDone`: whether the change the mark stands after is still done (#57): an undo went
    /// back before it, or went back and did something else, and it is not.
    pub(crate) fn still_done(&self, log: &[Value], cursor: usize) -> bool {
        let Some(last) = self.before.last() else {
            return true;
        };
        if let Some(at) = log.iter().rposition(|entry| same(entry, last)) {
            return at < cursor;
        }
        // Still done when it went into the base: all of today's log is newer.
        let time = |said: Option<&Value>| said.and_then(Value::as_str).map(str::to_string);
        let oldest = log.first().and_then(|entry| time(entry.get("at")));
        match (oldest, time(last.0.as_ref())) {
            (Some(oldest), Some(last)) => {
                crate::js::utf16_cmp(&oldest, &last) == std::cmp::Ordering::Greater
            }
            _ => false,
        }
    }
}

/// `flatEvents`: a change, or those it holds (`changesApplied`), in their order.
fn flat_event(event: &Value, into: &mut Vec<Value>) {
    match event.get("events").and_then(Value::as_array) {
        Some(events) if event.get("type").and_then(Value::as_str) == Some("changesApplied") => {
            for one in events {
                flat_event(one, into);
            }
        }
        _ => into.push(event.clone()),
    }
}

/// `flatEvents` of one change.
pub(crate) fn flat_events(event: &Value) -> Vec<Value> {
    let mut flat = Vec::new();
    flat_event(event, &mut flat);
    flat
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn log(names: &[&str]) -> Vec<Value> {
        names
            .iter()
            .enumerate()
            .map(|(i, n)| json!({ "at": format!("t{i}"), "event": { "type": n } }))
            .collect()
    }

    #[test]
    fn a_box_that_is_missing_is_called_by_its_kind_in_words() {
        let kinds = ["code", "infrastructureNode", "deploymentNode", "person"];
        let said = kinds.map(|kind| wanted(&ObjectMatch::kind(kind)));
        let words = [
            "code element",
            "infrastructure node",
            "deployment node",
            "person",
        ];
        assert_eq!(said, words);
        let named = ObjectMatch::kind("softwareSystem").named(&["Shop", "Store"]);
        assert_eq!(wanted(&named), "software system \"Shop\"");
        assert_eq!(wanted(&ObjectMatch::default()), "box");
    }

    #[test]
    fn at_most_five_faults_are_named_and_the_rest_counted() {
        let said = |n: usize| faults((0..n).map(|i| format!("f{i}")));
        assert_eq!(said(0), None);
        assert_eq!(said(5).as_deref(), Some("f0; f1; f2; f3; f4"));
        assert_eq!(said(6).as_deref(), Some("f0; f1; f2; f3; f4; and 1 more"));
        assert_eq!(
            faults(["a".to_string(), "a".to_string()]).as_deref(),
            Some("a")
        );
    }

    #[test]
    fn what_was_done_since_a_step_began_is_as_it_stands() {
        let done = log(&["a", "b", "c", "d"]);
        let mark = StepMark::of(&done, 2);
        assert_eq!(mark.actions_since(&done, 4).len(), 2);
        // Undone: not among them.
        assert_eq!(mark.actions_since(&done, 3).len(), 1);
        assert_eq!(mark.actions_since(&done, 1).len(), 0);
        // Gone back before it and something else done.
        let mut other = log(&["a", "x", "y"]);
        assert_eq!(mark.actions_since(&other, 3).len(), 2);
        // The oldest went into the base.
        assert_eq!(mark.actions_since(&done[1..], 3).len(), 2);
        // Several changes in one are taken apart.
        other[2]["event"] =
            json!({ "type": "changesApplied", "events": [{ "type": "p" }, { "type": "q" }] });
        assert_eq!(mark.actions_since(&other, 3).len(), 3);
    }

    #[test]
    fn a_change_undone_is_not_still_done() {
        let done = log(&["a", "b", "c"]);
        let mark = StepMark::of(&done, 2);
        assert!(mark.still_done(&done, 2));
        assert!(!mark.still_done(&done, 1));
        assert!(!mark.still_done(&log(&["a", "x"]), 2));
        // Into the base: every entry is newer.
        assert!(mark.still_done(&done[2..], 0));
        assert!(StepMark::of(&done, 0).still_done(&done, 0));
    }
}
