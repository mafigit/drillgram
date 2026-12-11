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
- **Not in this slice:** the text (2/10, 3/10); "Change kind…" offers no SysML shape (its kinds
  carry no SysML data); the SVG and PNG export draw a SysML box as a plain card and its line with
  no ends; Mermaid, D2, PlantUML and XMI write the boxes as boxes (XMI's diagram interchange takes
  the view for a class diagram, `DIAGRAM_KINDS`); no hints.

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
| The MCP tools | `lib/agentTools.ts` (`sysmlBox`, `sysmlRelationship`), `lib/agentEditor.ts` |
