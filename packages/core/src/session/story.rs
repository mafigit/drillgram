//! The tools that tell a story (slice 3b of #119), as apps/web's `runAgentTool`
//! (lib/agentEditor.ts) runs them on a `sessionEditor`: flows and their steps (J13, J97), sequence
//! diagrams with their messages and combined fragments (J107, J116), timing diagrams with their
//! state changes, constraints and bands (J115), and the regions of a composite state (J105). Each
//! checks what it is given in the reference's words, makes the change the reference makes (the
//! reducer's: `boxes.rs`, `interactions.rs`, `timing.rs`), and answers in the reference's words.

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use super::edit::{
    box_of, event, known_interaction, navigate_to, relationship, summary_of, text, texts, value,
};
use super::read::{interaction_of, steps_of, view_summary};
use super::schema::{Schema, id, ids, object, parse_args};
use super::{Answered, Fault, Opened, Session, refused};
use crate::interactions::{combined, lifeline_object, lifelines_of, messages, operands_of};
use crate::model::{FlowStep, View, Workspace};

/// The tools `run` runs, in the reference's order.
#[cfg(test)]
pub(crate) const TOOLS: [&str; 21] = [
    "create_flow",
    "add_flow_step",
    "edit_flow_step",
    "move_flow_step",
    "delete_flow_step",
    "set_flow_style",
    "create_interaction",
    "add_message",
    "edit_message",
    "move_message",
    "delete_message",
    "add_fragment",
    "edit_fragment",
    "delete_fragment",
    "add_state_change",
    "edit_state_change",
    "delete_state_change",
    "add_time_constraint",
    "delete_time_constraint",
    "set_timeline",
    "add_region",
];

const OPEN_FLOW: &str =
    "Open a flow first (create_flow, or open_view with its ID): steps belong to flows.";
const OPEN_SEQUENCE: &str = "Open a sequence diagram first (create_interaction, or open_view with its ID), or a communication diagram of one: messages and fragments belong to interactions.";

/// `FLOW_STYLES`, `SEQUENCE_NOTATIONS`, `MESSAGE_KINDS`, `INTERACTION_OPERATORS`, `TIMELINE_STYLES`.
const FLOW_STYLES: &[&str] = &["collaboration", "sequence"];
const SEQUENCE_NOTATIONS: &[&str] = &["umlSequence", "sysmlSequence"];
pub(super) const MESSAGE_KINDS: &[&str] = &["sync", "async", "reply", "create", "destroy"];
pub(super) const INTERACTION_OPERATORS: &[&str] =
    &["alt", "opt", "loop", "par", "break", "critical", "ref"];
const TIMELINE_STYLES: &[&str] = &["state", "value"];

/// Runs a tool of slice 3b; `None` for one that is not of it.
pub(crate) fn run(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    at: &str,
) -> Option<Answered> {
    let ran = match tool {
        "create_flow" => create_flow(session, args, at),
        "add_flow_step" => add_flow_step(session, args, at),
        "edit_flow_step" => edit_flow_step(session, args, at),
        "move_flow_step" | "delete_flow_step" => move_or_delete_step(session, tool, args, at),
        "set_flow_style" => set_flow_style(session, args, at),
        "create_interaction" => create_interaction(session, args, at),
        "add_message" => add_message(session, args, at),
        "edit_message" => edit_message(session, args, at),
        "move_message" | "delete_message" => move_or_delete_message(session, tool, args, at),
        "add_fragment" => add_fragment(session, args, at),
        "edit_fragment" => edit_fragment(session, args, at),
        "delete_fragment" => delete_fragment(session, args, at),
        "add_state_change" => add_state_change(session, args, at),
        "edit_state_change" => edit_state_change(session, args, at),
        "delete_state_change" => delete_state_change(session, args, at),
        "add_time_constraint" => add_time_constraint(session, args, at),
        "delete_time_constraint" => delete_time_constraint(session, args, at),
        "set_timeline" => set_timeline(session, args, at),
        "add_region" => add_region(session, args, at),
        _ => return None,
    };
    Some(ran)
}

/// `commit`: `{ changed: false }` for a change that changes nothing, else what `answer` says.
fn commit(
    session: &mut Session,
    change: &Value,
    at: &str,
    answer: impl FnOnce(&mut Session) -> Answered,
) -> Answered {
    if session.commit(change, at)? {
        answer(session)
    } else {
        Ok(json!({ "changed": false }))
    }
}

fn changed(_: &mut Session) -> Answered {
    Ok(json!({ "changed": true }))
}

/// Whether a change answered that it changed nothing (`result.changed === false`).
fn unchanged(answer: &Value) -> bool {
    answer.get("changed") == Some(&Value::Bool(false))
}

/// The number a schema gave.
fn number(args: &Map<String, Value>, key: &str) -> Option<f64> {
    args.get(key).and_then(Value::as_f64)
}

/// `stepNumber`: `z.number().int().min(1).max(10_000)`.
fn step_number() -> Schema {
    Schema::Num {
        int: true,
        min: Some(1.0),
        max: Some(10_000.0),
    }
}

