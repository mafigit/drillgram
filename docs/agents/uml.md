# UML

UML 2.5.1 comes in slices (the issues "UML 1/15" to "UML 15/15"): the notation of its 14
diagrams and XMI 2.5.1. No MOF reflection, no fUML. The first slice (J89) is the class diagram,
the third (J104) the use case diagram.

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
- **One list of metaclasses for each side.** A box's metaclass is one of `UML_METACLASSES`: the
  classifiers (`UML_CLASSIFIERS`, `isClassifier`: drawn with compartments, written as classes),
  then what each diagram brings from a file of its own (a state machine's vertices, `state.ts`; an
  activity's nodes, `activity.ts`). What a box opens as goes by its metaclass too (`OPENS_AS`).
  A connection's is one of `UML_CONNECTION_METACLASSES`: the relationships (`UML_RELATIONSHIPS`),
  then each diagram's own (a transition, an activity's flows). `CONNECTION_PARTS` says which parts
  each connection metaclass has (ends, an extension point, a trigger, a guard, an effect,
  interrupting): `tidyUmlConnection`
  keeps those and drops the rest, `umlConnectionProblem` checks the form of whatever is there. A
  slice adds its metaclasses there and its parts to the table; nothing else asks which metaclass
  a connection is to know what it keeps. A box's parts are `ELEMENT_PARTS`'s alike (a
  pseudostate's kind, a port's type, an object's classifier and slots, a profile's `applied`):
  `tidyUmlElement` keeps those, the form offers them (`elementHas`), `umlElementProblem` says
  "only a port or a property has a type" of one on another metaclass; a box's tagged values follow
  its stereotypes, not its metaclass. The keyword a line says («include», «deploy», «apply»)
  is `CONNECTION_KEYWORD`'s, the outline a box gets by its metaclass (a 3D box, a folder)
  `METACLASS_SHAPE`'s: one table each.
- **A form keeps what it has no field for.** A form opened and saved with nothing typed changes
  nothing: a package's or a use case's visibility, the features an import gave what is no classifier,
  stay while the metaclass does (`umlOfForm`), and a row as it was keeps the feature it was made
  from. Another metaclass picked in the form drops them, as "Change kind…" drops what the new kind
  has not (J122). The outline is set by a pick of a metaclass, never by opening the form. A class or a constraint
  drawn as a sticky note has the form of its kind, and a class so drawn keeps its name on saving: a
  note, named by its text (J69), is a box that is nothing in UML or SysML. Held by
  `components/__tests__/boxFormKeeps.spec.ts` for every metaclass, and on the corpus by the core's
  `formsKeep.spec.ts`.
- **Which tab offers what is the library's to say.** The model's lists say what a box can be, not
  where it is offered: each UML library lists its metaclasses in its order
  (`UML_LIBRARY_METACLASSES` in `canvas/kinds.ts`; the state machine's and the activity's have
  lists of their own), and the form of a box offers the same, grouped by library
  (`UML_METACLASS_GROUPS`). A slice puts its metaclasses in its library's list, never a slice of
  `UML_CLASSIFIERS` or a filter of it.
- **UML only where it is in use (J117).** The app is for C4 and free drawing first. A UML
  control shows only on a view whose notation is UML's (its own or `drawnIn`, the one it takes
  on), or on a box or line that already has `uml` data (a line also when an end has it);
  workspace-wide entries ("New sequence
  diagram", XMI export) only where the workspace uses UML (`usesUml` in `lib/umlInUse.ts`).
  Elsewhere UML is reached on purpose: a UML notation, a shape of a UML library, File ▸ Import ▸
  XMI. A new UML control follows the same rule; the MCP tools are not the UI and offer UML
  everywhere. On a C4 view UML's libraries are no tabs of "Add shape", even when picked last (but
  once picked under "More libraries" while it is open), nor are SysML's (J140); SysML v2 is a layer of its
  own, [sysml.md](sysml.md), and its notation is no UML one (`isUmlNotation`).
