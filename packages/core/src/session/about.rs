//! The tools about a diagram rather than of its boxes and lines (slice 3a of #119), as apps/web's
//! `runAgentTool` (lib/agentEditor.ts) runs them on a `sessionEditor`: comments, architecture
//! decisions, a profile's stereotypes, an OCL constraint taken away, and the model read as a graph,
//! a dependency matrix and a grid of requirements. Each checks what it is given in the reference's
//! words, makes the change the reference makes, and answers in the reference's words.
//!
//! What only the client has is the client's to give: the fresh ids of a comment
//! (`crypto.randomUUID()`) and the day of a decision (`dayOf(new Date())`, the client's own date).

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use super::diagram::{applied_at, specializes, stereotype_for};
use super::read::{Stereotype, profiles_of};
use super::schema::{Schema, id, object, parse_args, position};
use super::{Answered, Fault, Opened, Session, refused};
use crate::boxes::{card_size, is_placed};
use crate::model::{Decision, ModelObject, Workspace};
use crate::text::Measure;
use crate::uml_data::js_object;

/// What the client gives a tool besides its arguments: the moment, the day and fresh ids.
pub(crate) struct Given<'a> {
    pub at: &'a str,
    pub day: &'a str,
    pub ids: &'a [String],
}

impl Given<'_> {
    /// The `n`th fresh id, in the order the reference asks for them.
    fn fresh(&self, n: usize) -> Result<String, Fault> {
        self.ids
            .get(n)
            .cloned()
            .ok_or_else(|| Fault::Unported("a comment with no fresh id given".into()))
    }
}

/// The tools `run` runs, in the reference's order.
#[cfg(test)]
pub(crate) const TOOLS: [&str; 19] = [
    "read_model_graph",
    "read_dependency_matrix",
    "read_requirements",
    "read_comments",
    "add_comment",
    "reply_to_comment",
    "resolve_comment",
    "delete_comment",
    "list_decisions",
    "read_decision",
    "add_decision",
    "edit_decision",
    "link_decision",
    "unlink_decision",
    "supersede_decision",
    "delete_decision",
    "define_stereotype",
    "apply_stereotype",
    "delete_constraint",
];

/// Who the agent is in a comment (`AGENT` of agentEditor.ts).
const AGENT: &str = "Agent";
/// `MAX_COMMENT`, `MAX_DECISION_TEXT`.
const MAX_COMMENT: f64 = 4000.0;
const MAX_DECISION_TEXT: f64 = 20_000.0;
/// The hints `apply_stereotype` answers with (`PROFILE_HINTS`).
const PROFILE_HINTS: [&str; 3] = [
    "uml.stereotype-metaclass",
    "uml.tagged-value",
    "uml.profile-applied",
];

/// Runs a tool of slice 3a; `None` for one that is not of it.
pub(crate) fn run(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    given: &Given,
    measure: &Measure,
) -> Option<Answered> {
    let at = given.at;
    let ran = match tool {
        "read_model_graph" => model_graph(session, args),
        "read_dependency_matrix" => dependency_matrix(session, args),
        "read_requirements" => requirements(session, args),
        "read_comments" => read_comments(session, args),
        "add_comment" => add_comment(session, args, given),
        "reply_to_comment" => reply_to_comment(session, args, given),
        "resolve_comment" => resolve_comment(session, args, at),
        "delete_comment" => delete_comment(session, args, at),
        "list_decisions" => list_decisions(session, args),
        "read_decision" => read_decision(session, args),
        "add_decision" => add_decision(session, args, given),
        "edit_decision" => edit_decision(session, args, at),
        "link_decision" | "unlink_decision" => link_decision(session, tool, args, at),
        "supersede_decision" => supersede_decision(session, args, at),
        "delete_decision" => delete_decision(session, args, at),
        "define_stereotype" => define_stereotype(session, args, at),
        "apply_stereotype" => apply_stereotype(session, args, at, measure),
        "delete_constraint" => delete_constraint(session, args, at),
        _ => return None,
    };
    Some(ran)
}

/// A box of the model by its id (`box`).
fn box_of<'w>(ws: &'w Workspace, id: &str) -> Result<&'w ModelObject, Fault> {
    crate::boxes::object(ws, id).ok_or_else(|| Fault::Refused(format!("Unknown box: {id}.")))
}

/// An argument as text; the schema gave it as one.
fn text<'a>(args: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str)
}

