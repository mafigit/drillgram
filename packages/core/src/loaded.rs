//! Workspaces that come whole: a checkpoint loaded in place of the workspace (`checkpointLoaded`),
//! the diagrams of this browser brought into an empty one (`workspaceBrought`), and the check
//! such a workspace passes as a saved one does: `parseWorkspace` with `upgrade`, `mended` and
//! `validateWorkspace` (all in `workspace.ts`).
//!
//! The reference checks the JSON itself. Here the JSON is read into the workspace first and
//! checked there: what does not read, or reads with less than it said (a key no field knows, a
//! `null`), is not ported, and so is what the core does not know (see `plain`) or a form of an
//! earlier version (`upgrade`). For the rest the checks are the reference's, one by one; the form
//! of UML, SysML and interactions is `valid.rs`'s, that of a drawing `svg_drawing.rs`'s.

use std::borrow::Cow;

use serde_json::Value;

use crate::boxes::{self, unported};
use crate::event::Applied;
use crate::frames;
use crate::icons;
use crate::interactions::interaction_after;
use crate::js::{length, same_name, trim};
use crate::key::MAX_KEY_MEANING;
use crate::model::{Flow, ModelObject, ROOT_VIEW_ID, View, Workspace};
use crate::opened;
use crate::quick::{HashMap, HashSet};
use crate::shared::Shared;
use crate::uml;
use crate::valid;

/// `MAX_ICONS`: the icons a card carries.
const MAX_ICONS: usize = 1;

/// The keys of a workspace `upgrade` keeps; others it leaves out.
const WORKSPACE_KEYS: &[&str] = &[
    "model",
    "views",
    "hints",
    "key",
    "tags",
    "decisions",
    "lastDecision",
    "interactions",
    "sysmlSources",
    "iconSets",
];

/// `checkpointLoaded`: the snapshot in place of the workspace, when it is one and another
/// (`sameWorkspace`).
pub fn load_checkpoint<'a>(
    ws: &'a Workspace,
    snapshot: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    match brought(snapshot)? {
        Some(loaded) if !same_workspace(&loaded, ws) => Ok(Cow::Owned(loaded)),
        _ => Ok(Cow::Borrowed(ws)),
    }
}

/// The fields whose value is a record: its order is part of it (`RECORDS` of `sameWorkspace.ts`).
const RECORDS: &[&str] = &[
    "positions",
    "sizes",
    "attached",
    "meanings",
    "interactions",
    "icons",
];

/// `sameWorkspace`: alike as JSON, whatever the order of the keys of their objects, but in the
/// order of each record.
pub fn same_workspace(a: &Workspace, b: &Workspace) -> bool {
    let json = |ws: &Workspace| serde_json::to_value(ws).expect("a workspace is JSON");
    a == b && same_but_order(&json(a), &json(b), false)
}

fn same_but_order(a: &Value, b: &Value, record: bool) -> bool {
    match (a, b) {
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same_but_order(a, b, false))
        }
        (Value::Object(a), Value::Object(b)) => {
            let inner = |key: &str| !record && RECORDS.contains(&key);
            a.len() == b.len()
                && if record {
                    a.iter()
                        .zip(b)
                        .all(|((ka, va), (kb, vb))| ka == kb && same_but_order(va, vb, false))
                } else {
                    a.iter().all(|(key, va)| {
                        b.get(key)
                            .is_some_and(|vb| same_but_order(va, vb, inner(key)))
                    })
                }
        }
        _ => a == b,
    }
}

