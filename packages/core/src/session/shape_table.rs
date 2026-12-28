//! The libraries of shapes "Add shape" offers (J53, J75, J89, J105 to J110, J140), apps/web's
//! `components/canvas/kinds.ts` (`SHAPE_LIBRARIES`) in its order and words. A shape added there is a row
//! here: `js/__tests__/boxMenus.spec.ts` compares them all. The clouds' are made of the app's icons
//! (`shape_menus.rs`).

/// A shape of a library: a kind of box, or one with something said about it already.
#[derive(Clone, Copy)]
pub(super) struct Shape<'a> {
    pub kind: &'a str,
    pub label: &'a str,
    /// What it is for, in one line; of a cloud's icon the cloud, before its licence.
    pub about: &'a str,
    /// The licence of a cloud's icon.
    pub licence: Option<&'a str>,
    /// The icon of the app's library to show for it.
    pub icon: Option<&'a str>,
    /// What a language has, its most usual thing first: it starts as that and is found by each.
    pub constructs: &'a [&'a str],
    pub uml: Option<&'a str>,
    pub pseudostate: Option<&'a str>,
    pub sysml: Option<&'a str>,
    /// With `sysml`: a parameter of its action, `in` or `out` (#103).
    pub pin: Option<&'a str>,
    /// The outline it starts with; a plain rectangle without.
    pub shape: Option<&'a str>,
}

pub(super) struct Library<'a> {
    pub name: &'a str,
    pub about: String,
    pub shapes: Vec<Shape<'a>>,
}

pub(super) const BOX: Shape<'static> = Shape {
    kind: "box",
    label: "",
    about: "",
    licence: None,
    icon: None,
    constructs: &[],
    uml: None,
    pseudostate: None,
    sysml: None,
    pin: None,
    shape: None,
};