/// The keys of an object with the values given, those left out (`undefined`) not written.
fn event(pairs: Vec<(&str, Option<Value>)>) -> Value {
    let mut out = Map::new();
    for (key, value) in pairs {
        if let Some(value) = value {
            out.insert(key.to_string(), value);
        }
    }
    Value::Object(out)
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

// The model's reads.

fn model_graph(session: &mut Session, args: Option<&Value>) -> Answered {
    parse_args("read_model_graph", &object(vec![]), args)?;
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let boxes: Vec<&ModelObject> = ws
        .model
        .objects
        .iter()
        .filter(|o| !crate::boxes::is_sticky_note(Some(o)))
        .collect();
    let known: HashSet<&str> = boxes.iter().map(|o| o.id.as_str()).collect();
    let filled = |s: &Option<String>| s.as_ref().filter(|s| !s.is_empty()).map(|s| json!(s));
    let parent_of = |o: &ModelObject| o.parent.clone().filter(|p| known.contains(p.as_str()));
    let nodes: Vec<Value> = boxes
        .iter()
        .map(|o| {
            event(vec![
                ("id", Some(json!(o.id))),
                ("name", Some(json!(o.name))),
                ("kind", Some(json!(o.kind))),
                ("technology", filled(&o.technology)),
                ("description", filled(&o.description)),
                ("external", (o.external == Some(true)).then(|| json!(true))),
                ("parent", parent_of(o).map(|p| json!(p))),
            ])
        })
        .collect();
    let mut edges: Vec<Value> = ws
        .model
        .connections
        .iter()
        .filter(|c| known.contains(c.from.as_str()) && known.contains(c.to.as_str()))
        .map(|c| {
            event(vec![
                ("type", Some(json!("connection"))),
                ("id", Some(json!(c.id))),
                ("from", Some(json!(c.from))),
                ("to", Some(json!(c.to))),
                ("label", filled(&c.label)),
                ("technology", filled(&c.technology)),
            ])
        })
        .collect();
    for o in &boxes {
        if let Some(parent) = parent_of(o) {
            edges.push(json!({ "type": "partOf", "from": o.id, "to": parent }));
        }
    }
    for node in &boxes {
        if !crate::boxes::is_deployment_node(Some(node)) {
            continue;
        }
        for o in &boxes {
            if crate::opened::deployed_in(ws, &node.id, &o.id) {
                edges.push(json!({ "type": "deployedIn", "from": o.id, "to": node.id }));
            }
        }
    }
    Ok(json!({ "nodes": nodes, "edges": edges }))
}

/// `boxesIn`: the boxes of a box (of the Overview: those in none), what is deployed in a node too.
fn boxes_in<'w>(ws: &'w Workspace, scope: Option<&str>) -> Vec<&'w ModelObject> {
    ws.model
        .objects
        .iter()
        .filter(|o| {
            !crate::boxes::is_sticky_note(Some(o))
                && (o.parent.as_deref() == scope
                    || scope.is_some_and(|s| crate::opened::deployed_in(ws, s, &o.id)))
        })
        .collect()
}

fn dependency_matrix(session: &mut Session, args: Option<&Value>) -> Answered {
    let schema = object(vec![("inside_box_id", id().optional())]);
    let args = parse_args("read_dependency_matrix", &schema, args)?;
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let scope = text(&args, "inside_box_id");
    let title = match scope {
        None => "Overview".to_string(),
        Some(scope) => box_of(ws, scope)?.name.clone(),
    };
    let boxes = boxes_in(ws, scope);
    let rows: HashSet<&str> = boxes.iter().map(|o| o.id.as_str()).collect();
    let deployments = crate::opened::Deployments::of(ws);
    let box_for = |end: &str| {
        super::edit::cards_for(ws, &deployments, end)
            .into_iter()
            .find(|o| rows.contains(o.id.as_str()))
            .map(|o| o.id.clone())
    };
    // The cells by `from to`, in the order they were first met.
    let mut cells: indexmap::IndexMap<(String, String), Vec<String>> = indexmap::IndexMap::new();
    for c in &ws.model.connections {
        let (Some(from), Some(to)) = (box_for(&c.from), box_for(&c.to)) else {
            continue;
        };
        if from == to {
            continue;
        }
        cells.entry((from, to)).or_default().push(c.id.clone());
    }
    let named = |o: &ModelObject| json!({ "box_id": o.id, "name": o.name });
    let columns: Vec<Value> = boxes.iter().map(|o| named(o)).collect();
    let rows: Vec<Value> = boxes
        .iter()
        .map(|from| {
            let counts: Vec<usize> = boxes
                .iter()
                .map(|to| {
                    cells
                        .get(&(from.id.clone(), to.id.clone()))
                        .map_or(0, Vec::len)
                })
                .collect();
            let relationships = js_object(
                cells
                    .iter()
                    .filter(|((f, _), _)| *f == from.id)
                    .map(|((_, to), ids)| (to.clone(), json!(ids))),
            );
            json!({
                "box_id": from.id,
                "name": from.name,
                "counts": counts,
                "relationships": relationships,
            })
        })
        .collect();
    Ok(json!({
        "scope": { "box_id": scope, "title": title },
        "columns": columns,
        "rows": rows,
    }))
}

/// `isSysmlRequirement`.
fn is_requirement(o: &ModelObject) -> bool {
    matches!(
        crate::sysml_data::metaclass(o.sysml.as_ref()),
        Some("RequirementDefinition" | "RequirementUsage")
    )
}

