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
  generalizations, an abstract operation in a concrete class: those are hints (UML 2/15, below).
- **A notation is a hint.** `View.notation` (`VIEW_NOTATIONS`) picks the library "Add shape"
  opens on (`NOTATION_LIBRARY`) and the export's dialect (Mermaid writes a `classDiagram` for
  `umlClass`, PlantUML its class diagram). It never limits what a view holds. UML's hints follow
  the `uml` data, not the notation: a class on a view of no notation is checked too.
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
| UML's rules as hints (`UML_RULES`, registered beside C4's) | `uml/hints.ts` |
| D2: a classifier as `shape: class`, a relationship as a block with its arrowheads, both ways | `diagram/d2.ts` |
| The SVG and PNG: a classifier's compartments, the ends of a relationship | `apps/web/src/export/svg.ts` (`umlCard`, `umlEndMarks`) |
| The form's rows, the kinds a connection's form offers, each end's navigability | `apps/web/src/components/canvas/umlForm.ts`, `UmlRowsField.vue` |
| A classifier's card, its measure | `canvas/ObjectNode.vue`, `canvas/cardRoom.ts` (`.object-card.is-uml` in `main.css`) |
| The ends of a relationship: triangles, diamonds, arrows, multiplicities | `canvas/umlEnds.ts`, `canvas/ConnectionEdge.vue` |

An aggregation's diamond is kept on the end of the whole (`UmlEnd.aggregation`), where it is
drawn; the metamodel keeps it on the other member end, so the XMI export moves it there.

## UML's rules as hints

`UML_RULES` (`uml/hints.ts`) is a rule set of the engine of hints (J87, `diagram/hints.ts`): on
while a box carries `uml` data, it checks those boxes and the UML connections between two of
them, and never refuses anything. Each rule names the constraint of UML 2.5.1 it stands for:

| Rule | Said when | On |
| --- | --- | --- |
| `uml.generalization-cycle` | a classifier is its own ancestor (`no_cycles_in_generalization`), with the shortest way round | each classifier in the cycle |
| `uml.multiplicity` | a multiplicity does not parse, its lower bound is above its upper one, or its upper one is 0 | the box (attribute, parameter) or the connection (end) |
| `uml.abstract-operation` | a class that is not abstract has an abstract operation | the class |
| `uml.interface-attribute` | an attribute of an interface is neither static nor read-only | the interface |
| `uml.duplicate-feature` | two attributes of one name, or two operations of one name and the same parameters (`members_distinguishable`) | the classifier |
| `uml.composite-multiplicity` | a composite end, where the diamond is, has an upper bound above 1 (`multiplicity_of_composite`) | the connection |

- An overload (one name, other parameter types or directions) is no hint, nor an attribute and an
  operation of one name: UML tells those apart (`isDistinguishableFrom`).
- One hint per offending feature, end or name: a rule can say two things of one box. "Ignore here"
  ignores the rule on that element (`hintKey`), so both.
- A slice with a diagram of its own adds its rules as functions in `uml/hints.ts`, in
  `UML_RULES.rules`, with their tests in `uml/__tests__/hints.spec.ts`.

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

