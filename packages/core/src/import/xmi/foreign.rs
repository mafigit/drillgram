//! Any other tool's file (`readForeign` in `uml/xmiRead.ts`): every element of a metaclass Drillgram
//! has a box, in the box around it, every relationship between two boxes a relationship; a
//! constraint in OCL a constraint, a comment a diagram shows a note; what is read otherwise or
//! skipped in the report. And the interaction of a file, for a sequence diagram.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};

use super::elements::{ENTRY, Elements, Stereotypes, member_ends, operation, uml_of};
use super::ids::Ids;
use super::interaction::{self, From, Gates, InteractionRead};
use super::layout::{self, Layout, Looks};
use super::report::{Notes, Report};
use super::tree::{Kept, Node, Tree, some};
use super::{Xmi, validated};
use crate::constraint::constraint_name;
use crate::event::NotApplied;
use crate::import::colours::{nearest_fill_colour, nearest_line_colour};
use crate::import::pattern::{give_up, given_up, pattern};
use crate::import::{Fields, Stop};
use crate::js::{inherited, trim};
use crate::ocl::{Unread, parse_document};
use crate::scene::key::{UML_ACTIVITY_NODES, UML_INTERACTION_NODES};
use crate::uml_data::{tidy_uml_connection, tidy_uml_element};

/// `BOX_METACLASSES`: the metaclasses read as boxes, and what each is in Drillgram.
fn box_metaclass(of_type: &str) -> Option<&'static str> {
    Some(match of_type {
        "Class" => "Class",
        "Interface" => "Interface",
        "Enumeration" => "Enumeration",
        "DataType" => "DataType",
        "Actor" => "Actor",
        "UseCase" => "UseCase",
        "Component" => "Component",
        "Artifact" => "Artifact",
        "Node" | "Device" => "Node",
        "ExecutionEnvironment" => "ExecutionEnvironment",
        "Package" | "Model" => "Package",
        "State" => "State",
        "FinalState" => "FinalState",
        "Pseudostate" => "Pseudostate",
        "CallBehaviorAction" => "CallBehaviorAction",
        "CentralBufferNode" | "DataStoreNode" | "ActivityParameterNode" => "ObjectNode",
        "InitialNode" => "InitialNode",
        "ActivityFinalNode" => "ActivityFinalNode",
        "FlowFinalNode" => "FlowFinalNode",
        "DecisionNode" => "DecisionNode",
        "MergeNode" => "MergeNode",
        "ForkNode" => "ForkNode",
        "JoinNode" => "JoinNode",
        "Port" => "Port",
        "InstanceSpecification" => "InstanceSpecification",
        _ => return None,
    })
}

/// `RELATIONSHIP_METACLASSES`: the relationships read, and what each is in Drillgram.
fn relationship_metaclass(of_type: &str) -> Option<&'static str> {
    Some(match of_type {
        "Association" => "Association",
        "CommunicationPath" => "CommunicationPath",
        "Generalization" => "Generalization",
        "InterfaceRealization" | "Realization" => "Realization",
        "Dependency" | "Usage" | "Abstraction" => "Dependency",
        "Include" => "Include",
        "Extend" => "Extend",
        "Transition" => "Transition",
        "ControlFlow" => "ControlFlow",
        "ObjectFlow" => "ObjectFlow",
        "Connector" => "Connector",
        "Manifestation" => "Manifestation",
        "Deployment" => "Deployment",
        "PackageImport" => "PackageImport",
        "PackageMerge" => "PackageMerge",
        "Extension" => "Extension",
        _ => return None,
    })
}

/// What is no box and no relationship but holds or serves them: read through, never reported.
const CONTAINERS: &[&str] = &[
    "StateMachine",
    "Region",
    "Activity",
    "Interaction",
    "OpaqueBehavior",
    "Collaboration",
];
const SERVING: &[&str] = &[
    "PrimitiveType",
    "Comment",
    "Constraint",
    "Trigger",
    "ExtensionPoint",
    "Profile",
    "Stereotype",
    "ProfileApplication",
    "ElementImport",
    "Lifeline",
    "Message",
    "Slot",
    "InputPin",
    "OutputPin",
    "ValuePin",
    "ActionInputPin",
    "ConnectorEnd",
    "InteractionOperand",
    "ActivityPartition",
    "InterruptibleActivityRegion",
    "Duration",
    "TimeConstraint",
    "DurationConstraint",
    "IntervalConstraint",
];
const SERVING_ENDS: &[&str] = &[
    "Event",
    "Specification",
    "Expression",
    "Value",
    "Fragment",
    "Use",
    "Observation",
    "Interval",
];

fn is_serving(of_type: &str) -> bool {
    SERVING.contains(&of_type)
        || of_type.starts_with("Literal")
        || SERVING_ENDS.iter().any(|end| of_type.ends_with(end))
}

/// The properties whose elements are model elements of their own: an unknown one among them is reported.
const MODEL_PROPERTIES: &[&str] = &[
    "packagedElement",
    "ownedMember",
    "nestedClassifier",
    "ownedBehavior",
    "node",
    "structuredNode",
    "edge",
    "subvertex",
    "ownedConnector",
    "ownedReception",
];

/// An activity's nodes that hold nodes: Drillgram reads what they hold, not themselves.
const STRUCTURED_NODES: &[&str] = &[
    "StructuredActivityNode",
    "LoopNode",
    "ConditionalNode",
    "SequenceNode",
    "ExpansionRegion",
];

/// `NAMELESS`: the relationships UML has no name for: their label is Drillgram's.
pub(super) const NAMELESS: &[&str] = &[
    "Generalization",
    "ProfileApplication",
    "PackageImport",
    "PackageMerge",
    "Extension",
];

/// `UML_STATE_VERTICES`.
const STATE_VERTICES: &[&str] = &["State", "FinalState", "Pseudostate"];

/// A type the reference looks up in an object of its own, and finds what every object has.
pub(super) fn looked_up(of_type: Option<&str>) {
    if of_type.is_some_and(inherited) {
        give_up("a type named as what every object of JavaScript has");
    }
}