/// `brought`: a workspace that came in an event, checked as one that was saved is; none when it
/// is no workspace (`parseWorkspace` refuses it).
pub fn brought(value: Option<&Value>) -> Applied<Option<Workspace>> {
    // `JSON.stringify(undefined)` is no JSON to parse.
    let Some(value) = value else {
        return Ok(None);
    };
    if !is_shaped(value) {
        return Ok(None);
    }
    let of_before;
    let value = if is_of_before(value) {
        of_before = upgraded(value)?;
        &of_before
    } else {
        value
    };
    let Some(read) = crate::js::read::<Workspace>(value) else {
        return Err(unported("a workspace the core does not read"));
    };
    let kept: serde_json::Map<String, Value> = value
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, _)| WORKSPACE_KEYS.contains(&key.as_str()))
        .map(|(key, v)| (key.clone(), v.clone()))
        .collect();
    let again = serde_json::to_value(&read).expect("a workspace is JSON");
    if !alike(&again, &Value::Object(kept)) {
        return Err(unported(
            "a workspace the core reads with less than it says",
        ));
    }
    if !crate::events::plain(&read) {
        return Err(unported("a workspace with what the core does not know"));
    }
    let ws = mended(read);
    Ok(is_valid(&ws).then_some(ws))
}

fn is_object(value: Option<&Value>) -> bool {
    matches!(value, Some(Value::Object(_)))
}

fn is_array(value: Option<&Value>) -> bool {
    matches!(value, Some(Value::Array(_)))
}

/// `parseWorkspace`'s first look: a model of lists, and views with places and connections.
fn is_shaped(value: &Value) -> bool {
    let Value::Object(ws) = value else {
        return false;
    };
    let model = ws.get("model");
    is_object(model)
        && is_array(model.and_then(|m| m.get("objects")))
        && is_array(model.and_then(|m| m.get("connections")))
        && match ws.get("views") {
            Some(Value::Array(views)) => views.iter().all(|view| {
                is_object(Some(view))
                    && is_object(view.get("positions"))
                    && is_array(view.get("connections"))
                    && view.get("sizes").is_none_or(|s| s.is_object())
            }),
            _ => false,
        }
}

/// What `upgrade` changes: a view with a C4 level, more icons than a card carries, an
/// interaction held by its view.
fn is_of_before(value: &Value) -> bool {
    let views = value["views"].as_array().into_iter().flatten();
    let objects = value["model"]["objects"].as_array().into_iter().flatten();
    views
        .clone()
        .any(|view| view.get("level").is_some() || is_object(view.get("interaction")))
        || objects
            .filter_map(|o| o.get("icons").and_then(Value::as_array))
            .any(|icons| icons.len() > MAX_ICONS)
}

/// `upgrade`: a workspace that a version of before 2026-12-03 saved, as this one has it. The start
/// view was called `context`; a view had a C4 level, and a system a System Context view besides the
/// view inside it, which goes; of up to six icons the first stays; and an interaction moves out of
/// its view into the workspace, by an id the view names (`interactionsApart`).
fn upgraded(value: &Value) -> Applied<Value> {
    let mut ws = value.clone();
    if let Some(objects) = ws["model"]["objects"].as_array_mut() {
        for icons in objects.iter_mut().filter_map(|o| o.get_mut("icons")) {
            if let Value::Array(icons) = icons {
                icons.truncate(MAX_ICONS);
            }
        }
    }
    let mut interactions = match ws.get("interactions") {
        Some(Value::Object(all)) => all.clone(),
        _ => serde_json::Map::new(),
    };
    let mut moved = false;
    if let Some(views) = ws["views"].as_array_mut() {
        let context = |view: &Value| view.get("level").and_then(Value::as_str) == Some("context");
        views.retain(|view| !(context(view) && view.get("scope").is_some()));
        for view in views {
            if context(view) && view["id"] == "context" {
                view["id"] = ROOT_VIEW_ID.into();
            }
            if let Value::Object(fields) = view {
                fields.shift_remove("level");
            }
            if is_object(view.get("interaction")) {
                let id = interaction_after(interactions.keys())?;
                interactions.insert(
                    id.clone(),
                    std::mem::replace(&mut view["interaction"], id.into()),
                );
                moved = true;
            }
        }
    }
    if moved {
        ws["interactions"] = Value::Object(interactions);
    }
    Ok(ws)
}

