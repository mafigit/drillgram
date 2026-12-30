//! The rules of the notations (J87, `diagram/hints.ts`), as the agent's `check_diagram` says them, and
//! `ignore_hint` and `switch_hints`, which leave out of them what does not count here:
//! a rule set belongs to a shape library (C4, UML, OCL, SysML) and checks only the boxes of that
//! library and the lines between two of them. It is on while the workspace uses its shapes, and the
//! workspace can switch it off. A hint never refuses an edit, and can be ignored where it is.
//!
//! One file per rule set, or per group of its rules as the reference has them. OCL's are what
//! `crate::ocl` finds, in words (`ocl.rs`).

mod c4;
mod ocl;
pub(crate) mod parts;
pub(super) mod profile;
mod sysml;
mod sysml_chains;
mod sysml_ends;
mod sysml_flows;
mod sysml_library;
mod sysml_names;
pub(crate) mod uml;
mod uml_instances;
mod uml_overview;
mod uml_structure;

use std::collections::HashSet;

use serde_json::{Value, json};

use super::schema::{Schema, id, object, parse_args};
use super::{Answered, Fault, Session, refused};
use crate::boxes::find_view;
use crate::model::Workspace;
use parts::{About, Hint, hint_key};

/// The tools `run` runs.
#[cfg(test)]
pub(crate) const TOOLS: [&str; 3] = ["check_diagram", "ignore_hint", "switch_hints"];

/// Runs a tool about hints; `None` for one that is not.
pub(crate) fn run(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    at: &str,
) -> Option<Answered> {
    match tool {
        "check_diagram" => Some(check_diagram(session, args)),
        "ignore_hint" => Some(ignore_hint(session, args, at)),
        "switch_hints" => Some(switch_hints(session, args, at)),
        _ => None,
    }
}

fn check_diagram(session: &mut Session, args: Option<&Value>) -> Answered {
    let schema = object(vec![("view_id", id().optional())]);
    let args = parse_args("check_diagram", &schema, args)?;
    let mut ws = session.opened()?.workspace;
    let view = args.get("view_id").and_then(Value::as_str);
    if let Some(view) = view {
        ws = crate::boxes::open_view(&ws, view)?.into_owned();
        if find_view(&ws, view).is_none() {
            return refused("That view is not in this workspace.");
        }
    }
    checked(&ws, view)
}

/// The rule sets a workspace uses and its hints, or those of one view (`checkedSaid`).
fn checked(ws: &Workspace, view: Option<&str>) -> Answered {
    let sets: Vec<Value> = RuleSet::in_use(ws)
        .map(|set| json!({ "id": set.id(), "name": set.name(), "on": !set.off(ws) }))
        .collect();
    let mut found = check_workspace(ws)?;
    if let Some(view) = view {
        found = on_view(ws, found, view);
    }
    let hints: Vec<Value> = found.iter().map(|(set, hint)| said(*set, hint)).collect();
    Ok(json!({ "rule_sets": sets, "hints": hints }))
}

/// "Ignore here" of the panel: a hint there is, by its rule, its element and its view.
fn ignore_hint(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = Schema::Object {
        fields: vec![
            ("rule", id()),
            ("box_id", id().optional()),
            ("relationship_id", id().optional()),
            ("view_id", id().optional()),
        ],
        refines: vec![(
            |args| args.get("box_id").is_some() != args.get("relationship_id").is_some(),
            "Supply a box_id or a relationship_id, not both.",
        )],
    };
    let args = parse_args("ignore_hint", &schema, args)?;
    let text = |key: &str| args.get(key).and_then(Value::as_str);
    let mut ws = session.opened()?.workspace;
    let view = text("view_id");
    if let Some(view) = view {
        ws = crate::boxes::open_view(&ws, view)?.into_owned();
    }
    let (about, element) = match text("box_id") {
        Some(id) => (About::Object, id),
        None => (
            About::Connection,
            text("relationship_id").unwrap_or_default(),
        ),
    };
    let key = hint_key(text("rule").unwrap_or_default(), about, element, view);
    if !check_workspace(&ws)?
        .iter()
        .any(|(_, hint)| hint.key() == key)
    {
        return refused(
            "There is no such hint now: check_diagram lists them, each with the view_id to give where it has one.",
        );
    }
    let ignored = json!({ "type": "hintIgnored", "hint": key });
    session.commit(&ignored, at)?;
    checked(&session.opened()?.workspace, None)
}

/// The switch of a rule set the workspace uses.
fn switch_hints(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("rule_set", id()), ("on", Schema::Bool)]);
    let args = parse_args("switch_hints", &schema, args)?;
    let set = args.get("rule_set").and_then(Value::as_str).unwrap_or("");
    let ws = session.opened()?.workspace;
    if !RuleSet::in_use(&ws).any(|one| one.id() == set) {
        return refused(format!(
            "This workspace uses no rule set {set}: check_diagram lists those it uses."
        ));
    }
    let switched = json!({ "type": "hintsSwitched", "ruleSet": set, "on": args["on"] });
    session.commit(&switched, at)?;
    checked(&session.opened()?.workspace, None)
}

