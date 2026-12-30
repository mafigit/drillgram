//! The tools of OCL constraints (slice 3d of #119, UML 10/15), as apps/web's `runAgentTool`
//! (lib/agentEditor.ts) runs them on a `sessionEditor`: a constraint written on a box or beside a
//! relationship, changed, and the workspace's constraints checked (`crate::ocl`), each answer in
//! the reference's words. Taking one away is `about`'s (slice 3a).
//!
//! A text the core does not read to its end (`ocl::Stop`) is `{unported}` before anything is
//! written down, so that the session stays as it was. What the reference refuses it refuses first.

use serde_json::{Map, Value, json};

use super::edit::{box_of, constraint_called, event, relationship, text};
use super::schema::{Schema, id, object, parse_args};
use super::{Answered, Fault, Session, refused};
use crate::boxes::is_placed;
use crate::model::{ModelObject, View, Workspace};
use crate::ocl::{Stop, Unread, check::check_constraints, parse_document};

/// The tools `run` runs, in the reference's order.
#[cfg(test)]
pub(crate) const TOOLS: [&str; 3] = ["add_constraint", "edit_constraint", "check_constraints"];

/// `z.string().trim().min(1).max(5_000)`.
const MAX_SPECIFICATION: f64 = 5000.0;

impl From<Stop> for Fault {
    fn from(Stop(why): Stop) -> Fault {
        Fault::Unported(why.into())
    }
}

/// Runs a tool of slice 3d; `None` for one that is not of it.
pub(crate) fn run(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    at: &str,
) -> Option<Answered> {
    Some(match tool {
        "add_constraint" => add_constraint(session, args, at),
        "edit_constraint" => edit_constraint(session, args, at),
        "check_constraints" => check(session, args),
        _ => return None,
    })
}

fn specification() -> Schema {
    Schema::text(Some(1.0), MAX_SPECIFICATION)
}

fn name() -> Schema {
    Schema::text(Some(1.0), 200.0).optional()
}

/// An OCL constraint's box by its id (`constraintBox`).
fn constraint_box<'w>(ws: &'w Workspace, id: &str) -> Result<&'w ModelObject, Fault> {
    let found = box_of(ws, id)?;
    if crate::uml::metaclass(found.uml.as_ref()) != Some("Constraint") {
        return refused(format!(
            "Box {id} is no constraint. read_diagram lists the boxes with uml metaclass Constraint."
        ));
    }
    Ok(found)
}

/// The OCL a constraint's box says; none where it says none.
fn specification_of(of: &ModelObject) -> Result<&str, Fault> {
    match of.uml.as_ref().and_then(|uml| uml.get("specification")) {
        None | Some(Value::Null) => Ok(""),
        Some(Value::String(said)) => Ok(said),
        Some(_) => Err(Fault::Unported("a constraint whose OCL is no text".into())),
    }
}

/// Where a text does not parse, as an agent reads it; none where it does.
fn problem_of(specification: &str) -> Result<Option<Value>, Stop> {
    match parse_document(specification) {
        Ok(_) => Ok(None),
        Err(Unread::Problem(at)) => Ok(Some(
            json!({ "line": at.line, "column": at.column, "message": at.message }),
        )),
        Err(Unread::Stop(stop)) => Err(stop),
    }
}

/// A constraint as an agent reads it after a change (`constraintNow`), added to `said`: its box,
/// name and OCL, and whether that parses (where not).
fn constraint_now(ws: &Workspace, id: &str, said: &mut Map<String, Value>) -> Result<(), Fault> {
    let Some(found) = crate::boxes::object(ws, id) else {
        return Ok(());
    };
    said.insert("id".into(), found.id.as_str().into());
    said.insert("name".into(), found.name.as_str().into());
    let connection = found.uml.as_ref().and_then(|uml| uml.get("connection"));
    if let Some(connection) = connection {
        said.insert("relationship_id".into(), connection.clone());
    } else if let Some(parent) = &found.parent {
        said.insert("box_id".into(), parent.as_str().into());
    }
    let specification = specification_of(found)?;
    let problem = problem_of(specification)?;
    said.insert("specification".into(), specification.into());
    said.insert("parses".into(), problem.is_none().into());
    if let Some(problem) = problem {
        said.insert("problem".into(), problem);
    }
    Ok(())
}