/// Whether two values are the same JSON: numbers by their value, the keys of objects in any order.
fn alike(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(a, b)| alike(a, b))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len()
                && x.iter()
                    .all(|(key, a)| y.get(key).is_some_and(|b| alike(a, b)))
        }
        _ => a == b,
    }
}

// ---------------------------------------------------------------------------------------------
// `mended`: what a version of the editor could save that this one takes without it.

/// `mended`: cards a view may not show, frames holding cards from outside the box and steps along
/// connections that are not there are left out, instead of the workspace being refused.
fn mended(saved: Workspace) -> Workspace {
    let freed = with_ports_off_themselves(saved);
    let ws = boxes::kept_left_off(Cow::Owned(with_deployments(freed))).into_owned();
    let objects: HashSet<&str> = ws.model.objects.iter().map(|o| o.id.as_str()).collect();
    let views: Vec<Shared<View>> = ws
        .views
        .iter()
        .map(|view| {
            let scope_known = view
                .scope
                .as_deref()
                .is_none_or(|scope| objects.contains(scope));
            let wrong: HashSet<String> = view
                .positions
                .keys()
                .filter(|id| {
                    objects.contains(id.as_str()) && scope_known && !opened::can_show(&ws, view, id)
                })
                .cloned()
                .collect();
            let outside: HashSet<String> = view
                .groups
                .iter()
                .flatten()
                .flat_map(|g| g.members.iter())
                .filter(|id| {
                    scope_known
                        && view.scope.is_some()
                        && objects.contains(id.as_str())
                        && !opened::holds(&ws, view, id)
                })
                .cloned()
                .collect();
            if wrong.is_empty() && outside.is_empty() {
                return with_known_steps(&ws, (**view).clone());
            }
            let groups = view.groups.as_deref().unwrap_or_default();
            if wrong.is_empty() {
                let framed = frames::with_groups(view, frames::without(groups, &outside));
                return with_known_steps(&ws, framed);
            }
            let mut kept = view.clone();
            kept.positions.retain(|id, _| !wrong.contains(id));
            kept.sizes = view.sizes.as_ref().and_then(|sizes| {
                let mut left = sizes.clone();
                left.retain(|id, _| !wrong.contains(id));
                (!left.is_empty()).then_some(left)
            });
            kept.connections.retain(|id| {
                ws.model
                    .connections
                    .iter()
                    .find(|c| &c.id == id)
                    .is_none_or(|c| !wrong.contains(&c.from) && !wrong.contains(&c.to))
            });
            let gone: HashSet<String> = wrong.union(&outside).cloned().collect();
            let framed = frames::with_groups(&kept, frames::without(groups, &gone));
            with_known_steps(&ws, framed)
        })
        .map(Shared::from)
        .collect();
    Workspace { views, ..ws }
}

/// `withPortsOffThemselves`: a port of a box that stands in or on it, as an import could make it
/// before 2026-12-23, is a part of nothing, and stuck on nothing.
fn with_ports_off_themselves(mut ws: Workspace) -> Workspace {
    let around: HashMap<&str, &str> = (ws.model.objects.iter())
        .filter_map(|o| Some((o.id.as_str(), o.parent.as_deref()?)))
        .collect();
    let on_itself = |port: &ModelObject| {
        let mut passed: HashSet<&str> = HashSet::default();
        let mut at = port.parent.as_deref();
        while let Some(id) = at.filter(|id| passed.insert(id)) {
            at = around.get(id).copied();
        }
        passed.contains(port.id.as_str())
    };
    let freed: HashSet<String> = (ws.model.objects.iter())
        .filter(|o| uml::is_port(Some(o)) && on_itself(o))
        .map(|o| o.id.clone())
        .collect();
    if freed.is_empty() {
        return ws;
    }
    for object in &mut ws.model.objects {
        if freed.contains(&object.id) {
            object.parent = None;
        }
    }
    for view in &mut ws.views {
        if let Some(attached) = &mut view.attached
            && attached.keys().any(|id| freed.contains(id))
        {
            attached.retain(|id, _| !freed.contains(id));
            if attached.is_empty() {
                view.attached = None;
            }
        }
    }
    ws
}

