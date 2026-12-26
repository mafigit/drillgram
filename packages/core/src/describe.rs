//! What a change did, in words, for the history (`describeEvent`, packages/model diagram/events.ts,
//! with the words of its families: interactions, timing diagrams, interaction overviews, profiles
//! and constraints), and what the chip with its Undo says of a delete (`deletedText`). `read_history`
//! says each entry so; the web app asks for a change (`words`) or a stretch of its log (`log_words`).
//! What JavaScript would read otherwise than as the change says it (a name that is no text) answers
//! "not ported".

use std::borrow::Cow;

use serde_json::{Value, json};

use crate::boxes::{object, open_view, step_ends};
use crate::event::{Applied, NotApplied};
use crate::events::apply_event;
use crate::from_text::from_text;
use crate::js;
use crate::model::{View, Workspace};

type Said = Applied<String>;

fn unported<T>(why: impl Into<String>) -> Applied<T> {
    Err(NotApplied::Unported(why.into()))
}

/// A field of the change that JavaScript reads as text.
fn text<'e>(event: &'e Value, key: &str) -> Applied<&'e str> {
    match event.get(key) {
        Some(Value::String(said)) => Ok(said),
        _ => unported(format!("a change whose {key} is no text")),
    }
}

/// A field that may be left out, or text.
fn text_maybe<'e>(event: &'e Value, key: &str) -> Applied<Option<&'e str>> {
    match event.get(key) {
        None => Ok(None),
        Some(Value::String(said)) => Ok(Some(said)),
        Some(_) => unported(format!("a change whose {key} is no text")),
    }
}

fn number(event: &Value, key: &str) -> Applied<f64> {
    event
        .get(key)
        .and_then(Value::as_f64)
        .ok_or_else(|| NotApplied::Unported(format!("a change whose {key} is no number")))
}

fn ids(event: &Value, key: &str) -> Applied<Vec<String>> {
    match event.get(key) {
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| match item {
                Value::String(id) => Ok(id.clone()),
                _ => unported(format!("a change whose {key} holds what is no id")),
            })
            .collect(),
        _ => unported(format!("a change whose {key} is no list")),
    }
}

/// `${n}` of a number.
fn num(n: f64) -> String {
    js::number_string(n)
}

/// `KIND`: what each kind is called; one that is none `undefined`, as JavaScript writes it.
fn kind_word(kind: &str) -> &'static str {
    match kind {
        "box" => "box",
        "person" => "person",
        "softwareSystem" => "software system",
        "container" => "container",
        "component" => "component",
        "code" => "code element",
        "infrastructureNode" => "infrastructure node",
        "deploymentNode" => "deployment node",
        _ => "undefined",
    }
}

/// `INTERACTION_DIAGRAM`.
pub(crate) fn interaction_diagram(notation: &str) -> Option<&'static str> {
    match notation {
        "umlSequence" => Some("sequence diagram"),
        "umlCommunication" => Some("communication diagram"),
        "umlTiming" => Some("timing diagram"),
        _ => None,
    }
}

/// `NOTATION_LABEL`; one that is none `undefined`.
pub(crate) fn notation_label(notation: &str) -> &'static str {
    match notation {
        "c4" => "C4 diagram",
        "umlClass" => "UML class diagram",
        "umlUseCase" => "UML use case diagram",
        "umlSequence" => "UML sequence diagram",
        "umlState" => "UML state machine diagram",
        "umlActivity" => "UML activity diagram",
        "umlCommunication" => "UML communication diagram",
        "umlComponent" => "UML component diagram",
        "umlCompositeStructure" => "UML composite structure diagram",
        "umlDeployment" => "UML deployment diagram",
        "umlPackage" => "UML package diagram",
        "umlObject" => "UML object diagram",
        "umlProfile" => "UML profile diagram",
        "umlInteractionOverview" => "UML interaction overview diagram",
        "umlTiming" => "UML timing diagram",
        "sysmlGeneral" => "SysML general view",
        "sysmlInterconnection" => "SysML interconnection view",
        "sysmlActionFlow" => "SysML action flow view",
        "sysmlStateTransition" => "SysML state transition view",
        "sysmlSequence" => "SysML sequence view",
        _ => "undefined",
    }
}

/// `exampleNamed(id)?.name`: the examples of the catalogue.
fn example_name(id: &str) -> Option<&'static str> {
    Some(match id {
        "bookshop" => "Bookshop",
        "aws-three-tier" => "Three-tier web app",
        "aws-serverless" => "Serverless API",
        "aws-data-lake" => "Data lake",
        "gcp-cloud-run" => "Web app on Cloud Run",
        "gcp-gke" => "Microservices on GKE",
        "gcp-analytics" => "Analytics pipeline",
        _ => return None,
    })
}

/// `adrName`: ADR-001.
pub(crate) fn adr_name(number: f64) -> String {
    format!("ADR-{:0>3}", num(number))
}

/// `ruleSetName`: the rule sets the app registers.
pub(crate) fn rule_set_name(id: &str) -> &str {
    match id {
        "c4" => "C4",
        "uml" => "UML",
        "sysml" => "SysML",
        "ocl" => "OCL",
        _ => id,
    }
}

fn find_view<'w>(ws: &'w Workspace, id: &str) -> Option<&'w View> {
    ws.views.iter().map(|v| &**v).find(|v| v.id == id)
}

/// `"name"` of a box, or its id where there is none.
fn name(ws: &Workspace, id: &str) -> String {
    format!("\"{}\"", object(ws, id).map_or(id, |o| o.name.as_str()))
}

/// `ignoredHintSubject`: what an ignored hint was about: `"API"`, `the connection "Web" to "API"`.
fn hint_subject(ws: &Workspace, key: &str) -> String {
    match crate::hints::key_element(key) {
        Some(("object", id)) => name(ws, id),
        Some((_, id)) => match ws.model.connections.iter().find(|c| c.id == id) {
            Some(c) => format!(
                "the connection {} to {}",
                name(ws, &c.from),
                name(ws, &c.to)
            ),
            None => id.to_string(),
        },
        None => key.to_string(),
    }
}