/// That a constraint can go on this line of the open view.
pub(super) fn constrains_line(ws: &Workspace, view: &View, line: &str) -> Result<(), Fault> {
    relationship(ws, line)?;
    if !view.connections.iter().any(|shown| shown == line) {
        return refused(format!("Relationship {line} is not shown on this view."));
    }
    Ok(())
}

/// That a constraint can go on this box of the open view.
pub(super) fn constrains_box(ws: &Workspace, view: &View, id: &str) -> Result<(), Fault> {
    if !is_placed(view, id) {
        return refused(format!("Box {id} is not on this view."));
    }
    if box_of(ws, id)?.shape.as_deref() == Some("stickyNote") {
        return refused("A constraint goes on a box that is no sticky note.");
    }
    Ok(())
}

fn add_constraint(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = Schema::Object {
        fields: vec![
            ("box_id", id().optional()),
            ("relationship_id", id().optional()),
            ("specification", specification()),
            ("name", name()),
        ],
        refines: vec![(
            |args| args.get("box_id").is_none() != args.get("relationship_id").is_none(),
            "Supply a box_id or a relationship_id, not both.",
        )],
    };
    let args = parse_args("add_constraint", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let (on, target) = if let Some(line) = text(&args, "relationship_id") {
        constrains_line(ws, view, line)?;
        ("connection", line)
    } else {
        let id = text(&args, "box_id").unwrap_or_default();
        constrains_box(ws, view, id)?;
        ("object", id)
    };
    let specification = text(&args, "specification").unwrap_or_default();
    problem_of(specification)?;
    let change = event(vec![
        ("type", Some("constraintAdded".into())),
        ("view", Some(opened.view_id.as_str().into())),
        (on, Some(target.into())),
        ("specification", Some(specification.into())),
        ("name", text(&args, "name").map(Value::from)),
    ]);
    if !session.commit(&change, at)? {
        return Ok(json!({ "changed": false }));
    }
    let now = session.opened()?.workspace;
    let mut said = Map::from_iter([("changed".to_string(), Value::Bool(true))]);
    let added = now.model.objects.iter().find(|one| {
        crate::uml::metaclass(one.uml.as_ref()) == Some("Constraint")
            && crate::boxes::object(ws, &one.id).is_none()
    });
    if let Some(added) = added {
        constraint_now(&now, &added.id, &mut said)?;
    }
    Ok(said.into())
}

fn edit_constraint(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = Schema::Object {
        fields: vec![
            ("constraint_id", id()),
            ("specification", specification().optional()),
            ("name", name()),
        ],
        refines: vec![(
            |args| args.get("specification").is_some() || args.get("name").is_some(),
            "Supply a specification or a name.",
        )],
    };
    let args = parse_args("edit_constraint", &schema, args)?;
    let id = text(&args, "constraint_id").unwrap_or_default();
    let opened = session.opened()?;
    let old = constraint_box(&opened.workspace, id)?;
    let given = text(&args, "specification");
    let specification = match given {
        Some(given) => given,
        None => specification_of(old)?,
    };
    problem_of(specification)?;
    let name = match text(&args, "name") {
        Some(name) => name.to_string(),
        // Named by its text while it has no name of its own (J113).
        None => constraint_called(old.name.clone(), specification, Some(old))?,
    };
    let mut uml = old.uml.clone().unwrap_or_else(|| json!({}));
    uml["specification"] = specification.into();
    let change =
        json!({ "type": "objectEdited", "object": id, "name": name, "details": { "uml": uml } });
    let changed = session.commit(&change, at)?;
    let mut said = Map::from_iter([("changed".to_string(), Value::Bool(changed))]);
    constraint_now(&session.opened()?.workspace, id, &mut said)?;
    Ok(said.into())
}

/// The keys of an answer in the order they are put, one left out where there is nothing to say.
#[derive(Default)]
struct Said(Map<String, Value>);

impl Said {
    fn put(&mut self, key: &str, value: Option<&Value>) {
        if let Some(value) = value {
            self.0.insert(key.into(), value.clone());
        }
    }
}

fn check(session: &mut Session, args: Option<&Value>) -> Answered {
    let args = parse_args(
        "check_constraints",
        &object(vec![("constraint_id", id().optional())]),
        args,
    )?;
    let ws = session.opened()?.workspace;
    let wanted = text(&args, "constraint_id");
    if let Some(wanted) = wanted {
        constraint_box(&ws, wanted)?;
    }
    let constraints: Vec<Value> = check_constraints(&ws)?
        .iter()
        .filter(|check| wanted.is_none_or(|id| check["id"] == id))
        .map(|check| checked(&ws, check))
        .collect();
    Ok(json!({ "constraints": constraints }))
}

/// A check of the model (`ConstraintCheck`) as the agent reads it.
fn checked(ws: &Workspace, check: &Value) -> Value {
    let mut said = Said::default();
    for key in ["id", "name", "specification"] {
        said.put(key, check.get(key));
    }
    if let Some(of) = check.get("context") {
        let mut context = Said::default();
        if let Some(id) = of.get("id") {
            context.put(which(ws, id), Some(id));
        }
        context.put("name", of.get("name"));
        context.put("level", of.get("level"));
        said.put("context", Some(&context.0.into()));
    }
    for key in ["problem", "unchecked", "conflicts"] {
        said.put(key, check.get(key));
    }
    let results = check["results"].as_array().into_iter().flatten();
    let results: Vec<Value> = results.map(|one| result(ws, one)).collect();
    said.put("results", Some(&results.into()));
    said.0.into()
}

/// The key an agent passes a box or a relationship (#42) with.
fn which(ws: &Workspace, id: &Value) -> &'static str {
    let line = ws.model.connections.iter().any(|line| *id == line.id);
    if line { "relationship_id" } else { "box_id" }
}