/// `withDeployments`: a first view inside a node saved before it listed what it deploys deploys
/// every container and software system on it, but those it put around its frame.
fn with_deployments(mut ws: Workspace) -> Workspace {
    let lists: Vec<(usize, Vec<String>)> = ws
        .views
        .iter()
        .enumerate()
        .filter(|(_, view)| {
            view.deployed.is_none()
                && view.name.is_none()
                && boxes::is_deployment_node(
                    view.scope.as_deref().and_then(|s| boxes::object(&ws, s)),
                )
        })
        .filter_map(|(i, view)| {
            let around: HashSet<&String> = view.around.iter().flatten().collect();
            let deployed: Vec<String> = view
                .positions
                .keys()
                .filter(|id| !around.contains(id) && opened::deploys(&ws, view, id))
                .cloned()
                .collect();
            (!deployed.is_empty()).then_some((i, deployed))
        })
        .collect();
    for (i, deployed) in lists {
        ws.views[i].deployed = Some(deployed);
    }
    ws
}

/// `withKnownSteps`: a flow without the steps along a connection that is not there, or whose ends
/// are no cards of it.
fn with_known_steps(ws: &Workspace, mut view: View) -> View {
    let Some(flow) = &view.flow else {
        return view;
    };
    let steps: Vec<_> = flow
        .steps
        .iter()
        .filter(|step| {
            ws.model
                .connections
                .iter()
                .find(|c| c.id == step.connection)
                .is_some_and(|c| {
                    view.positions.contains_key(&c.from) && view.positions.contains_key(&c.to)
                })
        })
        .cloned()
        .collect();
    if steps.len() != flow.steps.len() {
        view.flow = Some(Flow {
            steps,
            style: flow.style.clone(),
        });
    }
    view
}

// ---------------------------------------------------------------------------------------------
// `validateWorkspace`: whether a workspace is one the editor could have made.

