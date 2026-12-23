//! Solutions (`tutorial/solve.ts`): "Do it for me" as changes worked out from the workspace as it
//! is, so they also finish a step the learner half did, and keep what the learner did right.

use std::borrow::Cow;
use std::collections::HashSet;

use serde_json::{Map, Value, json};

use super::matching::{ObjectMatch, find_objects, is_vague_label};
use crate::boxes::{self, BoxKind, find_view, is_placed, object};
use crate::event::Applied;
use crate::events::apply_event;
use crate::js::trim;
use crate::model::{Connection, ModelObject, Workspace};

/// `Plan`: changes being worked out, each applied as it is added, so the next one sees what it made.
pub(crate) struct Plan {
    pub events: Vec<Value>,
    pub state: Workspace,
}

/// The changes that finish a step, or put its faults in place, worked out from the workspace.
pub(crate) type Solution = Box<dyn Fn(&Workspace) -> Applied<Vec<Value>>>;

impl Plan {
    pub(crate) fn new(ws: &Workspace) -> Plan {
        Plan {
            events: Vec::new(),
            state: ws.clone(),
        }
    }

    /// `Plan.do`: adds a change, unless it changes nothing.
    pub(crate) fn act(&mut self, event: Value) -> Applied<()> {
        let next = match apply_event(&self.state, &event)? {
            Cow::Borrowed(_) => return Ok(()),
            Cow::Owned(next) => next,
        };
        self.events.push(event);
        self.state = next;
        Ok(())
    }

    /// The changes of a solution played on what the plan made so far.
    pub(crate) fn play(&mut self, solve: &Solution) -> Applied<()> {
        for event in solve(&self.state)? {
            self.act(event)?;
        }
        Ok(())
    }

    /// The first connection from one box to another.
    pub(crate) fn line(&self, from: &str, to: &str) -> Option<&Connection> {
        line_between(&self.state, from, to)
    }

    /// Adds the box an event adds: its id, none when it was not made.
    pub(crate) fn add(&mut self, event: Value) -> Applied<Option<String>> {
        let before: HashSet<String> = self
            .state
            .model
            .objects
            .iter()
            .map(|o| o.id.clone())
            .collect();
        self.act(event)?;
        let made = self
            .state
            .model
            .objects
            .iter()
            .find(|o| !before.contains(&o.id));
        Ok(made.map(|o| o.id.clone()))
    }
}

/// `solution`: a solution written as steps on a plan.
pub(crate) fn solution(build: impl Fn(&mut Plan) -> Applied<()> + 'static) -> Solution {
    Box::new(move |ws| {
        let mut plan = Plan::new(ws);
        build(&mut plan)?;
        Ok(plan.events)
    })
}

/// `{ ...said, ...(value && { [key]: value }) }`: an object with a key more, where it has a value.
pub(crate) fn with(mut said: Value, key: &str, value: Option<impl Into<Value>>) -> Value {
    if let (Some(map), Some(value)) = (said.as_object_mut(), value) {
        map.insert(key.to_string(), value.into());
    }
    said
}

/// The first connection from one box to another.
pub(crate) fn line_between<'w>(ws: &'w Workspace, from: &str, to: &str) -> Option<&'w Connection> {
    ws.model
        .connections
        .iter()
        .map(|c| &**c)
        .find(|c| c.from == from && c.to == to)
}

/// `(text ?? '').trim() !== ''`: whether a text says something (`said` of lesson.ts).
pub(crate) fn said(text: Option<&String>) -> bool {
    text.is_some_and(|text| !trim(text).is_empty())
}

/// `WantedObject`: a box a step asks for.
pub(crate) struct WantedObject<'a> {
    pub view: &'a str,
    pub kind: &'a str,
    pub name: &'a str,
    pub description: Option<&'a str>,
}

/// `ensureObject`: the id of a box the step asks for: the one that is there (on the view's box
/// first), put on the view when it is not on it yet, else a new one. None when it cannot be made.
pub(crate) fn ensure_object(plan: &mut Plan, want: &WantedObject) -> Applied<Option<String>> {
    let opened = boxes::open_view(&plan.state, want.view)?;
    let Some(view) = find_view(&opened, want.view) else {
        return Ok(None);
    };
    let found = find_objects(
        &plan.state,
        &ObjectMatch::kind(want.kind).named(&[want.name]),
    );
    let there = found.iter().find(|o| o.parent == view.scope);
    let Some(there) = there.or(found.first()).map(|o| ModelObject::clone(o)) else {
        let details = want.description.map(|said| json!({ "description": said }));
        drop(opened);
        return plan.add(with(
            json!({ "type": "objectAdded", "view": want.view, "kind": want.kind, "name": want.name }),
            "details",
            details,
        ));
    };
    let placed = is_placed(view, &there.id);
    drop(opened);
    if !placed {
        plan.act(json!({ "type": "objectPlaced", "view": want.view, "object": there.id }))?;
    }
    if let Some(description) = want.description
        && !said(there.description.as_ref())
    {
        plan.act(json!({
            "type": "objectEdited", "object": there.id, "name": there.name,
            "details": { "description": description },
        }))?;
    }
    Ok(Some(there.id))
}