/// `flavourOf`: who wrote the file, as far as it says.
fn flavour_of(tree: &Tree) -> String {
    let mut top = tree.element(0).children.iter().copied();
    let documentation = top.find(|at| tree.is_xmi(*at) && tree.local(*at) == "Documentation");
    let exporter = documentation.map_or_else(String::new, |documentation| {
        let mut said = vec![tree.attr(documentation, "exporter").unwrap_or("")];
        let inside = tree.inside(documentation).iter();
        said.extend(inside.map(|one| tree.element(*one).text.as_str()));
        said.join(" ")
    });
    let lower = exporter.to_ascii_lowercase();
    if lower.contains("enterprise architect") {
        return "Enterprise Architect".into();
    }
    if lower.contains("magicdraw") || lower.contains("cameo") {
        return "MagicDraw".into();
    }
    if tree.ns(tree.model).contains("eclipse.org/uml2") {
        return "Eclipse UML2 (Papyrus)".into();
    }
    if !trim(&exporter).is_empty() {
        return trim(&exporter).to_owned();
    }
    let said = tree.attr(0, "xmi:version");
    let version = said.or_else(|| tree.attr(tree.model, "xmi:version"));
    let version = version.unwrap_or(if tree.ns(0).contains("2.1") {
        "2.1"
    } else {
        "2.5"
    });
    let version = if version == "20131001" {
        "2.5"
    } else {
        version
    };
    format!("XMI {version}")
}

/// `gateNotes`: the messages skipped, and why.
fn gate_notes(notes: &mut Notes, tree: &Tree, read: &InteractionRead) {
    notes.add_all(
        tree,
        read.skipped,
        "message",
        "skipped: on a gate that binds to no message",
    );
    notes.add_all(
        tree,
        read.lost,
        "message",
        "skipped: an end of it is on no lifeline",
    );
}

/// `messageEndpoints`: the ends of found and lost messages Enterprise Architect draws, by their ids:
/// a class of no features in the model, which only its extension says is no class.
fn message_endpoints<'d>(tree: &Tree<'d>) -> HashSet<&'d str> {
    layout::extensions(tree)
        .into_iter()
        .flat_map(|extension| tree.inside(extension))
        .filter(|elements| tree.local(**elements) == "elements")
        .flat_map(|elements| tree.inside(*elements))
        .map(|one| tree.element(*one))
        .filter(|one| one.local == "element" && one.said_type() == Some("MessageEndpoint"))
        .filter_map(|one| one.idref())
        .collect()
}

/// `isTimingInteraction`: its lifelines have state invariants, or a diagram of the kind `timing`
/// shows it.
fn is_timing(interaction: Node, tree: &Tree) -> bool {
    let mut inside = tree.walk(interaction);
    if inside.any(|one| tree.type_of(one) == Some("StateInvariant")) {
        return true;
    }
    tree.walk(0).any(|one| {
        tree.local(one) == "UMLInteractionDiagram"
            && tree.attr(one, "kind") == Some("timing")
            && tree.ns(one).to_ascii_lowercase().contains("umldi")
            && tree.reference(one, "modelElement") == tree.id(interaction)
    })
}

/// Interactions read whole beside a diagram, by their ids as read (`Diagram.referred`).
#[derive(Default)]
struct Whole(Map<String, Value>);

impl Whole {
    fn add(&mut self, id: String, at: Node, tree: &Tree, read: InteractionRead) {
        // A key an object of JavaScript's does not take.
        if id == "__proto__" {
            return;
        }
        let whole = json!({
            "name": tree.said(tree.name(at).unwrap_or("")),
            "boxes": read.boxes,
            "interaction": read.interaction,
        });
        self.0.insert(id, whole);
    }

    fn some(self) -> Option<Value> {
        (!self.0.is_empty()).then_some(Value::Object(self.0))
    }
}

/// The file's interaction, for a sequence diagram; `alone`: of a file that holds nothing else,
/// which may be a timing diagram's.
pub(super) fn read_interaction(tree: &Tree, alone: bool) -> Result<Xmi, Stop> {
    let mut notes = Notes::default();
    let is_interaction = |at: &Node| tree.type_of(*at) == Some("Interaction");
    let found: Vec<Node> = tree.walk(tree.model).filter(is_interaction).collect();
    let Some(first) = found.first() else {
        return Err(Stop::whole(
            "This file has no interaction to bring into the sequence diagram.",
        ));
    };
    // The interactions a ref refers to: the diagram's is one none refers to, the first such; those
    // its refs refer to, and theirs in turn, are read whole beside it.
    let refers_to = |interaction: Node| {
        tree.walk(interaction)
            .filter(|at| tree.type_of(*at) == Some("InteractionUse"))
            .flat_map(|at| tree.refs(at, "refersTo"))
            .filter_map(|id| tree.by_id(Some(id)))
            .filter(is_interaction)
    };
    let referred_to: HashSet<Node> = found.iter().flat_map(|one| refers_to(*one)).collect();
    let main = *found
        .iter()
        .find(|one| !referred_to.contains(*one))
        .unwrap_or(first);
    let mut named: IndexSet<Node> = refers_to(main).filter(|one| *one != main).collect();
    let mut at = 0;
    while let Some(next) = named.get_index(at) {
        let more: Vec<Node> = refers_to(*next).filter(|one| *one != main).collect();
        named.extend(more);
        at += 1;
    }
    let others = found
        .iter()
        .filter(|one| **one != main && !named.contains(*one))
        .count();
    notes.add_all(
        tree,
        others,
        "interaction",
        "skipped: one is read at a time",
    );
    let ids = RefCell::new(Ids::default());
    let gates = Gates::of(tree);
    let read = interaction::read(main, &gates, From::Other(&ids));
    let mut referred = Whole::default();
    let mut messages = read.messages;
    for one in named {
        let whole = interaction::read(one, &gates, From::Other(&ids));
        messages += whole.messages;
        gate_notes(&mut notes, tree, &whole);
        let id = ids.borrow_mut().of(tree.id(one).unwrap_or(""));
        referred.add(id, one, tree, whole);
    }
    gate_notes(&mut notes, tree, &read);
    let elements = read.elements.len();
    let notation = if alone && is_timing(main, tree) {
        "umlTiming"
    } else {
        "umlSequence"
    };
    let diagram = Fields::default()
        .set("level", "context")
        .maybe("title", tree.put(tree.name(main)))
        .set("notation", notation)
        .set("elements", read.elements)
        .set("relationships", Vec::<Value>::new())
        .set("interaction", read.interaction)
        .maybe("referred", referred.some())
        .done();
    validated(&diagram)?;
    Ok(Xmi {
        diagram,
        places: Map::new(),
        inside: Map::new(),
        report: Report {
            flavour: flavour_of(tree),
            elements,
            relationships: 0,
            messages: Some(messages),
            layout: "none",
            notes,
        },
    })
}

/// What is done once every box is known.
enum Later {
    /// A box's UML data: a part is no attribute of the box it stands in.
    Uml {
        node: Node,
        at: usize,
        metaclass: &'static str,
        junction: bool,
        interaction: Option<String>,
        stereotypes: Stereotypes,
    },
    /// The box a note is stuck on.
    Note { node: Node, at: usize },
}

