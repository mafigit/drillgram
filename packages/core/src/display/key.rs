//! The key of a picture (J92), as drawing.ts draws it after canvas/CanvasKey.vue: the entries of
//! `keyList` (export/key.ts), each with its sign drawn as it looks, its words and what it means.

use serde_json::Value;

use crate::js::value_string;
use crate::scene::Scene;
use crate::scene::frames::kind_label;
use crate::scene::geometry::js_max;
use crate::scene::shapes::{Look, box_shape};
use crate::text::roles::Role;

use super::cards::kind_icon;
use super::lines::{LIFTED_DASHES, line_dashes};
use super::parts::CROSSING;
use super::signs::{
    activity_key_parts, interaction_node_key_parts, structure_key_parts, sysml_key_parts, truthy,
};
use super::{Drawing, Item, LIFELINE_DASHES, MUTED, Paint, n, text, token};

/// An entry's sign (`KeySign`).
#[derive(Clone, Debug)]
pub(crate) enum KeySign {
    Kind(String),
    External,
    Linked,
    Decisions,
    Enclosing,
    Group,
    GroupStyle(Value),
    GroupColour {
        style: bool,
        dashed: bool,
        colour: String,
    },
    Line {
        colour: Option<String>,
        line: Option<String>,
        lifted: bool,
        open: bool,
    },
    UmlClass,
    UmlAbstract,
    UmlRelationship(String),
    UmlActivityNode(String),
    UmlFlow(String),
    UmlGuard,
    UmlInterrupting,
    UmlInteractionNode(String),
    UmlStructure(String),
    Fill(String),
    Icon(String),
    Shape(String),
    Note,
    Instances(String),
    Perspective,
    Badge(String),
    Untagged,
    Lifeline,
    Message(String),
    Activation,
    Event,
    Fragment,
    Timing(&'static str),
    Sysml(String),
}

/// An entry of the key (`KeyEntry`): its id, its words, its sign.
#[derive(Clone, Debug)]
pub(crate) struct KeyEntry {
    pub id: String,
    pub words: String,
    pub sign: KeySign,
}

fn entry(id: impl Into<String>, words: impl Into<String>, sign: KeySign) -> KeyEntry {
    KeyEntry {
        id: id.into(),
        words: words.into(),
        sign,
    }
}

/// `slug`: lower case, a dash for each run of anything but letters and digits, none at the ends.
fn slug(said: &str) -> String {
    let mut out = String::new();
    let mut run = false;
    for c in said.to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            run = false;
            out.push(c);
        } else if !run {
            run = true;
            out.push('-');
        }
    }
    // `.replace(/^-|-$/g, '')`.
    if out.starts_with('-') {
        out.remove(0);
    }
    if out.ends_with('-') {
        out.pop();
    }
    out
}

/// `text.replace(/([a-z])([A-Z])/g, '$1-$2')`: a dash between a small letter and a capital.
fn dashed_words(said: &str) -> String {
    let mut out = String::new();
    let mut before: Option<char> = None;
    for c in said.chars() {
        if before.is_some_and(|b| b.is_ascii_lowercase()) && c.is_ascii_uppercase() {
            out.push('-');
        }
        out.push(c);
        before = Some(c);
    }
    out
}

/// `KIND_LABEL[kind]`, as a template writes it.
fn kind_words(kind: &str) -> String {
    kind_label(kind).unwrap_or("undefined").to_string()
}

/// `SHAPE_ABOUT[shape].label`.
fn shape_label(shape: &str) -> Option<&'static str> {
    Some(match shape {
        "cylinder" => "Database",
        "queue" => "Queue",
        "document" => "Document",
        "hexagon" => "Hexagon",
        "diamond" => "Decision",
        "circle" => "Circle",
        "stadium" => "Pill",
        "parallelogram" => "Input or output",
        "cloud" => "Cloud",
        "subroutine" => "Subroutine",
        "page" => "Page",
        "folder" => "Folder",
        "step" => "Step",
        "callout" => "Callout",
        "storedData" => "Stored data",
        "text" => "Text",
        "leanLeft" => "Output or input",
        "trapezoid" => "Trapezoid",
        "invTrapezoid" => "Manual operation",
        "odd" => "Flag",
        "doubleCircle" => "Double circle",
        "card" => "Card",
        "delay" => "Delay",
        "disk" => "Disk",
        "display" => "Display",
        "divided" => "Divided process",
        "triangle" => "Triangle",
        "flippedTriangle" => "Flipped triangle",
        "internalStorage" => "Internal storage",
        "linedDocument" => "Lined document",
        "linedProcess" => "Lined process",
        "loopLimit" => "Loop limit",
        "manualInput" => "Manual input",
        "documents" => "Documents",
        "processes" => "Processes",
        "paperTape" => "Paper tape",
        "taggedDocument" => "Tagged document",
        "taggedProcess" => "Tagged process",
        "brace" => "Comment",
        "braceRight" => "Comment, brace right",
        "braces" => "Comment, two braces",
        "bang" => "Bang",
        "browser" => "Browser",
        "bucket" => "Bucket",
        "console" => "Console",
        "dataStore" => "Data store",
        "star" => "Star",
        "pentagon" => "Pentagon",
        "octagon" => "Octagon",
        "cross" => "Cross",
        "arrowRight" => "Arrow right",
        "arrowLeft" => "Arrow left",
        "arrowBoth" => "Arrow both ways",
        "tag" => "Tag",
        "circlePlus" => "Or",
        "circleCross" => "Summing junction",
        "filledCircle" => "Junction",
        "offPage" => "Off-page link",
        "hourglass" => "Collate",
        "bolt" => "Lightning bolt",
        "magneticTape" => "Magnetic tape",
        "bracket" => "Comment, bracket",
        "speechBubble" => "Speech bubble",
        "table" => "Table",
        "stickyNote" => "Sticky note",
        "router" => "Router",
        "switch" => "Switch",
        "firewall" => "Firewall",
        "server" => "Server",
        "loadBalancer" => "Load balancer",
        "networkStorage" => "Network storage",
        "accessPoint" => "Wi-Fi access point",
        "antenna" => "Antenna",
        "workstation" => "Workstation",
        "laptop" => "Laptop",
        "mobile" => "Mobile device",
        "printer" => "Printer",
        "icon" => "Icon",
        "finalState" => "Final state",
        "bar" => "Fork or join",
        "shallowHistory" => "Shallow history",
        "deepHistory" => "Deep history",
        "entryPoint" => "Entry point",
        "exitPoint" => "Exit point",
        "terminate" => "Terminate",
        "cube" => "Node",
        "device" => "Device",
        "layer3Switch" => "Layer 3 switch",

        _ => return None,
    })
}

