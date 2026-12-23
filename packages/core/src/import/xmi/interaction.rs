//! An interaction read from XMI (`uml/xmiReadInteraction.ts`): its lifelines, its messages in the
//! order their sending occurrences stand, the combined fragments and their operands around them, an
//! interaction use as a `ref`; what a timing diagram says; the gates of messages, each reaching a
//! lifeline through the matching gate on its other side.

use std::cell::{OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use indexmap::{IndexMap, IndexSet};
use serde_json::{Value, json};

use super::elements::ENTRY;
use super::ids::Ids;
use super::tree::{Kept, Node, Tree, some, time_of};
use crate::boxes::ELEMENT_KINDS;
use crate::import::Fields;
use crate::import::drawn::number;
use crate::import::pattern::give_up;
use crate::js::trim;
use crate::valid::INTERACTION_OPERATORS;

/// The interaction of the diagram, in Drillgram's own file.
pub(super) const OWN_INTERACTION: &str = "drillgram-interaction";

/// `referredInteraction`: the id in the workspace of an interaction a file of ours refers to.
pub(super) fn referred_interaction(id: Option<&str>) -> Option<&str> {
    id?.strip_prefix("drillgram-referred-")
}

/// `text.slice(from)`, counted in UTF-16 units.
fn slice_from(text: &str, from: usize) -> &str {
    let mut taken = 0;
    for (at, c) in text.char_indices() {
        if taken == from {
            return &text[at..];
        }
        if taken > from {
            give_up("an id that starts in half a character");
            return "";
        }
        taken += c.len_utf16();
    }
    if taken > from {
        give_up("an id that starts in half a character");
    }
    ""
}

/// `KINDS`: what a sort of message is.
fn kind_of(sort: &str) -> &'static str {
    match sort {
        "asynchCall" | "asynchSignal" => "async",
        "reply" => "reply",
        "createMessage" => "create",
        "deleteMessage" => "destroy",
        _ => "sync",
    }
}

/// `isOccurrence`: an occurrence on a lifeline at a message's end, not a gate.
fn is_occurrence(at: Option<Node>, tree: &Tree) -> bool {
    at.is_some_and(|at| tree.local(at) == "fragment" && tree.type_of(at) != Some("Gate"))
}

/// `firstOccurrence`: the end of a message that stands among the fragments: its sending occurrence,
/// else (sent from a gate) its receiving one.
fn first_occurrence<'d>(message: Node, tree: &Tree<'d>) -> Option<&'d str> {
    let send = tree.reference(message, "sendEvent");
    if is_occurrence(tree.by_id(send), tree) {
        send
    } else {
        tree.reference(message, "receiveEvent")
    }
}

/// `gateName`: a gate's own name, else its message's.
fn gate_name<'d>(gate: Node, tree: &Tree<'d>) -> &'d str {
    tree.name(gate)
        .or_else(|| tree.name(tree.target(gate, "message")?))
        .unwrap_or("")
}

/// `interactionAround`: the interaction an element stands in.
fn interaction_around(at: Node, tree: &Tree) -> Option<Node> {
    std::iter::successors(tree.parent(at), |at| tree.parent(*at))
        .find(|at| tree.type_of(*at) == Some("Interaction"))
}

/// A gate with the interaction of its message.
type Gated = (Node, Option<Node>);
/// Gates by their names.
type Named<'d, K = &'d str> = Rc<HashMap<K, Vec<Gated>>>;
/// The messages of an interaction by the gates at their ends.
type AtGates<'d> = Rc<HashMap<Option<&'d str>, Node>>;

/// The gates of a file, found once for all its interactions.
pub(super) struct Gates<'t, 'd> {
    tree: &'t Tree<'d>,
    /// The formal gates of an interaction, by their names.
    formal: RefCell<HashMap<Node, Named<'d>>>,
    /// The actual gates of the uses of an interaction, by its id and their names.
    actual: OnceCell<Named<'d, (Option<&'d str>, &'d str)>>,
    messages: RefCell<HashMap<Node, AtGates<'d>>>,
    /// The interaction each use refers to: a use may have many gates.
    refers_to: RefCell<HashMap<Node, Option<Node>>>,
}

impl<'t, 'd> Gates<'t, 'd> {
    pub(super) fn of(tree: &'t Tree<'d>) -> Self {
        Gates {
            tree,
            formal: RefCell::default(),
            actual: OnceCell::new(),
            messages: RefCell::default(),
            refers_to: RefCell::default(),
        }
    }

