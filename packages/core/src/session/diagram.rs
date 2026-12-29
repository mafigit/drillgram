//! `diagramOfView` (packages/model diagram/workspace.ts): the open diagram as a text format writes
//! it, which `read_diagram` answers with what the editor holds laid over it. What `read_diagram`
//! lays over it (the interaction of a sequence diagram, among others) is not made here.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::Fault;
use super::read::{LOOSE_PROFILE_ID, Profile, Stereotype, profiles_of};
use crate::boxes::{ancestors, is_placed, object};
use crate::model::{Connection, ModelObject, View, Workspace};
use crate::opened::{enclosing_of, holds, reaches_card};

fn unported(what: &str) -> Fault {
    Fault::Unported(what.to_string())
}

/// The ids of a diagram's elements: those that differ from one before only in case get a number.
pub(crate) struct Ids(HashMap<String, String>);

impl Ids {
    fn of<'w>(objects: impl Iterator<Item = &'w ModelObject>) -> Ids {
        let mut ids = HashMap::new();
        let mut taken: HashSet<String> = HashSet::new();
        for object in objects {
            let mut id = object.id.clone();
            let mut n = 2;
            while taken.contains(&crate::js::lower(&id)) {
                id = format!("{}{n}", object.id);
                n += 1;
            }
            taken.insert(crate::js::lower(&id));
            ids.insert(object.id.clone(), id);
        }
        Ids(ids)
    }

    pub(crate) fn of_id(&self, id: &str) -> String {
        self.0.get(id).cloned().unwrap_or_else(|| id.to_string())
    }

    /// `idOf` on a value of the workspace: a text by the diagram's ids, anything else as it is.
    fn of_value(&self, value: &Value) -> Value {
        match value {
            Value::String(id) => Value::String(self.of_id(id)),
            other => other.clone(),
        }
    }
}

fn metaclass(o: &ModelObject) -> Option<&str> {
    o.uml.as_ref()?.get("metaclass")?.as_str()
}

/// `exchangeLevel`: the C4 level a text format writes a view as.
fn exchange_level(ws: &Workspace, view: &View) -> &'static str {
    match view.scope.as_deref().and_then(|id| object(ws, id)) {
        None => "context",
        Some(scope) if scope.kind == "softwareSystem" => "container",
        Some(_) => "component",
    }
}

/// What a relationship of the diagram says, in the order `diagramOfView` writes it.
#[derive(Default)]
struct Said {
    label: Option<String>,
    technology: Option<String>,
    colour: Option<String>,
    line: Option<String>,
    uml: Option<Value>,
    sysml: Option<Value>,
    constraints: Vec<Value>,
    messages: Option<Value>,
}

impl Said {
    fn of(c: &Connection, constraints: Vec<Value>) -> Said {
        Said {
            label: c.label.clone(),
            technology: c.technology.clone(),
            colour: c.colour.clone(),
            line: c.line.clone(),
            uml: c.uml.clone(),
            sysml: c.sysml.clone(),
            constraints,
            messages: c.messages.clone(),
        }
    }
}

struct Relationships {
    all: Vec<(String, String, Map<String, Value>)>,
    seen: HashSet<String>,
}

impl Relationships {
    fn add(&mut self, from: &str, to: &str, said: Said) {
        let mut relationship = Map::new();
        relationship.insert("from".into(), json!(from));
        relationship.insert("to".into(), json!(to));
        let texts = [
            ("label", said.label),
            ("technology", said.technology),
            ("colour", said.colour),
            ("line", said.line),
        ];
        for (key, text) in texts {
            if let Some(text) = text {
                relationship.insert(key.into(), json!(text));
            }
        }
        if let Some(uml) = said.uml {
            relationship.insert("uml".into(), uml);
        }
        if let Some(sysml) = said.sysml {
            relationship.insert("sysml".into(), sysml);
        }
        if !said.constraints.is_empty() {
            relationship.insert("constraints".into(), Value::Array(said.constraints));
        }
        if let Some(messages) = said.messages {
            relationship.insert("messages".into(), messages);
        }
        let key = serde_json::to_string(&relationship).expect("it is JSON");
        if self.seen.insert(key) {
            self.all
                .push((from.to_string(), to.to_string(), relationship));
        }
    }
}