/// `some`: one box by name, or how many.
fn some(ws: &Workspace, ids: &[String]) -> String {
    if ids.len() == 1 {
        name(ws, &ids[0])
    } else {
        format!("{} objects", ids.len())
    }
}

fn view_name(ws: &Workspace, id: &str) -> String {
    let named = find_view(ws, id).and_then(|v| v.name.as_deref());
    format!("\"{}\"", named.unwrap_or(id))
}

fn view_word(ws: &Workspace, id: &str) -> &'static str {
    if find_view(ws, id).is_some_and(|v| v.flow.is_some()) {
        "flow"
    } else {
        "view"
    }
}

/// `viewTitle` of a view by id: none where it is not there.
fn view_title(ws: &Workspace, id: &str) -> String {
    find_view(ws, id).map_or_else(String::new, |v| crate::sysml_layout::view_title(ws, v))
}

/// The ends of a line, "\"A\" to \"B\"", or its id.
fn ends(ws: &Workspace, id: &str) -> String {
    ws.model
        .connections
        .iter()
        .find(|c| c.id == id)
        .map_or_else(
            || id.to_string(),
            |c| format!("{} to {}", name(ws, &c.from), name(ws, &c.to)),
        )
}

/// `says`: ": label [technology]", or nothing.
fn says(label: Option<&str>, technology: Option<&str>) -> String {
    let mut parts = Vec::new();
    if let Some(label) = label.map(js::trim).filter(|l| !l.is_empty()) {
        parts.push(label.to_string());
    }
    if let Some(technology) = technology.map(js::trim).filter(|t| !t.is_empty()) {
        parts.push(format!("[{technology}]"));
    }
    if parts.is_empty() {
        String::new()
    } else {
        format!(": {}", parts.join(" "))
    }
}

/// `listed`: "a", "a and b", "a, b and c".
fn listed(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// A view's notation's words as the history's: `interactionNotation`.
fn interaction_notation(view: Option<&View>) -> Option<&str> {
    view.and_then(crate::overview::interaction_notation)
}

fn applied<'a>(before: &'a Workspace, event: &Value) -> Applied<Cow<'a, Workspace>> {
    apply_event(before, event)
}

/// `describeEvent`: what a change did, in words; a delete says the steps it took along.
pub(crate) fn describe_event(before: &Workspace, event: &Value) -> Said {
    let kind = text(event, "type")?;
    let said = described(before, event, kind)?;
    if DELETING.contains(&kind) {
        let after = applied(before, event)?;
        return Ok(said + &steps_taken_along(before, &after));
    }
    Ok(said)
}

/// `DELETING`: the deletions that can take steps of flows along.
const DELETING: &[&str] = &["connectionsRemoved", "objectsRemoved", "cardsRemoved"];

/// `DELETES`: every change that deletes something the person can see.
const DELETES: &[&str] = &[
    "cardsRemoved",
    "objectsRemoved",
    "connectionsRemoved",
    "groupRemoved",
    "viewRemoved",
    "flowStepRemoved",
];

/// `deletedText`: what a delete did, for the chip with its Undo: the history's words, and the lines
/// that went with a card. None for a change that deletes nothing.
fn deleted_text(before: &Workspace, event: &Value) -> Applied<Option<String>> {
    let kind = text(event, "type")?;
    if !DELETES.contains(&kind) {
        return Ok(None);
    }
    let after = applied(before, event)?;
    let along = if DELETING.contains(&kind) {
        steps_taken_along(before, &after)
    } else {
        String::new()
    };
    if kind == "connectionsRemoved" {
        let lines = ids(event, "connections")?;
        let one = match lines.as_slice() {
            [id] => before.model.connections.iter().find(|c| c.id == *id),
            _ => None,
        };
        let said = one.map_or_else(
            || format!("Deleted {} lines", lines.len()),
            |c| format!("Deleted the line {}", ends(before, &c.id)),
        );
        return Ok(Some(said + &along));
    }
    let count = |ws: &Workspace| ws.model.connections.len();
    let gone = count(before).saturating_sub(count(&after));
    let with_lines = if matches!(kind, "cardsRemoved" | "objectsRemoved") && gone > 0 {
        format!(" and {gone} {}", if gone == 1 { "line" } else { "lines" })
    } else {
        String::new()
    };
    Ok(Some(described(before, event, kind)? + &with_lines + &along))
}

/// What a change did: `{says, deleted?}`, or `{unported}`.
pub(crate) fn words(before: &Workspace, event: &Value) -> Value {
    let said =
        describe_event(before, event).and_then(|says| Ok((says, deleted_text(before, event)?)));
    match said {
        Ok((says, None)) => json!({ "says": says }),
        Ok((says, Some(deleted))) => json!({ "says": says, "deleted": deleted }),
        Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => json!({ "unported": why }),
    }
}

#[derive(serde::Deserialize)]
struct Asked {
    workspace: Workspace,
    event: Value,
}

/// `{workspace, event}` → `words`; `{error}` for a request that is none.
pub fn words_json(input: &str) -> String {
    match from_text::<Asked>(input) {
        Ok(Asked { workspace, event }) => words(&workspace, &event).to_string(),
        Err(why) => {
            json!({ "error": format!("the request is no workspace and event: {why}") }).to_string()
        }
    }
}

/// `stepsTakenAlong`: the steps of flows a change took along, in words.
fn steps_taken_along(before: &Workspace, after: &Workspace) -> String {
    let mut lost: Vec<(String, Vec<usize>)> = Vec::new();
    for view in &before.views {
        let Some(flow) = &view.flow else { continue };
        let left: Vec<&str> = find_view(after, &view.id)
            .and_then(|v| v.flow.as_ref())
            .map(|f| f.steps.iter().map(|s| s.id.as_str()).collect())
            .unwrap_or_default();
        let gone: Vec<usize> = flow
            .steps
            .iter()
            .enumerate()
            .filter(|(_, step)| !left.contains(&step.id.as_str()))
            .map(|(i, _)| i + 1)
            .collect();
        if !gone.is_empty() {
            lost.push((view.name.clone().unwrap_or_else(|| view.id.clone()), gone));
        }
    }
    let count: usize = lost.iter().map(|(_, gone)| gone.len()).sum();
    if count == 0 {
        return String::new();
    }
    let steps = if count == 1 {
        format!("step {}", lost[0].1[0])
    } else {
        format!("{count} steps")
    };
    if lost.len() == 1 {
        format!(", and {steps} of the flow \"{}\"", lost[0].0)
    } else {
        format!(", and {steps} of {} flows", lost.len())
    }
}