    /// `messageAt`: the message whose end a gate is.
    fn message_at(&self, (gate, interaction): Gated) -> Option<Node> {
        let tree = self.tree;
        let said = tree.target(gate, "message");
        if said.is_some() {
            return said;
        }
        let interaction = interaction?;
        let mut known = self.messages.borrow_mut();
        let at_gates = known.entry(interaction).or_insert_with(|| {
            let mut at_gates = HashMap::new();
            for message in tree.children(interaction, "message") {
                for end in ["sendEvent", "receiveEvent"] {
                    at_gates
                        .entry(tree.reference(message, end))
                        .or_insert(message);
                }
            }
            Rc::new(at_gates)
        });
        at_gates.get(&tree.id(gate)).copied()
    }

    fn refers_to(&self, of: Node) -> Option<Node> {
        let mut known = self.refers_to.borrow_mut();
        *known
            .entry(of)
            .or_insert_with(|| self.tree.target(of, "refersTo"))
    }

    /// The gates on the other side of one, of the same name: an actual gate's in the interaction
    /// its use refers to, a formal gate's at the uses of its interaction.
    fn matching(&self, gate: Node) -> Vec<Gated> {
        let tree = self.tree;
        let name = gate_name(gate, tree);
        let Some(owner) = tree.parent(gate) else {
            return Vec::new();
        };
        let found = match tree.type_of(owner) {
            Some("InteractionUse") => self.refers_to(owner).and_then(|referred| {
                let mut known = self.formal.borrow_mut();
                let named = known.entry(referred).or_insert_with(|| {
                    let mut named: HashMap<&str, Vec<Gated>> = HashMap::new();
                    for formal in tree.children(referred, "formalGate") {
                        let of_name = named.entry(gate_name(formal, tree)).or_default();
                        of_name.push((formal, Some(referred)));
                    }
                    Rc::new(named)
                });
                named.get(name).cloned()
            }),
            Some("Interaction") => {
                let actual = self.actual.get_or_init(|| {
                    let mut named: HashMap<_, Vec<Gated>> = HashMap::new();
                    let uses = tree
                        .walk(tree.model)
                        .filter(|at| tree.type_of(*at) == Some("InteractionUse"));
                    for one in uses {
                        let refers_to = tree.reference(one, "refersTo");
                        let around = interaction_around(one, tree);
                        for actual in tree.children(one, "actualGate") {
                            let key = (refers_to, gate_name(actual, tree));
                            named.entry(key).or_default().push((actual, around));
                        }
                    }
                    Rc::new(named)
                });
                actual.get(&(tree.id(owner), name)).cloned()
            }
            _ => None,
        };
        let found = found.unwrap_or_default();
        tree.step(found.len());
        found
    }

    /// `farLifeline`: the lifeline a message on a gate reaches through it. None when nothing matches.
    fn far_lifeline(&self, gate: Node) -> Option<Node> {
        let tree = self.tree;
        self.matching(gate).into_iter().find_map(|other| {
            if !tree.step(1) {
                return None;
            }
            let message = self.message_at(other)?;
            let sends = tree.reference(message, "sendEvent") == tree.id(other.0);
            let end = if sends { "receiveEvent" } else { "sendEvent" };
            let occurrence = tree
                .target(message, end)
                .filter(|at| is_occurrence(Some(*at), tree))?;
            let lifeline = tree.target(occurrence, "covered")?;
            (tree.type_of(lifeline) == Some("Lifeline")).then_some(lifeline)
        })
    }
}

