//! Behaviour read into boxes and lines (`importBehaviour.ts`, SysML 6/10): actions, states and
//! control nodes, their parameters, the successions and transitions between them, and the start and
//! the done of an owner, boxes the text names without an element of its own.

use serde_json::{Value, json};

use super::{DiagramBox, Fields, Line, Reading};
use crate::js;
use crate::sysml_data::{self, is_action, is_state};
use crate::sysml_text::cst::{Child, Kind, NodeId, Tree};
use crate::sysml_text::document::{Document, Element, ElementId, Reference};

/// What an element is as a box of behaviour.
pub enum Said {
    Box(&'static str),
    /// A part or a row of its owner, no box.
    Part,
    /// Nothing of behaviour.
    Nothing,
}

/// `SYSML_BEHAVIOUR_BOXES`.
const BOXES: &[&str] = &[
    "ActionDefinition",
    "ActionUsage",
    "PerformActionUsage",
    "SendActionUsage",
    "AcceptActionUsage",
    "StateDefinition",
    "StateUsage",
    "ForkNode",
    "JoinNode",
    "DecisionNode",
    "MergeNode",
];

/// `NO_OCCURRENCE`: what is no occurrence a `then` could follow.
const NO_OCCURRENCE: &[&str] = &[
    "SuccessionAsUsage",
    "TransitionUsage",
    "FlowUsage",
    "SuccessionFlowUsage",
    "ConnectionUsage",
    "BindingConnectorAsUsage",
    "InterfaceUsage",
    "AllocationUsage",
    "AttributeUsage",
    "EnumerationUsage",
    "ReferenceUsage",
];

/// The two boxes an owner has without an element of the text.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Implied {
    Start,
    Done,
}

impl Implied {
    fn name(self) -> &'static str {
        match self {
            Implied::Start => "start",
            Implied::Done => "done",
        }
    }
}

pub fn is_state_owner(document: &Document, owner: Option<ElementId>) -> bool {
    owner.is_some_and(|id| is_state(Some(document.element(id).metaclass)))
}

fn is_owner(document: &Document, owner: Option<ElementId>) -> bool {
    is_state_owner(document, owner)
        || owner.is_some_and(|id| is_action(Some(document.element(id).metaclass)))
}

pub fn is_state_action(element: &Element) -> bool {
    matches!(element.membership.as_deref(), Some("entry" | "do" | "exit"))
}

/// `isBareEntry`: a bare `entry;`, a state's start.
pub fn is_bare_entry(document: &Document, id: ElementId) -> bool {
    let element = document.element(id);
    let after = document.text_of(id).strip_prefix("entry");
    element.membership.as_deref() == Some("entry")
        && element.metaclass == "ActionUsage"
        && element.name.is_none()
        && element.references.is_empty()
        && element.members.is_empty()
        && after.is_some_and(|after| after.trim_start_matches(js::is_space) == ";")
}

/// `part`: the first node of a kind in a node, at any depth above the element's members.
fn part(tree: &Tree, id: NodeId, kind: &str) -> Option<NodeId> {
    let children = tree.child_nodes(id).filter(|id| !tree.node(*id).element);
    for child in children {
        let at = tree.node(child).kind;
        if at == kind {
            return Some(child);
        }
        if at != "Body"
            && let Some(found) = part(tree, child, kind)
        {
            return Some(found);
        }
    }
    None
}

/// A text on one line, none where it says nothing.
fn one_line(text: &str) -> Option<String> {
    (!text.is_empty() && !text.contains(['\r', '\n'])).then(|| text.to_string())
}

/// `said`: a part's text without its keyword, on one line.
fn said(tree: &Tree, id: Option<NodeId>, keyword: &str) -> Option<String> {
    let printed = tree.print(Child::Node(id?));
    let text = js::trim(&printed);
    one_line(text.strip_prefix(keyword).map_or(text, js::trim))
}

/// `stateAction`: a state's action as written after its keyword, without the `;`.
pub fn state_action(document: &Document, id: ElementId) -> Option<String> {
    let keyword = document.element(id).membership.as_deref()?;
    // The keyword's length, whatever stands there: a visibility may come first.
    let text = document.text_of(id).get(keyword.len()..)?;
    let end = text.trim_end_matches(js::is_space);
    one_line(js::trim(end.strip_suffix(';').unwrap_or(end)))
}