fn requirements(session: &mut Session, args: Option<&Value>) -> Answered {
    parse_args("read_requirements", &object(vec![]), args)?;
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let objects = &ws.model.objects;
    let by_id = |id: &str| objects.iter().find(|o| o.id == id);
    // The requirements by the requirement each is nested in, however far up.
    let mut children: indexmap::IndexMap<Option<String>, Vec<&ModelObject>> =
        indexmap::IndexMap::new();
    for o in objects.iter().filter(|o| is_requirement(o)) {
        let mut seen = HashSet::new();
        let mut owner = o.parent.as_deref().and_then(by_id);
        while let Some(up) = owner.filter(|up| !is_requirement(up)) {
            if !seen.insert(up.id.as_str()) {
                return Err(Fault::Unported(
                    "a requirement in boxes that hold each other".into(),
                ));
            }
            owner = up.parent.as_deref().and_then(by_id);
        }
        children
            .entry(owner.map(|up| up.id.clone()))
            .or_default()
            .push(o);
    }
    let ends = |to: &str, metaclass: &str| -> Vec<Value> {
        ws.model
            .connections
            .iter()
            .filter(|c| {
                c.to == to && crate::sysml_data::metaclass(c.sysml.as_ref()) == Some(metaclass)
            })
            .filter_map(|c| by_id(&c.from))
            .map(|from| json!({ "box_id": from.id, "name": from.name }))
            .collect()
    };
    let mut rows = Vec::new();
    // Depth first, an owner before what is nested in it, as the reference walks.
    let mut stack: Vec<&ModelObject> = children
        .get(&None)
        .map(|list| list.iter().rev().copied().collect())
        .unwrap_or_default();
    let mut visited = HashSet::new();
    while let Some(o) = stack.pop() {
        if !visited.insert(o.id.as_str()) {
            return Err(Fault::Unported("requirements nested in each other".into()));
        }
        let sysml = o.sysml.as_ref();
        let field = |key: &str| sysml.and_then(|s| s.get(key)).cloned();
        let parent = {
            let mut owner = o.parent.as_deref().and_then(by_id);
            while let Some(up) = owner.filter(|up| !is_requirement(up)) {
                owner = up.parent.as_deref().and_then(by_id);
            }
            owner.map(|up| up.id.clone())
        };
        rows.push(event(vec![
            ("box_id", Some(json!(o.id))),
            ("id", field("shortName")),
            ("name", Some(json!(o.name))),
            ("metaclass", field("metaclass")),
            ("text", field("doc")),
            ("parent_box_id", parent.map(Value::from)),
            ("satisfied_by", Some(json!(ends(&o.id, "Satisfy")))),
            ("verified_by", Some(json!(ends(&o.id, "Verify")))),
        ]));
        if let Some(inner) = children.get(&Some(o.id.clone())) {
            stack.extend(inner.iter().rev().copied());
        }
    }
    Ok(json!({ "requirements": rows }))
}

// Comments (J17): no change of the diagram, kept beside the history.

fn comment_text() -> Schema {
    Schema::text(Some(1.0), MAX_COMMENT)
}

/// A comment thread by its id (`thread`).
fn thread(session: &Session, id: &str) -> Result<Value, Fault> {
    session
        .history
        .comments()
        .iter()
        .find(|t| t.get("id").and_then(Value::as_str) == Some(id))
        .cloned()
        .ok_or_else(|| Fault::Refused(format!("Unknown comment thread: {id}.")))
}

fn read_comments(session: &mut Session, args: Option<&Value>) -> Answered {
    parse_args("read_comments", &object(vec![]), args)?;
    let threads: Vec<Value> = session
        .history
        .comments()
        .iter()
        .map(|t| {
            let Value::Object(mut fields) = t.clone() else {
                return t.clone();
            };
            let card = fields.shift_remove("card");
            if let Some(object) = card
                .as_ref()
                .filter(|c| crate::event::truthy(Some(c)))
                .and_then(|c| c.get("object"))
            {
                fields.insert("box_id".into(), object.clone());
            }
            Value::Object(fields)
        })
        .collect();
    Ok(json!({ "threads": threads }))
}

fn add_comment(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    let schema = Schema::Object {
        fields: vec![
            ("text", comment_text()),
            ("box_id", id().optional()),
            ("at", position().optional()),
        ],
        refines: vec![(
            |args| args.get("box_id").is_none() != args.get("at").is_none(),
            "Supply either a box ID or a point.",
        )],
    };
    let args = parse_args("add_comment", &schema, args)?;
    let opened = session.opened()?;
    let view = opened.view();
    let on = text(&args, "box_id");
    let (place, card) = match on {
        Some(on) => {
            if !is_placed(view, on) {
                return refused(format!("Box {on} is not on this view."));
            }
            let size = card_size(view, on);
            let offset = json!({ "x": size.width / 2.0, "y": size.height / 2.0 });
            let at = &view.positions[on];
            let place = json!({ "x": at.x + size.width / 2.0, "y": at.y + size.height / 2.0 });
            (place, Some(json!({ "object": on, "offset": offset })))
        }
        None => (args["at"].clone(), None),
    };
    let thread_id = given.fresh(0)?;
    let comment_id = given.fresh(1)?;
    let started = event(vec![
        ("type", Some(json!("started"))),
        ("thread", Some(json!(thread_id))),
        ("comment", Some(json!(comment_id))),
        ("view", Some(json!(opened.view_id))),
        ("at", Some(place)),
        ("card", card),
        ("author", Some(json!(AGENT))),
        ("text", args.get("text").cloned()),
    ]);
    session.history.comment(&started, given.at);
    Ok(event(vec![
        ("id", Some(json!(thread_id))),
        ("view", Some(json!(opened.view_id))),
        ("box_id", on.map(Value::from)),
    ]))
}

