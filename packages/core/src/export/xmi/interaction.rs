//! `uml/xmiInteraction.ts`: a sequence diagram's interaction and those the diagram names, each a
//! `uml:Interaction` with its lifelines, messages, fragments, gates and what a timing diagram says of time.

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::Value;

use super::class::joined;
use super::context::{Context, name, uml_list};
use super::node::{Id, element, id_part};
use super::parts::TYPES;
use crate::export::words::{id, list, text};
use crate::js::{self, number_string};

pub(super) const INTERACTION: &str = "drillgram-interaction";

pub(super) fn lifeline_id(object: &str, interaction: &str) -> String {
    format!("{interaction}-lifeline-{object}")
}

/// The id of an interaction named by its id in the workspace.
pub(super) fn referred_id(interaction: &str) -> String {
    format!("drillgram-referred-{interaction}")
}

fn is_message(fragment: &Value) -> bool {
    fragment.get("kind").is_some()
}

fn refs<'v>(fragments: &'v [Value], found: &mut HashSet<&'v str>) {
    for fragment in fragments.iter().filter(|one| !is_message(one)) {
        if text(fragment, "operator") == Some("ref") {
            found.extend(text(fragment, "interaction"));
        }
        for operand in list(fragment, "operands") {
            refs(list(operand, "fragments"), found);
        }
    }
}

/// The interactions the diagram names, by their ids in the workspace, as JavaScript lists them.
fn named(diagram: &Value) -> Vec<(&str, &Value)> {
    let Some(Value::Object(all)) = diagram.get("referred") else {
        return Vec::new();
    };
    let ids = js::keys(all).into_iter();
    ids.map(|id| (id.as_str(), &all[id])).collect()
}

/// `referredByRefs`: the interactions the refs name, and those the diagram carries whole.
pub(super) fn referred_by_refs(diagram: &Value) -> HashSet<&str> {
    let mut found = HashSet::new();
    let named = named(diagram);
    let own = diagram.get("interaction");
    for interaction in own
        .into_iter()
        .chain(named.iter().filter_map(|one| one.1.get("interaction")))
    {
        refs(list(interaction, "fragments"), &mut found);
    }
    found.extend(named.iter().map(|one| one.0));
    found
}

/// `timeConstraintBounds`: `{t..t+3}` is `t` and `t+3`, `{t = 4}` one bound; none when they cannot say it as it is.
fn bounds_of(said: &str) -> Option<Vec<&str>> {
    let inner = said.strip_prefix('{')?.strip_suffix('}')?;
    let bounds = match inner.split_once("..") {
        Some((from, to)) => vec![from, to],
        None => vec![inner],
    };
    let plain = |bound: &&str| !bound.is_empty() && js::trim(bound) == *bound;
    bounds.iter().all(plain).then_some(bounds)
}

/// The first message in these fragments, top to bottom.
fn first_message(fragments: &[Value]) -> Option<&Value> {
    fragments.iter().find_map(|fragment| {
        if is_message(fragment) {
            return Some(fragment);
        }
        (list(fragment, "operands").iter()).find_map(|one| first_message(list(one, "fragments")))
    })
}

/// When each message is: its own time, else its row.
fn timed<'v>(fragments: &'v [Value], rows: &mut usize, times: &mut HashMap<&'v str, f64>) {
    for fragment in fragments {
        if is_message(fragment) {
            *rows += 1;
            let at = fragment.get("at").and_then(Value::as_f64);
            times.insert(id(fragment), at.unwrap_or(*rows as f64));
            continue;
        }
        for operand in list(fragment, "operands") {
            timed(list(operand, "fragments"), rows, times);
        }
    }
}

/// An interaction being written.
struct Writer<'c, 'd> {
    context: &'c Context<'d>,
    /// Its id in the file.
    of: &'c str,
    /// The boxes of an interaction that is not the diagram's own.
    boxes: Option<&'d [Value]>,
    taken: HashSet<String>,
    rules: Vec<Id>,
    packaged: Vec<Id>,
    messages: Vec<Id>,
    formal_gates: Vec<Id>,
    /// The gates of each ref, and the element of each ref, by the ref's own id.
    actual_gates: HashMap<&'d str, Vec<Id>>,
    uses: HashMap<&'d str, Id>,
}

/// The interactions refs name that the diagram does not carry, by their ids in the file.
type Stubs = IndexMap<String, Id>;

