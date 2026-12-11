# SysML v2

SysML v2, based on OMG SysML 2.0, comes in slices (the issues "SysML 1/10" to "SysML 10/10"):
the general view first (J139), then the textual notation read and written (SysML 2/10 and 3/10),
then the other views and the hints. The owner's decisions are in
`context/private/notes/decisions.md`. Say "SysML v2" and "based on OMG SysML 2.0"; never
"compliant" or "certified", in code, docs, the app or a commit.

## Rules for every slice

- **Its own typed layer, not UML.** SysML v2 is not built on UML. A SysML element stays a box
  (`ModelObject`) or a connection, with optional typed data `sysml` (`SysmlElement`,
  `SysmlConnection`), independent of `kind` and of `uml`: a C4 container can be a part def, a box
  can be a UML class and a SysML part def at once. Nothing of UML's code decides anything about
  SysML, and the other way round (one exception, below: a port).
- **Nothing is refused for SysML's rules.** `validateWorkspace` (and `validateDiagram`) check only
  the form of the `sysml` data (`sysmlElementProblem`, `sysmlConnectionProblem`). A multiplicity
  or a type is kept as written; a usage typed by a usage, a cycle of specializations, a type that
  names no definition: those are hints (SysML 9/10).
- **One list of metaclasses for each side, one table of their parts.** A box's metaclass is one
  of `SYSML_METACLASSES` (the definitions `SYSML_DEFINITIONS`, the usages `SYSML_USAGES`, then
  `Package`); whether a box is a definition or a usage follows from it (`isSysmlDefinition`,
  `isSysmlUsage`). `SYSML_ELEMENT_PARTS` says which parts each keeps (`isAbstract`, `shortName`,
  `type`, `multiplicity`, `direction`, `isConjugated`, `doc`, `attributes`, `ports`):
  `tidySysmlElement` keeps those and drops the rest, the form offers them (`sysmlElementHas`),
  `sysmlElementProblem` says "only a port usage is conjugated" of one on another metaclass. A
  connection's metaclass is one of `SYSML_CONNECTION_METACLASSES`, its parts
  `SYSML_CONNECTION_PARTS`'s (none yet). A slice adds its metaclasses to the lists and their parts
  to the tables, from a file of its own; nothing else asks which metaclass a box is to know what it
  keeps.
- **Its own module.** The code is in `packages/model/src/sysml/`; `workspace.ts`, `model.ts` and
  `events.ts` get only optional fields: `ObjectDetails.sysml` (`null`: none any more), `sysml` on
  `DiagramElement`, `Relationship` and the event `connected`, and `sysml` on `connectionTyped`
  (below). The text parser and writer (SysML 2/10, 3/10) live in `sysml/text/`.
- **SysML only where it is in use**, as UML (J117): a SysML control shows only on a view whose
  notation is SysML's (its own or the one it takes on, `isSysmlNotation`) or on a box or line with
  `sysml` data (a line also when an end has it). Workspace-wide entries appear only where the
  workspace uses SysML (`usesSysml` in `lib/sysmlInUse.ts`): "SysML…" in the notation picker stays
  folded until then. On a C4 view the libraries of UML and SysML are no tabs of "Add shape"
  (unless picked under "More libraries" while it is open), even when they were picked last. The
  MCP tools are not the UI and offer SysML everywhere.
- **A notation is a hint.** `sysmlGeneral` ("SysML general view", in `VIEW_NOTATIONS`) opens "Add
  shape" on the library "SysML" and is taken on by the views inside its boxes; a box with `sysml`
  data opens onto a view in it (`ensureViewInside`). It never limits what a view holds.
- **Licences.** Our own code, from the OMG specification's grammar and notation clauses. Reading
  the Release repository's `bnf/*.kebnf`, `*.kgbnf`, its notation pictures and the CC-BY intro
  decks as a reference is fine. Never port the pilot implementation's Xtext or Java code, and never
  copy the Release repository's grammar, library or example files into this repository (they are
  EPL-2.0, [licences.md](licences.md)); test files are our own small examples.
- **Every slice** starts with its journey, gives its tools to agents (`sysml` on the MCP tools of
  boxes and relationships, a J7 step, `tools.json` written anew), puts each new notation, shape and
  line in the key (`CanvasKey.vue`, `export/key.ts`) and keeps `context/` current.

## The general view (SysML 1/10, J139)

- **Definitions and usages.** Part, port, attribute and item, each a definition (`PartDefinition`,
  «part def») and a usage (`PartUsage`, «part»), and a package. A definition is drawn with square
  corners, a usage with rounded ones (`data-sysml` on the card, `.object-card.is-sysml` in
  `main.css`), each with its keyword in guillemets over its name (`sysmlKeywordOf`, with `abstract`
  and a direction); a usage's title says its type and multiplicity, `engine : Engine[2]`
  (`sysmlTitle`). A package is a folder (`SYSML_SHAPE`, given by `addObject`).
- **Compartments.** `attributes` and `ports` are owned features (`SysmlFeature`: name, short name,
  type, multiplicity, direction, conjugation), listed in a compartment each that says its name, a
  row each as SysML writes it (`printSysmlFeature`, `parseSysmlFeature`: `in <m> mass : Real[1]`,
  `fuel : ~FuelPort`). The form has a row per feature, as UML's attributes (`UmlRowsField`); a row
  as it was keeps the feature it was made from.