/// `diagramOfView` without what the editor draws (`drawn`) and without the interaction of a sequence
/// diagram, which `read_diagram` lays over it.
pub(crate) fn diagram_of_view(ws: &Workspace, view: &View) -> Result<Value, Fault> {
    Ok(with_ids(ws, view)?.0)
}

/// `diagramOfView` without what the editor draws, as the text formats write it.
#[cfg(feature = "full")]
pub(crate) fn exported_diagram(ws: &Workspace, view: &View) -> Result<Value, Fault> {
    Ok(exported_with_ids(ws, view)?.0)
}

/// The same with the ids it gives the boxes of the workspace.
#[cfg(feature = "full")]
pub(crate) fn exported_with_ids(ws: &Workspace, view: &View) -> Result<(Value, Ids), Fault> {
    let (mut diagram, ids) = with_ids(ws, view)?;
    let interactions = ws.interactions.as_ref();
    let shown = view
        .interaction
        .as_deref()
        .and_then(|id| interactions?.get(id));
    if let Some(interaction) =
        shown.filter(|_| !crate::communication::is_communication_view(Some(view)))
    {
        crate::interactions::shaped(interaction)?;
        diagram["interaction"] = interaction_by_ids(interaction, &ids);
    }
    Ok((diagram, ids))
}