/// `vertexShape` of a pseudostate the key names, or a final state.
fn vertex_shape(vertex: &str) -> Option<&'static str> {
    Some(match vertex {
        "final" => "finalState",
        "initial" => "filledCircle",
        "choice" => "diamond",
        "fork" | "join" => "bar",
        "shallowHistory" => "shallowHistory",
        "deepHistory" => "deepHistory",
        "entryPoint" => "entryPoint",
        "exitPoint" => "exitPoint",
        "terminate" => "terminate",
        _ => return None,
    })
}

/// `VERTEX_WORDS`.
fn vertex_words(vertex: &str) -> &'static str {
    match vertex {
        "initial" => "Initial state",
        "final" => "Final state",
        "choice" => "Choice",
        "fork" => "Fork",
        "join" => "Join",
        "shallowHistory" => "Shallow history",
        "deepHistory" => "Deep history",
        "entryPoint" => "Entry point",
        "exitPoint" => "Exit point",
        "terminate" => "Terminate",
        _ => "undefined",
    }
}

/// `ELEMENT_KEY`: an element of the deployment, package and object diagrams (J110).
fn element_key(element: &str) -> Option<KeyEntry> {
    Some(match element {
        "Node" => entry("uml:node", "Node: a 3D box", KeySign::Shape("cube".into())),
        "ExecutionEnvironment" => entry(
            "uml:execution-environment",
            "Execution environment: «executionEnvironment»",
            KeySign::Shape("cube".into()),
        ),
        "Artifact" => entry("uml:artifact", "Artifact: «artifact»", KeySign::UmlClass),
        "Package" => entry(
            "uml:package",
            "Package: a folder",
            KeySign::Shape("folder".into()),
        ),
        "InstanceSpecification" => entry(
            "uml:object",
            "Object: name : Class, its slots",
            KeySign::UmlClass,
        ),
        _ => return None,
    })
}

/// `RELATIONSHIP_KEY`: a kind of relationship whose name alone does not say it.
fn relationship_key(kind: &str) -> Option<(&'static str, &'static str)> {
    Some(match kind {
        "Manifestation" => ("uml:manifestation", "Manifestation: «manifest»"),
        "Deployment" => ("uml:deployment", "Deployment: «deploy»"),
        "CommunicationPath" => ("uml:communication-path", "Communication path"),
        "Import" => ("uml:import", "Package import: «import»"),
        "Access" => ("uml:access", "Package access: «access»"),
        "Merge" => ("uml:merge", "Package merge: «merge»"),
        "Link" => ("uml:link", "Link: of an association"),
        "Extension" => (
            "uml:extension",
            "Extension: a stereotype extends a metaclass",
        ),
        "ProfileApplication" => ("uml:profileapplication", "Profile application «apply»"),
        _ => return None,
    })
}

/// `SYSML_RELATIONSHIP_WORDS`.
fn sysml_relationship_words(kind: &str) -> &'static str {
    match kind {
        "Specialization" => "Specialization :>",
        "FeatureTyping" => "Feature typing :",
        "Subsetting" => "Subsetting :>",
        "Redefinition" => "Redefinition :>>",
        "Dependency" => "Dependency",
        "FeatureMembership" => "Composite membership: the diamond at the owner",
        "ConnectionUsage" => "Connection: connect a.p to b.q",
        "InterfaceUsage" => "Interface: «interface» between ports",
        "BindingConnectorAsUsage" => "Binding: = , both ends the same",
        "FlowUsage" => "Flow: of Item, the arrow the way it flows",
        "SuccessionFlowUsage" => "Succession flow: dashed, after its source is done",
        "EndFeatureMembership" => {
            "Connection end: from the diamond of an n-ary connection to one of its ends"
        }
        "Satisfy" => "Satisfy «satisfy»: to the requirement it satisfies",
        "Verify" => "Verify «verify»: to the requirement it verifies",
        "Derivation" => "Derivation «derivation»: from the derived requirement to the original",
        "Refinement" => "Refinement «refinement»: to what it refines",
        "Require" => "Require «require»: to the requirement it requires",
        "Assume" => "Assume «assume»: to the requirement it assumes",
        "Succession" => "Succession: first … then …",
        "Transition" => "Transition: trigger [guard] / effect",
        "Include" => "Include «include»: to the use case it includes",
        "AllocationUsage" => "Allocation «allocate»: to what it is allocated to",
        "AllocationDefinition" => {
            "Allocation def «allocation def»: between the definitions of its ends"
        }
        _ => "undefined",
    }
}

/// `SYSML_NODE_KEY` with `SYSML_CONTROL_SIGN`: a SysML control node's entry and UML's sign for it.
fn sysml_node_key(node: &str) -> Option<(&'static str, &'static str, &'static str)> {
    Some(match node {
        "StartNode" => ("sysml:start", "Start: where it starts", "InitialNode"),
        "DoneNode" => (
            "sysml:done",
            "Done: where the action ends",
            "ActivityFinalNode",
        ),
        "ForkNode" => ("sysml:fork-join", "Fork or join", "ForkNode"),
        "JoinNode" => ("sysml:fork-join", "Fork or join", "JoinNode"),
        "DecisionNode" => ("sysml:decide-merge", "Decide or merge", "DecisionNode"),
        "MergeNode" => ("sysml:decide-merge", "Decide or merge", "MergeNode"),
        _ => return None,
    })
}

/// `STRUCTURE_KEY`.
fn structure_key(sign: &str) -> &'static str {
    match sign {
        "component" => "Component: «component» and its icon",
        "part" => "Part: name : Type [multiplicity]",
        "port" => "Port: a square on its box's border",
        "provided" => "Provided interface",
        "required" => "Required interface",
        "assembly" => "Assembly connector: ball and socket",
        "delegation" => "Delegation connector: «delegate»",
        "connector" => "Connector",
        _ => "undefined",
    }
}