/// An interaction a call behavior action calls, as its node.
struct Call {
    metaclass: &'static str,
    interaction: String,
}

struct Reader<'t, 'd> {
    tree: &'t Tree<'d>,
    elements: Elements<'t, 'd>,
    notes: Notes,
    ids: RefCell<Ids>,
    looks: Looks<'d>,
    /// The ids of the file elements were made for: one given again is made unique, and counted.
    made: HashSet<&'d str>,
    /// Every box made, and those of the diagram in their order.
    boxes: Vec<Map<String, Value>>,
    order: Vec<usize>,
    box_of: IndexMap<Node, usize>,
    metaclass_of: HashMap<Node, &'static str>,
    /// Whether the file is a profile, which is then its model.
    is_profile: bool,
    endpoints: HashSet<&'d str>,
    later: Vec<Later>,
    /// The interactions the call behavior actions call.
    calls: HashMap<Node, Node>,
    called: IndexSet<Node>,
    /// The constraints on the relationships of an id of the file.
    on_relationships: HashMap<&'d str, Vec<Value>>,
    /// The comment that describes an element.
    described: HashMap<Node, Option<Node>>,
    /// The boxes by the ids of the file, the first of each.
    box_by_id: HashMap<&'d str, usize>,
    ports_of_parts: HashMap<String, usize>,
    metaclass_boxes: HashMap<String, usize>,
}

fn text<'b>(of: &'b Map<String, Value>, key: &str) -> Option<&'b str> {
    of.get(key).and_then(Value::as_str)
}

fn fields(of: Fields) -> Map<String, Value> {
    of.0
}

/// `parseOcl(text).ok`.
fn is_read_as_ocl(text: &str) -> bool {
    match parse_document(text) {
        Ok(_) => true,
        Err(Unread::Problem(_)) => false,
        Err(Unread::Stop(_)) => {
            give_up("OCL that the core does not read as the reference does");
            false
        }
    }
}

/// `constraintName`.
fn name_of(specification: &str) -> String {
    constraint_name(specification).unwrap_or_else(|stop| {
        let (NotApplied::Unported(why) | NotApplied::Odd(why)) = stop;
        give_up(&why);
        String::new()
    })
}

/// `operationContext`: the context of an operation's rule as OCL writes it.
fn operation_context(classifier: &str, operation: &Value) -> String {
    let said = |of: &Value, key: &str| of.get(key).and_then(Value::as_str).map(str::to_owned);
    let typed = |name: String, of_type: Option<String>| match of_type {
        Some(of_type) => format!("{name} : {of_type}"),
        None => name,
    };
    let parameters = operation.get("parameters").and_then(Value::as_array);
    let parameters: Vec<String> = parameters
        .into_iter()
        .flatten()
        .map(|one| typed(said(one, "name").unwrap_or_default(), said(one, "type")))
        .collect();
    let name = said(operation, "name").unwrap_or_default();
    typed(
        format!("context {classifier}::{name}({})", parameters.join(", ")),
        said(operation, "returnType"),
    )
}

/// `readForeign`, for a class diagram and its like.
pub(super) fn read(tree: &Tree) -> Result<Xmi, Stop> {
    let layout = layout::read(tree);
    let mut reader = Reader {
        tree,
        elements: Elements::of(tree),
        notes: Notes::default(),
        ids: RefCell::default(),
        looks: layout::looks(tree),
        made: HashSet::new(),
        boxes: Vec::new(),
        order: Vec::new(),
        box_of: IndexMap::new(),
        metaclass_of: HashMap::new(),
        is_profile: tree.type_of(tree.model) == Some("Profile"),
        endpoints: message_endpoints(tree),
        later: Vec::new(),
        calls: HashMap::new(),
        called: IndexSet::new(),
        on_relationships: HashMap::new(),
        described: HashMap::new(),
        box_by_id: HashMap::new(),
        ports_of_parts: HashMap::new(),
        metaclass_boxes: HashMap::new(),
    };
    for one in tree.walk(tree.model) {
        let behavior = (tree.type_of(one) == Some("CallBehaviorAction"))
            .then(|| tree.target(one, "behavior"))
            .flatten()
            .filter(|behavior| tree.type_of(*behavior) == Some("Interaction"));
        if let Some(behavior) = behavior {
            reader.calls.insert(one, behavior);
            reader.called.insert(behavior);
        }
    }
    reader.visit(tree.model);
    for later in std::mem::take(&mut reader.later) {
        reader.fill(later);
    }
    reader.unwrap();
    for (node, at) in &reader.box_of {
        let id = tree.id(*node).unwrap_or("");
        reader.box_by_id.entry(id).or_insert(*at);
    }
    let (mut relationships, line_of) = reader.relationships();
    reader.draw_as_in_file(&mut relationships, &line_of);
    let frames = reader.frames();
    let is_interaction = |at: Node| tree.type_of(at) == Some("Interaction");
    if reader.order.is_empty()
        && relationships.is_empty()
        && tree.walk(tree.model).any(is_interaction)
    {
        return read_interaction(tree, true);
    }
    reader.finish(&layout, relationships, frames)
}