impl<'d> Writer<'_, 'd> {
    fn box_of(&self, object: &str) -> Option<&'d Value> {
        match self.boxes {
            None => self.context.box_of(object),
            Some(boxes) => boxes.iter().find(|one| id(one) == object),
        }
    }

    fn lifeline(&self, object: &str) -> String {
        lifeline_id(object, self.of)
    }

    /// The id of a part by its own, and that own id where it was changed to fit.
    fn id_of(&mut self, own: &str) -> (String, Option<String>) {
        let base = format!("{}-{}", self.of, id_part(own));
        let mut id = base.clone();
        let mut n = 2;
        while !self.taken.insert(id.clone()) {
            id = format!("{base}-{n}");
            n += 1;
        }
        let same = id == format!("{}-{own}", self.of);
        (id, (!same).then(|| own.to_string()))
    }

    /// That an element happens at a time: a time constraint, its interval one time expression.
    fn fix(&mut self, of: &str, time: f64) {
        let context = self.context;
        let expression = format!("{of}-at-time");
        let interval = element(
            "specification",
            "TimeInterval",
            &format!("{of}-at-interval"),
        )
        .with("min", expression.as_str())
        .with("max", expression.as_str());
        let rule = element("ownedRule", "TimeConstraint", &format!("{of}-at"))
            .with("constrainedElement", of)
            .holding([context.add(interval)]);
        self.rules.push(context.add(rule));
        let whole = time.fract() == 0.0 && time.abs() <= 9_007_199_254_740_991.0;
        let literal = if whole {
            "LiteralInteger"
        } else {
            "LiteralReal"
        };
        let value = element("expr", literal, &format!("{expression}-value"))
            .with("value", number_string(time));
        let made =
            element("packagedElement", "TimeExpression", &expression).holding([context.add(value)]);
        self.packaged.push(context.add(made));
    }

    /// The operation of the receiver's class a call names, by its id.
    fn signature(&self, message: &Value) -> Option<String> {
        let operation = text(message, "operation")?;
        let to = text(message, "to")?;
        let operations = uml_list(self.context.box_of(to)?, "operations");
        let at = (operations.iter()).position(|one| text(one, "name") == Some(operation))?;
        (self.context.is_a(to, TYPES)).then(|| format!("{to}.operation.{}", at + 1))
    }

    fn message(&mut self, message: &'d Value) -> Vec<Id> {
        let context = self.context;
        let (id, own) = self.id_of(id(message));
        let kind = text(message, "kind").unwrap_or_default();
        let gate = message.get("gate").filter(|gate| gate.is_object());
        // An end on a gate is that gate: one of the interaction, or of its ref.
        let on = gate.and_then(|gate| text(gate, "end"));
        let gate_id = format!("{id}-gate");
        let end = |side: &str, called: &str| match on == Some(side) {
            true => gate_id.clone(),
            false => format!("{id}-{called}"),
        };
        let (send, receive) = (end("from", "send"), end("to", "receive"));
        if let Some(gate) = gate {
            let of = text(gate, "ref");
            let tag = if of.is_some() {
                "actualGate"
            } else {
                "formalGate"
            };
            let made = element(tag, "Gate", &gate_id)
                .with("name", text(gate, "name"))
                .with("message", id.as_str());
            let made = context.add(made);
            match of {
                None => self.formal_gates.push(made),
                Some(of) => self.actual_gates.entry(of).or_default().push(made),
            }
        }
        let sort = match kind {
            "sync" => "synchCall",
            "async" => "asynchCall",
            "reply" => "reply",
            "create" => "createMessage",
            "destroy" => "deleteMessage",
            _ => "",
        };
        let signature = self.signature(message);
        let unsigned = text(message, "operation").filter(|_| signature.is_none());
        let made = element("message", "Message", &id)
            .with("name", text(message, "text"))
            .with("messageSort", sort)
            .with("sendEvent", send.as_str())
            .with("receiveEvent", receive.as_str())
            .with("signature", signature)
            .keeping("id", own)
            .keeping("operation", unsigned)
            .keeping("connection", text(message, "connection"))
            .keeping("gateLifeline", on.and_then(|end| text(message, end)));
        self.messages.push(context.add(made));
        if let Some(at) = message.get("at").and_then(Value::as_f64) {
            self.fix(if on == Some("from") { &receive } else { &send }, at);
        }
        let occurrence = |occurrence: &str, end: &str, of: &str| {
            let object = text(message, end).unwrap_or_default();
            context.add(
                element("fragment", of, occurrence)
                    .with("covered", self.lifeline(object))
                    .with("message", id.as_str()),
            )
        };
        let mut made = Vec::new();
        let plain = "MessageOccurrenceSpecification";
        if on != Some("from") {
            made.push(occurrence(&send, "from", plain));
        }
        if on != Some("to") {
            let destroyed = "DestructionOccurrenceSpecification";
            let of = if kind == "destroy" { destroyed } else { plain };
            made.push(occurrence(&receive, "to", of));
        }
        made
    }

    fn fragments(&mut self, fragments: &'d [Value], stubs: &mut Stubs) -> Vec<Id> {
        let context = self.context;
        let mut made = Vec::new();
        for fragment in fragments {
            if is_message(fragment) {
                made.extend(self.message(fragment));
                continue;
            }
            let (id, own) = self.id_of(id(fragment));
            let covers: Vec<String> = (list(fragment, "covers").iter())
                .filter_map(|object| Some(self.lifeline(object.as_str()?)))
                .collect();
            let covers: Vec<&str> = covers.iter().map(String::as_str).collect();
            let covered = joined(&covers);
            let operator = text(fragment, "operator");
            if operator == Some("ref") {
                // One that names no interaction of the workspace refers to one of its own, of its name only.
                let interaction = text(fragment, "interaction");
                let refers = interaction.map_or_else(|| format!("{id}-refers"), referred_id);
                stubs.entry(refers.clone()).or_insert_with(|| {
                    context.add(
                        element("packagedElement", "Interaction", &refers)
                            .with("name", text(fragment, "text"))
                            .keeping("role", interaction.is_none().then_some("nameOnly")),
                    )
                });
                let used = context.add(
                    element("fragment", "InteractionUse", &id)
                        .with("name", text(fragment, "text"))
                        .with("covered", covered)
                        .with("refersTo", refers)
                        .keeping("id", own),
                );
                self.uses.insert(crate::export::words::id(fragment), used);
                made.push(used);
                continue;
            }
            let mut operands = Vec::new();
            for (at, operand) in list(fragment, "operands").iter().enumerate() {
                let operand_id = format!("{id}-operand-{}", at + 1);
                let guard = text(operand, "guard").map(|said| {
                    let guard = format!("{operand_id}-guard");
                    let specification = format!("{guard}-specification");
                    let said = (context.nodes).opaque("specification", &specification, said);
                    context.add(element("guard", "InteractionConstraint", &guard).holding([said]))
                });
                let inside = self.fragments(list(operand, "fragments"), stubs);
                operands.push(
                    context.add(
                        element("operand", "InteractionOperand", &operand_id)
                            .holding(guard)
                            .holding(inside),
                    ),
                );
            }
            made.push(
                context.add(
                    element("fragment", "CombinedFragment", &id)
                        .with("interactionOperator", operator)
                        .with("covered", covered)
                        .keeping("id", own)
                        .keeping("text", text(fragment, "text"))
                        .holding(operands),
                ),
            );
        }
        made
    }

    /// A state a lifeline is in from a time on: a state invariant.
    fn state_change(&mut self, change: &Value) -> (f64, Id) {
        let context = self.context;
        let (id, own) = self.id_of(id(change));
        let time = |key: &str| change.get(key).and_then(Value::as_f64).unwrap_or_default();
        let state = text(change, "state").unwrap_or_default();
        let invariant = format!("{id}-invariant");
        let specification = format!("{invariant}-specification");
        let said = (context.nodes).opaque("specification", &specification, state);
        let rule = element("invariant", "Constraint", &invariant).holding([said]);
        let lifeline = text(change, "lifeline").unwrap_or_default();
        let made = element("fragment", "StateInvariant", &id)
            .with("covered", self.lifeline(lifeline))
            .holding([context.add(rule)])
            .keeping("id", own);
        self.fix(&id, time("at"));
        (time("at"), context.add(made))
    }

    /// A time or duration constraint: the points it is between, and its interval.
    fn constraint(&mut self, constraint: &Value) -> Vec<(f64, Id)> {
        let context = self.context;
        let (id, own) = self.id_of(id(constraint));
        let time = |key: &str| constraint.get(key).and_then(Value::as_f64);
        let mut ends = vec![(format!("{id}-from"), time("from").unwrap_or_default())];
        ends.extend(time("to").map(|to| (format!("{id}-to"), to)));
        for (end, at) in &ends {
            self.fix(end, *at);
        }
        let written = text(constraint, "text").unwrap_or_default();
        let bounds = bounds_of(written);
        let kept = bounds.is_none().then_some(written);
        let said = bounds.unwrap_or_else(|| vec![written]);
        let duration = ends.len() == 2;
        let called: &[&str] = if said.len() == 1 {
            &["bound"]
        } else {
            &["min", "max"]
        };
        let ids: Vec<String> = called.iter().map(|end| format!("{id}-{end}")).collect();
        for (bound, id) in said.iter().zip(&ids) {
            let of = if duration {
                "Duration"
            } else {
                "TimeExpression"
            };
            let said = (context.nodes).opaque("expr", &format!("{id}-value"), bound);
            let made = element("packagedElement", of, id).holding([said]);
            self.packaged.push(context.add(made));
        }
        let [rule, interval] = if duration {
            ["DurationConstraint", "DurationInterval"]
        } else {
            ["TimeConstraint", "TimeInterval"]
        };
        let specification = element("specification", interval, &format!("{id}-interval"))
            .with("min", ids.first())
            .with("max", ids.last());
        let constrained: Vec<&str> = ends.iter().map(|(end, _)| end.as_str()).collect();
        self.rules.push(
            context.add(
                element("ownedRule", rule, &id)
                    .with("constrainedElement", constrained.join(" "))
                    .holding([context.add(specification)])
                    .keeping("id", own)
                    .keeping("text", kept),
            ),
        );
        let lifeline = self.lifeline(text(constraint, "lifeline").unwrap_or_default());
        let point = |(end, at): &(String, f64)| {
            let made = element("fragment", "OccurrenceSpecification", end);
            (*at, context.add(made.with("covered", lifeline.as_str())))
        };
        ends.iter().map(point).collect()
    }
}