fn reply_to_comment(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    let schema = object(vec![("thread_id", id()), ("text", comment_text())]);
    let args = parse_args("reply_to_comment", &schema, args)?;
    let thread_id = text(&args, "thread_id").unwrap_or_default();
    thread(session, thread_id)?;
    let replied = json!({
        "type": "replied",
        "thread": thread_id,
        "comment": given.fresh(0)?,
        "author": AGENT,
        "text": args["text"],
    });
    session.history.comment(&replied, given.at);
    Ok(json!({ "changed": true }))
}

fn resolve_comment(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("thread_id", id()), ("resolved", Schema::Bool)]);
    let args = parse_args("resolve_comment", &schema, args)?;
    let found = thread(session, text(&args, "thread_id").unwrap_or_default())?;
    let resolved = args.get("resolved") == Some(&Value::Bool(true));
    if crate::event::truthy(found.get("resolved")) == resolved {
        return Ok(json!({ "changed": false }));
    }
    let change = if resolved {
        json!({ "type": "resolved", "thread": found["id"], "author": AGENT })
    } else {
        json!({ "type": "reopened", "thread": found["id"] })
    };
    session.history.comment(&change, at);
    Ok(json!({ "changed": true }))
}

fn delete_comment(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args("delete_comment", &object(vec![("thread_id", id())]), args)?;
    let thread_id = text(&args, "thread_id").unwrap_or_default();
    thread(session, thread_id)?;
    session
        .history
        .comment(&json!({ "type": "deleted", "thread": thread_id }), at);
    Ok(json!({ "changed": true }))
}

// Architecture decisions (J101).

fn decision_number() -> Schema {
    Schema::Num {
        int: true,
        min: Some(1.0),
        max: Some(100_000.0),
    }
}

fn decision_title() -> Schema {
    Schema::text(Some(1.0), 200.0)
}