- **A notation is a hint.** `View.notation` (`VIEW_NOTATIONS`) picks the library "Add shape"
  opens on (`NOTATION_LIBRARY`; a view without one takes the nearest up the boxes,
  `effectiveNotation`, J93) and the export's dialect (Mermaid writes a `classDiagram` for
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
- **XMI is written per metaclass, for any view, and read back.** `xmiFormat` (`diagram/xmi.ts`,
  issues #36 and #37) is a `DiagramFormat`: any view but a flow becomes a `uml:Model` of XMI 2.5.1.
  Each box and relationship goes to the first mapping of `XMI_MAPPERS` that takes it; what is alike
  for all (C4's kinds as stereotypes of the profile C4 in the file, a box's stereotypes, its
  description, the ids, what only Drillgram reads back in `xmi:Extension`) is `diagram/xmi.ts`'s.
  Nothing of UML or C4 is lost: `parse` gives back the same `Diagram` (`uml/xmiRead.ts`); SysML's
  data, which is no UML, is left out ([sysml.md](sysml.md), `withoutSysml`). It reads other
  tools' XMI as far as Drillgram has the same, with a report of what it left out.
- **Valid by a structural check, not OMG's files.** OMG's machine-readable files (UML.xmi,
  XMI.xsd) are under OMG's own terms, on no list of ours ([licences.md](licences.md)), so none is
  in the repository. `uml/testing/xmiSchema.ts` (`xmiProblems`) checks a file against the rules of
  XMI 2.5.1 and UML 2.5.1 for the metaclasses the export writes; the unit tests and J108 run it.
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
| UML's rules as hints (`UML_RULES`, registered beside C4's); each later slice's in a file beside it, what they say alike | `uml/hints.ts`, `uml/structureHints.ts`, `uml/instanceHints.ts`, `uml/overviewHints.ts`, `uml/profileHints.ts`, `uml/hintParts.ts` |
| D2: a classifier as `shape: class`, a relationship as a block with its arrowheads, any other box's and line's UML drawn where D2 can and kept in comments (`# UML …`), both ways (issue #42, below) | `diagram/d2.ts` |
| The SVG and PNG: a classifier's compartments, the ends of a relationship | `apps/web/src/scene/drawing.ts` (`umlCard`, `umlEndMarks`), written as SVG by `export/svg.ts` |
| The form's rows, the kinds a connection's form offers, each end's navigability | `apps/web/src/components/canvas/umlForm.ts`, `session/boxFormMenu.ts` (what each kind asks), `UmlRowsField.vue`; for the native apps `packages/core/src/session/forms/uml.rs` |
| A classifier's card, its measure | `scene/drawing.ts`, `canvas/cardRoom.ts` (`.object-card.is-uml` in `main.css`, for what it measures) |
| The activity: its nodes and flows, the size of a control node, what a node opens as (J106) | `uml/activity.ts` |
| The activity in PlantUML and as a Mermaid flowchart | `uml/plantumlActivity.ts`, `uml/mermaidActivity.ts` |
| An activity on the canvas: the signs, the rake, the lanes packed side by side | `canvas/activityNodes.ts`, `canvas/lanes.ts`, `scene/drawing.ts` |
| The ends of a relationship: triangles, diamonds, arrows, multiplicities | `canvas/umlEnds.ts`, `scene/drawing.ts` |
| The use case diagram: an include's and an extend's keyword; its PlantUML | `uml/useCase.ts` (`umlLineKeyword`), `uml/plantumlUseCase.ts` |
| Which card is drawn as a classifier, which in its own look (an actor that is a person, a use case) | `canvas/umlForm.ts` (`drawnAsClassifier`) |
| A sequence diagram: the interaction, its changes and events, its view | `uml/interaction.ts`, `uml/interactionEvents.ts`, `uml/sequenceDiagram.ts` |
| Which operations a message to a lifeline calls, for the editor's form and an agent alike: an object's its class's, with those inherited (`callableOperations`) | `uml/instanceSpecifications.ts` |
| Where its heads, rows, activations and fragments stand | `uml/interactionLayout.ts` |
| Its Mermaid (both ways), PlantUML and D2 | `uml/mermaidSequence.ts`, `uml/plantumlSequence.ts`, `uml/d2Sequence.ts` |
| On the canvas, beside it, in the picture | `scene/interactionDrawing.ts`, `canvas/itemInHand.ts`, `InteractionPanel.vue` |
| The interactions of a workspace, by their ids: kept, moved out of an old view, checked | `uml/interactions.ts` |
| A communication diagram (J112): which view is one, the numbers by nesting, its lines; its PlantUML and Mermaid flowchart; what its lines cannot say, in D2's and Mermaid's comment, and the interaction read back (#44) | `uml/communication.ts`, `uml/plantumlCommunication.ts`, `uml/mermaidCommunication.ts`, `uml/communicationText.ts` |
| The notations that draw an interaction, what each is called (J107, J112, J115) | `uml/interactionViews.ts` (`INTERACTION_NOTATIONS`, `interactionNotation`) |
| A timing diagram (J115): its state changes, constraints and timelines, their events; its bands; its PlantUML | `uml/timing.ts`, `uml/timingEvents.ts`, `uml/interactionLayout.ts` (`timingLayout`), `uml/plantumlTiming.ts` |
| On the canvas, beside it, in the picture | `scene/timingDrawing.ts`, `canvas/itemInHand.ts`, `TimingPanel.vue` (in `InteractionPanel.vue`) |
| An interaction overview (J116): its nodes, the view that draws an interaction (`viewOfInteraction`); opening a node or a ref (`interactionOpened`, `interactionViewOf`); its PlantUML | `uml/interactionOverview.ts`, `uml/interactionOverviewEvents.ts`, `uml/plantumlInteractionOverview.ts` |
| On the canvas: a node's frame and pentagon, an inline interaction's lines, the interactions a form or a ref offers | `canvas/interactionNodes.ts`, `scene/drawing.ts`, `AddObjectForm.vue`, `InteractionPanel.vue` |
| A state machine's vertices, their signs and sizes, a transition's parts and label (J105) | `uml/state.ts` |
| A view's state machine nested, its regions; the tree the text formats write | `uml/stateView.ts`, `uml/stateTree.ts` |
| Mermaid `stateDiagram-v2` both ways; PlantUML's state diagram | `uml/mermaidState.ts`, `uml/plantumlState.ts` |
| The library "UML state", the new outlines, the fields of a transition | `canvas/kinds.ts`, `canvas/shapes.ts` (`STATE_SHAPES`), `canvas/LineForm.vue` |
| A component diagram and composite structure: the metaclasses, `ELEMENT_PARTS`, where a port goes on its box's border (J109) | `uml/component.ts` |
| A port added and kept on its box's border on every view, on the frame inside its box (`withPorts`, `framePorts`, `frameOfView` in `diagram/workspace.ts`); its PlantUML | `uml/ports.ts`, `uml/plantumlComponent.ts` |
| On the canvas: the component's icon, lollipops and sockets, the ball and socket, the key's signs | `canvas/componentNodes.ts`, `scene/drawing.ts` |
| The deployment, package and object diagrams (J110): their metaclasses, an object's slots, what OCL reads of the objects | `uml/deployment.ts`, `uml/packageDiagram.ts`, `uml/instance.ts`, `uml/instanceSpecifications.ts` |
| Their PlantUML | `uml/plantumlDeployment.ts`, `uml/plantumlPackage.ts`, `uml/plantumlObject.ts` |
| The keyword on a line, the outline a metaclass gives a box | `uml/model.ts` (`CONNECTION_KEYWORD`, `METACLASS_SHAPE`, `umlShape`) |
| On the canvas: the library "UML deployment", the 3D box, an artifact's sign, an object's card and form | `canvas/structureShapes.ts`, `canvas/shapes.ts` (`DEPLOYMENT_SHAPES`), `scene/drawing.ts`, `AddObjectForm.vue` |
| A profile: its metaclasses, what a workspace's profiles are (`profilesOf`), which are offered where (`stereotypesAvailable`), which stereotype a name means (`stereotypeFor`), a tag's type (`tagValueProblem`) | `uml/profile.ts` |
| An agent's `define_stereotype` as one event (`stereotypeDefined`); a profile's hints | `uml/profileEvents.ts`, `uml/profileHints.ts` |
| The library "UML profile", the form's stereotypes and tags, the compartment of tagged values | `canvas/kinds.ts`, `AddObjectForm.vue` (`CANVAS_STEREOTYPES`), `canvas/umlForm.ts` (`taggedValueRows`) |
| OCL (J113): the parser on Chevrotain, positions by line and column (`parseOcl`, `oclProblemText`) | `uml/ocl.ts` |
| OCL's evaluator: its values, three-valued logic, collections, iterators (`evaluateOcl`, `oclTruth`) | `uml/oclEvaluate.ts` |
| A world with layers: the definitions (`def:`) of its constraints, the state the calls left (`layered`); which definitions there are and which are not read (`definitionsOf`) | `uml/oclLayers.ts`, `uml/oclDefinitions.ts` |
| What OCL reads of a workspace: the objects (M1), the boxes as instances of their metaclasses (M2), a stereotype's instance | `uml/oclModel.ts` |
| A constraint: the metaclass, its name and its text in braces, its clauses read off its words (`constraintClauses`); adding one to a box or a connection (`addConstraint`, `addConnectionConstraint`, `constraintAdded`) | `uml/constraint.ts`, `uml/constraints.ts` |
| The checks, kept per model and interactions (`checkConstraints`); pre- and postconditions at calls, in order, refs walked into, invariants again after each call, and initial values at create messages (`callChecks`); OCL's rule set (`OCL_RULES`); a constraint in XMI | `uml/oclCheck.ts`, `uml/oclCalls.ts`, `uml/oclHints.ts`, `uml/xmiConstraint.ts` |
| On the canvas: "Add constraint" on a card and in a line's form, the note's text, the dashed line to a line, the form's field and where it does not parse | `session/boxMenus.ts` (`cardAdds`, `lineAdds`), `canvas/cardMenu.ts`, `canvas/LineForm.vue`, `canvas/notes.ts` (`tetherToLine`), `AddObjectForm.vue`, `canvas/umlForm.ts` (`constraintProblem`) |

An aggregation's diamond is kept on the end of the whole (`UmlEnd.aggregation`), where it is
drawn; the metamodel keeps it on the other member end, so the XMI export moves it there.

## The use case diagram (J104)

- **An actor and a use case are classifiers** (`UML_CLASSIFIERS`): a box with the metaclass
  `Actor` or `UseCase`. The UML library makes an actor a C4 person (UML allows the person look
  beside the stick figure) and a use case a box with the shape `circle`, which is drawn as an
  oval as wide as its card: a second outline that draws the same would be no new shape. Any other
  box that is an actor or a use case is drawn as a classifier with «actor» or «useCase», as UML
  allows too (`drawnAsClassifier`). Neither has compartments in its form.
- **The subject is the box the view is inside.** Its frame is the subject's frame, its parts the
  use cases; an actor stands outside it (put there with "Add existing object", or brought by a
  connection). There is no `subject` field: the box model's parent says it.
- **Include and extend are relationships** (`UML_RELATIONSHIPS`): dashed, an open arrow at the
  target, their keyword as the label (`umlLineKeyword`, put before the connection's own label
  where the canvas and the export say what a line says). An extend may name its extension point
  (`UmlConnection.extensionPoint`, kept on an extend only by `tidyUmlConnection`); it is a
  name, not checked against the use case. Generalization between actors and between use cases
  is the class diagram's.
- **Its hints** (UML 2/15, #42): a use case outside its subject (`uml.use-case-subject`), an actor
  with no association with a use case (`uml.actor-association`), an association of an actor with
  another actor or an interface (`uml.actor-association-end`), between two use cases of one
  subject (`uml.use-case-association`), an include or an extend that does not join two use cases
  (`uml.include-extend`). An extension point on what is no extend needs none: tidying drops it.

## The state machine diagram (J105)

- **Vertices are boxes.** `State`, `FinalState` and `Pseudostate` (with its `kind`: initial,
  choice, fork, join, shallow and deep history, entry and exit point, terminate) are metaclasses
  of `uml` beside the classifiers (`UML_METACLASSES`), but no classifiers (`isClassifier`): no
  compartments. A pseudostate and a final state
  are drawn by their outline (`vertexShape`; the initial one reuses `filledCircle`, a choice
  `diamond`) on a small card (`vertexSize`), their name read out, not shown.
- **A transition** is a connection metaclass beside the relationships (`UML_TRANSITIONS` in
  `UML_CONNECTION_METACLASSES`) whose parts are `trigger`, `guard` and `effect`, no ends
  (`CONNECTION_PARTS`). Its
  label is what they say, `trigger [guard] / effect` (`transitionLabel`): the model writes it
  when the parts change, and reads the parts from a label (`parseTransitionLabel`).
- **A self-transition** is a connection from a card to itself: `connectable` allows it on any
  view but a flow and a sequence diagram; the line is drawn by leaving the card and coming back onto it (the card takes
  the drop only then), and the layout engine loops it out of a free corner (`route` in
  `api.rs`).
- **A composite state** is a state with states inside it: it opens like any box, onto a view
  with the notation `umlState`. Its **regions** are the frames on that view (`add_region` for
  an agent); a frame in a frame belongs to its top one's region.
- **Written nested.** Mermaid and PlantUML write the states inside each composite state from the
  view inside it (`stateDiagramOfView`; `DiagramElement.region`), `[*]` for the initial and
  final states of a region; D2 and the pictures write the view as it is drawn.

## XMI

| What | Where |
| --- | --- |
| The file: the model, the profiles, stereotypes applied, descriptions, Drillgram's extension, the mappings (`XMI_MAPPERS`) | `diagram/xmi.ts` |
| What a mapping is given and gives (`XmiMapper`, `XmiContext`, `XmiNode`), the XML, multiplicities, ids | `uml/xmiWrite.ts` |
| The class diagram's mapping: classifiers, features, relationships, and what is no UML element | `uml/xmiClass.ts` |
| A package as a `uml:Package`, with the profile applications of its «apply» lines | `uml/xmiPackage.ts` |
| Each later diagram's mapping: actors and use cases, includes and extends; a state machine; an activity; a sequence diagram's interaction; components, ports, parts and connectors; nodes, artifacts and their lines; objects and links; packages' imports and merges and what stands in a package | `uml/xmiUseCase.ts`, `xmiState.ts`, `xmiActivity.ts`, `xmiInteraction.ts`, `xmiStructure.ts`, `xmiDeployment.ts`, `xmiObject.ts`, `xmiPackageImport.ts` |
| What a mapping asks of a box or a line before it takes it (`hasOnly`, `connectionHasOnly`) | `uml/xmiParts.ts` |
| What a mapping has no place for, as a class or a dependency with its metaclass kept | `uml/xmiUnmapped.ts` |
| Reading: Drillgram's own file exactly, other tools' as far as it goes, the report (`readXmiDiagram`, `XmiReport`, `xmiReportText`) | `uml/xmiRead.ts` |
| The file as a tree whatever its namespaces; an interaction read; the layout (UMLDI, Enterprise Architect's diagrams) | `uml/xmiDom.ts`, `uml/xmiReadInteraction.ts`, `uml/xmiReadLayout.ts` |
| Tool files made up for the tests (Enterprise Architect, Papyrus, MagicDraw; a timing diagram as Papyrus writes one and an interaction overview as MagicDraw does, #42), the diagrams of each slice | `uml/testing/xmiFlavours.ts`, `uml/testing/xmiDiagrams.ts` |
| The structural check of a file, for the tests (`xmiProblems`, `readXmi`) | `uml/testing/xmiSchema.ts` |
| The profiles: `uml:Profile`s, their stereotypes and extensions, the instances of a stereotype with their tagged values (`planProfiles`) | `uml/xmiProfile.ts` |
| OCL constraints: a `uml:Constraint`, a namespace's `ownedRule` or the model's, its OCL a `uml:OpaqueExpression` | `uml/xmiConstraint.ts` |
| The layout: the view as a diagram of UMLDI, its boxes shapes, its lines edges (`umlDiagramInterchange`, `DIAGRAM_KINDS`); what the editor draws (`Diagram.layout`, `diagramOfView(…, drawn)`) | `uml/xmiDiagramInterchange.ts`, `diagram/model.ts`, apps/web `drawnView` |
| An independent reader of the files: Eclipse UML2 on EMF, with OMG's UMLDI, DI and DC (#43, below); the samples it reads | `deploy/xmi-check/` (`check`, `Dockerfile`, `XmiCheck.java`), apps/web `lib/__tests__/xmiSamples.spec.ts` |

How the file is made, so that it reads back (#37):

- **Ids stay.** A box's is its id; a relationship's its ends', `Customer.to.Order` (`.2` for the
  second between the same two): the import reads the ends from it; a feature's its box's and its place, `Order.attribute.2`,
  `Order.operation.1.parameter.1`, `.return`, `.lower`, `.upper`; what the file needs besides has
  a `-`, which none of those can have (`drillgram-model`, `drillgram-C4-Container`).
- **C4 in UML.** A box that is no UML element is a `uml:Class`; a relationship that is none a
  `uml:Usage`. Every kind but the plain box is a stereotype of the profile C4
  (`https://github.com/mafigit/drillgram/xmi/C4`) with the tags `technology`, `external` and
  `instances`; a relationship's technology is the tag of the stereotype `Relationship`, which is
  applied to every relationship that is no UML one too. A box's own stereotypes are those of a
  profile `Stereotypes` of the file; a name that is no XML name is made one, the name as given kept.
  A profile refers to a metaclass of UML by an `href` into OMG's `UML.xmi` that says it is a class
  (`xmi:type="uml:Class"`, `metaclassHref`): the properties that refer to it are typed by abstract
  metaclasses, and a reader makes the element it is told before it reads that file (#43).
  A stereotype a profile of the workspace defines is that profile's (UML 15/15, below).
- **Types.** A feature's type is the box of that name, else UML's primitive type, else a
  `uml:PrimitiveType` of its own in the package `Types` (`role="types"`).
- **Drillgram's extension** (`<xmi:Extension extender="Drillgram"><drillgram …/>`, version 1),
  on the element it is about: of the model, the level, the notation, the boxes and the
  relationships in their order (a generalization stands in its class) and the frames of the view
  whole (`frame`); of a box, `uml="none"`, its shape, fill,
  columns, `inside`, `region`, `attachedTo`, the name as given where its node says another (a stereotype's
  made an XML name); of a relationship, `uml="none"`, colour and line, the label of
  a generalization (it has no name), the ends of what is no association; of a feature or an end, a
  multiplicity whose bounds print otherwise (`1..1`) or that has none (`many`), an end said not
  navigable; the frame and the box around it, `role` and `members` (a frame is written as its box is
  in UML: `Boundary.uml`, which `diagramOfView` gives it). The title is the model's name.
- **A package** is a `uml:Package` (`xmiPackageMapper`, `uml/xmiPackage.ts`, first in
  `XMI_MAPPERS`), and its «apply» to a profile its `profileApplication`; what stands in it (`inside`,
  or a member of the frame of the view opened inside it) is its packaged element
  (`nestInPackages`), its imports and merges are its own (`xmiPackageImportMapper`). One with features, or one an association, a generalization or a realization
  touches (they join classifiers), is what no slice maps yet. A mapping is given the context when
  asked whether it takes a box or a line (`takesElement`, `takesRelationship`).
- **Each slice's mapping** (#37) writes its boxes and lines as UML has them: a `uml:Actor` and a
  `uml:UseCase` with its `subject` (the box it stands in), an include and an extend in their source,
  the extension point a `uml:ExtensionPoint`; one `uml:StateMachine` with its region, vertices,
  composite states' regions by name, entry and exit points as connection points, transitions with
  a `uml:Trigger` of a `uml:AnyReceiveEvent`, a guard it owns (`ownedRule`), an effect; one
  `uml:Activity` with its nodes (an action a `uml:OpaqueAction`, an object node a
  `uml:CentralBufferNode`; a call behavior action that names no behaviour calls an activity of
  its own of its name, `<id>-behavior`, as UML asks it to call one, #43), flows, partitions and
  interruptible regions (`interruptingEdge`); the
  diagram's `uml:Interaction` with lifelines representing its properties, messages of their sort
  between occurrences, combined fragments, `ref` a `uml:InteractionUse` (that refers to the
  interaction it names, J116; one that names none to an interaction of its own of its name,
  `<id>-refers`, which Drillgram's extension says is none of the workspace's, #43), a message on a
  gate (#45, below) with that end a `uml:Gate`, an `actualGate` of its interaction use or a
  `formalGate` of its interaction, named as the gate, the lifeline it reaches in Drillgram's
  extension (`gateLifeline`), a timing
  diagram's state invariants and time and duration constraints
  (J115, #42, below), and each interaction a node or a ref names written whole (#42); a `uml:Component`, ports
  and parts owned by their box (a part's port by the part's type), a connector with its ends (its kind, derived in
  UML, kept), every port composite as UML asks (`port_aggregation`); nodes nested, a manifestation in its artifact, a deployment in its node, a
  communication path; an object with its classifier and slots (`definingFeature`, the value an
  opaque expression as written), a link an instance of its association with a slot per end.
- **A part's ports and the connectors between ports** (#43, `uml/xmiStructure.ts`). In UML a port
  is a feature of a classifier (11.8.14): a part's ports are its type's. A part of no type with
  ports gets a `uml:Class` of the file's own in "Types", named as the part
  (`drillgram-part-type-<part>`, `XmiContext.partTypeOf`), which types it and owns its ports; its
  extension says `role="partType"`, so the part reads back with no type. Its connectors are
  `uml:Connector`s whose end names the part as `partWithPort`. The owner of a connector must own its
  roles, or the parts whose ports they are (`roles`, 11.8.10): between the ports of two boxes (two
  components on the Overview, a component's port and its frame's) no box does, so a `uml:Class` of
  the file's own, named after the diagram ("Orders context", unlike any box: UML asks the members
  of a namespace to be distinguishable), `drillgram-context`, has a part for each of the two boxes
  (`drillgram-context-<box>`, typed by the box), owns the connector, and each end reaches its port
  through its part. Its extension says `role="context"`; the import passes it by. A connector UML
  has no owner for (a port of one box and a part in another) is what no slice maps, and stays so
  (#44): its owner must own both roles, or the parts whose ports they are (`roles`, 11.8.10), and
  `partWithPort` reaches only a port (`role_and_part_with_port`). A part in another box is a role of
  that box alone, which owns no part for the box of the port; the class of the context reaches the
  part only through the box's port. Eclipse UML2 refused each way of writing it as a `uml:Connector`
  (2026-12-04: owned by the context, by the context with the part's box as `partWithPort`, by the
  part's box): "The owner of connector … must also own the connected roles or parts with ports".
  SysML's `NestedConnectorEnd` (a `propertyPath`) says it; UML 2.5.1 does not, and the file has no
  SysML. So it is a `uml:Dependency` from the port to the part, `metaclass="Connector"` in
  Drillgram's extension, read back as the connector it was.
- **What a mapping has no place for** (a use case with operations, a state with attributes, a port
  of a box that owns none, an association of a port, a link of no association, a connector UML has
  no owner for; any part a line's metaclass has not) is written by `xmiUnmappedMapper`
  (`uml/xmiUnmapped.ts`), last in `XMI_MAPPERS`: a box as a `uml:Class` with its features, a
  connection as a `uml:Dependency`, the metaclass and its parts in Drillgram's extension. A mapping
  asks `hasOnly`/`connectionHasOnly` (`uml/xmiParts.ts`) before it takes a box or a line. So no view
  makes the export fail, and nothing is lost.
- **A timing diagram** (J115, #42) is UML's, in the diagram's `uml:Interaction` (UML 2.5.1, 17.12
  and 8.4): a state change a `uml:StateInvariant` covering its lifeline, its invariant a
  `uml:Constraint` whose opaque expression is the state; when a thing happens (a state change, a
  message sent at its time, an end of a constraint) a `uml:TimeConstraint` of the interaction
  (`ownedRule`) on it, its `uml:TimeInterval` one `uml:TimeExpression` of a literal, the time. A
  duration constraint is a `uml:DurationConstraint` between two `uml:OccurrenceSpecification`s on
  its lifeline at its times, a time constraint a `uml:TimeConstraint` on one; its text `{t..t+3}`
  the bounds of its interval (`uml:Duration`s or `uml:TimeExpression`s of opaque expressions, `t`
  and `t+3`; `{t = 4}` one bound). The time expressions and durations are packaged in the model,
  as an interval only refers to them. The state invariants and occurrences stand among the
  messages in the order of time (at the time of a message, after it), so a tool that knows no
  times reads them in order. Drillgram's extension keeps a value lifeline's `timeline` and a text
  the bounds cannot say (`{ t }`). The structural check knows these metaclasses, and that
  `OccurrenceSpecification` is concrete in UML 2.5.1 (17.12.23).
- **The interactions a diagram names** (`Diagram.referred`, #42): `diagramOfView` gives each
  interaction an overview's node or a ref names, and those their refs name in turn, whole (its
  name the view's that draws it, the boxes of its lifelines); each is written as the diagram's is,
  a `uml:Interaction` of the id `drillgram-referred-<id>` with its lifelines, messages, fragments
  and timing, once. One it names but does not carry (not there, or empty) is written by its name
  only. A lifeline of one keeps the kind of its box (no box of the diagram) in Drillgram's
  extension.
- **The layout** (#42) is UML's diagram interchange (UMLDI, UML 2.5.1 Annex B, on DI and DC of OMG's
  Diagram Definition 1.1), positions and sizes only: no styles, no labels. The editor gives what it
  draws (`drawnView` in `DiagramEditor.vue`, by the ids of the workspace) to `diagramOfView`, which
  gives it by the diagram's ids as `Diagram.layout`; the export menu and MCP's `export_diagram`
  both do, so a file of either has it. Without it (a diagram not from the canvas) no diagram is
  written, as before. `umlDiagramInterchange` writes:
  - the view as one diagram at the root, of the kind its notation is (`DIAGRAM_KINDS`): class (C4
    and no notation too, which are classes with stereotypes), use case, state machine (showing the
    `uml:StateMachine`), activity (the `uml:Activity`), sequence (`UMLInteractionDiagram`
    `kind="sequence"`, the `uml:Interaction`), component, composite structure (the box the view is
    inside), deployment, package, object, profile. A kind whose behaviour the file lacks takes the
    next of its list, last a class diagram, which shows no element (`no_modelElement`): a
    communication diagram is an object diagram while no file has its interaction, an interaction
    overview the activity it is written as (the interactions its nodes call are in the file, each
    as `drillgram-referred-<id>`, but none is its own). A timing diagram gets no layout.
  - each box a `umldi:UMLShape` showing it with its `dc:Bounds` as drawn; the frame of the box the
    view is inside and the box around that are shapes of those boxes, with the shapes of their
    members inside; a port's shape is inside its box's, on its border where the canvas has it; a
    partition of an activity (a frame UML has an element for) a shape of that partition.
  - each line a `umldi:UMLEdge` showing its relationship, `source` and `target` the shapes of its
    ends, its `dc:Point` waypoints the points it is drawn along (from outline to outline), else
    from the middle of one box towards the other's.
  - a sequence diagram's lifelines as shapes of the `uml:Lifeline`s (head and line down, no shape of
    their boxes besides), each message an edge from lifeline to lifeline along its arrow, each
    combined fragment and ref a shape.
  - ids with a `-` (`drillgram-diagram`, `drillgram-shape-Order`, `drillgram-edge-A.to.B`).
- **Namespaces**: `xmlns:umldi="http://www.omg.org/spec/UML/20161101/UMLDI"` and
  `xmlns:dc="http://www.omg.org/spec/DD/20131001/DC"`, the `URI`s of the packages in OMG's files
  (`https://www.omg.org/spec/UML/20161101/UMLDI.xmi`, `https://www.omg.org/spec/DD/20131001/DC.xmi`,
  `…/DI.xmi`, read 2026-12-03), with the prefixes those files give (`org.omg.xmi.nsPrefix`). No
  element of DI itself is written (`UMLShape` and `UMLEdge` are DI's `Shape` and `Edge` in UMLDI's
  namespace), so `di` is not declared; a profile never takes `umldi`, `dc` or `di` as its prefix.
  UMLDI is what MagicDraw and Cameo write in their XMI 2.5.1 (as the made-up file of the tests,
  `CAMEO_XMI`); Papyrus keeps its own notation files and takes the model alone. The structural
  check (`xmiProblems`) checks the diagrams by the metaclasses and properties of OMG's files; an
  independent reader reads them too (below). No commercial tool (MagicDraw, Cameo) has opened one:
  there is no licence of one.

## An independent reader (#43)

`deploy/xmi-check/check` reads Drillgram's files with another implementation of UML than ours,
headless in a container that is thrown away, and fails on what it rejects:

- **The tool:** Eclipse UML2 5.5.3 (the release R202211161811 of 2022-11-16, the latest; its
  `XMI2UMLResource` reads OMG's XMI) on EMF 2.38 (ecore), 2.39 (ecore.xmi) and 2.40 (common), on
  Temurin's JDK 21, pinned by digest; jars from Eclipse's update site and Maven Central by their
  checksums (`deploy/xmi-check/Dockerfile`). Nothing of it is in the app or the repository (EPL-2.0).
- **The model:** read as UML2 reads OMG's XMI, then checked by EMF's `Diagnostician` with UML2's
  validator: multiplicities, references and their opposites, unresolved references, the attributes
  and elements of no property, and the constraints of UML that UML2 implements
  (`port_aggregation`, `roles`, `members_distinguishable`, a required `refersTo` or `behavior`).
  The file's profiles are defined (`Profile.define`) and its stereotype applications read and
  checked as their instances.
- **The diagrams:** OMG's own `UMLDI.xmi` (https://www.omg.org/spec/UML/20161101/UMLDI.xmi),
  `DI.xmi` and `DC.xmi` (https://www.omg.org/spec/DD/20131001/), fetched by their checksums, are read
  with UML2 and made Ecore (`UMLUtil.convertToEcore`), a reference to UML's `Element` one to UML2's;
  the file's diagrams are then read as their instances and checked by EMF the same way: their
  metaclasses, properties, multiplicities (with OMG's defaults), what they own and the type of what
  they show (`modelElement`). The OCL constraints of UMLDI and DI are not evaluated.
- **Where it differs from the file, said plainly:** UML2 5.5.3 knows UML 2.5 (namespace
  `…/UML/20131001`), not 2.5.1 (`…/20161101`): the check reads the file's UML namespace and its
  `href`s into UML 2.5.1 as 2.5's (2.5.1 revised 2.5's text and constraints, not its
  metaclasses). UMLDI makes `UMLDiagram` a `PackageableElement` of UML too; that generalization
  is left out of the Ecore made, as a class made at run time cannot extend UML2's, and UML's
  derived `ownedElement` would hide UMLDI's of that name. Two messages are UML2's, not the file's,
  and left out: UML2 splits `Activity::node` and `group` into an owned and an unowned list, and its
  own files write both (`node="…"` beside the nested nodes, which canonical XMI does not), so a
  node and the activity that holds it "do not refer to each other" in any file without that, UML2's
  own too; alike UMLDI's `ownedElement` and `owningElement`, which redefine DI's, for an element and
  the one it is nested in.
- **The command:** `deploy/xmi-check/check <file.xmi>…`, or `deploy/xmi-check/check --samples
  <image>` with the image of the check (`bin/docker-build -f apps/web/e2e/Dockerfile -t <image> .`):
  that writes the samples (apps/web `lib/__tests__/xmiSamples.spec.ts`: the diagram of every slice
  in `uml/testing/xmiDiagrams.ts`, without and with a layout, and a part of no type with a port;
  `DRILLGRAM_XMI_SAMPLES`) and reads them. It needs Docker and, to build, the network. Not part of
  `bin/ci-check`: run it when the XMI export changes.
- **What it found (2026-12-03), fixed since and checked by `xmiProblems` too:** ports not
  composite; an interaction use of no `refersTo` and a call behavior action of no `behavior`; a
  connector between the ports of two boxes owned by a box that owns one of them only; `href`s to
  UML's metaclasses without `xmi:type`, so the profiles' metaclass references did not resolve. Since,
  all 26 samples are read and valid.

## An XMI mapping for a new diagram

A slice that brings metaclasses of its own (states, actions, lifelines, constraints, profiles)
writes them in XMI so:

1. A file `uml/xmi<Diagram>.ts` with an `XmiMapper`: `takesElement` and `takesRelationship` take
   the boxes and relationships of its metaclasses (by `uml.metaclass`), `metaclass` names the one a
   box is written as, `write` gives the nodes of the model: each box's node has the box's id as its
   `xmi:id`, each relationship's `context.relationshipId(…)`. A relationship UML keeps in one of its
   ends gives that end's id as `owner`. A node can hold a whole behaviour (a `uml:StateMachine`
   with its region) with the boxes' nodes inside it. Features' types come from `context.typeOf`.
2. One line in `XMI_MAPPERS`, before the class diagram's mapping, which takes what has no UML data.
   It takes a box or a line only when it writes all of it (`hasOnly`, `uml/xmiParts.ts`).
3. Its metaclasses and their properties in `uml/testing/xmiSchema.ts` (`METACLASSES`), from UML
   2.5.1, with a test there that the check finds a mistake in them.
4. Its tests: its boxes and relationships in `diagram/__tests__/xmiMappings.spec.ts` (a diagram of
   it in `uml/testing/xmiDiagrams.ts`), valid by `xmiProblems`, and what UML has no place for in
   Drillgram's extension; the property tests (valid in `xmi.spec.ts`, read back equal in
   `xmiImport.spec.ts`) get its metaclasses.
5. Its reading (`uml/xmiRead.ts`): a metaclass it writes otherwise than Drillgram names it in
   `READ_AS`; for other tools' files its metaclasses in `BOX_METACLASSES` or
   `RELATIONSHIP_METACLASSES`, and how a line finds its ends there.
6. A new notation's diagram of UMLDI in `DIAGRAM_KINDS` (`uml/xmiDiagramInterchange.ts`, #42), with
   the behaviour it shows when UMLDI asks for one, and its line in `xmiLayout.spec.ts`.

## Reading XMI (#37, J114)

`readXmiDiagram(text, { interaction })` (`uml/xmiRead.ts`) gives the `Diagram`, the places of its
boxes and a report (`XmiReport`, in words `xmiReportText`); `xmiFormat.parse` gives the diagram.

- **Drillgram's own file** (its model says so in Drillgram's extension) comes back equal: the
  boxes and relationships the model's extension names, in their order, each from what UML says of
  it and what Drillgram kept, a relationship's ends from its id, the frames whole. Its layout (#42)
  places the boxes: each where its shape stood, with its size (`readOwnLayout`), so the editor
  spreads nothing that did not overlap (a card stuck on another, a port, is no reason to); the
  report says "laid out as in the file". Not read back: `Diagram.profiles` (written only; the
  workspace's profiles are read off its boxes) and `Diagram.layout` (its places come as
  `XmiRead.places`).
- **Other tools' files**, XMI 2.1 or 2.5 (`uml/xmiDom.ts` knows XMI's and UML's namespaces by their
  form, Eclipse's too, and a model at the root without `xmi:XMI`): every element of a metaclass
  Drillgram has is a box in the box around it (a package, a component, a state's region; a port is
  stuck on its box, a part composite of no association stands in it); a package around all is
  unwrapped. Each relationship between two boxes is a relationship (an association's ends by their
  types, Enterprise Architect's destination-first order turned; a pin's flow is its action's). A
  connector's end at a port reached through a part (`partWithPort`, #43) is that part's port: a
  box of the port's name stuck on the part, made once for each part and port, so the line runs
  between the ports on the right parts' borders; the type's own port stays on the type.
  Types and references as attributes, `xmi:idref` children or `href`s; Enterprise Architect's own
  types (`EAJava_String`) by their name; an unlimited bound `-1` is `*`. An element without
  `xmi:type` (Eclipse UML2 and Papyrus leave it out where the property's type is the element's) is
  the metaclass its property holds in UML's metamodel (`PROPERTY_TYPES` in `xmiDom.ts`: a
  `generalization`, a `transition`, a `region`; a `subvertex` a pseudostate when it says its kind,
  else a state). UML 2.0's `ownedMember` (Visual Paradigm) is read as a packaged element. Enterprise
  Architect's `provided` and `required` of a component are its provided and required interfaces,
  the realization or usage it draws to one no line. An id the file gives twice: the second element
  gets one of its own, a reference goes to the first, and the report counts it. XMI 1.x is refused
  in plain words. Reading grows with the file: what is looked up for each box or line (the
  interrupting edges, the stereotypes applied) is indexed once a file.
- **A constraint of a box** (`ownedRule`) in OCL, or in no language said, is a constraint (J113)
  stuck on it: its body, an invariant of its name (`inv positive: watts > 0`) unless it says its
  clauses itself. A rule of an operation (#42) is its precondition, postcondition or body, as the
  operation names it, under the operation's context (`context Account::withdraw(amount :
  Integer) : Integer` then `pre enough: amount <= balance`), stuck on its class. A constraint of a
  relationship (one that names it, or an association's rule) is a constraint on that
  relationship. A transition's guard stays its guard. An empty language is none said. **Read otherwise, and said:** a constraint in another language as a note stuck
  on it, a junction as a choice, a device as a node «device», a structured activity node as the
  nodes in it. **Skipped, and
  said:** an element of a metaclass Drillgram has not ("1 InformationFlow skipped: not supported"),
  a reception, what a profile holds besides its stereotypes (read where they are applied), the
  class Enterprise Architect writes for the end of a found or lost message (its extension's
  `MessageEndpoint`), a relationship whose end is no box read, an association of more than two
  ends, an interaction outside a sequence diagram (but those an overview calls, below).
- **Layout:** UMLDI's shapes (`umldi:UMLShape`, `dc:Bounds`) when the file has them, else
  Enterprise Architect's diagram geometry (`xmiReadLayout.ts`): the first diagram that shows a box
  places it, of any kind (a timing diagram and an interaction overview too, #42), with its size
  (#43); a port's shape drawn in a part's places none of the type's ports, which stand then on
  the side their connectors go to (#44, "A port is on every view its box is on" below). The editor puts
  each card there, spread until none lies on another, those without a place in a row under them
  (a port without one is the model's to place on its box);
  a card is as large as the file says (Drillgram's own and other tools' alike: `sizedByFile` in
  `DiagramEditor.vue`, the event's `places` with `width` and `height`, `View.sizes`), never smaller
  than its text needs, as a card resized by hand (J68); a card that has a size of its own (a port,
  a sticky note, a pseudostate, a control node: `ownSize`) keeps it. A frame is as large as what
  it holds. In another tool's file a box inside another (a package's class) comes onto that box's
  view where the file draws it, as they stand to each other there and as large as the file says,
  its text fitting (`XmiRead.inside`, `placesInside` in `apps/web` `lib/drawnPlaces.ts`); one the
  file does not place goes where there is room;
  a file without layout is arranged by the layout engine. The file is read in a worker (`apps/web`
  `workers/xmi.worker.ts`), as "Arrange" runs. The reader is `@drillgram/model/xmi-read`
  (`xmiReadEntry.ts`), apart from the model's index (J72): importing it puts it in place for
  `xmiFormat.parse`; the report is light (`uml/xmiReport.ts`).
- **Well-formed XML:** the parser (fast-xml-parser) takes what is none (an unclosed tag, an
  attribute twice), so `parseXml` (`uml/xmiDom.ts`) has its validator check every text first,
  the one the writer has just given too. The check is about a fifth of reading such a file back;
  leaving it out for the writer's own text (#44) was turned down: that is the app's code shaped
  for a test's speed, and it would keep the last export in memory. A slow round trip in a test
  saves elsewhere (verification.md).
- **An id** that is empty is none (#119): an element without one is told from others by itself, its
  own lines still start at it, nothing else can refer to it. A boundary without one in Drillgram's
  own file is refused: "This file has a boundary without an id: Shop".
- **An interaction** (`interaction: true`, which the editor asks when a sequence diagram is open,
  and without being asked from a file that holds nothing else, #42, which then comes in as a
  sequence diagram of its own, or a timing diagram, below): the file's first that no interaction
  use of the file refers to, its lifelines boxes of their names, its messages in the order of their
  sending occurrences (found through each message's `sendEvent` and `receiveEvent`, whatever the
  tool calls the occurrence: Enterprise Architect's `OccurrenceSpecification`, Visual Paradigm's
  `EventOccurrence`; one with an end on no lifeline skipped and said), its combined fragments and
  interaction uses; the report says how many messages it read. An interaction use is a `ref`
  that names the interaction it refers to (#43): that one and those its refs refer to in turn are
  read whole (`Diagram.referred`) and come in as sequence diagrams of their own beside the view,
  as an overview's do (`importNamedInteractions`, from `importInteractionAnywhere`); the refs
  brought in name them by their ids in the workspace, one the file links to none the interaction of
  its name (#45, The sequence diagram). A message on a gate keeps it (#45, The sequence diagram),
  its end there the lifeline at the other end of the message on the gate of its name across the
  border (as this interaction's lifeline of that name, else one added); one whose gate binds to
  nothing (no such gate, or a gate of a combined fragment) is skipped and said ("1 message skipped:
  on a gate that binds to no message"). An open sequence diagram that takes the
  interaction stays open.
- **A timing diagram** (#42, `xmiReadInteraction.ts`): an interaction whose lifelines have state
  invariants, or that a UMLDI diagram of the kind `timing` shows, read from a file of it alone, is
  a timing diagram (`notation: umlTiming`): imported, a timing diagram of its own beside the view,
  or into the timing diagram that is open. A state invariant is a state change of the lifeline it
  covers, its state what its invariant's specification says (else the state it constrains, else
  its name; one that says none is skipped and said, #119). A time constraint whose interval is one time (both bounds literals of one number)
  fixes when what it constrains happens; what none fixes follows the order of the file: a message
  one after what is before it (its time said when that is not its row), a state invariant or an
  occurrence at the time of what is before it, the first at 0. Every other time or duration
  constraint is a constraint of the lifeline its first element covers, from that element's time
  (to its second's, a duration), its text `{min..max}` of its bounds. Drillgram's own file is read
  the same way, its ids from the file's; one written before #42 keeps its timing in the extension
  and is read from there. Asked for a sequence diagram, the interaction comes in with its timing.
- **An interaction overview** (#42): an activity whose call behavior actions call interactions
  (`behavior`) is one (`notation: umlInteractionOverview`): such an action is an inline
  interaction when its activity owns the interaction (`ownedBehavior`), else an interaction use,
  naming it by the interaction's id; each interaction called is read whole into `Diagram.referred`
  and not reported as skipped. Imported, each comes as a sequence diagram of its own beside the
  view (`importNamedInteractions`, one `diagramImported`: "Imported 4 objects and 2 sequence
  diagrams"), its lifelines the boxes of their names, and the nodes and refs name them by their ids
  in the workspace. Drillgram's own overview comes back so too.
- **MCP:** `import_diagram` with the format `xmi` answers with `report`.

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
| `uml.use-case-subject` | a use case stands in no box, so has no subject (info); or it is drawn on a use case diagram (`umlUseCase`) of another box than its subject (a warning on that view) | the use case |
| `uml.actor-association` | an actor has no association with a use case, neither its own nor one of an actor it specializes (info) | the actor |
| `uml.stereotype-metaclass` | a stereotype of a profile is applied to a box of a metaclass it does not extend, nor one that specializes it (12.3.3) | the box |
| `uml.tagged-value` | a tagged value does not fit the type of its tag (Integer, Boolean, Real, UnlimitedNatural), or names no tag of the stereotype | the box |
| `uml.profile-applied` | a stereotype's profile is applied neither to the workspace nor to the box or one it stands in (info) | the box |
| `uml.profile-metaclass` | a metaclass box names no metaclass of UML 2.5.1 (`UML_METACLASS_GENERALS`) | the metaclass |
| `uml.stereotype-constraint` | a box with a stereotype breaks one of the stereotype's OCL constraints (a warning), or it cannot be decided there (info, with the reason) | the box |
| `uml.actor-association-end` | an association joins an actor to what is no use case, component or class: another actor, an interface (Actor `associations`) | the association |
| `uml.use-case-association` | an association joins two use cases of one subject, the box both stand in (UseCase `no_association_to_use_case`) | the association |
| `uml.include-extend` | an include or an extend joins what is no use case (its `addition` and `includingCase`, `extendedCase` and `extension`) | the include or extend |
| `uml.port-owner` | a port stands in no box (info), or on a box with UML data that is no class or kind of one (a component, a node) and no part (Port `encapsulated_owner`) | the port |
| `uml.provided-interface` | an interface a box provides or requires is named by a box of the workspace that is no interface, and none of that name is one | the box |
| `uml.connector-end` | a connector ends at what is no part or port, nor a class or component drawn for its part (ConnectorEnd `role`) | the connector |
| `uml.assembly-interfaces` | an assembly's end that requires names no interface its end that provides names (both say some) | the connector |
| `uml.delegation-border` | a delegation joins no port of a box to a part or port inside that box (or a port of such a part), either way round | the connector |
| `uml.instance-classifier` | an object names a classifier the workspace has not (info), or a box of that name that is no classifier (InstanceSpecification `classifier`) | the object |
| `uml.slot-feature` | a slot names no attribute of the object's classifier or one it specializes (`defining_feature`), or two slots fill one attribute (`structural_feature`) | the object |
| `uml.slot-value` | a slot's value is no literal of its attribute's primitive type (`slotValue`: Integer, Real, UnlimitedNatural, Boolean) | the object |
| `uml.link-end` | a link ends at what is no object | the link |
| `uml.link-association` | a link between objects names no association (info), one the workspace has not, or one that joins other classes than the objects' (or those they specialize) | the link |
| `uml.device` | a box has «device» but is no node: UML's Device is a Node; a stereotype `device` of a profile of the workspace is the profile's | the box |
| `uml.interaction-node` | an interaction use or inline interaction names no interaction yet (info), or one the workspace does not have (InteractionUse `refersTo`) | the node |
| `uml.control-node-flows` | a flow comes into an initial node, goes out of a final node, more than one comes into a fork or goes out of a join or a merge (`no_incoming_edges`, `no_outgoing_edges`, `one_incoming_edge`, `one_outgoing_edge`) | the control node |
| `uml.decision-guards` | more than one flow out of a decision has no guard: either may be taken (info) | the decision |

A box is named by its metaclass in words, as the palette names it ("Use Case 'Pay'", "Object
'order1'", "Part 'engine'", "Inline Interaction 'Refund'": `metaclassName` in `uml/hintParts.ts`).
A person with no `uml` data is C4's: UML's rules say nothing of it, as of any box the rule set
does not own.

- An overload (one name, other parameter types or directions) is no hint, nor an attribute and an
  operation of one name: UML tells those apart (`isDistinguishableFrom`).
- One hint per offending feature, end or name: a rule can say two things of one box. "Ignore here"
  ignores the rule on that element (`hintKey`), so both.
- A rule names the element or the constraint of UML 2.5.1 it stands for, and says only what the
  form of the data shows: a name no box has is a name (an interface by its name alone, J109); what
  the specification leaves open (an activity without an initial node, an unguarded flow beside
  guarded ones) is no hint, and a missing thing the editor makes later (an interaction a node
  opens into) is `info`.
- A slice with a diagram of its own adds its rules as functions in `uml/hints.ts`, or in a file of
  its own beside it (`profileHints.ts`, #42's `structureHints.ts`, `instanceHints.ts`,
  `overviewHints.ts`, which all name boxes and lines with `uml/hintParts.ts`, never a copy of
  their own), listed in
  `UML_RULES.rules`, with their tests in `uml/__tests__/hints.spec.ts` and a J87 test that shows one.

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

## D2 (issue #42)

`d2Format` (`diagram/d2.ts`) writes any view's cards as D2 and reads back what it writes. D2 has no
UML of its own beyond `shape: class`, so it **draws what it can and keeps the rest in comments**,
which D2 does not draw:

- `# UML <metaclass>` in the block of every box that is no D2 class, and of a class whose keywords
  would say another metaclass (a class with the stereotype «interface»); in the block of a frame
  (the boundary) the box it stands for (a package, a component).
- `# UML {…}`: the parts of its `uml` data, as JSON, that the rest of the block does not say: all
  of them for a box that is no class; for a class those its label and fields do not (its
  visibility, tagged values, provided and required interfaces); for a line those its label,
  arrowheads and first comment do not (a flow's guard and interrupting, a connector's kind, a
  link's association, an import's visibility, an end its arrowhead cannot say whole).
  `"technology":null` on a line says its label ends in brackets of its own (a transition's guard
  alone, `[ready]`), which would otherwise be read as its technology.
- `# UML port of <box>`: the box a port stands on (`attachedTo`).
- `# UML note on <box>` (or `# UML note`, stuck on nothing): the box is a sticky note, a constraint
  among them, drawn as D2's `page`, UML's note, and the box it is stuck on (#43).
- `# UML constrained by <note>, …`: in the block of a line, the constraints on it
  (`Relationship.constraints`); a line that is no UML is written as a block for it (#43).
- `# UML drawn only`: a block D2 draws for the eye alone, not read back (#43): the dashed line
  from a note to the box it is stuck on, the lollipop of an interface a box provides (a circle 16
  across, the interface's name under it, `<box>-provides-<n>`, no element's id) and its line; the
  socket of an interface a box requires (`<box>-requires-<n>`) and an assembly's ball and socket
  (`<source>-assembly-<n>`) with their lines (#44, below).
- `# UML frame <style>`: the first line of the block of a frame of the view, `frame-<id>` (#44,
  below).
- `# UML drawn back`: in the block of an assembly, that it is written from its target to its
  source, its ends turned too, so that no layout turns its ball and socket round (#45, below).
- `# UML interaction {…}`: at the top, a communication diagram's interaction beyond its lines
  (#44, the communication diagram below).

Reading, a box's or a line's UML is what those say over what its label, fields and arrowheads say,
and its label without what it draws of that is the label of any box or line. What is drawn is drawn
as the canvas draws it (`drawnUml`, `drawnOnLine`; `endMark`, `umlDashed` in the app).

**What D2 has no shape for** (#44): D2 v0.7.1 has no half circle, as a shape or as an arrowhead
(it knows triangle, arrow, diamond, circle, box, cross and the crow's feet; `half-circle`,
`semicircle`, `socket`, `arc` are refused). It takes an image as a shape, and the image may be an
SVG in the file itself (`shape: image`, `icon: "data:image/svg+xml;base64,…"`): so a socket is
drawn as UML draws it, a half circle 16 across with the interface's name under it, left of its box
(`<socket> -- <box>`, as the canvas puts a required interface on a card's left side), and an
assembly as its socket with the ball in it (20 by 16) in the middle of its line, between two lines
drawn only, its label on the second; the connector's own block stays, for what it says, but is not
drawn (`style.opacity: 0`, which the reading takes). A picture cannot turn with its line: it opens
away from where its line comes from in D2's own layout, which runs from left to right
(`direction: right`) with dagre and ELK, so a socket's line comes from the right and an assembly's
from its source, which requires. What a box requires and what kind a connector is the comments
keep, as before.

**Cycles** (#45): dagre and ELK run every line from the box written first to the one written
second, and turn a line round only where it closes a cycle; they take `a <- b` differently (dagre
from b, ELK from a). D2 lets nothing else pin a line: no weight, no rank, no place of a box outside
TALA. A socket's line is the socket's only one, so no cycle passes through it. An assembly whose
target already leads to its source, along the other lines as the layouts take them (`drawnBack` in
`d2.ts`), is written from its target: its two lines drawn only and its own line run the other way,
its picture is turned (the ball on the left), and its own line says `# UML drawn back`, which the
reading takes to turn its ends back. So no cycle passes through any assembly, and the socket's
back faces the box that requires. Only where the other lines already join its two boxes both ways
is there a cycle whichever way it is written; there it is written as before, and a layout may still
turn it. `d2Uml.spec.ts` reads the lines of the written D2 as the layouts take them: two components
that require each other, an assembly with a dependency back, and any assemblies over lines without
a cycle of their own; laid out by D2 v0.7.1 with dagre and ELK, both cases stood wrong before and
stand between their boxes, facing them, now (2026-12-07).

**Frames** (#44): the frames of a view in a UML notation (`Diagram.frames`: an activity's
partitions and interruptible regions, any group) are D2 containers: a block `frame-<id>` with the
frame's name, its first line `# UML frame <style>`, its elements and the frames in it, written where
its first element stands. A partition is solid, an interruptible region dashed and rounded, any other
frame dashed. Everything in a frame is named by its way down (`"frame-g1"."Take"`). A frame stands
in the boundary when every element it holds is the boundary's; one that holds elements of both is
written at the top, and its elements come back outside the boundary. Read back, the frames are
`Diagram.frames` again (outer frames first, in the order they are written), and `importDiagram`
makes them frames of the view around the same cards, of their styles, one inside another
(`groupCards`, the innermost first), with the file's ids where the view has none of them, so a
view's D2 imported onto a view without frames writes the same again.

The output is checked with D2 v0.7.1 (`terrastruct/d2:v0.7.1`, input on stdin): every diagram of
`uml/testing/xmiDiagrams.ts`, a class with names in quotes and a communication diagram compile
(2026-12-04), and the sockets, assemblies and frames of `ORDERS` and `SHIPPING` drawn so were looked
at (#44). A name of a feature that would not read back plain (a space, a bracket, a colon, a
quote, a sign before it) is written in double quotes, as `uml/members.ts` reads it (#43); Mermaid
writes it so too, but a brace, which ends its class.

What D2 kept of the UML data before issue #42, and keeps now:

| UML data | Before | Now |
| --- | --- | --- |
| A classifier with no outline of its own: keyword, stereotypes, name, `{abstract}`, its C4 kind | drawn and read back (`shape: class`) | the same |
| Attributes, operations, literals: visibility, types, multiplicities, defaults, static, read-only, derived, query, abstract, parameters with direction | fields and methods, read back | the same; a feature of any name, in quotes where it needs them (#43) |
| A classifier's visibility, tagged values, provided and required interfaces, a profile applied | lost | kept in the comment; a provided interface drawn as a lollipop beside the box (#43), a required one as a socket, a half circle in a picture (#44); tags not drawn |
| A class with the stereotype of another classifier's keyword («interface», «component») | read back as that classifier | `# UML Class` |
| Every other box of UML: an actor drawn as a person, a use case, a classifier with an outline, a state, a pseudostate and its kind, a final state, an activity's nodes, a port, a part, a node, an execution environment, a package, a profile, an object, a constraint, an interaction use, an inline interaction | lost: a plain box | kept; drawn: keyword and stereotypes over the name, `name : Type [2]` of a port and a part, `name : Classifier` and the slots of an object, a constraint's `{…}` under its name, a node and an execution environment in 3D (`3d: true`) |
| The box a port stands on | lost | kept in the comment; not drawn (D2 places by an object only in TALA, `near`); imported, the port stands on its box's border, as from XMI |
| A sticky note, a constraint, and the box it is stuck on; the constraints on a line | lost: a plain box | a page with the note's text (a constraint's `{…}`), a dashed line to its box; both kept in comments, read back stuck and tied again (#43). D2 joins no line to a line: a line's constraint is not drawn to it |
| The box a frame stands for (a package, a component) | lost | kept in the comment |
| Association ends: multiplicity, role, navigability, aggregation and composition | arrowheads, their labels, the comment for an end not navigable | the same, an end not navigable with D2's `cross` (#43; a file with the comment still reads); an end with a diamond that is also navigable or not: in the comment |
| Generalization, realization, dependency | triangle, arrow, dashed | the same |
| Include, extend (and its extension point) | arrow, dashed, the comment | and the keyword on the label: «include», «extend» (Discount) |
| Manifestation, deployment, package import and merge, «apply» | the metaclass only: no arrow, not dashed | the arrow, dashed, the keyword; a private import «access» and kept |
| A stereotype's extension of a metaclass | the metaclass only | a filled triangle |
| A transition: trigger, guard, effect | its label | the same; one with a guard alone was refused, now written |
| A flow: guard, interrupting | lost | the guard drawn `[paid]`, both kept; one that interrupts has ⚡ over its label (#43), as D2 draws no lightning on a line |
| A connector: assembly, delegation | lost | kept; a delegation «delegate» with an arrow; an assembly through its ball and socket, a picture in the middle of its line (#44) |
| A communication diagram (J112) | boxes and one arrow per link | a line each way a link carries messages, its arrow at the receiver, a message a row (`1: placeOrder()`, #43); read back as the interaction, with the comment of what the lines cannot say (#44) |
| The frames of a view: an activity's partitions and interruptible regions | lost | containers around their elements, read back as the frames of the view (#44) |
| A link: its association | lost | its label, kept |
| A timing diagram (J115) | written as a sequence diagram | refused in words (issue #38, above) |

**Not kept**, as for any box in D2: an outline D2 has not (a filled circle, a final state's, a 3D
box as an outline: written as a plain box); a box inside another but the boundary's and the
frames' (`inside`, a composite state's `region`); a frame's colour and how strongly it fills; the
workspace's profiles (`Diagram.profiles`). A sequence diagram is D2's `sequence_diagram`, written
only (`uml/d2Sequence.ts`).


## The sequence diagram (J107)

An interaction (`uml/interaction.ts`) is model data, as a box is: the workspace keeps it by an id of
its own (`Workspace.interactions`, `uml/interactions.ts`), and a view shows it by naming that id
(`View.interaction`). A sequence diagram is such an added view in the notation `umlSequence`, made
with a new interaction by `interactionAdded` (`create_interaction`, which answers with its
`interaction_id`).

- **Lifelines are cards.** `Interaction.lifelines` lists boxes, left to right, and every view of the
  interaction has them as its cards; a box added to one view is one (on every view of it), a card
  deleted there takes its lifeline and the messages to and from it along, off every view of it
  (`keptInteractions`, run by `applyEvent` after every change, as the steps of a flow are kept). So a lifeline is selected, deleted, dragged (to another column: `lifelineMoved`) and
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
  and the export (`Scene.lifelines`, the messages as connectors, `Scene.interaction`), both drawn by
  `scene/interactionDrawing.ts`; a message is dragged by `canvas/itemInHand.ts`.
- **Formats**: Mermaid's `sequenceDiagram` both ways (`uml/mermaidSequence.ts`, using what
  `diagram/sequence.ts` writes for a flow); D2's `sequence_diagram` and PlantUML's sequence
  diagram, written only (`uml/d2Sequence.ts`, `uml/plantumlSequence.ts`). `Diagram.interaction`
  carries it, by the elements' ids; the import reads it into the sequence diagram that is open,
  its participants the boxes of their names (`importInteraction`).
- **Imported from any view** (#42): another tool's interaction (Mermaid's `sequenceDiagram`, XMI
  of an interaction and nothing else) imported on a view that is no sequence diagram is a
  sequence diagram of its own beside it, a view of the box that view is about, named after the
  file's title without UML's "sd " (else "Sequence diagram"), which opens
  (`importInteractionAnywhere`, one `diagramImported`: "Imported the sequence diagram "Sign
  in""). A timing diagram read from XMI (#42) is so too, a timing diagram of its own ("Imported
  the timing diagram "Ordering""), or goes into the timing diagram that is open. A view that draws
  its interaction otherwise keeps it. `import_diagram` answers with the `view_id` of the view open
  after the import. XMI with more than an interaction keeps it for an open
  sequence diagram, as before (`readXmiDiagram`, `interaction: true`).

- **Its changes name a view**, any view of the interaction (`messageAdded`, … with `view`): the
  change is made to the interaction that view shows. So the tools take the visible view, and a log
  written while the interaction was the view's own replays as it did.
- **A workspace saved before** (until 2026-12-02, `View.interaction` an interaction itself) loads
  with each such interaction moved into the workspace under a new id, which the view names
  (`interactionsApart`, run by `upgrade` in `parseWorkspace`).
- **A ref read from a file names the interaction of its name** (#45). D2 and Mermaid (a sequence
  diagram's `Note over …: ref Fee`, a communication diagram's comment) say a ref's text only, so it
  came in naming no interaction, and OCL did not walk into it. The import that names XMI's refs by
  the file's ids (`importNamedInteractions`) names one the file links to none
  (`interactionOfRef`, `uml/interactionOverview.ts`): the interaction of the workspace whose name is
  the name the text gives, those the same file brought counted too.
  - **The name** is what UML's notation of an interaction use says it is (UML 2.5.1, 17.7.4:
    `[attribute =] name [(arguments)] [: return value]`): the text without the attribute, the
    arguments and the return value, trimmed (`refInteractionName`: `paid = Fee(30): 70` is `Fee`).
    The model has no place of its own for the arguments: the ref keeps its text as written. An
    interaction's name is the name of the view that draws it as a sequence diagram, else of any view
    of it (`interactionName`, which the forms, XMI's names and `namedInteractions` use too).
    Exactly, its case too: UML's names are.
  - **One, else none.** It names the interaction only when exactly one has the name; with none or
    several it names none rather than guess, and when the interaction it is in has the name (the
    file's "sd Fee" with a "ref Fee", brought into "Fee" or beside it as a new "Fee") it names none
    either: a ref never names the interaction it is in, which OCL would not walk into anyway.
  - **It says why.** Under such a ref the list of fragments says "Names no interaction: 2
    interactions are called "Fee"" ("no interaction is called "Bonus"", "it is in the interaction
    called "Fee"", "it was given its name only" for one picked as a name only); `read_diagram` says
    it as the fragment's `no_interaction`, and OCL's hint after it adds it ("it names no
    interaction of the workspace, and 2 interactions are called "Fee"").
  - The importers that read a ref's text: Mermaid's sequence diagram, D2's and Mermaid's
    communication diagram (#44), XMI (a `uml:InteractionUse` whose `refersTo` the file does not
    carry). PlantUML and D2's `sequence_diagram` are written only.
- **A message may cross a ref's border through a gate** (#45; UML 2.5.1, 17.4.3.3). A ref's
  lifelines are the boxes of the interaction it refers to, the same boxes: UML matches them by the
  part they represent, which a box is here. A gate is what UML binds across the border, message to
  message: `Message.gate` says which end is on one (`end`), its name, and the ref whose actual gate
  it is (`ref`, the fragment's id; none: a formal gate of the interaction the message is in). An
  actual gate of a ref and a formal gate of its interaction are the same gate when their names
  are (a gate of no name is called as its message). The lifeline at that end is the one the message
  reaches through the gate, the one at the other end of the bound message, so a message on a gate
  is drawn, listed, exported and checked as any message; nothing in the editor makes a gate (they
  come from XMI) and Mermaid, D2 and PlantUML write the message without it.
  - **Kept**: `interactionProblem` refuses a gate of what is no ref of the interaction; a ref
    deleted takes its gates off their messages; an edit of the message keeps its gate; an import
    gives the gate the ref's new id.
  - **Shown**: under a ref the list of fragments says "Gates: pay (in from Shop), paid (out to
    Shop)", the list of messages "Shop to Bank, through the gate pay"; `read_diagram` gives the
    message its `gate` (`end`, `name`, `ref_id`) and the ref its `gates` (`name`, `direction` in or
    out, `message_id`).
  - **OCL** (below): a message into a ref on a gate bound to a message inside is no call of its own;
    the call is that message inside, with the arguments of the one outside.

For the slices that build on it, an interaction is addressed by its id: a timing diagram (UML
13/15) is one more view of an interaction that puts its bands where `interactionLayout` puts the
columns; an interaction overview (UML 14/15, J116, below) gives its node the id of the interaction
it names (`OPENS_AS` then opens it into a view of that interaction). An interaction no view shows
stays, as a box on no view does: `create_view` with its `interaction_id` shows it again.

## The communication diagram (J112)

UML 7/15: the interaction of a sequence diagram, drawn as boxes and links (UML 2.5.1, 17.9).

- **One interaction, two views.** An added view that names an interaction and has the notation
  `umlCommunication` (`isCommunicationView`): "New communication diagram" beside a sequence
  diagram, `create_view` with an `interaction_id` (`viewAdded` with `interaction`,
  `showInteraction`). Its lifelines come onto it as its cards, at the next free places; they are
  dragged and arranged as any cards. A message added, changed or deleted on either view is on both.
- **The notation says the drawing**, as `Flow.style` says a flow's (J97): in `umlCommunication` a
  view of an interaction is a communication diagram, in any other a sequence diagram. The notation
  picker offers neither: an interaction is drawn by its views.
- **Lines are links, `flowLines`** (#42; UML 2.5.1, 17.9: messages travel along a link): one per
  pair of lifelines, whichever way the messages go, in the order of their first message and from
  its sender (`communicationLines`), so a call and its reply share one. It lists the messages as
  `1.1: new →`, joined by ` / `, each arrow towards its receiver where the link is drawn
  (`communicationLabel`, given the middles of the two cards: right or left when it runs more
  across than down, else down or up; without places, as written left to right). The canvas and
  the SVG draw it as a plain UML `Link`, no arrowhead of its own.
- **Numbered by nesting** (`messageNumbers`, UML's sequence expression): a message its sender
  sends while it handles a synchronous call is numbered inside that call (1.1, 1.2; 1.1.1 deeper),
  any other is the next at the top (1, 2). Calls follow from the messages as the activations do: a
  synchronous call opens one on its receiver, the receiver's reply is the last message inside it
  and closes it, a destroy closes all of its receiver's. The operands of an `alt` are
  alternatives: each starts from the calls open before it, the numbers go on (1.2 in one, 1.3 in
  the other). Guards and the kinds of the messages are not on the links.
- **Written as boxes and lines.** `diagramOfView` gives its lines as relationships (no
  `Diagram.interaction`), each with its messages (`Relationship.messages`, written only). D2 and
  Mermaid draw a graph (#43): a line each way a link carries messages, its arrow at the receiver,
  labelled with those messages, one a row (`1: placeOrder()`): D2's connections, a Mermaid
  flowchart (`uml/mermaidCommunication.ts`, checked with mermaid-cli 11.4.2). UML's small arrow
  beside each message is the line's own there.
- **Read back as the interaction** (#44). The lines say each message's number, sender, receiver
  and text, not its kind, its operation, the order of the lifelines, the fragments around it (the
  numbers say no order where a message of a lifeline that handles no call comes between, and the
  operands of an `alt` number on). `diagramOfView` gives that as `Diagram.communication`
  (`uml/communicationText.ts`, `communicationOutline`: the lifelines in order, the tree of
  fragments, each message by its number with its kind and operation, a fragment with its guards,
  text and covered lifelines), and D2 and Mermaid write it in a comment neither draws: `# UML
  interaction {…}` at the top, `%% UML interaction {…}` after `flowchart LR`. Mermaid also writes
  the title as its accessible title (`accTitle`, not drawn; mermaid-cli 11.4.2 makes it the SVG's
  title) and after each box `%% UML <id> {"kind":…,"uml":…}`, what the box does not draw. Read
  with the comment (`interactionOfOutline`; for Mermaid `isCommunicationFlowchart`, which
  `parseDiagramText` asks before any flowchart), the file is `Diagram.interaction` with the
  notation `umlCommunication`, its messages and fragments numbered anew (`m1`, `f1`, …); a message
  in the comment that no line carries, a lifeline that is no box, refuse the file. The import then
  does what it does for any interaction (`importInteractionAnywhere`, `importedInteractionNotation`):
  into the communication diagram that is open, after what it has, else into a communication
  diagram of its own beside the view, named after the file without "sd " ("Communication diagram"
  without a title): "Imported the communication diagram "Links"". So export, import and export give
  the same text (a property test, `communication.spec.ts`). A file without the comment reads as
  before, boxes and lines. What only a timing diagram draws (states over time, time constraints,
  when a message is sent) is no part of a communication diagram and not written; a `ref` keeps its
  text, and the import names the interaction of that name (#45, the sequence diagram, above).
- PlantUML writes it in its own
  writer (`uml/plantumlCommunication.ts`: an `actor` for a person, a `rectangle` for any other box,
  a link `--` with what it says, its arrows as written left to right, the direction it is laid
  out in), checked with PlantUML 1.2025.4 (the one link, 2026-12-03). The key says "Link: its
  messages, numbered by nesting".
- **Agents** read every message's `nested_number` in `read_diagram` and each view's
  `interaction_id`; `add_message` and the other tools of messages work on a communication diagram
  too, and `import_diagram` brings its D2 or Mermaid back as the interaction (#44, J7).

## The timing diagram (J115)

UML 13/15: the interaction of a sequence diagram, its lifelines bands along a time axis, each
showing the state it is in over time (UML 2.5.1, 17.12).

- **One more view of the interaction.** An added view that names an interaction and has the
  notation `umlTiming` (`isTimingView`): "New timing diagram" beside a sequence or communication
  diagram, `create_view` with an `interaction_id` and `notation: umlTiming` (`viewAdded` with
  `interaction` and `notation`; without a notation it is a communication diagram, as a log written
  before says). The notations that draw an interaction are one table, `INTERACTION_NOTATIONS`
  (`uml/interactionViews.ts`): the history names a view by it, the tabs mark it, the notation
  picker leaves its notations out. No drawing asks which one another is.
- **What it adds is the interaction's** (`uml/timing.ts`), so every view of it keeps it and a
  lifeline that goes takes it along (`keptTiming`, from `keptInteraction`):
  `Interaction.stateChanges` (at a time a lifeline enters a state; one a lifeline at each time,
  kept in the order of time), `Interaction.timeConstraints` (a duration constraint from one time
  to a later one, a time constraint at one time; the text in braces, `{t..t+3}`),
  `Lifeline.timeline` (`'value'`: drawn as a value lifeline; absent, a state line) and
  `Message.at` (when it is sent; a message without one stands at its row, 1 the first, so the
  sequence diagram's order holds until it is given a time). A time is a number, 0 or more, in the
  diagram's own unit. Their events are `uml/timingEvents.ts`'s (`stateChangeAdded`, `…Edited`,
  `…Removed`, `timeConstraintAdded`, `…Removed`, `timelineStyled`), each naming any view of the
  interaction, as the events of messages do; `messageAdded` and `messageEdited` take `at`. All of
  it is optional data: a stored workspace loads as it was.
- **Its own layout, next to the columns**: `timingLayout` in `uml/interactionLayout.ts`, keyed by
  the lifelines' box ids. The bands stand one under the other in the order of the columns (the
  interaction's lifelines, `InteractionLayout.order`), each card at the left of its band, then the
  names of the states at their levels (the first state lowest, as PlantUML draws it), then the
  axis: `scale.x0` the time 0, `scale.unit` pixels a unit, ticks `scale.step` apart (1, 2, 5, 10,
  …), one tick past the last time, wide enough for every value. A message is a line at its time
  from the level of its sender's state to its receiver's; a constraint a bar over its band.
- **On the canvas** (`canvas/itemInHand.ts`): a state change, a message
  or a constraint is pressed to select it and Delete deletes it; a state change or a message is
  dragged left or right to another time (it lands on a tick), with a mouse or a finger; a card is
  dragged to another band (`lifelineMoved`: the order is the interaction's, so the columns of its
  sequence diagram follow). The list beside the canvas is the sequence diagram's, with an "At"
  field for messages and, in its slot, `TimingPanel.vue`: each lifeline's timeline, the state
  changes, the constraints. The picture draws the bands, constraints and axis
  (`scene/timingDrawing.ts`) and the messages as connectors; the key says "State line", "Value
  lifeline" and "Duration or time constraint".
- **Written** in PlantUML's timing diagram (`uml/plantumlTiming.ts`): each lifeline `robust` (a
  state line) or `concise` (a value lifeline) with its name in quotes `as` its id (PlantUML drops
  the name of one declared by a bare name), each time once (`@3`) with its states and messages, a
  reply `-->`, then the constraints under their lifelines (`@Customer`, `@0 <-> @3 : {t..t+3}`).
  Checked with PlantUML 1.2026.10. XMI (#42) writes what a timing diagram adds as UML has it:
  state invariants, time constraints that fix when things happen, duration and time constraints
  between occurrences (XMI, above); it reads back as it was, and another tool's timing diagram
  comes in as one (Reading XMI).
- **Not in Mermaid or D2** (owner's call, issue #38): neither has a timing diagram, and a sequence
  diagram of the interaction would drop what the view is about. Their writers refuse a diagram in
  the notation `umlTiming` first (`refuseTimingDiagram`, `uml/timing.ts`): "Mermaid has no timing
  diagram: export it as PlantUML", the same for D2. The export menu offers them as it offers D2 for
  a deployment view, and the press ends on that sentence in an error card ("The Mermaid file could
  not be made. …"); `export_diagram` answers it as its error.
- **Agents**: `create_view` with `notation: umlTiming`; `add_state_change`, `edit_state_change`,
  `delete_state_change`, `add_time_constraint`, `delete_time_constraint`, `set_timeline`; `at` on
  `add_message` and `edit_message`; `read_diagram` gives the `timelines`, `state_changes`,
  `time_constraints` and each message's `at`.

## The activity diagram (J106)

UML 5/15. The same layer: nothing new in the box model but metaclasses, two fields on a
connection and two frame styles.

- **Nodes are boxes.** `UmlElement.metaclass` is any of `UML_METACLASSES`: the classifiers, the
  vertices of a state machine, then the nodes of an activity (`UML_ACTIVITY_NODES` in
  `uml/activity.ts`: Action, CallBehaviorAction, ObjectNode and the control nodes).
  `isClassifier` tells them apart: only a classifier has compartments (on the card, in the form,
  in the class diagram's writers, as D2's `shape: class`).
- **A control node is its sign.** Its card has a size of its own on every view
  (`CONTROL_NODE_SIZE`, given by `ownSize` in `workspace.ts` as a sticky note's and a
  pseudostate's are): a dot, a ring, a diamond, a bar. Its name is kept and read, not drawn. It
  has nothing to open.
- **A call behavior action opens into its activity** as any box opens: the view inside it. That
  view starts with the notation `OPENS_AS` (`uml/model.ts`) gives the metaclass, as a state's
  starts as a state machine (`notationInside`, in `ensureViewInside`). A node that stands for a
  behaviour drawn elsewhere (an interaction use and its sequence diagram, UML 14/15) adds its
  metaclass to `OPENS_AS`. Two actions that call the same activity are one box placed on both
  views.
- **Flows are connections.** `UmlConnection.metaclass` is any of `UML_CONNECTION_METACLASSES`:
  the relationships, the transition, then `ControlFlow` and `ObjectFlow` (dashed; its label is the
  object it carries). Their parts in `CONNECTION_PARTS` are `guard` and `interrupting`, no ends.
  `guard` is kept without its brackets (`tidyGuard`, as a transition's) and drawn `[paid]` where
  the flow leaves; `interrupting` draws a lightning there.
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

## The interaction overview diagram (J116)

UML 14/15 (issue #39): an activity (J106) whose nodes stand for interactions (UML 2.5.1, 17.10).
The notation `umlInteractionOverview`, the library "UML interaction overview": an interaction
use, an inline interaction, then the activity's control nodes (one list in
`UML_LIBRARY_METACLASSES`; the form offers the control nodes under the activity's library, where
they are first). The flows are the activity's `ControlFlow`, with their guards.

- **A node names its interaction by its id.** `InteractionUse` and `Interaction`
  (`UML_INTERACTION_NODES`, `uml/interactionOverview.ts`) are metaclasses of a box whose part is
  `interaction` (`ELEMENT_PARTS`): the id of an interaction of the workspace
  (`Workspace.interactions`), checked for its form only (`INTERACTION_ID`), as any part. The form
  offers the interactions by the names of their sequence diagrams (`namedInteractions`), or none:
  "A new one, made when it is opened".
- **It opens onto a view of its interaction.** `OPENS_AS` gives both `umlSequence`, and
  `opensOntoInteraction` (a metaclass with the part `interaction`) says such a box opens not onto
  the view inside it but onto the first view that draws its interaction in that notation, one of
  `INTERACTION_NOTATIONS` (`interactionDrawingOf`; `interactionViewOf`, `viewOfInteraction`, which
  asks `interactionNotation` as every drawing of an interaction does): `drillDown` gives that
  view, and nothing while there is none. Then the editor (and `open_view`) makes one with
  `interactionOpened`, one event: a view of that name beside a view that shows the interaction
  (where its lifelines stand), else beside the overview, drawn by `showInteraction` in that
  notation, as a communication or a timing diagram is drawn (`viewAdded`); a node that names no
  interaction (or one that is not there) gets a new, empty interaction first, which it names from
  then on. Opened again, the same view: opening twice is opening once.
- **A ref fragment is the same concept.** `CombinedFragment.interaction` (a `ref`'s only) names
  an interaction by its id beside the name in `text`; `interactionOpened` with `interaction`
  opens it as a node opens. The list of fragments has its "Open"; the form of a ref offers the
  other interactions.
- **Drawn as UML frames.** A node is a card of square corners with UML's pentagon in its top left
  corner: "ref" (an interaction use, its name in the middle), "sd" (an inline interaction, a line
  per message of its interaction under its name, "Shop → Customer: refund()", which follows the
  interaction: `inlineMessageLines`). The key says "Interaction use: ref, opens into its sequence
  diagram" and "Inline interaction: sd, its messages in its frame"; the SVG draws the frame, the
  pentagon and an inline interaction's lines (#42), under its name at the top, as many as the
  frame has room for, each cut with "…", as the canvas cuts them.
- **PlantUML writes an activity** (`uml/plantumlInteractionOverview.ts`): PlantUML has no
  interaction overview of its own, so `plantumlActivity.ts` writes it, each node a step that says
  `ref` or `sd` before the interaction (`:ref Checkout;`). An inline interaction's messages are
  the lines of its step under its name (#42: `:sd Refund\nShop → Customer: refund();`), from
  `Diagram.inlineMessages`, which `diagramOfView` fills by the ids of the nodes. Checked with
  PlantUML 1.2026.10 (the lines of a step with 1.2025.4, 2026-12-03).
- **XMI** (`uml/xmiActivity.ts`): the overview is the `uml:Activity` an activity diagram is, a node
  a `uml:CallBehaviorAction` whose `behavior` is the interaction it names: a `uml:Interaction` of
  that name beside the activity, its id the workspace's (`drillgram-referred-<id>`,
  `referredXmiId`), written once also when a ref of the diagram names it, and whole (#42): its
  lifelines, messages and fragments, as the diagram's interaction is written (XMI, above); a node
  that names none calls an interaction of its own of its name, as UML asks (#43). Which
  node it was and the interaction's id are in Drillgram's extension, so the file reads back as
  it was; another tool's overview comes in with its interactions (Reading XMI). A ref is a
  `uml:InteractionUse` that refers to its interaction the same way (`uml/xmiInteraction.ts`).
  `UML_METACLASS_GENERALS` and the structural check know `InteractionUse`, `Interaction`,
  `InteractionFragment` and `Behavior`.
- **Agents**: `uml.interaction` on `add_box` and `edit_box` (an interaction that is not there is
  refused, with the ones there are); `open_view` with `inside_box_id` opens a node as the editor
  does; `interaction_id` on `add_fragment` and `edit_fragment`, given back by `read_diagram`.
- **Its hints** (#42, `uml/overviewHints.ts`): a node that names no interaction yet (info) or one
  not there (`uml.interaction-node`); the activity's control nodes with flows they take none of or
  one of (`uml.control-node-flows`), a decision with more than one flow out without a guard
  (`uml.decision-guards`), in an activity diagram too. A node needs no initial or final node to
  reach it: UML 2.5.1 makes neither one a must.
- **Not yet**: a hint for a ref whose text is not its interaction's name (a fragment is no box or
  line, which the hints are about).

## The component diagram and the composite structure (J109)

UML 8/15. The same layer: metaclasses, a few parts of `uml` data, and ports stuck on their boxes
as sticky notes are stuck on cards.

- **A component is a classifier** (`UML_COMPONENT_CLASSIFIERS` in `UML_CLASSIFIERS`): drawn with
  its compartments, «component» and UML's icon of a component. A C4 container can be one (`kind`
  and `uml.metaclass` are independent). It opens onto its composite structure (`OPENS_AS`). It is
  in the library "UML component" (with the interface and the part), not in "UML": each diagram's
  library holds its own shapes.
- **A part is a box** with the metaclass `Property`, inside the box it is a part of, drawn
  `engine : Engine [2]` (`typedName`). **A port is a box** with the metaclass `Port`, a part of its
  box (`parent`), added with `addPort` (`portAdded`, `add_port`).
- **Parts of `uml` data by metaclass.** `ELEMENT_PARTS` (`uml/model.ts`) says which metaclasses
  keep `type` and `multiplicity` (a port, a part) and `provided` and `required` (a component, a
  class, a port), beside the other slices' parts (a pseudostate's `kind`, an object's `classifier`
  and `slots`, a profile's `applied`): see the rules above. A part's or a port's `type` is UML's
  `TypedElement::type`; an object's class is its `classifier` (`InstanceSpecification::classifier`),
  never a `type`, and no metaclass has both.
- **A port is on every view its box is on** (`withPorts` in `diagram/workspace.ts`, which
  `keptPorts` runs on every view after every change, in `applyEvent`, last in the one chain of
  what is kept after a change, after the interactions' `keptInteractionsAfter`, and `syncView`
  when a view opens). A port is a point of its box's border, so:
  - **On a card.** On a view that shows its box, the port's card is stuck on the box
    (`View.attached`; `sticksOn` allows a sticky note on any card and a port on its own box):
    `moveObject` takes it along, `withPorts` puts its middle on the nearest point of the border
    (`portPlace`), so a dragged port and a resized box need nothing else. "Arrange" lays it out
    with its box.
  - **On the frame.** On the view inside its box (where the box is the frame) it stands on the
    border of the frame, as UML 2.5.1 draws a composite structure, stuck on no card
    (`framePorts`). The frame goes around the other cards the box holds (`frameOfView`, the
    model's; the editor's reaches around the lines between them too, `framePortPlaces` puts the
    ports on that one, and the SVG has them there). A port there rides as a stuck one does: in
    nobody's way, laid out with nothing, back onto the frame where it is let go.
  - **It comes along.** A box put on a view (by hand, around the frame, in an import) brings its
    ports where they are on its border on another view, as a part of its width and height
    (`portElsewhere`), else at the next step (`nextPortPlace`); opened, a box brings its ports onto
    its frame. A port the view leaves off (J94) stays off; none comes onto a flow or a view of an
    interaction; a port whose box left a view goes too. "Add existing object" offers no port
    alone, and a port never stands for its box around a frame (`withNeighbours`).
  - **Delete deletes it**, from every view (`removeCards`): taking it off one view only would
    bring it back at once. An import makes a port stuck on a box of the file (`attachedTo`) that
    box's part, and places it where the file has it. One the file places nowhere and no other
    view shows (#44: another tool's ports of parts, the ports of a type the file draws no shape
    of) stands on the side of its box, a card or the frame, that its connectors go to (towards the
    middle of what is at their other ends: the side that lies furthest out of the box, the nearest
    side from inside it, as on the frame), one wired to nothing on the side with fewest ports,
    each side's ports evenly along it in the order of what they go to (`portsAround` in
    `uml/component.ts`, `importedPorts` in `diagram/workspace.ts`), on every view the import puts
    its box on. A port of the box a view is inside comes onto the frame as any port, from where it
    is on that box on another view. The editor lays out no port as a card (`bringDiagram`): one
    the file places nowhere is the model's to place, and a line to it is one to its box for the
    layout engine.
- **Interfaces are names.** A lollipop or a socket each, the name beside it
  (`interfaceSigns`): out of a port on the side away from its box, out of the right (provided) and
  the left (required) of any other box. A name need not be an `Interface` box; PlantUML joins it to
  the box of that name when the diagram has one.
- **A connector** (`Connector`) joins parts and ports, with its ends and its `kind`: `assembly`,
  from what requires to what provides, drawn with a ball and a socket on the line, clear of its
  label (`assemblySign`); `delegation`, from the port of the box outside to the part or port inside
  that does the work, an open arrow and «delegate» (`umlLineKeyword`); none, a plain line. UML
  derives the kind from the ends; here it is said, as tools draw it.
- **PlantUML** (`uml/plantumlComponent.ts`, for both notations): `component`, `interface` and
  `rectangle` blocks with their `port`s, the frame a `component` around its parts with its own
  ports, lollipops `() IOrders` joined with `--` and `--(`, an assembly `provider -0)- requirer`.
  Checked with PlantUML 1.2025.4.
- **XMI** (#37, #42): a `uml:Component`, its ports (`uml:Port`) and parts (`uml:Property`,
  composite) owned by their box with their type and multiplicity (`xmiStructure.ts`). A port
  stuck on a part is a port of the part's type, as UML has a part's ports: the box of that name
  when it is written as a structured classifier, else a `uml:Class` of the file's own in "Types"
  (`XmiContext.classifierOf`; a type that owns no port stays a primitive type there); a part of
  no type has none, and its ports go to what no mapping takes. A connector is a `uml:Connector`
  whose `uml:ConnectorEnd`s have the port or part as their `role` and, at a part's port, the part
  as `partWithPort`. The classifier whose roles its ends are owns it: the box a part stands in,
  the box a port is on or whose frame it is on. Between the ports of two boxes (two components on
  the Overview, J109) no classifier has both as its roles, which UML asks of a connector's owner;
  the box of its source owns it then, its ends still the two ports. The interfaces provided and
  required and a connector's kind are in Drillgram's extension. Read back, a port stands on its box
  again (`attachedTo`); another tool's `partWithPort` is read as the part's port, stuck on the part (#43, "Reading XMI").
- **Its hints** (#42, `uml/structureHints.ts`): a port in no box or on what owns no ports
  (`uml.port-owner`; a port on a part is the port of the part's type, as the XMI writes it), an
  interface named by a box that is no interface (`uml.provided-interface`), a connector to what is
  no part or port (`uml.connector-end`; two components wired directly stand for their parts, as
  UML's component diagram draws them), an assembly of other interfaces
  (`uml.assembly-interfaces`), a delegation that crosses no border (`uml.delegation-border`: from
  a box's port, on its card or on the frame of the view inside it, to a part inside it or a port
  of such a part).
- **Not yet:** "Add port" on the frame in the editor (`add_port` with the opened box puts one
  there).

## The deployment, package and object diagrams (J110)

UML 9/15 (issue #34). Three notations, `umlDeployment`, `umlPackage` and `umlObject`, on the same
layer: metaclasses in the tables, nothing new in the box model.

- **A UML node is C4's deployment node.** `Node` and `ExecutionEnvironment` are metaclasses of a
  box whose kind is `deploymentNode` (the library makes them so; an agent gives the kind): it
  opens one level at a time (J83), its environment is J91's, `isDeploymentNode` goes by the kind
  alone. The metaclass adds UML's look: the 3D box (`cube`, from `METACLASS_SHAPE`, which
  `addObject` takes unless another outline was asked for) and, for an execution environment,
  «executionEnvironment» over its name (a box drawn in the outline its metaclass gives it says
  its keywords).
- **An artifact is deployed as a container is.** `Artifact` is a classifier (`isClassifier`: its
  compartments, «artifact» from `CLASSIFIER_KEYWORD`, its sign in the corner). Put on the view
  inside a node it is deployed there (`isDeployable` in `workspace.ts`), an instance per node
  (`deploymentsOf`, `deployed_in`). A deployment relationship («deploy») says the same as a line.
- **A package is a folder that opens.** `Package` is drawn as `folder` (`METACLASS_SHAPE`) and
  opens onto a package diagram (`OPENS_AS`): what is added there is its part.
- **Relationships with a keyword are drawn as dependencies.** `CONNECTION_KEYWORD` lists the
  keyword of each (include, extend, manifest, deploy, import, merge, apply: the one table of them); `umlLineKeyword` writes it
  before the label, `umlEnds.ts` draws every one of them dashed with an open arrow at the target.
  A `PackageImport` keeps `visibility` (`CONNECTION_PARTS`): `private` is an «access», public
  is kept as nothing. Merges and imports are shown only. A `CommunicationPath` and a `Link`
  have ends as an association; a link names its association (`association`, the association's
  label), which its line says.
- **An object, for OCL.** An `InstanceSpecification` box keeps:

  ```ts
  uml: {
    metaclass: 'InstanceSpecification',
    classifier?: string,                       // the class's name: 'Order'
    slots?: { feature: string, value?: string }[], // an attribute's name, its value as written: '42', '"Ann"', 'true', 'null'
  }
  ```

  By names, as an attribute's type is kept; only an instance specification has them (tidying
  drops them elsewhere, the check of the form says so). Nothing checks that the class or the
  attribute exists. `instanceSpecifications(model)` (`uml/instanceSpecifications.ts`) is what an
  evaluator reads, never a card's text: each object's `id`, `name`, `classifier` and the
  `classifierId` of the classifier of that name; its `slots`, each with the attribute's `type`
  and `multiplicity` (from the class or a class it specializes: `classifierAttributes`), the
  `text` as written and the `value` read as that type (`slotValue`: Integer, Real and
  UnlimitedNatural numbers, `*` Infinity, Boolean, String without its quotes, `null`; any other
  type the text; absent when it is no literal of the type); and its `links` (`id`,
  `association`, the `associationId` of the association of that name, `to`, the `role` at the
  other end). The card says `name : Class`, underlined, and its slots under a line; its form gives
  a slot for each attribute of a class of the workspace once its class is typed, and takes the empty ones another class
  gave away again (`slotsToFill`).
- **PlantUML**: a deployment diagram (`node`, `artifact`, `component`, the opened node around what
  stands in it), a class diagram with packages (a package with braces: PlantUML takes a bare
  `package` for a component diagram, and then no class), an object diagram (`object "order1 :
  Order" as order1 { total = 42 }`). Checked with PlantUML 1.2025.4.
- **Hints** (#42, `uml/instanceHints.ts`): an object of a classifier the workspace has not
  (`uml.instance-classifier`), a slot of no attribute or two of one (`uml.slot-feature`), a value
  that is no literal of its attribute's type (`uml.slot-value`), a link to what is no object
  (`uml.link-end`), of no association or of one that joins other classes (`uml.link-association`).
  Read by names, as the model keeps them, with the attributes and generalizations
  `instanceSpecifications` reads.
- **«device» is a stereotype on a node, not a metaclass** (decided for #42 from UML
  2.5.1, chapter 19): a Device is a Node of physical hardware, drawn as a node with «device»;
  nothing else of UML's sets it apart. So the editor gives a node «device» with its field
  "Stereotypes", as the import does for a `uml:Device`, and has no metaclass Device or library
  entry: one more metaclass would need its own outline, mapping and parts for no new meaning.
  `uml.device` says when «device» stands on what is no node (an execution environment, a class);
  a stereotype `device` a profile of the workspace defines is that profile's.
- **Not yet**: XMI (#37) writes a node «device» as a `uml:Node` with the stereotype, not as a
  `uml:Device`: `xmiDeployment.ts`, `xmiObject.ts`, `xmiPackageImport.ts`, above.

## The profile diagram (J111)

UML 15/15. A profile is drawn as any diagram is: no repository of its own, no new event for a
person's drawing. `uml/profile.ts` reads the profiles off the boxes (`profilesOf`).

- **A profile is a box** with the metaclass `Profile` (`UML_PROFILE_PACKAGES` in
  `UML_METACLASSES`, no classifier), drawn as a folder (`METACLASS_SHAPE`, as a package is). It
  opens onto its profile diagram, the notation `umlProfile` (`OPENS_AS`), whose library is "UML
  profile".
- **A stereotype is a classifier** (`Stereotype`, in `UML_CLASSIFIERS`, «stereotype») that stands
  in a profile, its parent or a box above that. Its attributes are its tags: a name, a type, a
  default, as a class's attributes are written. A stereotype that stands in no profile belongs to
  the workspace's own profile "Stereotypes" (`LOOSE_PROFILE_ID`), applied everywhere.
- **A metaclass it extends is a box** (`Metaclass`, a classifier without compartments,
  «metaclass») named as UML 2.5.1 names it: `Class`. `UML_METACLASS_GENERALS` lists the metaclasses
  a stereotype may extend with their generals (`specializes`): a stereotype of `Classifier` fits an
  interface. A name not listed is a hint (`uml.profile-metaclass`).
- **An extension is a connection** `Extension` from the stereotype to the metaclass: solid, a
  filled triangle at the metaclass. Its parts: none (`CONNECTION_PARTS`).
- **Applying a profile**: to the workspace (`uml.applied`, a profile's only; a new profile is
  applied, its form says "Applied to the workspace"), or to a box and what stands in it by a
  `ProfileApplication` from that box to the profile, dashed with «apply» (`CONNECTION_KEYWORD`,
  `umlLineKeyword`). Its stereotypes are then offered there (`stereotypesAvailable`): the form of a
  box offers those that extend its metaclass ("Apply «Entity»"). Any stereotype may still be typed
  as free text (UML 1/15).
- **Applying a stereotype** stays a name in `uml.stereotypes`; the values of its tags are
  `uml.taggedValues` (`{ Entity: { table: 'orders' } }`), as written, kept for the stereotypes the
  box has (`tidyTaggedValues`). The name means the stereotype `stereotypeFor` finds: one that
  extends the box's metaclass and is applied there first. The form shows a field per tag of each
  stereotype it has (its type, or its default, as the placeholder); the card, the SVG and the key
  show the values in a compartment under the operations (`taggedValueRows`).
- **The icon of a stereotype** (optional in UML) is not drawn yet.
- **MCP**: `define_stereotype` is one event, `stereotypeDefined` (`uml/profileEvents.ts`): the
  profile, the stereotype, its tags, the metaclasses and the extensions, taking what is there.
  `apply_stereotype` is an `objectEdited`, and answers with the profile's hints about the box.
  `read_workspace` lists the profiles.
- **OCL (UML 10/15)**: a stereotype's constraints are `UmlStereotype.constraints`: the specifications
  of the constraints that stand in the stereotype's box, checked in `uml/profileHints.ts`
  (`uml.stereotype-constraint`) on each box the stereotype is applied to (below).

In XMI (`uml/xmiProfile.ts`, `planProfiles`): `diagramOfView` gives a diagram the profiles it shows
or whose stereotypes its boxes have (`Diagram.profiles`, written only, `profilesShown`). Each is a
`uml:Profile` beside the model, applied to it, its URI `PROFILE_URI` and its id; a stereotype a
`uml:Stereotype` with a property `base_<Metaclass>` and a `uml:Extension` for each metaclass it
extends, which the profile imports (`metaclassReference`), its tags as attributes. The ids are the
boxes' and the connection's, so on the profile's own diagram its boxes are those elements. A box
with the stereotype is an instance of it at the root, `base_<Metaclass>` the box, a tag a value. A
value XMI cannot carry (of no tag, not of its type) is in Drillgram's extension; a stereotype
applied where it does not extend what the box is written as is written as a free one. A metaclass
UML does not have is an import of `Element` under its name (`alias`). A metaclass box or a profile
box that a relationship UML has no place for touches is written as any box, and the profile gets
the import, or itself, an id of the file: every view gives a valid file. An «apply» from a package
to a profile is the package's `profileApplication`, where UML keeps it (`uml/xmiPackage.ts`: the
package a `uml:Package`), and a stereotype of Package applies to a package by `base_Package`; an
«apply» from any other box is written as what no slice maps yet (a dependency, its metaclass
kept). A stereotype applies by the `base_` of the metaclass the box is written as (a component, a
port, a node, a use case: #37); one applied where it does not extend what the box is written as (a
box left to the mapping of what no slice maps, a `uml:Class`) is written as a free one, its values
in Drillgram's extension. A profile box or a metaclass box with more than its name and stereotypes
is written as the mappings write any box.

## OCL constraints (J113)

UML 10/15 (issue #35). OCL 2.4's constraints on the box model, checked as hints, never refused.

- **The spike** (2026-12-02): `@stekoe/ocl.js` 1.7.0 (MIT, maintained, no dependencies) parses the
  forms of a constraint and evaluates against plain objects, but has no collection literals
  (`Set{1, 2}`), no `iterate`, no `div` or `mod` and no `allInstances`, compares `null` as
  JavaScript does (`null >= 0` is true), reports the columns of operators off by their length,
  and its package's `import` names a file it does not ship. So the parser is ours, on Chevrotain
  (Apache-2.0, `uml/ocl.ts`), and so is the evaluator (`uml/oclEvaluate.ts`).
- **A constraint is a box**: a sticky note (`stickyNote`) with the metaclass `Constraint`
  (`UML_CONSTRAINTS` in `UML_METACLASSES`), its OCL in `uml.specification` (`ELEMENT_PARTS`; as
  written, its lines kept). Until it is given a title it is named by its first clause's name or else
  its text (`constraintName`), and by the next one once that is changed; a title of its own, typed
  or read from a file, stays until it is emptied (`constraintCalled` in apps/web `session/boxes.ts`).
  Its note says the OCL in braces, `{inv: self.age >= 0}` (`constraintText`), as plain text. Its
  context is the box it stands in (`parent`, as a port's box): "Add constraint" on a card, or
  `add_constraint`, makes it there and sticks its note on that card (`addConstraint`, the event
  `constraintAdded`); it is stuck and taken off as any note (`attachNote`, `sticksOn`), goes
  with its box, and is changed and deleted as any box. A text may name its context itself
  (`context Person inv: …`) and then needs no box.
- **What it is checked against** goes by its context (`ConstraintLevel`, `uml/oclCheck.ts`): on a
  classifier, the objects of that class or one that specializes it (M1, `instances`; read through
  `instanceSpecifications`, never a card's text); on a `Metaclass` box, or `context` a
  metaclass of UML, each box of that metaclass or a kind of it (M2, `model`: "every Component
  provides an interface" is `inv: self.provided->notEmpty()` on the metaclass box `Component`); on
  a stereotype, each box it is applied to (`stereotype`, a profile's hint); on any other box, that
  box (`element`). A derivation (`context Person::isAdult : Boolean derive: …`) is checked
  against each object that gives the attribute a slot. On a connection (#42), that connection
  (`element`): an association as UML has it (below). Pre- and postconditions and bodies run at
  calls, initial values at create messages; definitions are read by the others (below).
- **Pre- and postconditions at calls** (#42; OCL 2.4, 7.3.4: a precondition holds when the
  operation starts, a postcondition when it ends). The model has no running system, but a
  sequence diagram's message to an object of an object diagram is a call with its state: each
  call of the operation of `context Account::withdraw(amount : Integer) : Integer` (a sync or async
  message whose `operation`, else its text's name, is `withdraw`) on an object of `Account` (or a
  class that specializes it) checks the clauses there. The object as the object diagram has it is
  the state before the call; the message's arguments (`withdraw(30)`, `withdraw(amount = 30)`; `-`
  says nothing) are the parameters, read as their types (of a class's type, the object of the object
  diagrams of that name, `transfer(bob)`, #44); the value its reply says (UML's reply
  syntax `withdraw: 70`, or a literal alone, `70`; the first reply back after the call) is
  `result`. A precondition is evaluated on that state; a postcondition on the object after the
  call, the state the postconditions determine (#43, below), where `@pre` (`balance@pre`,
  `self.balance@pre`) reads the state before; a body is the query's value on that state against
  `result`. The calls run in order (below). Hints: `ocl.precondition`, `ocl.postcondition` (a postcondition or a body) on the
  object, `ocl.undecided` with the reason (a lifeline of the class itself: no state; no reply: no
  result; an argument not said). **Not checked, and said** (`ocl.unchecked`, information on the
  note, `ConstraintCheck.unchecked`): a pre- or postcondition with no operation in its context
  ("a precondition needs its operation, context Account::op(…)"), and one whose operation no
  sequence diagram calls ("no sequence diagram calls Account::withdraw").
- **The calls in order** (#43, `uml/oclCalls.ts`): each sequence diagram runs from the objects as
  the object diagram has them, each call on the state the earlier ones left, so a later
  precondition sees what an earlier postcondition set. After a call its receiver's attributes and
  the ends of its links are what the postconditions of the operation called determine, every other
  property of it (an attribute or an end none determines) is not known, and a clause that reads it
  is undecided with the reason ("balance after withdraw(30) is not known: no postcondition of
  Account::withdraw determines it"), never guessed. **What determines**: a postcondition, or a part
  of it joined by a top-level `and`, of the form `a = e` or `self.a = e`, written without `@pre`,
  where `e` gives its value from the state before the call (`@pre`), the parameters and `result`
  alone, and either `a` is an attribute of the receiver's class (or one it specializes) or a slot
  of the receiver and `e` gives a value that is no object (Integer, Real, String, Boolean, null, an
  enumeration's literal, a collection or tuple of those: `post: balance = balance@pre - amount`),
  or (#44) `a` is an end of an association of that class and `e` gives an object of the object
  diagrams or null for an end of one (`post: owner = to`), a collection of such objects for an end
  of many (`post: accounts = accounts@pre->including(a)`). That is the smallest set that says the
  whole end: `accounts->includes(a)` says a is among them, not what else is, and determines
  nothing. The objects whose link to the receiver the call adds or takes away do not know their end
  of that association after it ("accounts after transfer(bob) is not known: the call changes the
  owner of acc, at whose other end bob is"), the rest of them is as it was; where the receiver's end
  before or after the call is not known, so is that end of every object that may be at it. One that
  reads the state after the call (`balance = balance + 0`), `e = a`, one under `or`, `implies`,
  `not`, `if` or `let`, and an inequality determine nothing; where `e` cannot be worked out (no
  reply for `result`) its reason is the attribute's. The first part that determines an attribute
  does (constraints in the model's order, their clauses as written); every postcondition is then
  checked on the state after the call, so a later one that says otherwise breaks, and the
  determining one holds (`check_constraints` says `determines: {balance: 70}`). A postcondition
  holds only where the preconditions held (UML 2.5.1, 9.6.3): after a call whose precondition
  breaks or cannot be decided nothing of the receiver is known. A query (`isQuery`, or an
  operation with a body) changes nothing. Every message an object gets is a call, of an operation
  with no postconditions too; a create message starts its object as the object diagram has it. A
  combined fragment: each operand starts from the state before it (a loop's first run); after it
  nothing is known of an object a call in it changes ("the model does not say which of its
  operands runs", "whether it runs", "how often it runs"); an operand of `par` knows nothing of an
  object a call in another operand changes; `critical` runs as written. **An interaction use**
  (`ref`, #44) is walked into in place: the calls of the interaction it refers to run on the state
  the calls before it left, and each says through which ref it ran (`call.via`, the outermost
  first; "at the call withdraw(30) in ref Fee"). One that refers back to an interaction it is in is
  not walked into again, and after it nothing is known of an object that interaction changes ("it
  refers back to an interaction it is in, which is not walked into again"); after one that names no
  interaction of the workspace nothing is known of the objects of its lifelines, and the hint says
  why when the workspace does (#45: "…, and 2 interactions are called "Fee""). A message into the
  ref on an actual gate bound to a message of its interaction from the formal gate of that name
  (#45) is no call of its own: the call is that message inside, run with the outside message's
  arguments (`withdraw(60)` for `withdraw(amount)`; `call.gate` names the gate and that message). The
  interaction it refers to runs on its own too, from the object diagram, a call from a formal gate
  with its own words. **Invariants between calls** (#44; OCL
  2.4, 7.3.3: an invariant holds whenever no operation runs): after each call every invariant of
  the objects' classes is checked again on the state the call left, on each object of its context
  whose invariant reads a property the call changed (the receiver's, or another's that reads it by
  a link or `allInstances`; `OclReads` in `uml/oclLayers.ts` notes what an evaluation read, a
  definition's reads too). What reads nothing the call changed says what it said before, and is not
  said again. Its result has the `call`, its hint says after which ("Object 'acc' breaks the
  invariant covered of Class 'Account' after the call withdraw(30): balance >= 50"). A query and a
  call on a class change nothing, and nothing is checked again after them.
- **Initial values at create messages** (#43): `context Account::balance : Integer init: 0` is
  checked where a create message of a sequence diagram creates an object of `Account` (or a class
  that specializes it): its value against the slot the object diagram gives the created object
  (`ocl.init`, a warning on the object: "Object 'fresh' has balance = -5 where new creates it, but
  Class 'Account' gives balance the initial value 0: 0"). Undecided, and said: no slot ("the
  object diagram gives fresh no value of balance"), a lifeline of the class itself, an initial
  value that reads the object being made ("count of an object being created has no value yet").
  Not checked, and said on the note: no create message makes an object of the class, an initial
  value without its attribute ("context Account::attribute : Type").
- **Definitions** (#43; OCL 2.4, 7.4.4): `def: overdrawn : Boolean = balance < 0` and `def:
  fee(amount : Integer) : Integer = amount div 10` give an object of the class (and of a class that
  specializes it) that attribute and that operation, read by every expression of the class in any
  constraint: invariants, derivations, pre- and postconditions, bodies, initial values; on any
  object of it, one reached by a link or `allInstances` too, and on the state the calls left
  (`uml/oclLayers.ts`). An operation is called with or without `self` (`fee(30)`, the parser
  reads a bare call as one on the implicit object). On a metaclass box a definition is read by the
  rules of the model, on any other box by that box's. On a stereotype (a constraint stuck on its
  box, or `context Entity` naming it; #44) it is a feature of the stereotype's instance (UML 2.5.1,
  12.3.3), worked out on it, so it reads the tags (`def: named : Boolean = table <> null`): every
  constraint of the stereotype reads it on each box the stereotype is applied to, in
  `check_constraints` and in the profile's hints (`uml.stereotype-constraint`). A box's own
  constraints read the box, not the stereotype's instance, and do not see it. On a stereotype it may
  not take the name of a tag. One that
  reads itself, or an operation given the wrong number of arguments, is undecided with the reason.
  A definition may not take the name of an attribute, an association end or an operation of its
  classifier (7.4.4; of a stereotype, a tag), nor one its context defines already: it is not read (the feature, or the
  first definition, is) and its note says so (`ocl.definition`, a warning;
  `ConstraintCheck.conflicts`).
- **On a connection** (#42): a note whose `uml.connection` names the connection (`ELEMENT_PARTS`;
  `connection` only on a constraint), standing where any card of the view does, stuck on nothing.
  UML 7.6.4 draws a constraint on one element as its text near it or as a note tied to it by a
  dashed line; a note is what a constraint is here, so the canvas and the SVG draw a dashed line
  from it to the middle of the line where the view shows both (`tetherToLine`,
  `canvas/notes.ts`). "Add constraint" in the form of a line, or `add_constraint` with
  `relationship_id`, adds one (`addConnectionConstraint`, the event `constraintAdded` with
  `connection`). It goes with its connection (`removeConnections`, `removeObjects`). `self` is the
  connection as an instance of its metaclass (`elementWorld`): `name` (its label), `memberEnd`
  (each end's `name` (role), `type`, `multiplicity`, `lower`, `upper`, `aggregation`,
  `isNavigable`), `endType`, `relatedElement`, `source`, `target`, and a generalization's `general`
  and `specific`, any other's `client` and `supplier`. A diagram has no ids of relationships: the
  relationship names its constraints (`Relationship.constraints`), and `importDiagram` gives each
  the connection made of it. `{ordered}` is no OCL: such a text is kept and has the hint that it
  does not parse.
- **What `self` has** (`uml/oclModel.ts`): an object its slots, read as their attributes' types
  (an attribute of no type by the literal's form, an enumeration's literal as `Colour::red`), an
  attribute with no slot `null`, its links by the role at the other end (the link's, else its
  association's end there, else the class's name, its first letter small), many or one by the
  association's end; an end of its class's associations it has no link at `null`, or an empty set
  for an end of many (#44); `T.allInstances()` the objects
  of `T`. A box of the model has UML's names: `name`, `visibility`, `isAbstract`,
  `ownedAttribute` (each `name`, `type`, `multiplicity`, `lower`, `upper`, the flags),
  `ownedOperation`, `ownedLiteral`, `general`, `provided` and `required` (the interfaces named,
  and those realized or depended on), `interfaceRealization`, `clientDependency`, `ownedRule`,
  `ownedPort`, `owner`; `oclIsKindOf` follows `UML_METACLASS_GENERALS`. A stereotype's instance
  has its tags, typed, and the box as `base_<Metaclass>`, then the box's own.
- **The evaluator** has OCL's values and its three-valued logic: what cannot be worked out is
  `invalid` with its reason ("self.age has no value", "Person has no property 'agee'"), `false and
  invalid` is false, `true or invalid` true. A clause is true, false or undecided (`oclTruth`).
- **Hints** (`OCL_RULES`, `uml/oclHints.ts`, on while the workspace has a constraint; it owns
  every box, since a constraint can be about any): `ocl.invariant` (a warning on the element that
  breaks one, a box or a connection: "Object 'p1' breaks an invariant of Class 'Person': self.age
  >= 0"; after a call, "… of Class 'Account' after the call withdraw(30): …", #44), `ocl.derive` (a slot that says otherwise than the derivation), `ocl.precondition` and
  `ocl.postcondition` (at a call, above), `ocl.init` (an initial value at a create message),
  `ocl.definition` (on the note: a definition not read), `ocl.undecided` (information, with the reason),
  `ocl.unchecked` (information on the note: what of it is not checked), `ocl.syntax` (on the note:
  "does not parse at line 1, column 17: …"), `ocl.context` (a context of nothing, a connection
  that is gone). A stereotype's are UML's `uml.stereotype-constraint`.
- **Loaded when needed** (J72): the parser and the evaluator are `@drillgram/model/ocl`
  (`oclEntry.ts`), apart from the model's index; importing it puts them in place for the hints
  (`uml/oclRuntime.ts`: `OCL_RULES` is light, its rule and a stereotype's constraints ask the
  runtime, which says nothing until then). The hints' worker loads it for the first workspace with a
  constraint, the page for a constraint's form, for hints without a worker and with an agent's
  tools (apps/web `lib/lazyModel.ts`). A constraint is named off its words (`constraintName`), as
  the parser names it for every text it reads (a property test).
- **Off the main thread, once per model**: the hints run in the worker of the hints;
  `checkConstraints` keeps its answer for the model (the object, and through the worker one
  alike, `modelVersion`), so moving cards asks nothing again; a text is parsed once.
- **The form** of a constraint has its title, which may stay empty, and one field, "Constraint", OCL in a monospaced font; what does not
  parse is said under it as it is typed ("Does not parse at line 1, column 17: …") and kept as
  typed when saved, its hint on the note. The key says "Constraint: {OCL} in a note".
- **MCP**: `add_constraint` (`box_id` or `relationship_id`), `edit_constraint`,
  `delete_constraint` and `check_constraints` (per constraint its context and level, what each
  element says, at a call its `clause_kind`, `operation` and `call` (with `via`, the refs it was
  reached through, #44, and `gate`, the gate a call came in through and the message whose arguments
  it took, #45) and what a postcondition `determines` (an end's objects by their names,
  `{owner: 'bob'}`), an invariant after a call its `call`, at a create message `clause_kind: init`, `initial`, `said` and `initial_value`,
  what is `unchecked`, and its definitions' `conflicts`).
  `check_diagram` has the hints.
- **The picture**: the SVG (and the PNG made of it) draws a constraint's note as the canvas does,
  its OCL in braces in a monospaced font, its lines kept, no name (`constraintLines` in
  `scene/drawing.ts`), and the dashed line to a line it constrains. PlantUML writes a constraint as a
  note in braces (`note "{inv: …}" as adult`, tied with `adult .. Person`), one on a relationship
  as `note on link : {…}` after it (`uml/plantumlClass.ts`). Mermaid has no notes: a
  constraint is left as the box it is there. D2 draws it as a page with a dashed line to its box
  and keeps where it is stuck in comments (#43, the D2 section above).
- **XMI** (`uml/xmiConstraint.ts`, among the slices' mappings in `XMI_MAPPERS`; #42): each clause
  a `uml:Constraint` (the first with the box's id, the others `<id>.2`, …) whose specification is a
  `uml:OpaqueExpression` with `OCL` as `language` and the expression alone as `body`
  (`self.age >= 0`, not `inv: self.age >= 0`, which other tools read as an invalid expression).
  The clauses are read off the words (`constraintClauses`, `uml/constraint.ts`: the parser is not
  loaded to write), the same the parser reads (a property test). A pre- or postcondition and a
  body are the `ownedRule`s of their operation (`<class>.operation.<n>`), which names them its
  `precondition`, `postcondition`, `bodyCondition` (`XmiNode.ownerAttribute`) and which they
  constrain; one on a connection constrains the relationship, the rule of an association, a
  packaged element beside any other; any other the `ownedRule` of the box it is stuck on when that
  is written as a namespace, else a packaged element of the model, constraining the classifier
  its context names, else that box. The whole text is in Drillgram's extension (`specification`),
  the kind of a clause UML has no place for (`clause`: an initial value, a pre- or postcondition
  of an operation the class has not), the other clauses' box (`clauseOf`). It takes
  a box only when it writes all of it (`hasOnly`, as every mapping): one with features or abstract,
  or one an association, a generalization or a realization touches, is what no slice maps, its OCL
  in Drillgram's extension (`specification`). Read back (`uml/xmiRead.ts`): Drillgram's own file
  as it was, another tool's OCL constraint of a box as a constraint stuck on it (Reading XMI,
  above).
- **Not yet**: a constraint in another language than OCL (`{ordered}`) is kept as OCL that does
  not parse. A ref's gates (#45) bind a message into it to one inside, but a lifeline inside is
  still the box of the same lifeline outside (UML matches them by the part they represent, a box
  here); a gate of a combined fragment, and an interaction used through two refs whose gates bind
  different lifelines (the first one's is kept), are not read.