/// Whose file an interaction is read from.
#[derive(Clone, Copy)]
pub(super) enum From<'i, 'd> {
    /// Drillgram's, the interaction's id before the ids in it.
    Own(&'d str),
    /// Another tool's: the ids its elements get.
    Other(&'i RefCell<Ids>),
}

/// What an interaction is read as.
pub(super) struct InteractionRead {
    pub(super) interaction: Value,
    /// Its lifelines as boxes of a diagram, of another tool's file.
    pub(super) elements: Vec<Value>,
    pub(super) boxes: Vec<Value>,
    /// The messages on a gate that binds to no message on the other side.
    pub(super) skipped: usize,
    /// The messages none of whose ends is an occurrence on a lifeline of the interaction.
    pub(super) lost: usize,
    /// The state invariants that say no state the file has.
    pub(super) stateless: usize,
    pub(super) messages: usize,
}

/// The messages of an interaction by their ids, and by the occurrences at their ends.
struct Messages<'t, 'd> {
    tree: &'t Tree<'d>,
    by_id: IndexMap<&'d str, Node>,
    by_end: HashMap<&'d str, Node>,
}

impl<'t, 'd> Messages<'t, 'd> {
    fn of(node: Node, tree: &'t Tree<'d>) -> Self {
        let messages = tree.children(node, "message");
        let by_id: IndexMap<&str, Node> = messages
            .map(|message| (tree.id(message).unwrap_or(""), message))
            .collect();
        let mut by_end = HashMap::new();
        for message in by_id.values() {
            for end in ["sendEvent", "receiveEvent"] {
                if let Some(id) = tree.reference(*message, end) {
                    by_end.entry(id).or_insert(*message);
                }
            }
        }
        Messages {
            tree,
            by_id,
            by_end,
        }
    }

    /// `messagesByEnd`: the message a fragment names, else the one that names it.
    fn at(&self, fragment: Node) -> Option<Node> {
        let named = self.tree.reference(fragment, "message").unwrap_or("");
        let by_end = || self.by_end.get(self.tree.id(fragment).unwrap_or(""));
        self.by_id.get(named).or_else(by_end).copied()
    }
}

fn is_message_end(of_type: Option<&str>) -> bool {
    matches!(
        of_type,
        Some("MessageOccurrenceSpecification" | "DestructionOccurrenceSpecification")
    )
}

/// `ConstraintRead`: a time or duration constraint that fixes no time.
struct Rule<'d> {
    node: Node,
    duration: bool,
    constrained: [Option<&'d str>; 2],
    text: String,
}

/// When everything in an interaction happens.
struct Times<'d> {
    /// The time of an occurrence and of a state invariant, by its id.
    at: HashMap<&'d str, f64>,
    /// The times of the messages that have one of their own.
    message_at: HashMap<&'d str, f64>,
    invariants: Vec<Node>,
    rules: Vec<Rule<'d>>,
}

/// The walk that finds them: the times fixed, the time of what is before, the row of a message.
struct Clock<'c, 't, 'd> {
    messages: &'c Messages<'t, 'd>,
    own: bool,
    fixed: HashMap<&'d str, f64>,
    now: f64,
    row: f64,
    times: Times<'d>,
}

impl<'d> Clock<'_, '_, 'd> {
    fn rules(&mut self, node: Node) {
        let tree = self.messages.tree;
        for rule in tree.children(node, "ownedRule") {
            let duration = match tree.type_of(rule) {
                Some("TimeConstraint") => false,
                Some("DurationConstraint") => true,
                _ => continue,
            };
            let interval = tree.child(rule, "specification").unwrap_or(rule);
            let [min, max] = ["min", "max"].map(|bound| tree.target(interval, bound));
            let expression = |bound: Option<Node>| tree.child(bound?, "expr");
            let number = |bound: Option<Node>| {
                let said = expression(bound)?;
                matches!(
                    tree.type_of(said),
                    Some("LiteralInteger" | "LiteralReal" | "LiteralUnlimitedNatural")
                )
                .then(|| time_of(tree.value_text(Some(said))))
                .flatten()
            };
            if !duration && let Some(at) = number(min).filter(|at| number(max) == Some(*at)) {
                for id in tree.refs(rule, "constrainedElement") {
                    self.fixed.insert(id, at);
                }
                continue;
            }
            let text = |bound: Option<Node>| {
                let said = tree.value_text(expression(bound));
                said.or_else(|| tree.value_text(bound)).unwrap_or("")
            };
            // The bounds of its interval, as its text says them.
            let bounds = match (min, max) {
                (None, None) => tree.said(tree.name(rule).unwrap_or("")),
                (Some(min), Some(max)) if min != max => {
                    let (min, max) = (text(Some(min)), text(Some(max)));
                    format!("{}..{}", tree.said(min), tree.said(max))
                }
                (one, other) => tree.said(text(one.or(other))),
            };
            let mut constrained = tree.refs(rule, "constrainedElement");
            tree.grow(ENTRY);
            self.times.rules.push(Rule {
                node: rule,
                duration,
                constrained: [constrained.next(), constrained.next()],
                text: format!("{{{bounds}}}"),
            });
        }
    }

