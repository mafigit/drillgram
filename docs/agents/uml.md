# UML

UML 2.5.1 comes in slices (the issues "UML 1/15" to "UML 15/15"): the notation of its 14
diagrams and XMI 2.5.1. No MOF reflection, no fUML. The first slice (J89) is the class diagram.

## Rules

- **A typed layer, not a model of its own.** A UML element stays a box (`ModelObject`) or a
  connection, with optional data: `uml` (`UmlElement`, `UmlConnection`). There is no separate
  repository of UML elements, and UML is no mere library of shapes either: the data is typed.
- **`kind` and `uml.metaclass` are independent.** A C4 container can be a UML class or, later, a
  component; a piece of code (J46) becomes a UML class in its form and stays code.
- **Nothing is refused for UML's rules.** `validateWorkspace` checks only that the `uml` data is
  well formed (`umlElementProblem`, `umlConnectionProblem`), as it does for a table's columns. A
  multiplicity is kept as written; one that does not parse or makes no sense (`5..2`), a cycle of
  generalizations, an abstract operation in a concrete class: those are hints (UML 2/15).
- **A notation is a hint.** `View.notation` (`VIEW_NOTATIONS`) picks the library "Add shape"
  opens on (`NOTATION_LIBRARY`), the rules hints are given by and the export's dialect (Mermaid
  writes a `classDiagram` for `umlClass`, PlantUML its class diagram). It never limits what a view
  holds.
- **Its own module.** The UML code lives in `packages/model/src/uml/`; `workspace.ts`,
  `model.ts` and `events.ts` get only the optional fields and the events (`connectionTyped`,
  `viewNotationSet`; a box's `uml` changes with `objectAdded` and `objectEdited`, as its columns
  do). Tidy what a form or an agent gives with `tidyUmlElement` and `tidyUmlConnection`.
- **PlantUML is written per notation.** `plantumlFormat` (`diagram/plantuml.ts`) is a
  `DiagramWriter`, written only: it is in `diagramWriters`, not in `diagramFormats`, which are read
  too. It writes a view whose notation has a writer in `PLANTUML_WRITERS` and refuses any other in
  words. The export menu offers it for such a view only (`plantumlWrites`), `export_diagram`
  takes `plantuml`.
- **Every slice** starts with its journey, gives its tools to agents (`uml` on the MCP tools of
  boxes and relationships, a J7 step, `tools.json` written anew), puts each new notation in the
  key (`CanvasKey.vue`) and keeps `context/` current.

## Where things are

| What | Where |
| --- | --- |
| Types, well-formedness, tidying | `packages/model/src/uml/model.ts` |
| Multiplicities: parse, print | `uml/multiplicity.ts` |
| Features as UML writes them (`+place(items: Item [*]): Order`), also Mermaid's way | `uml/members.ts` |
| Mermaid `classDiagram`, both ways (not in `diagramFormats`: chosen by the notation) | `uml/mermaidClass.ts` |
| PlantUML, written only: a writer per notation, chosen by `View.notation` | `diagram/plantuml.ts` (`PLANTUML_WRITERS`) |
| PlantUML's class diagram; what every PlantUML writer writes alike (names, notes, one-line text) | `uml/plantumlClass.ts`, `uml/plantumlText.ts` |
| D2: a classifier as `shape: class`, a relationship as a block with its arrowheads, both ways | `diagram/d2.ts` |
| The SVG and PNG: a classifier's compartments, the ends of a relationship | `apps/web/src/export/svg.ts` (`umlCard`, `umlEndMarks`) |
| The form's rows, the kinds a connection's form offers, each end's navigability | `apps/web/src/components/canvas/umlForm.ts`, `UmlRowsField.vue` |
| A classifier's card, its measure | `canvas/ObjectNode.vue`, `canvas/cardRoom.ts` (`.object-card.is-uml` in `main.css`) |
| The activity: its nodes and flows, the size of a control node, what a node opens as (J106) | `uml/activity.ts` |
| The activity in PlantUML and as a Mermaid flowchart | `uml/plantumlActivity.ts`, `uml/mermaidActivity.ts` |
| An activity on the canvas: the signs, the rake, the lanes packed side by side | `canvas/activityNodes.ts`, `canvas/lanes.ts`, `ObjectNode.vue` (`.is-uml-control` in `main.css`) |
| The ends of a relationship: triangles, diamonds, arrows, multiplicities | `canvas/umlEnds.ts`, `canvas/ConnectionEdge.vue` |