impl<'d> Reader<'_, 'd> {
    /// `aroundOf`: the nearest element around one that is a box.
    fn around(&self, at: Node) -> Option<Node> {
        std::iter::successors(self.tree.parent(at), |at| self.tree.parent(*at))
            .find(|at| self.box_of.contains_key(at))
    }

    fn box_id(&self, of: Node) -> Option<Value> {
        self.boxes[*self.box_of.get(&of)?].get("id").cloned()
    }

    fn push(&mut self, made: Map<String, Value>) -> usize {
        self.tree.grow(ENTRY);
        self.boxes.push(made);
        self.order.push(self.boxes.len() - 1);
        self.boxes.len() - 1
    }

    /// `newId`.
    fn new_id(&mut self, node: Node, otherwise: &str) -> String {
        let id = match self.tree.id(node) {
            None => self.ids.borrow_mut().fresh(otherwise),
            Some(id) if self.made.insert(id) => self.ids.borrow_mut().of(id),
            Some(id) => {
                self.notes.add(
                    self.tree,
                    "duplicate id",
                    "made unique: the file gives one id to more than one element",
                );
                self.ids.borrow_mut().fresh(id)
            }
        };
        self.tree.said(&id)
    }

    /// `shownComment`: a comment a diagram shows is a note of its own.
    fn is_shown(&self, node: Node) -> bool {
        self.tree.type_of(node) == Some("Comment")
            && self
                .tree
                .id(node)
                .is_some_and(|id| self.looks.shown.contains(id))
    }

    /// `describedBy`: a box's other comment is its description, the first.
    fn described_by(&mut self, node: Node) -> Option<Node> {
        if let Some(known) = self.described.get(&node) {
            return *known;
        }
        let mut comments = self.tree.children(node, "ownedComment");
        let found = comments.find(|comment| !self.is_shown(*comment));
        self.described.insert(node, found);
        found
    }

    fn describe(&mut self, node: Node) -> Option<Value> {
        let comment = self.described_by(node);
        self.tree.put(self.tree.value_text(comment))
    }

    fn call_of(&self, node: Node) -> Option<Call> {
        let tree = self.tree;
        let behavior = *self.calls.get(&node)?;
        let inline = tree.local(behavior) == "ownedBehavior"
            && tree.parent(behavior).is_some()
            && tree.parent(behavior) == tree.parent(node);
        let id = tree.id(behavior).unwrap_or("");
        Some(Call {
            metaclass: if inline {
                "Interaction"
            } else {
                "InteractionUse"
            },
            interaction: self.ids.borrow_mut().of(id),
        })
    }

    /// `languageOf`: the language a constraint's specification names; none when it names none.
    fn language_of(&self, node: Node) -> Option<&'d str> {
        let tree = self.tree;
        let said = tree.child(node, "specification")?;
        let language = tree.child(said, "language");
        let language = language
            .map(|language| tree.element(language).text.as_str())
            .or_else(|| tree.attr(said, "language"))?;
        Some(trim(language)).filter(|language| !language.is_empty())
    }

    /// `isOcl`: OCL, or OCL with its version (OMG's SysML.xmi says "OCL2.0").
    fn is_ocl(&self, node: Node) -> bool {
        self.language_of(node)
            .is_none_or(|language| pattern!(r"^ocl\s*(\d+(\.\d+)*)?$", "i").test(language))
    }

    fn body_of(&self, node: Node) -> &'d str {
        let specification = self.tree.child(node, "specification");
        self.tree.value_text(specification).unwrap_or("")
    }

    /// `oclOf`: a constraint's body when that says its clauses, else the body as a clause of that
    /// kind and its name.
    fn ocl_of(&self, node: Node, kind: &str, is_read: bool) -> String {
        let body = self.tree.said(self.body_of(node));
        if is_read {
            return body;
        }
        match self.tree.name(node).filter(|name| !name.is_empty()) {
            Some(name) => format!("{kind} {name}: {body}"),
            None => format!("{kind}: {body}"),
        }
    }

    /// `constrainedRelationship`: the id of the relationship a constraint constrains: the one it
    /// names, or, naming none, the association whose rule it is. A guard is no constraint on it.
    fn constrained_relationship(&self, node: Node) -> Option<&'d str> {
        let tree = self.tree;
        let parent = (tree.local(node) == "ownedRule")
            .then(|| tree.parent(node))
            .flatten();
        if let (Some(parent), Some(id)) = (parent, tree.id(node))
            && tree.referred(parent, "guard").contains(id)
        {
            return None;
        }
        let mut refs = tree.refs(node, "constrainedElement");
        let target = match (refs.next(), refs.next()) {
            (Some(one), None) => tree.by_id(Some(one)),
            (None, _) => parent.filter(|parent| {
                matches!(
                    tree.type_of(*parent),
                    Some("Association" | "CommunicationPath")
                )
            }),
            _ => None,
        }?;
        looked_up(tree.type_of(target));
        relationship_metaclass(tree.type_of(target)?).and_then(|_| tree.id(target))
    }

    fn visit(&mut self, node: Node) {
        let tree = self.tree;
        // What is XMI's, and a reference to an element of another file, is no element of the model.
        if tree.is_xmi(node) || tree.attr(node, "href").is_some() || given_up().is_some() {
            return;
        }
        if tree.id(node).is_some_and(|id| self.endpoints.contains(id)) {
            self.notes.add(
                tree,
                "found or lost message end",
                "skipped: no element of the model, but where Enterprise Architect draws a message from or to",
            );
            return;
        }
        let local = tree.local(node);
        // A component's provided and required interfaces are its own: read with it.
        if matches!(local, "provided" | "required") && tree.ns(node).is_empty() {
            return;
        }
        let said_type = tree.type_of(node);
        looked_up(said_type);
        let of_type = said_type.unwrap_or("");
        let is_model_property = MODEL_PROPERTIES.contains(&local);
        let around = self.around(node);
        let mut metaclass = box_metaclass(of_type);
        if of_type == "InstanceSpecification" && self.is_link(node) {
            metaclass = None;
        }
        if metaclass.is_none() && of_type.ends_with("Action") {
            metaclass = Some("Action");
        }
        if of_type == "Property" && local == "ownedAttribute" && self.is_part(node, around) {
            metaclass = Some("Property");
        }
        let call = self.call_of(node);
        if let Some(call) = &call {
            metaclass = Some(call.metaclass);
        }
        if self.is_profile && node == tree.model {
            metaclass = Some("Profile");
        } else if self.is_profile && of_type == "Stereotype" {
            metaclass = Some("Stereotype");
        } else if self.is_profile
            && is_model_property
            && metaclass.is_some_and(|metaclass| metaclass != "Package")
        {
            self.notes.add(tree, of_type, "skipped: in a profile");
            return;
        }
        let owner = tree.parent(node);
        if let Some(metaclass) = metaclass.filter(|_| node != tree.model || self.is_profile) {
            self.make_box(node, of_type, metaclass, around, call);
        } else if of_type == "Constraint" && self.constraint_of_relationship(node) {
            return;
        } else if of_type == "Comment" {
            self.comment(node, around);
            return;
        } else if let (Some(around), Some(owner), "Constraint", "ownedRule") =
            (around, owner, of_type, local)
            && self.constraint_of_box(node, around, owner)
        {
            return;
        } else if of_type == "Interaction" && is_model_property {
            // One a node of an overview calls is read whole below.
            if !self.called.contains(&node) {
                self.notes.add(
                    tree,
                    "interaction",
                    "skipped: open a sequence diagram to import it",
                );
            }
            return;
        } else if STRUCTURED_NODES.contains(&of_type) {
            self.notes.add(
                tree,
                of_type,
                "read through: Drillgram has no structured node, the nodes in it are read",
            );
        } else if of_type == "Profile" {
            // A profile's stereotypes are read where they are applied; what else it holds is counted.
            for one in tree.walk(node).skip(1) {
                if !MODEL_PROPERTIES.contains(&tree.local(one)) {
                    continue;
                }
                looked_up(tree.type_of(one));
                if let Some(held) = tree.type_of(one)
                    && (box_metaclass(held).is_some() || held.ends_with("Action"))
                {
                    self.notes.add(tree, held, "skipped: in a profile");
                }
            }
            return;
        } else if said_type.is_some()
            && is_model_property
            && relationship_metaclass(of_type).is_none()
            && !CONTAINERS.contains(&of_type)
            && !is_serving(of_type)
            && of_type != "InstanceSpecification"
        {
            self.notes.add(tree, of_type, "skipped: not supported");
            return;
        }
        // A stereotype is read where it is applied, unless it is a box of a profile read as the model.
        if of_type == "Stereotype" && !self.box_of.contains_key(&node) {
            return;
        }
        for child in tree.inside(node) {
            self.visit(*child);
        }
    }

    /// Whether an instance is one of an association: a link.
    fn is_link(&self, node: Node) -> bool {
        self.tree
            .target(node, "classifier")
            .is_some_and(|of| self.tree.element(of).said_type() == Some("Association"))
    }

    /// `isPart`: an attribute that is a part of its box: composite, of no association, in a box
    /// that has parts.
    fn is_part(&self, node: Node, around: Option<Node>) -> bool {
        let tree = self.tree;
        let owner = around.and_then(|around| self.metaclass_of.get(&around));
        tree.attr(node, "aggregation") == Some("composite")
            && owner.is_some_and(|owner| {
                matches!(
                    *owner,
                    "Class" | "Component" | "Node" | "ExecutionEnvironment"
                )
            })
            && tree.reference(node, "association").is_none()
    }

    fn make_box(
        &mut self,
        node: Node,
        of_type: &str,
        metaclass: &'static str,
        around: Option<Node>,
        call: Option<Call>,
    ) {
        let tree = self.tree;
        let id = self.new_id(node, &format!("{of_type}{}", self.order.len() + 1));
        let is_port = metaclass == "Port";
        // A vertex in a state's region stands in that state, in its region.
        let region = tree.parent(node).filter(|region| {
            STATE_VERTICES.contains(&metaclass)
                && around.is_some()
                && tree.type_of(*region) == Some("Region")
                && tree.parent(*region) == around
        });
        let stereotypes = self.elements.stereotypes_of(tree.id(node).unwrap_or(""));
        let junction = of_type == "Pseudostate" && tree.attr(node, "kind") == Some("junction");
        if junction {
            self.notes.add(tree, "junction", "read as a choice");
        }
        let in_box = around.and_then(|around| self.box_id(around));
        let (inside, attached_to) = if is_port {
            (None, in_box)
        } else {
            (in_box, None)
        };
        let made = Fields::default()
            .set("id", id)
            .set("kind", "box")
            .set("name", tree.said(tree.name(node).unwrap_or("")))
            .maybe("description", self.describe(node))
            .maybe("inside", inside)
            .maybe(
                "region",
                tree.put(region.and_then(|region| tree.name(region))),
            )
            .maybe("attachedTo", attached_to);
        let at = self.push(fields(made));
        self.later.push(Later::Uml {
            node,
            at,
            metaclass,
            junction,
            interaction: call.map(|call| call.interaction),
            stereotypes,
        });
        self.box_of.insert(node, at);
        self.metaclass_of.insert(node, metaclass);
    }

    /// A constraint of a relationship: a constraint on it, its body an invariant of its name.
    fn constraint_of_relationship(&mut self, node: Node) -> bool {
        let tree = self.tree;
        let Some(relationship) = self.constrained_relationship(node) else {
            return false;
        };
        if !self.is_ocl(node) {
            return false;
        }
        let is_read = is_read_as_ocl(self.body_of(node));
        let specification = self.ocl_of(node, "inv", is_read);
        let id = self.new_id(node, &format!("constraint{}", self.order.len() + 1));
        let name = tree.name(node).map(|name| tree.said(name));
        let made = Fields::default()
            .set("id", id.as_str())
            .set("kind", "box")
            .set("name", name.unwrap_or_else(|| name_of(&specification)))
            .set("shape", "stickyNote")
            .set(
                "uml",
                json!({ "metaclass": "Constraint", "specification": specification }),
            );
        self.push(fields(made));
        let on = self.on_relationships.entry(relationship).or_default();
        on.push(id.into());
        true
    }

    fn comment(&mut self, node: Node, around: Option<Node>) {
        let tree = self.tree;
        if self.is_shown(node) {
            // A note there, stuck on the first box it annotates, else in the box around it.
            let id = self.new_id(node, &format!("comment{}", self.order.len() + 1));
            let said = tree.value_text(Some(node)).unwrap_or("");
            let made = Fields::default()
                .set("id", id)
                .set("kind", "box")
                .set("name", tree.said(said))
                .set("shape", "stickyNote")
                .maybe("inside", around.and_then(|around| self.box_id(around)));
            let at = self.push(fields(made));
            self.later.push(Later::Note { node, at });
            self.box_of.insert(node, at);
            return;
        }
        let owner = tree
            .parent(node)
            .filter(|owner| tree.local(node) == "ownedComment" && self.box_of.contains_key(owner));
        if owner.is_some_and(|owner| self.described_by(owner) == Some(node)) {
            return;
        }
        let how = if owner.is_some() {
            "skipped: a box keeps one comment, as its description"
        } else {
            "skipped: on no diagram and of no box"
        };
        self.notes.add(tree, "comment", how);
    }

    /// A constraint of a box: in OCL a constraint stuck on it, its body an invariant of its name
    /// unless it says its clauses itself; in any other language a note. A rule of an operation is
    /// its precondition, postcondition or body, of that operation in the class around it.
    fn constraint_of_box(&mut self, node: Node, around: Node, owner: Node) -> bool {
        let tree = self.tree;
        looked_up(tree.type_of(owner));
        if relationship_metaclass(tree.type_of(owner).unwrap_or("")).is_some() {
            return false;
        }
        let Some(on) = self.box_of.get(&around).copied() else {
            return false;
        };
        let body = self.body_of(node);
        let name = tree.name(node);
        let id = self.new_id(node, &format!("constraint{}", self.order.len() + 1));
        let on = &self.boxes[on];
        let (stuck_on, inside) = (on.get("id").cloned(), on.get("inside").cloned());
        let made = Fields::default().set("id", id).set("kind", "box");
        if self.is_ocl(node) {
            let of_operation = tree.type_of(owner) == Some("Operation");
            let is = |role| {
                let id = tree.id(node).unwrap_or("");
                tree.referred(owner, role).contains(id)
            };
            let kind = if !of_operation {
                "inv"
            } else if is("postcondition") {
                "post"
            } else if is("bodyCondition") {
                "body"
            } else {
                "pre"
            };
            let is_read = is_read_as_ocl(body);
            let mut specification = self.ocl_of(node, kind, is_read);
            if of_operation && !is_read {
                let classifier = text(on, "name").unwrap_or("");
                let context = operation_context(classifier, &operation(owner, tree));
                specification = format!("{}\n{specification}", tree.said(&context));
            }
            let name = name.map(|name| tree.said(name));
            let made = made
                .set("name", name.unwrap_or_else(|| name_of(&specification)))
                .set("shape", "stickyNote")
                .maybe("attachedTo", stuck_on)
                .maybe("inside", inside)
                .set(
                    "uml",
                    json!({ "metaclass": "Constraint", "specification": specification }),
                );
            self.push(fields(made));
            return true;
        }
        let body = tree.said(body);
        let said = match name.filter(|name| !name.is_empty()) {
            Some(name) => format!("{name}: {{{body}}}"),
            None => format!("{{{body}}}"),
        };
        let made = made
            .set("name", said)
            .set("shape", "stickyNote")
            .maybe("attachedTo", stuck_on)
            .maybe("inside", inside);
        self.push(fields(made));
        let language = self.language_of(node).unwrap_or("undefined");
        let how = format!("read as a note: not OCL but {language}");
        self.notes.add(tree, "constraint", &how);
        true
    }

    /// The UML data of a box as Drillgram keeps it.
    fn tidied(
        &self,
        node: Node,
        metaclass: &str,
        stereotypes: Stereotypes,
        more: impl FnOnce(Fields) -> Fields,
    ) -> Option<Value> {
        let is_box = |at: Node| self.box_of.contains_key(&at);
        let uml = uml_of(node, metaclass, self.tree, &is_box, Kept::NONE);
        let uml = more(uml)
            .set("stereotypes", stereotypes.names)
            .set("taggedValues", stereotypes.tagged);
        tidy_uml_element(Some(&uml.done()))
    }

    fn fill(&mut self, later: Later) {
        let tree = self.tree;
        if given_up().is_some() {
            return;
        }
        match later {
            Later::Uml {
                node,
                at,
                metaclass,
                junction,
                interaction,
                mut stereotypes,
            } => {
                if tree.type_of(node) == Some("Device") {
                    stereotypes.names.insert(0, "device".into());
                }
                let uml = self.tidied(node, metaclass, stereotypes, |uml| {
                    uml.maybe("kind", junction.then_some("choice"))
                        .maybe("interaction", interaction)
                });
                if let Some(uml) = uml {
                    self.boxes[at].insert("uml".into(), uml);
                }
            }
            Later::Note { node, at } => {
                let annotated = tree.refs(node, "annotatedElement");
                let mut boxes = annotated
                    .filter_map(|id| tree.by_id(Some(id)))
                    .filter_map(|one| self.box_of.get(&one).copied());
                let Some(on) = boxes.next() else {
                    return;
                };
                let (id, inside) = (
                    self.boxes[on].get("id").cloned().unwrap_or_default(),
                    self.boxes[on].get("inside").cloned(),
                );
                let note = &mut self.boxes[at];
                note.insert("attachedTo".into(), id);
                match inside {
                    Some(inside) => {
                        note.insert("inside".into(), inside);
                    }
                    None => {
                        note.shift_remove("inside");
                    }
                }
            }
        }
    }

    fn metaclass_at(&self, at: usize) -> Option<&str> {
        self.boxes[at].get("uml")?.get("metaclass")?.as_str()
    }

    /// A package around all is unwrapped: its parts stand on the diagram itself.
    fn unwrap(&mut self) {
        while self.order.len() >= 2 {
            let is_top = |at: &usize| {
                let one = &self.boxes[*at];
                !one.contains_key("inside") && text(one, "shape") != Some("stickyNote")
            };
            let mut top = self.order.iter().copied().filter(is_top);
            let (Some(only), None) = (top.next(), top.next()) else {
                return;
            };
            if self.metaclass_at(only) != Some("Package") {
                return;
            }
            let unwrapped = self.boxes[only].get("id").cloned();
            self.order.retain(|at| *at != only);
            for at in &self.order {
                if self.boxes[*at].get("inside") == unwrapped.as_ref() {
                    self.boxes[*at].shift_remove("inside");
                }
            }
            self.box_of.retain(|_, at| *at != only);
        }
    }

    /// `endBox`: the box an id of the file refers to; a pin is its action's.
    fn end_box(&self, id: Option<&str>) -> Option<usize> {
        let tree = self.tree;
        if let Some(found) = self.box_by_id.get(id?) {
            return Some(*found);
        }
        let pin = tree
            .by_id(id)
            .filter(|at| tree.type_of(*at).is_some_and(|said| said.ends_with("Pin")))?;
        let action = tree.id(tree.parent(pin)?).unwrap_or("");
        self.box_by_id.get(action).copied()
    }

    /// The box a property of an element refers to.
    fn end_at(&self, node: Node, property: &str) -> Option<usize> {
        self.end_box(self.tree.reference(node, property))
    }

    /// The box the first of two properties that refers to something does.
    fn either(&self, node: Node, property: &str, other: &str) -> Option<usize> {
        let tree = self.tree;
        let id = tree.reference(node, property);
        self.end_box(id.or_else(|| tree.reference(node, other)))
    }

    fn owner_of(&self, node: Node) -> Option<usize> {
        self.end_box(self.tree.id(self.tree.parent(node)?))
    }

    /// `connectorEnd`: a connector's end at a port reached through a part is the part's port, a box
    /// stuck on the part, made once for each part and port; the type's port stays on the type.
    fn connector_end(&mut self, end: Node) -> Option<usize> {
        let tree = self.tree;
        let role = tree.reference(end, "role");
        let Some(through) = tree.reference(end, "partWithPort") else {
            return self.end_box(role);
        };
        let part = *self.box_by_id.get(through)?;
        let port = tree
            .by_id(role)
            .filter(|port| tree.type_of(*port) == Some("Port"))?;
        let role = role.unwrap_or("undefined");
        let key = format!("{through} {role}");
        if let Some(made) = self.ports_of_parts.get(&key) {
            return Some(*made);
        }
        let stereotypes = self.elements.stereotypes_of(tree.id(port).unwrap_or(""));
        let uml = self.tidied(port, "Port", stereotypes, |uml| uml);
        let id = self.ids.borrow_mut().of(&format!("{through}.{role}"));
        let made = Fields::default()
            .set("id", tree.said(&id))
            .set("kind", "box")
            .set("name", tree.said(tree.name(port).unwrap_or("")))
            .maybe("description", self.describe(port))
            .maybe("attachedTo", self.boxes[part].get("id").cloned())
            .maybe("uml", uml);
        let at = self.push(fields(made));
        self.ports_of_parts.insert(key, at);
        Some(at)
    }

    /// `metaclassBox`: a metaclass a profile read as the model extends: a box in the profile, made once.
    fn metaclass_box(&mut self, name: &str) -> Option<usize> {
        if let Some(made) = self.metaclass_boxes.get(name) {
            return Some(*made);
        }
        let Some(inside) = self.box_id(self.tree.model) else {
            // The reference asks for the id of nothing.
            give_up("a metaclass of a profile that is no box");
            return None;
        };
        let id = self.ids.borrow_mut().fresh(&format!("metaclass.{name}"));
        let made = Fields::default()
            .set("id", id)
            .set("kind", "box")
            .set("name", self.tree.said(name))
            .set("inside", inside)
            .set("uml", json!({ "metaclass": "Metaclass" }));
        let at = self.push(fields(made));
        self.metaclass_boxes.insert(name.to_owned(), at);
        Some(at)
    }

    /// The two ends of a relationship; none when it is no line, and counted already where it is.
    fn ends_of(&mut self, node: Node, of_type: &str) -> Option<[Option<usize>; 2]> {
        let tree = self.tree;
        let first_two = |mut ends: Vec<Option<usize>>| {
            ends.resize(2, None);
            [ends[0], ends[1]]
        };
        Some(match of_type {
            "Association" | "CommunicationPath" => {
                let ends = member_ends(node, tree);
                if ends.len() > 2 {
                    self.notes
                        .add(tree, "association", "skipped: of more than two ends");
                    return None;
                }
                first_two(ends.iter().map(|end| self.end_at(*end, "type")).collect())
            }
            "Generalization" => [self.owner_of(node), self.end_at(node, "general")],
            "InterfaceRealization" => [
                self.owner_of(node).or_else(|| self.end_at(node, "client")),
                self.either(node, "contract", "supplier"),
            ],
            "Include" => [self.owner_of(node), self.end_at(node, "addition")],
            "Extend" => [self.owner_of(node), self.end_at(node, "extendedCase")],
            "Transition" | "ControlFlow" | "ObjectFlow" => {
                [self.end_at(node, "source"), self.end_at(node, "target")]
            }
            "Connector" => {
                let ends: Vec<Node> = tree.children(node, "end").collect();
                first_two(
                    ends.into_iter()
                        .map(|end| self.connector_end(end))
                        .collect(),
                )
            }
            "Manifestation" => [
                self.owner_of(node).or_else(|| self.end_at(node, "client")),
                self.either(node, "utilizedElement", "supplier"),
            ],
            "Deployment" => [
                self.either(node, "deployedArtifact", "supplier"),
                self.owner_of(node).or_else(|| self.end_at(node, "client")),
            ],
            "PackageImport" => {
                let ends = [self.owner_of(node), self.end_at(node, "importedPackage")];
                if ends.contains(&None) {
                    return None;
                }
                ends
            }
            "PackageMerge" => [self.owner_of(node), self.end_at(node, "mergedPackage")],
            "Extension" => {
                // A profile's in a model is read where its stereotypes are applied; one in no
                // profile is counted.
                if !self.is_profile {
                    let mut around =
                        std::iter::successors(tree.parent(node), |at| tree.parent(*at));
                    if !around.any(|at| tree.type_of(at) == Some("Profile")) {
                        self.notes.add(tree, of_type, "skipped: not supported");
                    }
                    return None;
                }
                // From the stereotype that owns the end `base_<Metaclass>` to the metaclass it is typed by.
                let ends = member_ends(node, tree);
                let base = ends.into_iter().find(|end| tree.parent(*end) != Some(node));
                let metaclass = base.and_then(|base| {
                    let name = || {
                        let name = tree.name(base)?;
                        Some(name.strip_prefix("base_").unwrap_or(name))
                    };
                    tree.referred_name(base, "type").or_else(name)
                });
                let from = base.and_then(|base| self.owner_of(base));
                let metaclass = metaclass.filter(|name| !name.is_empty());
                [from, metaclass.and_then(|name| self.metaclass_box(name))]
            }
            "InstanceSpecification" => {
                let slots = tree.children(node, "slot").map(|slot| {
                    let value = tree.child(slot, "value").unwrap_or(slot);
                    self.end_at(value, "instance")
                });
                first_two(slots.take(2).collect())
            }
            _ => [
                self.owner_of(node).or_else(|| self.end_at(node, "client")),
                self.end_at(node, "supplier"),
            ],
        })
    }

    /// The relationships between two boxes, and the element of each.
    fn relationships(&mut self) -> (Vec<Map<String, Value>>, Vec<Node>) {
        let tree = self.tree;
        let (mut relationships, mut line_of) = (Vec::new(), Vec::new());
        for node in tree.walk(tree.model) {
            let Some(of_type) = tree.type_of(node) else {
                continue;
            };
            looked_up(Some(of_type));
            let metaclass = if of_type == "InstanceSpecification" && self.is_link(node) {
                Some("Link")
            } else {
                relationship_metaclass(of_type)
            };
            let Some(metaclass) = metaclass else {
                continue;
            };
            if given_up().is_some() {
                break;
            }
            let Some([from, to]) = self.ends_of(node, of_type) else {
                continue;
            };
            // Enterprise Architect draws a provided or required interface of a component as a
            // realization or a usage of it.
            let is_interface = || {
                let interface = tree.target(node, "supplier")?;
                let owner = tree.parent(interface)?;
                let listed = matches!(tree.local(interface), "provided" | "required");
                (listed && self.box_of.contains_key(&owner)).then_some(())
            };
            if to.is_none() && is_interface().is_some() {
                continue;
            }
            let (Some(from), Some(to)) = (from, to) else {
                self.notes
                    .add(tree, of_type, "skipped: an end is no element read");
                continue;
            };
            let uml = self.elements.connection_of(node, metaclass, false);
            let constraints = tree.id(node).and_then(|id| self.on_relationships.get(id));
            tree.grow(constraints.map_or(0, |all| all.len() * ENTRY));
            let label = tree.name(node).filter(|_| !NAMELESS.contains(&of_type));
            let id = |at: usize| self.boxes[at].get("id").cloned();
            let relationship = Fields::default()
                .maybe("from", id(from))
                .maybe("to", id(to))
                .maybe("label", tree.put(label))
                .maybe("uml", tidy_uml_connection(Some(&uml)))
                .maybe("constraints", constraints.cloned());
            relationships.push(fields(relationship));
            line_of.push(node);
        }
        (relationships, line_of)
    }

    /// The looks of the file's diagrams (EA's colours): a box's fill and a line's colour, the nearest
    /// of ours; what Drillgram has no place for is counted.
    fn draw_as_in_file(&mut self, lines: &mut [Map<String, Value>], line_of: &[Node]) {
        const WIDTH: (&str, &str) = ("line width", "left out: Drillgram draws every line as wide");
        let tree = self.tree;
        let is_wide = |width: Option<f64>| width.is_some_and(|width| width > 1.0);
        for (node, at) in &self.box_of {
            let Some(look) = tree.id(*node).and_then(|id| self.looks.boxes.get(id)) else {
                continue;
            };
            if let Some(fill) = look.fill.as_deref().and_then(nearest_fill_colour) {
                self.boxes[*at].insert("fill".into(), fill.into());
            }
            if look.border {
                let how = "left out: a box has no colour of its own for its border in Drillgram";
                self.notes.add(tree, "border colour", how);
            }
            if look.text {
                let how = "left out: a box has no colour of its own for its text in Drillgram";
                self.notes.add(tree, "text colour", how);
            }
            if is_wide(look.width) {
                self.notes.add(tree, WIDTH.0, WIDTH.1);
            }
        }
        for (line, node) in lines.iter_mut().zip(line_of) {
            let Some(look) = tree.id(*node).and_then(|id| self.looks.lines.get(id)) else {
                continue;
            };
            if let Some(colour) = look.colour.as_deref().and_then(nearest_line_colour) {
                line.insert("colour".into(), colour.into());
            }
            if is_wide(look.width) {
                self.notes.add(tree, WIDTH.0, WIDTH.1);
            }
        }
        self.notes.add_all(
            tree,
            self.looks.fonts,
            "font",
            "of a UML style left out: Drillgram draws every text in its own font",
        );
    }

    /// The partitions and interruptible regions of activities: frames.
    fn frames(&mut self) -> Vec<Value> {
        let tree = self.tree;
        let known: HashSet<usize> = self.order.iter().copied().collect();
        let mut frames = Vec::new();
        for node in tree.walk(tree.model) {
            let style = match tree.type_of(node) {
                Some("ActivityPartition") => "umlPartition",
                Some("InterruptibleActivityRegion") => "umlInterruptibleRegion",
                _ => continue,
            };
            tree.grow(ENTRY);
            let id_of = |id: &str| tree.said(&self.ids.borrow_mut().of(id));
            let around = tree
                .parent(node)
                .filter(|at| tree.type_of(*at) == Some("ActivityPartition"));
            let parent = around.map(|at| id_of(tree.id(at).unwrap_or("")));
            let members: Vec<Value> = tree
                .refs(node, "node")
                .filter_map(|id| self.end_box(Some(id)))
                .filter(|at| known.contains(at))
                .filter_map(|at| tree.put(text(&self.boxes[at], "id")))
                .collect();
            let id = match tree.id(node) {
                Some(id) => id_of(id),
                None => id_of(&format!("frame{}", frames.len() + 1)),
            };
            let frame = Fields::default()
                .set("id", id)
                .set("name", tree.said(tree.name(node).unwrap_or("")))
                .set("style", style)
                .maybe("parent", parent)
                .set("members", members);
            frames.push(frame.done());
        }
        frames
    }

    /// `notationOf`: the notation the boxes ask for: a state machine's or an activity's when they
    /// are all of one, else a class diagram's.
    fn notation(&self) -> Option<&'static str> {
        let uml: Vec<&str> = self
            .order
            .iter()
            .filter_map(|at| self.metaclass_at(*at))
            .collect();
        let all = |lists: &[&[&str]]| {
            uml.iter()
                .all(|one| lists.iter().any(|list| list.contains(one)))
        };
        if uml.is_empty() {
            return None;
        }
        Some(if all(&[STATE_VERTICES]) {
            "umlState"
        } else if all(&[UML_ACTIVITY_NODES]) {
            "umlActivity"
        } else if all(&[UML_ACTIVITY_NODES, UML_INTERACTION_NODES]) {
            // An activity whose nodes call interactions is an interaction overview.
            "umlInteractionOverview"
        } else {
            "umlClass"
        })
    }

    fn finish(
        mut self,
        layout: &Layout,
        relationships: Vec<Map<String, Value>>,
        frames: Vec<Value>,
    ) -> Result<Xmi, Stop> {
        let tree = self.tree;
        // Those on the diagram, and those inside another box.
        let (mut places, mut inside) = (Map::new(), Map::new());
        for (id, place) in &layout.places {
            let Some(found) = self.box_by_id.get(id).map(|at| &self.boxes[*at]) else {
                continue;
            };
            // A key an object of JavaScript's does not take.
            let Some(id) = text(found, "id").filter(|id| *id != "__proto__") else {
                continue;
            };
            let among = if found.contains_key("inside") {
                &mut inside
            } else {
                &mut places
            };
            among.insert(id.to_owned(), place.value());
        }
        // The interactions the nodes of an overview call, whole.
        let mut referred = Whole::default();
        let gates = Gates::of(tree);
        for called in std::mem::take(&mut self.called) {
            let read = interaction::read(called, &gates, From::Other(&self.ids));
            gate_notes(&mut self.notes, tree, &read);
            let id = self.ids.borrow_mut().of(tree.id(called).unwrap_or(""));
            referred.add(id, called, tree, read);
        }
        let notation = self.notation();
        let (count, lines) = (self.order.len(), relationships.len());
        let elements: Vec<Value> = self
            .order
            .iter()
            .map(|at| Value::Object(std::mem::take(&mut self.boxes[*at])))
            .collect();
        let relationships: Vec<Value> = relationships.into_iter().map(Value::Object).collect();
        let diagram = Fields::default()
            .set("level", "context")
            .maybe("title", tree.put(tree.name(tree.model)))
            .maybe("notation", notation)
            .set("elements", elements)
            .set("relationships", relationships)
            .maybe("frames", some(frames))
            .maybe("referred", referred.some())
            .done();
        validated(&diagram)?;
        let laid_out = !places.is_empty() || !inside.is_empty();
        Ok(Xmi {
            diagram,
            places,
            inside,
            report: Report {
                flavour: flavour_of(tree),
                elements: count,
                relationships: lines,
                messages: None,
                layout: if laid_out { layout.kind } else { "none" },
                notes: self.notes,
            },
        })
    }
}
