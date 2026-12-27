//! `diagramImported` with an interaction, as `packages/model/src/uml/sequenceDiagram.ts` brings
//! one in (J107, #42, #43): into the view when it draws one in the notation of the file
//! (`importInteraction`), else into a view of its own beside it (`importInteractionAnywhere`); and
//! the interactions a diagram names, each a sequence diagram of its own, the refs naming them
//! (`importNamedInteractions`).

use std::borrow::Cow;

use serde_json::{Map, Value, json};

use crate::boxes::{self, PointArg, find_view};
use crate::event::{Applied, NotApplied};
use crate::imported::{self, Diagram};
use crate::interactions::{
    self, add_interaction, combined, fragments_of, is_message, kept_interactions,
    kept_interactions_after, lifelines_of, messages,
};
use crate::js;
use crate::model::{Record, View, Workspace};
use crate::opened::find_view_inside;
use crate::overview::interaction_notation;
use crate::quick::{HashMap, HashSet};
use crate::timing;
use crate::uml_data;

type Fields = Map<String, Value>;

fn unported(what: &str) -> NotApplied {
    NotApplied::Unported(format!("diagramImported: {what}"))
}

/// `importedInteractionNotation`: a timing diagram's, a communication diagram's, else a sequence diagram's.
fn notation_of(notation: Option<&Value>) -> &'static str {
    match notation.and_then(Value::as_str) {
        Some("umlTiming") => "umlTiming",
        Some("umlCommunication") => "umlCommunication",
        _ => "umlSequence",
    }
}

/// `importedInteractionName`: the file's title without UML's "sd " of a frame, else what the drawing is.
fn name_of(title: Option<&Value>, notation: Option<&Value>) -> Applied<String> {
    let title = match title {
        None | Some(Value::Null) => "",
        Some(Value::String(title)) => title.as_str(),
        Some(_) => return Err(unported("a title that is no text")),
    };
    let title = js::trim(title);
    // `.replace(/^sd\s+/, '')`
    let title = match title.strip_prefix("sd") {
        Some(rest) if rest.starts_with(js::is_space) => rest.trim_start_matches(js::is_space),
        _ => title,
    };
    let title = js::trim(title);
    Ok(if !title.is_empty() {
        title.to_string()
    } else {
        match notation_of(notation) {
            "umlTiming" => "Timing diagram",
            "umlCommunication" => "Communication diagram",
            _ => "Sequence diagram",
        }
        .to_string()
    })
}

/// The notation an imported interaction is drawn in and what its drawing is called, for the history.
pub(crate) fn drawn_as(diagram: &Value) -> Applied<(&'static str, String)> {
    let (title, notation) = (diagram.get("title"), diagram.get("notation"));
    Ok((notation_of(notation), name_of(title, notation)?))
}

fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|n| n != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// Whether a diagram brings an interaction (`event.diagram?.interaction`, truthy).
pub fn brings_interaction(diagram: Option<&Value>) -> bool {
    truthy(diagram.and_then(|d| d.get("interaction")))
}

