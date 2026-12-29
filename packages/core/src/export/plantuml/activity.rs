//! `uml/plantumlActivity.ts` of the model: an activity (J106) as PlantUML's structured one, the flows walked from
//! each start, a decision and a fork as a block, on after it where their branches meet again; and an interaction
//! overview (J116, `uml/plantumlInteractionOverview.ts`), an activity whose steps are interactions.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet, VecDeque};
use std::rc::Rc;

use serde_json::Value;

use super::super::words::{filled, id, list, metaclass, noted, quotable, spaced, text};

/// A name on one line that ends no action: `;` would.
fn said(name: &str) -> String {
    quotable(name).replace(';', ",")
}

/// A name that closes no condition: brackets would.
fn condition(name: &str) -> String {
    said(name).replace('(', "[").replace(')', "]")
}

fn lane_name(frame: &Value) -> String {
    quotable(text(frame, "name").unwrap_or_default()).replace('|', "/")
}

/// The nodes a walk stops before: where the branches it is in meet again.
type Until = Rc<HashSet<usize>>;

/// What is still to be written, the next last: by a list, as decisions nest to any depth.
enum Next {
    /// On from a node.
    Walk(usize, Until, usize),
    /// On from where branches met: a merge or a join there stands for the block's end.
    Met(usize, Until, usize),
    Text(usize, String),
}

struct Statement {
    depth: usize,
    text: String,
    lane: Option<String>,
}

struct Activity<'v> {
    elements: &'v [Value],
    /// Each node's name, which an overview says otherwise than its box.
    names: Vec<Cow<'v, str>>,
    /// The flows between nodes, with the places of their ends.
    flows: Vec<(&'v Value, usize, usize)>,
    out: Vec<Vec<usize>>,
    lanes: Vec<Option<String>>,
    written: Vec<bool>,
    used: Vec<bool>,
    statements: Vec<Statement>,
}

/// What an arrow says: its guard in brackets, then its label.
fn arrow_text(flow: &Value) -> String {
    let guard = flow.get("uml").and_then(|uml| filled(uml, "guard"));
    let guard = guard.map(|guard| format!("[{}]", said(guard)));
    let label = filled(flow, "label").map(said);
    spaced(&[&guard.unwrap_or_default(), &label.unwrap_or_default()])
}

fn branch_guard(flow: &Value) -> String {
    match arrow_text(flow).as_str() {
        "" => String::new(),
        text => format!(" ({})", condition(text)),
    }
}

/// The partition each node stands in, through the frames around it.
fn lanes_of(diagram: &Value) -> Vec<Option<String>> {
    let frames = list(diagram, "frames");
    let mut by_id: HashMap<&str, &Value> = HashMap::new();
    let mut frame_of: HashMap<&str, &Value> = HashMap::new();
    for frame in frames {
        by_id.entry(id(frame)).or_insert(frame);
        for member in list(frame, "members").iter().filter_map(Value::as_str) {
            frame_of.entry(member).or_insert(frame);
        }
    }
    let lane = |e: &Value| {
        let mut at = frame_of.get(id(e)).copied();
        for _ in 0..=frames.len() {
            let frame = at?;
            if text(frame, "style") == Some("umlPartition") {
                return Some(lane_name(frame));
            }
            at = by_id.get(text(frame, "parent")?).copied();
        }
        None
    };
    list(diagram, "elements").iter().map(lane).collect()
}

impl<'v> Activity<'v> {
    fn of(diagram: &'v Value, names: Vec<Cow<'v, str>>) -> Self {
        let elements = list(diagram, "elements");
        let places = elements.iter().enumerate().map(|(at, e)| (id(e), at));
        let places: HashMap<&str, usize> = places.collect();
        let flows: Vec<(&Value, usize, usize)> = (list(diagram, "relationships").iter())
            .filter_map(|flow| {
                let end = |key: &str| places.get(text(flow, key)?).copied();
                Some((flow, end("from")?, end("to")?))
            })
            .collect();
        let mut out = vec![Vec::new(); elements.len()];
        for (at, (_, from, _)) in flows.iter().enumerate() {
            out[*from].push(at);
        }
        Activity {
            elements,
            names,
            out,
            lanes: lanes_of(diagram),
            written: vec![false; elements.len()],
            used: vec![false; flows.len()],
            flows,
            statements: Vec::new(),
        }
    }