/// `ACTIVITY_KEY`.
fn activity_key(node: &str) -> &'static str {
    match node {
        "Action" => "Action",
        "CallBehaviorAction" => "Call behavior action: opens into its activity",
        "ObjectNode" => "Object node",
        "InitialNode" => "Initial node",
        "ActivityFinalNode" => "Activity final node",
        "FlowFinalNode" => "Flow final node",
        "DecisionNode" | "MergeNode" => "Decision or merge node",
        "ForkNode" | "JoinNode" => "Fork or join node",
        _ => "undefined",
    }
}

/// `MESSAGE_KEY`.
fn message_key(kind: &str) -> &'static str {
    match kind {
        "sync" => "Synchronous message: the sender waits",
        "async" => "Asynchronous message",
        "create" => "Create message: makes its lifeline",
        "destroy" => "Destroy message: its lifeline ends",
        _ => "undefined",
    }
}

/// `LINE_STYLE_LABEL`.
fn line_style_label(line: &str) -> &'static str {
    match line {
        "dashed" => "Relationship, dashed",
        "dotted" => "Relationship, dotted",
        _ => "undefined",
    }
}

fn flag(value: Option<&Value>, key: &str) -> bool {
    truthy(value.and_then(|v| v.get(key)))
}

fn strings(value: Option<&Value>, key: &str) -> Vec<String> {
    value
        .and_then(|v| v.get(key))
        .and_then(Value::as_array)
        .map(|items| items.iter().map(value_string).collect())
        .unwrap_or_default()
}

fn field(value: &Value, key: &str) -> String {
    value
        .get(key)
        .map_or_else(|| "undefined".into(), value_string)
}

/// `styleId`.
fn style_id(style: &Value) -> String {
    format!(
        "{}:{}",
        slug(&field(style, "cloud")),
        slug(&field(style, "label"))
    )
}

