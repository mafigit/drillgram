//! What the reading tools answer (apps/web lib/agentEditor.ts): `read_diagram` and
//! `read_workspace`, with the summary of a view (`viewSummary`), the steps of a flow (`stepsOf`),
//! the interaction of a sequence, communication or timing diagram (`interactionOf`), the profiles
//! (`profilesOf`) and the key of the open view (`keyNow`).

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::{Answered, Fault, Opened, Session};
use crate::boxes::{object, step_ends};
use crate::js;
use crate::model::{ModelObject, View, Workspace};
use crate::scene::Scene;
use crate::text::{Measure, Role};

fn value<T: serde::Serialize>(of: &T) -> Value {
    serde_json::to_value(of).expect("it is JSON")
}

/// `viewSummary`: a view as an agent reads it.
pub(crate) fn view_summary(ws: &Workspace, of: &View) -> Result<Value, Fault> {
    let mut said = Map::new();
    said.insert("id".into(), json!(of.id));
    if let Some(name) = &of.name {
        said.insert("name".into(), json!(name));
    }
    if let Some(scope) = &of.scope {
        said.insert("scope".into(), json!(scope));
    }
    said.insert(
        "title".into(),
        json!(crate::sysml_layout::view_title(ws, of)),
    );
    let kind = if of.flow.is_some() {
        "flow"
    } else if of.interaction.is_some() {
        "interaction"
    } else if of.context.is_some() {
        "context"
    } else {
        "view"
    };
    said.insert("kind".into(), json!(kind));
    if let Some(interaction) = &of.interaction {
        said.insert("interaction_id".into(), json!(interaction));
    }
    if let Some(context) = &of.context {
        said.insert("context_of".into(), json!(context));
    }
    if let Some(notation) = of.notation.as_deref().filter(|n| !n.is_empty()) {
        said.insert("notation".into(), json!(notation));
    }
    if let Some((_, shown)) = crate::opened::enclosing_switch(ws, of) {
        said.insert("enclosing".into(), json!(shown));
    }
    if let Some(kind) = crate::scene::view_type(ws, of) {
        said.insert("diagram_type".into(), json!(kind));
    }
    said.insert(
        "diagram_title".into(),
        json!(crate::scene::diagram_title(ws, of)),
    );
    if let Some(style) = crate::flow_lines::flow_style(Some(of)) {
        said.insert("style".into(), json!(style));
    }
    if let Some(sysml) = &of.sysml {
        said.insert("sysml".into(), sysml.clone());
    }
    Ok(Value::Object(said))
}

/// `stepsOf`: the steps of a flow, numbered, each with its relationship and its ends.
pub(crate) fn steps_of(ws: &Workspace, of: &View) -> Vec<Value> {
    let Some(flow) = &of.flow else {
        return Vec::new();
    };
    flow.steps
        .iter()
        .enumerate()
        .map(|(i, step)| {
            let mut said = Map::new();
            said.insert("id".into(), json!(step.id));
            said.insert("number".into(), json!(i + 1));
            said.insert("relationship_id".into(), json!(step.connection));
            if let Some((from, to)) = step_ends(ws, step) {
                said.insert("from".into(), json!(from));
                said.insert("to".into(), json!(to));
            }
            said.insert("text".into(), json!(step.text));
            if let Some(technology) = step.technology.as_deref().filter(|t| !t.is_empty()) {
                said.insert("technology".into(), json!(technology));
            }
            if step.reverse == Some(true) {
                said.insert("reverse".into(), json!(true));
            }
            Value::Object(said)
        })
        .collect()
}

/// A box as the reads give it: where it is deployed (`deployed_in`), the decisions about it.
fn box_read(ws: &Workspace, deployments: &crate::opened::Deployments, o: &ModelObject) -> Value {
    let mut said = value(o);
    let nodes = deployments.nodes_of(&o.id);
    if !nodes.is_empty() {
        said["deployed_in"] = json!(nodes);
    }
    let numbers: Vec<f64> = ws
        .decisions
        .iter()
        .flatten()
        .filter(|d| d.boxes.as_ref().is_some_and(|b| b.contains(&o.id)))
        .map(|d| d.number)
        .collect();
    if !numbers.is_empty() {
        said["decisions"] = json!(numbers);
    }
    said
}