    fn kind(&self, at: usize) -> &'v str {
        metaclass(&self.elements[at]).unwrap_or("Action")
    }

    fn emit(&mut self, depth: usize, text: String) {
        self.statements.push(Statement {
            depth,
            text,
            lane: None,
        });
    }

    /// Every node a walk reaches, nearest first, not past `until`, and how far each is.
    fn reach(&self, from: usize, until: &HashSet<usize>) -> (Vec<usize>, HashMap<usize, usize>) {
        let (mut order, mut found) = (vec![from], HashMap::from([(from, 0)]));
        let mut queue = VecDeque::from([from]);
        while let Some(at) = queue.pop_front() {
            if until.contains(&at) {
                continue;
            }
            for flow in &self.out[at] {
                let to = self.flows[*flow].2;
                if !found.contains_key(&to) {
                    found.insert(to, found[&at] + 1);
                    order.push(to);
                    queue.push_back(to);
                }
            }
        }
        (order, found)
    }

    /// Where branches meet again: the node most of them reach, the nearest of those; none when no two meet.
    fn meeting(&self, branches: &[usize], until: &HashSet<usize>) -> Option<usize> {
        let branches = branches.iter().map(|flow| self.flows[*flow].2);
        let reached: Vec<_> = branches.map(|to| self.reach(to, until)).collect();
        let mut best: Option<(usize, usize, usize)> = None;
        let mut seen = HashSet::new();
        for at in reached.iter().flat_map(|(order, _)| order) {
            // Each branch can end on its own: a final node is where it stops, not where branches meet.
            let ends = matches!(self.kind(*at), "ActivityFinalNode" | "FlowFinalNode");
            if ends || !seen.insert(*at) {
                continue;
            }
            let hops: Vec<usize> = (reached.iter())
                .filter_map(|(_, found)| found.get(at).copied())
                .collect();
            let (count, far) = (hops.len(), hops.into_iter().max().unwrap_or(0));
            let better = best
                .is_none_or(|(_, most, nearest)| count > most || (count == most && far < nearest));
            if count > 1 && better {
                best = Some((*at, count, far));
            }
        }
        best.map(|(at, _, _)| at)
    }

    /// Branches that start at a node's flows, then what comes after the node they meet again at, if any.
    fn branches(&mut self, at: usize, until: &Until, depth: usize, after: bool) -> Vec<Next> {
        let decision = after && self.kind(at) == "DecisionNode";
        let out = self.out[at].clone();
        let meet = self.meeting(&out, until);
        let mut inner = HashSet::clone(until);
        inner.extend(meet);
        let inner = Rc::new(inner);
        let many = decision && out.len() > 2;
        let name = condition(&self.names[at]);
        let mut next = Vec::new();
        for (nth, own) in out.iter().enumerate() {
            let (flow, _, to) = self.flows[*own];
            self.used[*own] = true;
            let guard = branch_guard(flow);
            if !decision {
                let word = if nth == 0 { "fork" } else { "fork again" };
                next.push(Next::Text(depth, word.into()));
                let said = arrow_text(flow);
                if !said.is_empty() {
                    next.push(Next::Text(depth + 1, format!("-> {said};")));
                }
            } else if many {
                if nth == 0 {
                    next.push(Next::Text(depth, format!("switch ({name})")));
                }
                next.push(Next::Text(depth + 1, format!("case{guard}")));
            } else if nth == 0 {
                next.push(Next::Text(depth, format!("if ({name}) then{guard}")));
            } else {
                next.push(Next::Text(depth, format!("else{guard}")));
            }
            let within = depth + if many { 2 } else { 1 };
            next.push(Next::Walk(to, inner.clone(), within));
        }
        let end = match (decision, many) {
            (false, _) => "end fork",
            (true, true) => "endswitch",
            (true, false) => "endif",
        };
        next.push(Next::Text(depth, end.into()));
        next.extend(meet.map(|meet| match after {
            true => Next::Met(meet, until.clone(), depth),
            false => Next::Walk(meet, until.clone(), depth),
        }));
        next
    }

    /// One node and what comes after it.
    fn step(&mut self, at: usize, until: &Until, depth: usize) -> Vec<Next> {
        if until.contains(&at) {
            return Vec::new();
        }
        if self.written[at] {
            let on = format!("' then on to {}", said(&self.names[at]));
            self.emit(depth, on);
            return Vec::new();
        }
        self.written[at] = true;
        let kind = self.kind(at);
        match kind {
            "ActivityFinalNode" => {
                self.emit(depth, "stop".into());
                return Vec::new();
            }
            "FlowFinalNode" => {
                self.emit(depth, "end".into());
                return Vec::new();
            }
            "InitialNode" => self.emit(depth, "start".into()),
            // Where branches part and meet, the block says it.
            "DecisionNode" | "MergeNode" | "ForkNode" | "JoinNode" => {}
            _ => self.node(at, depth),
        }
        match self.out[at][..] {
            [] => Vec::new(),
            [own] if kind != "DecisionNode" => {
                let (flow, _, to) = self.flows[own];
                self.used[own] = true;
                let text = arrow_text(flow);
                if !text.is_empty() {
                    let object = metaclass(flow) == Some("ObjectFlow");
                    let arrow = if object { "-[dashed]->" } else { "->" };
                    self.emit(depth, format!("{arrow} {text};"));
                }
                vec![Next::Met(to, until.clone(), depth)]
            }
            _ => self.branches(at, until, depth, true),
        }
    }

    /// A merge or a join that branches met at stands for the block's end: on after it.
    fn met(&mut self, at: usize, until: &Until, depth: usize) -> Vec<Next> {
        let block = matches!(self.kind(at), "MergeNode" | "JoinNode");
        if !block || self.written[at] || until.contains(&at) {
            return vec![Next::Walk(at, until.clone(), depth)];
        }
        self.written[at] = true;
        match self.out[at][..] {
            [] => Vec::new(),
            [own] => {
                let (flow, _, to) = self.flows[own];
                self.used[own] = true;
                let text = arrow_text(flow);
                if !text.is_empty() {
                    self.emit(depth, format!("-> {text};"));
                }
                vec![Next::Walk(to, until.clone(), depth)]
            }
            _ => self.branches(at, until, depth, false),
        }
    }

    fn node(&mut self, at: usize, depth: usize) {
        let element = &self.elements[at];
        let stereotype = match metaclass(element) {
            Some("CallBehaviorAction") => " <<procedure>>",
            Some("ObjectNode") => " <<object>>",
            _ => "",
        };
        self.statements.push(Statement {
            depth,
            text: format!(":{};{stereotype}", said(&self.names[at])),
            lane: self.lanes[at].clone(),
        });
        let note = noted(text(element, "description").unwrap_or_default());
        if !note.is_empty() {
            self.emit(depth, format!("note right: {note}"));
        }
    }

    fn walk(&mut self, start: usize) {
        let mut left = vec![Next::Walk(start, Until::default(), 0)];
        while let Some(next) = left.pop() {
            let after = match next {
                Next::Text(depth, text) => {
                    self.emit(depth, text);
                    continue;
                }
                Next::Walk(at, until, depth) => self.step(at, &until, depth),
                Next::Met(at, until, depth) => self.met(at, &until, depth),
            };
            left.extend(after.into_iter().rev());
        }
    }

    fn write(mut self, partitions: Vec<String>) -> Vec<String> {
        // From each initial node; then from each node no flow comes to; then from what is left (a loop).
        let all = 0..self.elements.len();
        let reached: HashSet<usize> = self.flows.iter().map(|(_, _, to)| *to).collect();
        let initial = |at: &usize| self.kind(*at) == "InitialNode";
        let mut starts: Vec<usize> = all.clone().filter(initial).collect();
        starts.extend(all.clone().filter(|at| !reached.contains(at)));
        starts.extend(all);
        for start in starts {
            if !self.written[start] {
                self.walk(start);
            }
        }
        let first = self.statements.iter().find_map(|s| s.lane.clone());
        let mut lane = partitions.last().cloned();
        let named = partitions.len();
        let mut lines: Vec<String> = partitions.iter().map(|lane| format!("|{lane}|")).collect();
        for statement in &self.statements {
            let indent = "  ".repeat(statement.depth);
            if named > 0 && statement.lane.is_some() && statement.lane != lane {
                lane.clone_from(&statement.lane);
                let lane = lane.as_deref().unwrap_or_default();
                lines.push(format!("{indent}|{lane}|"));
            }
            // Before the first step, the lane of the first node that has one: `start` goes there too.
            let before = named > 0 && lines.len() == named && statement.lane.is_none();
            if before && first.is_some() && first != lane {
                lane.clone_from(&first);
                lines.push(format!("|{}|", lane.as_deref().unwrap_or_default()));
            }
            lines.push(format!("{indent}{}", statement.text));
        }
        for ((flow, from, to), used) in self.flows.iter().zip(&self.used) {
            if !used {
                let [from, to] = [from, to].map(|at| said(&self.names[*at]));
                let text = arrow_text(flow);
                let text = if text.is_empty() {
                    text
                } else {
                    format!(" : {text}")
                };
                lines.push(format!("' not written: {from} -> {to}{text}"));
            }
        }
        lines
    }
}