/// A hint as the agent's tool says it.
fn said(set: RuleSet, hint: &Hint) -> Value {
    let mut said = json!({
        "rule": hint.rule,
        "rule_set": set.id(),
        "severity": if hint.warning { "warning" } else { "info" },
    });
    let element = match hint.about {
        About::Object => "box_id",
        About::Connection => "relationship_id",
    };
    said[element] = json!(hint.id);
    if let Some(view) = &hint.view {
        said["view_id"] = json!(view);
    }
    said["message"] = json!(hint.message);
    said
}

/// The rule sets, each of a notation (`ruleSets`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum RuleSet {
    C4,
    Uml,
    Ocl,
    Sysml,
}

impl RuleSet {
    /// In the reference's order: C4's first, then UML's, OCL's and SysML's.
    const ALL: [RuleSet; 4] = [RuleSet::C4, RuleSet::Uml, RuleSet::Ocl, RuleSet::Sysml];

    /// Those the workspace uses, switched off or not (`ruleSetsOf`).
    pub(super) fn in_use(ws: &Workspace) -> impl Iterator<Item = RuleSet> + '_ {
        Self::ALL.into_iter().filter(|set| set.used(ws))
    }

    pub(super) fn id(self) -> &'static str {
        match self {
            RuleSet::C4 => "c4",
            RuleSet::Uml => "uml",
            RuleSet::Ocl => "ocl",
            RuleSet::Sysml => "sysml",
        }
    }

    pub(super) fn name(self) -> &'static str {
        crate::describe::rule_set_name(self.id())
    }

    /// The boxes that are its library's shapes, where its rules apply (`owns`).
    fn owned(self, ws: &Workspace) -> HashSet<&str> {
        let shown = match self {
            RuleSet::C4 => c4::shown_in_c4(ws),
            _ => HashSet::new(),
        };
        let owns = |o: &&crate::model::ModelObject| match self {
            RuleSet::C4 => c4::is_c4(o) && shown.contains(o.id.as_str()),
            RuleSet::Uml => o.uml.is_some(),
            RuleSet::Ocl => true,
            RuleSet::Sysml => o.sysml.is_some(),
        };
        let owned = ws.model.objects.iter().map(|o| &**o).filter(owns);
        owned.map(|o| o.id.as_str()).collect()
    }

    /// `uses`: whether the workspace has a box of its library; OCL's, a constraint.
    fn used(self, ws: &Workspace) -> bool {
        match self {
            RuleSet::Ocl => ocl::in_use(ws),
            _ => !self.owned(ws).is_empty(),
        }
    }

    /// Whether the workspace switched it off.
    pub(crate) fn off(self, ws: &Workspace) -> bool {
        let off = ws.hints.as_ref().and_then(|h| h.off.as_ref());
        off.is_some_and(|off| off.iter().any(|one| one == self.id()))
    }

    fn check(self, ws: &Workspace) -> Result<Vec<Hint>, Fault> {
        match self {
            RuleSet::C4 => Ok(c4::check(ws)),
            RuleSet::Uml => uml::check(ws),
            RuleSet::Ocl => ocl::constraint_hints(ws),
            RuleSet::Sysml => sysml::check(ws),
        }
    }
}

/// Whether a hint is ignored where it is.
pub(crate) fn ignored(ws: &Workspace, hint: &Hint) -> bool {
    let ignored = ws.hints.as_ref().and_then(|h| h.ignored.as_ref());
    ignored.is_some_and(|all| all.contains(&hint.key()))
}

/// Every hint of C4's rules, called directly: the switch, what is ignored and the notation of the
/// views do not count (the courses' `ruleHints`).
pub(crate) fn c4_rules(ws: &Workspace) -> Vec<Hint> {
    c4::check(ws)
}

/// `checkWorkspace`: every hint of the rule sets in use and not switched off, each about a shape of
/// its own library, without the ones ignored, in the order of the rule sets and their rules.
pub(super) fn check_workspace(ws: &Workspace) -> Result<Vec<(RuleSet, Hint)>, Fault> {
    let mut found = Vec::new();
    for set in RuleSet::ALL {
        if set.off(ws) || !set.used(ws) {
            continue;
        }
        let owned = set.owned(ws);
        let own = |hint: &Hint| match hint.about {
            About::Object => owned.contains(hint.id.as_str()),
            About::Connection => ws
                .model
                .connections
                .iter()
                .find(|c| c.id == hint.id)
                .is_some_and(|c| owned.contains(c.from.as_str()) && owned.contains(c.to.as_str())),
        };
        let hints = set.check(ws)?.into_iter();
        found.extend(
            hints
                .filter(|hint| own(hint) && !ignored(ws, hint))
                .map(|hint| (set, hint)),
        );
    }
    Ok(found)
}

/// `hintsOnView`: those about what stands on a view, and those about the view itself.
fn on_view(ws: &Workspace, hints: Vec<(RuleSet, Hint)>, id: &str) -> Vec<(RuleSet, Hint)> {
    let Some(view) = find_view(ws, id) else {
        return Vec::new();
    };
    let shown = |hint: &Hint| match (&hint.view, hint.about) {
        (Some(about), _) => about == id,
        (None, About::Object) => view.positions.contains_key(&hint.id),
        (None, About::Connection) => view.connections.contains(&hint.id),
    };
    hints.into_iter().filter(|(_, hint)| shown(hint)).collect()
}