/// `isStatePart`: the first of its kind on one line, not the bare `entry;` of a state's start.
fn is_state_part(document: &Document, id: ElementId, owner: ElementId) -> bool {
    let fits = |id: ElementId| !is_bare_entry(document, id) && state_action(document, id).is_some();
    let kind = &document.element(id).membership;
    let mut members = document.element(owner).members.iter().copied();
    fits(id)
        && members.find(|one| document.element(*one).membership == *kind && fits(*one)) == Some(id)
}

impl Reading {
    /// What an element is as a box of behaviour.
    pub(super) fn behaviour_of(&self, id: ElementId, owner: Option<ElementId>) -> Said {
        let document = &self.document;
        let element = document.element(id);
        if is_state_owner(document, owner) && is_bare_entry(document, id) {
            return Said::Box("StartNode");
        }
        if element.metaclass == "InitialNode" {
            let first = element.references.first().filter(|_| owner.is_some());
            return match first.is_some_and(|one| self.is_library(one, Implied::Start)) {
                true => Said::Box("StartNode"),
                false => Said::Part,
            };
        }
        if is_owner(document, owner) && self.is_parameter(id) {
            return match self.lists_parameter(element) {
                true => Said::Part,
                false => Said::Nothing,
            };
        }
        if is_state_owner(document, owner) && is_state_action(element) {
            return Said::Part;
        }
        let known = BOXES.iter().find(|one| **one == element.metaclass);
        known.map_or(Said::Nothing, |one| Said::Box(one))
    }

    /// `parts`: the parameters, a state's actions, a send's or an accept's parts of a box.
    pub(super) fn behaviour_parts(&self, id: ElementId, metaclass: &str, into: &mut Fields) {
        let document = &self.document;
        let tree = &document.tree;
        let element = document.element(id);
        if is_owner(document, Some(id)) {
            let members = element.members.iter().copied();
            let rows: Vec<Value> = members
                .filter(|member| self.is_row_parameter(*member))
                .filter_map(|member| self.feature(member))
                .collect();
            if !rows.is_empty() {
                into.insert("parameters".into(), Value::Array(rows));
            }
        }
        // A pin: a parameter not listed as a row.
        if is_owner(document, element.owner)
            && self.is_parameter(id)
            && !self.lists_parameter(element)
        {
            into.insert("isParameter".into(), json!(true));
        }
        if element.modifiers.is_parallel {
            into.insert("isParallel".into(), json!(true));
        }
        if is_state_owner(document, Some(id)) {
            for member in element.members.iter().copied() {
                let action = document.element(member);
                if let Some(kind) = action.membership.as_deref()
                    && is_state_action(action)
                    && is_state_part(document, member, id)
                    && let Some(written) = state_action(document, member)
                {
                    into.insert(kind.into(), json!(written));
                }
            }
        }
        let of = |node: NodeId, kind: &str| part(tree, node, kind);
        let node = element.node;
        let said = |id: Option<NodeId>, keyword: &str| said(tree, id, keyword);
        let parts = match metaclass {
            "SendActionUsage" => vec![
                ("payload", said(of(node, "Payload"), "")),
                ("via", said(of(node, "Via"), "via")),
                ("receiver", said(of(node, "To"), "to")),
            ],
            "AcceptActionUsage" => {
                let trigger = of(node, "Trigger").unwrap_or(node);
                let payload = of(trigger, "Payload").or_else(|| of(trigger, "TriggerValue"));
                vec![
                    ("payload", said(payload, "")),
                    ("via", said(of(trigger, "Via"), "via")),
                ]
            }
            "PerformActionUsage" => {
                let performs = element.reference("referenceSubsetting");
                let performs = performs.filter(|one| !one.text.contains(['\r', '\n']));
                vec![("performs", performs.map(|one| one.text.clone()))]
            }
            _ => Vec::new(),
        };
        for (key, value) in parts {
            if let Some(value) = value {
                into.insert(key.into(), json!(value));
            }
        }
    }

    /// `headerLine`: the line a box's own header draws, `then fork f;`.
    pub(super) fn header_line(&mut self, id: ElementId, owner: Option<ElementId>) {
        let Some(owner) = owner.filter(|_| self.document.element(id).after_then) else {
            return;
        };
        let from = self.before(id, owner, false);
        if let (Some(from), Some(to)) = (from, self.id_of(id)) {
            let sysml = json!({ "metaclass": "Succession" });
            self.push_behaviour(from, to, sysml, (id, true));
        }
    }