/// `stepText`: `z.string().trim().min(1).max(1_000)`.
fn step_text() -> Schema {
    Schema::text(Some(1.0), 1_000.0)
}

/// `short`: `z.string().trim().max(200)`.
fn short() -> Schema {
    Schema::text(None, 200.0)
}

/// `time`: a time on a timing diagram's axis, `z.number().min(0).max(1_000_000_000)`.
fn time() -> Schema {
    Schema::Num {
        int: false,
        min: Some(0.0),
        max: Some(1_000_000_000.0),
    }
}

/// `name`: `z.string().trim().min(1).max(200)`.
fn name() -> Schema {
    Schema::text(Some(1.0), 200.0)
}

/// The item of a list of the model as JSON, by its id (`list.find((item) => item.id === id)`).
fn by_id<'v>(list: &'v [Value], id: &str) -> Option<&'v Value> {
    list.iter()
        .find(|item| item.get("id").and_then(Value::as_str) == Some(id))
}

// Flows (J13).

/// `flowOpen`: the flow of the open view.
fn flow_open(view: &View) -> Result<&[FlowStep], Fault> {
    match &view.flow {
        Some(flow) => Ok(&flow.steps),
        None => refused(OPEN_FLOW),
    }
}

/// `step`: a step of the open flow by its id.
fn step<'v>(view: &'v View, id: &str) -> Result<&'v FlowStep, Fault> {
    flow_open(view)?
        .iter()
        .find(|s| s.id == id)
        .ok_or_else(|| Fault::Refused(format!("Unknown step on this flow: {id}.")))
}

/// `stepNow`: a step as it is after a change, by its id.
fn step_now(session: &mut Session, id: &str) -> Answered {
    let now = session.opened()?;
    Ok(steps_of(&now.workspace, now.view())
        .into_iter()
        .find(|s| s.get("id").and_then(Value::as_str) == Some(id))
        .unwrap_or_else(|| json!({})))
}

/// The view a flow or an interaction of a box is added beside: the open one, or the first view
/// inside the box (`inside-…` where it has none yet).
fn view_from(ws: &Workspace, opened: &str, inside: Option<&str>) -> Result<String, Fault> {
    Ok(match inside {
        None => opened.to_string(),
        Some(inside) => {
            box_of(ws, inside)?;
            crate::opened::find_view_inside(ws, inside)
                .map_or_else(|| format!("inside-{inside}"), |v| v.id.clone())
        }
    })
}

/// A view made and opened (`viewSummary(views.at(-1))`, then `navigate` where the session still
/// shows the view it was asked on).
fn made_and_opened(session: &mut Session, change: &Value, at: &str, asked_on: &str) -> Answered {
    let made = commit(session, change, at, |session| {
        summary_of(session, |w| w.views.last().map(|v| &**v))
    })?;
    navigate_to(session, &made, asked_on)?;
    Ok(made)
}

fn create_flow(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("name", name()), ("inside_box_id", id().optional())]);
    let args = parse_args("create_flow", &schema, args)?;
    let opened = session.opened()?;
    let from = view_from(
        &opened.workspace,
        &opened.view_id,
        text(&args, "inside_box_id"),
    )?;
    let change = json!({ "type": "flowAdded", "view": from, "name": args["name"] });
    made_and_opened(session, &change, at, &opened.view_id)
}

fn add_flow_step(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("relationship_id", id()),
        ("text", step_text()),
        ("technology", short().optional()),
        ("reverse", Schema::Bool.optional()),
        ("position", step_number().optional()),
    ]);
    let args = parse_args("add_flow_step", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let before: HashSet<String> = flow_open(view)?.iter().map(|s| s.id.clone()).collect();
    let connection = text(&args, "relationship_id").unwrap_or_default();
    let line = relationship(ws, connection)?;
    // `flowSteppable`: on a flow inside a box neither end may be that box or what it stands in.
    let shows = |id: &str| box_of(ws, id).is_ok() && crate::opened::can_show(ws, view, id);
    if !(shows(&line.from) && shows(&line.to)) {
        return refused(
            "That relationship cannot be a step here: on a flow inside a box, neither end may be that box or a box around it.",
        );
    }
    let change = event(vec![
        ("type", Some(json!("flowStepAdded"))),
        ("view", Some(json!(view.id))),
        ("connection", Some(json!(connection))),
        ("text", args.get("text").cloned()),
        (
            "technology",
            text(&args, "technology")
                .filter(|t| !t.is_empty())
                .map(|t| json!(t)),
        ),
        (
            "reverse",
            (args.get("reverse") == Some(&Value::Bool(true))).then(|| json!(true)),
        ),
        (
            "position",
            number(&args, "position").map(|p| json!(p - 1.0)),
        ),
    ]);
    commit(session, &change, at, |session| {
        let now = session.opened()?;
        Ok(steps_of(&now.workspace, now.view())
            .into_iter()
            .find(|s| {
                s.get("id")
                    .and_then(Value::as_str)
                    .is_some_and(|id| !before.contains(id))
            })
            .unwrap_or_else(|| json!({})))
    })
}