- **A part inside its owner.** Ownership is the box model's: a part is a box inside its owner,
  added on the view inside it, where the owner is the frame around it. Where the owner is not drawn
  around it, a line of the metaclass `FeatureMembership` says it: a filled diamond at the owner.
- **A port usage is a port.** `isPort` and `portSize` (`uml/component.ts`) take a `PortUsage` as
  they take UML's `Port`: a small square stuck on its owner's border on every view its owner is
  on, on the frame of the view inside it (`withPorts`, J109). This is the one place UML's code
  serves SysML: the box model's ports are not UML's. A port listed in the compartment "ports" is
  a feature only, with no card of its own.
- **Relationships and their ends** (`canvas/sysmlEnds.ts`, from the notation's pictures): a
  specialization and a subsetting have a hollow triangle at the general end, a feature typing the
  same with two dots, a redefinition with a bar across the line, a dependency is dashed with an
  open arrow, a composite membership has a filled diamond at the owner. Each runs from the
  specific, typed, subsetting, redefining or client end to the other, a membership from the owner.
  A line that is UML too is drawn with UML's ends.
- **The event** `connectionTyped` with `sysml` sets what the line is in SysML (`null`: nothing)
  and leaves its `uml` alone; without `sysml` it is UML's, as before.
- **"Change kind…"** offers the library "SysML" where SysML is in use or the view is drawn in its
  notation, after the other libraries with UML's (`kindLibraries`, `isModellingLibrary`). A kind
  carries its SysML metaclass (`BoxKind.sysml`, the event `objectKindChanged`, MCP's
  `change_box_kind` `sysml`), as it carries UML's: the SysML parts the new metaclass has too stay
  (`tidySysmlElement`: a part def's attributes stay on an item def, its ports go), a kind with no
  SysML metaclass leaves the box nothing in SysML, as one with no UML metaclass leaves it nothing
  in UML, and the history says "without (some of) its SysML data". A port usage is refused where
  a UML port is: on a box that stands in none, or that holds boxes.
- **The picture** (`export/svg.ts`, `sysmlCard`, `sysmlEndMarks`; the PNG is the SVG painted)
  draws what the canvas draws: a definition with square corners, a usage rounded, the keyword over
  the name (`sysmlKeywordOf`), a usage's title, the named compartments; a package its folder; a port
  usage its square on the border with its title beside it; every line's ends. It is laid out as a
  UML classifier (`classifierParts`, shared with `umlCard`).
- **The text formats that are no SysML** (`sysml/plain.ts`, kept so by `sysml/__tests__/formats.spec.ts`):
  Mermaid, D2 and PlantUML write a SysML box as a plain box with its «keyword» and its name
  (`sysmlNamed`: `«part def» Vehicle` on one line; D2 the keyword over the name, with a comment
  `# SysML <metaclass>` so that it is read back as the name alone) and a SysML line as a plain line;
  none reads SysML back. A box that is UML too is written as UML. PlantUML refuses a view drawn as
  the SysML general view in words, as any notation it has no writer for. XMI is UML: it leaves
  SysML's data out (`withoutSysml`) and writes a SysML box as a box of no UML (a class) and a line
  as a dependency; a port usage is stuck on nothing there (only a UML port or a note is), so its card
  stays where it was drawn and comes back as a plain box. Its diagram interchange takes the view for
  a class diagram (`DIAGRAM_KINDS`), which is what those boxes are in UML. SysML's own text comes
  with SysML 3/10 (#95).
- **Not in this slice:** the text (2/10, 3/10); no hints.

## Where things are

| What | Where |
| --- | --- |
| Types, the lists and tables, well-formedness, tidying, the keyword, the folder | `packages/model/src/sysml/model.ts` |
| A feature as SysML writes it, read and written; a usage's title | `sysml/features.ts` |
| The text parser and writer (SysML 2/10, 3/10) | `sysml/text/` |
| The fields on the box model, `setConnectionSysml`, `connect(…, uml, sysml)`, the check | `diagram/workspace.ts`, `diagram/model.ts`, `diagram/events.ts` |
| The library "SysML", the form's rows, a card drawn the SysML way (`drawnAsSysml`) | `apps/web/src/components/canvas/kinds.ts`, `canvas/sysmlForm.ts`, `AddObjectForm.vue` |
| The card, its measure | `canvas/ObjectNode.vue`, `canvas/cardRoom.ts` (`sysmlProbe`) |
| A line's ends, the line's form | `canvas/sysmlEnds.ts`, `canvas/ConnectionEdge.vue` |
| Where SysML is in use; the notation picker's "SysML…" | `lib/sysmlInUse.ts`, `DiagramEditor.vue` |
| The key | `export/key.ts` (`DiagramKey.sysml`, `sysmlKeyParts`), `canvas/CanvasKey.vue`, `export/svg.ts` |
| The SVG and PNG: a card, a port, a line's ends | `apps/web/src/export/svg.ts` (`sysmlCard`, `portCard`, `sysmlEndMarks`) |
| Mermaid, D2, PlantUML and XMI: a plain box with its «keyword», SysML left out of XMI | `sysml/plain.ts` (`sysmlKeywordOf`, `sysmlNamed`, `withoutSysml`), `diagram/d2.ts` (`drawnSysml`) |
| "Change kind…": the kind's SysML metaclass | `diagram/workspace.ts` (`BoxKind.sysml`, `changeKind`), `canvas/kinds.ts` (`kindLibraries`) |
| The MCP tools | `lib/agentTools.ts` (`sysmlBox`, `sysmlRelationship`), `lib/agentEditor.ts` |