/// What an element is called: a box's name, a relationship's label, else its id.
fn named(ws: &Workspace, id: &Value) -> Value {
    if let Some(found) = ws.model.objects.iter().find(|one| *id == one.id) {
        return found.name.as_str().into();
    }
    let line = ws.model.connections.iter().find(|line| *id == line.id);
    match line.and_then(|line| line.label.as_deref()) {
        Some(label) => label.into(),
        None => id.clone(),
    }
}

/// What one element says of one clause (`ConstraintResult`), as the agent reads it.
fn result(ws: &Workspace, result: &Value) -> Value {
    let (element, name, kind) = (&result["element"], result.get("name"), result.get("kind"));
    let (derivation, initial) = (result.get("derivation"), result.get("initial"));
    let property = |of: Option<&Value>| of.and_then(|of| of.get("property")).cloned();
    let mut said = Said::default();
    said.put(which(ws, element), Some(element));
    said.put("name", Some(&named(ws, element)));
    said.put("clause", result.get("clause"));
    if kind.is_none() {
        said.put("invariant", name);
    }
    said.put("derives", property(derivation).as_ref());
    if kind.is_some() {
        said.put("clause_kind", kind);
        said.put("clause_name", name);
        said.put("operation", result.get("operation"));
    }
    said.put("initial", property(initial).as_ref());
    if let Some(call) = result.get("call") {
        said.put("call", Some(&call_of(call)));
    }
    said.put("outcome", result.get("outcome"));
    said.put("reason", result.get("reason"));
    for (of, value) in [(derivation, "derived"), (initial, "initial_value")] {
        if let Some(of) = of.filter(|of| of.get("said").is_some()) {
            said.put("said", of.get("said"));
            said.put(value, of.get("value"));
        }
    }
    said.put("determines", result.get("determines"));
    said.0.into()
}

/// The call a result is at: its message, the refs it was reached through and the gate it came in by.
fn call_of(call: &Value) -> Value {
    let mut said = Said::default();
    said.put("interaction_id", call.get("interaction"));
    said.put("message_id", call.get("message"));
    said.put("text", call.get("text"));
    if let Some(via) = call.get("via").and_then(Value::as_array) {
        let uses = via.iter().map(|one| {
            json!({ "interaction_id": one["interaction"], "fragment_id": one["fragment"], "text": one["text"] })
        });
        said.put("via", Some(&uses.collect()));
    }
    if let Some(gate) = call.get("gate") {
        let gate = json!({ "name": gate["name"], "message_id": gate["message"] });
        said.put("gate", Some(&gate));
    }
    said.0.into()
}