/// `workspaceSources`: the source workspaces, each once, with their latest names.
pub(crate) fn workspace_sources(ws: &Workspace) -> Vec<Value> {
    let mut found: indexmap::IndexMap<&str, &str> = indexmap::IndexMap::new();
    let links = ws
        .model
        .objects
        .iter()
        .flat_map(|o| o.sources.iter().flatten())
        .chain(
            ws.model
                .connections
                .iter()
                .flat_map(|c| c.sources.iter().flatten()),
        );
    for link in links {
        found.insert(&link.workspace, &link.workspace_name);
    }
    found
        .into_iter()
        .map(|(workspace, name)| json!({ "workspace": workspace, "name": name }))
        .collect()
}

/// A profile of the workspace (`UmlProfile`).
pub(crate) struct Profile {
    pub id: String,
    pub name: String,
    pub applied: bool,
    pub applied_to: Vec<String>,
    pub stereotypes: Vec<Stereotype>,
    pub metaclasses: Vec<(String, String)>,
}

#[derive(Clone)]
pub(crate) struct Stereotype {
    pub id: String,
    pub name: String,
    pub profile: String,
    pub tags: Value,
    /// The metaclasses it extends and their boxes.
    pub extends: Vec<(String, String)>,
    pub constraints: Vec<Value>,
}

pub(crate) const LOOSE_PROFILE_ID: &str = "drillgram-stereotypes";

fn metaclass(o: &ModelObject) -> Option<&str> {
    o.uml.as_ref()?.get("metaclass")?.as_str()
}

/// `profilesOf`: the profiles, in the order of the model; the workspace's own last.
pub(crate) fn profiles_of(ws: &Workspace) -> Vec<Profile> {
    let by_id: HashMap<&str, &ModelObject> = ws
        .model
        .objects
        .iter()
        .map(|o| (o.id.as_str(), &**o))
        .collect();
    let profile_around = |id: &str| -> Option<String> {
        let mut seen = HashSet::new();
        let mut at = by_id.get(id).and_then(|o| o.parent.clone());
        while let Some(here) = at {
            if !seen.insert(here.clone()) {
                break;
            }
            let found = by_id.get(here.as_str());
            if found.and_then(|o| metaclass(o)) == Some("Profile") {
                return Some(here);
            }
            at = found.and_then(|o| o.parent.clone());
        }
        None
    };
    let typed = |c: &crate::model::Connection| {
        c.uml
            .as_ref()
            .and_then(|u| u.get("metaclass"))
            .and_then(Value::as_str)
            .map(str::to_string)
    };
    let mut profiles: indexmap::IndexMap<String, Profile> = indexmap::IndexMap::new();
    for o in &ws.model.objects {
        if metaclass(o) != Some("Profile") {
            continue;
        }
        let mut applied_to: Vec<String> = Vec::new();
        for c in &ws.model.connections {
            if c.to == o.id
                && typed(c).as_deref() == Some("ProfileApplication")
                && !applied_to.contains(&c.from)
            {
                applied_to.push(c.from.clone());
            }
        }
        let applied = o.uml.as_ref().and_then(|u| u.get("applied")) == Some(&Value::Bool(true));
        profiles.insert(
            o.id.clone(),
            Profile {
                id: o.id.clone(),
                name: o.name.clone(),
                applied,
                applied_to,
                stereotypes: Vec::new(),
                metaclasses: Vec::new(),
            },
        );
    }
    let reference = |profile: &mut Profile, id: &str| {
        if let Some(found) = by_id.get(id)
            && !profile.metaclasses.iter().any(|(one, _)| one == id)
        {
            profile
                .metaclasses
                .push((id.to_string(), found.name.clone()));
        }
    };
    for o in &ws.model.objects {
        if metaclass(o) == Some("Metaclass") {
            if let Some(around) = profile_around(&o.id) {
                reference(profiles.get_mut(&around).expect("a profile"), &o.id);
            }
            continue;
        }
        if metaclass(o) != Some("Stereotype") {
            continue;
        }
        let key = profile_around(&o.id)
            .filter(|id| profiles.contains_key(id))
            .unwrap_or_else(|| LOOSE_PROFILE_ID.to_string());
        let profile = profiles.entry(key).or_insert_with(|| Profile {
            id: LOOSE_PROFILE_ID.into(),
            name: "Stereotypes".into(),
            applied: true,
            applied_to: Vec::new(),
            stereotypes: Vec::new(),
            metaclasses: Vec::new(),
        });
        let mut extended: Vec<(String, String)> = Vec::new();
        for c in &ws.model.connections {
            let target = by_id.get(c.to.as_str());
            if c.from != o.id
                || typed(c).as_deref() != Some("Extension")
                || target.and_then(|t| metaclass(t)) != Some("Metaclass")
            {
                continue;
            }
            let target = target.expect("a target");
            let named = js::trim(&target.name).to_string();
            if extended.iter().any(|(one, _)| *one == named) {
                continue;
            }
            extended.push((named, target.id.clone()));
            reference(profile, &target.id);
        }
        let constraints = ws
            .model
            .objects
            .iter()
            .filter(|c| {
                c.parent.as_deref() == Some(o.id.as_str()) && metaclass(c) == Some("Constraint")
            })
            .filter_map(|c| c.uml.as_ref()?.get("specification").cloned())
            .collect();
        let profile_id = profile.id.clone();
        profile.stereotypes.push(Stereotype {
            id: o.id.clone(),
            name: js::trim(&o.name).to_string(),
            profile: profile_id,
            tags: o
                .uml
                .as_ref()
                .and_then(|u| u.get("attributes"))
                .filter(|a| !a.is_null())
                .cloned()
                .unwrap_or_else(|| json!([])),
            extends: extended,
            constraints,
        });
    }
    // The workspace's own profile comes last, as it is written last.
    let own = profiles.shift_remove(LOOSE_PROFILE_ID);
    profiles.into_values().chain(own).collect()
}