/// `importInteractionAnywhere`: into the view when it draws an interaction in the notation of the
/// file, else into a new view of its own beside it; refused as one change when nothing of it comes.
pub fn import_interaction_anywhere<'a>(
    ws: &'a Workspace,
    view_id: &str,
    value: Option<&Value>,
) -> Applied<Cow<'a, Workspace>> {
    let diagram = imported::read(value.ok_or_else(|| unported("no diagram"))?)?;
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let notation = notation_of(diagram.notation);
    let with_named = |imported: Workspace, target: &str, had: usize| -> Applied<Workspace> {
        let into = find_view(&imported, target).and_then(|v| v.interaction.clone());
        match into {
            None => Ok(imported),
            Some(into) => import_named_interactions(
                ws,
                Cow::Owned(imported),
                view_id,
                &diagram,
                Some((&into, had)),
            )
            .map(Cow::into_owned),
        }
    };
    if let Some(id) = &view.interaction
        && interaction_notation(view) == Some(notation)
    {
        let Cow::Owned(imported) = import_interaction(ws, view_id, &diagram)? else {
            return Ok(Cow::Borrowed(ws));
        };
        let had = ws
            .interactions
            .as_ref()
            .and_then(|all| all.get(id))
            .map_or(0, |one| fragments_of(one).len());
        return Ok(Cow::Owned(with_named(imported, view_id, had)?));
    }
    let name = name_of(diagram.title, diagram.notation)?;
    let Cow::Owned(added) = add_interaction(ws, view_id, &name, &[], "umlSequence")? else {
        return Ok(Cow::Borrowed(ws));
    };
    let made = added.views.last().expect("a view was added").id.clone();
    let mut drawn = added;
    if notation != "umlSequence" {
        drawn.views.last_mut().expect("the view").notation = Some(notation.to_string());
    }
    let Cow::Owned(imported) = import_interaction(&drawn, &made, &diagram)? else {
        return Ok(Cow::Borrowed(ws));
    };
    Ok(Cow::Owned(with_named(imported, &made, 0)?))
}

/// `importNamedInteractions`: the interactions a diagram names, each a sequence diagram of its own
/// beside the view, its lifelines the boxes of their names; then the refs that name them by the
/// file's ids, or by a name (`interactionOfRef`), name them by their ids in the workspace.
pub(crate) fn import_named_interactions<'a>(
    before: &Workspace,
    imported: Cow<'a, Workspace>,
    view_id: &str,
    diagram: &Diagram,
    into: Option<(&str, usize)>,
) -> Applied<Cow<'a, Workspace>> {
    if matches!(imported, Cow::Borrowed(_)) || (diagram.referred.is_empty() && into.is_none()) {
        return Ok(imported);
    }
    let mut next = kept_interactions_after(before, Cow::Borrowed(&imported))?.into_owned();
    // The boxes the import made, in the order of the diagram's elements (after a boundary's frame).
    let had: HashSet<&str> = before.model.objects.iter().map(|o| o.id.as_str()).collect();
    let fresh: Vec<String> = imported
        .model
        .objects
        .iter()
        .filter(|o| !had.contains(o.id.as_str()))
        .map(|o| o.id.clone())
        .collect();
    let offset = fresh.len() as isize - diagram.elements.len() as isize;
    let object_of = |element: &str| -> Option<String> {
        if offset < 0 {
            return None;
        }
        let index = diagram
            .elements
            .iter()
            .position(|one| one.id == element)
            .map_or(-1, |i| i as isize)
            + offset;
        usize::try_from(index)
            .ok()
            .and_then(|i| fresh.get(i))
            .cloned()
    };
    let mut made: HashMap<&str, String> = HashMap::default();
    for one in &diagram.referred {
        // A SysML sequence view (SysML 7/10) is a view of the box its messages stand in.
        let owner = one.owner.and_then(Value::as_str).and_then(object_of);
        let like = owner
            .as_deref()
            .and_then(|owner| find_view_inside(&next, owner))
            .map_or_else(|| view_id.to_string(), |v| v.id.clone());
        let notation = if one.notation.and_then(Value::as_str) == Some("sysmlSequence") {
            "sysmlSequence"
        } else {
            "umlSequence"
        };
        let name = match js::trim(one.name) {
            "" => "Sequence diagram",
            name => name,
        };
        let Cow::Owned(added) = add_interaction(&next, &like, name, &[], notation)? else {
            continue;
        };
        let view = added.views.last().expect("a view was added").clone();
        let mut placed = added;
        if notation == "sysmlSequence" {
            for b in &one.boxes {
                if let Some(object) = object_of(b.id)
                    && let Cow::Owned(now) =
                        boxes::place_object(&placed, &view.id, &object, PointArg::None)?
                {
                    placed = now;
                }
            }
        }
        let theirs = Diagram::of_boxes(one.boxes.clone(), one.interaction);
        next = match import_interaction(&placed, &view.id, &theirs)? {
            Cow::Owned(now) => now,
            Cow::Borrowed(_) => placed,
        };
        made.insert(
            one.id,
            view.interaction.clone().expect("a view of an interaction"),
        );
    }
    let brought = next.clone();
    let made_ids: HashSet<&str> = made.values().map(String::as_str).collect();
    let renamed = |fragments: &[Value], inside: &str| -> Applied<Vec<Value>> {
        renamed_fragments(&brought, &made, fragments, inside)
    };
    let mut interactions: Record<Value> = Record::default();
    for (id, one) in next.interactions.iter().flatten() {
        let fragments = fragments_of(one);
        let changed = if made_ids.contains(id.as_str()) {
            Some(renamed(fragments, id)?)
        } else if into.is_some_and(|(interaction, _)| interaction == id) {
            let from = into.expect("into").1.min(fragments.len());
            let mut all = fragments[..from].to_vec();
            all.extend(renamed(&fragments[from..], id)?);
            Some(all)
        } else {
            None
        };
        let one = match (changed, one) {
            (Some(fragments), Value::Object(fields)) => {
                let mut fields = fields.clone();
                fields.insert("fragments".into(), Value::Array(fragments));
                Value::Object(fields)
            }
            _ => one.clone(),
        };
        interactions.insert(id.clone(), one);
    }
    let count = before.model.objects.len();
    for (at, object) in next.model.objects.iter_mut().enumerate() {
        let Some(uml) = object.uml.as_mut().and_then(Value::as_object_mut) else {
            continue;
        };
        let node = matches!(
            uml.get("metaclass").and_then(Value::as_str),
            Some("InteractionUse" | "Interaction")
        );
        if at < count || !node {
            continue;
        }
        if let Some(now) = uml
            .get("interaction")
            .and_then(Value::as_str)
            .and_then(|names| made.get(names))
        {
            uml.insert("interaction".into(), json!(now));
        }
    }
    next.interactions = Some(interactions);
    Ok(Cow::Owned(next))
}