/// `stepOnlyEnds`: the cards a step of a flow alone holds there.
fn step_only_ends(ws: &Workspace, view_id: &str, step_id: &str) -> Vec<String> {
    let Some(steps) = find_view(ws, view_id)
        .and_then(|v| v.flow.as_ref())
        .map(|f| &f.steps)
    else {
        return Vec::new();
    };
    let Some(step) = steps.iter().find(|s| s.id == step_id) else {
        return Vec::new();
    };
    let Some((from, to)) = step_ends(ws, step) else {
        return Vec::new();
    };
    let others: Vec<String> = steps
        .iter()
        .filter(|each| !std::ptr::eq(*each, step))
        .filter_map(|each| step_ends(ws, each))
        .flat_map(|(a, b)| [a, b])
        .collect();
    let mut alone = vec![from];
    if !alone.contains(&to) {
        alone.push(to);
    }
    alone.retain(|id| !others.contains(id));
    alone
}

fn described(before: &Workspace, event: &Value, kind: &str) -> Said {
    let ws = before;
    Ok(match kind {
        "objectAdded" => {
            let added = js::trim(text(event, "name")?);
            let details = event.get("details");
            let note = details.and_then(|d| d.get("shape"))
                == Some(&Value::String("stickyNote".into()))
                && details.and_then(|d| d.get("uml")).is_none();
            if note {
                format!("Added a sticky note \"{added}\"")
            } else {
                format!("Added {} \"{added}\"", kind_word(text(event, "kind")?))
            }
        }
        "viewAdded" => {
            let added = js::trim(text(event, "name")?);
            let what = if event.get("interaction").is_none() {
                "view"
            } else {
                let notation = text_maybe(event, "notation")?.unwrap_or("umlCommunication");
                interaction_diagram(notation).unwrap_or("view")
            };
            format!("Added the {what} \"{added}\"")
        }
        "viewRenamed" => {
            let view = text(event, "view")?;
            format!(
                "Renamed the {} {} to \"{}\"",
                view_word(ws, view),
                view_name(ws, view),
                js::trim(text(event, "name")?)
            )
        }
        "viewSysmlSet" => format!(
            "Changed the SysML view {}: its filters, viewpoints, type, rendering, doc, aliases or metaclass",
            view_name(ws, text(event, "view")?)
        ),
        "viewMoved" => {
            let view = view_name(ws, text(event, "view")?);
            match text_maybe(event, "into")? {
                None => format!("Moved the view {view} to the Overview"),
                Some(into) => format!("Moved the view {view} into {}", name(ws, into)),
            }
        }
        "viewRemoved" => {
            let view = text(event, "view")?;
            format!(
                "Deleted the {} {}",
                view_word(ws, view),
                view_name(ws, view)
            )
        }
        "flowAdded" => format!("Added the flow \"{}\"", js::trim(text(event, "name")?)),
        "flowStepAdded" => {
            let view = text(event, "view")?;
            let steps = find_view(ws, view)
                .and_then(|v| v.flow.as_ref())
                .map_or(0, |f| f.steps.len()) as f64;
            let at = match event.get("position") {
                None => steps,
                Some(_) => number(event, "position")?
                    .floor()
                    .clamp(0.0, steps)
                    .max(0.0),
            };
            format!(
                "Added step {} \"{}\" to the flow {}",
                num(at + 1.0),
                js::trim(text(event, "text")?),
                view_name(ws, view)
            )
        }
        "flowStepEdited" | "flowStepMoved" | "flowStepRemoved" => {
            let view = text(event, "view")?;
            let step = text(event, "step")?;
            let steps = find_view(ws, view)
                .and_then(|v| v.flow.as_ref())
                .map(|f| f.steps.as_slice())
                .unwrap_or_default();
            let at = steps.iter().position(|s| s.id == step);
            let number = at.map_or(0, |i| i + 1);
            let flow = view_name(ws, view);
            match kind {
                "flowStepEdited" => format!("Changed step {number} of the flow {flow}"),
                "flowStepMoved" => {
                    let last = if steps.is_empty() {
                        1.0
                    } else {
                        steps.len() as f64
                    };
                    let to = number_of(event, "position")?
                        .floor()
                        .min(last - 1.0)
                        .max(0.0)
                        + 1.0;
                    format!("Moved step {number} of the flow {flow} to {}", num(to))
                }
                _ => {
                    let said = at.map_or(step, |i| steps[i].text.as_str());
                    let alone: Vec<String> = step_only_ends(ws, view, step)
                        .iter()
                        .map(|id| name(ws, id))
                        .collect();
                    let cards = match alone.as_slice() {
                        [] => String::new(),
                        [one] => format!(", and its card {one}"),
                        [rest @ .., last] => {
                            format!(", and its cards {} and {last}", rest.join(", "))
                        }
                    };
                    format!("Deleted step {number} \"{said}\" of the flow {flow}{cards}")
                }
            }
        }
        "cardsGrouped" => format!(
            "Grouped {} as \"{}\"",
            some(ws, &ids(event, "objects")?),
            js::trim(text(event, "name")?)
        ),
        "cardsUngrouped" => {
            let objects = ids(event, "objects")?;
            let theirs = if objects.len() == 1 {
                "its group"
            } else {
                "their groups"
            };
            format!("Took {} out of {theirs}", some(ws, &objects))
        }
        "groupEdited" | "groupRemoved" => {
            let (view, group) = (text(event, "view")?, text(event, "group")?);
            let named = find_view(ws, view)
                .and_then(|v| v.groups.as_ref())
                .and_then(|groups| groups.iter().find(|g| g.id == group))
                .map_or(group, |g| g.name.as_str());
            let verb = if kind == "groupEdited" {
                "Changed"
            } else {
                "Deleted"
            };
            format!("{verb} the group \"{named}\"")
        }
        "objectsCopied" => {
            let copies = match event.get("copies") {
                Some(Value::Array(copies)) => copies
                    .iter()
                    .map(|copy| text(copy, "object").map(str::to_string))
                    .collect::<Result<Vec<_>, _>>()?,
                _ => return unported("copies that are no list"),
            };
            format!("Copied {}", some(ws, &copies))
        }
        "objectPlaced" => format!("Added existing object {}", name(ws, text(event, "object")?)),
        "objectsMoved" => {
            let moved = match event.get("moves") {
                Some(Value::Array(moves)) => moves
                    .iter()
                    .map(|one| text(one, "object").map(str::to_string))
                    .collect::<Result<Vec<_>, _>>()?,
                _ => return unported("moves that are no list"),
            };
            format!("Moved {}", some(ws, &moved))
        }
        "cardResized" => format!("Resized {}", name(ws, text(event, "object")?)),
        "noteAttached" => format!(
            "Stuck {} on {}",
            name(ws, text(event, "note")?),
            name(ws, text(event, "object")?)
        ),
        "portAdded" => format!(
            "Added the port {} to {}",
            js::trim(text(event, "name")?),
            name(ws, text(event, "object")?)
        ),
        "objectFilled" => {
            let id = text(event, "object")?;
            let colour = match event.get("colour") {
                None => None,
                Some(Value::String(colour)) => Some(colour.as_str()),
                Some(_) => return unported("a colour that is no text"),
            };
            let note = crate::boxes::is_sticky_note(object(ws, id));
            match colour {
                _ if note && matches!(colour, None | Some("yellow")) => {
                    format!("Made {} yellow again", name(ws, id))
                }
                None => format!("Took the colour off {}", name(ws, id)),
                Some(colour) => format!("Coloured {} {colour}", name(ws, id)),
            }
        }
        "noteDetached" => {
            let (view, note) = (text(event, "view")?, text(event, "note")?);
            let on = find_view(ws, view)
                .and_then(|v| v.attached.as_ref())
                .and_then(|attached| attached.get(note));
            match on {
                None => format!("Moved {}", name(ws, note)),
                Some(on) => format!("Took {} off {}", name(ws, note), name(ws, on)),
            }
        }
        "objectEdited" => format!("Edited {}", name(ws, text(event, "object")?)),
        "connectionsRemoved" => {
            let lines = ids(event, "connections")?;
            if lines.len() == 1 {
                format!("Deleted the connection {}", ends(ws, &lines[0]))
            } else {
                format!("Deleted {} connections", lines.len())
            }
        }
        "objectIconsSet" => format!("Changed the icons of {}", name(ws, text(event, "object")?)),
        "iconsImported" => {
            let Some(Value::Object(icons)) = event.get("icons") else {
                return unported("icons that are no record");
            };
            let set = event.get("set").cloned().unwrap_or(Value::Null);
            if icons.len() == 1 {
                let only = icons.keys().next().expect("one icon");
                format!(
                    "Brought the icon {}:{only} into the workspace",
                    text(&set, "prefix")?
                )
            } else {
                format!(
                    "Brought {} icons of the set \"{}\" into the workspace",
                    icons.len(),
                    js::trim(text(&set, "name")?)
                )
            }
        }
        "iconSetRemoved" => {
            let prefix = text(event, "prefix")?;
            let named = ws
                .icon_sets
                .iter()
                .flatten()
                .find(|set| set.prefix == prefix)
                .map_or(prefix, |set| set.name.as_str());
            format!("Removed the icon set \"{named}\" from the workspace")
        }
        "objectRenamed" => format!(
            "Renamed {} to \"{}\"",
            name(ws, text(event, "object")?),
            js::trim(text(event, "name")?)
        ),
        "objectsRemoved" => format!("Deleted {}", some(ws, &ids(event, "objects")?)),
        "cardsRemoved" => {
            let view = text(event, "view")?;
            let objects = ids(event, "objects")?;
            let after = applied(ws, event)?;
            let opened = open_view(ws, view)?;
            let cards = |w: &Workspace| -> Vec<String> {
                find_view(w, view).map_or_else(Vec::new, |v| v.positions.keys().cloned().collect())
            };
            let (had, has) = (cards(&opened), cards(&after));
            let left = |id: &str| after.model.objects.iter().any(|o| o.id == id);
            let deleted: Vec<String> = objects
                .iter()
                .filter(|id| had.contains(id) && !left(id))
                .cloned()
                .collect();
            let taken: Vec<String> = objects
                .iter()
                .filter(|id| had.contains(id) && left(id) && !has.contains(id))
                .cloned()
                .collect();
            if taken.is_empty() {
                format!("Deleted {}", some(ws, &deleted))
            } else {
                let off = format!("{} off the diagram", some(ws, &taken));
                if deleted.is_empty() {
                    format!("Took {off}")
                } else {
                    format!("Deleted {} and took {off}", some(ws, &deleted))
                }
            }
        }
        "connected" => format!(
            "Connected {} to {}{}",
            name(ws, text(event, "from")?),
            name(ws, text(event, "to")?),
            says(
                text_maybe(event, "label")?,
                text_maybe(event, "technology")?
            )
        ),
        "connectionLabelled" => format!(
            "Labelled {}{}",
            ends(ws, text(event, "connection")?),
            says(
                text_maybe(event, "label")?,
                text_maybe(event, "technology")?
            )
        ),
        "connectionColoured" => {
            let line = ends(ws, text(event, "connection")?);
            match text_maybe(event, "colour")? {
                None => format!("Took the colour off {line}"),
                Some(colour) => format!("Coloured {line} {colour}"),
            }
        }
        "connectionLined" => {
            let line = ends(ws, text(event, "connection")?);
            match text_maybe(event, "line")? {
                None => format!("Drew {line} solid"),
                Some(style) => format!("Drew {line} {style}"),
            }
        }
        "connectionTyped" => {
            let id = text(event, "connection")?;
            let line = ends(ws, id);
            match (event.get("sysml"), event.get("uml")) {
                (Some(Value::Null), _) => format!("Made {line} no SysML relationship"),
                (Some(sysml), _) => {
                    let metaclass = text(sysml, "metaclass")?;
                    format!("Made {line} a SysML {}", js::lower(&spaced(metaclass)))
                }
                (None, None) => format!("Made {line} no UML relationship"),
                (None, Some(uml)) => {
                    let metaclass = text(uml, "metaclass")?;
                    let was = ws
                        .model
                        .connections
                        .iter()
                        .find(|c| c.id == id)
                        .and_then(|c| c.uml.as_ref())
                        .and_then(|u| u.get("metaclass"));
                    if was.and_then(Value::as_str) == Some(metaclass) {
                        format!("Changed the ends of {line}")
                    } else {
                        format!("Made {line} a UML {}", js::lower(metaclass))
                    }
                }
            }
        }
        "flowStyleSet" => format!(
            "Drew the flow {} as a {} diagram",
            view_name(ws, text(event, "view")?),
            text(event, "style")?
        ),
        "viewNotationSet" => {
            let title = format!("\"{}\"", view_title(ws, text(event, "view")?));
            match text_maybe(event, "notation")? {
                None => format!("Drew {title} in no notation"),
                Some(notation) => format!("Drew {title} as a {}", notation_label(notation)),
            }
        }
        "exampleLoaded" => match text_maybe(event, "example")? {
            None | Some("bookshop") => "Loaded the example".to_string(),
            Some(id) => match example_name(id) {
                Some(named) => format!("Loaded the example \"{named}\""),
                None => "Loaded the example".to_string(),
            },
        },
        "exampleAdded" => {
            let id = text(event, "example")?;
            format!("Added the example \"{}\"", example_name(id).unwrap_or(id))
        }
        "contextViewAdded" => format!(
            "Added the System Context view of {}",
            name(ws, text(event, "object")?)
        ),
        "viewEnclosingSet" => {
            let view = text(event, "view")?;
            // A view the change opened (the view inside a box, made when it is opened) is not
            // there before it: no box around, and its title none.
            let shown_view = find_view(ws, view);
            let around = shown_view
                .and_then(|v| crate::opened::enclosing_switch(ws, v))
                .map(|(o, _)| o.id.clone());
            let shown = match event.get("shown") {
                Some(Value::Bool(shown)) => *shown,
                None | Some(Value::Null) => match (&around, shown_view) {
                    (None, _) | (_, None) => false,
                    (Some(_), Some(shown_view)) => {
                        let mut without = ws.clone();
                        if let Some(changed) =
                            crate::opened::set_view_enclosing(ws, shown_view, None)
                            && let Some(slot) = without.views.iter_mut().find(|v| v.id == view)
                        {
                            *slot = changed.into();
                        }
                        let again = find_view(&without, view).expect("the view is there");
                        crate::opened::enclosing_switch(&without, again)
                            .is_some_and(|(_, shown)| shown)
                    }
                },
                _ => return unported("a boundary shown that is no yes or no"),
            };
            format!(
                "{} the boundary of {} on {}",
                if shown { "Drew" } else { "Hid" },
                around.map_or_else(|| "the box around".to_string(), |id| name(ws, &id)),
                view_title(ws, view)
            )
        }
        "workspaceBrought" => "Brought the diagrams of this browser".to_string(),
        "viewArranged" => {
            let view = text(event, "view")?;
            let plain = |id: &str| !crate::boxes::is_sticky_note(object(ws, id));
            let opened = open_view(ws, view)?;
            let on_view = find_view(&opened, view)
                .map_or(0, |v| v.positions.keys().filter(|id| plain(id)).count());
            let Some(Value::Array(cards)) = event.get("cards") else {
                return unported("arranged cards that are no list");
            };
            let listed: Vec<String> = cards
                .iter()
                .map(|card| text(card, "object").map(str::to_string))
                .collect::<Result<Vec<_>, _>>()?
                .into_iter()
                .filter(|id| plain(id))
                .collect();
            if !listed.is_empty() && listed.len() < on_view {
                format!("Arranged {}", some(ws, &listed))
            } else {
                "Arranged the diagram".to_string()
            }
        }
        "diagramImported" => {
            let diagram = event.get("diagram").cloned().unwrap_or(Value::Null);
            let interaction = crate::event::truthy(diagram.get("interaction"));
            if interaction {
                // One imported where no view of its notation is open is one of its own (#42).
                let (drawn, called) = crate::imported_interactions::drawn_as(&diagram)?;
                if interaction_notation(find_view(ws, text(event, "view")?)) != Some(drawn) {
                    let what = interaction_diagram(drawn).unwrap_or("undefined");
                    return Ok(format!("Imported the {what} \"{called}\""));
                }
            }
            let Some(Value::Array(elements)) = diagram.get("elements") else {
                return unported("an imported diagram without its elements");
            };
            let count = elements.len();
            let named = match diagram.get("referred") {
                _ if interaction => 0,
                None | Some(Value::Null) => 0,
                Some(Value::Object(referred)) => referred.len(),
                Some(_) => return unported("referred interactions that are no record"),
            };
            let objects = if count == 1 {
                "1 object".to_string()
            } else {
                format!("{count} objects")
            };
            let diagrams = match named {
                0 => String::new(),
                1 => " and 1 sequence diagram".to_string(),
                n => format!(" and {n} sequence diagrams"),
            };
            format!("Imported {objects}{diagrams}")
        }
        "workspacesGathered" => {
            let Some(Value::Array(sources)) = event.get("sources") else {
                return unported("gathered sources that are no list");
            };
            let names: Vec<String> = sources
                .iter()
                .map(|source| Ok(format!("\"{}\"", text(source, "name")?)))
                .collect::<Applied<_>>()?;
            let from = match names.as_slice() {
                // `names.at(-1)` of none, as a template writes it.
                [] => " and undefined".to_string(),
                [one] => one.clone(),
                [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
            };
            let after = apply_event(ws, event)?;
            let said = crate::gather::gathered_changes(ws, &after);
            if !crate::event::truthy(event.get("update")) {
                format!("Gathered from {from}{said}")
            } else if names.len() == 1 {
                format!("Updated from {from}{said}")
            } else {
                format!("Updated from {} workspaces{said}", names.len())
            }
        }
        "hintsSwitched" => {
            let on = match event.get("on") {
                Some(Value::Bool(on)) => *on,
                _ => return unported("hints switched neither on nor off"),
            };
            format!(
                "Switched the {} hints {}",
                rule_set_name(text(event, "ruleSet")?),
                if on { "on" } else { "off" }
            )
        }
        "hintIgnored" => format!(
            "Ignored a hint on {}",
            hint_subject(ws, text(event, "hint")?)
        ),
        "keyMeaningSet" => {
            let label = text(event, "label")?;
            match text_maybe(event, "meaning")?
                .map(js::trim)
                .filter(|m| !m.is_empty())
            {
                Some(meaning) => format!("Said \"{label}\" means \"{meaning}\""),
                None => format!("Took the meaning off \"{label}\""),
            }
        }
        "objectTagged" => format!(
            "Tagged {} {} ({})",
            name(ws, text(event, "object")?),
            js::trim(text(event, "tag")?),
            js::trim(text(event, "group")?)
        ),
        "objectUntagged" => format!(
            "Took the tag {} off {}",
            tag_name(ws, text(event, "tag")?),
            name(ws, text(event, "object")?)
        ),
        "tagRenamed" => format!(
            "Renamed the tag {} to \"{}\"",
            tag_name(ws, text(event, "tag")?),
            js::trim(text(event, "name")?)
        ),
        "tagRemoved" => format!("Deleted the tag {}", tag_name(ws, text(event, "tag")?)),
        "tagGroupRenamed" => format!(
            "Renamed the tag group {} to \"{}\"",
            tag_group_name(ws, text(event, "group")?),
            js::trim(text(event, "name")?)
        ),
        "tagGroupRemoved" => format!(
            "Deleted the tag group {}",
            tag_group_name(ws, text(event, "group")?)
        ),
        "cardsLeftOff" => format!(
            "Left {} off \"{}\"",
            some(ws, &ids(event, "objects")?),
            view_title(ws, text(event, "view")?)
        ),
        "cardShownAgain" => format!(
            "Showed {} again on \"{}\"",
            name(ws, text(event, "object")?),
            view_title(ws, text(event, "view")?)
        ),
        "objectMovedInto" => {
            let id = text(event, "object")?;
            match text_maybe(event, "into")? {
                Some(into) => format!("Moved {} into {}", name(ws, id), name(ws, into)),
                None => {
                    let from = object(ws, id).and_then(|o| o.parent.as_deref());
                    format!(
                        "Moved {} out of {} to the top",
                        name(ws, id),
                        from.map_or_else(|| "its box".to_string(), |p| name(ws, p))
                    )
                }
            }
        }
        "decisionAdded" => format!(
            "Added the decision {} \"{}\"",
            adr_name(crate::decisions::next_decision_number(ws)),
            js::trim(text(event, "title")?)
        ),
        "decisionEdited" => format!("Changed {}", adr_name(number(event, "number")?)),
        "decisionStatusSet" => {
            let at = adr_name(number(event, "number")?);
            let status = text(event, "status")?;
            match event.get("by") {
                Some(_) if status == "superseded" => {
                    format!(
                        "Marked {at} superseded by {}",
                        adr_name(number(event, "by")?)
                    )
                }
                _ => format!("Marked {at} {status}"),
            }
        }
        "decisionLinked" => format!(
            "Linked {} to {}",
            adr_name(number(event, "number")?),
            about(ws, event)?
        ),
        "decisionUnlinked" => format!(
            "Took {} off {}",
            about(ws, event)?,
            adr_name(number(event, "number")?)
        ),
        "decisionRemoved" => {
            let n = number(event, "number")?;
            let title = ws
                .decisions
                .iter()
                .flatten()
                .find(|d| d.number == n)
                .map(|d| &d.title);
            match title {
                None => format!("Deleted {}", adr_name(n)),
                Some(title) => format!("Deleted {} \"{title}\"", adr_name(n)),
            }
        }
        "changesApplied" => {
            let label = match event.get("label") {
                Some(Value::String(label)) => js::trim(label).to_string(),
                _ => String::new(),
            };
            let count = match event.get("events") {
                Some(Value::Array(events)) => events.len(),
                _ => 0,
            };
            if !label.is_empty() {
                label
            } else if count == 1 {
                "Made 1 change".to_string()
            } else {
                format!("Made {count} changes")
            }
        }
        "checkpointLoaded" => {
            // What an event leaves out reads as `undefined` in JavaScript's text.
            let said = |key| (event.get(key)).map_or("undefined".to_string(), js::value_string);
            format!(
                "Went to the start of module {} of the tutorial \"{}\"",
                said("module"),
                said("tutorial")
            )
        }
        "objectKindChanged" => {
            let id = text(event, "object")?;
            let after = applied(ws, event)?;
            match (object(ws, id), object(&after, id)) {
                (Some(was), Some(now)) => {
                    let dropped = crate::boxes::dropped_by_kind_change(was, now);
                    let without = if dropped.is_empty() {
                        String::new()
                    } else {
                        format!(", without {}", listed(&dropped))
                    };
                    format!(
                        "Changed {} from {} to {}{without}",
                        name(ws, id),
                        crate::boxes::object_kind_in_words(was)?,
                        crate::boxes::object_kind_in_words(now)?
                    )
                }
                _ => format!("Changed the kind of {}", name(ws, id)),
            }
        }
        "interactionOpened" => {
            let uml = match event.get("object") {
                Some(Value::String(id)) => object(ws, id).and_then(|o| o.uml.as_ref()),
                _ => None,
            };
            let notation = crate::overview::interaction_drawing_of(uml).unwrap_or("umlSequence");
            let named = match event.get("name") {
                Some(Value::String(named)) => js::trim(named).to_string(),
                Some(other) => js::trim(&js::value_string(other)).to_string(),
                None => "undefined".to_string(),
            };
            format!(
                "Opened \"{named}\" into its {}",
                interaction_diagram(notation).unwrap_or("undefined")
            )
        }
        "stereotypeDefined" => {
            let named = |value: Option<&Value>| match value {
                Some(Value::String(said)) => js::trim(&js::collapse_spaces(said)).to_string(),
                _ => String::new(),
            };
            let mut metaclasses: Vec<String> = Vec::new();
            if let Some(Value::Array(extends)) = event.get("extends") {
                for one in extends {
                    let said = named(Some(one));
                    if !said.is_empty() && !metaclasses.contains(&said) {
                        metaclasses.push(said);
                    }
                }
            }
            format!(
                "Defined the stereotype «{}» of the profile \"{}\", extending {}",
                named(event.get("stereotype")),
                named(event.get("profile")),
                listed(&metaclasses)
            )
        }
        "constraintAdded" => {
            let said = match event.get("specification") {
                Some(Value::String(spec)) => {
                    js::trim(&spec.replace("\r\n", "\n").replace('\r', "\n")).to_string()
                }
                _ => String::new(),
            };
            let said = format!("{{{said}}}");
            match event.get("connection") {
                Some(_) => {
                    let id = text(event, "connection")?;
                    let label = ws
                        .model
                        .connections
                        .iter()
                        .find(|c| c.id == id)
                        .and_then(|c| c.label.as_deref());
                    format!(
                        "Added the constraint {said} to the line \"{}\"",
                        label.unwrap_or(id)
                    )
                }
                None => {
                    let id = text(event, "object")?;
                    format!(
                        "Added the constraint {said} to \"{}\"",
                        object(ws, id).map_or(id, |o| o.name.as_str())
                    )
                }
            }
        }
        "interactionAdded" | "lifelineMoved" | "messageAdded" | "messageEdited"
        | "messageMoved" | "messageRemoved" | "fragmentAdded" | "fragmentEdited"
        | "fragmentRemoved" => interaction_words(ws, event, kind)?,
        "stateChangeAdded"
        | "stateChangeEdited"
        | "stateChangeRemoved"
        | "timeConstraintAdded"
        | "timeConstraintRemoved"
        | "timelineStyled" => timing_words(ws, event, kind)?,
        _ => "Changed the workspace".to_string(),
    })
}

/// A position JavaScript reads with `Math.floor`: a number.
fn number_of(event: &Value, key: &str) -> Applied<f64> {
    number(event, key)
}

/// `name.replace(/([a-z])([A-Z])/g, '$1 $2')`.
fn spaced(name: &str) -> String {
    let mut out = String::new();
    let mut last: Option<char> = None;
    for c in name.chars() {
        if c.is_ascii_uppercase() && last.is_some_and(|l| l.is_ascii_lowercase()) {
            out.push(' ');
        }
        out.push(c);
        last = Some(c);
    }
    out
}

fn tag_name<'w>(ws: &'w Workspace, id: &'w str) -> &'w str {
    ws.tags
        .iter()
        .flatten()
        .flat_map(|group| group.tags.iter())
        .find(|tag| tag.id == id)
        .map_or(id, |tag| tag.name.as_str())
}

fn tag_group_name<'w>(ws: &'w Workspace, id: &'w str) -> &'w str {
    ws.tags
        .iter()
        .flatten()
        .find(|group| group.id == id)
        .map_or(id, |group| group.name.as_str())
}

/// `about`: what a decision is linked to or unlinked from.
fn about(ws: &Workspace, event: &Value) -> Said {
    let list = |key: &str| -> Applied<Vec<String>> {
        match event.get(key) {
            None => Ok(Vec::new()),
            Some(_) => ids(event, key),
        }
    };
    let (boxes, lines) = (list("boxes")?, list("connections")?);
    if lines.is_empty() {
        return Ok(if boxes.len() == 1 {
            name(ws, &boxes[0])
        } else {
            format!("{} boxes", boxes.len())
        });
    }
    if !boxes.is_empty() {
        return Ok(format!(
            "{} boxes and connections",
            boxes.len() + lines.len()
        ));
    }
    let line = ws.model.connections.iter().find(|c| c.id == lines[0]);
    match line {
        Some(c) if lines.len() == 1 => Ok(format!(
            "the connection {} to {}",
            name(ws, &c.from),
            name(ws, &c.to)
        )),
        _ => Ok(format!("{} connections", lines.len())),
    }
}

/// The interaction a view draws (`interactionOfView`).
fn interaction_of_view<'w>(ws: &'w Workspace, view: &str) -> Option<&'w Value> {
    let id = find_view(ws, view)?.interaction.as_ref()?;
    ws.interactions.as_ref()?.get(id)
}