fn with_ids(ws: &Workspace, view: &View) -> Result<(Value, Ids), Fault> {
    let placed: Vec<&ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| &**o)
        .filter(|o| is_placed(view, &o.id))
        .collect();
    let scope = view.scope.as_deref().and_then(|id| object(ws, id));
    let boundary_kind = scope.map(|s| {
        if s.kind == "softwareSystem" {
            "softwareSystem"
        } else {
            "container"
        }
    });
    let is_inside = |id: &str| holds(ws, view, id);
    let around = boundary_kind.and_then(|_| enclosing_of(ws, view));

    let ids = Ids::of(
        around
            .iter()
            .map(|(b, _)| *b)
            .chain(boundary_kind.and(scope))
            .chain(placed.iter().copied()),
    );
    let stuck = |id: &str| view.attached.as_ref().and_then(|a| a.get(id));
    let element = |o: &ModelObject| -> Result<Value, Fault> {
        let Value::Object(mut said) = serde_json::to_value(o).expect("it is JSON") else {
            unreachable!("a box is an object")
        };
        for key in ["parent", "icons", "sources"] {
            said.shift_remove(key);
        }
        said.insert("id".into(), json!(ids.of_id(&o.id)));
        if let Some(uml) = &o.uml {
            let Value::Object(uml) = uml else {
                return Err(unported("a box whose uml is no object"));
            };
            if uml.contains_key("connection") {
                let mut without = uml.clone();
                without.shift_remove("connection");
                said.insert("uml".into(), Value::Object(without));
            }
        }
        if let Some(on) = stuck(&o.id) {
            said.insert("attachedTo".into(), json!(ids.of_id(on)));
        }
        Ok(Value::Object(said))
    };
    let constraints_of = |connection: &str| -> Vec<Value> {
        placed
            .iter()
            .filter(|o| {
                metaclass(o) == Some("Constraint")
                    && o.uml
                        .as_ref()
                        .and_then(|u| u.get("connection"))
                        .and_then(Value::as_str)
                        == Some(connection)
            })
            .map(|o| json!(ids.of_id(&o.id)))
            .collect()
    };
    let members: Vec<&ModelObject> = if boundary_kind.is_some() {
        placed
            .iter()
            .copied()
            .filter(|o| is_inside(&o.id))
            .collect()
    } else {
        Vec::new()
    };
    let around_members: Vec<&ModelObject> = match &around {
        Some((_, inside)) => placed
            .iter()
            .copied()
            .filter(|o| inside.contains(&o.id))
            .collect(),
        None => Vec::new(),
    };
    let enclosed: Vec<&ModelObject> = around_members.iter().chain(&members).copied().collect();
    let is_enclosed = |o: &ModelObject| enclosed.iter().any(|e| std::ptr::eq(*e, o));
    let first = placed.iter().copied().find(|o| is_enclosed(o));
    let mut elements = Vec::new();
    for o in &placed {
        if !is_enclosed(o) {
            elements.push(element(o)?);
        } else if first.is_some_and(|f| std::ptr::eq(f, *o)) {
            for e in &enclosed {
                elements.push(element(e)?);
            }
        }
    }

    let mut relationships = Relationships {
        all: Vec::new(),
        seen: HashSet::new(),
    };
    let shown: HashSet<&str> = view.connections.iter().map(String::as_str).collect();
    for c in &ws.model.connections {
        if shown.contains(c.id.as_str()) {
            relationships.add(&c.from, &c.to, Said::of(c, constraints_of(&c.id)));
        }
    }
    for lifted in crate::lifted::lifted_connections(ws, &view.id) {
        let (label, technology) = crate::lifted::lifted_label(&lifted);
        relationships.add(
            &lifted.from,
            &lifted.to,
            Said {
                label,
                technology,
                ..Said::default()
            },
        );
    }
    for line in crate::flow_lines::flow_lines(ws, &view.id) {
        let messages: Option<Vec<Value>> = line.messages.as_ref().map(|all| {
            all.iter()
                .map(|linked| {
                    let mut said = Map::new();
                    said.insert("number".into(), json!(linked.number));
                    if let Some(text) = linked.message.get("text") {
                        said.insert("text".into(), text.clone());
                    }
                    if linked.message.get("from").and_then(Value::as_str)
                        != Some(line.from.as_str())
                    {
                        said.insert("back".into(), json!(true));
                    }
                    Value::Object(said)
                })
                .collect()
        });
        relationships.add(
            &line.from,
            &line.to,
            Said {
                label: Some(line.label.clone()),
                messages: messages.filter(|m| !m.is_empty()).map(Value::Array),
                ..Said::default()
            },
        );
    }
    if let Some(scope) = scope
        .filter(|_| boundary_kind.is_some() && view.flow.is_none() && view.interaction.is_none())
    {
        let outside: HashSet<&str> = placed
            .iter()
            .filter(|o| !is_inside(&o.id))
            .map(|o| o.id.as_str())
            .collect();
        let mut explicit: HashSet<String> = HashSet::new();
        for (from, to, _) in &relationships.all {
            if is_inside(from) && outside.contains(to.as_str()) {
                explicit.insert(to.clone());
            }
            if is_inside(to) && outside.contains(from.as_str()) {
                explicit.insert(from.clone());
            }
        }
        for c in &ws.model.connections {
            let inwards = c.to == scope.id;
            if !inwards && c.from != scope.id {
                continue;
            }
            let end = if inwards { &c.from } else { &c.to };
            let Some(other) = ancestors(ws, Some(end))
                .into_iter()
                .find(|o| outside.contains(o.id.as_str()))
            else {
                continue;
            };
            if explicit.contains(&other.id) || !reaches_card(ws, end, &other.id) {
                continue;
            }
            let said = Said::of(
                c,
                c.constraints.iter().flatten().map(|id| json!(id)).collect(),
            );
            if inwards {
                relationships.add(&other.id, &scope.id, said);
            } else {
                relationships.add(&scope.id, &other.id, said);
            }
        }
    }

    let written: Vec<String> = elements
        .iter()
        .map(|e| {
            e.get("id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string()
        })
        .collect();
    let groups = match view.notation.as_deref() {
        Some(notation) if notation != "c4" => view.groups(),
        _ => &[],
    };
    let depth = |group: &crate::model::ViewGroup| {
        let mut found = 0;
        let mut at = group.parent.as_deref();
        while let Some(id) = at {
            if found >= groups.len() {
                break;
            }
            found += 1;
            at = groups
                .iter()
                .find(|g| g.id == id)
                .and_then(|g| g.parent.as_deref());
        }
        found
    };
    let mut sorted: Vec<&crate::model::ViewGroup> = groups.iter().collect();
    crate::js::sort_by(&mut sorted, |a, b| depth(a).cmp(&depth(b)));
    let frames: Vec<Value> = sorted
        .into_iter()
        .map(|group| {
            let mut said = Map::new();
            said.insert("id".into(), json!(group.id));
            said.insert("name".into(), json!(group.name));
            if let Some(style) = &group.style {
                said.insert("style".into(), json!(style));
            }
            if let Some(parent) = &group.parent {
                said.insert("parent".into(), json!(parent));
            }
            let members: Vec<&String> = written
                .iter()
                .filter(|id| group.members.iter().any(|member| ids.of_id(member) == **id))
                .collect();
            said.insert("members".into(), json!(members));
            Value::Object(said)
        })
        .collect();

    let mut said = Map::new();
    said.insert("level".into(), json!(exchange_level(ws, view)));
    said.insert("title".into(), json!(crate::scene::diagram_title(ws, view)));
    said.insert("elements".into(), Value::Array(elements));
    let relationships: Vec<Value> = relationships
        .all
        .into_iter()
        .map(|(from, to, mut relationship)| {
            relationship.insert("from".into(), json!(ids.of_id(&from)));
            relationship.insert("to".into(), json!(ids.of_id(&to)));
            Value::Object(relationship)
        })
        .collect();
    said.insert("relationships".into(), Value::Array(relationships));
    match &view.notation {
        Some(notation) => {
            said.insert("notation".into(), json!(notation));
        }
        None if crate::sysml::nearest_notation(ws, view) == Some("c4") => {
            said.insert("notation".into(), json!("c4"));
        }
        None => {}
    }
    // The interaction of a sequence diagram is laid over it.
    let communication = crate::communication::is_communication_view(Some(view));
    let shown_interaction = view
        .interaction
        .as_deref()
        .and_then(|id| ws.interactions.as_ref()?.get(id));
    if let Some(interaction) =
        shown_interaction.filter(|i| communication && crate::event::truthy(Some(i)))
    {
        said.insert(
            "communication".into(),
            communication_outline(interaction, &ids)?,
        );
    }
    if let Some(lines) = inline_messages(ws, &placed, &ids) {
        said.insert("inlineMessages".into(), lines);
    }
    if let Some(referred) = referred(ws, view, &placed, &ids)? {
        said.insert("referred".into(), referred);
    }
    if !frames.is_empty() {
        said.insert("frames".into(), Value::Array(frames));
    }
    let shown_boxes: Vec<&str> = scope
        .iter()
        .map(|s| s.id.as_str())
        .chain(placed.iter().map(|o| o.id.as_str()))
        .collect();
    let profiles = profiles_shown(ws, &shown_boxes, &ids)?;
    if !profiles.is_empty() {
        said.insert("profiles".into(), Value::Array(profiles));
    }
    if let (Some(kind), Some(scope)) = (boundary_kind, scope) {
        said.insert("boundary".into(), boundary(&ids, scope, kind, &members));
    }
    if let Some((found, _)) = &around {
        let kind = if found.kind == "softwareSystem" {
            "softwareSystem"
        } else {
            "container"
        };
        said.insert(
            "enclosing".into(),
            boundary(&ids, found, kind, &around_members),
        );
    }
    Ok((Value::Object(said), ids))
}