fn edit_flow_step(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("step_id", id()),
        ("text", step_text().optional()),
        ("technology", short().optional()),
        ("reverse", Schema::Bool.optional()),
    ]);
    let args = parse_args("edit_flow_step", &schema, args)?;
    let opened = session.opened()?;
    let view = opened.view();
    let id = text(&args, "step_id").unwrap_or_default().to_string();
    let old = step(view, &id)?;
    let change = event(vec![
        ("type", Some(json!("flowStepEdited"))),
        ("view", Some(json!(view.id))),
        ("step", Some(json!(id))),
        (
            "text",
            Some(args.get("text").cloned().unwrap_or_else(|| json!(old.text))),
        ),
        ("technology", args.get("technology").cloned()),
        ("reverse", args.get("reverse").cloned()),
    ]);
    commit(session, &change, at, |session| step_now(session, &id))
}

fn move_or_delete_step(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    at: &str,
) -> Answered {
    let mut fields = vec![("step_id", id())];
    if tool == "move_flow_step" {
        fields.push(("position", step_number()));
    }
    let args = parse_args(tool, &object(fields), args)?;
    let opened = session.opened()?;
    let view = opened.view();
    let id = text(&args, "step_id").unwrap_or_default().to_string();
    step(view, &id)?;
    if tool == "delete_flow_step" {
        let change = json!({ "type": "flowStepRemoved", "view": view.id, "step": id });
        return commit(session, &change, at, changed);
    }
    let position = number(&args, "position").unwrap_or_default() - 1.0;
    let change =
        json!({ "type": "flowStepMoved", "view": view.id, "step": id, "position": position });
    commit(session, &change, at, |session| step_now(session, &id))
}

fn set_flow_style(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("style", Schema::Enum(FLOW_STYLES))]);
    let args = parse_args("set_flow_style", &schema, args)?;
    let opened = session.opened()?;
    let view = opened.view();
    flow_open(view)?;
    let change = json!({ "type": "flowStyleSet", "view": view.id, "style": args["style"] });
    session.commit(&change, at)?;
    let now = session.opened()?;
    Ok(json!({ "view": view_summary(&now.workspace, now.view())? }))
}

// Sequence diagrams (J107) and their combined fragments.

/// `interactionOpen`: the interaction the open view shows.
fn interaction_open<'w>(ws: &'w Workspace, view: &View) -> Result<&'w Value, Fault> {
    let found = match &view.interaction {
        Some(id) => crate::interactions::interaction_of(ws, id),
        None => None,
    };
    let Some(found) = found else {
        return refused(OPEN_SEQUENCE);
    };
    crate::interactions::shaped(found)?;
    Ok(found)
}

/// The ids of a list of the model as JSON.
fn ids_of<'v>(items: impl IntoIterator<Item = &'v Map<String, Value>>) -> HashSet<Value> {
    items
        .into_iter()
        .map(|item| item.get("id").cloned().unwrap_or(Value::Null))
        .collect()
}

/// `message`: a message of the open interaction by its id.
fn message<'w>(interaction: &'w Value, id: &str) -> Result<&'w Map<String, Value>, Fault> {
    messages(crate::interactions::fragments_of(interaction))
        .into_iter()
        .find(|m| m.get("id").and_then(Value::as_str) == Some(id))
        .ok_or_else(|| Fault::Refused(format!("Unknown message on this sequence diagram: {id}.")))
}

/// `fragment`: a combined fragment of the open interaction by its id.
fn fragment<'w>(interaction: &'w Value, id: &str) -> Result<&'w Map<String, Value>, Fault> {
    combined(crate::interactions::fragments_of(interaction))
        .into_iter()
        .find(|f| f.get("id").and_then(Value::as_str) == Some(id))
        .ok_or_else(|| Fault::Refused(format!("Unknown fragment on this sequence diagram: {id}.")))
}

/// Whether a box is a lifeline of an interaction.
fn is_lifeline(interaction: &Value, object: &str) -> bool {
    lifelines_of(interaction)
        .iter()
        .any(|l| lifeline_object(l) == Some(object))
}

/// What `interactionOf(editor.view())` says after a change: of its `key` (messages, fragments),
/// the first that `pick` takes, else `{}`.
fn said_now(session: &mut Session, key: &str, pick: impl Fn(&Value) -> bool) -> Answered {
    let now = session.opened()?;
    let read = interaction_of(&now.workspace, now.view())?;
    Ok(read
        .as_ref()
        .and_then(|i| i.get(key))
        .and_then(Value::as_array)
        .and_then(|list| list.iter().find(|item| pick(item)))
        .cloned()
        .unwrap_or_else(|| json!({})))
}

fn has_id(item: &Value, id: &str) -> bool {
    item.get("id").and_then(Value::as_str) == Some(id)
}