fn decision_sections() -> [(&'static str, Schema); 3] {
    let section = || Schema::text(None, MAX_DECISION_TEXT).optional();
    [
        ("context", section()),
        ("decision", section()),
        ("consequences", section()),
    ]
}

/// `/^\d{4}-\d{2}-\d{2}$/`.
fn is_day(said: &str) -> bool {
    let digits = |part: &str, n: usize| part.len() == n && part.bytes().all(|b| b.is_ascii_digit());
    let parts: Vec<&str> = said.split('-').collect();
    matches!(parts.as_slice(), [y, m, d] if digits(y, 4) && digits(m, 2) && digits(d, 2))
}

const SET_STATUSES: &[&str] = &["proposed", "accepted", "deprecated"];
const DECISION_STATUSES: &[&str] = &["proposed", "accepted", "deprecated", "superseded"];

/// The number an argument gives.
fn number(args: &Map<String, Value>, key: &str) -> f64 {
    args.get(key).and_then(Value::as_f64).unwrap_or_default()
}

/// A decision by its number (`decisionAt`).
fn decision_at(ws: &Workspace, number: f64) -> Result<&Decision, Fault> {
    ws.decisions
        .iter()
        .flatten()
        .find(|d| d.number == number)
        .ok_or_else(|| {
            Fault::Refused(format!(
                "Unknown decision: {}. list_decisions names them.",
                crate::js::number_string(number)
            ))
        })
}

/// A number as JSON, an integer as one.
fn number_json(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9e15 {
        json!(n as i64)
    } else {
        json!(n)
    }
}

/// `decisionSummary`.
fn decision_summary(d: &Decision) -> Map<String, Value> {
    let Value::Object(out) = event(vec![
        ("number", Some(number_json(d.number))),
        ("adr", Some(json!(super::describe::adr_name(d.number)))),
        ("title", Some(json!(d.title))),
        ("status", Some(json!(d.status))),
        ("superseded_by", d.superseded_by.map(number_json)),
        ("date", Some(json!(d.date))),
        ("box_ids", Some(json!(d.boxes.clone().unwrap_or_default()))),
        (
            "relationship_ids",
            Some(json!(d.connections.clone().unwrap_or_default())),
        ),
    ]) else {
        unreachable!("an object")
    };
    out
}

/// `decisionNow`: a decision in full, as it is after a change.
fn decision_now(session: &mut Session, number: f64) -> Answered {
    let ws = session.opened()?.workspace;
    let d = decision_at(&ws, number)?;
    let mut said = decision_summary(d);
    let boxes = said.shift_remove("box_ids");
    let lines = said.shift_remove("relationship_ids");
    let section = |s: &Option<String>| json!(s.clone().unwrap_or_default());
    said.insert("context".into(), section(&d.context));
    said.insert("decision".into(), section(&d.decision));
    said.insert("consequences".into(), section(&d.consequences));
    said.insert("box_ids".into(), boxes.unwrap_or_default());
    said.insert("relationship_ids".into(), lines.unwrap_or_default());
    let supersedes: Vec<Value> = ws
        .decisions
        .iter()
        .flatten()
        .filter(|one| one.superseded_by == Some(number))
        .map(|one| number_json(one.number))
        .collect();
    said.insert("supersedes".into(), json!(supersedes));
    Ok(Value::Object(said))
}

/// `aboutOf`: the boxes and relationships named, each checked.
fn about_of(
    ws: &Workspace,
    args: &Map<String, Value>,
) -> Result<Vec<(&'static str, Option<Value>)>, Fault> {
    let boxes = args.get("box_ids");
    let lines = args.get("relationship_ids");
    for id in boxes.and_then(Value::as_array).into_iter().flatten() {
        box_of(ws, id.as_str().unwrap_or_default())?;
    }
    for id in lines.and_then(Value::as_array).into_iter().flatten() {
        let id = id.as_str().unwrap_or_default();
        if !ws.model.connections.iter().any(|c| c.id == id) {
            return refused(format!("Unknown relationship: {id}."));
        }
    }
    Ok(vec![
        ("boxes", boxes.cloned()),
        ("connections", lines.cloned()),
    ])
}

fn list_decisions(session: &mut Session, args: Option<&Value>) -> Answered {
    let schema = object(vec![("status", Schema::Enum(DECISION_STATUSES).optional())]);
    let args = parse_args("list_decisions", &schema, args)?;
    let ws = session.opened()?.workspace;
    let status = text(&args, "status");
    let decisions: Vec<Value> = ws
        .decisions
        .iter()
        .flatten()
        .filter(|d| status.is_none_or(|s| d.status == s))
        .map(|d| Value::Object(decision_summary(d)))
        .collect();
    Ok(json!({ "decisions": decisions }))
}

fn read_decision(session: &mut Session, args: Option<&Value>) -> Answered {
    let schema = object(vec![("number", decision_number())]);
    let args = parse_args("read_decision", &schema, args)?;
    let n = number(&args, "number");
    decision_at(&session.opened()?.workspace, n)?;
    decision_now(session, n)
}

fn add_decision(session: &mut Session, args: Option<&Value>, given: &Given) -> Answered {
    let mut fields = vec![("title", decision_title())];
    fields.extend(decision_sections());
    fields.push(("status", Schema::Enum(SET_STATUSES).optional()));
    fields.extend(super::typed::about());
    let args = parse_args("add_decision", &object(fields), args)?;
    let ws = session.opened()?.workspace;
    let n = crate::decisions::next_decision_number(&ws);
    let mut pairs = vec![
        ("type", Some(json!("decisionAdded"))),
        ("title", args.get("title").cloned()),
        ("date", Some(json!(given.day))),
        ("context", args.get("context").cloned()),
        ("decision", args.get("decision").cloned()),
        ("consequences", args.get("consequences").cloned()),
        ("status", args.get("status").cloned()),
    ];
    pairs.extend(about_of(&ws, &args)?);
    commit(session, &event(pairs), given.at, |session| {
        decision_now(session, n)
    })
}

fn edit_decision(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let mut fields = vec![
        ("number", decision_number()),
        ("title", decision_title().optional()),
    ];
    fields.extend(decision_sections());
    fields.push((
        "date",
        Schema::Matching {
            trim: false,
            pattern: (is_day, "^\\d{4}-\\d{2}-\\d{2}$"),
            max: None,
        }
        .optional(),
    ));
    fields.push(("status", Schema::Enum(SET_STATUSES).optional()));
    let args = parse_args("edit_decision", &object(fields), args)?;
    let n = number(&args, "number");
    decision_at(&session.opened()?.workspace, n)?;
    let keys = ["title", "date", "context", "decision", "consequences"];
    if keys.iter().any(|key| args.contains_key(*key)) {
        let mut pairs = vec![
            ("type", Some(json!("decisionEdited"))),
            ("number", args.get("number").cloned()),
        ];
        pairs.extend(keys.iter().map(|key| (*key, args.get(*key).cloned())));
        session.commit(&event(pairs), at)?;
    }
    if let Some(status) = args.get("status") {
        let change =
            json!({ "type": "decisionStatusSet", "number": args["number"], "status": status });
        session.commit(&change, at)?;
    }
    decision_now(session, n)
}

fn link_decision(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    at: &str,
) -> Answered {
    let mut fields = vec![("number", decision_number())];
    fields.extend(super::typed::about());
    let schema = Schema::Object {
        fields,
        refines: vec![(
            |args| {
                crate::event::truthy(
                    args.get("box_ids")
                        .filter(|v| !v.is_null())
                        .or(args.get("relationship_ids")),
                )
            },
            "Supply box IDs or relationship IDs.",
        )],
    };
    let args = parse_args(tool, &schema, args)?;
    let n = number(&args, "number");
    let ws = session.opened()?.workspace;
    decision_at(&ws, n)?;
    let kind = if tool == "link_decision" {
        "decisionLinked"
    } else {
        "decisionUnlinked"
    };
    let mut pairs = vec![
        ("type", Some(json!(kind))),
        ("number", args.get("number").cloned()),
    ];
    pairs.extend(about_of(&ws, &args)?);
    session.commit(&event(pairs), at)?;
    decision_now(session, n)
}

fn supersede_decision(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("number", decision_number()),
        ("by", decision_number()),
    ]);
    let args = parse_args("supersede_decision", &schema, args)?;
    let (n, by) = (number(&args, "number"), number(&args, "by"));
    let ws = session.opened()?.workspace;
    decision_at(&ws, n)?;
    decision_at(&ws, by)?;
    if n == by {
        return refused("A decision cannot supersede itself.");
    }
    let change = json!({
        "type": "decisionStatusSet",
        "number": args["number"],
        "status": "superseded",
        "by": args["by"],
    });
    session.commit(&change, at)?;
    decision_now(session, n)
}