/// `SHAPE_LIBRARIES`: name, what it is, its shapes.
pub(super) const LIBRARIES: &[(&str, &str, &[Shape<'static>])] = &[
    (
        "Basic",
        "A box, plain or with a shape that says what it is",
        &[
            Shape {
                label: "Box",
                about: "Anything, with a name and a description",
                ..BOX
            },
            Shape {
                label: "Database",
                about: "A cylinder: a database or another store",
                shape: Some("cylinder"),
                ..BOX
            },
            Shape {
                label: "Queue",
                about: "A lying cylinder: a queue, a topic, a stream",
                shape: Some("queue"),
                ..BOX
            },
            Shape {
                label: "Document",
                about: "A sheet with a wavy edge: a file, a report",
                shape: Some("document"),
                ..BOX
            },
            Shape {
                label: "Hexagon",
                about: "A six-sided box: a service, a step that prepares",
                shape: Some("hexagon"),
                ..BOX
            },
            Shape {
                label: "Decision",
                about: "A diamond: a question with more than one way on",
                shape: Some("diamond"),
                ..BOX
            },
            Shape {
                label: "Circle",
                about: "A round box: a start, an end, an event",
                shape: Some("circle"),
                ..BOX
            },
            Shape {
                label: "Pill",
                about: "A box with round ends: where a flow starts or stops",
                shape: Some("stadium"),
                ..BOX
            },
            Shape {
                label: "Input or output",
                about: "A slanted box: what goes in or comes out",
                shape: Some("parallelogram"),
                ..BOX
            },
            Shape {
                label: "Cloud",
                about: "A cloud: the internet, a network, something outside",
                shape: Some("cloud"),
                ..BOX
            },
            Shape {
                label: "Subroutine",
                about: "A box with a bar at each side: a step defined elsewhere",
                shape: Some("subroutine"),
                ..BOX
            },
            Shape {
                label: "Page",
                about: "A sheet with a folded corner: a page, a note",
                shape: Some("page"),
                ..BOX
            },
            Shape {
                label: "Folder",
                about: "A folder with its tab: a directory, a package",
                shape: Some("folder"),
                ..BOX
            },
            Shape {
                label: "Step",
                about: "An arrow of a box: one step of a chain",
                shape: Some("step"),
                ..BOX
            },
            Shape {
                label: "Callout",
                about: "A speech bubble: a remark on something",
                shape: Some("callout"),
                ..BOX
            },
            Shape {
                label: "Stored data",
                about: "A box bent at both sides: data that is kept",
                shape: Some("storedData"),
                ..BOX
            },
            Shape {
                label: "Text",
                about: "Words alone, without an outline",
                shape: Some("text"),
                ..BOX
            },
            Shape {
                label: "Table",
                about: "A table with its columns: name, type and key of each",
                shape: Some("table"),
                ..BOX
            },
            Shape {
                label: "Star",
                about: "A five-pointed star: something to stand out",
                shape: Some("star"),
                ..BOX
            },
            Shape {
                label: "Pentagon",
                about: "A five-sided box",
                shape: Some("pentagon"),
                ..BOX
            },
            Shape {
                label: "Octagon",
                about: "An eight-sided box: a stop",
                shape: Some("octagon"),
                ..BOX
            },
            Shape {
                label: "Cross",
                about: "A plus: something to add, a help",
                shape: Some("cross"),
                ..BOX
            },
            Shape {
                label: "Arrow right",
                about: "A block arrow to the right: a way on",
                shape: Some("arrowRight"),
                ..BOX
            },
            Shape {
                label: "Arrow left",
                about: "A block arrow to the left: a way back",
                shape: Some("arrowLeft"),
                ..BOX
            },
            Shape {
                label: "Arrow both ways",
                about: "A block arrow to both sides: an exchange",
                shape: Some("arrowBoth"),
                ..BOX
            },
            Shape {
                label: "Tag",
                about: "A box pointed at its right: a label, a milestone",
                shape: Some("tag"),
                ..BOX
            },
            Shape {
                label: "Icon",
                about: "Its icon, large, with the name under it: a service of a cloud",
                shape: Some("icon"),
                ..BOX
            },
            Shape {
                label: "Device",
                about: "Hardware with software of its own: a smart lock, a sensor, a kiosk",
                shape: Some("device"),
                ..BOX
            },
        ],
    ),
    (
        "Flowchart",
        "The shapes of a flowchart: steps, stores, documents, comments",
        &[
            Shape {
                label: "Output or input",
                about: "A box slanted to the left",
                shape: Some("leanLeft"),
                ..BOX
            },
            Shape {
                label: "Trapezoid",
                about: "Wider at the bottom: a priority action",
                shape: Some("trapezoid"),
                ..BOX
            },
            Shape {
                label: "Manual operation",
                about: "Wider at the top: a task done by hand",
                shape: Some("invTrapezoid"),
                ..BOX
            },
            Shape {
                label: "Flag",
                about: "A box with a notch at its left: a signal",
                shape: Some("odd"),
                ..BOX
            },
            Shape {
                label: "Double circle",
                about: "A ring in a ring: where a flow stops",
                shape: Some("doubleCircle"),
                ..BOX
            },
            Shape {
                label: "Card",
                about: "A box with one corner cut: a punched card",
                shape: Some("card"),
                ..BOX
            },
            Shape {
                label: "Delay",
                about: "Round at one end: a wait",
                shape: Some("delay"),
                ..BOX
            },
            Shape {
                label: "Disk",
                about: "A cylinder with two rims: disk storage",
                shape: Some("disk"),
                ..BOX
            },
            Shape {
                label: "Display",
                about: "Pointed at the left, round at the right: what is shown",
                shape: Some("display"),
                ..BOX
            },
            Shape {
                label: "Divided process",
                about: "A box with a line under its top",
                shape: Some("divided"),
                ..BOX
            },
            Shape {
                label: "Triangle",
                about: "Point up: an extract",
                shape: Some("triangle"),
                ..BOX
            },
            Shape {
                label: "Flipped triangle",
                about: "Point down: a file kept by hand",
                shape: Some("flippedTriangle"),
                ..BOX
            },
            Shape {
                label: "Internal storage",
                about: "A window pane: memory inside a system",
                shape: Some("internalStorage"),
                ..BOX
            },
            Shape {
                label: "Lined document",
                about: "A document with a line down its left",
                shape: Some("linedDocument"),
                ..BOX
            },
            Shape {
                label: "Lined process",
                about: "A box with a line down its left",
                shape: Some("linedProcess"),
                ..BOX
            },
            Shape {
                label: "Loop limit",
                about: "A box with both top corners cut: where a loop turns",
                shape: Some("loopLimit"),
                ..BOX
            },
            Shape {
                label: "Manual input",
                about: "A box with a sloping top: typed in by hand",
                shape: Some("manualInput"),
                ..BOX
            },
            Shape {
                label: "Documents",
                about: "A pile of documents",
                shape: Some("documents"),
                ..BOX
            },
            Shape {
                label: "Processes",
                about: "A pile of boxes: the same step many times",
                shape: Some("processes"),
                ..BOX
            },
            Shape {
                label: "Paper tape",
                about: "Wavy above and below: a tape",
                shape: Some("paperTape"),
                ..BOX
            },
            Shape {
                label: "Tagged document",
                about: "A document with a marked corner",
                shape: Some("taggedDocument"),
                ..BOX
            },
            Shape {
                label: "Tagged process",
                about: "A box with a marked corner",
                shape: Some("taggedProcess"),
                ..BOX
            },
            Shape {
                label: "Comment",
                about: "Words beside a curly brace",
                shape: Some("brace"),
                ..BOX
            },
            Shape {
                label: "Comment, brace right",
                about: "Words with a curly brace at their right",
                shape: Some("braceRight"),
                ..BOX
            },
            Shape {
                label: "Comment, two braces",
                about: "Words between curly braces",
                shape: Some("braces"),
                ..BOX
            },
            Shape {
                label: "Bang",
                about: "A burst: something sudden",
                shape: Some("bang"),
                ..BOX
            },
            Shape {
                label: "Browser",
                about: "A window with its bar: a web page",
                shape: Some("browser"),
                ..BOX
            },
            Shape {
                label: "Bucket",
                about: "A bucket: object storage",
                shape: Some("bucket"),
                ..BOX
            },
            Shape {
                label: "Console",
                about: "A window with a prompt: a terminal",
                shape: Some("console"),
                ..BOX
            },
            Shape {
                label: "Data store",
                about: "A line above and below: a store in a data flow",
                shape: Some("dataStore"),
                ..BOX
            },
            Shape {
                label: "Or",
                about: "A circle with a plus: one way or the other",
                shape: Some("circlePlus"),
                ..BOX
            },
            Shape {
                label: "Summing junction",
                about: "A circle with a cross: flows that join",
                shape: Some("circleCross"),
                ..BOX
            },
            Shape {
                label: "Junction",
                about: "A filled circle: where lines meet",
                shape: Some("filledCircle"),
                ..BOX
            },
            Shape {
                label: "Off-page link",
                about: "A box pointed at its bottom: goes on elsewhere",
                shape: Some("offPage"),
                ..BOX
            },
            Shape {
                label: "Collate",
                about: "An hourglass: what is put in order",
                shape: Some("hourglass"),
                ..BOX
            },
            Shape {
                label: "Lightning bolt",
                about: "A bolt: a link of communication",
                shape: Some("bolt"),
                ..BOX
            },
            Shape {
                label: "Magnetic tape",
                about: "A reel with its tape: data on tape",
                shape: Some("magneticTape"),
                ..BOX
            },
            Shape {
                label: "Comment, bracket",
                about: "Words beside a square bracket",
                shape: Some("bracket"),
                ..BOX
            },
            Shape {
                label: "Speech bubble",
                about: "An oval bubble: something said",
                shape: Some("speechBubble"),
                ..BOX
            },
        ],
    ),
    (
        "C4",
        "Software architecture, as c4model.com draws it",
        &[
            Shape {
                kind: "person",
                label: "Person",
                about: "A user, actor or role",
                ..BOX
            },
            Shape {
                kind: "softwareSystem",
                label: "Software System",
                about: "Something one team builds and owns; opens into its containers",
                ..BOX
            },
            Shape {
                kind: "container",
                label: "Container",
                about: "An application or data store of a system; opens into its components",
                ..BOX
            },
            Shape {
                kind: "component",
                label: "Component",
                about: "A part of a container behind an interface",
                ..BOX
            },
            Shape {
                kind: "infrastructureNode",
                label: "Infrastructure Node",
                about: "A DNS service, load balancer or firewall: on deployment views only",
                ..BOX
            },
            Shape {
                kind: "deploymentNode",
                label: "Deployment Node",
                about: "A server, virtual machine or Docker container; opens into what is deployed on it",
                ..BOX
            },
            Shape {
                kind: "container",
                label: "Device",
                about: "Hardware with software of its own: a smart lock, a sensor, a kiosk",
                shape: Some("device"),
                ..BOX
            },
        ],
    ),
    (
        "Code",
        "Classes, interfaces, functions, tables: in the words of their language",
        &[
            Shape {
                kind: "code",
                label: "Go",
                about: "struct, interface, func, method",
                icon: Some("go"),
                constructs: &[
                    "struct",
                    "interface",
                    "func",
                    "method",
                    "type",
                    "package",
                    "const",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "Python",
                about: "class, function, module, dataclass",
                icon: Some("python"),
                constructs: &[
                    "class",
                    "function",
                    "module",
                    "dataclass",
                    "protocol",
                    "enum",
                    "package",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "Rust",
                about: "struct, enum, trait, impl",
                constructs: &[
                    "struct", "enum", "trait", "impl", "fn", "module", "macro", "crate",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "C++",
                about: "class, struct, template, function",
                icon: Some("cplusplus"),
                constructs: &[
                    "class",
                    "struct",
                    "template",
                    "function",
                    "enum",
                    "concept",
                    "namespace",
                    "header",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "C",
                about: "struct, function, enum, union",
                icon: Some("c"),
                constructs: &[
                    "struct", "function", "enum", "union", "typedef", "macro", "header",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "Java",
                about: "class, interface, record, enum",
                icon: Some("java"),
                constructs: &[
                    "class",
                    "interface",
                    "record",
                    "enum",
                    "method",
                    "annotation",
                    "package",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "Kotlin",
                about: "class, data class, interface, object",
                icon: Some("kotlin"),
                constructs: &[
                    "class",
                    "data class",
                    "interface",
                    "object",
                    "function",
                    "enum class",
                    "package",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "TypeScript",
                about: "class, interface, type, function",
                icon: Some("typescript"),
                constructs: &[
                    "class",
                    "interface",
                    "type",
                    "function",
                    "enum",
                    "module",
                    "namespace",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "JavaScript",
                about: "class, function, module, object",
                icon: Some("javascript"),
                constructs: &["class", "function", "module", "object"],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "C#",
                about: "class, interface, record, struct",
                icon: Some("csharp"),
                constructs: &[
                    "class",
                    "interface",
                    "record",
                    "struct",
                    "enum",
                    "method",
                    "namespace",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "Swift",
                about: "struct, class, protocol, enum",
                icon: Some("swift"),
                constructs: &[
                    "struct",
                    "class",
                    "protocol",
                    "enum",
                    "actor",
                    "func",
                    "extension",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "SQL",
                about: "table, view, index, procedure",
                icon: Some("postgresql"),
                constructs: &[
                    "table",
                    "view",
                    "index",
                    "procedure",
                    "function",
                    "trigger",
                    "schema",
                ],
                ..BOX
            },
            Shape {
                kind: "code",
                label: "Other",
                about: "Any other language: say what it is in your own words",
                ..BOX
            },
        ],
    ),
    (
        "UML",
        "UML: classes with their attributes and operations, actors and use cases, packages and objects",
        &[
            Shape {
                label: "Class",
                about: "Things with attributes and operations",
                uml: Some("Class"),
                ..BOX
            },
            Shape {
                label: "Interface",
                about: "What others promise to do: «interface»",
                uml: Some("Interface"),
                ..BOX
            },
            Shape {
                label: "Enumeration",
                about: "A type with a list of literals: «enumeration»",
                uml: Some("Enumeration"),
                ..BOX
            },
            Shape {
                label: "Data Type",
                about: "A value without identity, as money or a date: «dataType»",
                uml: Some("DataType"),
                ..BOX
            },
            Shape {
                kind: "person",
                label: "Actor",
                about: "Who or what uses the system from outside: a person",
                uml: Some("Actor"),
                ..BOX
            },
            Shape {
                label: "Use Case",
                about: "A goal the system meets for its users: an oval in its subject",
                uml: Some("UseCase"),
                shape: Some("circle"),
                ..BOX
            },
            Shape {
                label: "Package",
                about: "A folder of classes and packages; opens into what it holds",
                uml: Some("Package"),
                shape: Some("folder"),
                ..BOX
            },
            Shape {
                label: "Object",
                about: "An object of a class, name : Class, with its slots filled in",
                uml: Some("InstanceSpecification"),
                ..BOX
            },
        ],
    ),
    (
        "UML state",
        "A state machine: states, the pseudostates, and transitions between them",
        &[
            Shape {
                label: "State",
                about: "A situation the machine is in: opens into its states and regions",
                uml: Some("State"),
                ..BOX
            },
            Shape {
                label: "Initial",
                about: "A filled circle: where the machine, or a region, starts",
                uml: Some("Pseudostate"),
                pseudostate: Some("initial"),
                shape: Some("filledCircle"),
                ..BOX
            },
            Shape {
                label: "Final state",
                about: "A bull's eye: where a region ends",
                uml: Some("FinalState"),
                shape: Some("finalState"),
                ..BOX
            },
            Shape {
                label: "Choice",
                about: "A diamond: the guards on its way out pick one",
                uml: Some("Pseudostate"),
                pseudostate: Some("choice"),
                shape: Some("diamond"),
                ..BOX
            },
            Shape {
                label: "Fork",
                about: "A bar: one transition splits into the regions",
                uml: Some("Pseudostate"),
                pseudostate: Some("fork"),
                shape: Some("bar"),
                ..BOX
            },
            Shape {
                label: "Join",
                about: "A bar: the regions come together again",
                uml: Some("Pseudostate"),
                pseudostate: Some("join"),
                shape: Some("bar"),
                ..BOX
            },
            Shape {
                label: "Shallow history",
                about: "H in a circle: back to the state last left",
                uml: Some("Pseudostate"),
                pseudostate: Some("shallowHistory"),
                shape: Some("shallowHistory"),
                ..BOX
            },
            Shape {
                label: "Deep history",
                about: "H* in a circle: back to the states last left, all the way down",
                uml: Some("Pseudostate"),
                pseudostate: Some("deepHistory"),
                shape: Some("deepHistory"),
                ..BOX
            },
            Shape {
                label: "Entry point",
                about: "A small circle on a state: a way in",
                uml: Some("Pseudostate"),
                pseudostate: Some("entryPoint"),
                shape: Some("entryPoint"),
                ..BOX
            },
            Shape {
                label: "Exit point",
                about: "A small circle with a cross: a way out",
                uml: Some("Pseudostate"),
                pseudostate: Some("exitPoint"),
                shape: Some("exitPoint"),
                ..BOX
            },
            Shape {
                label: "Terminate",
                about: "A cross: the machine stops at once",
                uml: Some("Pseudostate"),
                pseudostate: Some("terminate"),
                shape: Some("terminate"),
                ..BOX
            },
        ],
    ),
    (
        "UML activity",
        "An activity diagram: actions, objects, and the nodes that steer the flow",
        &[
            Shape {
                label: "Action",
                about: "A step of the activity: a rounded box",
                uml: Some("Action"),
                ..BOX
            },
            Shape {
                label: "Call Behavior Action",
                about: "A step that calls an activity of its own; opens into it",
                uml: Some("CallBehaviorAction"),
                ..BOX
            },
            Shape {
                label: "Object Node",
                about: "An object that flows between steps: a square box",
                uml: Some("ObjectNode"),
                ..BOX
            },
            Shape {
                label: "Initial Node",
                about: "Where the activity starts: a filled dot",
                uml: Some("InitialNode"),
                ..BOX
            },
            Shape {
                label: "Activity Final Node",
                about: "Where the whole activity ends: a dot in a ring",
                uml: Some("ActivityFinalNode"),
                ..BOX
            },
            Shape {
                label: "Flow Final Node",
                about: "Where one flow ends, the others go on: a ring with a cross",
                uml: Some("FlowFinalNode"),
                ..BOX
            },
            Shape {
                label: "Decision Node",
                about: "One way of several, by their guards: a diamond",
                uml: Some("DecisionNode"),
                ..BOX
            },
            Shape {
                label: "Merge Node",
                about: "Where ways of a decision meet again: a diamond",
                uml: Some("MergeNode"),
                ..BOX
            },
            Shape {
                label: "Fork Node",
                about: "Where flows start to run at once: a bar",
                uml: Some("ForkNode"),
                ..BOX
            },
            Shape {
                label: "Join Node",
                about: "Where flows that ran at once wait for each other: a bar",
                uml: Some("JoinNode"),
                ..BOX
            },
        ],
    ),
    (
        "UML component",
        "A component diagram or composite structure: components, interfaces and parts; a box's ports are added on its card",
        &[
            Shape {
                label: "Component",
                about: "A replaceable part of a system behind its interfaces: «component»; opens into its parts and ports",
                uml: Some("Component"),
                ..BOX
            },
            Shape {
                label: "Interface",
                about: "What others promise to do: «interface»",
                uml: Some("Interface"),
                ..BOX
            },
            Shape {
                label: "Part",
                about: "A part of the box it stands in: name : Type [multiplicity]",
                uml: Some("Property"),
                ..BOX
            },
        ],
    ),
    (
        "UML deployment",
        "A deployment diagram: nodes, execution environments and the artifacts deployed on them",
        &[
            Shape {
                kind: "deploymentNode",
                label: "Node",
                about: "A device or a server, as a 3D box; opens into what is deployed on it",
                uml: Some("Node"),
                shape: Some("cube"),
                ..BOX
            },
            Shape {
                kind: "deploymentNode",
                label: "Execution Environment",
                about: "A runtime in a node, «executionEnvironment»: a JVM, a browser",
                uml: Some("ExecutionEnvironment"),
                shape: Some("cube"),
                ..BOX
            },
            Shape {
                label: "Artifact",
                about: "A file that is deployed, «artifact»: a jar, an image, a script",
                uml: Some("Artifact"),
                ..BOX
            },
        ],
    ),
    (
        "UML profile",
        "A profile diagram: a profile, its stereotypes and the metaclasses they extend",
        &[
            Shape {
                label: "Profile",
                about: "A package of stereotypes: opens onto its profile diagram",
                uml: Some("Profile"),
                shape: Some("folder"),
                ..BOX
            },
            Shape {
                label: "Stereotype",
                about: "A kind of element a profile adds: its attributes are its tags",
                uml: Some("Stereotype"),
                ..BOX
            },
            Shape {
                label: "Metaclass",
                about: "An element of UML a stereotype extends, named as UML names it: Class",
                uml: Some("Metaclass"),
                ..BOX
            },
        ],
    ),
    (
        "UML interaction overview",
        "An interaction overview: interaction uses and inline interactions, joined by the nodes that steer the flow",
        &[
            Shape {
                label: "Interaction Use",
                about: "ref: an interaction drawn elsewhere; opens into its sequence diagram",
                uml: Some("InteractionUse"),
                ..BOX
            },
            Shape {
                label: "Inline Interaction",
                about: "sd: an interaction drawn small in its frame; opens into its sequence diagram",
                uml: Some("Interaction"),
                ..BOX
            },
            Shape {
                label: "Initial Node",
                about: "Where the activity starts: a filled dot",
                uml: Some("InitialNode"),
                ..BOX
            },
            Shape {
                label: "Activity Final Node",
                about: "Where the whole activity ends: a dot in a ring",
                uml: Some("ActivityFinalNode"),
                ..BOX
            },
            Shape {
                label: "Flow Final Node",
                about: "Where one flow ends, the others go on: a ring with a cross",
                uml: Some("FlowFinalNode"),
                ..BOX
            },
            Shape {
                label: "Decision Node",
                about: "One way of several, by their guards: a diamond",
                uml: Some("DecisionNode"),
                ..BOX
            },
            Shape {
                label: "Merge Node",
                about: "Where ways of a decision meet again: a diamond",
                uml: Some("MergeNode"),
                ..BOX
            },
            Shape {
                label: "Fork Node",
                about: "Where flows start to run at once: a bar",
                uml: Some("ForkNode"),
                ..BOX
            },
            Shape {
                label: "Join Node",
                about: "Where flows that ran at once wait for each other: a bar",
                uml: Some("JoinNode"),
                ..BOX
            },
        ],
    ),
    (
        "SysML",
        "SysML v2, based on OMG SysML 2.0: definitions with square corners, usages with rounded ones, ports and packages",
        &[
            Shape {
                label: "Part def",
                about: "A kind of thing a system is built of: square corners, its attributes and ports",
                sysml: Some("PartDefinition"),
                ..BOX
            },
            Shape {
                label: "Part",
                about: "A part of its owner, typed by a part def: rounded corners, engine : Engine",
                sysml: Some("PartUsage"),
                ..BOX
            },
            Shape {
                label: "Port def",
                about: "What can pass in and out at a port",
                sysml: Some("PortDefinition"),
                ..BOX
            },
            Shape {
                label: "Port",
                about: "A point of its owner where things pass in or out: a small square on its border",
                sysml: Some("PortUsage"),
                ..BOX
            },
            Shape {
                label: "Attribute def",
                about: "A kind of value: a mass, a speed",
                sysml: Some("AttributeDefinition"),
                ..BOX
            },
            Shape {
                label: "Item def",
                about: "A kind of thing that flows or is stored: fuel, a signal",
                sysml: Some("ItemDefinition"),
                ..BOX
            },
            Shape {
                label: "Item",
                about: "An item of its owner, typed by an item def",
                sysml: Some("ItemUsage"),
                ..BOX
            },
            Shape {
                label: "Package",
                about: "A folder of definitions and usages",
                sysml: Some("Package"),
                shape: Some("folder"),
                ..BOX
            },
            Shape {
                label: "Connection def",
                about: "A kind of connection between parts: its ends, what it carries",
                sysml: Some("ConnectionDefinition"),
                ..BOX
            },
            Shape {
                label: "Interface def",
                about: "A kind of connection between ports: its ends are ports",
                sysml: Some("InterfaceDefinition"),
                ..BOX
            },
            Shape {
                label: "Flow def",
                about: "A kind of flow: what passes from one end to the other",
                sysml: Some("FlowDefinition"),
                ..BOX
            },
            Shape {
                label: "Requirement def",
                about: "A kind of requirement: its id, its text, its subject and the constraints it requires",
                sysml: Some("RequirementDefinition"),
                ..BOX
            },
            Shape {
                label: "Requirement",
                about: "A requirement with its id and text; requirements nest in requirements",
                sysml: Some("RequirementUsage"),
                ..BOX
            },
            Shape {
                label: "Constraint def",
                about: "A kind of condition: a Boolean expression, { mass <= 2000 }",
                sysml: Some("ConstraintDefinition"),
                ..BOX
            },
            Shape {
                label: "Constraint",
                about: "A condition of its owner, typed by a constraint def",
                sysml: Some("ConstraintUsage"),
                ..BOX
            },
            Shape {
                label: "Concern def",
                about: "A kind of concern: what its stakeholders care about",
                sysml: Some("ConcernDefinition"),
                ..BOX
            },
            Shape {
                label: "Concern",
                about: "A concern of some stakeholders, typed by a concern def",
                sysml: Some("ConcernUsage"),
                ..BOX
            },
            Shape {
                label: "Viewpoint def",
                about: "A kind of viewpoint: its stakeholders and the concerns it frames",
                sysml: Some("ViewpointDefinition"),
                ..BOX
            },
            Shape {
                label: "Viewpoint",
                about: "What a view must show: its stakeholders and the concerns it frames",
                sysml: Some("ViewpointUsage"),
                ..BOX
            },
            Shape {
                label: "Use case def",
                about: "A goal its subject meets for who uses it: its subject, its objective, who takes part inside it",
                sysml: Some("UseCaseDefinition"),
                ..BOX
            },
            Shape {
                label: "Use case",
                about: "A use case of its owner, typed by a use case def; one use case includes another",
                sysml: Some("UseCaseUsage"),
                ..BOX
            },
            Shape {
                label: "Actor",
                about: "Who or what takes part in a case from outside: a stick figure in its case",
                sysml: Some("ActorUsage"),
                ..BOX
            },
            Shape {
                label: "Analysis def",
                about: "A kind of analysis: its subject, its objective, the result it returns",
                sysml: Some("AnalysisCaseDefinition"),
                ..BOX
            },
            Shape {
                label: "Analysis",
                about: "An analysis of its owner, typed by an analysis def",
                sysml: Some("AnalysisCaseUsage"),
                ..BOX
            },
            Shape {
                label: "Verification def",
                about: "A kind of test: its objective verifies requirements",
                sysml: Some("VerificationCaseDefinition"),
                ..BOX
            },
            Shape {
                label: "Verification",
                about: "A test of its owner, typed by a verification def; it verifies requirements",
                sysml: Some("VerificationCaseUsage"),
                ..BOX
            },
            Shape {
                label: "Occurrence def",
                about: "A kind of thing that happens in time: its parts are the lifelines of its sequence",
                sysml: Some("OccurrenceDefinition"),
                ..BOX
            },
            Shape {
                label: "Occurrence",
                about: "Something that happens in time, a lifeline of a sequence view",
                sysml: Some("OccurrenceUsage"),
                ..BOX
            },
        ],
    ),
    (
        "SysML action",
        "SysML v2 actions: actions with their parameters as pins, send and accept, and the nodes that steer the flow",
        &[
            Shape {
                label: "Action def",
                about: "A kind of action: opens onto its action flow; its parameters are pins on its border",
                sysml: Some("ActionDefinition"),
                ..BOX
            },
            Shape {
                label: "Action",
                about: "A step of a flow, typed by an action def: rounded, «action»",
                sysml: Some("ActionUsage"),
                ..BOX
            },
            Shape {
                label: "Perform action",
                about: "An action its owner performs, done elsewhere",
                sysml: Some("PerformActionUsage"),
                ..BOX
            },
            Shape {
                label: "Send action",
                about: "Sends something to somebody: send Signal() to x",
                sysml: Some("SendActionUsage"),
                shape: Some("tag"),
                ..BOX
            },
            Shape {
                label: "Accept action",
                about: "Waits for something to come: accept sig : Signal",
                sysml: Some("AcceptActionUsage"),
                shape: Some("odd"),
                ..BOX
            },
            Shape {
                label: "Start",
                about: "A filled circle: where the flow, or the state machine, starts",
                sysml: Some("StartNode"),
                ..BOX
            },
            Shape {
                label: "Done",
                about: "A bull's eye: where the action is done",
                sysml: Some("DoneNode"),
                ..BOX
            },
            Shape {
                label: "Fork",
                about: "A bar: the flow splits into steps side by side",
                sysml: Some("ForkNode"),
                ..BOX
            },
            Shape {
                label: "Join",
                about: "A bar: the steps side by side come together",
                sysml: Some("JoinNode"),
                ..BOX
            },
            Shape {
                label: "Decide",
                about: "A diamond: the guards on its way out pick one",
                sysml: Some("DecisionNode"),
                ..BOX
            },
            Shape {
                label: "Merge",
                about: "A diamond: ways come together again",
                sysml: Some("MergeNode"),
                ..BOX
            },
            Shape {
                label: "In pin",
                about: "A parameter coming into the action this view is inside: a pin on the left of its frame",
                sysml: Some("ItemUsage"),
                pin: Some("in"),
                ..BOX
            },
            Shape {
                label: "Out pin",
                about: "A parameter going out of the action this view is inside: a pin on the right of its frame",
                sysml: Some("ItemUsage"),
                pin: Some("out"),
                ..BOX
            },
        ],
    ),
    (
        "SysML state",
        "SysML v2 states: state defs, states with their entry, do and exit, and where the machine starts",
        &[
            Shape {
                label: "State def",
                about: "A kind of state machine: opens onto its states and transitions",
                sysml: Some("StateDefinition"),
                ..BOX
            },
            Shape {
                label: "State",
                about: "A state it can be in: its entry, do and exit actions",
                sysml: Some("StateUsage"),
                ..BOX
            },
            Shape {
                label: "Start",
                about: "A filled circle: where the flow, or the state machine, starts",
                sysml: Some("StartNode"),
                ..BOX
            },
        ],
    ),
    (
        "Network",
        "The devices of a network: routers, switches, firewalls, servers",
        &[
            Shape {
                label: "Router",
                about: "A flat cylinder with arrows on top: joins networks, sends packets on",
                shape: Some("router"),
                ..BOX
            },
            Shape {
                label: "Switch",
                about: "A flat box with arrows on top: the devices of one network meet here",
                shape: Some("switch"),
                ..BOX
            },
            Shape {
                label: "Layer 3 switch",
                about: "A switch that also routes: arrows every way on top",
                shape: Some("layer3Switch"),
                ..BOX
            },
            Shape {
                label: "Firewall",
                about: "A brick wall: lets through only what it should",
                shape: Some("firewall"),
                ..BOX
            },
            Shape {
                label: "Server",
                about: "Units of a rack, each with its light: a machine that serves",
                shape: Some("server"),
                ..BOX
            },
            Shape {
                label: "Load balancer",
                about: "One line in, three out: spreads the load",
                shape: Some("loadBalancer"),
                ..BOX
            },
            Shape {
                label: "Network storage",
                about: "A row of drives: a NAS or a SAN",
                shape: Some("networkStorage"),
                ..BOX
            },
            Shape {
                label: "Wi-Fi access point",
                about: "Waves above a device: wifi, wireless LAN",
                shape: Some("accessPoint"),
                ..BOX
            },
            Shape {
                label: "Antenna",
                about: "A mast that sends waves: a radio link, a cell tower",
                shape: Some("antenna"),
                ..BOX
            },
            Shape {
                label: "Workstation",
                about: "A screen on its stand: a PC, a desktop",
                shape: Some("workstation"),
                ..BOX
            },
            Shape {
                label: "Laptop",
                about: "A screen over its keyboard: a notebook",
                shape: Some("laptop"),
                ..BOX
            },
            Shape {
                label: "Mobile device",
                about: "A phone or a tablet",
                shape: Some("mobile"),
                ..BOX
            },
            Shape {
                label: "Printer",
                about: "A sheet coming out of a printer",
                shape: Some("printer"),
                ..BOX
            },
            Shape {
                label: "Internet",
                about: "A cloud: the internet, a network outside ours",
                shape: Some("cloud"),
                ..BOX
            },
        ],
    ),
];