fn boundary(ids: &Ids, of: &ModelObject, kind: &str, members: &[&ModelObject]) -> Value {
    let mut said = Map::new();
    said.insert("id".into(), json!(ids.of_id(&of.id)));
    said.insert("kind".into(), json!(kind));
    said.insert("name".into(), json!(of.name));
    let members: Vec<String> = members.iter().map(|o| ids.of_id(&o.id)).collect();
    said.insert("members".into(), json!(members));
    if let Some(uml) = of.uml.as_ref().filter(|u| crate::event::truthy(Some(u))) {
        said.insert("uml".into(), uml.clone());
    }
    Value::Object(said)
}

/// `communicationOutline`: what a communication diagram's lines do not say of its interaction.
fn communication_outline(interaction: &Value, ids: &Ids) -> Result<Value, Fault> {
    crate::interactions::shaped(interaction)?;
    let numbers = crate::communication::message_numbers(interaction);
    fn items(fragments: &[Value], numbers: &HashMap<String, String>, ids: &Ids) -> Vec<Value> {
        fragments
            .iter()
            .map(|fragment| {
                let mut said = Map::new();
                if fragment.get("kind").is_some() {
                    let id = fragment
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or_default();
                    if let Some(number) = numbers.get(id) {
                        said.insert("message".into(), json!(number));
                    }
                    said.insert("kind".into(), fragment["kind"].clone());
                    if let Some(operation) = fragment.get("operation") {
                        said.insert("operation".into(), operation.clone());
                    }
                    return Value::Object(said);
                }
                if let Some(operator) = fragment.get("operator") {
                    said.insert("operator".into(), operator.clone());
                }
                let operands: Vec<Value> =
                    crate::interactions::operands_of(fragment.as_object().expect("shaped"))
                        .iter()
                        .map(|operand| {
                            let mut one = Map::new();
                            if let Some(guard) = operand.get("guard") {
                                one.insert("guard".into(), guard.clone());
                            }
                            let inner = operand
                                .get("fragments")
                                .and_then(Value::as_array)
                                .map_or(&[][..], Vec::as_slice);
                            one.insert(
                                "fragments".into(),
                                Value::Array(items(inner, numbers, ids)),
                            );
                            Value::Object(one)
                        })
                        .collect();
                said.insert("operands".into(), Value::Array(operands));
                if let Some(text) = fragment.get("text") {
                    said.insert("text".into(), text.clone());
                }
                if let Some(Value::Array(covers)) = fragment.get("covers") {
                    said.insert(
                        "covers".into(),
                        Value::Array(covers.iter().map(|c| ids.of_value(c)).collect()),
                    );
                }
                Value::Object(said)
            })
            .collect()
    }
    let lifelines: Vec<Value> = crate::interactions::lifelines_of(interaction)
        .iter()
        .map(|l| l.get("object").map_or(Value::Null, |o| ids.of_value(o)))
        .collect();
    let fragments = items(
        crate::interactions::fragments_of(interaction),
        &numbers,
        ids,
    );
    Ok(json!({ "lifelines": lifelines, "fragments": fragments }))
}