/// The fragments of an interaction with each ref naming the interaction brought for the one the
/// file named, else (a ref) the interaction of its text's name.
fn renamed_fragments(
    brought: &Workspace,
    made: &HashMap<&str, String>,
    fragments: &[Value],
    inside: &str,
) -> Applied<Vec<Value>> {
    fragments
        .iter()
        .map(|fragment| {
            let Some(f) = fragment.as_object() else {
                return Err(unported("a fragment that is no object"));
            };
            if is_message(f) {
                return Ok(fragment.clone());
            }
            let named = f
                .get("interaction")
                .map(|i| i.as_str().and_then(|i| made.get(i)).cloned().ok_or(()));
            let now = match named {
                Some(Ok(now)) => Some(now),
                _ if f.get("operator").and_then(Value::as_str) == Some("ref") => {
                    let text = match f.get("text") {
                        None | Some(Value::Null) => "",
                        Some(Value::String(t)) => t.as_str(),
                        Some(_) => return Err(unported("a ref's text that is no text")),
                    };
                    interaction_of_ref(brought, text, Some(inside))
                }
                _ => None,
            };
            let mut out = Fields::new();
            for (key, value) in f {
                if key != "interaction" {
                    out.insert(key.clone(), value.clone());
                }
            }
            if let Some(now) = now {
                out.insert("interaction".into(), json!(now));
            }
            let Some(Value::Array(operands)) = f.get("operands") else {
                return Err(unported("operands that are no list"));
            };
            let operands = operands
                .iter()
                .map(|operand| {
                    let Some(operand) = operand.as_object() else {
                        return Err(unported("an operand that is no object"));
                    };
                    let inner = operand
                        .get("fragments")
                        .and_then(Value::as_array)
                        .ok_or_else(|| unported("an operand's fragments that are no list"))?;
                    let mut operand = operand.clone();
                    operand.insert(
                        "fragments".into(),
                        Value::Array(renamed_fragments(brought, made, inner, inside)?),
                    );
                    Ok(Value::Object(operand))
                })
                .collect::<Applied<Vec<_>>>()?;
            out.insert("operands".into(), Value::Array(operands));
            Ok(Value::Object(out))
        })
        .collect()
}

