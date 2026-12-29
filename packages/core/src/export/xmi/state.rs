//! `uml/xmiState.ts`: the state machine of the view, its vertices and transitions.

use std::collections::HashMap;

use indexmap::IndexMap;
use serde_json::Value;

use super::context::{Context, ends, name, uml};
use super::node::{Id, element};
use super::parts::{NAMED, has_only, line_has_only};
use crate::export::words::{id, metaclass, text};
use crate::uml_data::element_parts;

pub(super) const MACHINE: &str = "drillgram-statemachine";

const VERTICES: &[&str] = &["State", "FinalState", "Pseudostate"];

pub(super) fn takes_box(one: &Value) -> bool {
    metaclass(one)
        .is_some_and(|of| VERTICES.contains(&of) && has_only(one, &[NAMED, element_parts(of)]))
}

pub(super) fn takes_line(line: &Value, context: &Context) -> bool {
    let (from, to) = ends(line);
    metaclass(line) == Some("Transition")
        && line_has_only(line)
        && [from, to].iter().all(|end| context.is_a(end, VERTICES))
}

pub(super) fn write(context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
    if boxes.is_empty() {
        return Vec::new();
    }
    let hold = |of: Id, one: Id| (context.nodes).change(of, |node| node.children.push(one));
    let boxes: Vec<&Value> = boxes.iter().map(|at| &context.boxes[*at]).collect();
    let mut vertices: HashMap<&str, Id> = HashMap::new();
    for one in &boxes {
        let of = metaclass(one).unwrap_or_default();
        let made = element("subvertex", of, id(one))
            .with("name", name(one))
            .with("visibility", uml(one, "visibility"))
            .with("kind", uml(one, "kind"));
        vertices.insert(id(one), context.add(made));
    }
    let top = context.add(element("region", "Region", &format!("{MACHINE}-region")));
    let mut points = Vec::new();
    // The regions of each state that has vertices in it, by name.
    let mut regions: HashMap<&str, IndexMap<&str, Id>> = HashMap::new();
    // The state each vertex stands in, written here; none for one at the top.
    let state_of: HashMap<&str, &str> = (boxes.iter())
        .filter_map(|one| {
            let owner = context.owner_of(id(one))?;
            let held = vertices.contains_key(owner) && context.is_a(owner, &["State"]);
            held.then_some((id(one), owner))
        })
        .collect();
    // The region each vertex is in, for its transitions.
    let mut placed: HashMap<&str, Id> = HashMap::new();
    for one in &boxes {
        let made = vertices[id(one)];
        let state = state_of.get(id(one)).copied();
        let named = text(one, "region");
        if named.is_none() && matches!(uml(one, "kind"), Some("entryPoint" | "exitPoint")) {
            (context.nodes).change(made, |node| node.tag = "connectionPoint".into());
            match state {
                None => points.push(made),
                Some(state) => hold(vertices[state], made),
            }
            continue;
        }
        let region = state.map_or(top, |state| {
            let own = regions.entry(state).or_default();
            let next = own.len() + 1;
            *own.entry(named.unwrap_or_default()).or_insert_with(|| {
                let id = format!("{state}.region.{next}");
                let region = context.add(element("region", "Region", &id).with("name", named));
                hold(vertices[state], region);
                region
            })
        });
        hold(region, made);
        placed.insert(id(one), region);
    }
    // A connection point's transitions are kept where its state is, or at the top.
    let region_for = |vertex: &str| {
        let mut at = vertex;
        loop {
            match (placed.get(at), state_of.get(at)) {
                (Some(region), _) => return *region,
                (None, Some(state)) => at = state,
                (None, None) => return top,
            }
        }
    };
    let mut events = Vec::new();
    for at in lines {
        let (line, id) = (&context.lines[*at], &context.line_ids[*at]);
        let (from, to) = ends(line);
        let mut children = Vec::new();
        let guard = uml(line, "guard").map(|said| {
            let guard = format!("{id}.guard");
            let specification = format!("{guard}.specification");
            let said = context.nodes.opaque("specification", &specification, said);
            children.push(context.add(element("ownedRule", "Constraint", &guard).holding([said])));
            guard
        });
        if let Some(effect) = uml(line, "effect") {
            let body = context.nodes.body(effect);
            let made = element("effect", "OpaqueBehavior", &format!("{id}.effect"));
            children.push(context.add(made.holding([body])));
        }
        if let Some(trigger) = uml(line, "trigger") {
            let event = format!("{id}.event");
            let made = element("packagedElement", "AnyReceiveEvent", &event).with("name", trigger);
            events.push(context.add(made));
            let made = element("trigger", "Trigger", &format!("{id}.trigger"))
                .with("name", trigger)
                .with("event", event);
            children.push(context.add(made));
        }
        let made = element("transition", "Transition", id)
            .with("name", text(line, "label"))
            .with("source", from)
            .with("target", to)
            .with("guard", guard)
            .holding(children);
        hold(region_for(from), context.add(made));
    }
    let machine = element("packagedElement", "StateMachine", MACHINE)
        .with("name", context.title())
        .holding(points)
        .holding([top]);
    std::iter::once(context.add(machine))
        .chain(events)
        .collect()
}
