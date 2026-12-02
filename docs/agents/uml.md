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
| The ends of a relationship: triangles, diamonds, arrows, multiplicities | `canvas/umlEnds.ts`, `canvas/ConnectionEdge.vue` |
| A state machine's vertices, their signs and sizes, a transition's parts and label (J105) | `uml/state.ts` |
| A view's state machine nested, its regions; the tree the text formats write | `uml/stateView.ts`, `uml/stateTree.ts` |
| Mermaid `stateDiagram-v2` both ways; PlantUML's state diagram | `uml/mermaidState.ts`, `uml/plantumlState.ts` |
| The library "UML state", the new outlines, the fields of a transition | `canvas/kinds.ts`, `canvas/shapes.ts` (`STATE_SHAPES`), `canvas/ConnectionEdge.vue` |

## The state machine diagram (J105)

- **Vertices are boxes.** `State`, `FinalState` and `Pseudostate` (with its `kind`: initial,
  choice, fork, join, shallow and deep history, entry and exit point, terminate) are metaclasses
  of `uml` beside the classifiers (`UML_ELEMENT_METACLASSES`). A pseudostate and a final state
  are drawn by their outline (`vertexShape`; the initial one reuses `filledCircle`, a choice
  `diamond`) on a small card (`vertexSize`), their name read out, not shown.
- **A transition** is a UML relationship with `trigger`, `guard` and `effect`, no ends. Its
  label is what they say, `trigger [guard] / effect` (`transitionLabel`): the model writes it
  when the parts change, and reads the parts from a label (`parseTransitionLabel`).
- **A self-transition** is a connection from a card to itself: `connectable` allows it on any
  view but a flow; the line is drawn by leaving the card and coming back onto it (the card takes
  the drop only then), and the layout engine loops it out of a free corner (`route` in
  `api.rs`).
- **A composite state** is a state with states inside it: it opens like any box, onto a view
  with the notation `umlState`. Its **regions** are the frames on that view (`add_region` for
  an agent); a frame in a frame belongs to its top one's region.
- **Written nested.** Mermaid and PlantUML write the states inside each composite state from the
  view inside it (`stateDiagramOfView`; `DiagramElement.region`), `[*]` for the initial and
  final states of a region; D2 and the pictures write the view as it is drawn.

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