/// An interaction written whole, and the time expressions and durations it refers to.
fn interaction_nodes<'d>(
    context: &Context<'d>,
    of: &str,
    called: Option<&str>,
    interaction: &'d Value,
    boxes: Option<&'d [Value]>,
    stubs: &mut Stubs,
) -> Vec<Id> {
    let mut writer = Writer {
        context,
        of,
        boxes,
        taken: HashSet::new(),
        rules: Vec::new(),
        packaged: Vec::new(),
        messages: Vec::new(),
        formal_gates: Vec::new(),
        actual_gates: HashMap::new(),
        uses: HashMap::new(),
    };
    let mut properties = Vec::new();
    let mut lifelines = Vec::new();
    for lifeline in list(interaction, "lifelines") {
        let object = text(lifeline, "object").unwrap_or_default();
        let one = writer.box_of(object);
        let part = format!("{of}-part-{object}");
        let is_type = context.box_of(object).is_some() && context.is_a(object, TYPES);
        properties.push(
            context.add(
                element("ownedAttribute", "Property", &part)
                    .with("name", one.map(name))
                    .with("type", is_type.then_some(object)),
            ),
        );
        let kind = one
            .filter(|_| boxes.is_some())
            .and_then(|one| text(one, "kind"));
        lifelines.push(
            context.add(
                element("lifeline", "Lifeline", &writer.lifeline(object))
                    .with("name", one.map(name))
                    .with("represents", part)
                    .keeping("timeline", text(lifeline, "timeline"))
                    .keeping("kind", kind.filter(|kind| *kind != "box")),
            ),
        );
    }
    // What happens at the top, each with the time it starts at: that of its first message, else the time before.
    let fragments = list(interaction, "fragments");
    let mut times = HashMap::new();
    timed(fragments, &mut 0, &mut times);
    let mut before = 0.0;
    let mut top = Vec::new();
    for fragment in fragments {
        let fragment = std::slice::from_ref(fragment);
        if let Some(first) = first_message(fragment) {
            before = times.get(id(first)).copied().unwrap_or(before);
        }
        top.push((before, writer.fragments(fragment, stubs)));
    }
    for (of, gates) in std::mem::take(&mut writer.actual_gates) {
        if let Some(used) = writer.uses.get(of) {
            (context.nodes).change(*used, |node| node.children = gates);
        }
    }
    // A timing diagram's points in time, each before what happens later than it.
    let mut points = Vec::new();
    for change in list(interaction, "stateChanges") {
        points.push(writer.state_change(change));
    }
    for constraint in list(interaction, "timeConstraints") {
        points.extend(writer.constraint(constraint));
    }
    points.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let mut points = points.into_iter().peekable();
    let mut all = Vec::new();
    for (at, made) in top {
        while let Some((_, point)) = points.next_if(|point| point.0 < at) {
            all.push(point);
        }
        all.extend(made);
    }
    all.extend(points.map(|point| point.1));
    let whole = element("packagedElement", "Interaction", of)
        .with("name", called)
        .holding(writer.rules)
        .holding(properties)
        .holding(writer.formal_gates)
        .holding(lifelines)
        .holding(all)
        .holding(writer.messages);
    let mut written = vec![context.add(whole)];
    written.extend(writer.packaged);
    written
}

pub(super) fn write(context: &Context) -> Vec<Id> {
    let mut stubs = Stubs::new();
    let mut written = Vec::new();
    if let Some(interaction) = context.diagram.get("interaction") {
        let title = context.title();
        let made = interaction_nodes(context, INTERACTION, title, interaction, None, &mut stubs);
        written.extend(made);
    }
    let named = named(context.diagram);
    for (id, one) in &named {
        let Some(interaction) = one.get("interaction") else {
            continue;
        };
        let boxes = Some(list(one, "boxes"));
        let (of, called) = (referred_id(id), text(one, "name"));
        written.extend(interaction_nodes(
            context,
            &of,
            called,
            interaction,
            boxes,
            &mut stubs,
        ));
    }
    for (id, _) in &named {
        stubs.shift_remove(&referred_id(id));
    }
    written.extend(stubs.into_values());
    written
}