fn delete_decision(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![("number", decision_number())]);
    let args = parse_args("delete_decision", &schema, args)?;
    decision_at(&session.opened()?.workspace, number(&args, "number"))?;
    let change = json!({ "type": "decisionRemoved", "number": args["number"] });
    commit(session, &change, at, changed)
}

// A profile's stereotypes (UML 15/15).

fn define_stereotype(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let schema = object(vec![
        ("profile", Schema::text(Some(1.0), 200.0)),
        ("name", Schema::text(Some(1.0), 200.0)),
        (
            "extends",
            Schema::Array {
                item: Box::new(super::typed::uml_text()),
                min: Some(1.0),
                max: Some(20.0),
                refines: Vec::new(),
            },
        ),
        (
            "tags",
            Schema::Array {
                item: Box::new(super::typed::uml_attribute()),
                min: None,
                max: Some(100.0),
                refines: Vec::new(),
            }
            .optional(),
        ),
    ]);
    let args = parse_args("define_stereotype", &schema, args)?;
    let change = event(vec![
        ("type", Some(json!("stereotypeDefined"))),
        ("profile", args.get("profile").cloned()),
        ("stereotype", args.get("name").cloned()),
        ("extends", args.get("extends").cloned()),
        ("tags", args.get("tags").cloned()),
    ]);
    let made = session.commit(&change, at)?;
    let ws = session.opened()?.workspace;
    let profile = crate::js::trim(text(&args, "profile").unwrap_or_default()).to_string();
    let name = crate::js::trim(text(&args, "name").unwrap_or_default()).to_string();
    let mut answer = Map::new();
    answer.insert("changed".into(), json!(made));
    let profiles = super::read::profiles_read(&ws);
    if let Some(Value::Object(mut defined)) = profiles.into_iter().find(|p| p["name"] == profile) {
        let stereotype = defined.shift_remove("stereotypes").and_then(|list| {
            list.as_array()
                .and_then(|all| all.iter().find(|s| s["name"] == name).cloned())
        });
        answer.insert("profile".into(), Value::Object(defined));
        if let Some(stereotype) = stereotype {
            answer.insert("stereotype".into(), stereotype);
        }
    }
    Ok(Value::Object(answer))
}

/// `/^(«|<<)\s*(.*?)\s*(»|>>)$/` → `$2`: a stereotype's name without its guillemets.
fn without_guillemets(said: &str) -> String {
    let opened = said.strip_prefix('«').or_else(|| said.strip_prefix("<<"));
    let Some(rest) = opened else {
        return said.to_string();
    };
    // `.` takes no line terminator.
    let line_end = |c: char| matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}');
    let rest = rest.trim_start_matches(crate::js::is_space);
    // The shortest name after which only blanks and the closing mark are left.
    for (cut, _) in rest
        .char_indices()
        .chain(std::iter::once((rest.len(), ' ')))
    {
        let name = &rest[..cut];
        if name.chars().any(line_end) {
            break;
        }
        let tail = rest[cut..].trim_start_matches(crate::js::is_space);
        if tail == "»" || tail == ">>" {
            return name.to_string();
        }
    }
    said.to_string()
}