/// `keyList`: the entries of a diagram's key, in their order.
pub(crate) fn key_list(key: &Value) -> Vec<KeyEntry> {
    let k = Some(key);
    let mut entries: Vec<KeyEntry> = strings(k, "kinds")
        .into_iter()
        .map(|kind| {
            entry(
                format!("kind:{kind}"),
                kind_words(&kind),
                KeySign::Kind(kind),
            )
        })
        .collect();
    for pair in key
        .get("shapes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let (kind, shape) = (field(pair, "kind"), field(pair, "shape"));
        if matches!(shape.as_str(), "icon" | "stickyNote" | "text") {
            continue;
        }
        let label = shape_label(&shape).unwrap_or("undefined");
        entries.push(entry(
            format!("shape:{kind}:{shape}"),
            format!("{}, {label} shape", kind_words(&kind)),
            KeySign::Shape(shape),
        ));
    }
    for icon in key
        .get("icons")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let name = field(icon, "name");
        entries.push(entry(
            format!("icon:{name}"),
            field(icon, "title"),
            KeySign::Icon(name),
        ));
    }
    for colour in strings(k, "fills") {
        entries.push(entry(
            format!("fill:{colour}"),
            format!("Card, {colour}"),
            KeySign::Fill(colour),
        ));
    }
    if let Some(count) = key.get("instances") {
        entries.push(entry(
            "instances",
            "Number of instances",
            KeySign::Instances(value_string(count)),
        ));
    }
    if flag(k, "external") {
        entries.push(entry("external", "External: not ours", KeySign::External));
    }
    if flag(k, "linked") {
        entries.push(entry(
            "linked",
            "From another workspace: changed there",
            KeySign::Linked,
        ));
    }
    if flag(k, "enclosing") {
        let kind = field(key, "enclosing");
        entries.push(entry(
            format!("enclosing:{kind}"),
            format!("{} boundary", kind_words(&kind)),
            KeySign::Enclosing,
        ));
    }
    if flag(k, "decisions") {
        entries.push(entry(
            "decisions",
            "Decisions about the box",
            KeySign::Decisions,
        ));
    }
    if flag(k, "notes") {
        entries.push(entry("note", "Sticky note", KeySign::Note));
    }
    if flag(k, "groups") {
        entries.push(entry("group", "Group", KeySign::Group));
    }
    for style in key
        .get("groupStyles")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        entries.push(entry(
            format!("frame:{}", style_id(style)),
            format!("{} ({})", field(style, "label"), field(style, "cloud")),
            KeySign::GroupStyle(style.clone()),
        ));
    }
    for look in key
        .get("groupColours")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let colour = field(look, "colour");
        let style = look.get("style").filter(|s| truthy(Some(s)));
        entries.push(entry(
            format!(
                "frame-colour:{}:{colour}",
                style.map_or_else(|| "plain".into(), style_id)
            ),
            format!(
                "{}, {colour}",
                style.map_or_else(
                    || "Group".into(),
                    |s| format!("{} ({})", field(s, "label"), field(s, "cloud"))
                )
            ),
            KeySign::GroupColour {
                style: style.is_some(),
                dashed: style.is_some_and(|s| truthy(s.get("dashed"))),
                colour,
            },
        ));
    }
    let line = || KeySign::Line {
        colour: None,
        line: None,
        lifted: false,
        open: false,
    };
    if flag(k, "relationships") {
        entries.push(entry("relationship", "Relationship", line()));
    }
    // UML (J89): a classifier with its compartments, and each kind of relationship as it is drawn.
    let uml = key.get("uml");
    if flag(uml, "classifiers") {
        entries.push(entry(
            "uml:class",
            "Class: attributes, then operations",
            KeySign::UmlClass,
        ));
    }
    if flag(uml, "abstract") {
        entries.push(entry(
            "uml:abstract",
            "Abstract: its name slanted",
            KeySign::UmlAbstract,
        ));
    }
    if flag(uml, "taggedValues") {
        entries.push(entry(
            "uml:tagged-values",
            "Tagged values of its stereotypes: tag = value",
            KeySign::UmlClass,
        ));
    }
    if flag(uml, "constraints") {
        entries.push(entry(
            "uml:constraint",
            "Constraint: {OCL} in a note",
            KeySign::Note,
        ));
    }
    if flag(uml, "actors") {
        entries.push(entry("uml:actor", "Actor", KeySign::Kind("person".into())));
    }
    if flag(uml, "useCases") {
        entries.push(entry(
            "uml:use-case",
            "Use case",
            KeySign::Shape("circle".into()),
        ));
    }
    if flag(uml, "states") {
        entries.push(entry("uml:state", "State", KeySign::Kind("box".into())));
    }
    for vertex in strings(uml, "pseudostates") {
        let shape = vertex_shape(&vertex).unwrap_or("undefined");
        entries.push(entry(
            format!("uml:pseudostate:{}", slug(&vertex)),
            vertex_words(&vertex),
            KeySign::Shape(shape.into()),
        ));
    }
    for element in strings(uml, "elements") {
        entries.extend(element_key(&element));
    }
    for kind in strings(uml, "relationships") {
        let words = if kind == "Association" && flag(uml, "multiplicities") {
            "Association, with a multiplicity at each end".to_string()
        } else if kind == "Transition" {
            "Transition: trigger [guard] / effect".to_string()
        } else {
            kind.clone()
        };
        let (id, words) = match relationship_key(&kind) {
            Some((id, own)) => (id.to_string(), own.to_string()),
            None => (format!("uml:{}", slug(&kind)), words),
        };
        entries.push(entry(id, words, KeySign::UmlRelationship(kind)));
    }
    // SysML v2 (J140): definitions and usages by their corners, packages, ports, each kind of relationship.
    let sysml = key.get("sysml");
    let sysml_look = |look: &str| KeySign::Sysml(look.into());
    if flag(sysml, "definitions") {
        entries.push(entry(
            "sysml:definition",
            "Definition: square corners, a keyword such as «part def»",
            sysml_look("definition"),
        ));
    }
    if flag(sysml, "usages") {
        entries.push(entry(
            "sysml:usage",
            "Usage: rounded corners, name : Type",
            sysml_look("usage"),
        ));
    }
    if flag(sysml, "inherited") {
        entries.push(entry(
            "sysml:inherited",
            "^name: what a part has from its definition, changed there",
            sysml_look("inherited"),
        ));
    }
    if flag(sysml, "abstract") {
        entries.push(entry(
            "sysml:abstract",
            "Abstract: its name slanted",
            KeySign::UmlAbstract,
        ));
    }
    if flag(sysml, "packages") {
        entries.push(entry(
            "sysml:package",
            "Package: a folder",
            KeySign::Shape("folder".into()),
        ));
    }
    if flag(sysml, "actors") {
        entries.push(entry(
            "sysml:actor",
            "Actor: a stick figure in its case",
            sysml_look("actor"),
        ));
    }
    if flag(sysml, "subjects") {
        entries.push(entry(
            "sysml:subject",
            "Subject: the frame around its case",
            sysml_look("subject"),
        ));
    }
    if flag(sysml, "ports") {
        entries.push(entry(
            "sysml:port",
            "Port: a square on its owner's border",
            KeySign::UmlStructure("port".into()),
        ));
    }
    if flag(sysml, "directions") {
        entries.push(entry(
            "sysml:port-direction",
            "Port direction: the arrow in its square, into its owner or out of it",
            sysml_look("direction"),
        ));
    }
    if flag(sysml, "junctions") {
        entries.push(entry(
            "sysml:junction",
            "N-ary connection: a diamond, a line to each of its ends",
            KeySign::UmlActivityNode("DecisionNode".into()),
        ));
    }
    if flag(sysml, "carried") {
        entries.push(entry(
            "sysml:carried",
            "Flow on a connection: its item on the line, a small arrow the way it flows",
            sysml_look("FlowUsage"),
        ));
    }
    for kind in strings(sysml, "relationships") {
        entries.push(entry(
            format!("sysml:{}", slug(&dashed_words(&kind))),
            sysml_relationship_words(&kind),
            KeySign::Sysml(kind),
        ));
    }
    // Behaviour (SysML 6/10): each control node by UML's sign for it, a pin by a port's square, a guard.
    let mut nodes_said: Vec<&str> = Vec::new();
    for node in strings(sysml, "nodes") {
        let (id, words, sign) =
            sysml_node_key(&node).unwrap_or(("undefined", "undefined", "undefined"));
        if nodes_said.contains(&id) {
            continue;
        }
        nodes_said.push(id);
        entries.push(entry(id, words, KeySign::UmlActivityNode(sign.into())));
    }
    let signals = strings(sysml, "signals");
    if signals.iter().any(|s| s == "SendActionUsage") {
        entries.push(entry(
            "sysml:send",
            "Send action: a box pointed at its right",
            KeySign::Shape("tag".into()),
        ));
    }
    if signals.iter().any(|s| s == "AcceptActionUsage") {
        entries.push(entry(
            "sysml:accept",
            "Accept action: a box with a notch at its left",
            KeySign::Shape("odd".into()),
        ));
    }
    if flag(sysml, "pins") {
        entries.push(entry(
            "sysml:pin",
            "Parameter: a pin on its action's border, in left, out right",
            KeySign::UmlStructure("port".into()),
        ));
    }
    if flag(sysml, "guards") {
        entries.push(entry(
            "sysml:guard",
            "Guard, in brackets",
            KeySign::UmlGuard,
        ));
    }
    // A UML activity (J106): each node once, each kind of flow, its guards and interrupting edges.
    let activity = key.get("activity");
    let mut said: Vec<&str> = Vec::new();
    for node in strings(activity, "nodes") {
        let words = activity_key(&node);
        if said.contains(&words) {
            continue;
        }
        said.push(words);
        let id = match node.as_str() {
            "MergeNode" => "Decision-Node".to_string(),
            "JoinNode" => "Fork-Node".to_string(),
            _ => dashed_words(&node),
        };
        entries.push(entry(
            format!("uml:{}", slug(&id)),
            words,
            KeySign::UmlActivityNode(node),
        ));
    }
    for kind in strings(activity, "flows") {
        let words = if kind == "ObjectFlow" {
            "Object flow, dashed"
        } else {
            "Control flow"
        };
        entries.push(entry(
            format!("uml:{}", slug(&dashed_words(&kind))),
            words,
            KeySign::UmlFlow(kind),
        ));
    }
    if flag(activity, "guards") {
        entries.push(entry("uml:guard", "Guard, in brackets", KeySign::UmlGuard));
    }
    if flag(activity, "interrupting") {
        entries.push(entry(
            "uml:interrupting",
            "Interrupting edge",
            KeySign::UmlInterrupting,
        ));
    }
    // An interaction overview (J116): an interaction use and an inline interaction, each by its frame.
    for node in strings(k, "interactionNodes") {
        let (id, words) = match node.as_str() {
            "InteractionUse" => (
                "uml:interaction-use",
                "Interaction use: ref, opens into its sequence diagram",
            ),
            "Interaction" => (
                "uml:inline-interaction",
                "Inline interaction: sd, its messages in its frame",
            ),
            _ => ("undefined", "undefined"),
        };
        entries.push(entry(id, words, KeySign::UmlInteractionNode(node)));
    }
    // A component diagram or a composite structure (J109): each sign once.
    for sign in strings(k, "structure") {
        entries.push(entry(
            format!("uml:{sign}"),
            structure_key(&sign),
            KeySign::UmlStructure(sign),
        ));
    }
    for colour in strings(k, "lineColours") {
        entries.push(entry(
            format!("line-colour:{colour}"),
            format!("Relationship, {colour}"),
            KeySign::Line {
                colour: Some(colour),
                line: None,
                lifted: false,
                open: false,
            },
        ));
    }
    for style in strings(k, "lineStyles") {
        entries.push(entry(
            format!("line:{style}"),
            line_style_label(&style),
            KeySign::Line {
                colour: None,
                line: Some(style),
                lifted: false,
                open: false,
            },
        ));
    }
    if flag(k, "lifted") {
        entries.push(entry(
            "lifted",
            "Relationship of their parts, one level down",
            KeySign::Line {
                colour: None,
                line: None,
                lifted: true,
                open: false,
            },
        ));
    }
    if flag(k, "toFrame") {
        entries.push(entry(
            "to-frame",
            "Relationship of the box, not yet of a part",
            KeySign::Line {
                colour: None,
                line: Some("dashed".into()),
                lifted: false,
                open: true,
            },
        ));
    }
    // A flow (J13): its lines are its steps, each said with its number.
    if flag(k, "steps") {
        entries.push(entry("step", "Step, numbered in order", line()));
    }
    // A flow drawn as a sequence (J97): a reply is dashed, each participant has a lifeline.
    if flag(k, "replies") {
        entries.push(entry(
            "reply",
            "Reply",
            KeySign::Line {
                colour: None,
                line: Some("dashed".into()),
                lifted: false,
                open: false,
            },
        ));
    }
    if flag(k, "lifelines") {
        entries.push(entry("lifeline", "Lifeline", KeySign::Lifeline));
    }
    // A UML sequence diagram (J107): each kind of message, the activations, the combined fragments.
    let interaction = key.get("interaction");
    for kind in strings(interaction, "messages") {
        let sign = if kind == "sync" {
            line()
        } else {
            KeySign::Message(kind.clone())
        };
        entries.push(entry(format!("message:{kind}"), message_key(&kind), sign));
    }
    if flag(interaction, "activations") {
        entries.push(entry(
            "activation",
            "Activation: from a call to its reply",
            KeySign::Activation,
        ));
    }
    if flag(interaction, "fragments") {
        entries.push(entry(
            "fragment",
            "Combined fragment: its operator, a guard per operand",
            KeySign::Fragment,
        ));
    }
    if flag(interaction, "events") {
        entries.push(entry(
            "sysml:event-occurrence",
            "Event occurrence: a dot on its lifeline, where a message starts or ends at it",
            KeySign::Event,
        ));
    }
    // A UML communication diagram (J112): a link, its messages numbered by nesting.
    if flag(k, "communication") {
        entries.push(entry(
            "uml:link",
            "Link: its messages, numbered by nesting (1, 1.1, 2)",
            line(),
        ));
    }
    // A UML timing diagram (J115): its state lines, value lifelines and constraints.
    let timing = key.get("timing");
    for (sign, said, words) in [
        (
            "state",
            "states",
            "State line: the state it is in over time",
        ),
        (
            "value",
            "values",
            "Value lifeline: its value between the crossings",
        ),
        (
            "constraint",
            "constraints",
            "Duration or time constraint: {t..t+3}",
        ),
    ] {
        if flag(timing, said) {
            entries.push(entry(
                format!("uml:timing-{sign}"),
                words,
                KeySign::Timing(sign),
            ));
        }
    }
    // A perspective (J12): its name, each tag's badge, and the cards without one, faded.
    if let Some(perspective) = key.get("perspective").filter(|p| truthy(Some(p))) {
        let name = field(perspective, "group");
        let group = slug(&name);
        entries.push(entry(
            format!("perspective:{group}"),
            format!("Perspective: {name}"),
            KeySign::Perspective,
        ));
        for tag in perspective
            .get("tags")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let tag_name = field(tag, "name");
            entries.push(entry(
                format!("tag:{group}:{}", slug(&tag_name)),
                tag_name,
                KeySign::Badge(field(tag, "colour")),
            ));
        }
        if flag(Some(perspective), "untagged") {
            entries.push(entry(
                format!("untagged:{group}"),
                format!("No tag of {name}"),
                KeySign::Untagged,
            ));
        }
    }
    entries
}