    fn walk(&mut self, owner: Node) {
        let tree = self.messages.tree;
        for fragment in tree.children(owner, "fragment") {
            let of_type = tree.type_of(fragment);
            let id = tree.id(fragment).unwrap_or("");
            if of_type == Some("CombinedFragment") {
                for operand in tree.children(fragment, "operand") {
                    self.walk(operand);
                }
                continue;
            }
            let fixed = self.fixed.get(id).copied();
            let message = self.messages.at(fragment);
            if message.is_some() || is_message_end(of_type) {
                let first = message.map(|message| (message, first_occurrence(message, tree)));
                if let Some((message, _)) = first.filter(|(_, first)| *first == Some(id)) {
                    self.row += 1.0;
                    let time = fixed.unwrap_or(if self.own { self.row } else { self.now + 1.0 });
                    // Another tool's message at another time than its row says it; Drillgram's own
                    // only when its time is fixed.
                    if fixed.is_some() || (!self.own && time != self.row) {
                        let message = tree.id(message).unwrap_or("");
                        self.times.message_at.insert(message, time);
                    }
                    self.times.at.insert(id, time);
                    self.now = time;
                    continue;
                }
                let sent = first.and_then(|(_, first)| self.times.at.get(first.unwrap_or("")));
                let time = fixed.or(sent.copied()).unwrap_or(self.now);
                self.times.at.insert(id, time);
                continue;
            }
            if matches!(of_type, Some("StateInvariant" | "OccurrenceSpecification")) {
                let time = fixed.unwrap_or(self.now);
                self.times.at.insert(id, time);
                self.now = time;
                if of_type == Some("StateInvariant") {
                    self.times.invariants.push(fragment);
                }
            }
        }
    }
}

/// `timesOf`.
fn times_of<'d>(node: Node, messages: &Messages<'_, 'd>, own: bool) -> Times<'d> {
    let mut clock = Clock {
        messages,
        own,
        fixed: HashMap::new(),
        now: 0.0,
        row: 0.0,
        times: Times {
            at: HashMap::new(),
            message_at: HashMap::new(),
            invariants: Vec::new(),
            rules: Vec::new(),
        },
    };
    clock.rules(node);
    clock.walk(node);
    clock.times
}

/// `stateOf`: the state a state invariant says: its invariant's text, else the state it constrains,
/// else its name.
fn state_of<'d>(invariant: Node, tree: &Tree<'d>) -> Option<&'d str> {
    let constraint = tree.child(invariant, "invariant");
    let said =
        tree.value_text(constraint.and_then(|constraint| tree.child(constraint, "specification")));
    let mut state = None;
    for id in tree.refs(constraint.unwrap_or(invariant), "constrainedElement") {
        let one = tree.by_id(Some(id));
        if one.is_some_and(|one| tree.type_of(one) == Some("State")) {
            state = one;
            break;
        }
    }
    said.or_else(|| tree.name(state?))
        .or_else(|| tree.name(invariant))
        .filter(|name| !trim(name).is_empty())
}

/// An interaction being read.
struct Reader<'r, 't, 'd> {
    tree: &'t Tree<'d>,
    gates: &'r Gates<'t, 'd>,
    from: From<'r, 'd>,
    /// How long the interaction's id and the dash after it are.
    prefix: usize,
    messages: &'r Messages<'t, 'd>,
    times: &'r Times<'d>,
    /// The lifelines' boxes by their ids in the file, and the first lifeline of each name.
    box_of: HashMap<&'d str, String>,
    named: HashMap<&'d str, Node>,
    /// The lifelines a message on a gate reaches that are not this interaction's, after its own.
    added: IndexSet<String>,
    elements: Vec<Value>,
    boxes: Vec<Value>,
    /// The uses' ids a message on an actual gate names, given when the use is read.
    use_ids: HashMap<&'d str, String>,
    emitted: HashSet<&'d str>,
    message_count: usize,
    fragment_count: usize,
    skipped: usize,
    lost: usize,
    stateless: usize,
}