/// `generalizationChain`: a box and those it specializes by Generalization, however far up,
/// nearest first, each once.
fn generalization_chain<'w>(ws: &'w Workspace, id: &str) -> Vec<&'w crate::model::ModelObject> {
    let mut seen = HashSet::new();
    let mut chain = Vec::new();
    let mut level = vec![id.to_string()];
    while !level.is_empty() {
        let mut next = Vec::new();
        for at in level {
            if !seen.insert(at.clone()) {
                continue;
            }
            if let Some(found) = crate::boxes::object(ws, &at) {
                chain.push(found);
            }
            next.extend(
                ws.model
                    .connections
                    .iter()
                    .filter(|c| {
                        c.from == at
                            && c.uml.as_ref().and_then(|u| u.get("metaclass"))
                                == Some(&json!("Generalization"))
                    })
                    .map(|c| c.to.clone()),
            );
        }
        level = next;
    }
    chain
}

/// `callableOperations`: the operations a message to a box may call, by name: an object's those
/// of its class, any other box's its own, each with those of what it specializes, each name once.
pub(super) fn callable_operations(ws: &Workspace, id: &str) -> Result<Vec<String>, Fault> {
    let Some(uml) = crate::boxes::object(ws, id).and_then(|o| o.uml.as_ref()) else {
        return Ok(Vec::new());
    };
    let metaclass = uml.get("metaclass").and_then(Value::as_str);
    let holder = if metaclass != Some("InstanceSpecification") {
        crate::boxes::object(ws, id)
    } else {
        match uml.get("classifier") {
            None => None,
            Some(name) => ws.model.objects.iter().map(|o| &**o).find(|o| {
                name.as_str() == Some(o.name.as_str())
                    && o.uml
                        .as_ref()
                        .and_then(|u| u.get("metaclass"))
                        .and_then(Value::as_str)
                        .is_some_and(|m| crate::scene::key::UML_CLASSIFIERS.contains(&m))
            }),
        }
    };
    let Some(holder) = holder else {
        return Ok(Vec::new());
    };
    let mut names: Vec<String> = Vec::new();
    for one in generalization_chain(ws, &holder.id) {
        let operations = match one.uml.as_ref().and_then(|u| u.get("operations")) {
            None | Some(Value::Null) => continue,
            Some(Value::Array(list)) => list,
            Some(_) => return Err(Fault::Unported("operations that are no list".into())),
        };
        for operation in operations {
            let Some(Value::String(name)) = operation.get("name") else {
                return Err(Fault::Unported("an operation whose name is no text".into()));
            };
            if !names.contains(name) {
                names.push(name.clone());
            }
        }
    }
    Ok(names)
}

/// `operationOf`: an operation a message names, one its receiver offers.
fn operation_of(ws: &Workspace, receiver: &str, operation: Option<&str>) -> Result<(), Fault> {
    let Some(operation) = operation else {
        return Ok(());
    };
    box_of(ws, receiver)?;
    let known = callable_operations(ws, receiver)?;
    if known.iter().any(|k| k == operation) {
        return Ok(());
    }
    let offered = if known.is_empty() {
        ": give it a UML class with operations first (edit_box uml)".to_string()
    } else {
        format!(": its operations are {}", known.join(", "))
    };
    refused(format!(
        "Box {receiver} has no operation {operation}{offered}."
    ))
}

fn create_interaction(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("name", name()),
        ("inside_box_id", id().optional()),
        ("lifeline_box_ids", ids().optional()),
        ("notation", Schema::Enum(SEQUENCE_NOTATIONS).optional()),
    ]);
    let args = parse_args("create_interaction", &schema, args)?;
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let inside = text(&args, "inside_box_id");
    if let Some(inside) = inside {
        box_of(ws, inside)?;
    }
    for one in texts(&args, "lifeline_box_ids") {
        box_of(ws, &one)?;
    }
    let from = view_from(ws, &opened.view_id, inside)?;
    let change = event(vec![
        ("type", Some(json!("interactionAdded"))),
        ("view", Some(json!(from))),
        ("name", args.get("name").cloned()),
        ("lifelines", args.get("lifeline_box_ids").cloned()),
        (
            "notation",
            args.get("notation")
                .filter(|n| n.as_str() != Some("umlSequence"))
                .cloned(),
        ),
    ]);
    made_and_opened(session, &change, at, &opened.view_id)
}