/// `profilesNow`: the profiles as an agent reads them.
pub(crate) fn profiles_read(ws: &Workspace) -> Vec<Value> {
    profiles_of(ws)
        .into_iter()
        .map(|profile| {
            let mut said = Map::new();
            said.insert("id".into(), json!(profile.id));
            said.insert("name".into(), json!(profile.name));
            said.insert("applied".into(), json!(profile.applied));
            if !profile.applied_to.is_empty() {
                said.insert("applied_to".into(), json!(profile.applied_to));
            }
            if let Some(inside) = crate::opened::find_view_inside(ws, &profile.id) {
                said.insert("view_id".into(), json!(inside.id));
            }
            let stereotypes: Vec<Value> = profile
                .stereotypes
                .iter()
                .map(|one| {
                    let extends: Vec<&str> = one.extends.iter().map(|(m, _)| m.as_str()).collect();
                    json!({ "id": one.id, "name": one.name, "extends": extends, "tags": one.tags })
                })
                .collect();
            said.insert("stereotypes".into(), json!(stereotypes));
            Value::Object(said)
        })
        .collect()
}

/// `read_workspace`.
pub(crate) fn read_workspace(session: &mut Session) -> Answered {
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let deployments = crate::opened::Deployments::of(ws);
    let mut views = Vec::new();
    for item in &ws.views {
        let mut said = view_summary(ws, item)?;
        if item.flow.is_some() {
            said["steps"] = json!(steps_of(ws, item));
        }
        if let Some(left_off) = &item.left_off {
            said["left_off"] = json!(left_off);
        }
        views.push(said);
    }
    Ok(json!({
        "active_view_id": opened.view_id,
        "sources": workspace_sources(ws),
        "boxes": ws.model.objects.iter().map(|o| box_read(ws, &deployments, o)).collect::<Vec<_>>(),
        "relationships": value(&ws.model.connections),
        "tag_groups": ws.tags.as_ref().map_or_else(|| json!([]), value),
        "profiles": profiles_read(ws),
        "views": views,
    }))
}

/// What the session's reader leaves out and looks through.
pub(super) fn reader_of(session: &Session, ws: &Workspace) -> crate::scene::cards::Reader {
    let lens = &session.lens;
    crate::scene::cards::Reader {
        hidden: hidden_of(ws, lens),
        notes_hidden: session.notes_hidden,
        perspective: ws
            .tags
            .iter()
            .flatten()
            .find(|group| Some(&group.id) == lens.perspective.as_ref())
            .cloned(),
    }
}