/// `UML_LOOK`: how the key draws a kind of UML relationship (J89): dashed or not, and what stands
/// at its start (a diamond, filled or not) and its end (a triangle, filled or not, or an arrow).
fn uml_look(kind: &str) -> (bool, Option<&'static str>, Option<&'static str>) {
    match kind {
        "Aggregation" => (false, Some("hollow-diamond"), None),
        "Composition" => (false, Some("filled-diamond"), None),
        "Generalization" => (false, None, Some("triangle")),
        "Realization" => (true, None, Some("triangle")),
        "Dependency" | "Include" | "Extend" | "Manifestation" | "Deployment" | "Import"
        | "Access" | "Merge" | "ProfileApplication" => (true, None, Some("arrow")),
        "Transition" => (false, None, Some("arrow")),
        "Extension" => (false, None, Some("filled-triangle")),
        _ => (false, None, None),
    }
}

/// A square sign, 20 px, its corners rounded.
fn square(x: f64, y: f64) -> Item {
    Item::rect(x + 0.5, y + 0.5, 19.0, 19.0).r(6.0)
}

/// A sign's parts as paths, filled with the muted colour (`line`), the canvas's, or not.
fn part_fill(fill: &str) -> Paint {
    match fill {
        "line" => MUTED,
        "canvas" => token("canvas"),
        _ => Paint::None,
    }
}

