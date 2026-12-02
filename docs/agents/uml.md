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
| A sequence diagram: the interaction, its changes and events, its view | `uml/interaction.ts`, `uml/interactionEvents.ts`, `uml/sequenceDiagram.ts` |
| Where its heads, rows, activations and fragments stand | `uml/interactionLayout.ts` |
| Its Mermaid (both ways), PlantUML and D2 | `uml/mermaidSequence.ts`, `uml/plantumlSequence.ts`, `uml/d2Sequence.ts` |
| On the canvas, beside it, in the picture | `canvas/InteractionLayer.vue`, `InteractionPanel.vue`, `export/interactionSvg.ts` |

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


## The sequence diagram (J107)

An interaction (`uml/interaction.ts`) is the view's own, as a flow is (J13): `View.interaction`
on an added view in the notation `umlSequence`, made by `interactionAdded` (`create_interaction`).

- **Lifelines are cards.** `Interaction.lifelines` lists boxes of the view, left to right; a box
  added to the view is one, a card deleted there takes its lifeline and the messages to and from
  it along (`keptInteractions`, run by `applyEvent` after every change, as the steps of a flow are
  kept). So a lifeline is selected, deleted, dragged (to another column: `lifelineMoved`) and
  touched as any card, and a message can name an operation of its box's class.
- **What happens is a tree, as in UML.** `Interaction.fragments` holds, in order, messages and
  combined fragments; each operand of a fragment holds its own. A message's row is its place when
  the tree is read top down (`placedMessages`, `interactionMessages`); `moveMessage` puts it at a
  row, where it joins the operand of the message it lands on. A `ref` is a fragment without
  operands that names another interaction in `text`.
- **Activations are derived** (`interactionLayout`): a synchronous call opens one on its receiver,
  the receiver's reply closes it, a destroy closes all of its lifeline.
- **A message's `connection` is optional** (a C4 flow's step must have one). `operation` is a name
  only: the MCP tools refuse one the receiver's class lacks, the model keeps whatever it is given.
- **Its own layout, not TALA's**: `uml/interactionLayout.ts`, pure, for the canvas
  (`canvas/InteractionLayer.vue`, the heads are Vue Flow's cards) and the export (`Scene.lifelines`,
  the messages as connectors, `Scene.interaction` drawn by `export/interactionSvg.ts`).
- **Formats**: Mermaid's `sequenceDiagram` both ways (`uml/mermaidSequence.ts`, using what
  `diagram/sequence.ts` writes for a flow); D2's `sequence_diagram` and PlantUML's sequence
  diagram, written only (`uml/d2Sequence.ts`, `uml/plantumlSequence.ts`). `Diagram.interaction`
  carries it, by the elements' ids; the import reads it into the sequence diagram that is open,
  its participants the boxes of their names (`importInteraction`).

For the slices that build on it: a communication diagram (UML 7/15) is the same interaction drawn
another way, as a flow has two styles (J97); a timing diagram (UML 13/15) puts its bands where
`interactionLayout` puts the columns; an interaction overview (UML 14/15) gives a `ref` the id of
the view whose interaction it names. An interaction is addressed by the id of its view.