/// `withInlineMessages`: the lines of each inline interaction among the boxes, by their ids in the diagram.
fn inline_messages(ws: &Workspace, boxes: &[&ModelObject], ids: &Ids) -> Option<Value> {
    let mut names: HashMap<&str, &str> = HashMap::new();
    for o in ws.model.objects.iter().rev() {
        names.insert(&o.id, &o.name);
    }
    let mut lines = Map::new();
    for b in boxes {
        if metaclass(b) != Some("Interaction") {
            continue;
        }
        let named = b
            .uml
            .as_ref()
            .and_then(|u| u.get("interaction"))
            .and_then(Value::as_str);
        let said = crate::scene::cards::inline_message_lines(ws, named, &names);
        if !said.is_empty() {
            lines.insert(ids.of_id(&b.id), json!(said));
        }
    }
    (!lines.is_empty()).then_some(Value::Object(lines))
}

/// `interactionByIds`: the interaction with its lifelines named by the diagram's ids.
fn interaction_by_ids(interaction: &Value, ids: &Ids) -> Value {
    fn renamed(items: &[Value], ids: &Ids) -> Vec<Value> {
        items
            .iter()
            .map(|item| {
                let mut said = item.as_object().cloned().unwrap_or_default();
                if item.get("kind").is_some() {
                    for key in ["from", "to"] {
                        let to = ids.of_value(item.get(key).unwrap_or(&Value::Null));
                        if item.get(key).is_some() {
                            said.insert(key.into(), to);
                        }
                    }
                    return Value::Object(said);
                }
                let operands: Vec<Value> =
                    crate::interactions::operands_of(item.as_object().expect("shaped"))
                        .iter()
                        .map(|operand| {
                            let mut one = operand.as_object().cloned().unwrap_or_default();
                            let inner = operand
                                .get("fragments")
                                .and_then(Value::as_array)
                                .map_or(&[][..], Vec::as_slice);
                            one.insert("fragments".into(), Value::Array(renamed(inner, ids)));
                            Value::Object(one)
                        })
                        .collect();
                said.insert("operands".into(), Value::Array(operands));
                if let Some(Value::Array(covers)) = item.get("covers") {
                    said.insert(
                        "covers".into(),
                        Value::Array(covers.iter().map(|c| ids.of_value(c)).collect()),
                    );
                }
                Value::Object(said)
            })
            .collect()
    }
    let lifelines: Vec<Value> = crate::interactions::lifelines_of(interaction)
        .iter()
        .map(|l| {
            let mut one = l.as_object().cloned().unwrap_or_default();
            if let Some(object) = l.get("object") {
                one.insert("object".into(), ids.of_value(object));
            }
            Value::Object(one)
        })
        .collect();
    let mut said = Map::new();
    said.insert("lifelines".into(), Value::Array(lifelines));
    said.insert(
        "fragments".into(),
        Value::Array(renamed(crate::interactions::fragments_of(interaction), ids)),
    );
    for key in ["stateChanges", "timeConstraints"] {
        let Some(Value::Array(items)) = interaction.get(key) else {
            continue;
        };
        let items: Vec<Value> = items
            .iter()
            .map(|item| {
                let mut one = item.as_object().cloned().unwrap_or_default();
                let lifeline = ids.of_value(item.get("lifeline").unwrap_or(&Value::Null));
                if item.get("lifeline").is_some() {
                    one.insert("lifeline".into(), lifeline);
                }
                Value::Object(one)
            })
            .collect();
        said.insert(key.into(), Value::Array(items));
    }
    Value::Object(said)
}