/// `refInteractionName`: a ref's text without the attribute its return value goes to, the
/// arguments and the return value, trimmed.
fn ref_interaction_name(text: &str) -> &str {
    // `text.replace(/^[^=():]*=(?!=)/, '')`
    let named = match text.find(['=', '(', ')', ':']) {
        Some(at) if text[at..].starts_with('=') && !text[at + 1..].starts_with('=') => {
            &text[at + 1..]
        }
        _ => text,
    };
    js::trim(named.split(['(', ':']).next().unwrap_or_default())
}

/// `interactionName`: the name of the view that draws an interaction as a sequence diagram, else
/// of any view of it.
pub(crate) fn interaction_name<'w>(ws: &'w Workspace, id: &str) -> Option<&'w str> {
    let of = |v: &&View| v.interaction.as_deref() == Some(id);
    ws.views
        .iter()
        .map(|v| &**v)
        .filter(of)
        .find(|v| interaction_notation(v) == Some("umlSequence"))
        .or_else(|| ws.views.iter().map(|v| &**v).find(of))
        .and_then(|v| v.name.as_deref())
}

/// `namedInteractions`: the interactions some view shows, each by its name, in the workspace's order.
#[cfg(feature = "full")]
pub(crate) fn named_interactions(ws: &Workspace) -> impl Iterator<Item = (&str, &str)> {
    let ids = ws.interactions.iter().flat_map(|all| all.keys());
    ids.filter_map(|id| Some((id.as_str(), interaction_name(ws, id)?)))
}

/// `interactionOfRef`: the one interaction called as a ref's text names it, not the one the ref
/// is in; else why none.
pub(crate) fn ref_target(
    ws: &Workspace,
    text: &str,
    inside: Option<&str>,
) -> Result<String, String> {
    let name = ref_interaction_name(text);
    if name.is_empty() {
        return Err("its text names no interaction".into());
    }
    if inside.is_some_and(|inside| interaction_name(ws, inside) == Some(name)) {
        return Err(format!("it is in the interaction called \"{name}\""));
    }
    let called: Vec<&String> = ws
        .interactions
        .iter()
        .flat_map(|all| all.keys())
        .filter(|id| interaction_name(ws, id) == Some(name))
        .collect();
    match called.as_slice() {
        [one] => Ok((*one).clone()),
        [] => Err(format!("no interaction is called \"{name}\"")),
        all => Err(format!("{} interactions are called \"{name}\"", all.len())),
    }
}

/// `interactionOfRef`, the interaction only.
fn interaction_of_ref(ws: &Workspace, text: &str, inside: Option<&str>) -> Option<String> {
    ref_target(ws, text, inside).ok()
}

/// `whyRefNamesNone`: why a ref names no interaction (#45); "it was given its name only" when one
/// interaction has its name.
pub(crate) fn why_ref_names_none(ws: &Workspace, text: &str, inside: Option<&str>) -> String {
    ref_target(ws, text, inside)
        .err()
        .unwrap_or_else(|| "it was given its name only".into())
}