/// What the open view's scene is made from (`sceneInputOf`): the session's lens, its notes and
/// lock, the client's routes and icon titles, the labels measured by the core.
pub(crate) fn with_scene_input<T>(
    session: &Session,
    opened: &Opened,
    measure: &Measure,
    made: impl FnOnce(&crate::scene::SceneInput) -> T,
) -> T {
    let ws = &opened.workspace;
    let label_size = |text: &str| {
        let width = measure.width(Role::Label, text);
        crate::scene::label_box(if width.is_finite() { width } else { 0.0 })
    };
    let titles = &session.platform.icon_titles;
    let icon_title = |name: &str| {
        titles
            .get(name)
            .cloned()
            .unwrap_or_else(|| name.to_string())
    };
    let icon_ratio = |name: &str| crate::wasm::ratio_of(&session.platform.icon_ratios, name);
    let input = crate::scene::SceneInput {
        reader: reader_of(session, ws),
        label_size: &label_size,
        routes: session.platform.routes.clone(),
        frame_routes: session.platform.frame_routes.clone(),
        icon_title: &icon_title,
        icon_ratio: &icon_ratio,
        locked: session.locked,
    };
    made(&input)
}

/// The scene of the open view as the session's reader sees it (`exportScene`).
pub(crate) fn scene_of(
    session: &Session,
    opened: &Opened,
    measure: &Measure,
) -> Result<Scene, Fault> {
    with_scene_input(session, opened, measure, |input| {
        Ok(crate::scene::scene_of_view(
            &opened.workspace,
            &opened.view_id,
            input,
        )?)
    })
}

/// `hiddenOf`: the boxes the reader's focus and hidden tags leave out (J12).
pub(super) fn hidden_of(ws: &Workspace, lens: &super::Lens) -> HashSet<String> {
    if lens.focus.is_empty() && lens.hidden.is_empty() {
        return HashSet::new();
    }
    let known: HashSet<&str> = ws
        .tags
        .iter()
        .flatten()
        .flat_map(|group| group.tags.iter().map(|tag| tag.id.as_str()))
        .collect();
    let focus: Vec<&str> = lens
        .focus
        .iter()
        .map(String::as_str)
        .filter(|id| known.contains(id))
        .collect();
    ws.model
        .objects
        .iter()
        .filter(|o| {
            let has: HashSet<&str> = o.tags.iter().flatten().map(String::as_str).collect();
            if !focus.is_empty() && !focus.iter().any(|id| has.contains(id)) {
                return true;
            }
            lens.hidden
                .iter()
                .any(|id| known.contains(id.as_str()) && has.contains(id.as_str()))
        })
        .map(|o| o.id.clone())
        .collect()
}

/// `keyNow`: the entries of the key of the open view, each with what the workspace says it means.
/// The key is the view's parts' (`keyOfScene`), with the badge of decisions on a card (J101),
/// which the scene's own key leaves out.
pub(crate) fn key_now(
    session: &Session,
    opened: &Opened,
    measure: &Measure,
) -> Result<Vec<Value>, Fault> {
    let ws = &opened.workspace;
    let mut key = with_scene_input(session, opened, measure, |input| -> Result<Value, Fault> {
        let parts = crate::scene::view_parts_of(ws, &opened.view_id, input)?;
        let about: HashSet<&str> = ws
            .decisions
            .iter()
            .flatten()
            .flat_map(|d| d.boxes.iter().flatten().map(String::as_str))
            .collect();
        let decided = parts
            .cards
            .iter()
            .any(|card| about.contains(card.id.as_str()));
        let mut key = parts.key;
        if let Some(map) = key.as_object_mut() {
            map.insert("decisions".into(), Value::Bool(decided));
        }
        Ok(key)
    })?;
    if !key.is_object() {
        key = json!({});
    }
    let meanings = ws.key.as_ref().map(|k| &k.meanings);
    Ok(crate::display::key::key_list(&key)
        .into_iter()
        .map(|entry| {
            let mut said = Map::new();
            said.insert("id".into(), json!(entry.id));
            said.insert("label".into(), json!(entry.words));
            if let Some(meaning) = meanings
                .and_then(|m| m.get(&entry.id))
                .filter(|m| !m.is_empty())
            {
                said.insert("meaning".into(), json!(meaning));
            }
            Value::Object(said)
        })
        .collect())
}