/// `keySign`: an entry's sign, 20 px wide, its top-left corner at x, y, as the canvas key draws it.
fn key_sign(sign: &KeySign, x: f64, y: f64, drawing: &Drawing) -> Vec<Item> {
    let muted = MUTED;
    match sign {
        KeySign::Kind(kind) => vec![
            Item::rect(x, y, 20.0, 20.0).r(6.0).fill(token("muted")),
            kind_icon(kind, x + 4.0, y + 4.0, 12.0, muted),
        ],
        KeySign::External => vec![square(x, y).fill(token("muted")).stroke(token("border"))],
        // The export draws no badge of decisions (J101), so its key has no entry for one.
        KeySign::Decisions => Vec::new(),
        KeySign::Linked => vec![text(x + 10.0, y + 10.0, "from", 10.0, 400.0, muted).italic(true)],
        KeySign::Enclosing => vec![
            Item::rect(x + 1.0, y + 1.0, 18.0, 18.0)
                .r(6.0)
                .fill(Paint::None)
                .stroke(muted)
                .stroke_opacity(0.55)
                .stroke_width(2.0)
                .dash("4 3"),
        ],
        KeySign::Group => vec![
            square(x, y)
                .fill(token("foreground"))
                .fill_opacity(0.025)
                .stroke(muted)
                .stroke_opacity(0.55)
                .dash("4 3"),
        ],
        KeySign::GroupStyle(style) => {
            let colour = Paint::Colour(field(style, "colour"));
            let mut sign = square(x, y)
                .fill(colour.clone())
                .fill_opacity(if truthy(style.get("tinted")) {
                    0.07
                } else {
                    0.0
                })
                .stroke(colour)
                .stroke_width(1.5);
            if truthy(style.get("dashed")) {
                sign = sign.dash("4 3");
            }
            vec![sign]
        }
        KeySign::GroupColour {
            style,
            dashed,
            colour,
        } => {
            let colour = Paint::Line(colour.clone());
            let mut sign = square(x, y)
                .fill(colour.clone())
                .fill_opacity(0.1)
                .stroke(colour)
                .stroke_width(1.5);
            if !style || *dashed {
                sign = sign.dash("4 3");
            }
            vec![sign]
        }
        KeySign::Line {
            colour,
            line,
            lifted,
            open,
        } => {
            let colour = if *open {
                token("foreground")
            } else {
                match colour {
                    None => muted,
                    Some(colour) => Paint::Line(colour.clone()),
                }
            };
            let dash = if *lifted {
                Some(LIFTED_DASHES)
            } else {
                line.as_deref()
                    .filter(|l| !l.is_empty())
                    .and_then(line_dashes)
            };
            let head = if *open {
                Item::path("M14 1l6 3-6 3")
                    .fill(Paint::None)
                    .stroke(colour.clone())
                    .stroke_width(1.2)
            } else {
                Item::path("M14 1l6 3-6 3z").fill(colour.clone())
            };
            let mut stroke = Item::path("M0 4h15").stroke(colour).stroke_width(1.5);
            if let Some(dash) = dash {
                stroke = stroke.dash(dash);
            }
            vec![Item::group(vec![stroke, head]).at(x, y + 6.0)]
        }
        KeySign::UmlClass => vec![
            Item::group(vec![
                Item::rect(1.0, 1.0, 18.0, 14.0).r(1.0).stroke_width(1.2),
                Item::path("M1 6h18M1 10.5h18").stroke_width(1.0),
            ])
            .at(x, y + 2.0)
            .fill(Paint::None)
            .stroke(muted),
        ],
        KeySign::UmlAbstract => {
            vec![text(x + 10.0, y + 10.0, "A", 12.0, 600.0, muted).italic(true)]
        }
        KeySign::UmlRelationship(kind) => {
            let (dashed, start, end) = uml_look(kind);
            let to = if matches!(end, Some("triangle" | "filled-triangle")) {
                13
            } else {
                19
            };
            let mut line = Item::path(format!("M{} 5H{to}", if start.is_some() { 9 } else { 0 }))
                .stroke_width(1.3);
            if dashed {
                line = line.dash("3 2");
            }
            let mut items = vec![line];
            if let Some(start) = start {
                items.push(Item::path("M1 5l4-3 4 3-4 3z").stroke_width(1.0).fill(
                    if start == "filled-diamond" {
                        muted.clone()
                    } else {
                        Paint::None
                    },
                ));
            }
            match end {
                Some("triangle") => items.push(
                    Item::path("M19 5l-6-4v8z")
                        .stroke_width(1.0)
                        .fill(Paint::None),
                ),
                Some("filled-triangle") => items.push(
                    Item::path("M19 5l-6-4v8z")
                        .stroke_width(1.0)
                        .fill(muted.clone()),
                ),
                Some("arrow") => items.push(
                    Item::path("M14 1.5l5 3.5-5 3.5")
                        .stroke_width(1.2)
                        .fill(Paint::None),
                ),
                _ => {}
            }
            vec![Item::group(items).at(x, y + 5.0).stroke(muted)]
        }
        // SysML v2 (J140): a definition's or a usage's corners, a relationship's ends.
        KeySign::Sysml(look) => vec![
            Item::group(
                sysml_key_parts(look)
                    .into_iter()
                    .map(|(d, fill, dashed)| {
                        let part = Item::path(d).fill(part_fill(fill));
                        if dashed { part.dash("3 2") } else { part }
                    })
                    .collect(),
            )
            .at(x, y + 3.0)
            .stroke(muted)
            .stroke_width(1.2),
        ],
        // A UML activity (J106): a node as the canvas draws it.
        KeySign::UmlActivityNode(node) => vec![
            Item::group(
                activity_key_parts(node)
                    .into_iter()
                    .map(|(d, fill)| {
                        Item::path(d).fill(if fill == "line" { MUTED } else { Paint::None })
                    })
                    .collect(),
            )
            .at(x, y + 3.0)
            .stroke(muted)
            .stroke_width(1.2),
        ],
        // An interaction overview (J116): a node's frame with its pentagon.
        KeySign::UmlInteractionNode(node) => vec![
            Item::group(
                interaction_node_key_parts(node)
                    .into_iter()
                    .map(Item::path)
                    .collect(),
            )
            .at(x, y + 3.0)
            .stroke(muted)
            .stroke_width(1.2)
            .fill(Paint::None),
        ],
        KeySign::UmlFlow(_) | KeySign::UmlInterrupting => {
            let mut line = Item::path("M0 5H19").stroke_width(1.3);
            if matches!(sign, KeySign::UmlFlow(kind) if kind == "ObjectFlow") {
                line = line.dash("3 2");
            }
            let mut items = vec![line, Item::path("M14 1.5l5 3.5-5 3.5").stroke_width(1.2)];
            if matches!(sign, KeySign::UmlInterrupting) {
                items.push(Item::path("M3 5l3-4 3 8 3-4").stroke_width(1.2));
            }
            vec![
                Item::group(items)
                    .at(x, y + 5.0)
                    .stroke(muted)
                    .fill(Paint::None),
            ]
        }
        KeySign::UmlGuard => vec![text(x + 10.0, y + 10.0, "[ ]", 10.0, 400.0, muted).mono()],
        // A component diagram or a composite structure (J109): a sign as the canvas draws it.
        KeySign::UmlStructure(sign) => vec![
            Item::group(
                structure_key_parts(sign)
                    .into_iter()
                    .map(|(d, fill)| Item::path(d).fill(part_fill(fill)))
                    .collect(),
            )
            .at(x, y + 3.0)
            .stroke(muted)
            .stroke_width(1.2),
        ],
        KeySign::Fill(colour) => vec![
            square(x, y)
                .fill(Paint::Fill(colour.clone()))
                .stroke(token("border")),
        ],
        KeySign::Note => vec![square(x, y).fill(token("note")).stroke(token("border"))],
        KeySign::Icon(name) => vec![if drawing.has_icon(name) {
            Item::image(name, x + 1.0, y + 1.0, 18.0, 18.0)
        } else {
            square(x, y).fill(token("muted"))
        }],
        KeySign::Shape(shape) => {
            let Some(drawn) = box_shape(shape, 20.0, 16.0) else {
                return Vec::new();
            };
            let ink = if drawn.strong {
                token("foreground")
            } else {
                muted
            };
            let mut items = Vec::new();
            if drawn.look != Some(Look::None) {
                let mut outline =
                    Item::path(drawn.outline.clone()).fill(if drawn.look == Some(Look::Solid) {
                        ink.clone()
                    } else {
                        Paint::None
                    });
                if drawn.look == Some(Look::Ground) {
                    outline = outline.stroke(Paint::None);
                }
                items.push(outline);
            }
            for line in &drawn.lines {
                items.push(Item::path(line.clone()).fill(Paint::None));
            }
            for dot in drawn.filled.iter().flatten() {
                items.push(
                    Item::path(dot.clone())
                        .fill(ink.clone())
                        .stroke(Paint::None),
                );
            }
            vec![
                Item::group(items)
                    .at(x, y + 2.0)
                    .stroke(ink)
                    .stroke_width(1.2)
                    .join_round(),
            ]
        }
        KeySign::Instances(count) => vec![
            text(x, y + 10.0, format!("x{count}"), 10.0, 600.0, muted)
                .anchor("start")
                .mono(),
        ],
        // A perspective (J12): its name has no sign, each tag its badge, a card without one faded.
        KeySign::Perspective => Vec::new(),
        KeySign::Badge(colour) => {
            let colour = Paint::Line(colour.clone());
            vec![
                Item::rect(x + 0.5, y + 6.0 + 0.5, 19.0, 9.0)
                    .r(4.5)
                    .fill(colour.clone())
                    .fill_opacity(0.22)
                    .stroke(colour),
            ]
        }
        KeySign::Untagged => vec![
            square(x, y)
                .fill(token("card"))
                .stroke(token("border"))
                .opacity(0.25),
        ],
        // A sequence diagram's lifeline (J97).
        KeySign::Lifeline => vec![
            Item::path(format!("M{} {}V{}", n(x + 10.0), n(y + 1.0), n(y + 19.0)))
                .stroke(muted)
                .stroke_width(1.5)
                .dash(LIFELINE_DASHES),
        ],
        // A UML sequence diagram (J107): a message as it is drawn, an activation, a fragment.
        KeySign::Message(kind) if kind == "destroy" => vec![
            Item::path(format!(
                "M{} {}h12M{} {}l6 8M{} {}l-6 8",
                n(x),
                n(y + 10.0),
                n(x + 13.0),
                n(y + 6.0),
                n(x + 19.0),
                n(y + 6.0)
            ))
            .stroke(muted)
            .stroke_width(1.4)
            .fill(Paint::None),
        ],
        KeySign::Message(kind) => {
            let mut line = Item::path(format!("M{} {}h18", n(x), n(y + 10.0)))
                .stroke(muted.clone())
                .stroke_width(1.3);
            if kind == "create" {
                line = line.dash("3 2");
            }
            vec![
                line,
                Item::path(format!("M{} {}l5 3.5-5 3.5", n(x + 14.0), n(y + 6.5)))
                    .stroke(muted)
                    .stroke_width(1.2)
                    .fill(Paint::None),
            ]
        }
        KeySign::Activation => vec![
            Item::rect(x + 7.0, y + 2.0, 6.0, 16.0)
                .fill(token("card"))
                .stroke(muted)
                .stroke_width(1.2),
        ],
        // SysML v2's event occurrence (SysML 7/10): a dot on a lifeline.
        KeySign::Event => vec![
            Item::path(format!("M{} {}V{}", n(x + 10.0), n(y + 1.0), n(y + 19.0)))
                .stroke(muted)
                .stroke_width(1.5)
                .dash(LIFELINE_DASHES),
            Item::circle(x + 10.0, y + 10.0, 4.0).fill(token("foreground")),
        ],
        KeySign::Fragment => vec![
            Item::rect(x + 1.0, y + 3.0, 18.0, 14.0)
                .fill(Paint::None)
                .stroke(muted.clone())
                .stroke_width(1.2),
            Item::path(format!("M{} {}h6l2-2v-3", n(x + 1.0), n(y + 8.0)))
                .fill(Paint::None)
                .stroke(muted)
                .stroke_width(1.0),
        ],
        // A timing diagram (J115): a state line's step, a value's crossing, a constraint's bar.
        KeySign::Timing(sign) => {
            let drawn = match *sign {
                "state" => Item::path(format!(
                    "M{} {}H{}V{}H{}",
                    n(x),
                    n(y + 15.0),
                    n(x + 9.0),
                    n(y + 5.0),
                    n(x + 20.0)
                ))
                .fill(Paint::None)
                .stroke(token("foreground"))
                .stroke_width(1.5),
                "value" => Item::path(format!(
                    "M{} {}L{} {}H{}L{} {}L{} {}H{}Z",
                    n(x),
                    n(y + 10.0),
                    n(x + CROSSING),
                    n(y + 4.0),
                    n(x + 20.0 - CROSSING),
                    n(x + 20.0),
                    n(y + 10.0),
                    n(x + 20.0 - CROSSING),
                    n(y + 16.0),
                    n(x + CROSSING)
                ))
                .fill(token("card"))
                .stroke(token("foreground"))
                .stroke_width(1.2),
                _ => Item::path(format!(
                    "M{} {}H{}M{} {}V{}M{} {}V{}",
                    n(x + 1.0),
                    n(y + 10.0),
                    n(x + 19.0),
                    n(x + 1.0),
                    n(y + 6.0),
                    n(y + 14.0),
                    n(x + 19.0),
                    n(y + 6.0),
                    n(y + 14.0)
                ))
                .stroke(muted)
                .stroke_width(1.2),
            };
            vec![Item::group(vec![drawn]).data("timing-sign", *sign)]
        }
    }
}