/// `withReferred`: the interactions the boxes and the refs name, and those their refs name in turn.
fn referred(
    ws: &Workspace,
    view: &View,
    boxes: &[&ModelObject],
    ids: &Ids,
) -> Result<Option<Value>, Fault> {
    let there = |id: &str| ws.interactions.as_ref().and_then(|all| all.get(id));
    let mut named: Vec<(String, Value)> = Vec::new();
    let name = |named: &mut Vec<(String, Value)>, id: &str, by: Value| {
        if !named.iter().any(|(one, _)| one == id) {
            named.push((id.to_string(), by));
        }
    };
    let refs_of = |named: &mut Vec<(String, Value)>, interaction: &Value| -> Result<(), Fault> {
        crate::interactions::shaped(interaction)?;
        for fragment in
            crate::interactions::combined(crate::interactions::fragments_of(interaction))
        {
            if fragment.get("operator").and_then(Value::as_str) != Some("ref") {
                continue;
            }
            match fragment.get("interaction") {
                None => {}
                Some(Value::String(id)) => {
                    let by = fragment.get("text").cloned().unwrap_or_else(|| json!(id));
                    name(named, id, by);
                }
                Some(_) => return Err(unported("a ref whose interaction is no text")),
            }
        }
        Ok(())
    };
    for b in boxes {
        if !matches!(metaclass(b), Some("InteractionUse" | "Interaction")) {
            continue;
        }
        match b.uml.as_ref().and_then(|u| u.get("interaction")) {
            None => {}
            Some(Value::String(id)) => name(&mut named, id, json!(b.name)),
            Some(_) => return Err(unported("a node whose interaction is no text")),
        }
    }
    if let Some(id) = view.interaction.as_deref()
        && !crate::communication::is_communication_view(Some(view))
        && let Some(own) = there(id)
    {
        refs_of(&mut named, own)?;
    }
    let mut referred = Map::new();
    let mut at = 0;
    while at < named.len() {
        let (id, by) = named[at].clone();
        at += 1;
        let Some(interaction) = there(&id) else {
            continue;
        };
        crate::interactions::shaped(interaction)?;
        let lifelines = crate::interactions::lifelines_of(interaction);
        if lifelines.is_empty() && crate::interactions::fragments_of(interaction).is_empty() {
            continue;
        }
        refs_of(&mut named, interaction)?;
        let boxes: Vec<Value> = lifelines
            .iter()
            .map(|l| {
                let id = l.get("object").and_then(Value::as_str).unwrap_or_default();
                let found = object(ws, id);
                json!({
                    "id": ids.of_id(id),
                    "kind": found.map_or("box", |o| o.kind.as_str()),
                    "name": found.map_or(id, |o| o.name.as_str()),
                })
            })
            .collect();
        let name = crate::imported_interactions::interaction_name(ws, &id).map_or(by, |n| json!(n));
        referred.insert(
            id,
            json!({ "name": name, "boxes": boxes, "interaction": interaction_by_ids(interaction, ids) }),
        );
    }
    Ok((!referred.is_empty()).then_some(Value::Object(referred)))
}