fn add_message(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = Schema::Object {
        fields: vec![
            ("from", id()),
            ("to", id()),
            ("kind", Schema::Enum(MESSAGE_KINDS)),
            ("text", step_text()),
            ("operation", super::typed::uml_text().optional()),
            ("relationship_id", id().optional()),
            ("position", step_number().optional()),
            ("fragment_id", id().optional()),
            ("operand", step_number().optional()),
            ("at", time().optional()),
        ],
        refines: vec![(
            |a| a.get("operand").is_none() || a.get("fragment_id").is_some(),
            "Supply operand with fragment_id.",
        )],
    };
    let args = parse_args("add_message", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let interaction = interaction_open(ws, view)?;
    let before = ids_of(messages(crate::interactions::fragments_of(interaction)));
    let (from, to) = (
        text(&args, "from").unwrap_or_default(),
        text(&args, "to").unwrap_or_default(),
    );
    box_of(ws, from)?;
    box_of(ws, to)?;
    operation_of(ws, to, text(&args, "operation"))?;
    let along = text(&args, "relationship_id");
    if let Some(along) = along {
        relationship(ws, along)?;
    }
    let into = text(&args, "fragment_id");
    let operand = number(&args, "operand").unwrap_or(1.0) - 1.0;
    if let Some(into) = into {
        let found = fragment(interaction, into)?;
        let operands = operands_of(found);
        if operands.get(operand as usize).is_none() {
            return refused(format!("Fragment {into} has {} operands.", operands.len()));
        }
    }
    let change = event(vec![
        ("type", Some(json!("messageAdded"))),
        ("view", Some(json!(view.id))),
        ("kind", args.get("kind").cloned()),
        ("from", Some(json!(from))),
        ("to", Some(json!(to))),
        ("text", args.get("text").cloned()),
        (
            "operation",
            text(&args, "operation")
                .filter(|o| !o.is_empty())
                .map(|o| json!(o)),
        ),
        ("connection", along.map(|a| json!(a))),
        (
            "position",
            number(&args, "position").map(|p| json!(p - 1.0)),
        ),
        ("fragment", into.map(|i| json!(i))),
        ("operand", into.map(|_| json!(operand))),
        ("at", args.get("at").cloned()),
    ]);
    let answer = commit(session, &change, at, |session| {
        said_now(session, "messages", |m| {
            !before.contains(m.get("id").unwrap_or(&Value::Null))
        })
    })?;
    if unchanged(&answer) {
        return refused(
            "That message cannot stand here: both its boxes must be able to stand on this sequence diagram.",
        );
    }
    Ok(answer)
}

fn edit_message(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("message_id", id()),
        ("kind", Schema::Enum(MESSAGE_KINDS).optional()),
        ("from", id().optional()),
        ("to", id().optional()),
        ("text", step_text().optional()),
        ("operation", short().optional()),
        ("relationship_id", Schema::text(None, 500.0).optional()),
        ("at", time().optional()),
    ]);
    let args = parse_args("edit_message", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let id = text(&args, "message_id").unwrap_or_default().to_string();
    let interaction = interaction_open(ws, view)?;
    let old = message(interaction, &id)?;
    let (from, to) = (text(&args, "from"), text(&args, "to"));
    for end in [from, to].into_iter().flatten() {
        box_of(ws, end)?;
    }
    let operation = text(&args, "operation").filter(|o| !o.is_empty());
    if operation.is_some() {
        let receiver = match to {
            Some(to) => to,
            None => match old.get("to") {
                Some(Value::String(to)) => to.as_str(),
                _ => {
                    return Err(Fault::Unported(
                        "a message whose receiver is no text".into(),
                    ));
                }
            },
        };
        operation_of(ws, receiver, operation)?;
    }
    if let Some(along) = text(&args, "relationship_id").filter(|a| !a.is_empty()) {
        relationship(ws, along)?;
    }
    for end in [from, to].into_iter().flatten() {
        if !is_lifeline(interaction, end) {
            return refused(format!(
                "Box {end} is no lifeline here: add_message with it, or place_box, makes it one."
            ));
        }
    }
    let change = event(vec![
        ("type", Some(json!("messageEdited"))),
        ("view", Some(json!(view.id))),
        ("message", Some(json!(id))),
        ("kind", args.get("kind").cloned()),
        ("from", args.get("from").cloned()),
        ("to", args.get("to").cloned()),
        ("text", args.get("text").cloned()),
        ("operation", args.get("operation").cloned()),
        ("connection", args.get("relationship_id").cloned()),
        ("at", args.get("at").cloned()),
    ]);
    commit(session, &change, at, |session| {
        said_now(session, "messages", |m| has_id(m, &id))
    })
}