/// `readXmiInteraction`.
pub(super) fn read<'t, 'd>(
    node: Node,
    gates: &Gates<'t, 'd>,
    from: From<'_, 'd>,
) -> InteractionRead {
    let tree = gates.tree;
    let own = matches!(from, From::Own(_));
    let messages = Messages::of(node, tree);
    let times = times_of(node, &messages, own);
    let mut reader = Reader {
        tree,
        gates,
        from,
        prefix: match from {
            From::Own(prefix) => crate::js::length(prefix) + 1,
            From::Other(_) => 0,
        },
        messages: &messages,
        times: &times,
        box_of: HashMap::new(),
        named: HashMap::new(),
        added: IndexSet::new(),
        elements: Vec::new(),
        boxes: Vec::new(),
        use_ids: HashMap::new(),
        emitted: HashSet::new(),
        message_count: 0,
        fragment_count: 0,
        skipped: 0,
        lost: 0,
        stateless: 0,
    };
    let lifelines: Vec<Node> = tree.children(node, "lifeline").collect();
    for lifeline in &lifelines {
        reader.lifeline(*lifeline);
    }
    let (state_changes, time_constraints) = reader.timing(node);
    let mut fragments = reader.fragments(node);
    for (id, message) in &messages.by_id {
        if !reader.emitted.contains(id) && !reader.is_on_gate(*message) {
            reader.lost += 1;
        }
    }
    let own_lines = lifelines.iter().map(|one| {
        let kept = reader.keep(*one);
        let timeline = kept.attr("timeline").filter(|said| *said == "value");
        let object = reader.box_of.get(tree.id(*one).unwrap_or(""));
        Fields::default()
            .maybe("object", object.map(|object| tree.said(object)))
            .maybe("timeline", timeline)
            .done()
    });
    let added = reader
        .added
        .iter()
        .map(|object| json!({ "object": object }));
    let lifelines: Vec<Value> = own_lines.chain(added).collect();
    name_uses(&mut fragments, &reader.use_ids);
    InteractionRead {
        interaction: Fields::default()
            .set("lifelines", lifelines)
            .set("fragments", fragments)
            .maybe("stateChanges", some(state_changes))
            .maybe("timeConstraints", some(time_constraints))
            .done(),
        elements: reader.elements,
        boxes: reader.boxes,
        skipped: reader.skipped,
        lost: reader.lost,
        stateless: reader.stateless,
        messages: reader.message_count,
    }
}

/// A message on an actual gate names its use by the use's id as read; one on a gate of a use of
/// another interaction is on a formal gate of none.
fn name_uses(fragments: &mut [Value], use_ids: &HashMap<&str, String>) {
    for item in fragments {
        if let Some(gate) = item.get_mut("gate").and_then(Value::as_object_mut) {
            let named = gate.get("ref").and_then(Value::as_str);
            let read = named.map(|named| use_ids.get(named).cloned());
            match read {
                Some(Some(id)) => {
                    gate.insert("ref".into(), id.into());
                }
                Some(None) => {
                    gate.shift_remove("ref");
                }
                None => {}
            }
        }
        let operands = item.get_mut("operands").and_then(Value::as_array_mut);
        for operand in operands.into_iter().flatten() {
            let inner = operand.get_mut("fragments").and_then(Value::as_array_mut);
            name_uses(inner.map_or(&mut [], Vec::as_mut_slice), use_ids);
        }
    }
}