/// `read_diagram`: the open view, as the diagram the formats write and as the editor holds it.
pub(crate) fn read_diagram(session: &mut Session, measure: &Measure) -> Answered {
    let opened = session.opened()?;
    let ws = &opened.workspace;
    let view = opened.view();
    let Value::Object(mut said) = super::diagram::diagram_of_view(ws, view)? else {
        unreachable!("a diagram is an object")
    };
    let deployments = crate::opened::Deployments::of(ws);
    said.insert("view".into(), view_summary(ws, view)?);
    let boxes: Vec<Value> = ws
        .model
        .objects
        .iter()
        .filter(|o| view.positions.contains_key(&o.id))
        .map(|o| box_read(ws, &deployments, o))
        .collect();
    said.insert("boxes".into(), json!(boxes));
    said.insert("positions".into(), value(&view.positions));
    said.insert("usual_size".into(), value(&crate::boxes::CARD));
    said.insert(
        "sizes".into(),
        view.sizes.as_ref().map_or_else(|| json!({}), value),
    );
    said.insert(
        "groups".into(),
        view.groups.as_ref().map_or_else(|| json!([]), value),
    );
    said.insert(
        "attached".into(),
        view.attached.as_ref().map_or_else(|| json!({}), value),
    );
    if view.scope.is_some() {
        said.insert(
            "on_frame".into(),
            json!(crate::scene::frames::frame_ports(ws, view)),
        );
    }
    let shown: HashSet<&str> = view.connections.iter().map(String::as_str).collect();
    let connections: Vec<Value> = ws
        .model
        .connections
        .iter()
        .filter(|c| shown.contains(c.id.as_str()))
        .map(value)
        .collect();
    said.insert("connections".into(), json!(connections));
    if view.flow.is_some() {
        let style = crate::flow_lines::flow_style(Some(view));
        said.insert(
            "flow".into(),
            json!({ "style": style, "steps": steps_of(ws, view) }),
        );
    }
    if view.interaction.is_some() {
        match interaction_of(ws, view)? {
            Some(interaction) => said.insert("interaction".into(), interaction),
            None => said.remove("interaction"),
        };
    }
    said.insert("key".into(), json!(key_now(session, &opened, measure)?));
    let mut left_off = Vec::new();
    for id in view.left_off.iter().flatten() {
        let Some(found) = object(ws, id) else {
            return super::refused(format!("Unknown box: {id}."));
        };
        left_off.push(json!({ "id": id, "name": found.name }));
    }
    said.insert("left_off".into(), json!(left_off));
    Ok(Value::Object(said))
}

fn field<'v>(item: &'v Value, key: &str) -> Option<&'v Value> {
    item.get(key)
}

/// Each message in its row with the fragment and operand it is in (`placedMessages`), and every
/// combined fragment, outer first (`combinedFragments`).
pub(crate) struct Walked<'v> {
    pub messages: Vec<(&'v Value, Option<(&'v Value, usize)>)>,
    pub fragments: Vec<&'v Value>,
}

pub(crate) fn walked(interaction: &Value) -> Result<Walked<'_>, Fault> {
    let mut walked = Walked {
        messages: Vec::new(),
        fragments: Vec::new(),
    };
    fn walk<'v>(
        items: &'v Value,
        within: Option<(&'v Value, usize)>,
        out: &mut Walked<'v>,
    ) -> Result<(), Fault> {
        let Value::Array(items) = items else {
            return Err(Fault::Unported(
                "an interaction whose fragments are no list".into(),
            ));
        };
        for item in items {
            if item.get("kind").is_some() {
                out.messages.push((item, within));
                continue;
            }
            out.fragments.push(item);
            let Some(Value::Array(operands)) = item.get("operands") else {
                return Err(Fault::Unported(
                    "a fragment whose operands are no list".into(),
                ));
            };
            for (at, operand) in operands.iter().enumerate() {
                walk(
                    operand.get("fragments").unwrap_or(&Value::Null),
                    Some((item, at)),
                    out,
                )?;
            }
        }
        Ok(())
    }
    walk(
        interaction.get("fragments").unwrap_or(&Value::Null),
        None,
        &mut walked,
    )?;
    Ok(walked)
}