/// `importInteraction`: an interaction read from a file brought into the view of one: each
/// participant the box of its name the view can show, else a new box; its messages and fragments
/// after those it has, and what a timing diagram says. Refused on a view of no interaction.
pub(crate) fn import_interaction<'a>(
    ws: &'a Workspace,
    view_id: &str,
    diagram: &Diagram,
) -> Applied<Cow<'a, Workspace>> {
    let Some(view) = find_view(ws, view_id) else {
        return Ok(Cow::Borrowed(ws));
    };
    let Some(theirs) = diagram.interaction.filter(|i| truthy(Some(i))) else {
        return Ok(Cow::Borrowed(ws));
    };
    if view.interaction.is_none() || !imported::is_valid(diagram) {
        return Ok(Cow::Borrowed(ws));
    }
    let mut next: Workspace = ws.clone();
    let mut ids: HashMap<&str, String> = HashMap::default();
    for element in &diagram.elements {
        let name = js::trim(element.name);
        let here = find_view(&next, view_id).expect("the view");
        let on_view = next
            .model
            .objects
            .iter()
            .find(|o| o.name == name && here.positions.contains_key(&o.id))
            .map(|o| o.id.clone());
        let known = on_view.clone().or_else(|| {
            next.model
                .objects
                .iter()
                .find(|o| {
                    o.name == name
                        && boxes::placeable(&next, here, &o.id)
                        && !boxes::is_sticky_note(Some(o))
                })
                .map(|o| o.id.clone())
        });
        if let Some(known) = known {
            if on_view.is_none()
                && let Cow::Owned(placed) =
                    boxes::place_object(&next, view_id, &known, PointArg::None)?
            {
                next = placed;
            }
            ids.insert(element.id, known);
            continue;
        }
        let had: HashSet<String> = next.model.objects.iter().map(|o| o.id.clone()).collect();
        let mut details = Fields::new();
        if let Some(description) = element.description {
            details.insert("description".into(), json!(description));
        }
        if let Some(uml) = uml_data::tidy_uml_element(element.uml) {
            details.insert("uml".into(), uml);
        }
        let called = if name.is_empty() { element.id } else { name };
        if let Cow::Owned(added) = boxes::add_object(
            &next,
            view_id,
            Some(&json!(element.kind)),
            Some(&json!(called)),
            Some(&Value::Object(details)),
            PointArg::None,
            None,
        )? {
            next = added;
            // `addObject` gives the model and the views only; the interactions are carried over, the
            // SysML texts are not: those the change before had come back after it (`keptSysmlSources`),
            // so a text a diagram brought with it is lost (as the model does it).
            next.sysml_sources = None;
        }
        if let Some(made) = next.model.objects.iter().find(|o| !had.contains(&o.id)) {
            ids.insert(element.id, made.id.clone());
        }
    }
    let next = kept_interactions(Cow::Owned(next))?.into_owned();
    let interaction_id = find_view(&next, view_id)
        .and_then(|v| v.interaction.clone())
        .expect("a view of an interaction");
    let Some(here) = next
        .interactions
        .as_ref()
        .and_then(|all| all.get(&interaction_id))
        .filter(|one| truthy(Some(one)))
        .cloned()
    else {
        return Ok(Cow::Owned(next));
    };
    interactions::shaped(&here)?;
    // Fresh ids after those the interaction has; ends by the boxes they are now.
    let highest = |prefix: &str| {
        let fragments = fragments_of(&here);
        messages(fragments)
            .into_iter()
            .chain(combined(fragments))
            .filter_map(|f| f.get("id").and_then(Value::as_str))
            .map(|id| interactions::number_after(id, prefix))
            .fold(0.0_f64, f64::max)
    };
    let mut fresh = Fresh {
        message: highest("m"),
        fragment: highest("f"),
        ids: &ids,
        refs: HashMap::default(),
    };
    // The fragments' fresh ids, for a message on a gate of a ref, which may stand before it.
    let mut counted = fresh.fragment;
    for one in combined(fragments_of(theirs)) {
        counted += 1.0;
        let id = one.get("id").and_then(Value::as_str).unwrap_or_default();
        fresh.refs.insert(id.to_string(), numbered("f", counted)?);
    }
    let lifeline = |id: &str| ids.get(id).cloned().unwrap_or_else(|| id.to_string());
    let ordered: Vec<String> = lifelines_of(theirs)
        .iter()
        .map(|l| {
            l.get("object")
                .and_then(Value::as_str)
                .map(lifeline)
                .ok_or_else(|| unported("a lifeline of no box"))
        })
        .collect::<Applied<_>>()?;
    let mine = lifelines_of(&here);
    let mut lifelines: Vec<Value> = mine
        .iter()
        .filter(|l| {
            !l.get("object")
                .and_then(Value::as_str)
                .is_some_and(|o| ordered.iter().any(|x| x == o))
        })
        .cloned()
        .collect();
    // A lifeline there that the file names twice is one object in the reference, twice in the
    // list: what is done to it (`setTimelineStyle` maps by identity) is done to both.
    let mut shared: Vec<Option<usize>> = vec![None; lifelines.len()];
    for object in &ordered {
        let there = mine
            .iter()
            .position(|l| l.get("object").and_then(Value::as_str) == Some(object.as_str()));
        lifelines.push(there.map_or_else(|| json!({ "object": object }), |i| mine[i].clone()));
        shared.push(there);
    }
    let mut fragments = fragments_of(&here).to_vec();
    fragments.extend(fresh.fragments(fragments_of(theirs))?);
    let Value::Object(mut fields) = here else {
        return Err(unported("an interaction that is no object"));
    };
    fields.insert("lifelines".into(), Value::Array(lifelines));
    fields.insert("fragments".into(), Value::Array(fragments));
    let mut result = Value::Object(fields);
    // What a timing diagram adds stays; the file's comes after it.
    for one in lifelines_of(theirs) {
        if one.get("timeline").and_then(Value::as_str) == Some("value") {
            let object = one.get("object").and_then(Value::as_str).map(lifeline);
            if let Some(mut now) = timing::set_timeline_style(
                &result,
                object.clone().map(Value::String).as_ref(),
                Some(&json!("value")),
            )? {
                // The one it set, and those that are the same object; each is a new one now.
                let set = lifelines_of(&now)
                    .iter()
                    .position(|l| l.get("object").and_then(Value::as_str) == object.as_deref());
                if let (Some(set), Some(Value::Array(items))) = (set, now.get_mut("lifelines")) {
                    let group = shared[set];
                    for (i, item) in items.iter_mut().enumerate() {
                        if i != set && group.is_some() && shared[i] == group {
                            if let Value::Object(fields) = item {
                                fields.insert("timeline".into(), json!("value"));
                            }
                            shared[i] = None;
                        }
                    }
                    shared[set] = None;
                }
                result = now;
            }
        }
    }
    for change in list(theirs, "stateChanges")? {
        let object = change.get("lifeline").and_then(Value::as_str).map(lifeline);
        if let Some(now) = timing::add_state_change(
            &result,
            object.map(Value::String).as_ref(),
            change.get("at"),
            change.get("state"),
        )? {
            result = now;
        }
    }
    for constraint in list(theirs, "timeConstraints")? {
        let object = constraint
            .get("lifeline")
            .and_then(Value::as_str)
            .map(lifeline);
        let text = match constraint.get("text") {
            Some(Value::String(t)) => timing::time_constraint_text(t),
            _ => return Err(unported("a time constraint's text that is no text")),
        };
        let number = |v: Option<&Value>| v.map(|v| v.as_f64());
        let same = list(&result, "timeConstraints")?.iter().any(|one| {
            one.get("lifeline").and_then(Value::as_str) == object.as_deref()
                && number(one.get("from")) == number(constraint.get("from"))
                && number(one.get("to")) == number(constraint.get("to"))
                && one.get("text").and_then(Value::as_str) == Some(text.as_str())
        });
        if same {
            continue;
        }
        if let Some(now) = timing::add_time_constraint(
            &result,
            object.map(Value::String).as_ref(),
            constraint.get("from"),
            constraint.get("to"),
            Some(&json!(text)),
        )? {
            result = now;
        }
    }
    let mut out = next;
    out.interactions
        .get_or_insert_with(Record::default)
        .insert(interaction_id, result);
    Ok(Cow::Owned(kept_interactions(Cow::Owned(out))?.into_owned()))
}

