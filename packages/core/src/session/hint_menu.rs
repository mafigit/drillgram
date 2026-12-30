//! The panel of the hints (J87), for a native editor (#105), as apps/web `session/hintMenu.ts` has it:
//! what `check_diagram` finds with the words of its lines, and the events "Ignore here" and a rule set's
//! switch give `session_event`. An agent has `ignore_hint` and
//! `switch_hints` (`checks/mod.rs`) for them.

use serde_json::{Value, json};

use super::checks::parts::About;
use super::checks::{RuleSet, check_workspace};
use super::shape_menus::said;
use super::{Fault, Session};

fn counted(n: usize) -> String {
    format!("{n} {}", if n == 1 { "hint" } else { "hints" })
}

/// `hintsMenu`: every hint of the workspace, and the rule sets it uses.
pub(super) fn hints(session: &mut Session) -> Result<Value, Fault> {
    let ws = session.opened()?.workspace;
    let locked = session.locked;
    let sets: Vec<RuleSet> = RuleSet::in_use(&ws).collect();
    let off = sets.iter().all(|set| set.off(&ws));
    let found = check_workspace(&ws)?;
    let switches = sets.iter().map(|set| {
        let (name, on) = (set.name(), !set.off(&ws));
        let turned = if on { "off" } else { "on" };
        said([
            ("id", Some(json!(set.id()))),
            ("name", Some(json!(name))),
            ("on", Some(json!(on))),
            ("says", Some(json!(format!("{name} rules")))),
            (
                "about",
                Some(json!(format!(
                    "Switch the {name} rules {turned} for this workspace"
                ))),
            ),
            (
                "event",
                (!locked)
                    .then(|| json!({ "type": "hintsSwitched", "ruleSet": set.id(), "on": !on })),
            ),
        ])
    });
    let switches: Vec<Value> = switches.map(Value::Object).collect();
    let lines = found.iter().map(|(set, hint)| {
        let (kind, go) = match hint.about {
            About::Object => ("object", "Open its view and select it"),
            About::Connection => ("connection", "Open its view and its label"),
        };
        said([
            ("ruleSet", Some(json!(set.id()))),
            ("rule", Some(json!(hint.rule))),
            (
                "severity",
                Some(json!(if hint.warning { "warning" } else { "info" })),
            ),
            ("element", Some(json!({ "kind": kind, "id": hint.id }))),
            ("view", hint.view.as_ref().map(|view| json!(view))),
            ("message", Some(json!(hint.message))),
            ("go", Some(json!(go))),
            (
                "edit",
                (!locked).then(|| {
                    json!({ "says": "Open its form", "about": "Open its form, to put it right" })
                }),
            ),
            (
                "ignore",
                (!locked).then(|| {
                    json!({
                        "says": "Ignore here",
                        "about": "Ignore here: this hint goes, for this element, and stays gone",
                        "event": { "type": "hintIgnored", "hint": hint.key() },
                    })
                }),
            ),
        ])
    });
    let lines: Vec<Value> = lines.map(Value::Object).collect();
    let says = match (off, found.len()) {
        (true, _) => "Hints off".to_string(),
        (false, 0) => "No hints".to_string(),
        (false, n) => counted(n),
    };
    let none = found.is_empty().then(|| {
        json!(if off {
            "The rules are off: switch them on to see the hints."
        } else {
            "No hints: the diagrams keep the rules of their notation."
        })
    });
    Ok(Value::Object(said([
        ("title", Some(json!("Hints"))),
        ("says", Some(json!(says))),
        ("count", Some(json!(counted(found.len())))),
        ("ruleSets", Some(switches.into())),
        ("hints", Some(lines.into())),
        ("none", none),
    ])))
}