fn truthy(value: Option<&Value>) -> bool {
    crate::event::truthy(value)
}

/// `interactionOf`: the interaction of a sequence, communication or timing diagram as an agent reads it.
pub(crate) fn interaction_of(ws: &Workspace, of: &View) -> Result<Option<Value>, Fault> {
    let Some(id) = &of.interaction else {
        return Ok(None);
    };
    let Some(interaction) = ws.interactions.as_ref().and_then(|all| all.get(id)) else {
        return Ok(None);
    };
    crate::interactions::shaped(interaction)?;
    let Some(Value::Array(lifelines)) = interaction.get("lifelines") else {
        return Err(Fault::Unported(
            "an interaction whose lifelines are no list".into(),
        ));
    };
    let nested = crate::communication::message_numbers(interaction);
    let all = walked(interaction)?;
    let id_of = |item: &Value| item.get("id").and_then(Value::as_str).map(str::to_string);
    let mut messages = Vec::new();
    for (i, (m, within)) in all.messages.iter().enumerate() {
        let mut said = Map::new();
        said.insert("id".into(), field(m, "id").cloned().unwrap_or(Value::Null));
        said.insert("number".into(), json!(i + 1));
        if let Some(number) = id_of(m).and_then(|id| nested.get(&id).cloned()) {
            said.insert("nested_number".into(), json!(number));
        }
        for key in ["kind", "from", "to", "text"] {
            if let Some(v) = field(m, key) {
                said.insert(key.into(), v.clone());
            }
        }
        if truthy(field(m, "operation")) {
            said.insert("operation".into(), m["operation"].clone());
        }
        if truthy(field(m, "connection")) {
            said.insert("relationship_id".into(), m["connection"].clone());
        }
        if let Some(at) = field(m, "at") {
            said.insert("at".into(), at.clone());
        }
        if let Some((fragment, operand)) = within {
            said.insert(
                "fragment_id".into(),
                field(fragment, "id").cloned().unwrap_or(Value::Null),
            );
            said.insert("operand".into(), json!(operand + 1));
        }
        if let Some(gate) = field(m, "gate").filter(|g| truthy(Some(g))) {
            let mut on = Map::new();
            for key in ["end", "name"] {
                if let Some(v) = gate.get(key) {
                    on.insert(key.into(), v.clone());
                }
            }
            if let Some(r) = gate.get("ref") {
                on.insert("ref_id".into(), r.clone());
            }
            said.insert("gate".into(), Value::Object(on));
        }
        messages.push(Value::Object(said));
    }
    let mut fragments = Vec::new();
    for f in &all.fragments {
        let mut said = Map::new();
        said.insert("id".into(), field(f, "id").cloned().unwrap_or(Value::Null));
        if let Some(operator) = field(f, "operator") {
            said.insert("operator".into(), operator.clone());
        }
        let operands: Vec<Value> = f["operands"]
            .as_array()
            .expect("operands, walked")
            .iter()
            .map(|operand| {
                let mut one = Map::new();
                if truthy(operand.get("guard")) {
                    one.insert("guard".into(), operand["guard"].clone());
                }
                let ids: Vec<Value> = operand
                    .get("fragments")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter(|item| item.get("kind").is_some())
                    .map(|item| item.get("id").cloned().unwrap_or(Value::Null))
                    .collect();
                one.insert("message_ids".into(), json!(ids));
                Value::Object(one)
            })
            .collect();
        said.insert("operands".into(), json!(operands));
        for (key, as_key) in [
            ("text", "text"),
            ("interaction", "interaction_id"),
            ("covers", "covers"),
        ] {
            if truthy(field(f, key)) {
                said.insert(as_key.into(), f[key].clone());
            }
        }
        let is_ref = field(f, "operator").and_then(Value::as_str) == Some("ref");
        if is_ref && !truthy(field(f, "interaction")) {
            let text = match field(f, "text") {
                None => "",
                Some(Value::String(text)) => text.as_str(),
                Some(_) => return Err(Fault::Unported("a ref whose text is no text".into())),
            };
            said.insert(
                "no_interaction".into(),
                json!(crate::imported_interactions::why_ref_names_none(
                    ws,
                    text,
                    of.interaction.as_deref()
                )),
            );
        }
        if is_ref {
            let ref_id = field(f, "id");
            let gates: Vec<Value> = all
                .messages
                .iter()
                .filter_map(|(m, _)| {
                    let gate = m.get("gate").filter(|g| truthy(Some(g)))?;
                    (gate.get("ref") == ref_id).then(|| {
                        let direction = if gate.get("end").and_then(Value::as_str) == Some("to") {
                            "in"
                        } else {
                            "out"
                        };
                        let mut one = Map::new();
                        if let Some(name) = gate.get("name") {
                            one.insert("name".into(), name.clone());
                        }
                        one.insert("direction".into(), json!(direction));
                        if let Some(id) = m.get("id") {
                            one.insert("message_id".into(), id.clone());
                        }
                        Value::Object(one)
                    })
                })
                .collect();
            if !gates.is_empty() {
                said.insert("gates".into(), json!(gates));
            }
        }
        let id = field(f, "id");
        let around = all.fragments.iter().find(|outer| {
            outer["operands"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|operand| {
                    operand
                        .get("fragments")
                        .and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .any(|inner| inner.get("id") == id)
                })
        });
        if let Some(around) = around {
            said.insert(
                "fragment_id".into(),
                field(around, "id").cloned().unwrap_or(Value::Null),
            );
        }
        fragments.push(Value::Object(said));
    }
    let mut said = Map::new();
    said.insert("id".into(), json!(id));
    let objects: Vec<Value> = lifelines
        .iter()
        .map(|l| l.get("object").cloned().unwrap_or(Value::Null))
        .collect();
    said.insert("lifelines".into(), json!(objects));
    said.insert("messages".into(), json!(messages));
    said.insert("fragments".into(), json!(fragments));
    if of.notation.as_deref() == Some("umlTiming") {
        let timelines: Vec<Value> = lifelines
            .iter()
            .map(|l| {
                let style = l
                    .get("timeline")
                    .filter(|t| !t.is_null())
                    .cloned()
                    .unwrap_or_else(|| json!("state"));
                let mut one = Map::new();
                if let Some(object) = l.get("object") {
                    one.insert("lifeline_id".into(), object.clone());
                }
                one.insert("style".into(), style);
                Value::Object(one)
            })
            .collect();
        said.insert("timelines".into(), json!(timelines));
    }
    if truthy(interaction.get("stateChanges")) {
        let Some(Value::Array(changes)) = interaction.get("stateChanges") else {
            return Err(Fault::Unported("state changes that are no list".into()));
        };
        let changes: Vec<Value> = changes
            .iter()
            .map(|c| {
                let mut one = Map::new();
                for (key, as_key) in [
                    ("id", "id"),
                    ("lifeline", "lifeline_id"),
                    ("at", "at"),
                    ("state", "state"),
                ] {
                    if let Some(v) = c.get(key) {
                        one.insert(as_key.into(), v.clone());
                    }
                }
                Value::Object(one)
            })
            .collect();
        said.insert("state_changes".into(), json!(changes));
    }
    if truthy(interaction.get("timeConstraints")) {
        let Some(Value::Array(constraints)) = interaction.get("timeConstraints") else {
            return Err(Fault::Unported("time constraints that are no list".into()));
        };
        let constraints: Vec<Value> = constraints
            .iter()
            .map(|c| {
                let mut one = Map::new();
                for (key, as_key) in [
                    ("id", "id"),
                    ("lifeline", "lifeline_id"),
                    ("from", "from"),
                    ("to", "to"),
                    ("text", "text"),
                ] {
                    if let Some(v) = c.get(key) {
                        one.insert(as_key.into(), v.clone());
                    }
                }
                Value::Object(one)
            })
            .collect();
        said.insert("time_constraints".into(), json!(constraints));
    }
    Ok(Some(Value::Object(said)))
}