/// A list of what a timing diagram says, none when there is none.
fn list<'v>(interaction: &'v Value, key: &str) -> Applied<&'v [Value]> {
    match interaction.get(key) {
        None | Some(Value::Null) => Ok(&[]),
        Some(Value::Array(items)) => Ok(items),
        Some(_) => Err(unported(&format!("{key} that are no list"))),
    }
}

/// `${prefix}${n}` for a count JavaScript counts exactly.
fn numbered(prefix: &str, n: f64) -> Applied<String> {
    if n >= 9_007_199_254_740_991.0 {
        return Err(unported("with an id numbered past what counts exactly"));
    }
    Ok(format!("{prefix}{}", n as u64))
}

/// The file's fragments with fresh ids, their ends the boxes they are now.
struct Fresh<'i> {
    message: f64,
    fragment: f64,
    ids: &'i HashMap<&'i str, String>,
    refs: HashMap<String, String>,
}

impl Fresh<'_> {
    fn lifeline(&self, value: &Value) -> Value {
        match value.as_str().and_then(|id| self.ids.get(id)) {
            Some(now) => json!(now),
            None => value.clone(),
        }
    }

    fn fragments(&mut self, items: &[Value]) -> Applied<Vec<Value>> {
        items.iter().map(|item| self.fragment(item)).collect()
    }

    fn fragment(&mut self, item: &Value) -> Applied<Value> {
        let Some(f) = item.as_object() else {
            return Err(unported("a fragment that is no object"));
        };
        let mut out = Fields::new();
        if is_message(f) {
            self.message += 1.0;
            let id = numbered("m", self.message)?;
            for (key, value) in f {
                match key.as_str() {
                    "connection" | "gate" => {}
                    "from" | "to" => {
                        out.insert(key.clone(), self.lifeline(value));
                    }
                    _ => {
                        out.insert(key.clone(), value.clone());
                    }
                }
            }
            out.insert("id".into(), json!(id));
            if let Some(gate) = f.get("gate").filter(|g| truthy(Some(g))) {
                let to = gate
                    .get("ref")
                    .and_then(Value::as_str)
                    .and_then(|r| self.refs.get(r));
                let gate = match (to, gate) {
                    (Some(to), Value::Object(fields)) => {
                        let mut fields = fields.clone();
                        fields.insert("ref".into(), json!(to));
                        Value::Object(fields)
                    }
                    _ => gate.clone(),
                };
                out.insert("gate".into(), gate);
            }
            return Ok(Value::Object(out));
        }
        let id = match f
            .get("id")
            .and_then(Value::as_str)
            .and_then(|id| self.refs.get(id))
        {
            Some(id) => id.clone(),
            None => {
                self.fragment += 1.0;
                numbered("f", self.fragment)?
            }
        };
        let Some(Value::Array(operands)) = f.get("operands") else {
            return Err(unported("operands that are no list"));
        };
        let mut done = Vec::with_capacity(operands.len());
        for operand in operands {
            let Some(operand) = operand.as_object() else {
                return Err(unported("an operand that is no object"));
            };
            let inner = operand
                .get("fragments")
                .and_then(Value::as_array)
                .ok_or_else(|| unported("an operand's fragments that are no list"))?;
            let mut operand = operand.clone();
            operand.insert("fragments".into(), Value::Array(self.fragments(inner)?));
            done.push(Value::Object(operand));
        }
        for (key, value) in f {
            out.insert(key.clone(), value.clone());
        }
        out.insert("id".into(), json!(id));
        out.insert("operands".into(), Value::Array(done));
        if let Some(covers) = f.get("covers").filter(|c| truthy(Some(c))) {
            let Some(covers) = covers.as_array() else {
                return Err(unported("covers that are no list"));
            };
            let covers = covers.iter().map(|c| self.lifeline(c)).collect();
            out.insert("covers".into(), Value::Array(covers));
        }
        Ok(Value::Object(out))
    }
}