/// `ensureConnection`: a line between two boxes that says what it is for: the one that is there,
/// labelled when its label tells nothing, else a new one.
pub(crate) fn ensure_connection(
    plan: &mut Plan,
    view: &str,
    from: Option<&str>,
    to: Option<&str>,
    label: &str,
) -> Applied<()> {
    let (Some(from), Some(to)) = (from, to) else {
        return Ok(());
    };
    let Some(line) = plan.line(from, to) else {
        return plan.act(
            json!({ "type": "connected", "view": view, "from": from, "to": to, "label": label }),
        );
    };
    if line
        .label
        .as_ref()
        .is_some_and(|now| !trim(now).is_empty() && !is_vague_label(now))
    {
        return Ok(());
    }
    let id = line.id.clone();
    plan.act(json!({ "type": "connectionLabelled", "connection": id, "label": label }))
}

/// `ensureKind`: a box made the kind a step asks for (#58), kept when it is that kind already, a
/// technology of its own staying. Nothing for a box that is not there or cannot be changed.
pub(crate) fn ensure_kind(
    plan: &mut Plan,
    id: Option<&str>,
    kind: &str,
    technology: Option<&str>,
    shape: Option<&str>,
) -> Applied<()> {
    let Some(found) = id.and_then(|id| object(&plan.state, id)) else {
        return Ok(());
    };
    let already = found.kind == kind
        && (shape.is_none() || found.shape.as_deref() == shape)
        && (technology.is_none() || said(found.technology.as_ref()));
    if already {
        return Ok(());
    }
    let mut change = Map::new();
    change.insert("type".into(), json!("objectKindChanged"));
    change.insert("object".into(), json!(found.id));
    change.insert("kind".into(), json!(kind));
    if let Some(shape) = shape {
        change.insert("shape".into(), json!(shape));
    }
    if let Some(technology) = technology {
        change.insert("technology".into(), json!(technology));
    }
    let change = Value::Object(change);
    let to = BoxKind {
        kind: change.get("kind"),
        shape: change.get("shape"),
        pseudostate: None,
        technology: change.get("technology"),
        icon: None,
        uml: None,
        sysml: None,
    };
    if boxes::kind_change_problem(&plan.state, &found.id, &to)?.is_some() {
        return Ok(());
    }
    plan.act(change)
}

// What no course asks for: a box on a view inside another, a technology of a box that is that kind
// already. The reference's answers are those of `ensureObject` and `ensureKind`.
#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::ROOT_VIEW_ID;

    fn plan(events: &[Value]) -> Plan {
        let mut plan = Plan::new(&Workspace::empty());
        for event in events {
            assert!(plan.act(event.clone()).is_ok());
        }
        plan.events.clear();
        plan
    }

    #[test]
    fn of_two_boxes_of_a_name_the_one_in_the_views_own_box_is_taken() {
        let added = |view: &str, kind: &str, name: &str| json!({ "type": "objectAdded", "view": view, "kind": kind, "name": name });
        let mut plan = plan(&[
            added(ROOT_VIEW_ID, "softwareSystem", "Shop"),
            added(ROOT_VIEW_ID, "softwareSystem", "Bank"),
            added("inside-Shop", "container", "Ledger"),
            added("inside-Bank", "container", "Ledger"),
        ]);
        let ledgers: Vec<_> = plan.state.model.objects.iter().collect();
        let of = |parent: &str| {
            let found = ledgers.iter().find(|o| o.parent.as_deref() == Some(parent));
            found.map(|o| o.id.clone())
        };
        let (shops, banks) = (of("Shop"), of("Bank"));
        assert!(shops.is_some() && banks.is_some() && shops != banks);
        for (view, there) in [("inside-Shop", shops), ("inside-Bank", banks)] {
            let want = WantedObject {
                view,
                kind: "container",
                name: "ledger",
                description: None,
            };
            assert!(ensure_object(&mut plan, &want).is_ok_and(|id| id == there));
        }
        assert_eq!(plan.events, Vec::<Value>::new());
    }

    #[test]
    fn a_box_of_the_kind_is_given_the_technology_it_lacks_and_keeps_one_it_has() {
        let mut plan = plan(&[
            json!({ "type": "objectAdded", "view": ROOT_VIEW_ID, "kind": "softwareSystem", "name": "Shop" }),
            json!({ "type": "objectAdded", "view": "inside-Shop", "kind": "container", "name": "Till" }),
        ]);
        assert!(ensure_kind(&mut plan, Some("Till"), "container", None, None).is_ok());
        assert_eq!(plan.events, Vec::<Value>::new());
        assert!(ensure_kind(&mut plan, Some("Till"), "container", Some("Go"), None).is_ok());
        assert_eq!(
            plan.events,
            [
                json!({ "type": "objectKindChanged", "object": "Till", "kind": "container", "technology": "Go" })
            ]
        );
        assert!(ensure_kind(&mut plan, Some("Till"), "container", Some("Rust"), None).is_ok());
        assert_eq!(plan.events.len(), 1);
    }
}