/// Every message of an interaction, top to bottom (`interactionMessages`), and its fragments,
/// outer first (`combinedFragments`).
fn walk<'v>(
    fragments: &'v Value,
    messages: &mut Vec<&'v Value>,
    combined: &mut Vec<&'v Value>,
) -> Applied<()> {
    let Value::Array(items) = fragments else {
        return unported("an interaction whose fragments are no list");
    };
    for item in items {
        if item.get("kind").is_some() {
            messages.push(item);
            continue;
        }
        combined.push(item);
        let Some(Value::Array(operands)) = item.get("operands") else {
            return unported("a fragment whose operands are no list");
        };
        for operand in operands {
            walk(
                operand.get("fragments").unwrap_or(&Value::Null),
                messages,
                combined,
            )?;
        }
    }
    Ok(())
}

/// `describeInteractionEvent`.
fn interaction_words(ws: &Workspace, event: &Value, kind: &str) -> Said {
    if kind == "interactionAdded" {
        let what = if event.get("notation").and_then(Value::as_str) == Some("sysmlSequence") {
            "SysML sequence view"
        } else {
            "sequence diagram"
        };
        return Ok(format!(
            "Added the {what} \"{}\"",
            js::trim(text(event, "name")?)
        ));
    }
    let view_id = text(event, "view")?;
    let view = find_view(ws, view_id);
    let notation = interaction_notation(view).unwrap_or("umlSequence");
    let named = view
        .and_then(|v| v.name.clone())
        .unwrap_or_else(|| view_title(ws, view_id));
    let diagram = format!(
        "the {} \"{named}\"",
        interaction_diagram(notation).unwrap_or("undefined")
    );
    let (mut rows, mut combined) = (Vec::new(), Vec::new());
    if let Some(interaction) = interaction_of_view(ws, view_id) {
        walk(
            interaction.get("fragments").unwrap_or(&Value::Null),
            &mut rows,
            &mut combined,
        )?;
    }
    let id_of = |v: &Value| v.get("id").and_then(Value::as_str).map(str::to_string);
    let row = |id: &str| {
        rows.iter()
            .position(|m| id_of(m).as_deref() == Some(id))
            .map_or(0, |i| i + 1)
    };
    let fragment = |id: &str| -> String {
        match combined.iter().find(|f| id_of(f).as_deref() == Some(id)) {
            None => "combined".to_string(),
            Some(f) => {
                let operator = f.get("operator").map(js::value_string).unwrap_or_default();
                match f.get("text") {
                    Some(t) if operator == "ref" && crate::event::truthy(Some(t)) => {
                        format!("ref {}", js::value_string(t))
                    }
                    _ => operator,
                }
            }
        }
    };
    let total = rows.len() as f64;
    Ok(match kind {
        "lifelineMoved" => format!(
            "Moved the lifeline {} of {diagram} to {}",
            name(ws, text(event, "object")?),
            num(number(event, "position")?.floor().max(0.0) + 1.0)
        ),
        "messageAdded" => {
            let at = if event.get("position").is_none() || event.get("fragment").is_some() {
                total
            } else {
                number(event, "position")?.floor().min(total).max(0.0)
            };
            format!(
                "Added message {} \"{}\" to {diagram}",
                num(at + 1.0),
                js::trim(text(event, "text")?)
            )
        }
        "messageEdited" => format!(
            "Changed message {} of {diagram}",
            row(text(event, "message")?)
        ),
        "messageMoved" => format!(
            "Moved message {} of {diagram} to {}",
            row(text(event, "message")?),
            num(number(event, "position")?.floor().min(total - 1.0).max(0.0) + 1.0)
        ),
        "messageRemoved" => {
            let id = text(event, "message")?;
            let said = rows
                .iter()
                .find(|m| id_of(m).as_deref() == Some(id))
                .and_then(|m| m.get("text"))
                .map_or_else(|| id.to_string(), js::value_string);
            format!("Deleted message {} \"{said}\" of {diagram}", row(id))
        }
        "fragmentAdded" => {
            let operator = text(event, "operator")?;
            let what = match event.get("text") {
                Some(Value::String(t)) if operator == "ref" && !t.is_empty() => {
                    format!("ref {}", js::trim(t))
                }
                Some(t) if operator == "ref" && crate::event::truthy(Some(t)) => {
                    return unported("a ref whose text is no text");
                }
                _ => operator.to_string(),
            };
            format!("Added the {what} fragment to {diagram}")
        }
        "fragmentEdited" => format!(
            "Changed the {} fragment of {diagram}",
            fragment(text(event, "fragment")?)
        ),
        _ => format!(
            "Deleted the {} fragment of {diagram}; its messages stay",
            fragment(text(event, "fragment")?)
        ),
    })
}