    /// `consumes`: whether a member is read here, its line drawn, and is no kept text.
    pub(super) fn consumes(&mut self, id: ElementId, owner: Option<ElementId>) -> bool {
        let Some(owner) = owner else {
            return false;
        };
        let document = self.document.clone();
        let member = document.element(id);
        if is_owner(&document, Some(owner)) && self.is_row_parameter(id) {
            return true;
        }
        if is_state_owner(&document, Some(owner))
            && is_state_action(member)
            && is_state_part(&document, id, owner)
        {
            return true;
        }
        match member.metaclass {
            "InitialNode" => self
                .behaviour_end(member.references.first(), owner, Some(Implied::Start))
                .is_some(),
            "SuccessionAsUsage" => self.succession(member, id, owner).is_some(),
            "TransitionUsage" => self.transition(member, id, owner).is_some(),
            _ => false,
        }
    }

    /// `isParameter`: a directed item or attribute, written as a row would be.
    fn is_parameter(&self, id: ElementId) -> bool {
        let element = self.document.element(id);
        matches!(element.metaclass, "ItemUsage" | "AttributeUsage")
            && element.modifiers.direction.is_some()
            && super::is_row(element)
    }

    /// Whether the package at the end lists a parameter as a row of the compartment "parameters".
    fn lists_parameter(&self, element: &Element) -> bool {
        let name = element.qualified_name.as_ref();
        name.is_some_and(|name| self.drawing.parameters.contains(name))
    }

    fn is_row_parameter(&self, id: ElementId) -> bool {
        self.is_parameter(id) && self.lists_parameter(self.document.element(id))
    }

    /// `isLibrary`: a name the text does not have, the library's `start` or `done` of every action.
    fn is_library(&self, reference: &Reference, which: Implied) -> bool {
        reference.text == which.name() && self.document.resolve(reference).is_none()
    }

    /// `endOf`: the box an end names: a box of the text, or its owner's start or done.
    fn behaviour_end(
        &mut self,
        reference: Option<&Reference>,
        owner: ElementId,
        implied: Option<Implied>,
    ) -> Option<String> {
        let reference = reference?;
        if let Some(which) = implied
            && self.is_library(reference, which)
        {
            return self.implied(owner, which);
        }
        let is_box = |one: ElementId| self.id_of(one).is_some();
        let target = (self.document.resolve_to(reference, &is_box))
            .or_else(|| self.document.resolve(reference))?;
        self.behaviour_box(target, owner)
    }

    /// `boxOf`: the box an element stands for: itself, or what an initial node names.
    fn behaviour_box(&mut self, id: ElementId, owner: ElementId) -> Option<String> {
        if let Some(id) = self.id_of(id) {
            return Some(id);
        }
        let document = self.document.clone();
        let element = document.element(id);
        if element.metaclass != "InitialNode" {
            return None;
        }
        // No name finds an initial node: what it names is another element.
        self.behaviour_end(element.references.first(), owner, Some(Implied::Start))
    }

    /// `implied`: an owner's start or done: one box of it, made the first time it is named.
    fn implied(&mut self, owner: ElementId, which: Implied) -> Option<String> {
        let document = self.document.clone();
        let inside = self.id_of(owner)?;
        if !is_owner(&document, Some(owner)) {
            return None;
        }
        if which == Implied::Start {
            let mut members = document.element(owner).members.iter().copied();
            let initial = members.find(|id| {
                let member = document.element(*id);
                let first = member.references.first();
                member.metaclass == "InitialNode"
                    && first.is_some_and(|one| self.is_library(one, Implied::Start))
            });
            if let Some(id) = initial.and_then(|id| self.id_of(id)) {
                return Some(id);
            }
        }
        if let Some(known) = self.implied.get(&(owner, which)) {
            return Some(known.clone());
        }
        self.made += 1;
        let id = format!("e{}", self.ids.len() + self.made);
        self.implied.insert((owner, which), id.clone());
        let metaclass = match which {
            Implied::Start => "StartNode",
            Implied::Done => "DoneNode",
        };
        self.boxes.push(Some(DiagramBox {
            id: id.clone(),
            name: which.name().to_string(),
            inside: Some(inside),
            sysml: Some(json!({ "metaclass": metaclass })),
            ..DiagramBox::default()
        }));
        Some(id)
    }