fn written<'v>(diagram: &'v Value, name: impl Fn(&'v Value) -> Cow<'v, str>) -> Vec<String> {
    let names = list(diagram, "elements").iter().map(name).collect();
    let partitions = list(diagram, "frames").iter();
    let partitions = partitions.filter(|f| text(f, "style") == Some("umlPartition"));
    let partitions = partitions.map(lane_name).collect();
    Activity::of(diagram, names).write(partitions)
}

pub(super) fn diagram(diagram: &Value) -> Vec<String> {
    written(diagram, |e| text(e, "name").unwrap_or_default().into())
}

/// Each node that stands for an interaction a step that says so, an inline one with its messages under its name.
pub(super) fn overview(diagram: &Value) -> Vec<String> {
    let line = |said: &str| quotable(said).replace("\\n", " ").replace(';', ",");
    written(diagram, |e| {
        let name = text(e, "name").unwrap_or_default();
        let (tag, messages) = match metaclass(e) {
            Some("InteractionUse") => ("ref", &[][..]),
            Some("Interaction") => {
                let own = diagram.get("inlineMessages");
                ("sd", own.map_or(&[][..], |own| list(own, id(e))))
            }
            _ => return name.into(),
        };
        let messages = messages.iter().filter_map(Value::as_str).map(line);
        let lines = std::iter::once(format!("{tag} {}", line(name))).chain(messages);
        lines.collect::<Vec<_>>().join("\\n").into()
    })
}