impl<'d> Reader<'_, '_, 'd> {
    /// What Drillgram kept of an element, in its own file.
    fn keep(&self, at: Node) -> Kept<'d> {
        match self.from {
            From::Own(_) => self.tree.extension(at),
            From::Other(_) => Kept::NONE,
        }
    }

    /// An element's id: Drillgram's own, or the next of its letter.
    fn id_of(&self, at: Node, letter: char, count: &mut usize) -> String {
        *count += 1;
        match self.from {
            From::Own(_) => self.own_id(at),
            From::Other(_) => format!("{letter}{count}"),
        }
    }

    /// `ownId`.
    fn own_id(&self, at: Node) -> String {
        let kept = self.keep(at).attr("id");
        let written = || slice_from(self.tree.id(at).unwrap_or(""), self.prefix);
        self.tree.said(kept.unwrap_or_else(written))
    }

    fn given(&self, id: &str, ids: &RefCell<Ids>) -> String {
        self.tree.said(&ids.borrow_mut().of(id))
    }

    fn lifeline(&mut self, lifeline: Node) {
        let tree = self.tree;
        let id = tree.id(lifeline).unwrap_or("");
        let name = tree.name(lifeline);
        self.named.entry(name.unwrap_or("")).or_insert(lifeline);
        tree.grow(ENTRY);
        let object = match self.from {
            From::Own(_) => {
                let object = tree.said(slice_from(id, self.prefix + "lifeline-".len()));
                let kind = self
                    .keep(lifeline)
                    .attr("kind")
                    .filter(|kind| ELEMENT_KINDS.contains(kind))
                    .unwrap_or("box");
                let name = tree.said(name.unwrap_or(&object));
                self.boxes
                    .push(json!({ "id": object, "kind": kind, "name": name }));
                object
            }
            From::Other(ids) => {
                let object = self.given(id, ids);
                let represented = || tree.name(tree.target(lifeline, "represents")?);
                let name = tree.said(name.or_else(represented).unwrap_or(&object));
                self.shown(&object, &name);
                object
            }
        };
        self.box_of.insert(id, object);
    }

    /// A lifeline of another tool's as a box, or one added.
    fn shown(&mut self, object: &str, name: &str) {
        let shown = json!({ "id": object, "kind": "box", "name": name });
        if matches!(self.from, From::Other(_)) {
            self.elements.push(shown.clone());
        }
        self.boxes.push(shown);
    }

    /// `covering`: the box of the lifeline an element covers; the interaction's own `covered`, for none.
    fn covering(&self, at: Option<Node>, node: Node) -> Option<&str> {
        let covered = self.tree.reference(at.unwrap_or(node), "covered");
        self.box_of.get(covered.unwrap_or("")).map(String::as_str)
    }

    /// `reached`: the box of the lifeline a message on a gate reaches through it.
    fn reached(&mut self, gate: Node, keep: Kept) -> Option<String> {
        let tree = self.tree;
        if let Some(kept) = keep.attr("gateLifeline") {
            return Some(tree.said(kept));
        }
        let far = self.gates.far_lifeline(gate)?;
        let name = tree.name(far).unwrap_or("");
        if let Some(same) = self.named.get(name) {
            let same = self.box_of.get(tree.id(*same).unwrap_or(""));
            return same.map(|same| tree.said(same));
        }
        let id = tree.id(far).unwrap_or("");
        let object = match self.from {
            From::Other(ids) => self.given(id, ids),
            From::Own(_) => match self.box_of.get(id) {
                Some(known) => tree.said(known),
                None => tree.said(after_lifeline(id)),
            },
        };
        if self.added.insert(object.clone()) {
            tree.grow(ENTRY);
            let name = tree.said(if name.is_empty() { &object } else { name });
            self.shown(&object, &name);
        }
        Some(object)
    }

    /// `gateOf`: whether an end of a message is a gate.
    fn is_on_gate(&self, message: Node) -> bool {
        ["sendEvent", "receiveEvent"].iter().any(|end| {
            let end = self.tree.target(message, end).unwrap_or(message);
            self.tree.type_of(end) == Some("Gate")
        })
    }

    fn message(&mut self, at: Node, node: Node) -> Option<Value> {
        let tree = self.tree;
        let keep = self.keep(at);
        let ends = ["sendEvent", "receiveEvent"].map(|end| tree.target(at, end));
        let is_gate = |end: &Option<Node>| end.is_some_and(|end| tree.type_of(end) == Some("Gate"));
        let on_gate = ends.iter().position(is_gate);
        let gate = on_gate.and_then(|on| ends[on]);
        let through = gate.and_then(|gate| self.reached(gate, keep));
        let end = |which: usize| {
            if on_gate == Some(which) {
                through.clone()
            } else {
                self.covering(ends[which], node)
                    .map(|object| tree.said(object))
            }
        };
        let (Some(from), Some(to)) = (end(0), end(1)) else {
            self.skipped += usize::from(gate.is_some());
            return None;
        };
        let gate = gate.map(|gate| {
            let around = tree.parent(gate);
            let of_use = around.filter(|at| tree.type_of(*at) == Some("InteractionUse"));
            Fields::default()
                .set("end", if on_gate == Some(0) { "from" } else { "to" })
                .set("name", tree.said(gate_name(gate, tree)))
                .maybe("ref", tree.put(of_use.and_then(|at| tree.id(at))))
                .done()
        });
        let sort = tree.attr(at, "messageSort").unwrap_or("synchCall");
        let signature = || tree.name(tree.target(at, "signature")?);
        let own_time = || {
            let id = tree.id(at).unwrap_or("");
            self.times.message_at.get(id).copied()
        };
        let time = time_of(keep.attr("at")).or_else(own_time);
        tree.grow(ENTRY);
        let mut count = self.message_count;
        let id = self.id_of(at, 'm', &mut count);
        self.message_count = count;
        Some(
            Fields::default()
                .set("id", id)
                .set("kind", kind_of(sort))
                .set("from", from)
                .set("to", to)
                .set("text", tree.said(tree.name(at).unwrap_or(sort)))
                .maybe(
                    "operation",
                    tree.put(keep.attr("operation").or_else(signature)),
                )
                .maybe("connection", tree.put(keep.attr("connection")))
                .maybe("at", time.map(number))
                .maybe("gate", gate)
                .done(),
        )
    }

    fn fragments(&mut self, node: Node) -> Vec<Value> {
        self.fragments_in(node, node)
    }

    /// The fragments of the interaction `node`, or of an operand in it.
    fn fragments_in(&mut self, owner: Node, node: Node) -> Vec<Value> {
        let tree = self.tree;
        let fragments = tree.children(owner, "fragment");
        fragments
            .filter_map(|fragment| self.fragment(fragment, node))
            .collect()
    }

    fn fragment(&mut self, fragment: Node, node: Node) -> Option<Value> {
        let tree = self.tree;
        let of_type = tree.type_of(fragment);
        let said = self.messages.at(fragment);
        if said.is_some() || is_message_end(of_type) {
            let said = said?;
            let id = tree.id(said).unwrap_or("");
            if self.emitted.contains(id) || first_occurrence(said, tree) != tree.id(fragment) {
                return None;
            }
            self.emitted.insert(id);
            let read = self.message(said, node);
            if read.is_none() && !self.is_on_gate(said) {
                self.lost += 1;
            }
            return read;
        }
        let covers = |reader: &Self| {
            let covered = tree.refs(fragment, "covered");
            let covers = covered.filter_map(|id| reader.box_of.get(id));
            some(covers.map(|object| tree.said(object).into()).collect())
        };
        let mut count = self.fragment_count;
        if of_type == Some("InteractionUse") {
            tree.grow(ENTRY);
            let id = self.id_of(fragment, 'f', &mut count);
            self.fragment_count = count;
            self.use_ids
                .insert(tree.id(fragment).unwrap_or(""), id.clone());
            let refers_to = tree.reference(fragment, "refersTo");
            let refers = tree.by_id(refers_to);
            // In Drillgram's own file, the interaction of the workspace it names, by its id (one of
            // its name only names none); in another tool's, the file's it refers to, by its id as read.
            let interaction = match self.from {
                From::Own(_) => {
                    let kept = refers.map_or(Kept::NONE, |refers| tree.extension(refers));
                    let named = kept.attr("role") != Some("nameOnly");
                    let id = referred_interaction(refers_to).filter(|_| named);
                    id.map(|id| tree.said(id))
                }
                From::Other(ids) => refers
                    .filter(|refers| tree.type_of(*refers) == Some("Interaction"))
                    .and_then(|refers| tree.id(refers))
                    .map(|id| self.given(id, ids)),
            };
            let text = tree
                .name(fragment)
                .or_else(|| tree.name(refers?))
                .unwrap_or("ref");
            return Some(
                Fields::default()
                    .set("id", id)
                    .set("operator", "ref")
                    .set("operands", Vec::<Value>::new())
                    .set("text", tree.said(text))
                    .maybe("interaction", interaction)
                    .maybe("covers", covers(self))
                    .done(),
            );
        }
        if of_type != Some("CombinedFragment") {
            return None;
        }
        let operator = tree.attr(fragment, "interactionOperator").unwrap_or("seq");
        if !INTERACTION_OPERATORS.contains(&operator) {
            return None;
        }
        tree.grow(ENTRY);
        let id = self.id_of(fragment, 'f', &mut count);
        self.fragment_count = count;
        let operands: Vec<Value> = tree
            .children(fragment, "operand")
            .map(|operand| {
                tree.grow(ENTRY);
                let guard = tree.child(operand, "guard");
                let guard = guard.and_then(|guard| tree.child(guard, "specification"));
                Fields::default()
                    .maybe("guard", tree.put(tree.value_text(guard)))
                    .set("fragments", self.fragments_in(operand, node))
                    .done()
            })
            .collect();
        Some(
            Fields::default()
                .set("id", id)
                .set("operator", operator)
                .set("operands", operands)
                .maybe("text", tree.put(self.keep(fragment).attr("text")))
                .maybe("covers", covers(self))
                .done(),
        )
    }

    /// What a timing diagram adds: as UML says it, or as Drillgram kept it in files it wrote before.
    fn timing(&mut self, node: Node) -> (Vec<Value>, Vec<Value>) {
        let tree = self.tree;
        let kept = self.keep(node);
        let text = |part, name| tree.said(tree.attr(part, name).unwrap_or(""));
        let time = |part, name| time_of(tree.attr(part, name));
        let start = |part| {
            tree.grow(ENTRY);
            Fields::default()
                .set("id", text(part, "id"))
                .set("lifeline", text(part, "lifeline"))
        };
        let kept_changes: Vec<Value> = tree
            .parts(kept, "stateChange")
            .map(|part| {
                start(part)
                    .set("at", number(time(part, "at").unwrap_or(0.0)))
                    .set("state", text(part, "state"))
                    .done()
            })
            .collect();
        let kept_constraints: Vec<Value> = tree
            .parts(kept, "timeConstraint")
            .map(|part| {
                start(part)
                    .set("from", number(time(part, "from").unwrap_or(0.0)))
                    .maybe("to", time(part, "to").map(number))
                    .set("text", text(part, "text"))
                    .done()
            })
            .collect();
        let (changes, constraints) = (self.changes(node), self.constraints(node));
        (
            if kept_changes.is_empty() {
                changes
            } else {
                kept_changes
            },
            if kept_constraints.is_empty() {
                constraints
            } else {
                kept_constraints
            },
        )
    }

    /// The state changes, in the order of their times.
    fn changes(&mut self, node: Node) -> Vec<Value> {
        let tree = self.tree;
        let (mut count, mut stateless) = (0, 0);
        let mut read: Vec<(f64, String, &str, &str)> = Vec::new();
        // Another tool's: one state of a lifeline at a time, the later one.
        let mut same: HashMap<(&str, u64), usize> = HashMap::new();
        for invariant in &self.times.invariants {
            let lifeline = self.covering(Some(*invariant), node);
            let state = state_of(*invariant, tree);
            stateless += usize::from(state.is_none());
            let (Some(lifeline), Some(state)) = (lifeline, state) else {
                continue;
            };
            let at = self.times.at.get(tree.id(*invariant).unwrap_or(""));
            // Without a sign before nothing: two such times are one.
            let at = at.copied().unwrap_or(0.0) + 0.0;
            let id = self.id_of(*invariant, 's', &mut count);
            let next = read.len();
            let place = match self.from {
                From::Own(_) => next,
                From::Other(_) => *same.entry((lifeline, at.to_bits())).or_insert(next),
            };
            match read.get_mut(place) {
                Some(before) => before.3 = state,
                None => read.push((at, id, lifeline, state)),
            }
        }
        read.sort_by(|a, b| a.0.total_cmp(&b.0));
        let change = |(at, id, lifeline, state): (f64, String, &str, &str)| {
            tree.grow(ENTRY);
            json!({
                "id": id,
                "lifeline": tree.said(lifeline),
                "at": number(at),
                "state": tree.said(state),
            })
        };
        let changes = read.into_iter().map(change).collect();
        self.stateless = stateless;
        changes
    }

    fn constraints(&self, node: Node) -> Vec<Value> {
        let tree = self.tree;
        let mut count = 0;
        let time_of_element = |at: Option<Node>| {
            let id = at.and_then(|at| tree.id(at)).unwrap_or("");
            self.times.at.get(id).copied()
        };
        let read = self.times.rules.iter().filter_map(|rule| {
            let [first, second] = rule
                .constrained
                .map(|id| id.and_then(|id| tree.by_id(Some(id))));
            let lifeline = self.covering(first, node)?;
            let from = time_of_element(first)?;
            let until = rule
                .duration
                .then(|| time_of_element(second).unwrap_or(from));
            let (from, until) = match until {
                Some(until) if until < from => (until, Some(from)),
                until => (from, until),
            };
            let kept = self.keep(rule.node).attr("text");
            Some(
                Fields::default()
                    .set("id", self.id_of(rule.node, 'c', &mut count))
                    .set("lifeline", tree.said(lifeline))
                    .set("from", number(from))
                    .maybe("to", until.map(number))
                    .set(
                        "text",
                        kept.map_or_else(|| rule.text.clone(), str::to_owned),
                    )
                    .done(),
            )
        });
        read.collect()
    }
}

/// `id.replace(/^.*-lifeline-/, '')`: a lifeline's box, by its id in a file of ours.
fn after_lifeline(id: &str) -> &str {
    let mark = "-lifeline-";
    let line = id.find(['\n', '\r', '\u{2028}', '\u{2029}']);
    let line = &id[..line.unwrap_or(id.len())];
    line.rfind(mark).map_or(id, |at| &id[at + mark.len()..])
}