fn apply_stereotype(
    session: &mut Session,
    args: Option<&Value>,
    at: &str,
    measure: &Measure,
) -> Answered {
    let schema = object(vec![
        ("box_id", id()),
        ("stereotype", super::typed::uml_text()),
        (
            "tagged_values",
            Schema::Record(
                Box::new(super::typed::uml_text()),
                Box::new(Schema::text(None, 200.0)),
            )
            .optional(),
        ),
    ]);
    let args = parse_args("apply_stereotype", &schema, args)?;
    let opened = session.opened()?;
    let object_id = text(&args, "box_id").unwrap_or_default();
    let old = box_of(&opened.workspace, object_id)?;
    let Some(Value::Object(had_uml)) = old.uml.clone() else {
        return refused(format!(
            "Box {object_id} is no UML element: give it a metaclass first (edit_box with uml)."
        ));
    };
    let stereotype = without_guillemets(text(&args, "stereotype").unwrap_or_default());
    let mut stereotypes: Vec<Value> = match had_uml.get("stereotypes") {
        None => Vec::new(),
        Some(Value::Array(list)) => list.clone(),
        Some(_) => return Err(Fault::Unported("stereotypes that are no list".into())),
    };
    if !stereotypes
        .iter()
        .any(|s| s.as_str() == Some(stereotype.as_str()))
    {
        stereotypes.push(json!(stereotype));
    }
    let entries = |value: Option<&Value>| -> Result<Vec<(String, Value)>, Fault> {
        match value {
            None | Some(Value::Null) => Ok(Vec::new()),
            Some(Value::Object(fields)) => Ok(fields.clone().into_iter().collect()),
            Some(_) => Err(Fault::Unported("tagged values that are no object".into())),
        }
    };
    let tagged_before = had_uml.get("taggedValues");
    let of_stereotype = tagged_before.and_then(|t| t.get(&stereotype));
    let values = js_object(
        entries(of_stereotype)?
            .into_iter()
            .chain(entries(args.get("tagged_values"))?),
    );
    let tagged = js_object(
        entries(tagged_before)?
            .into_iter()
            .chain([(stereotype.clone(), Value::Object(values))]),
    );
    let mut uml = had_uml.clone();
    uml.insert("stereotypes".into(), json!(stereotypes));
    uml.insert("taggedValues".into(), Value::Object(tagged));
    // What the hints read must be what the reference reads without throwing.
    let metaclass = uml.get("metaclass").and_then(Value::as_str);
    if metaclass.is_none_or(crate::js::inherited) {
        return Err(Fault::Unported(
            "a box whose metaclass the hints cannot name".into(),
        ));
    }
    let profiles = profiles_of(&opened.workspace);
    let odd_tag = profiles.iter().flat_map(|p| &p.stereotypes).any(|s| {
        stereotypes
            .iter()
            .any(|n| n.as_str() == Some(s.name.as_str()))
            && s.tags.as_array().into_iter().flatten().any(|tag| {
                tag.get("type")
                    .and_then(Value::as_str)
                    .is_some_and(crate::js::inherited)
            })
    });
    if odd_tag {
        return Err(Fault::Unported(
            "a tag whose type the hints cannot read".into(),
        ));
    }
    let mut details = Map::new();
    details.insert("uml".into(), Value::Object(uml));
    let name = old.name.clone();
    let change = super::edit::edit_box_event(&opened, measure, object_id, name, details)?;
    let made = session.commit(&change, at)?;
    let now = session.opened()?.workspace;
    let kept = crate::boxes::object(&now, object_id).and_then(|o| o.uml.clone());
    let field = |key: &str, empty: Value| {
        kept.as_ref()
            .and_then(|u| u.get(key))
            .filter(|v| !v.is_null())
            .cloned()
            .unwrap_or(empty)
    };
    Ok(json!({
        "changed": made,
        "box_id": object_id,
        "stereotypes": field("stereotypes", json!([])),
        "tagged_values": field("taggedValues", json!({})),
        "hints": profile_hints(&now, object_id)?,
    }))
}

// The hints of a profile on a box (uml/profileHints.ts), as `checkWorkspace` gives them.

/// `extendsMetaclass`.
fn extends_metaclass(stereotype: &Stereotype, metaclass: Option<&str>) -> bool {
    metaclass.is_some_and(|m| {
        stereotype
            .extends
            .iter()
            .any(|(one, _)| specializes(m, one))
    })
}

/// `metaclassName`: as the palette names it.
pub(crate) fn metaclass_name(metaclass: &str) -> String {
    match metaclass {
        "InstanceSpecification" => "Object".into(),
        "Property" => "Part".into(),
        "Interaction" => "Inline Interaction".into(),
        _ => {
            let mut out = String::new();
            let mut last: Option<char> = None;
            for c in metaclass.chars() {
                if c.is_ascii_uppercase() && last.is_some_and(|l| l.is_ascii_lowercase()) {
                    out.push(' ');
                }
                out.push(c);
                last = Some(c);
            }
            out
        }
    }
}