fn move_or_delete_message(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    at: &str,
) -> Answered {
    let mut fields = vec![("message_id", id())];
    if tool == "move_message" {
        fields.push(("position", step_number()));
    }
    let args = parse_args(tool, &object(fields), args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let id = text(&args, "message_id").unwrap_or_default().to_string();
    message(interaction_open(ws, view)?, &id)?;
    if tool == "delete_message" {
        let change = json!({ "type": "messageRemoved", "view": view.id, "message": id });
        return commit(session, &change, at, changed);
    }
    let position = number(&args, "position").unwrap_or_default() - 1.0;
    let change =
        json!({ "type": "messageMoved", "view": view.id, "message": id, "position": position });
    commit(session, &change, at, |session| {
        said_now(session, "messages", |m| has_id(m, &id))
    })
}

fn add_fragment(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let operand = object(vec![
        ("guard", short().optional()),
        (
            "message_ids",
            Schema::Array {
                item: Box::new(id()),
                min: None,
                max: Some(1_000.0),
                refines: Vec::new(),
            },
        ),
    ]);
    let schema = Schema::Object {
        fields: vec![
            ("operator", Schema::Enum(INTERACTION_OPERATORS)),
            (
                "operands",
                Schema::Default(
                    Box::new(Schema::Array {
                        item: Box::new(operand),
                        min: None,
                        max: Some(50.0),
                        refines: Vec::new(),
                    }),
                    json!([]),
                ),
            ),
            ("text", short().optional()),
            ("covers", ids().optional()),
            ("interaction_id", super::typed::interaction().optional()),
        ],
        refines: vec![
            (
                |a| {
                    let none = a["operands"].as_array().is_none_or(Vec::is_empty);
                    (a["operator"] == "ref") == none
                },
                "A ref has text and no operands; every other operator has operands.",
            ),
            (
                |a| a["operator"] != "ref" || a.get("text").is_some_and(|t| t != ""),
                "A ref names the interaction it refers to in text.",
            ),
        ],
    };
    let args = parse_args("add_fragment", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let interaction = interaction_open(ws, view)?;
    let refers_to = text(&args, "interaction_id");
    if let Some(refers_to) = refers_to {
        known_interaction(ws, refers_to)?;
    }
    let before = ids_of(combined(crate::interactions::fragments_of(interaction)));
    let operands = args["operands"].as_array().cloned().unwrap_or_default();
    let named: Vec<String> = operands
        .iter()
        .flat_map(|operand| {
            operand["message_ids"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|m| m.as_str().map(str::to_string))
        })
        .collect();
    for one in &named {
        message(interaction, one)?;
    }
    for object in texts(&args, "covers") {
        if !is_lifeline(interaction, &object) {
            return refused(format!("Box {object} is no lifeline here."));
        }
    }
    if named.iter().collect::<HashSet<_>>().len() != named.len() {
        return refused("Name each message in one operand only.");
    }
    let operands: Vec<Value> = operands
        .iter()
        .map(|operand| {
            event(vec![
                (
                    "guard",
                    operand
                        .get("guard")
                        .filter(|g| g.as_str().is_some_and(|g| !g.is_empty()))
                        .cloned(),
                ),
                ("messages", operand.get("message_ids").cloned()),
            ])
        })
        .collect();
    let change = event(vec![
        ("type", Some(json!("fragmentAdded"))),
        ("view", Some(json!(view.id))),
        ("operator", args.get("operator").cloned()),
        ("operands", Some(json!(operands))),
        (
            "text",
            text(&args, "text")
                .filter(|t| !t.is_empty())
                .map(|t| json!(t)),
        ),
        ("covers", args.get("covers").cloned()),
        ("interaction", refers_to.map(|r| json!(r))),
    ]);
    let answer = commit(session, &change, at, |session| {
        said_now(session, "fragments", |f| {
            !before.contains(f.get("id").unwrap_or(&Value::Null))
        })
    })?;
    if unchanged(&answer) {
        return refused(
            "That fragment cannot be added: an operator other than ref needs operands, a ref a text.",
        );
    }
    Ok(answer)
}

fn edit_fragment(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("fragment_id", id()),
        ("operator", Schema::Enum(INTERACTION_OPERATORS).optional()),
        (
            "guards",
            Schema::Array {
                item: Box::new(short()),
                min: None,
                max: Some(50.0),
                refines: Vec::new(),
            }
            .optional(),
        ),
        ("text", short().optional()),
        ("covers", ids().optional()),
        (
            "interaction_id",
            Schema::Union(vec![super::typed::interaction(), Schema::Literal("")]).optional(),
        ),
    ]);
    let args = parse_args("edit_fragment", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let id = text(&args, "fragment_id").unwrap_or_default().to_string();
    let old = fragment(interaction_open(ws, view)?, &id)?;
    let refers_to = text(&args, "interaction_id");
    if let Some(refers_to) = refers_to.filter(|r| !r.is_empty()) {
        known_interaction(ws, refers_to)?;
    }
    let was_ref = old.get("operator").and_then(Value::as_str) == Some("ref");
    if refers_to.is_some() && !was_ref {
        return refused("Only a ref names an interaction.");
    }
    if let Some(operator) = text(&args, "operator")
        && (operator == "ref") != was_ref
    {
        return refused(
            "A ref stays a ref, and nothing else becomes one: delete_fragment and add_fragment instead.",
        );
    }
    let operands = operands_of(old).len();
    if let Some(guards) = args.get("guards").and_then(Value::as_array)
        && guards.len() != operands
    {
        return refused(format!(
            "Give a guard for each of its {operands} operands, in order."
        ));
    }
    let change = event(vec![
        ("type", Some(json!("fragmentEdited"))),
        ("view", Some(json!(view.id))),
        ("fragment", Some(json!(id))),
        ("operator", args.get("operator").cloned()),
        ("guards", args.get("guards").cloned()),
        ("text", args.get("text").cloned()),
        ("covers", args.get("covers").cloned()),
        ("interaction", refers_to.map(|r| json!(r))),
    ]);
    commit(session, &change, at, |session| {
        said_now(session, "fragments", |f| has_id(f, &id))
    })
}

fn delete_fragment(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args(
        "delete_fragment",
        &object(vec![("fragment_id", id())]),
        args,
    )?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let id = text(&args, "fragment_id").unwrap_or_default();
    fragment(interaction_open(ws, view)?, id)?;
    let change = json!({ "type": "fragmentRemoved", "view": view.id, "fragment": id });
    commit(session, &change, at, changed)
}

// Timing diagrams (J115): on any view of the interaction.

/// `lifelineOpen`: a box that is a lifeline of the open interaction.
fn lifeline_open(ws: &Workspace, view: &View, object: &str) -> Result<(), Fault> {
    box_of(ws, object)?;
    if !is_lifeline(interaction_open(ws, view)?, object) {
        return refused(format!(
            "Box {object} is no lifeline here: add_message with it, or place_box, makes it one."
        ));
    }
    Ok(())
}

/// A list of the open interaction (`stateChanges`, `timeConstraints`): none where it has none.
fn listed<'w>(interaction: &'w Value, key: &str) -> Result<&'w [Value], Fault> {
    match interaction.get(key) {
        None | Some(Value::Null) => Ok(&[]),
        Some(Value::Array(list)) => Ok(list),
        Some(_) => Err(Fault::Unported(format!("{key} that are no list"))),
    }
}