/// `UML_METACLASS_GENERALS`: the metaclasses of UML a stereotype may extend, each with those it
/// specializes directly.
const METACLASS_GENERALS: &[(&str, &[&str])] = &[
    ("Element", &[]),
    ("Comment", &["Element"]),
    ("NamedElement", &["Element"]),
    ("PackageableElement", &["NamedElement"]),
    ("Namespace", &["NamedElement"]),
    ("RedefinableElement", &["NamedElement"]),
    ("TypedElement", &["NamedElement"]),
    ("Type", &["PackageableElement"]),
    ("Package", &["Namespace", "PackageableElement"]),
    ("Model", &["Package"]),
    ("Profile", &["Package"]),
    ("Classifier", &["Namespace", "RedefinableElement", "Type"]),
    ("StructuredClassifier", &["Classifier"]),
    ("BehavioredClassifier", &["Classifier"]),
    ("Class", &["BehavioredClassifier", "StructuredClassifier"]),
    ("Stereotype", &["Class"]),
    ("Interface", &["Classifier"]),
    ("DataType", &["Classifier"]),
    ("PrimitiveType", &["DataType"]),
    ("Enumeration", &["DataType"]),
    ("Actor", &["BehavioredClassifier"]),
    ("UseCase", &["BehavioredClassifier"]),
    ("Feature", &["RedefinableElement"]),
    ("Property", &["Feature", "TypedElement"]),
    ("Operation", &["Feature", "Namespace"]),
    ("Parameter", &["TypedElement"]),
    ("Relationship", &["Element"]),
    ("DirectedRelationship", &["Relationship"]),
    ("Association", &["Relationship", "Classifier"]),
    ("Extension", &["Association"]),
    ("Generalization", &["DirectedRelationship"]),
    (
        "Dependency",
        &["DirectedRelationship", "PackageableElement"],
    ),
    ("Abstraction", &["Dependency"]),
    ("Realization", &["Abstraction"]),
    ("Usage", &["Dependency"]),
    ("Include", &["DirectedRelationship", "NamedElement"]),
    ("Extend", &["DirectedRelationship", "NamedElement"]),
    ("Vertex", &["NamedElement", "RedefinableElement"]),
    ("State", &["Namespace", "RedefinableElement", "Vertex"]),
    ("FinalState", &["State"]),
    ("Pseudostate", &["Vertex"]),
    ("Transition", &["Namespace", "RedefinableElement"]),
    ("ActivityNode", &["RedefinableElement"]),
    ("ExecutableNode", &["ActivityNode"]),
    ("Action", &["ExecutableNode"]),
    ("CallBehaviorAction", &["Action"]),
    ("OpaqueAction", &["Action"]),
    ("ObjectNode", &["ActivityNode", "TypedElement"]),
    ("CentralBufferNode", &["ObjectNode"]),
    ("ControlNode", &["ActivityNode"]),
    ("InitialNode", &["ControlNode"]),
    ("FinalNode", &["ControlNode"]),
    ("ActivityFinalNode", &["FinalNode"]),
    ("FlowFinalNode", &["FinalNode"]),
    ("DecisionNode", &["ControlNode"]),
    ("MergeNode", &["ControlNode"]),
    ("ForkNode", &["ControlNode"]),
    ("JoinNode", &["ControlNode"]),
    ("ActivityEdge", &["RedefinableElement"]),
    ("ControlFlow", &["ActivityEdge"]),
    ("ObjectFlow", &["ActivityEdge"]),
    ("Component", &["Class"]),
    ("Port", &["Property"]),
    ("Connector", &["Feature"]),
    ("DeploymentTarget", &["NamedElement"]),
    ("DeployedArtifact", &["NamedElement"]),
    ("Node", &["Class", "DeploymentTarget"]),
    ("Device", &["Node"]),
    ("ExecutionEnvironment", &["Node"]),
    ("Artifact", &["Classifier", "DeployedArtifact"]),
    ("Manifestation", &["Abstraction"]),
    ("Deployment", &["Dependency"]),
    ("CommunicationPath", &["Association"]),
    ("PackageImport", &["DirectedRelationship"]),
    ("PackageMerge", &["DirectedRelationship"]),
    (
        "InstanceSpecification",
        &["DeploymentTarget", "PackageableElement", "DeployedArtifact"],
    ),
    ("ProfileApplication", &["DirectedRelationship"]),
    ("InteractionFragment", &["NamedElement"]),
    ("InteractionUse", &["InteractionFragment"]),
    ("Behavior", &["Class"]),
    ("Interaction", &["Behavior", "InteractionFragment"]),
    ("Constraint", &["PackageableElement"]),
];

pub(crate) fn generals(metaclass: &str) -> Option<&'static [&'static str]> {
    METACLASS_GENERALS
        .iter()
        .find(|(name, _)| *name == metaclass)
        .map(|(_, up)| *up)
}

/// `isUmlMetaclassName`: whether a name is a metaclass of UML a stereotype may extend.
pub(crate) fn is_uml_metaclass(name: &str) -> bool {
    generals(name).is_some()
}

/// `specializes`: whether `metaclass` is `general` or a kind of it, however far down.
pub(crate) fn specializes(metaclass: &str, general: &str) -> bool {
    let Some(up) = generals(metaclass) else {
        return false;
    };
    metaclass == general || up.iter().any(|one| specializes(one, general))
}