An aggregation's diamond is kept on the end of the whole (`UmlEnd.aggregation`), where it is
drawn; the metamodel keeps it on the other member end, so the XMI export moves it there.

## A PlantUML writer for a new diagram

A slice that brings a diagram of its own (use case, state, activity, sequence, component,
deployment) writes it in PlantUML so:

1. Its notation goes into `VIEW_NOTATIONS` and `NOTATION_LABEL` (`uml/model.ts`), with its library
   in `NOTATION_LIBRARY` and its entry in the key.
2. Its writer is a file of its own, `uml/plantuml<Diagram>.ts`: a `PlantUmlWriter`, a function from
   the `Diagram` to its lines between `@startuml` (with the title, which `plantuml.ts` writes) and
   `@enduml`. It uses `plantumlText`, `plantumlName` and `plantumlNote` (`uml/plantumlText.ts`) and
   leaves out what it cannot write, as the class diagram says at its top.
3. One line in `PLANTUML_WRITERS` (`diagram/plantuml.ts`). The export menu, `export_diagram` and
   the file name (`.puml`) follow; `tools.json` changes only if the tool's words do.
4. Its tests: the writer's exact text for a small diagram in `diagram/__tests__/plantuml.spec.ts`
   (or a spec of its own beside it), checked once with PlantUML itself, and its journey exports it.


## The activity diagram (J106)

UML 5/15. The same layer: nothing new in the box model but metaclasses, two fields on a
connection and two frame styles.

- **Nodes are boxes.** `UmlElement.metaclass` is any of `UML_METACLASSES`: the classifiers, then
  the nodes of an activity (`UML_ACTIVITY_NODES` in `uml/activity.ts`: Action,
  CallBehaviorAction, ObjectNode and the control nodes). `isClassifier` tells the two apart:
  only a classifier has compartments (on the card, in the form, in the class diagram's writers,
  as D2's `shape: class`).
- **A control node is its sign.** Its card has a size of its own on every view
  (`CONTROL_NODE_SIZE`, given by `ownSize` in `workspace.ts` as a sticky note's is): a dot, a
  ring, a diamond, a bar. Its name is kept and read, not drawn. It has nothing to open.
- **A call behavior action opens into its activity** as any box opens: the view inside it. That
  view starts with the notation `OPENS_AS` gives the metaclass (`notationInside`, in
  `ensureViewInside`). A node that stands for a behaviour drawn elsewhere (an interaction use and
  its sequence diagram, UML 14/15) adds its metaclass to `OPENS_AS`. Two actions that call the
  same activity are one box placed on both views.
- **Flows are connections.** `UmlConnection.metaclass` is any of `UML_CONNECTION_METACLASSES`:
  the relationships, then `ControlFlow` and `ObjectFlow` (dashed; its label is the object it
  carries). `guard` is kept without its brackets (`tidyGuard`) and drawn `[paid]` where the flow
  leaves; `interrupting` draws a lightning there.
- **Partitions and interruptible regions are frames.** `umlPartition` and
  `umlInterruptibleRegion` in `GROUP_STYLES`, drawn by `canvas/groupStyles.ts` (category "UML").
  "Arrange" lays out each lane on its own, as any frame, then packs the lanes side by side
  (`canvas/lanes.ts`, `arrangeWithGroups` in `DiagramEditor.vue`): a step of the app, not of the
  engine.
- **Writers see the frames.** `diagramOfView` gives a view drawn in a notation its frames
  (`Diagram.frames`, outer first, written only); the C4 formats read none back.
- **PlantUML is structured, the graph is not.** `uml/plantumlActivity.ts` walks the flows from
  each initial node: a decision becomes `if`/`else` (`switch` with more branches), a fork (or an
  action with several flows out) `fork`/`fork again`, ending where the branches meet again (a
  merge or a join, else the nearest node most branches reach; never a final node). Lanes are
  named first, as PlantUML wants them. A flow it cannot place (a loop, a jump into another
  branch) is a comment. Checked with PlantUML 1.2025.4.
- **Mermaid writes a flowchart** (`uml/mermaidActivity.ts`): each node in Mermaid's shape for it,
  each frame a subgraph, guards on the arrows. The import reads it back as boxes, not as UML.