/// How wide a meaning may run under its entry's words before it wraps, and its lines.
const MEANING_WIDTH: f64 = 220.0;
const MEANING_LINE: f64 = 14.0;
const MEANING_MOST: usize = 6;

/// The key's layout (`KEY`).
const KEY_PAD_X: f64 = 12.0;
const KEY_PAD_TOP: f64 = 8.0;
const KEY_HEADING: f64 = 16.0;
const KEY_GAP: f64 = 6.0;
const KEY_ROW: f64 = 20.0;
const KEY_PAD_BOTTOM: f64 = 10.0;

/// The key as it is drawn: its entries with the lines of their meanings, its size.
pub(crate) struct KeySize {
    entries: Vec<(KeyEntry, Vec<String>)>,
    pub width: f64,
    pub height: f64,
}

/// `keySize`: the key's entries, each with the lines of its meaning, and how big it is drawn;
/// none for a diagram with nothing in its key.
pub(crate) fn key_size(scene: &Scene, drawing: &Drawing) -> Option<KeySize> {
    let entries: Vec<(KeyEntry, Vec<String>)> = key_list(&scene.key)
        .into_iter()
        .map(|entry| {
            let meaning = match scene.meanings.get(&entry.id) {
                Some(meaning) if !meaning.is_empty() => drawing.wrap(
                    meaning,
                    MEANING_WIDTH,
                    Some(MEANING_MOST),
                    Role::Description,
                ),
                _ => Vec::new(),
            };
            (entry, meaning)
        })
        .collect();
    if entries.is_empty() {
        return None;
    }
    let mut words = drawing.width("KEY", Role::Label) + 1.5;
    for (entry, meaning) in &entries {
        let widest = meaning
            .iter()
            .map(|line| drawing.width(line, Role::Description))
            .fold(drawing.width(&entry.words, Role::Small), js_max);
        words = js_max(words, 28.0 + widest);
    }
    let rows = entries.iter().fold(0.0, |sum, (_, meaning)| {
        sum + KEY_ROW + meaning.len() as f64 * MEANING_LINE
    });
    let height = KEY_PAD_TOP
        + KEY_HEADING
        + rows
        + (entries.len() - 1) as f64 * KEY_GAP
        + KEY_PAD_BOTTOM
        + 6.0;
    Some(KeySize {
        entries,
        width: (words + 2.0 * KEY_PAD_X).ceil(),
        height,
    })
}