/// `profileAppliedAt`: whether a profile is applied where a box is.
pub(crate) fn applied_at(ws: &Workspace, profile: &Profile, id: &str) -> bool {
    if profile.applied {
        return true;
    }
    let mut by_id: HashMap<&str, &ModelObject> = HashMap::new();
    for o in &ws.model.objects {
        by_id.insert(&o.id, o);
    }
    let mut around: Vec<&str> = Vec::new();
    let mut at = Some(id);
    while let Some(here) = at {
        if around.contains(&here) {
            break;
        }
        around.push(here);
        at = by_id.get(here).and_then(|o| o.parent.as_deref());
    }
    profile
        .applied_to
        .iter()
        .any(|one| around.contains(&one.as_str()))
}

/// `stereotypeFor`: the stereotype a stereotype's name on a box means.
pub(crate) fn stereotype_for<'p>(
    ws: &Workspace,
    id: &str,
    name: &str,
    profiles: &'p [Profile],
) -> Option<&'p Stereotype> {
    let wanted = crate::js::trim(name);
    let metaclass = ws
        .model
        .objects
        .iter()
        .find(|o| o.id == id)
        .and_then(|o| o.uml.as_ref()?.get("metaclass")?.as_str())
        .unwrap_or("Class");
    let mut best: Option<(&Stereotype, u8)> = None;
    for profile in profiles {
        for stereotype in profile.stereotypes.iter().filter(|s| s.name == wanted) {
            let extends = stereotype
                .extends
                .iter()
                .any(|(general, _)| specializes(metaclass, general));
            let score = u8::from(extends) * 2 + u8::from(applied_at(ws, profile, id));
            if best.is_none_or(|(_, top)| score > top) {
                best = Some((stereotype, score));
            }
        }
    }
    best.map(|(found, _)| found)
}

/// `profilesShown`: the profiles a diagram writes, by the diagram's ids.
fn profiles_shown(ws: &Workspace, shown: &[&str], ids: &Ids) -> Result<Vec<Value>, Fault> {
    let profiles = profiles_of(ws);
    let on: HashSet<&str> = shown.iter().copied().collect();
    let mut used: HashSet<String> = profiles
        .iter()
        .filter(|p| {
            on.contains(p.id.as_str())
                || p.stereotypes.iter().any(|s| on.contains(s.id.as_str()))
                || p.metaclasses.iter().any(|(id, _)| on.contains(id.as_str()))
        })
        .map(|p| p.id.clone())
        .collect();
    for id in shown {
        let Some(found) = ws.model.objects.iter().find(|o| o.id == *id) else {
            continue;
        };
        let names = match found.uml.as_ref().and_then(|u| u.get("stereotypes")) {
            None | Some(Value::Null) => continue,
            Some(Value::Array(names)) => names,
            Some(_) => return Err(unported("stereotypes that are no list")),
        };
        for name in names {
            let Value::String(name) = name else {
                return Err(unported("a stereotype that is no text"));
            };
            if let Some(stereotype) = stereotype_for(ws, id, name, &profiles) {
                used.insert(stereotype.profile.clone());
            }
        }
    }
    let mapped = |id: &str| {
        if id == LOOSE_PROFILE_ID {
            id.to_string()
        } else {
            ids.of_id(id)
        }
    };
    Ok(profiles
        .iter()
        .filter(|p| used.contains(&p.id))
        .map(|p| {
            let stereotypes: Vec<Value> = p
                .stereotypes
                .iter()
                .map(|s| {
                    let extends: Vec<Value> = s
                        .extends
                        .iter()
                        .map(|(metaclass, reference)| json!({ "metaclass": metaclass, "reference": ids.of_id(reference) }))
                        .collect();
                    json!({
                        "id": ids.of_id(&s.id),
                        "name": s.name,
                        "profile": mapped(&s.profile),
                        "tags": s.tags,
                        "extends": extends,
                        "constraints": s.constraints,
                    })
                })
                .collect();
            let metaclasses: Vec<Value> = p
                .metaclasses
                .iter()
                .map(|(id, name)| json!({ "id": ids.of_id(id), "name": name }))
                .collect();
            let applied_to: Vec<String> = p.applied_to.iter().map(|id| ids.of_id(id)).collect();
            json!({
                "id": mapped(&p.id),
                "name": p.name,
                "applied": p.applied,
                "appliedTo": applied_to,
                "stereotypes": stereotypes,
                "metaclasses": metaclasses,
            })
        })
        .collect())
}