/// `listed`: `A`, `A and B`, `A, B and C`.
fn listed(list: &[&str]) -> String {
    match list {
        [] => String::new(),
        [one] => one.to_string(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// `tagValueProblem`'s patterns, on the value trimmed: whether it fits a type of UML.
fn fits(kind: &str, value: &str) -> Option<bool> {
    let value = crate::js::trim(value);
    let digits = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit());
    let signed = |s: &str| s.strip_prefix(['+', '-']).unwrap_or(s).to_string();
    Some(match kind {
        "Integer" => digits(&signed(value)),
        "Boolean" => value == "true" || value == "false",
        "Real" => {
            let rest = signed(value);
            let (mantissa, exponent) = match rest.find(['e', 'E']) {
                Some(at) => (&rest[..at], Some(&rest[at + 1..])),
                None => (rest.as_str(), None),
            };
            let mantissa_ok = match mantissa.split_once('.') {
                None => digits(mantissa),
                Some((whole, part)) => {
                    (digits(whole) && (part.is_empty() || digits(part)))
                        || (whole.is_empty() && digits(part))
                }
            };
            mantissa_ok && exponent.is_none_or(|e| digits(&signed(e)))
        }
        "UnlimitedNatural" => value == "*" || digits(value),
        _ => return None,
    })
}

/// The hints of a profile about one box, in the order of UML's rules, as `apply_stereotype` gives
/// them: none where UML's rule set is off or the hint is ignored.
fn profile_hints(ws: &Workspace, object_id: &str) -> Result<Vec<Value>, Fault> {
    let settings = ws.hints.as_ref();
    let off = settings
        .and_then(|h| h.off.as_ref())
        .is_some_and(|off| off.iter().any(|one| one == "uml"));
    let Some(object) = crate::boxes::object(ws, object_id) else {
        return Ok(Vec::new());
    };
    let Some(uml) = object.uml.as_ref() else {
        return Ok(Vec::new());
    };
    if off {
        return Ok(Vec::new());
    }
    let ignored = |rule: &str| {
        let key = format!("{rule}:object:{object_id}");
        settings
            .and_then(|h| h.ignored.as_ref())
            .is_some_and(|all| all.contains(&key))
    };
    let metaclass = uml.get("metaclass").and_then(Value::as_str);
    let Some(called_as) = metaclass.map(metaclass_name) else {
        return Err(Fault::Unported(
            "a box whose metaclass the hints cannot name".into(),
        ));
    };
    let called = format!("{called_as} '{}'", object.name);
    let profiles = profiles_of(ws);
    let applied: Vec<(&str, &Stereotype)> = uml
        .get("stereotypes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter_map(|name| {
            let stereotype = stereotype_for(ws, object_id, name, &profiles)?;
            Some((name, stereotype))
        })
        .collect();
    let mut hints = Vec::new();
    if !ignored(PROFILE_HINTS[0]) {
        for (_, stereotype) in &applied {
            if extends_metaclass(stereotype, metaclass) {
                continue;
            }
            let extended: Vec<&str> = stereotype.extends.iter().map(|(m, _)| m.as_str()).collect();
            let which = if extended.is_empty() {
                "which extends no metaclass".to_string()
            } else {
                format!("which extends {} only", listed(&extended))
            };
            hints.push(json!(format!(
                "{called} has the stereotype «{}», {which}: UML applies a stereotype to an instance of a metaclass it extends",
                stereotype.name
            )));
        }
    }
    if !ignored(PROFILE_HINTS[1]) {
        for (name, stereotype) in &applied {
            let values = uml
                .get("taggedValues")
                .and_then(|t| t.get(*name))
                .and_then(Value::as_object)
                .map(|fields| js_object(fields.clone()))
                .unwrap_or_default();
            for (tag_name, value) in values {
                let value = match value {
                    Value::String(text) => text,
                    _ => return Err(Fault::Unported("a tagged value that is no text".into())),
                };
                let tag = stereotype
                    .tags
                    .as_array()
                    .into_iter()
                    .flatten()
                    .find(|t| t.get("name").and_then(Value::as_str) == Some(tag_name.as_str()));
                let said = match tag {
                    None => format!("which has no tag {tag_name}"),
                    Some(tag) => {
                        let kind = tag.get("type").and_then(Value::as_str);
                        let problem = kind.and_then(|k| fits(k, &value)).is_some_and(|ok| !ok);
                        if !problem {
                            continue;
                        }
                        format!("which is no {}", kind.unwrap_or_default())
                    }
                };
                hints.push(json!(format!(
                    "{called} says {tag_name} = {value} for «{}», {said}",
                    stereotype.name
                )));
            }
        }
    }
    if !ignored(PROFILE_HINTS[2]) {
        for (_, stereotype) in &applied {
            let Some(profile) = profiles.iter().find(|p| p.id == stereotype.profile) else {
                continue;
            };
            if applied_at(ws, profile, object_id) {
                continue;
            }
            hints.push(json!(format!(
                "{called} has the stereotype «{}» of the profile '{}', which is applied neither to the workspace nor to a box it stands in",
                stereotype.name, profile.name
            )));
        }
    }
    Ok(hints)
}

// An OCL constraint (UML 10/15), taken away.

fn delete_constraint(session: &mut Session, args: Option<&Value>, at: &str) -> Answered {
    let args = parse_args(
        "delete_constraint",
        &object(vec![("constraint_id", id())]),
        args,
    )?;
    let constraint = text(&args, "constraint_id").unwrap_or_default();
    let opened: Opened = session.opened()?;
    let found = box_of(&opened.workspace, constraint)?;
    if crate::uml::metaclass(found.uml.as_ref()) != Some("Constraint") {
        return refused(format!(
            "Box {constraint} is no constraint. read_diagram lists the boxes with uml metaclass Constraint."
        ));
    }
    let change = json!({ "type": "objectsRemoved", "objects": [constraint] });
    commit(session, &change, at, changed)
}