/// `keyBox`: the key drawn at x, y: its box, "KEY", then each entry's sign, words and meaning.
pub(crate) fn key_box(size: &KeySize, x: f64, y: f64, drawing: &Drawing) -> Item {
    let mut heading = text(
        x + KEY_PAD_X,
        y + KEY_PAD_TOP + KEY_HEADING / 2.0,
        "KEY",
        12.0,
        500.0,
        MUTED,
    )
    .anchor("start");
    heading.letter_spacing = Some(0.3);
    let mut items = vec![
        Item::rect(x + 0.5, y + 0.5, size.width - 1.0, size.height - 1.0)
            .r(14.0)
            .fill(token("popover"))
            .stroke(token("border")),
        heading,
    ];
    let mut top = y + KEY_PAD_TOP + KEY_HEADING + 6.0;
    for (entry, meaning) in &size.entries {
        items.push(
            Item::group(key_sign(&entry.sign, x + KEY_PAD_X, top, drawing))
                .data("key-sign", entry.id.clone()),
        );
        items.push(
            text(
                x + KEY_PAD_X + 28.0,
                top + KEY_ROW / 2.0,
                entry.words.clone(),
                12.0,
                400.0,
                token("foreground"),
            )
            .anchor("start"),
        );
        // What the entry means (J92), under its words, in the muted colour.
        for (i, line) in meaning.iter().enumerate() {
            items.push(
                text(
                    x + KEY_PAD_X + 28.0,
                    top + KEY_ROW + i as f64 * MEANING_LINE + MEANING_LINE / 2.0 - 2.0,
                    line.clone(),
                    11.0,
                    400.0,
                    MUTED,
                )
                .anchor("start")
                .data("key-meaning", ""),
            );
        }
        top += KEY_ROW + meaning.len() as f64 * MEANING_LINE + KEY_GAP;
    }
    Item::group(items)
}