/// `describeTimingEvent`.
fn timing_words(ws: &Workspace, event: &Value, kind: &str) -> Said {
    let view_id = text(event, "view")?;
    let view = find_view(ws, view_id);
    let notation = interaction_notation(view).unwrap_or("umlTiming");
    let named = view
        .and_then(|v| v.name.clone())
        .unwrap_or_else(|| view_title(ws, view_id));
    let diagram = format!(
        "the {} \"{named}\"",
        interaction_diagram(notation).unwrap_or("undefined")
    );
    let interaction = interaction_of_view(ws, view_id);
    let listed_in = |key: &str, id: &str| -> Option<&Value> {
        interaction?
            .get(key)?
            .as_array()?
            .iter()
            .find(|c| c.get("id").and_then(Value::as_str) == Some(id))
    };
    let of = |value: Option<&Value>| {
        value
            .map(js::value_string)
            .unwrap_or_else(|| "undefined".into())
    };
    let lifeline_of = |found: &Value| -> String {
        match found.get("lifeline") {
            Some(Value::String(id)) => name(ws, id),
            other => format!("\"{}\"", of(other)),
        }
    };
    let change = |id: &str| match listed_in("stateChanges", id) {
        Some(found) => format!(
            "the state \"{}\" of {} at {}",
            of(found.get("state")),
            lifeline_of(found),
            of(found.get("at"))
        ),
        None => "a state".to_string(),
    };
    let constraint = |id: &str| match listed_in("timeConstraints", id) {
        Some(found) => format!(
            "the constraint {} of {}",
            of(found.get("text")),
            lifeline_of(found)
        ),
        None => "a constraint".to_string(),
    };
    Ok(match kind {
        "stateChangeAdded" => format!(
            "Added the state \"{}\" of {} at {} to {diagram}",
            js::trim(text(event, "state")?),
            name(ws, text(event, "lifeline")?),
            of(event.get("at"))
        ),
        "stateChangeEdited" => format!("Changed {} on {diagram}", change(text(event, "change")?)),
        "stateChangeRemoved" => {
            format!("Deleted {} from {diagram}", change(text(event, "change")?))
        }
        "timeConstraintAdded" => {
            let said = js::trim(text(event, "text")?);
            let said = if said.is_empty() || (said.starts_with('{') && said.ends_with('}')) {
                said.to_string()
            } else {
                format!("{{{said}}}")
            };
            format!(
                "Added the constraint {said} of {} to {diagram}",
                name(ws, text(event, "lifeline")?)
            )
        }
        "timeConstraintRemoved" => format!(
            "Deleted {} from {diagram}",
            constraint(text(event, "constraint")?)
        ),
        _ => {
            let style = text(event, "style")?;
            let label = match style {
                "state" => "State line",
                "value" => "Value lifeline",
                other => other,
            };
            format!(
                "Drew {} as a {} on {diagram}",
                name(ws, text(event, "lifeline")?),
                js::lower(label)
            )
        }
    })
}