    /// `before`: the member before one that is an occurrence, what a `then` follows; `state`: only
    /// a state.
    fn before(&mut self, id: ElementId, owner: ElementId, state: bool) -> Option<String> {
        let document = self.document.clone();
        let members = &document.element(owner).members;
        let at = members.iter().position(|one| *one == id)?;
        for one in members[..at].iter().rev().copied() {
            let member = document.element(one);
            if (member.category != "usage" && member.metaclass != "InitialNode")
                || NO_OCCURRENCE.contains(&member.metaclass)
                || (state && member.metaclass != "StateUsage")
            {
                continue;
            }
            if self.is_parameter(one) {
                return None;
            }
            // An entry action that says more than `entry;`: the initial transition, from the start.
            if is_state_owner(&document, Some(owner))
                && member.membership.as_deref() == Some("entry")
                && !is_bare_entry(&document, one)
            {
                return self.implied(owner, Implied::Start);
            }
            return self.behaviour_box(one, owner);
        }
        None
    }

    /// A line of behaviour, and the element that says it, by its header or as a statement.
    fn push_behaviour(
        &mut self,
        from: String,
        to: String,
        sysml: Value,
        _statement: (ElementId, bool),
    ) {
        self.lines.push(Line {
            #[cfg(feature = "full")]
            statement: Some(_statement),
            label: sysml_data::line_label(Some(&sysml)),
            label_last: true,
            ..Line::of(from, to, sysml)
        });
    }

    fn succession(&mut self, element: &Element, id: ElementId, owner: ElementId) -> Option<()> {
        let ends: Vec<&Reference> = (element.references.iter())
            .filter(|one| one.role == "end")
            .collect();
        let (from, to) = match ends[..] {
            [to] if element.after_then => (
                self.before(id, owner, false),
                self.behaviour_end(Some(to), owner, Some(Implied::Done)),
            ),
            [from, to] => (
                self.behaviour_end(Some(from), owner, Some(Implied::Start)),
                self.behaviour_end(Some(to), owner, Some(Implied::Done)),
            ),
            _ => return None,
        };
        let sysml = json!({ "metaclass": "Succession" });
        self.push_behaviour(from?, to?, sysml, (id, false));
        Some(())
    }

    fn transition(&mut self, element: &Element, id: ElementId, owner: ElementId) -> Option<()> {
        let document = self.document.clone();
        let tree = &document.tree;
        let first = tree.child_tokens(element.node);
        let keyword = first
            .filter(|at| tree.token(*at).kind != Kind::Comment)
            .map(|at| tree.token_text(at))
            .next();
        if keyword == Some("else") {
            let mut references = element.references.iter();
            let target = references.find(|one| matches!(one.role, "target" | "end"));
            let from = self.before(id, owner, false);
            let to = self.behaviour_end(target, owner, Some(Implied::Done));
            // `SYSML_ELSE_GUARD`
            let sysml = json!({ "metaclass": "Succession", "guard": "else" });
            self.push_behaviour(from?, to?, sysml, (id, false));
            return Some(());
        }
        let node = |kind: &str| part(tree, element.node, kind);
        let parts = [
            ("trigger", node("Trigger"), "accept"),
            ("guard", node("Guard"), "if"),
            ("effect", node("Effect"), "do"),
        ]
        .map(|(key, node, keyword)| (key, node, said(tree, node, keyword)));
        let state = is_state_owner(&document, Some(owner));
        let is_transition =
            state || keyword == Some("transition") || parts[0].2.is_some() || parts[2].2.is_some();
        let from = match element.reference("source") {
            Some(source) => self.behaviour_end(Some(source), owner, Some(Implied::Start)),
            None => self.before(id, owner, state && keyword != Some("if")),
        };
        let to = self.behaviour_end(element.reference("target"), owner, Some(Implied::Done));
        let (from, to) = (from?, to?);
        // A part that says more than a line keeps it as text.
        if parts
            .iter()
            .any(|(_, node, said)| node.is_some() && said.is_none())
        {
            return None;
        }
        let metaclass = if is_transition {
            "Transition"
        } else {
            "Succession"
        };
        let mut sysml = json!({ "metaclass": metaclass });
        for (key, _, said) in parts {
            if let Some(said) = said {
                sysml[key] = said.into();
            }
        }
        self.push_behaviour(from, to, sysml, (id, false));
        Some(())
    }
}
