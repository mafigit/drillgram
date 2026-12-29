//! `uml/xmiActivity.ts`: the activity of the view, its nodes and flows, its partitions and interruptible regions.

use std::collections::HashSet;

use indexmap::IndexMap;
use serde_json::Value;

use super::class::joined;
use super::context::{Context, ends, name, uml, uml_is};
use super::interaction::{referred_by_refs, referred_id};
use super::node::{Id, element, xml_name};
use super::parts::{NAMED, flag, has_only, line_has_only};
use crate::export::words::{id, list, metaclass, text};

pub(super) const ACTIVITY: &str = "drillgram-activity";

/// What each node of an activity is written as (`ACTIVITY_NODE_WRITTEN`).
const WRITTEN: &[(&str, &str)] = &[
    ("Action", "OpaqueAction"),
    ("CallBehaviorAction", "CallBehaviorAction"),
    ("ObjectNode", "CentralBufferNode"),
    ("InitialNode", "InitialNode"),
    ("ActivityFinalNode", "ActivityFinalNode"),
    ("FlowFinalNode", "FlowFinalNode"),
    ("DecisionNode", "DecisionNode"),
    ("MergeNode", "MergeNode"),
    ("ForkNode", "ForkNode"),
    ("JoinNode", "JoinNode"),
];

/// Whether a node is an interaction overview's.
fn is_overviews(of: &str) -> bool {
    matches!(of, "InteractionUse" | "Interaction")
}

pub(super) fn written_as(of: &str) -> &'static str {
    let found = WRITTEN.iter().find(|(given, _)| *given == of);
    found.map_or("CallBehaviorAction", |(_, written)| written)
}

pub(super) fn takes_box(one: &Value) -> bool {
    let Some(of) = metaclass(one) else {
        return false;
    };
    (WRITTEN.iter().any(|(given, _)| *given == of) && has_only(one, &[NAMED]))
        || (is_overviews(of) && has_only(one, &[NAMED, &["interaction"]]))
}

pub(super) fn takes_line(line: &Value, context: &Context) -> bool {
    let (from, to) = ends(line);
    let is_node = |end: &str| {
        let of = context.metaclass_of(end);
        of.is_some_and(|of| WRITTEN.iter().any(|(_, written)| *written == of))
    };
    matches!(metaclass(line), Some("ControlFlow" | "ObjectFlow"))
        && line_has_only(line)
        && is_node(from)
        && is_node(to)
}

/// `frameXmiId`: the id of a frame of the view in the file.
pub(super) fn frame_id(frame: &Value) -> String {
    format!("drillgram-frame-{}", xml_name(id(frame)))
}

/// The groups of the activity, and the flows that interrupt one.
fn groups<'c>(
    context: &Context,
    nodes: &HashSet<&str>,
    interrupting: &[(&'c str, &str)],
) -> (Vec<Id>, HashSet<&'c str>) {
    let mut interrupts = HashSet::new();
    let mut taken = HashSet::new();
    let mut made = Vec::new();
    for frame in list(context.diagram, "frames") {
        let of = match text(frame, "style") {
            Some("umlPartition") => "ActivityPartition",
            Some("umlInterruptibleRegion") => "InterruptibleActivityRegion",
            _ => continue,
        };
        let base = frame_id(frame);
        let mut id = base.clone();
        let mut n = 2;
        while !taken.insert(id.clone()) {
            id = format!("{base}-{n}");
            n += 1;
        }
        let members = list(frame, "members").iter().filter_map(Value::as_str);
        let held: Vec<&str> = members.filter(|member| nodes.contains(member)).collect();
        let mut leaving = Vec::new();
        if of == "InterruptibleActivityRegion" {
            let from = interrupting.iter().filter(|(_, from)| held.contains(from));
            leaving.extend(from.map(|(edge, _)| *edge));
        }
        interrupts.extend(leaving.iter().copied());
        made.push(
            context.add(
                element("group", of, &id)
                    .with("name", name(frame))
                    .with("node", joined(&held))
                    .with("interruptingEdge", joined(&leaving)),
            ),
        );
    }
    (made, interrupts)
}

pub(super) fn write(context: &Context, boxes: &[usize], lines: &[usize]) -> Vec<Id> {
    if boxes.is_empty() {
        return Vec::new();
    }
    let boxes: Vec<&Value> = boxes.iter().map(|at| &context.boxes[*at]).collect();
    let mut own = Vec::new();
    // UML asks every call behavior action to call a behavior: one that names none calls one of its own.
    let mut behaviour_of = |one: &Value, of: &str| {
        let overview = is_overviews(of);
        if let Some(interaction) = uml(one, "interaction").filter(|_| overview) {
            return Some(referred_id(interaction));
        }
        if !overview && of != "CallBehaviorAction" {
            return None;
        }
        let behaviour = format!("{}-behavior", id(one));
        let of = if overview { "Interaction" } else { "Activity" };
        let made = element("packagedElement", of, &behaviour).with("name", name(one));
        own.push(context.add(made));
        Some(behaviour)
    };
    let mut held = Vec::new();
    for one in &boxes {
        let of = metaclass(one).unwrap_or_default();
        let mut made = element("node", written_as(of), id(one))
            .with("name", name(one))
            .with("visibility", uml(one, "visibility"))
            .with("behavior", behaviour_of(one, of));
        if is_overviews(of) {
            made = made
                .keeping("metaclass", of)
                .keeping("interaction", uml(one, "interaction"));
        }
        held.push(context.add(made));
    }
    let interrupting: Vec<(&str, &str)> = (lines.iter())
        .filter(|at| uml_is(&context.lines[**at], "interrupting"))
        .map(|at| (context.line_ids[*at].as_str(), ends(&context.lines[*at]).0))
        .collect();
    let nodes = boxes.iter().map(|one| id(one)).collect();
    let (groups, interrupts) = groups(context, &nodes, &interrupting);
    for at in lines {
        let (line, id) = (&context.lines[*at], context.line_ids[*at].as_str());
        let (from, to) = ends(line);
        let guard = uml(line, "guard")
            .map(|said| (context.nodes).opaque("guard", &format!("{id}.guard"), said));
        let apart = uml_is(line, "interrupting") && !interrupts.contains(id);
        held.push(
            context.add(
                element("edge", metaclass(line).unwrap_or_default(), id)
                    .with("name", text(line, "label"))
                    .with("source", from)
                    .with("target", to)
                    .holding(guard)
                    .keeping("interrupting", flag(apart)),
            ),
        );
    }
    // The interactions an overview's nodes call that the diagram does not carry whole, once each.
    let by_refs = referred_by_refs(context.diagram);
    let mut called: IndexMap<&str, Id> = IndexMap::new();
    for one in &boxes {
        let overview = metaclass(one).is_some_and(is_overviews);
        let Some(interaction) = uml(one, "interaction").filter(|_| overview) else {
            continue;
        };
        if by_refs.contains(interaction) || called.contains_key(interaction) {
            continue;
        }
        let made = element("packagedElement", "Interaction", &referred_id(interaction));
        called.insert(interaction, context.add(made.with("name", name(one))));
    }
    let activity = element("packagedElement", "Activity", ACTIVITY)
        .with("name", context.title())
        .holding(held)
        .holding(groups);
    let mut written = vec![context.add(activity)];
    written.extend(called.into_values());
    written.extend(own);
    written
}