/// `stateChangeSaid`, `constraintSaid`: as an agent reads them.
fn said_as(item: &Value, keys: &[(&str, &str)]) -> Value {
    let mut out = Map::new();
    for (key, as_key) in keys {
        if let Some(v) = item.get(*key) {
            out.insert((*as_key).to_string(), v.clone());
        }
    }
    Value::Object(out)
}

const STATE_CHANGE: &[(&str, &str)] = &[
    ("id", "id"),
    ("lifeline", "lifeline_id"),
    ("at", "at"),
    ("state", "state"),
];
const CONSTRAINT: &[(&str, &str)] = &[
    ("id", "id"),
    ("lifeline", "lifeline_id"),
    ("from", "from"),
    ("to", "to"),
    ("text", "text"),
];

/// The state change of a lifeline at a time.
fn change_at<'w>(changes: &'w [Value], lifeline: &str, at: f64) -> Option<&'w Value> {
    changes.iter().find(|c| {
        c.get("lifeline").and_then(Value::as_str) == Some(lifeline)
            && c.get("at").and_then(Value::as_f64) == Some(at)
    })
}

/// `interactionOfView(editor.workspace(), viewId)` after a change: its list `key`, said by `keys`,
/// the first that `pick` takes; `{}` where none.
fn listed_now(
    session: &mut Session,
    view: &str,
    key: &str,
    keys: &[(&str, &str)],
    pick: impl Fn(&Value) -> bool,
) -> Answered {
    let now = session.opened()?;
    let found = crate::boxes::find_view(&now.workspace, view)
        .and_then(|v| v.interaction.as_deref())
        .and_then(|id| crate::interactions::interaction_of(&now.workspace, id));
    let Some(interaction) = found else {
        return Ok(json!({}));
    };
    Ok(listed(interaction, key)?
        .iter()
        .find(|item| pick(item))
        .map_or_else(|| json!({}), |item| said_as(item, keys)))
}

fn add_state_change(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("lifeline_id", id()),
        ("at", time()),
        ("state", name()),
    ]);
    let args = parse_args("add_state_change", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let lifeline = text(&args, "lifeline_id").unwrap_or_default().to_string();
    lifeline_open(ws, view, &lifeline)?;
    let when = number(&args, "at").unwrap_or_default();
    let change = json!({ "type": "stateChangeAdded", "view": view.id, "lifeline": lifeline, "at": args["at"], "state": args["state"] });
    let answer = commit(session, &change, at, |session| {
        listed_now(session, &view.id, "stateChanges", STATE_CHANGE, |c| {
            change_at(std::slice::from_ref(c), &lifeline, when).is_some()
        })
    })?;
    // Asked again where it changed nothing: one of that lifeline at that time is there already.
    if !unchanged(&answer) {
        return Ok(answer);
    }
    match change_at(
        listed(interaction_open(ws, view)?, "stateChanges")?,
        &lifeline,
        when,
    ) {
        Some(there) => Ok(said_as(there, STATE_CHANGE)),
        None => refused("That state change cannot be added: give a state and a time of 0 or more."),
    }
}

/// `stateChange`: a state change of the open interaction by its id.
fn state_change<'w>(interaction: &'w Value, id: &str) -> Result<&'w Value, Fault> {
    by_id(listed(interaction, "stateChanges")?, id).ok_or_else(|| {
        Fault::Refused(format!(
            "Unknown state change here: {id}. read_diagram lists the state_changes."
        ))
    })
}

fn edit_state_change(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("state_change_id", id()),
        ("at", time().optional()),
        ("state", name().optional()),
    ]);
    let args = parse_args("edit_state_change", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let id = text(&args, "state_change_id")
        .unwrap_or_default()
        .to_string();
    let interaction = interaction_open(ws, view)?;
    let old = state_change(interaction, &id)?;
    if let Some(when) = number(&args, "at")
        && old.get("at").and_then(Value::as_f64) != Some(when)
    {
        let Some(Value::String(lifeline)) = old.get("lifeline") else {
            return Err(Fault::Unported(
                "a state change whose lifeline is no text".into(),
            ));
        };
        if change_at(listed(interaction, "stateChanges")?, lifeline, when).is_some() {
            return refused(format!(
                "Box {lifeline} already changes its state at {}: edit or delete that state change.",
                crate::js::number_string(when)
            ));
        }
    }
    let change = event(vec![
        ("type", Some(json!("stateChangeEdited"))),
        ("view", Some(json!(view.id))),
        ("change", Some(json!(id))),
        ("at", args.get("at").cloned()),
        ("state", args.get("state").cloned()),
    ]);
    let answer = commit(session, &change, at, |session| {
        listed_now(session, &view.id, "stateChanges", STATE_CHANGE, |c| {
            has_id(c, &id)
        })
    })?;
    Ok(if unchanged(&answer) {
        said_as(old, STATE_CHANGE)
    } else {
        answer
    })
}