/// `/^[A-Za-z_][A-Za-z0-9_]*$/`: the id of a box.
fn is_element_id(id: &str) -> bool {
    let mut chars = id.chars();
    matches!(chars.next(), Some('A'..='Z' | 'a'..='z' | '_'))
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// `isIconName`: an icon of the app's (`postgresql`) or of a set (`acme:billing`).
fn is_icon_name(name: &str) -> bool {
    let parts: Vec<&str> = name.split(':').collect();
    parts.len() <= 2
        && parts
            .iter()
            .all(|part| icons::is_icon_part(part) && length(part) <= icons::MAX_NAME)
}

/// A list of ids none of which comes twice, and some at all.
fn is_list_of_some(list: &[String]) -> bool {
    !list.is_empty() && list.iter().collect::<HashSet<_>>().len() == list.len()
}

fn is_filled(text: &str) -> bool {
    !trim(text).is_empty()
}

/// `validateWorkspace`, as a yes or no: the reference throws, and the load keeps what was.
pub(crate) fn is_valid(ws: &Workspace) -> bool {
    is_key_valid(ws)
        && are_tags_valid(ws)
        && are_decisions_valid(ws)
        && valid::sysml_sources_ok(ws)
        && are_icon_sets_valid(ws)
        && are_objects_valid(ws)
        && are_connections_valid(ws)
        && are_views_valid(ws)
        && valid::interactions_ok(ws)
}

fn is_key_valid(ws: &Workspace) -> bool {
    ws.key.as_ref().is_none_or(|key| {
        key.meanings
            .values()
            .all(|m| is_filled(m) && length(m) <= MAX_KEY_MEANING)
    })
}

/// `validateTags`.
fn are_tags_valid(ws: &Workspace) -> bool {
    let mut group_of_tag: HashMap<&str, &str> = HashMap::default();
    if let Some(groups) = &ws.tags {
        if groups.is_empty() {
            return false;
        }
        let mut ids: HashSet<&str> = HashSet::default();
        let mut names: Vec<&str> = Vec::new();
        for group in groups {
            if group.id.is_empty() || !is_filled(&group.name) {
                return false;
            }
            if !ids.insert(&group.id) || names.iter().any(|n| same_name(n, &group.name)) {
                return false;
            }
            names.push(&group.name);
            let mut tag_names: Vec<&str> = Vec::new();
            for tag in &group.tags {
                if tag.id.is_empty() || !is_filled(&tag.name) {
                    return false;
                }
                if group_of_tag.contains_key(tag.id.as_str())
                    || tag_names.iter().any(|n| same_name(n, &tag.name))
                {
                    return false;
                }
                group_of_tag.insert(&tag.id, &group.id);
                tag_names.push(&tag.name);
            }
        }
    }
    ws.model.objects.iter().all(|object| {
        let Some(tags) = &object.tags else {
            return true;
        };
        let mut groups: HashSet<&str> = HashSet::default();
        !tags.is_empty()
            && tags.iter().all(|id| {
                group_of_tag
                    .get(id.as_str())
                    .is_some_and(|group| groups.insert(group))
            })
    })
}

/// `validateDecisions`.
fn are_decisions_valid(ws: &Workspace) -> bool {
    let whole = |n: f64| n.fract() == 0.0 && n >= 1.0;
    if ws.last_decision.is_some_and(|last| !whole(last)) {
        return false;
    }
    let Some(decisions) = &ws.decisions else {
        return true;
    };
    let objects: HashSet<&str> = ws.model.objects.iter().map(|o| o.id.as_str()).collect();
    let connections: HashSet<&str> = ws.model.connections.iter().map(|c| c.id.as_str()).collect();
    let ids = |list: &Option<Vec<String>>, known: &HashSet<&str>| {
        list.as_ref().is_none_or(|list| {
            is_list_of_some(list) && list.iter().all(|id| known.contains(id.as_str()))
        })
    };
    let text = |said: &Option<String>| said.as_ref().is_none_or(|s| !s.is_empty());
    // Numbers are whole here, so their bits tell them apart.
    let mut numbers: HashSet<u64> = HashSet::default();
    for d in decisions {
        if !whole(d.number) || !numbers.insert(d.number.to_bits()) {
            return false;
        }
        if ws.last_decision.is_some_and(|last| d.number > last) {
            return false;
        }
        if !is_filled(&d.title)
            || !crate::decisions::is_status(&d.status)
            || !crate::decisions::is_day(&d.date)
        {
            return false;
        }
        if ![&d.context, &d.decision, &d.consequences]
            .into_iter()
            .all(text)
            || !ids(&d.boxes, &objects)
            || !ids(&d.connections, &connections)
        {
            return false;
        }
    }
    decisions.iter().all(|d| {
        d.superseded_by.is_none_or(|by| {
            d.status == "superseded" && by != d.number && numbers.contains(&by.to_bits())
        })
    })
}

/// `validateIconSets`.
fn are_icon_sets_valid(ws: &Workspace) -> bool {
    let Some(sets) = &ws.icon_sets else {
        return true;
    };
    let mut prefixes: HashSet<&str> = HashSet::default();
    let mut size = 0;
    for set in sets {
        let details = serde_json::to_value(set).expect("a set is JSON");
        if icons::details_problem(&details).is_some() || !prefixes.insert(&set.prefix) {
            return false;
        }
        for (name, svg) in &set.icons {
            if !icons::is_icon_part(name)
                || length(name) > icons::MAX_NAME
                || !icons::is_sanitised_svg(svg)
            {
                return false;
            }
            size += length(svg);
        }
    }
    size <= icons::MAX_WORKSPACE_ICONS
}

/// `sourcesProblem`, as a yes or no.
fn are_sources_valid(sources: &Option<Vec<crate::model::SourceLink>>) -> bool {
    sources.as_ref().is_none_or(|links| {
        !links.is_empty()
            && links.iter().all(|link| {
                !link.workspace.is_empty() && !link.id.is_empty() && link.external != Some(false)
            })
    })
}

/// The boxes of `validateWorkspace`: ids, kinds, parents, and what each kind may carry.
fn are_objects_valid(ws: &Workspace) -> bool {
    let mut objects: HashMap<&str, &ModelObject> = HashMap::default();
    for object in &ws.model.objects {
        if !is_element_id(&object.id)
            || objects.insert(&object.id, object).is_some()
            || !boxes::ELEMENT_KINDS.contains(&object.kind.as_str())
        {
            return false;
        }
    }
    ws.model.objects.iter().all(|object| {
        let kind = object.kind.as_str();
        if object
            .parent
            .as_deref()
            .is_some_and(|p| !objects.contains_key(p))
        {
            return false;
        }
        // An object is inside itself by no way round.
        let mut above: HashSet<&str> = HashSet::default();
        let mut at = object.parent.as_deref();
        while let Some(id) = at {
            if id == object.id || !above.insert(id) {
                return false;
            }
            at = objects.get(id).and_then(|o| o.parent.as_deref());
        }
        if object.technology.is_some() && !boxes::has_technology(kind) {
            return false;
        }
        if let Some(instances) = &object.instances {
            let tidy = boxes::tidy_instances(Some(&Value::String(instances.clone())));
            if kind != "deploymentNode" || tidy.as_ref() != Some(instances) {
                return false;
            }
        }
        if let Some(icons) = &object.icons
            && !(is_list_of_some(icons)
                && icons.len() <= MAX_ICONS
                && icons.iter().all(|i| is_icon_name(i)))
        {
            return false;
        }
        if object.external.is_some() && !boxes::can_be_external(kind) {
            return false;
        }
        if let Some(shape) = &object.shape
            && (!boxes::BOX_SHAPES.contains(&shape.as_str()) || !boxes::can_have_shape(kind))
        {
            return false;
        }
        if object
            .fill
            .as_deref()
            .is_some_and(|f| !boxes::FILL_COLOURS.contains(&f))
        {
            return false;
        }
        if object.drawn_text == Some(false) {
            return false;
        }
        if object
            .svg
            .as_ref()
            .is_some_and(|svg| !crate::svg_drawing::is_drawing(svg))
        {
            return false;
        }
        if let Some(columns) = &object.columns {
            let fine = object.shape.as_deref() == Some("table")
                && columns.iter().all(|c| {
                    is_filled(&c.name)
                        && c.column_type.as_deref().is_none_or(is_filled)
                        && c.key
                            .as_deref()
                            .is_none_or(|k| boxes::COLUMN_KEYS.contains(&k))
                });
            if !fine {
                return false;
            }
        }
        object.uml.as_ref().is_none_or(valid::uml_element_ok)
            && object.sysml.as_ref().is_none_or(valid::sysml_element_ok)
            && are_sources_valid(&object.sources)
    })
}

fn are_connections_valid(ws: &Workspace) -> bool {
    let objects: HashSet<&str> = ws.model.objects.iter().map(|o| o.id.as_str()).collect();
    let mut ids: HashSet<&str> = HashSet::default();
    ws.model.connections.iter().all(|c| {
        ids.insert(&c.id)
            && objects.contains(c.from.as_str())
            && objects.contains(c.to.as_str())
            && c.colour
                .as_deref()
                .is_none_or(|colour| boxes::LINE_COLOURS.contains(&colour))
            && c.line
                .as_deref()
                .is_none_or(|line| boxes::LINE_STYLES.contains(&line))
            && c.uml.as_ref().is_none_or(valid::uml_connection_ok)
            && c.sysml.as_ref().is_none_or(valid::sysml_connection_ok)
            && are_sources_valid(&c.sources)
    })
}

/// The views of `validateWorkspace`.
fn are_views_valid(ws: &Workspace) -> bool {
    if ws.views.is_empty() {
        return false;
    }
    let mut ids: HashSet<&str> = HashSet::default();
    ws.views
        .iter()
        .all(|view| ids.insert(&view.id) && is_view_valid(ws, view))
}

fn is_view_valid(ws: &Workspace, view: &View) -> bool {
    let object = |id: &str| boxes::object(ws, id);
    let placed = |id: &str| boxes::is_placed(view, id);
    let scope = view.scope.as_deref().map(object);
    if scope.is_some_and(|s| s.is_none()) {
        return false;
    }
    // The Overview looks inside nothing; every other view looks inside an object.
    if view.id == ROOT_VIEW_ID && view.scope.is_some() {
        return false;
    }
    // The cards a view put around its frame by itself: cards of it, inside a box.
    if let Some(around) = &view.around
        && (!is_list_of_some(around)
            || (view.scope.is_none() && view.context.is_none())
            || !around.iter().all(|id| placed(id)))
    {
        return false;
    }
    // What the view leaves off (J94): known objects, none of them on it.
    if let Some(left_off) = &view.left_off
        && (!is_list_of_some(left_off)
            || view.flow.is_some()
            || !left_off
                .iter()
                .all(|id| object(id).is_some() && !placed(id)))
    {
        return false;
    }
    // What is deployed in a deployment node, on its first view only (J83).
    if let Some(deployed) = &view.deployed
        && (!is_list_of_some(deployed)
            || view.name.is_some()
            || !boxes::is_deployment_node(scope.flatten())
            || !deployed
                .iter()
                .all(|id| placed(id) && opened::deploys(ws, view, id)))
    {
        return false;
    }
    // A System Context view (J95): an added view of the Overview, of a box there is, one per box.
    if let Some(context) = &view.context {
        if object(context).is_none()
            || view.scope.is_some()
            || view.name.is_none()
            || view.flow.is_some()
        {
            return false;
        }
        if ws
            .views
            .iter()
            .any(|v| !std::ptr::eq(&**v, view) && v.context.as_ref() == Some(context))
        {
            return false;
        }
    }
    if view.id != ROOT_VIEW_ID && view.scope.is_none() && view.name.is_none() && ws.views.len() > 1
    {
        return false;
    }
    if view.name.as_deref().is_some_and(|n| !is_filled(n)) {
        return false;
    }
    if view.id == ROOT_VIEW_ID && view.name.is_some() {
        return false;
    }
    if view
        .notation
        .as_deref()
        .is_some_and(|n| !boxes::VIEW_NOTATIONS.contains(&n))
    {
        return false;
    }
    if view
        .sysml
        .as_ref()
        .is_some_and(|s| !valid::sysml_view_ok(s))
    {
        return false;
    }
    if view.name.is_none()
        && ws
            .views
            .iter()
            .any(|v| !std::ptr::eq(&**v, view) && v.scope == view.scope && v.name.is_none())
    {
        return false;
    }
    if !view
        .positions
        .keys()
        .all(|id| object(id).is_some() && opened::can_show(ws, view, id))
    {
        return false;
    }
    if let Some(sizes) = &view.sizes
        && !sizes.iter().all(|(id, size)| {
            placed(id)
                && size.width.is_finite()
                && size.height.is_finite()
                && size.width > 0.0
                && size.height > 0.0
        })
    {
        return false;
    }
    are_groups_valid(ws, view)
        && are_notes_valid(ws, view)
        && view.connections.iter().all(|id| {
            ws.model
                .connections
                .iter()
                .find(|c| &c.id == id)
                .is_some_and(|c| placed(&c.from) && placed(&c.to))
        })
        && view
            .flow
            .as_ref()
            .is_none_or(|flow| is_flow_valid(ws, view, flow))
        // A sequence diagram (J107) or a communication diagram (J112).
        && valid::interaction_view_ok(ws, view)
}

/// The frames of a view: one of a kind, named, in frames that are there, never inside themselves,
/// around cards of the view (inside its box), each card in one frame.
fn are_groups_valid(ws: &Workspace, view: &View) -> bool {
    let Some(groups) = &view.groups else {
        return true;
    };
    if groups.is_empty() {
        return false;
    }
    let mut ids: HashSet<&str> = HashSet::default();
    let mut grouped: HashSet<&str> = HashSet::default();
    for group in groups {
        if !ids.insert(&group.id) || !is_filled(&group.name) {
            return false;
        }
        if group.group_type.as_deref().is_some_and(|t| !is_filled(t))
            || group
                .style
                .as_deref()
                .is_some_and(|s| !frames::GROUP_STYLES.contains(&s))
            || group
                .colour
                .as_deref()
                .is_some_and(|c| !boxes::LINE_COLOURS.contains(&c))
            || group
                .opacity
                .is_some_and(|o| !(o.fract() == 0.0 && (0.0..=100.0).contains(&o)))
        {
            return false;
        }
        if let Some(parent) = &group.parent {
            if !groups.iter().any(|g| &g.id == parent) {
                return false;
            }
            // Up from it, never back to it.
            let mut above: HashSet<&str> = HashSet::default();
            let mut at = Some(parent.as_str());
            while let Some(id) = at {
                if id == group.id || !above.insert(id) {
                    return false;
                }
                at = groups
                    .iter()
                    .find(|g| g.id == id)
                    .and_then(|g| g.parent.as_deref());
            }
        }
        if group.members.is_empty()
            && !groups
                .iter()
                .any(|g| g.parent.as_deref() == Some(group.id.as_str()))
        {
            return false;
        }
        for id in &group.members {
            if !boxes::is_placed(view, id)
                || (view.scope.is_some() && !opened::holds(ws, view, id))
                || !grouped.insert(id)
            {
                return false;
            }
        }
    }
    true
}

/// The sticky notes of a view, each stuck on a card of it that is no note, and its ports, each
/// stuck on its box (J109).
fn are_notes_valid(ws: &Workspace, view: &View) -> bool {
    let Some(attached) = &view.attached else {
        return true;
    };
    !attached.is_empty()
        && attached.iter().all(|(note, on)| {
            let card = boxes::object(ws, note);
            boxes::is_placed(view, note)
                && (boxes::is_sticky_note(card) || uml::is_port(card))
                && boxes::is_placed(view, on)
                && uml::sticks_on(card, boxes::object(ws, on))
        })
}

/// `validateFlow`: an added view that shows its steps and no connection.
fn is_flow_valid(ws: &Workspace, view: &View, flow: &Flow) -> bool {
    if view.name.is_none() || !view.connections.is_empty() {
        return false;
    }
    // Collaboration is said by no style (J97).
    if flow.style.as_deref().is_some_and(|s| s != "sequence") {
        return false;
    }
    let mut ids: HashSet<&str> = HashSet::default();
    flow.steps.iter().all(|step| {
        !step.id.is_empty()
            && ids.insert(&step.id)
            && ws
                .model
                .connections
                .iter()
                .find(|c| c.id == step.connection)
                .is_some_and(|c| boxes::is_placed(view, &c.from) && boxes::is_placed(view, &c.to))
            && is_filled(&step.text)
            && step.technology.as_deref().is_none_or(is_filled)
            && step.reverse != Some(false)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn takes_the_empty_workspace_and_refuses_what_is_none() {
        let empty = json!({"model": {"objects": [], "connections": []}, "views": [{"id": "landscape", "positions": {}, "connections": []}]});
        assert_eq!(brought(Some(&empty)).unwrap(), Some(Workspace::empty()));
        assert_eq!(brought(None).unwrap(), None);
        assert_eq!(brought(Some(&json!({"model": {}}))).unwrap(), None);
    }

    #[test]
    fn leaves_to_the_reference_what_it_reads_with_less() {
        let more = json!({"model": {"objects": [], "connections": [], "more": 1}, "views": [{"id": "landscape", "positions": {}, "connections": []}]});
        assert!(brought(Some(&more)).is_err());
    }
}