fn delete_state_change(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("state_change_id", id())]);
    let args = parse_args("delete_state_change", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let id = text(&args, "state_change_id").unwrap_or_default();
    state_change(interaction_open(ws, view)?, id)?;
    let change = json!({ "type": "stateChangeRemoved", "view": view.id, "change": id });
    commit(session, &change, at, changed)
}

fn add_time_constraint(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = Schema::Object {
        fields: vec![
            ("lifeline_id", id()),
            ("from", time()),
            ("to", time().optional()),
            ("text", name()),
        ],
        refines: vec![(
            |a| match (a.get("to"), a.get("from")) {
                (None, _) => true,
                (Some(to), from) => {
                    to.as_f64().unwrap_or(f64::NAN)
                        >= from.and_then(Value::as_f64).unwrap_or(f64::NAN)
                }
            },
            "to is not before from.",
        )],
    };
    let args = parse_args("add_time_constraint", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let lifeline = text(&args, "lifeline_id").unwrap_or_default();
    lifeline_open(ws, view, lifeline)?;
    let before: HashSet<Value> = listed(interaction_open(ws, view)?, "timeConstraints")?
        .iter()
        .map(|c| c.get("id").cloned().unwrap_or(Value::Null))
        .collect();
    let change = event(vec![
        ("type", Some(json!("timeConstraintAdded"))),
        ("view", Some(json!(view.id))),
        ("lifeline", Some(json!(lifeline))),
        ("from", args.get("from").cloned()),
        ("to", args.get("to").cloned()),
        ("text", args.get("text").cloned()),
    ]);
    let answer = commit(session, &change, at, |session| {
        listed_now(session, &view.id, "timeConstraints", CONSTRAINT, |c| {
            !before.contains(c.get("id").unwrap_or(&Value::Null))
        })
    })?;
    if unchanged(&answer) {
        return refused(
            "That constraint cannot be added: give a text, and a to that is not before from.",
        );
    }
    Ok(answer)
}

fn delete_time_constraint(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("constraint_id", id())]);
    let args = parse_args("delete_time_constraint", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let id = text(&args, "constraint_id").unwrap_or_default();
    if by_id(listed(interaction_open(ws, view)?, "timeConstraints")?, id).is_none() {
        return refused(format!(
            "Unknown constraint here: {id}. read_diagram lists the time_constraints."
        ));
    }
    let change = json!({ "type": "timeConstraintRemoved", "view": view.id, "constraint": id });
    commit(session, &change, at, changed)
}

fn set_timeline(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("lifeline_id", id()),
        ("style", Schema::Enum(TIMELINE_STYLES)),
    ]);
    let args = parse_args("set_timeline", &schema, args)?;
    let opened = session.opened()?;
    let (ws, view) = (&opened.workspace, opened.view());
    let lifeline = text(&args, "lifeline_id").unwrap_or_default();
    lifeline_open(ws, view, lifeline)?;
    let change = json!({ "type": "timelineStyled", "view": view.id, "lifeline": lifeline, "style": args["style"] });
    session.commit(&change, at)?;
    Ok(json!({ "lifeline_id": lifeline, "style": args["style"] }))
}

// A state's regions (J105).

fn add_region(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("box_id", id()),
        ("name", name().optional()),
        ("box_ids", ids()),
    ]);
    let args = parse_args("add_region", &schema, args)?;
    let opened: Opened = session.opened()?;
    let ws = &opened.workspace;
    let id = text(&args, "box_id").unwrap_or_default().to_string();
    box_of(ws, &id)?;
    let objects = texts(&args, "box_ids");
    let own = |object: &str| {
        crate::boxes::object(ws, object).and_then(|o| o.parent.as_deref()) == Some(id.as_str())
    };
    let inside = match crate::opened::find_view_inside(ws, &id) {
        Some(inside)
            if objects.iter().all(|o| own(o))
                && crate::frames::groupable(ws, inside, &objects)?.len() == objects.len() =>
        {
            inside
        }
        _ => {
            return refused(
                "A region holds states inside the box, on the view inside it: add them there first (open_view with inside_box_id).",
            );
        }
    };
    let name = match text(&args, "name") {
        Some(name) => name.to_string(),
        None => format!("Region {}", inside.groups().len() + 1),
    };
    let change =
        json!({ "type": "cardsGrouped", "view": inside.id, "objects": objects, "name": name });
    commit(session, &change, at, |session| {
        let now = session.opened()?;
        Ok(crate::opened::find_view_inside(&now.workspace, &id)
            .and_then(|v| v.groups.as_ref())
            .and_then(|groups| groups.iter().find(|g| g.name == name))
            .map_or_else(|| json!({}), value))
    })
}
