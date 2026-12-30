# SysML v2

SysML v2, based on OMG SysML 2.0, comes in slices (the issues "SysML 1/10" to "SysML 10/10"):
the general view first (J140), then the textual notation read and written (SysML 2/10 and 3/10),
then the other views and the hints (SysML 9/10, J148). The owner's decisions are in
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
  `SYSML_CONNECTION_PARTS`'s (those of the interconnection view's lines, SysML 4/10). A slice adds its metaclasses to the lists and their parts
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

## The general view (SysML 1/10, J140)

- **Definitions and usages.** Part, port, attribute and item, each a definition (`PartDefinition`,
  «part def») and a usage (`PartUsage`, «part»), and a package. A definition is drawn with square
  corners, a usage with rounded ones (`data-sysml` on the card, `.object-card.is-sysml` in
  `main.css`), each with its keyword in guillemets over its name (`sysmlKeywordOf`, with `abstract`
  and a direction); a usage's title says its type and multiplicity, `engine : Engine[2]`
  (`sysmlTitle`). A package is a folder (`SYSML_SHAPE`, given by `addObject`). A kind picked in the
  form sets its own outline; a form opened and saved with nothing typed leaves the one the box has
  (J186), as in UML.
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
  a feature only, with no card of its own. Its title stands outside its owner, on the side away
  from it (`portNameOutside`, `[data-outside]` in `main.css`, `portCard` in the picture): the owner
  lists its features inside, and a title there covered them (a UML port keeps its name inside, its
  interfaces' lollipops and sockets outside). The rows of a SysML compartment start 16 px in, clear
  of the half port (12 px) that reaches into the card (`.card-compartment.is-sysml`, `SYSML_ROW_X`).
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
- **The picture** (`scene/drawing.ts`, `sysmlCard`, `sysmlEndMarks`; the PNG is the SVG painted)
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
  with SysML 3/10 (#95): File ▸ Export ▸ SysML v2, below.

## The import (SysML 2/10, J141)

- **File ▸ Import ▸ SysML v2** (last, beside XMI: SysML is chosen on purpose, J117) reads a `.sysml`
  file or pasted text off the main thread (`workers/sysml.worker.ts`, `lib/sysmlImport.ts`) with
  `readSysmlDiagram` (`sysml/text/import.ts`) and brings it onto the open view as one change
  (`bringSysml`, `diagramImported`): one undo takes it back. SysML v2 text pasted into another
  format's dialog is read as SysML v2 (`isSysmlText` in `lib/pastedKind.ts`, by its first words,
  without the parser); `import_diagram` refuses it ("import it as SysML v2": `import_sysml`).
- **Where it does not read**, the dialog closes (its backdrop would hide the card) and an error card
  says the line and the column (`Line 3, column 19: …`); nothing comes in. An agent gets the same
  words as the tool's error.
- **What becomes a box**: a package (a folder; a library package too), and a part, port, attribute
  or item, each a definition or a usage, nested in its owner (`DiagramElement.inside`, then
  `ModelObject.parent`). A port usage is a box on its owner's border, as one drawn (J140); one the
  file places nowhere and nothing is wired to stands on its card's left or right side, the side
  with fewer, below its keyword and a name of two lines (`SYSML_PORTS_TOP`; `importedPorts`,
  `portsAround`'s `sides` and `top`), and the card is as tall as its ports need there, a step
  for each two (`sysmlPortsHeight`), the layout engine keeping room beside it for their titles
  (`lib/sysmlPlaces.ts`). Before (2026-12-12) they went round the border, the top and the bottom
  too, and the public examples' part defs had their titles written over each other and over the
  attributes. An
  attribute usage owned by a box that lists attributes is a row of its compartment when a row says
  all of its header but its value (its own name, at most one type, a multiplicity, a direction, a
  short name, no members, no other modifier); else a box. A port usage is a row of its owner's
  compartment "ports" instead where the package at the end lists it so (`DiagramRow`, below "The
  export") and a row says all of it. A box's first `doc` is its `doc`.
- **Lines**: a definition's `:>` that names a box of the file is a `Specialization`, a usage's `:>`
  a `Subsetting`, its `:>>` a `Redefinition`; a `dependency` whose clients and suppliers are all
  boxes a `Dependency` from each client to each supplier, labelled with its name. A usage's type is
  its `type`, said on its card, not a `FeatureTyping` line (the title says it). A name the file does
  not have (the standard library's) draws nothing. A header's name that finds nothing though the file
  has a box so named (`SysmlRead.leftOut`, `text/leftOut.ts`, #119: a member of another box named
  without it, a name in a ring of headers, below) draws nothing either and is told, a sentence each
  for the first five, then how many more: "wheel::Power refers to Engine::'Front Wheel', which could
  not be found; the line was left out." It is told only where the name can be found nowhere: nothing
  it is looked for in (the owners outward, what they inherit and import) leads out of the file, as
  else it may be found there (`:>> length` of a library's curve). Under a lost header only that
  header is told, not the names that wait for it; in a ring all are. None of the Release
  repository's 310 files is told of, each alone and each folder as one model (2026-12-24).
- **A usage of no name of its own is called by what it stands for** (`SysmlTextElement.calledName`,
  #119; `namingFeature()` of SysML 2.0, 8.3.6.4, 8.3.17.14, 8.3.20.4 and 8.3.26.6): `perform
  Tasks::steer;` is found as `steer`, an `exhibit` and an `include` alike, a `variant`, a
  requirement's `require`, `assume`, `frame` and `verify`, a view's `render`; not an `event`, an
  `assert` or a `satisfy`, and none with a name or a short name of its own. What it stands for goes
  before what it redefines. Its name is the last one written, as `effectiveName` has it for `:>>`:
  through an alias SysML would say the name behind it. No name ends at the element it is written on,
  else `require mass;` would find itself where an import or a header leads back to its owner: the
  search goes on to the next one of that name (`Resolver.member` with `except`, an answer kept apart).
  An element with a name may be gone through (`part engine :> engine::spare`), and a chain may end at
  it as the feature of another (`total = sum(parts.total)`); one called by what it stands for is not,
  as it has that name only once the name is found, but in an expression, which gives it no name (`:>>
  total = sum(parts.total)`). A search that passed over all usages whose own names are being looked
  for, as a reader that knows no name before it has found one, would have answers that hold for a
  moment only, and looked for them again without end in a ring of headers. A box keeps the name it had
  on its card. A line whose name finds one that is no box goes on to the box it stands for
  (`resolveTo`: `:> mass` beside `require mass;` runs to the requirement), and an edit writes a name
  anew only where it finds neither (`exportNames.ts`). Read with it, 29 names of the 310 files find
  what they did not, none finds nothing that found something, 3 lines came and 5 run to the perform
  nearby and not to the action or the part around it (2026-12-24).
- **Everything else is kept as its text, untouched** (`SysmlTextElement.text`, from its first token to
  its last): on its owner's `sysml.unmapped`, in the order of the text (an action, an import, a
  comment, a second doc, a dependency to a name not in the file), or at the top of the file on the
  source's `unmapped`. What is inside kept text stays in it.
- **For the export (SysML 3/10, below)**: the text is kept whole, byte for byte, on the workspace
  (`Workspace.sysmlSources`: `{ id: 's1', text, view, unmapped? }`, the view it came onto), and
  each box says where in it it was read from (`sysml.origin`: `{ source: 's1', path, qualifiedName? }`;
  `path` the indexes of `SysmlTextElement.members` from the top of the file, which finds an element
  without a name too). An edit of a box's SysML data keeps `origin` and `unmapped` unless it says
  them (`keptSysmlSource` in `editObject`); `sysml: null` takes all off. A copied box keeps its
  origin: two boxes may name one element. Header text the box does not show (a value, a second
  type, metadata) is only in the source.
- **Views and places**: the open view takes the notation `sysmlGeneral` when it has none; each
  package's view (the view inside its box) and every other view inside a box opens onto it. The
  layout annotation (`DiagramLayouts`, SysML 3/10) is no box and no kept text; its other metadata
  gives back what the export's diagram drew beyond SysML (below); its rows place the
  boxes: a view inside a box is the annotation's view named by that box's qualified name, the open
  view any view whose name is no element's qualified name (`readSysmlDiagram`'s `places`). On each
  view the boxes it places keep their places (as large as their text needs, at least), and the rest
  are arranged by the layout engine among themselves, with the lines between them and what is in
  them, to the right of the placed ones (`lib/sysmlPlaces.ts`); `diagramImported`'s `inside` puts the
  nested ones on the views inside their owners (`importDiagram`'s `insidePlaces`).
- **MCP**: `import_sysml` (text in; the boxes made, each with its id, name, metaclass and parent,
  `kept`, how many members were kept as text, and `left_out`, the headers' lines left out, where
  there are any), a J7 step.
- **A folder of files** (J150): a model is often kept as a folder, a top-level package a file, each
  naming the others' (`private import Ports::*;`). The dialog's "Open a folder" (`webkitdirectory`)
  takes the `.sysml` files of a folder and of the folders in it (`isSysmlFileName`: none hidden,
  nor in a hidden folder; a README is not read); "Open files" takes several picked together (a
  tablet picks no folder), one picked alone goes into the text as before. The dialog lists them
  by their paths (`chosenSysmlFiles` in `lib/sysmlImport.ts`) in the order they are read in, by
  their paths, character by character (`sysmlFileOrder`). `readSysmlFiles` (`sysml/text/files.ts`)
  reads them as one text, one after the other with a line break between two where the first ends
  without one (`joinSysmlFiles`): SysML's packages at the top of a file are global, so the parser's
  own resolution finds a name of one file in another, as a tool that reads the folder does, and
  everything after the read (one source, origins, the export byte for byte) is the one text's.
  The source keeps where each file starts (`SysmlSource.files`, `{ name, start }`, checked for its
  form). Where it does not read, the error is the first file's, in the order read, that does not
  read alone, with its own line and column (`SysmlSyntaxError.file`, "parts/Engine.sysml, line 2,
  column 19: …"): read together, a brace left open takes in the files after it and the text ends
  in the last one, which is not to blame. MCP: `import_sysml` takes `files` (each `{ name, text }`)
  in place of `text`.
- **Measured** on 2026-12-12 over a public example model of six files, a top-level package each
  that imports the others (a surveillance drone, `elan8/sysml-examples`, MIT, outside the
  repository): read as one model in 29 ms, 178 boxes and 115 lines (110 with each file read alone:
  5 lines run to a box of another file), 40 views; imported through `diagramImported` into a valid
  workspace, one source of six files, and exported unedited byte for byte. A brace doubled in one
  file is blamed on that file and its line.
- **Not yet (folders):** the export writes the one text, the files one after the other; it does
  not write the folder back as its files (`SysmlSource.files` keeps where each starts, for that).
- **Measured** on 2026-12-12 over the Release repository's 310 `.sysml` files of tag `2026-10`
  (outside the repository): all 310 read, imported into a workspace and valid; 7,613 boxes (531
  packages, 3,728 attribute usages, 966 part usages, 1,173 attribute defs …), 732 lines (386
  redefinitions, 173 specializations, 161 subsettings, 12 dependencies), 6,017 members kept as text;
  reading all of them took 0.16 s, bringing them into workspaces 0.19 s.

## The export (SysML 3/10, J142)

- **File ▸ Export ▸ SysML v2** (`.sysml`), offered where the workspace uses SysML (`usesSysml`, as
  XMI where it uses UML) on any view but a flow, and MCP's `export_diagram` with `format: 'sysml'`
  everywhere. It is `sysmlFormat` (`sysml/format.ts`), in `diagramFormats` and `diagramWriters`,
  with `runDiagramFormatContract`; its reading and writing live in `@drillgram/model/sysml-text`
  (`sysml/text/export.ts`), which puts them in place when it is loaded, so the page opens without
  the parser (J72). The app writes in the worker that reads (`workers/sysml.worker.ts`,
  `writeSysmlInBackground`): an imported text is parsed again to be edited.
- **What a view writes** (`sysmlDiagramOfView`, `sysml/view.ts`): the boxes placed on it and every
  box of the text imported onto it (`SysmlSource.view`), with all that stands in them, nested by
  `ModelObject.parent`; the connections between any two of them; each box's place on the view it
  stands on (the view inside its owner, or this one) as `Diagram.layout`; the view's title. In SysML
  the model is the text and an owner holds its members, so a view writes the model under its
  boxes, not only what it shows; a box of the text the view no longer shows stays in the text.
- **A drawn model is written fresh** (`writeSysml`): each box a definition, a usage or a package by
  its metaclass (a box with no SysML data a `part`), nested as `sysmlTree` nests it (a part owned
  by a line of feature membership in its owner); the rows of its compartments, its doc and its kept
  text as members; a specialization or a subsetting as `:>`, a redefinition as `:>>` and a line of
  feature typing as the type where the box says none, in the header; dependencies and plain lines
  as `dependency Name from A to B;` after the boxes. A name in a header is the target's name alone
  where SysML finds it from there, else qualified as far as needed, else from the top (`$::`,
  `sysmlReferenceName`). It is found as SysML's name resolution finds it (KerML 8.2.3.5): among the
  owned members of each owner outward, and the members it inherits, as far as the diagram knows its
  supertypes (the lines of specialization, subsetting, redefinition and feature typing, and a type
  that names a box; `SysmlTree.generals`): an inherited member hides a box of the same name further
  out, which is then qualified (`part e : P::Engine;`). A supertype of the standard library is
  unknown and hides nothing.
  A name found among what an owner inherits is written only where that can be told without the name
  itself (#119): in a ring of headers (`wheel :> Power`, and Power inside it `:> Engine::'Front Wheel'`
  with Engine one of the members Power would give wheel) the name waits for its own answer, and a
  name pending resolution is not resolved again (KerML 8.2.3.5), so a reader finds nothing by it. The
  box is then named with its owners (`inheritsUntold`). The same where two that a box inherits from
  each have one of the name, and where the way outward to the box found goes past an owner in such a
  ring and another box has the name, which that owner may give.
  A `perform steer;` is a member called steer to all this (`calledName` in `tree.ts`): it hides an
  action of that name further out, which is then `$::steer`, gives its owner's heirs a steer, and has
  the members of what it performs. A new one gets a name of its own (`withBehaviourNames`) where a
  line names it, or goes through it, and it is not the one found by that name; one of an imported
  text (`keepNamesFound`) where a name written there finds it by no way. There the names are read
  again after each round of mending, as one written anew changes what a box inherits, the last rounds
  naming from the top of the text (`$::`), where nothing inherited is asked for; and each written name
  is asked for in a reading of its own too, as in a ring what a name finds may depend on what was
  asked before it.
- **An imported text is written from itself** (`SysmlTextEditor`), changed only where the
  workspace differs from what the text says; unedited, byte for byte. What changed is found by
  comparing, not by replaying the history: each box names its element by `origin` (else, a box
  without one, by the element's qualified name), and is compared with that element as the import
  reads it; the lines between such boxes with the lines the import reads. So a rename is a new name
  in the element and in every name of the text that points to it (`renameInReference`), the
  rows of a compartment are edited in place (by their order when as many as before, else by their
  names; new ones after the last), a type, a multiplicity, `abstract`, a direction and a doc are
  set where they are, a box moved goes to the end of its new owner, a new box to the end of its
  owner or of the file, a box gone is taken out with what is in it (an owner whose body is left empty is written with `;` again, as before a member was added), the names of a header are set
  anew where its lines changed (names that are no box, the standard library's, stay), and a
  dependency statement goes when one of its lines did, a new line is a statement at the end.
  A box whose metaclass changed is taken out and written anew. An edit the text has no place for
  is a `DiagramFormatError` with the box's name. A short name (`<V1>`, a requirement's id) is set,
  changed or taken out where it stands, on a box and on a row (`setShortName`), quoted as it was.
- **The names of the text follow** (`text/exportNames.ts`, `keepNamesFound`): after the edits, every
  name of the text is read again as the document resolves it (owned, inherited, aliased, imported,
  outward), and one that no longer finds what it found is written anew: a box moved to another owner,
  a short name changed, a rename that an inherited member of the same name now hides. It gets the
  shortest name that finds its element from where it is written, a qualified one stays qualified
  (`Vehicles::Engine` becomes `Power::Engine`, not `Engine`), a `$::` one from the top, and a name
  that used the old short name the new one. A name that found nothing before (the standard
  library's) stays as written. Every step of a chain is looked at: where a later step no longer finds
  its element (`car.engine.fuelIn`, the engine moved out of the car's type), the chain goes on to it
  through the features of the step before where a way leads there (`car.powertrain.engine.fuelIn`,
  the engine moved into the type of the car's powertrain; `featurePath`, at most three features in
  between). Else, where the element stands in a package or at the top, it starts anew at it by the
  shortest name that finds it (`Spares::engine.fuelIn`), the steps after it kept; where it is a
  feature of another type, the name is cut after the last step that still finds its element
  (`connect tank.fuelOut to car;`, `attribute load = car;`): started anew there
  (`Chassis::engine`) it is no accessible feature, which the pilot refuses as a connection's end
  and in an expression alike ("Must be an accessible feature", 2026-12-12), and `car` is where the
  line is drawn. `sysml.connection-chain` says so on the line before the export. The names a header written anew gives (its lines changed,
  or a box new) are read again too, each against the box it was written for, the kept ones and the
  new ones alike: `part def Car :> Kinds::Vehicle, Base` where Vehicle moved and Base is new, a name
  an alias of the text hides that the diagram does not know of qualified. Unedited, nothing is read
  again.
- **The package at the end** (`DiagramLayouts`, `sysml/tree.ts` `sysmlDrawingOf`) is the layout of
  every view (the view by its title, the view inside a box by the box's qualified name), and, only
  where there is one, what the diagram draws that SysML has no word for: `DiagramView` (a level or
  a notation other than a context diagram in the SysML general view), `DiagramBox` (a box's id and
  C4 kind, description, technology, `external`, instances, `sysml = false` for a box with no SysML
  data, `role = "boundary"` for C4's frame and `role = "enclosing"` for the box around it, J96, a
  part around the frame and its siblings; its `fill`, its `shape` where it is not its metaclass's,
  `shape = "none"` where its metaclass gives one and it has none, a package without its folder
  (`SYSML_NO_SHAPE`); its `icons` by their names with a space between), `DiagramLine` (a plain line, written as a
  dependency; with `metaclass`, a line of SysML the text writes itself, for its `colour` and
  `style`, dashed or dotted, after the plain ones in an order of their own, as the text reads its
  lines back in its order, not the diagram's) and `DiagramRow` (a port of the compartment "ports", written as a
  `port`, which the import would read as a box: `compartment = "ports"`). The layout of a view inside
  a box keeps its switch "Draw … around it" (`View.enclosing`, J96) as `enclosing = true;` or
  `false;`, only where it is switched (a view of no cards gets a layout for it), carried by the
  format as `DiagramElement.viewEnclosing` (`sysmlDiagramOfView` sets it, `importDiagram` puts it on
  the view inside the box, as stored, not made plain): read back, the box around follows the switch,
  not the kinds. A box of no name has no view the layout can name, and keeps no switch. The import reads them
  back (`readSysmlDrawing`): a C4 diagram goes through SysML v2 and comes back the same, which the
  format's contract asks. Each new feature is an optional `ScalarValues::String` as before, and a
  definition lists the features added after the first texts (`fill`, `shape`, `icons`,
  `metaclass`, `colour`, `style`) only where a usage says them: a text written before stays as it
  was. `DiagramElement.icons` carries a box's icons from the workspace (`sysmlDiagramOfView`) and
  back (`importDiagram`); the other formats leave them out. An imported text keeps its own
  package while nothing but names changed: the import notes what the export would then write, each
  box named by its element, not its name (`SysmlSource.layout`); the export writes the package anew
  only when that differs, or when it names a box that was renamed or moved. Read as the format,
  the text's own package read the same way stands for that note. Written anew, the package says
  only what the diagram has now: a port row taken out takes its `DiagramRow` with it, and a package
  left with nothing is taken out.
- **Read** (`sysmlFormat.parse`, `readSysmlFormat`): as the import reads (`readSysmlDiagram`), with
  the places of the layout as `Diagram.layout` and its view's name as the title. A text the model
  says in full (the writer writes it the same from the model alone) keeps no copy of itself:
  `parse(serialize(model))` is the model, ids aside, and `serialize(parse(text))` is the text.
- **Properties** (`text/__tests__/exportProperties.spec.ts`): an imported text written back without
  an edit is the same text, on generated texts; a drawn model written and read again is the same
  model, the same boxes, data, nesting, lines and places, on generated models.
  `exportRings.spec.ts` does it for models whose headers run in rings, drawn and edited in an
  imported text (#119).
- **The official examples check** (SysML 10/10, below) has the pilot implementation read what the
  export writes: a drawn diagram fresh and the round trips edited; all accepted (2026-12-12).
- **Measured** on 2026-12-12 over the Release repository's 310 `.sysml` files of tag `2026-10`
  (outside the repository): all 310 written back byte for byte, read as the format and through a
  workspace (imported, then the view exported); one element renamed in each of the 295 with a box of
  a plain name: in all of them only that name and the 210 names that pointed to it changed, and the
  text read again. All 310 written back in 0.9 s.
- **Measured** again on 2026-12-12 (#95's gaps, same corpus, outside the repository): all 310 still
  written back byte for byte, as the format and through a workspace, and imported into valid
  workspaces. In each of the 245 files with a definition in a package, that definition moved to the
  top of the file: every name of the text that found an element before finds the same one after, in
  all 245; without `keepNamesFound`, 100 names in 38 files found nothing or something else. One box
  renamed in each of 281 files: no name found another element after the rename. The 310 files
  read, written and compared in 3.8 s together, the format's round trip 0.6 s of it.
  With SysML 7/10 and 8/10 merged: still 310 of 310 both ways (a sequence's messages imported as
  the app does, `importNamedInteractions`); moved in 250 files, every name followed (103 names in 40
  files without `keepNamesFound`).
- **Which path a "through a workspace" number measures** (#98, 2026-12-12): the app imports a file
  with one event, `diagramImported` (the file's places on top and inside), which runs
  `importDiagram`, then `importNamedInteractions` (the sequences), then what every change runs
  (`keptPorts`, …). `importDiagram` alone leaves the sequences out (307 of 310 then), and
  `importDiagram` with `importNamedInteractions` but without the event skipped `keptPorts`, which
  moved a port of a port on a frame 40 px on every change (`frameOf` grew around the ports stuck on
  the frame's own port): 5 files then came back with a layout nobody made. Measured since through
  the event: 310 of 310 byte for byte, and as the format and as `importDiagram` with
  `importNamedInteractions` 310 of 310 too. `deploy/sysml-check`'s read step measures the event's
  path, so this cannot be missed again.
- **Measured** on 2026-12-12 (the export's last gaps, same corpus, outside the repository, in the
  app's image of the check): in each of the 71 files where a later step of a chain names a box, that
  box moved to the top of the file: every name that found an element in all its steps before finds
  the same one after, in all 71; 104 names were written anew. Through a workspace (`diagramImported`),
  the switch of the box around the first view inside a box that has one, switched against its kind:
  kept and written back byte for byte in 257 of 259 files; the other 2 are boxes of no name (no
  view the layout can name). A package's folder taken off: back without it in 307 of 307. The first
  SysML box coloured, exported, imported again and exported unedited: the same text in 310 of 310
  (before, 308: the package at the end was written anew where nothing in it changed, since a box of
  no name, `action`, has no qualified name in the text and was taken for a box renamed; written
  anew, a port 12 px off or a tab at the end of the file changed). A port row added to a part def
  and taken out again, as the format: no `DiagramRow` and no package left in all 156, 153 byte for
  byte (85 before: the body `{ }` the row made of a `;` stayed; a body left empty is `;` again); the
  other 3 kept the tabs that end a body's first line (`{<tabs>`) at the end of the line before the
  row, where the row's line copied them; a new member's line takes the blank lines before the last
  member, not the spaces that end a line, and they come back byte for byte too (156 of 156). `deploy/sysml-check`: 310 of 310 byte
  for byte, read, imported, and our 47 samples, `round-trip-export-gaps-edited` among them (ends cut,
  started anew and gone on through a feature, a `;` given back), accepted by the pilot.
- **Not yet:** a switch "Draw … around it" of the view exported from is not written (it is the view
  the text is imported onto, and keeps its own). A line has no icons.

## The interconnection view (SysML 4/10, J143)

- **What it adds** (`sysml/interconnection.ts`, registered by one line each in the lists and tables of
  `sysml/model.ts`): the boxes `ConnectionDefinition`, `InterfaceDefinition`, `FlowDefinition`
  («connection def», a definition's parts), offered in the library "SysML"; the lines
  `ConnectionUsage` (`connect a.p to b.q`), `InterfaceUsage` (`interface a.p to b.q`),
  `BindingConnectorAsUsage` (`bind a = b`, SysML 2.0's metaclass of `bind`), `FlowUsage`
  (`flow of Fuel from a to b`) and `SuccessionFlowUsage` (`succession flow …`), each from the end
  written first to the second. A line's parts (`SYSML_CONNECTION_PARTS`): `sourceChain`,
  `targetChain`, `type` (a connection's, an interface's, a flow's definition, as written) and a
  flow's `item` (as written after `of`); its name is the line's label.
- **Feature chains as ends.** An end may name a nested feature, `powertrain.engine.inlet`: the line
  runs to the innermost box of the chain, each step a box inside the one before, and keeps the chain
  as written. A chain that goes on into a part's type (`engine.fuelIn`, `fuelIn` a port of the part
  def `Engine`) runs to `engine` and is kept whole. This is what UML 2.5.1 could not say (#44,
  docs/agents/uml.md: a connector to a part in another box).
- **The view** `sysmlInterconnection`, "SysML interconnection view", in `VIEW_NOTATIONS`: a hint, as
  the general view; it opens the library "SysML", and a SysML box on such a view opens onto one
  (`ensureViewInside`). Nesting is the box model's: a part's parts are on the view inside it, the
  part the frame with its ports on it (J109), and a line whose end lies deeper comes to the card it
  stands in (`liftedConnections`); on the view inside, what its parts are connected to stands around
  the frame, so a line two levels down runs between its own ports there.
- **A part inside its owner's card on one view** (`sysml/nesting.ts`): the general view does not
  nest on one view (a part beside its owner is a card of its own, its membership a line), so the
  interconnection view draws the owner as a container, as SysML's interconnection view does. Where
  an interconnection view shows a box and a box inside it, however deep (put there with "Add
  existing object", by a SysML view's `expose a::**`, by an agent), the nearest box above it on the
  view is its container (`nestedCards`). After every change (`keptNestedParts`, in `events.ts`
  between two runs of `keptPorts`): a part new on the view goes into its container's card, placed
  from a part of its owner already there as the two stand on the view inside the owner, else under
  the container's title or under what it holds, unless it lies in the card already (a saved
  layout); a container moved takes what it holds along, however deep, ports too, and none of that is
  in its way where it is dropped (`cardsAround`, `linesAmong` in apps/web's `session/places.ts`: the
  engine is told of the other cards alone, a line to a port as one to its box; it refuses a line to
  a card it does not know, and until 2026-12-22 a card with ports then went back); each container is as large as
  what it holds needs (24 px around, 56 px above for its keyword and name), its ports on its new
  border; a card or container it grew over goes below it with its ports (40 px apart). A part and
  its container are in neither's way when one is moved (`nestedWith`, in `moveObject` and
  `fitsOnView`). On the canvas a container's card shows what it holds through it (`is-container`,
  `data-container`), what is deeper lies over it and comes later in the picture; lines run to the
  parts in it, no longer lifted to it, around them: for the router a container is its head only, and a
  line to a port comes to it from outside its owner, which is in its way (`canvas/portRoutes.ts`). Nothing of the text changes: only places and sizes, which
  the layout's package keeps.
- **What a part has from its definition** (J152, `sysml/inherited.ts`): a text says a part's parts
  and ports on its definition (`part sensing : Sensing;`, `Sensing` with `part controller :
  Controller;`), so the model keeps them on the part too. After every change
  (`keptInheritedFeatures`, in `events.ts` before the nesting and the ports) each part usage typed
  by a part def of the model has a copy of each part, port and junction the def owns, with all that
  stands in them, and of each interconnection line of the def between two of them; a copy typed by
  a def has that def's in turn, eight levels at most, a def never twice on one way down (nor a def
  in its own parts). A member the usage has itself by the same name is not copied. A copy's id is
  the usage's and the member's joined by `__` (`sensing__controller`, `sensing__controller__pwrIn`),
  so a copy of a copy has the id the copy's own inheritance gives it and a line of the def lands on
  the copies of its ends by their ids; its `sysml.inherited` names the member it stands for (on a
  usage, a junction and an interconnection line: a part of the form, `inherited` in the parts
  tables), its origin and kept text are left off. A copy is kept as its member says it: an edit of it (its name, form,
  kind, colour, icons, tags, a delete, a move into another box, a box or a port added in it) is
  refused before it is made, on an error card that names the definition where it is changed
  (`inheritedChangeProblem`, in the editor's `dispatch` and the agent's); moving its card, taking
  it off a view and connecting it are no edits. A copy no def says any more goes, from every view.
  A line whose chain goes on past its end box (`sensing.controller.pwrIn`) runs to the deepest box
  the chain names, copies too, and back up to what is left when a copy goes. On an
  interconnection view a copy of a part or a junction is put where its owner stands, when it is new,
  its owner new on the view or the view new to the notation (taken off, it stays off), and the
  nesting puts it in its owner's card, as large as its member's card on a view that shows it; its
  ports come with it, each where its member (or the member's member, as far as one is shown)
  stands on its own box's card there, the box grown to that card's size, so a definition's ports
  on its sides stay on the sides of each part typed by it; a copied line where both its ends
  are. A line drawn by hand to an inherited box keeps the chain down to it from the box of its own
  it stands in (`sensing.sensor.dataOut`), which the export writes. The canvas and the picture title a copy with SysML's caret: `^controller : Controller`
  (`sysmlTitle`). None of it is the text's: the export leaves the copies and copied lines out and
  writes each line from the box of its own its chain starts from (`ownEnd`, `sysmlDiagramOfView`);
  the hints read the model as the text says it (`asWritten`); after an import the layout the export
  would write is noted once all this has run (`withSysmlLayoutsCaptured`), so an unedited text
  comes back byte for byte. An import opens a SysML box whose parts (or their ports) are connected
  by an interconnection line onto an interconnection view (`connectsParts`, `importDiagram`), the
  others onto the general view as before.
- **The names of ports outside their cards take room** (`outsideNameBox` in `uml/component.ts`,
  about 6.6 px a character, 3 px off the port; `portNameBoxes` on a view): a container goes round
  the names of the ports of what it holds, a part new in it goes right by the names on its left
  side, and the cards pushed below a container count their ports' names (`nesting.ts`); the frame
  of the opened box goes round them too, in the model (`frameOf`) and in the editor. The import's
  arrange keeps the same room beside each card (`lib/sysmlPlaces.ts`).
- **A container's title is one line** (`nesting.ts`, `NESTED_NAME_CHARACTER`, about 8.6 px a
  character of its 15 px): the container is at least as wide as its title needs, so the parts it
  holds, from `NESTED_HEAD` below its top, never cover a second line; far out, where the name grows,
  it ends in an ellipsis (`.is-container .card-name` in `main.css`). Its "has parts" badge stands
  near its right corner, clear of the badges of the cards it holds at their left corners.
- **A SysML view that shows another package's boxes** (none of its own box's parts) draws no frame
  of its box (`framed` in `DiagramEditor.vue`): an empty one stood over the cards it exposes.
- **Arrange with parts inside their owners' cards** (#103, `lib/arrangeNested.ts`, called by the
  editor's `arrange`): each container's parts are laid out among themselves first, the deepest
  first, then the container is one card among the others at its level, as large as its parts and
  their ports need (`NESTED_PAD`, `NESTED_HEAD`, never smaller than a card), and its parts go where
  it goes; a line to a part is one to the card that stands for it at that level. A container is
  sized as `keptNestedParts` sizes it: around the names of its parts' ports too, as wide as its
  title, not around notes. At the top the engine is given a container `NESTED_GAP` less the engine's
  own gap (20) larger on each side, and every card with what stands on its border (ports and their
  names), so `keptNestedParts` pushes nothing below it: arranged again, nothing moves, but where a
  port had to go elsewhere on a container made shorter (the third press at the latest). The model's
  `arrangeView` takes two cards that lie on each other where one stands in the other
  (`oneInOther`; until 2026-12-22 it refused the whole arrangement, and nothing moved), and a part
  the arrangement placed stays there, though its container's corner went elsewhere. The layout engine is
  asked once per level and is not changed (cards of any size, as a frame's block). A container is
  laid out so only where it and all it holds on the view are arranged; a selection of some of its
  parts is laid out flat, as before.
- **On the canvas and in the picture** (`canvas/sysmlInterconnection.ts`, `sysmlEnds.ts`,
  `scene/drawing.ts`): a flow has a filled arrow at the end its item flows to, a succession flow is
  dashed too; a connection, an interface and a binding have no mark. A line says, as SysML's notation
  labels it (`interconnectionLabel`), «interface» or «succession flow», `=` for a binding, its
  declaration `hose : FuelLine` and a flow's item `of Fuel`. A port usage's direction is an arrow
  in its square, into its owner (`in`), out of it (`out`), both (`inout`), by the side it stands on;
  its conjugation is the `~` of its title. The key lists each line and "Port direction".
- **The import** (`sysml/text/importInterconnection.ts`): the three definitions are boxes; each of
  the five statements is a line when it says no more than a line keeps (a name, one type, a flow's
  item, two ends that are chains alone) and its ends' first steps are boxes. Kept as text: one with
  members, an end with a name or a multiplicity of its own (`[1] a ::> x`) of a connection of two
  ends, more than two ends (but a junction's, below), a modifier, a multiplicity, a value, a short
  name, a `message`, an end outside the file.
- **The export** (`sysml/text/exportInterconnection.ts`): a drawn line is a statement in its
  context, the box nearest above both of its ends (in neither), or the top of the text; each end a
  chain from there, `.` after a usage and `::` after a definition or a package
  (`Engine::fuelIn`), or the chain kept from the text where it still starts there and leads through
  the same boxes. An imported text keeps each statement whose line is still there, the same, byte
  for byte; one whose line went or changed goes; a new or changed line is a statement at the end of
  its context. Renaming a box renames its names in the chains (the export's step for every name).
  `readSysmlFormat` drops the chains the writer would write by itself
  (`withoutWrittenChains`): a drawn model comes back as drawn. A kept chain that no longer leads
  through its boxes (a box renamed or moved in a drawn model, which has no text to rename its
  chains) is written from the boxes, then the steps that went on past them into a type (`tailOf`):
  those after the end box's name where it is still in the chain, else, where the box was renamed in
  place (the boxes above it the same, its old step naming no other box beside it), those after as
  many steps as there are boxes; renamed and moved at once, none can be told, and none is kept.
- **The line's form** (`canvas/sysmlLineForm.ts`, the SysML row under "Style" in `LineForm.vue`):
  the fields a line's metaclass has of `item`, `type`, `sourceChain`, `targetChain` and `multiplicity`
  (`sysmlLineFieldsOf`, from `SYSML_CONNECTION_PARTS`; an allocation's chains and type too), saved with
  the label (`lineSaved` of `session/lineFormMenu.ts`, one `connectionTyped`); an emptied field takes the part away. A chain
  is kept as typed, as an agent's is: the line still runs between its boxes (J143).
- **MCP**: `sysml` on `add_relationship` and `edit_relationship` takes `sourceChain`, `targetChain`,
  `type` and `item`; `set_view_notation` `sysmlInterconnection`; a J7 step.
- **N-ary connections** (`connect (a.p, b.q, c.r)`, `interface (…)`, `connection hub : Hub connect
  (…)`), as UML draws an n-ary association: the connection is a box, its junction, a usage of the
  metaclass `ConnectionUsage` or `InterfaceUsage` (`INTERCONNECTION_JUNCTIONS`, keeping its `type`)
  in its context, drawn as a small diamond (`sysmlSign`, `JUNCTION_SIZE` 32 px) with its name and
  type below it (`junctionTitle`: `hub : Hub`, an interface `«interface»`; one of no name is named
  by its keyword and shows none), and nothing inside it to open. A line of the metaclass
  `EndFeatureMembership` (SysML 2.0's membership of an end feature) runs from it to each end, in
  the order of the ends, its `targetChain` the end as written. The import reads one that says no
  more than its name, its type and three ends or more that are chains alone, each end's first step
  a box (`isJunctionStatement`, `junctionEnds`; else kept text, as before); a connection of two
  ends stays a line. The export writes a junction as its statement in its owner
  (`junctionStatement`), its ends chains from there; an imported one stays byte for byte while the
  ends it would write are the ones written and it is named as before (its name and type are the
  box's: a rename follows its names as any box's), else it is written anew in its place
  (`editJunctions`, the editor's `replaceMember`, which keeps the element's place and identity for
  the edits after it). One of fewer than two ends is written as its declaration alone
  (`connection hub;`): SysML 2.0's grammar connects two ends at least. The key says "N-ary
  connection: a diamond, a line to each of its ends" and "Connection end"; the picture draws the
  diamond and its title. MCP: `add_box` with `sysml.metaclass` `ConnectionUsage`, then an
  `add_relationship` `EndFeatureMembership` to each end (J7).
- **Named ends, a multiplicity and a body** (#103): `connection circuit[1] connect ([1] supply ::>
  tank.fuelOut, demand ::> engine.fuelIn, cooler.coolant) { flow of Fuel from supply.self to
  demand.self; }`. An end's name is the label of its line, its multiplicity the line's
  `multiplicity` (`[1] supply` on the line, the line's form "End multiplicity"); the connection's
  multiplicity the junction's (`circuit[1]` below the diamond, written after the name as the Release
  writes it). The flows in its body are the junction's `flows` (`SysmlJunctionFlow`: a carried
  flow's parts with `from` and `to`, the names of its ends): read where each names two ends by
  their names (`supply.self`, `demand`, also after the connection's name, `bus.feeder.self`); a flow
  that names an end of no name, a message, or a body with anything else, keeps the statement as
  text (an end of no name cannot be named from inside the body, the pilot refuses the parts around
  it there; a named end is a reference, no occurrence, and the pilot refuses a message between two:
  "Must reference an occurrence", tried 2026-12-12). Each is drawn on the lines to its two ends (`junctionEndFlows`), a small
  arrow toward the diamond on its source's line and away from it on its target's, and said after
  the junction's title (`circuit[1]; flow of Fuel`). The export writes an unedited one byte for
  byte; else only what changed: the header anew in its place where its ends, name or type changed
  (`replaceHeader`, its body kept), the multiplicity in place as any usage's, the flows as a
  binary line's (`editCarried`); with no flows left, or none before, the statement anew in its
  place. A flow between ends the junction no longer has, by those names, is not written (an end
  renamed or taken off takes its flows along). MCP: `flows` (name, type, item, from, to) and
  `multiplicity` on the junction's `add_box` and `edit_box`, `multiplicity` and the label on its
  `EndFeatureMembership` (J7).
  The junction's form has no field for the flows and keeps them while the box stays what it is
  (`sysmlOfForm`); no library offers a junction, so "SysML kind" names it on a box that is one and
  offers it to no other (`sysmlFormGroups`).
- **Flows and messages on a connection.** The flows and messages in the body of a connection or an
  interface (`connection feed connect a.x to b.y { flow of Fuel from a.x to b.y; message of Ping
  from b.y to a.x; }`) are the line's `flows` (`SysmlLineFlow`: `kind` flow or message, `name`,
  `type`, `item` as written, `isReversed` where it runs from the line's target to its source, and
  `text`, the statement as read). Each runs the way its ends say: the connection's own ends by
  name (`source` and `target`, SysML 2.0's binary connection's, or the two ends of the connection
  def it is typed by, `connectionEndNames`), also after the connection's name
  (`hose.source.fuel`, as the Release writes it), or the line's ends as written or features of
  them (`a.x.fuel`, `sameEnd`). Tried with the pilot (2026-12-12): in a connection's body in a
  part def it refuses a flow that names the parts around it (`tank.fuelOut.fuel`, "Must be an
  accessible feature"), and one between the ends themselves (`from source to target`, "Must have
  at least two related elements": a flow's end is a feature of an end); it reads `from
  source.fuel to target.fuel`, `from source.self to target.self` and a message `from target to
  source`. A flow between other ends, or a
  body with anything else (a doc, a succession flow, a flow with a body), keeps the statement as
  text. The line says them after its declaration, `feed; flow of Fuel; message of Ping`
  (`flowWords`), and draws a small filled arrow each, the way it runs, a third of the way along it
  (`sysmlFlowMarks`, `data-testid="sysml-flow"`, `data-direction` forward or back; the picture
  too); the key says "Flow on a connection". The export writes them in the line's body: an
  imported statement whose line is the same stays byte for byte. One whose line changed but still
  runs between the same boxes and carries flows kept from its body is written anew in its place,
  its header alone (`replaceHeader`): its body stays, so its flows' names follow renames and moves
  as the text's other names do (step 6, `keepNamesFound`), and flows taken off go, flows drawn on
  it since come after. Otherwise (a new line, one that runs to another box) its flows are written
  from their parts. A drawn model writes a kept `text` with its names following the line
  (`keptText`): the connection's own ends by name stay, a name after them is the line's name now,
  a feature of an end is written from the end as the statement writes it now, also where it named
  it as the line's kept chain did before a rename (`b.y.gas` is `beta.y.gas`). Where a name names
  none of those, the flow is written from its parts between the connection's own ends (`flow of
  Fuel from source.self to target.self;`, every element having `self`; `message of Ping from
  target to source;`; `connectionEnds`): a flow never names what is gone. The pilot reads a flow
  named after its interface (`pipe.source.fuel`) only where the interface stands in a package; in a
  part def, "Must be an accessible feature" (tried 2026-12-12). MCP: `flows` on the `sysml` of `add_relationship` and
  `edit_relationship` (kind, name, type, item, isReversed; J7). The line's form edits them too
  (`sysmlLineForm.ts`, under "Style": a row each of its kind, name, type, item and the way it runs,
  "Add flow", "Remove flow n"): a row not edited keeps its flow as read, its text too; an edited one
  loses its text and is written from its parts. The export writes back only what changed
  (`editCarried`): a member that still says a flow, by its text or by its parts (an agent gives them
  back without their texts), stays byte for byte; an edited flow takes the place of one that went
  between the same two kept ones, a new one goes before the next one kept, or at the end; the
  header is written anew only where the line changed; a line that carries none any more is its
  statement without a body, in its place.
- **The hints** `sysml.connection-end` and `sysml.flow-item` (`sysml/interconnectionHints.ts`), below:
  a flow's kept item and type are checked against the model, never refused.
- **Flows in actions** (SysML 6/10's behaviour): a flow between actions is read as a line too, from
  the box of each end's chain; a chain that names a parameter (`a.out`, a pin, #98's gaps) runs to
  the pin, so `flow of Fuel from a.out to b.in` becomes a line between the pins `out` and `in`,
  written back as it came in. (Before, the parameters were rows and the line ran between the
  actions.)
- **The official examples check** has the vehicle of J143 among `SYSML_ROUND_TRIPS`
  (`round-trip-interconnection`, as written, rewritten and exported after edits) and a drawn
  interconnection view written fresh (`exported-interconnection-drawn`): on 2026-12-12 the pilot read
  all 18 samples. It refused the drawn one while its connection, interface and flow defs had no
  ends ("Must have at least two related elements"): hence their ports and parts written as ends.
- **Measured** on 2026-12-12 over the Release repository's 310 `.sysml` files of tag `2026-10`
  (outside the repository): 82 lines of the interconnection view (25 connections, 14 interfaces, 20
  bindings, 23 flows), 7,751 boxes (138 more: the three definitions and what is in them), 5,952
  members kept as text (65 fewer than 6,017); all 310 imported into valid workspaces and written
  back byte for byte, read as the format and through a workspace.
- **Measured** again on 2026-12-12 with SysML 4/10's gaps closed, over the same 310 files: the
  Release writes three connections in the parenthesised form; one of them, of four ends that are
  boxes (`Simple Tests/ConnectionTest.sysml`), is a junction with four lines, the other two keep
  named ends or ends that are no boxes and stay text. Seven flows in the bodies of five interfaces
  are carried on their lines (`Interaction Realization-2.sysml`, and `ServerSequenceRealization-3`
  and `ServerSequenceOutsideRealization-3`, which name the ends after the interface,
  `publication_interface.source.publish`); none is a message. 9,208 boxes (one more), 6,005 members
  kept as text (six fewer than 6,011 on the commit before), 19 interfaces (five more); all imported
  and written back byte for byte. The pilot read our 51 samples, those of
  the junctions, of a connection that carries a flow and a message (by `source` and `target`), and
  of a box added by hand to a filtered view among them.
- **Not yet:** an n-ary connection whose body has anything but flows between named ends (a
  message, a doc) stays text; the flows a junction carries are not checked by `sysml.flow-item`;
  "Arrange" on a selection of some of a container's parts lays them out flat.

## Requirements (SysML 5/10, J144)

- **Metaclasses** (`sysml/requirements.ts`, taken into the lists and tables of `model.ts` with one
  line each): `RequirementDefinition` and `ConstraintDefinition` (square corners), `RequirementUsage`
  and `ConstraintUsage` (rounded), «requirement def», «requirement», «constraint def», «constraint»;
  and `ConcernDefinition`, `ConcernUsage`, `ViewpointDefinition`, `ViewpointUsage` (#103), «concern
  def», «concern», «viewpoint def», «viewpoint»: SysML 2.0's concerns and viewpoints are requirements,
  so they keep a requirement's parts and rows, are offered by the library "SysML" after the
  constraints, and a satisfy or a verify may end at one (`isSysmlRequirementKind`); the grid lists
  requirements only (`isSysmlRequirement`).
  A requirement keeps a short name (its id, `<'R1'>`), its doc (its text), a `subject`
  (`SysmlFeature`: `subject v : Vehicle`), attributes and the constraints it requires and assumes
  (`require`, `assume`: `SysmlConstraint`, a name, a type and an expression as written, each
  optional); a usage its type and multiplicity too. A constraint keeps its Boolean `expression`, as
  written, without its braces, its lines after the first as deep as they are below the line it starts
  on (`sysmlBodyExpression`): written at another place, fresh or by `SysmlTextEditor.setResult`, they
  are indented from the line it starts on there, and read back the same. Nesting is the box model's: a requirement in a requirement is a box in
  a box.
- **The card** says the id before the name (`<R1> massLimit`, `sysmlTitle`) and the compartments
  "doc", "subject", "attributes", "stakeholders", "require constraints", "assume constraints",
  "concerns", "frames" and a constraint's "expression" (`sysmlCompartmentsOf`, which the canvas, its
  measure and the SVG draw).
- **Stakeholders, concerns and frames** of a requirement (`stakeholders`, `concerns`: `SysmlFeature`s
  of a name, a type and a multiplicity as written; `frames`: the names of the concerns it frames as
  written, `c3[0..*]` with its multiplicity): `stakeholder se : 'Systems Engineer';`, `concern noise :
  Noise;`, `frame modularity;` are rows of their compartments, edited in the form (rows "Stakeholder",
  "Concern", "Frame") and by an agent (`sysml` of `add_box`, `edit_box`). One that says more is a row
  too (SysML 7/10's gaps): `stakeholder :>> owner;`, `frame concern c { … }`, any of them with a body
  keeps its member as written (`written`, `SysmlStakeholderRow`, `SysmlFrame`; its lines after the
  first as deep as they are below the line it starts on), its row says what follows the keyword, a
  body as `{ … }` (`:>> owner`, `concern c { … }`, `printSysmlRequirementRow`, `printSysmlFrame`), and
  it is written back as written, also where its part is written anew; the form keeps it while its row
  is as it was. Fresh, the
  stakeholders come after the subject, the concerns and frames after the constraints; edited, the
  rows of a part that changed are written anew where they stood (`editRequirementParts`). A case's
  concerns and frames are its objective's (below). A concern def, a concern and a viewpoint (#103) have the same
  rows, in the form and for an agent; a concern written in a requirement (`concern noise : Noise;`)
  stays a row of it, no box of its own (`requirementIsBox`): a concern box drawn inside one is
  written so and read back as a row, as an attribute in a part def is. A part's doc
  stays off its card, as before. The form has a field for the subject, a row per constraint
  (`printSysmlConstraint`, `parseSysmlConstraint`: `fuelled : Fuelled { fuel > 0 }`, a row that is no
  name and type is its expression) and a field for the expression.
- **Lines** (`REQUIREMENT_CONNECTION_METACLASSES`): `Satisfy` from what satisfies to the requirement,
  `Verify` from what verifies to it (any box for now; the verification case comes with SysML 7/10),
  `Derivation` from a derived requirement to the original one, `Refinement` from what refines to what
  it refines, `Require` from a requirement to the requirement (or constraint) it requires by name
  (`require r1;`, SysML 7/10's gaps), `Assume` to the one it assumes by name (`assume r1;`, #103). A
  require and an assume keep their multiplicity (`require c2 [0..*];`: `multiplicity`, `SysmlRequirementLineParts`,
  without its brackets; an agent's `sysml.multiplicity`), said after the keyword. Each is dashed with an open arrow at its target and its keyword over its label
  («satisfy», «verify», «derivation», «refinement», «require», «assume», «require» [0..*], `sysmlLineKeyword`). A trace is a `Dependency`:
  SysML v2 has no trace of its own, it writes one as a dependency.
- **The import** (`text/importRequirements.ts`): a requirement or a constraint is a box unless it
  is a member by a keyword (`require constraint`, `verify r`, `objective`). A requirement's first
  `subject` with a name and at most a type is its subject; each `require constraint` and `assume
  constraint` that says no more than a name, a type and an expression is a row of it; a constraint's
  expression (the one non-member at the end of its body) is its expression. `satisfy R by x;` is a
  line from x to R; `verify R;` in a box a line from that box; a connection `#derivation` with one
  `#original` end and `#derive` ends a line from each derived requirement to the original; a
  dependency `#refinement` a line from each client to each supplier. The metadata is known by its
  last name, short or long (`derivation`, `DerivationMetadata`). Only where every end is a box; a
  statement with a declaration (`satisfy requirement r : R by x`), a name, a body or `not` stays kept
  text. `require fullMass;` in a box is a line `Require` from that box to fullMass where it is a box,
  `assume fullMass;` a line `Assume`, each also with a multiplicity (`require c2 [0..*];`, #103); with a
  prefix it stays text, as does one that names no box. A `require` or an `assume` that says more than a
  row and names nothing is a row of its compartment, its member kept as written (#103,
  `SysmlConstraint.written`): `require #goal g;` declares a constraint `g` with the metadata `#goal`
  in SysML 2.0's grammar (no reference to a requirement g), its row says `#goal g`; `require
  constraint c5 :>> c;` says `c5 :>> c`. The form keeps such a row while it is as it was.
- **The export** (`text/exportRequirements.ts`): fresh, a requirement's subject comes first, its
  constraints after its rows, a constraint's expression last in its body; a satisfy, a derivation and
  a refinement stand in the innermost box around both ends (else at the top), a verify in the box
  that verifies, a require or an assume in the requirement that requires (`require power;`, `assume
  dry [1];`). The library's names are written qualified (`#RequirementDerivation::derivation`,
  `#ModelingMetadata::refinement`), so a fresh text needs no import. An imported text is edited in
  place: a subject or constraints that changed are written anew where they stood, an expression is
  replaced (`SysmlTextEditor.setResult`), a statement whose lines are all still there stays as
  written, one that lost a line goes, a line new is a statement in its owner (as the dependencies).
- **The grid** "Requirements" (Model views, where the workspace uses SysML; `RequirementsGrid.vue`,
  `sysmlRequirements` in `sysml/requirementGrid.ts`): a table, as the dependency matrix is one, of
  every requirement of the workspace, an owner before what is nested in it, with its id, name, text
  and what satisfies and verifies it; a name pressed shows it on its diagram. An agent reads the
  same with `read_requirements`.
- **The hint** `sysml.requirement-end` (`sysml/requirementHints.ts`, with `sysmlEndRule`): a satisfy
  or a verify that ends at no requirement ("Satisfy 'engine' to 'vehicle' ends at Part 'vehicle',
  which is no requirement: SysML's satisfy ends at a requirement"), a derivation that starts or ends
  at none. A warning on the line.
- **Measured** on 2026-12-12 over the Release's 310 `.sysml` files of tag `2026-10` (outside the
  repository): all 310 written back byte for byte, read as the format and through a workspace. Of
  their stakeholders and frames one stands in a requirement (`frame c3[0..*];` of a requirement def
  in `RequirementTest.sysml`), now a row; the others stand in viewpoints and concern defs and stay
  text: 6,015 `unmapped` entries (boxes' and files'), one fewer than before.
- **Measured again** on 2026-12-12 with SysML 7/10's gaps closed, over the same 310 files: all written
  back byte for byte; 7 `require` statements that name a requirement are lines now, so 6,004
  `unmapped` entries, 7 fewer than the 6,011 of `sysml-fixes` before. None of the Release's stakeholders, concerns
  or frames stands in a requirement box or a case's objective that says more than a row: those
  stand in concern defs, concerns and viewpoints.
- **Measured** with #103's gaps closed (2026-12-12, the Release's 252 `.sysml` examples of tag
  `2026-10`, read as the format): 12 concern defs, concerns, viewpoint defs and viewpoints are boxes
  now, `assume c1 [0..*];` and `require c2 [0..*];` of `RequirementTest.sysml` lines; 2,183
  `unmapped` entries, 28 fewer than the 2,211 before (same count, same files).
- **Not yet:** a `require` or an `assume` with a prefix (`private`, `ref`, …), or that names what is no
  box, stays text. The line's form edits the multiplicity of one that is a line, as "End multiplicity".

## Cases and sequences (SysML 7/10, J146)

- **Metaclasses** (`sysml/cases.ts`, `sysml/occurrences.ts`, taken into the lists and tables of
  `model.ts` with one line each): `UseCaseDefinition`, `AnalysisCaseDefinition`,
  `VerificationCaseDefinition` (square corners), `UseCaseUsage`, `AnalysisCaseUsage`,
  `VerificationCaseUsage` (rounded), «use case def», «analysis», «verification def» …; `ActorUsage`,
  «actor»; `OccurrenceDefinition` and `OccurrenceUsage`, «occurrence def», «occurrence», the owners
  and lifelines of a sequence beside parts. A case keeps its `subject` (the requirements' part,
  `subject vehicle : Vehicle`) and its `objective` (the doc of `objective { doc /* … */ }`), shown in
  the compartment "objective" (`caseCompartments`); a usage its type and multiplicity. Its objective's
  concerns and frames (SysML 2.0 takes them in a requirement's body, which the objective is) are rows
  of the case, in the compartments "concerns" and "frames" after the objective, as a requirement's are
  (`stakeholderCompartments`), one that says more kept as written. A stakeholder is none: it is a
  parameter, and the pilot refuses one in an objective ("Subject must be first parameter", the
  objective's subject being the case's); an objective with one stays text, whole.
- **The subject is the frame around the case** (#99, as UML draws a use case's subject): a case with a
  subject is drawn inside a square frame, the card's own outline, which says the subject as SysML
  writes it in its top left corner (`vehicle : Vehicle`, `sysmlSubjectFrame`); the case is drawn inside
  with its corners, keyword, name and compartments; no compartment "subject". The room is
  `SUBJECT_FRAME`'s (`canvas/sysmlCases.ts`, 22 px over the case, 8 around it): the canvas
  (`.object-card.has-subject` in `main.css`, `role="img"` "Subject vehicle : Vehicle"), its measure
  (`cardRoom.ts`) and the SVG (`data-sysml-subject`) alike; the key says "Subject: the frame around its
  case". The box model's frame stays the box a view is inside: a case's subject is a feature of it, not
  its owner, so it is drawn on the case's card, not as a box. A requirement's subject stays a
  compartment.
  An actor is SysML's grammar's `ActorUsage`, a part usage owned as an actor of its case: a box inside
  its case, drawn as a stick figure over its keyword (`STICK_FIGURE` in `canvas/sysmlCases.ts`, the
  canvas, its measure and the SVG); it keeps a part usage's parts but ports and `abstract`, which SysML
  does not write before `actor`. An analysis case's `return` result stays kept text.
- **Lines**: `Include` (`CASE_CONNECTION_METACLASSES`) from the use case that includes to the one
  included, dashed with an open arrow and «include», labelled with the name of the included use case
  usage. A `Verify` from a verification case is its objective's `verify`; from any other box it stays
  the requirements' (SysML 5/10).
- **The import** (`text/importCases.ts`): a case and an occurrence, a definition or a usage, is a box,
  an actor a box inside its case. A case's first subject with a name and at most a type is its subject;
  its first `objective` that holds no more than a doc, concerns and frames (rows of the case) and, in a verification case, `verify R;` whose requirements are boxes, is its objective and a
  `Verify` from the case to each; else the objective is kept text, whole. `include use case n : Start;`, `include start;` and `include use case n :> start;`
  with no body are an `Include` from the box they stand in, where the target is a box. The anonymous
  `verification { objective { verify R; } }` the requirements' export writes in a box is no box.
- **The export** (`text/exportCases.ts`): fresh, a case's objective comes after its subject, its doc,
  concerns and frames, then the verifies of a verification case in it; an include stands in the use case that includes, `include use
  case n : Start;` to a definition, `include start;` (`include use case n :> start;` with a label) to a
  usage. Edited, an objective whose doc, rows or verifies changed is written anew where it stood (an objective kept as text
  that would change is a `DiagramFormatError`); includes as the requirements' statements.
- **The sequence view** (`sysml/sequence.ts`): the notation `sysmlSequence`, "SysML sequence view", is
  an interaction of the workspace (`Workspace.interactions`, as J107's) drawn by an added view: its
  lifelines are boxes, its messages are drawn as UML's sequence diagram draws them, with its tools
  (a message dragged on the canvas, the list of messages, MCP's `add_message`, …). Made with "New SysML sequence
  view…" under "SysML…" of the notation picker, or MCP's `create_interaction` with `notation:
  'sysmlSequence'` (`interactionAdded`'s `notation`, `addInteraction`'s, `SEQUENCE_NOTATIONS`). It
  opens "Add shape" on the library "SysML". A message's text is SysML's between `message` and `from`:
  `start of StartCmd`, `of StartCmd`, `start` (`parseSysmlMessage`, `printSysmlMessage`); other text is
  its name, quoted. A combined fragment is not written (SysML's messages stand in none).
- **A message's kind** is UML's (`sync`, `async`, `reply`, …), drawn with UML's arrow heads (J107's:
  a filled head for a call, an open one for an asynchronous message, a reply dashed). SysML 2.0 has no
  word for it: its message is a transfer, asynchronous (`Flows::Message` in the Release's library; no
  keyword in the grammar). So a message of another kind is said in the package at the end of the text,
  as what else the diagram draws beyond SysML: `metadata DiagramMessage { sequence = "Driving::StartUp";
  place = 2; kind = "reply"; }` (`SysmlMessageData` in `text/layout.ts`: the qualified name of the box
  its messages stand in, `""` at the top, and its place among them from 1, in the order the view draws
  them). An asynchronous one has no row; one of no row reads as asynchronous. A package that said a
  kind and has nothing more to say is taken out.
- **Its text**: a view's export (`sysmlDiagramOfView`) carries every sequence view whose lifelines are
  all boxes it writes (`Diagram.referred`, `notation: 'sysmlSequence'`, `sysmlSequencesOf`). Its
  messages stand in the innermost box all its lifelines stand in (else at the top of the file), after
  its members: `message start of StartCmd from driver to car;`, each after the first with `then` in a
  definition's or a usage's body (not a package's, where SysML takes no `then`). The import reads
  `message name of Payload from a to b;` (after `then` too) whose ends are boxes in the same owner as
  the message, or event occurrences in them (`from driver.turnKey`: drawn at `driver`), into one
  sequence per owner, in the order of the text (`ReferredInteraction.owner`); `importNamedInteractions`
  makes it a SysML sequence view of that owner, its lifelines the boxes of their names. A lifeline may
  be a box nested in a box of the owner (#103: `from vehicle.cruiseController.setSpeedReceived` is
  drawn to the lifeline of "cruiseController"), written through its owners (`featureIn`); the export
  keeps the sequence in the box it is of (`ReferredInteraction.owner`, the view's `scope`) where that
  holds every lifeline. A message of no ends (`message setSpeed of SetSpeed;`, #103) runs between the
  boxes whose event occurrences say where it starts and ends (`event setSpeed.sourceEvent;`,
  `event setSpeed.targetEvent;`, one box each in the owner, at any depth): it keeps `byEvents` and is
  written with no ends while those boxes' kept text still says so, else with its ends. A payload's
  multiplicity is part of the message's text (`publish of Publish[1]`). The declaration
  of an event occurrence stays text. Edited, the messages stay
  as written as far as they are the same, their event occurrences too, and in the same order; from the
  first that differs, they are taken out and written anew after the owner's members, so the text has
  them in their order.
- **Successions between messages** (`first check then start;`, no name, no guard, no body, both ends
  messages of the sequence in the owner it stands in: `messageSuccession`) order the sequence beyond
  the text's order: the view draws the messages in an order that keeps them and each `then message`
  after the message before it, else in the order of the text (`sysmlMessageOrder`,
  `messageOrderPairs`; a circle keeps the text's order). The later message keeps the earlier one's name
  (`Message.sysml.follows`). The export writes `first a then b;` after the owner's messages for each
  follow the order drawn keeps (fresh), keeps a succession of the text that the order drawn still keeps,
  takes out one it no longer keeps (a message moved above the one it followed, or renamed), and adds a
  new one; the messages are compared in that order. A succession that says more stays text.
- **Event occurrences** a message starts or ends at are kept on the message by their names in their
  lifelines (`Message.sysml`: `fromEvent`, `toEvent`, `SysmlMessageEvents`; `interactionProblem` checks
  their form), and written after the lifeline's name (`from driver.turnKey`), fresh and anew. They are
  drawn as UML's sequence diagram draws its destruction occurrence (the cross on its lifeline): a dot on
  the lifeline where the message meets it, its name beside it (`sysmlEventMarks` from the layout,
  `scene/interactionDrawing.ts`), with "Event occurrence" in the key. A message
  edited with UML's tools (`editMessage`) loses them (and what it follows): it is written naming its
  lifelines.
- **Event occurrences no message meets** are drawn on their lifelines too, on a SysML sequence view:
  the event occurrences a lifeline's box declares (`event occurrence seated;`, `then event occurrence
  … { … }`, read off the members it keeps as text, `sysmlLifelineEvents`), in their order, a dot each
  between the one before and the one after that a message meets (the head and the lifeline's end where
  there is none), spread evenly (`sysmlEventMarks`' `eventsOf`). Nothing is kept for them: they stay
  the box's text. Those of a part nested in a lifeline that is no lifeline of its own come after the
  lifeline's own, named after the way down (`hand.wave`, #103, `sysmlLifelineEventsOf`).
- **MCP**: `objective` on `sysml` of `add_box` and `edit_box`; `Include` on the relationship tools;
  `create_interaction`'s `notation`; `read_requirements` says a verification case among `verified_by`.
- **The hints** (`sysml/caseHints.ts`): `sysml.include-end`, an include that starts or ends at no use
  case (`sysmlEndRule`); `sysml.actor-owner`, an actor that stands in no case or requirement;
  `sysml.case-typing`, by name, as `sysml.typing-kind` does: an actor or a case's subject typed by what
  is no part or item def, a use case, analysis or verification usage by no definition of its kind, a
  perform by no action or case def (an include is a line, `sysml.include-end` says where it ends). A
  warning on the box, never a refusal. A requirement's subject is not checked (a requirement may be
  about anything).
- **Measured** on 2026-12-12 over the Release's 310 `.sysml` files of tag `2026-10` (outside the
  repository): all 310 written back byte for byte, read as the format and through a workspace; 13
  messages in 3 files, each at event occurrences: 26 ends kept on them (none before); no
  `sysml.case-typing` hint in any of them, imported.
- **Measured again** with the gaps closed (2026-12-12, same 310 files): all written back byte for byte,
  read as the format; 28 cases with a subject, now drawn as frames; 4 sequences with their 13 messages;
  29 event occurrences declared on their lifelines, 3 of them met by no message, now drawn (none
  before); no succession between two read messages and no message kind (the Release's successions
  between messages name messages of nested parts, which are no messages of ours, or stand beside
  messages with no ends); no stakeholder, concern or frame in a case's objective.
- **Measured** with #103's gaps closed (2026-12-12, the same 252 examples): 23 messages in sequences,
  10 more than the 13 before: 8 messages of no ends whose lifelines' event occurrences say their ends
  (`17b-Sequence-Modeling`, `Interaction Example-2`, the Annex A vehicle model), several to parts
  nested in another, and 2 more of the Annex A model between nested parts.
- **Not yet:** a message of no ends whose lifelines do not both say where it starts and ends (no
  `event m.sourceEvent;`, or two boxes that say it) stays text, and so does a succession to it; so
  does one to a nested part whose name another box in the owner has (a lifeline is found by its
  name: the Annex A model's two `speedSensorPort`s), and one to a nested port (a view shows a port
  only with its box); an
  end through what is no box of the file (a part of a type imported from another file, the Release's
  `Interaction Example-1`) too; an event occurrence added in the app is no part of the box (it is its
  kept text).

## Behaviour (SysML 6/10, J145)

The action flow view and the state transition view, from files of their own: `sysml/behaviour.ts`
(the metaclasses, parts, sizes, notations), `sysml/text/importBehaviour.ts` (the import) and
`sysml/text/exportBehaviour.ts` (the export); the shared lists and tables only register them.

- **Boxes.** `ActionDefinition` and `StateDefinition` are definitions (square corners, «action
  def»); `ActionUsage`, `PerformActionUsage` («perform action»), `SendActionUsage` («send»),
  `AcceptActionUsage` («accept») and `StateUsage` usages (rounded, «action», «state»). A send and
  an accept are drawn in the outline UML gives a send-signal and an accept-event action, which
  SysML 2.0's notation takes over: a send a box pointed at its right, an accept a box with a notch
  at its left, the box shapes `tag` and `odd` (`SYSML_BEHAVIOUR_SHAPE` in `SYSML_SHAPE`, given by
  `addObject` and the import as a package's folder is), with their keyword and title inside
  (`drawnInSysmlOutline`, on the canvas and in the picture); the key says "Send action" and "Accept
  action". UML's layer has no shapes of its own for them: the box shapes are the ones reused. The control
  nodes `SYSML_CONTROL_NODES` are neither: `StartNode`, `DoneNode`, `ForkNode`, `JoinNode`,
  `DecisionNode`, `MergeNode`, each drawn as UML's sign for it (`SYSML_CONTROL_SIGN`: a filled
  circle, a bull's eye, a bar, a diamond), the size of UML's (`sysmlNodeSize`, given by `ownSize`),
  its name read out, not shown. The start and the done are no metaclasses of SysML: they are the
  `start` and `done` every action has (`first start;`, `then done;`), and a state's bare `entry;`
  is a state machine's start.
- **A parameter is a pin** (#98's gaps): an item or attribute usage with `isParameter` (a part of
  theirs, `SYSML_PIN_PARTS`), a box inside its action stuck on its border as a port is on a
  part's: `isPort` and `portSize` take it (`isSysmlPin`), so it is the port's small square, its
  name and type beside it, its direction the arrow in it, on every view its action is on and on
  the frame of the view inside it, `in` on the left and `out` on the right as SysML draws pins,
  `inout` where there is room (`pinSide`: `nextPinPlace` for a pin that comes onto a view,
  `portsAround` for the pins of an import). A flow of items between parameters runs to the pins themselves.
  An agent adds one with `isParameter` on `add_box` on the view inside the action (a J7 step), a
  person with "In pin" or "Out pin" of the library "SysML action" (#103, `SYSML_ACTION_PINS`, an
  item usage with its direction and `isParameter`): either stands on the frame by its direction, `in`
  on the left and `out` on the right, wherever its card was asked for (`pinOnFrame` in `addObject`),
  one of `inout` or no direction where it was put. The form of an item or attribute usage says
  "Parameter: a pin on its action" (`SysmlForm.isParameter`), so a pin saved in its form stays one,
  and a box becomes one there. "Change kind…" offers no pin: a kind carries no parameter.
- **Parts** (`SYSML_BEHAVIOUR_PARTS`): an action's (and a state's) `parameters`, rows as SysML
  writes a feature (`in fuel : Fuel`), as the form and an agent give them: drawn with a pin each, a
  small square on the card's border at its row, `in` on the left, `out` on the right, `inout` both
  (`.is-pin` in `main.css`, the compartment "parameters"); the package at the end says that a
  parameter written from a row is one (`DiagramRow`, `compartment = "parameters"`), as of a port's
  row, so that it comes back a row; a state's `entry`, `do` and `exit` as written after the keyword (`action
  ignite`), listed in the compartment "actions", and `isParallel`; a send's `payload`, `via` and
  `receiver`, an accept's `payload` and `via`, as written; a perform's `performs`, the action it
  performs as written after `perform` (`perform steer;`) or `::>`. A send or an accept named by its
  keyword alone is titled with what it says (`Stop() to driver`), a perform with what it performs.
- **Lines** (`SYSML_BEHAVIOUR_CONNECTIONS`): a `Succession` (its `guard`) and a `Transition` (its
  `trigger`, what follows `accept`; its `guard`; its `effect`, what follows `do`), each kept as
  written, not evaluated. Their line says them, `trigger [guard] / effect` (`sysmlLineLabel`): the
  model writes the label when the parts change (`connect`, `setConnectionSysml`), the line's form
  has the fields of a transition (a succession its guard). An open arrow at what comes next, the
  line solid. A decision's `else b;` is a succession whose guard is `else` (`SYSML_ELSE_GUARD`,
  `isSysmlElse`), drawn `[else]` as UML draws it: a guard typed `else` is the else.
- **Views.** `sysmlActionFlow` ("SysML action flow view") and `sysmlStateTransition` ("SysML state
  transition view") are SysML's notations (`isSysmlNotation`); they open "Add shape" on the
  libraries "SysML action" and "SysML state". An action opens onto an action flow, a state onto a
  state transition view (`sysmlNotationInside`, in `ensureViewInside`); any other SysML box onto the
  general view.
- **The import** reads an action def, an action, a perform, a send, an accept, a state def, a state
  and the control nodes as boxes; `first start;` (and a state's `entry;`) as the start; a `done`
  named by a succession as a box of its owner with no element of the text. An `in`, `out` or
  `inout` item or attribute of an action or a state, written as a row would be, is a parameter: a
  pin, unless the package at the end lists it as a row. A
  state's `entry`, `do` and `exit` on one line are its parts; one of several lines is kept text. A
  `then Off;` after an entry action that says more than `entry;` (`entry action init { … } then
  Off;`, `entry action warm; then Off;`) is the state machine's initial transition: a succession
  from a start of the state that is no element of the text, as an action's `done` is. A
  succession is a line: `first a then b;`, and `then b;` (or a member written `then …`) from the
  member before it that is an occurrence (no succession, flow, connection or attribute);
  `first a if g then b;` (with `succession` or without) and `if g then b;` after a decision a succession with a guard;
  `else b;` from the member before it that is an occurrence (its decision, past the `if … then` lines), a
  succession whose guard is `else`. A transition, and in a state `accept S then B;` from the state
  before it, is a line with its parts. A perform's target (`perform steer;`) is its `performs`. A
  statement with an end that is no box is kept as text.
- **The export** writes them fresh: a parameter `in item fuel : Fuel;` (a pin and a row alike), a
  state's actions, a control node `fork f;`, an action's start `first start;` and a state's
  `entry;` with its successions right after it (`then Off;`), or, where the state has an entry
  action of its own, its successions right after that and no `entry;` (`entry action warm; then
  Off;`), a done as nothing; an else succession right after its source (`decide d; else b;`), but in
  a state's body, where SysML's grammar takes no `else` (the pilot refuses `else b;`, `if g then
  b;` and a decision there, 2026-12-12), a transition taken where none of the other guards from its
  state holds: `transition first Off if not warm then Idle;`, `if not ((a and b) or c)` for several,
  no guard where there is none (read back, it is that transition, no else); each other succession and transition a statement at the end of the
  owner of its source (`first a then b;`, `first a if g then b;`, `transition first A accept S if g
  do e then B;`); a perform `perform steer;`, or `perform action p : P ::> steer;` with a name of its
  own. Into an imported text it compares each line with the line the import read from its
  statement: one still there stays; one whose parts changed is written anew in its place, with the
  name it had (`transition toOn first …`, `succession feed first …`) and, where it followed the
  member before it (`then b;`, `if g then b;`) and stands in an action, again so; one gone is taken
  out, and one written in a box's own header (`then fork f;`) takes the `then` out of it
  (`fork f;`); a new one is a statement at the end of its owner, after a state's own `entry;` for
  its start (or after its entry action and the `then`s that follow it, where its start is no
  element: `entry;` and the `then` at the end where it has no entry at all), and an else after its
  source and the `if … then` lines that follow it, indented as they are. A state machine's initial
  `then Off;` to another state is written anew in place (`} then On;`, `editor.replaceReference`).
  An else from an action's start that is no element of the text (`first start then a;`) gets one:
  `first start;` at the end of the action, the else right after it (`first start; else b;`, which
  the pilot reads). A new pin goes after the action's parameters (`pinPlace`). Parameters, a state's actions, `parallel` (with a body made for it: `state s parallel
  { }`, as SysML's grammar wants), what a send or an accept says (each of
  payload, `via`, `to` in its place) and a perform's target are edited in place
  (`SysmlTextEditor.setParallel`, `setActionPart`, `setPerformed`, `setThen`). Unedited, byte for
  byte.
- **The layout annotation** keeps the places of an action's start and done too, named as SysML
  names them, after their owner: `("Vehicle::ProvidePower::start", …)`, `…::done`, the first of each
  in an owner (`sysmlDrawing` in `tree.ts`, `places` in `import.ts`); a state machine's start is
  `…::start` as well. Before, they had no row and were arranged anew. The rows of #95's line styles
  name them so too: a succession to a done keeps its colour and line. So does a box of no qualified
  name in the text (`decide;`, `action;`) in an owner that has one, by the name the import gives it:
  `"CheckFuel::decide"`, a second of that name in the owner numbered (`"CheckFuel::decide2"`), past
  the names an element there has (`ends` in `import.ts`, `sysmlDrawing` in `tree.ts`): its place
  and the colour and line of a line to or from it are kept.
- **The official examples check** has the pilot read a drawn action flow and state machine written
  fresh (`exported-drawn-behaviour`) and the round trip `round-trip-behaviour` as written, rewritten
  and exported with a succession and a guarded transition added (`exportedSysml`); on 2026-12-12 it
  accepted all 18 samples and the 252 rewritten examples. It refused `succession first a if g then
  b;` (a syntax error: the guarded succession is written without `succession`) and a target
  transition `accept S then B;` that does not follow its state directly, which the import reads
  all the same (nothing is refused). The gaps closed after it (#98, 2026-12-12) are in the samples
  too: `round-trip-behaviour` has an else and a perform, `round-trip-behaviour-edited`
  (`editedBehaviour`) moves `parallel` from one state to another, changes what a send and an accept
  say and what the perform performs, a guard of the named transition `toOn`, turns a guard into
  `else` and the else into a guard, and takes a header's `then` out; `exported-drawn-behaviour` has
  a decision's else, a perform `perform action again ::> generate;` and its start and done placed.
  The pilot accepted all 33 samples and the 252 rewritten examples. It refused `state Off parallel;`
  first (a parallel state takes a body): the writer and the editor write `parallel { }` since. On
  the Release, the 310 `.sysml` files of `sysml/` and `sysml.library/` still import and export
  unedited byte for byte, as the format and through the event `diagramImported`; 4 `else` lines and 73 perform targets are read into the model now.
- **Hints** (`sysml/behaviourHints.ts`, in `SYSML_RULES`): `sysml.transition-end`, a transition
  that starts or ends at no state (a start and a done count as one); `sysml.succession-end`, a
  succession that starts or ends at no action, state, start, done or other control node, both by
  `sysmlEndRule`; `sysml.perform-action`, a perform that names no action (no `performs` and no
  type), or names a box of another kind, or nothing in the workspace (a chain `a.b` by its last
  name; a name of the standard library not checked). Warnings, never refusals.
- **The last gaps** (#98, 2026-12-12) are in the samples too: `round-trip-behaviour-gaps` (pins
  with a flow of items between them, a decision of no name with an else, an entry action with a
  body and its `then`) as written, rewritten and exported; the same edited
  (`editedBehaviourGaps`: a pin renamed and one added, the initial `then` turned to another state,
  an else from a start of no element, an else in a state's body, a line to `decide` coloured); and
  `exported-behaviour-gaps-drawn` (pins and a flow between them, a state that starts after its
  entry action, an else in a state's body). `deploy/sysml-check`: 310 of 310 Release files byte for
  byte and imported through `diagramImported`, the pilot read all 52 samples and the 252 rewritten
  examples. **Measured** on the Release's 310 `.sysml` files (2026-12-12, in the app's image of the
  check): 66 parameters in 13 files are pins now, 11 flows run between pins; 9 initial transitions
  after an entry action are lines; all 14 sends and 21 accepts come in their outlines; 1,801 boxes
  of no qualified name stand in an owner that has one (each gets a row); no else
  stands in a state's body. All 310 read in 0.27 s.
- **Not yet:** a row of an action's parameters is not turned into a pin in the action's form (the
  pin is a box of its own, made in "Add shape" or by an agent); a pin is added on the view inside its
  action, not on the action's card on another view. An else in a state's body read back is the
  transition it was written as, not an else.
- **A box of no name of its own** (`accept go : Go;`, `perform steer;`, `decide;`, named by its
  keyword in the app) is given one in the text when a new line names it: its keyword's first word
  and a number, `then action accept1 accept go : Go;`, `perform action perform1 ::> steer;`,
  `decide decide1;` (`SysmlTextEditor.rename`, `naming` in `editBehaviourLines`); a new box so named
  gets it in a fresh text too (`withBehaviourNames`). The name is one that nothing finds yet from
  where the box stands, as #95's resolution finds names (owned, inherited, further out:
  `sysmlNameFinds`), and the line names the box through `sysmlReferenceName` like any other. A name, not a feature chain: an unnamed
  feature has no chain to reach it by. Where the box stands in another owner than the line's
  statement, the edit is refused in words. Before, the keyword was written as its name, which
  does not read; the pilot reads both samples with it (`round-trip-behaviour-edited`,
  `exported-drawn-behaviour`).

## Allocations and views (SysML 8/10, J147)

Allocations and SysML's own views, from files of their own: `sysml/allocation.ts` (the lines, their
parts and keywords), `sysml/viewData.ts` (a view's SysML data, its notation, its form) and
`sysml/views.ts` (views of the workspace made, edited, moved and written), `sysml/viewHints.ts`,
`sysml/text/importAllocation.ts`, `importViews.ts`, `filters.ts` (filters evaluated),
`viewFiltered.ts` (an edit's filters worked out), `exportAllocation.ts`, `exportViews.ts`; the
shared lists, import and export only register them.

- **Allocations are lines** between any boxes, on any view (`ALLOCATION_LINES`):
  `AllocationUsage` («allocate», `allocate logical to physical`) from what is allocated to what it
  is allocated to, its name the line's label, its type as written (`type`) and drawn after the name
  (`«allocate» torque : LogicalToPhysical`, `allocationLabel`, as an interconnection line's); an end that names a
  feature past the innermost box of its chain (`logical.sensing.rate`, where `rate` is no box) runs
  to that box and keeps the chain as written (`sourceChain`, `targetChain`). `AllocationDefinition`
  («allocation def») from the definition its first end is typed by to that of its second, the
  names of its ends kept (`sourceEnd`, `targetEnd`; an end of no name, `end : L;`, keeps none). Both
  dashed with an open arrow at the target.
- **Import** (`readAllocation`): an allocation whose ends are boxes is a line, with a line for each
  allocation nested in its body; one with named or n-ary ends (`allocate (l ::> a, p ::> b)`), a
  short name, a multiplicity, a value, a modifier, an end that is no box or a body of anything but
  such allocations stays text. An allocation def is a line when its body is two ends alone, each
  typed by a box.
- **Export**: fresh, an allocation is a statement in the innermost box around both ends
  (`allocation torque : LogicalToPhysical allocate a.x to b;`, ends through usages with dots, as
  SysML wants an accessible feature), a def `allocation def L2P { end logical : L; end physical : P; }`.
  An end the line names not has no name, `end : L;`, as the Release's own examples write one
  (`connection def PressureSeat { end : TireBead[1]; … }`): SysML 2.0 gives a fresh allocation def
  the ends `source` and `target` of `Allocations::Allocation`, and an end feature of no name
  redefines the end at its place of the type it specializes (KerML's rule of end features), so
  nothing is made up.
  Into an imported text a statement whose lines are all there stays; one whose own line changed is
  written anew in its place; one gone is taken out; what was nested in a statement written anew or
  taken out and is still there is written anew in its owner; a line new is a statement in its owner.
- **A SysML view is a drillgram view** (`View.sysml`, `SysmlView`): a `view` (or a `view def`) at the
  top of the file or in a box is a view of the box that owns it (of the view the text came onto, at
  the top; of the Overview when it exposes its owner or a box around it, which a view inside it
  cannot show). So is a view inside a view: a view of its own, of the box the outer one is of,
  noting the view it stands in (`within`; in the diagram's list its index). The boxes it exposes
  are the cards on it: `expose a;` a, `expose a::*;` what a owns, `expose a::**;` a and all in it,
  as its filters keep them (below). Its type (a view's `: T`, a view def's `:> T`), its rendering
  (`render asTreeDiagram;`), its filters, the viewpoints it satisfies (`satisfy …;`, a `viewpoint`),
  its first doc (`doc /* … */`, `SysmlView.doc`) and its aliases (`alias Eng for Car::engine;`, each
  as written after `alias`, `aliases`) are kept as written, the rest of its body as text
  (`unmapped`: a second doc, a comment, an alias with a body). Its places are the layout annotation's view named by its qualified name
  (`Vehicle::allocationView`, `Car::tables::engines`).
- **Filters are applied** (`text/filters.ts`, `shownBy`): a filter in brackets after an `expose`
  (`expose Vehicle::**[@Safety];`) decides which of its names it brings; the view's own `filter`s,
  and those of the views and view defs it is typed by or specializes (in the file), which of all.
  Each is evaluated on one element: its metadata (the metadata usages in its body, `@Safety {
  isMandatory = true; }`, prefix metadata `#Safety`, a `metadata … about` it anywhere) and its
  metaclass, as SysML's reflection gives it. Evaluated: `@T`, `istype T` (T or what specializes it,
  a metadata def of the file through its `:>`, a metaclass of SysML by a table of SysML 2.0's
  generalizations: `@SysML::PartUsage` also keeps a connection), `hastype T` (T alone), `as T` and a
  feature of what it gives (`(as Safety).isMandatory`, the value its body sets, else its def's
  default), a feature named by its def (`Safety::isMandatory`), literals, `and`/`&`, `or`/`|`,
  `xor`, `implies`, `not`, comparisons and arithmetic of numbers, with three values: `false and x`
  is false, `true or x` true, whatever x is. Anything else (a call, a test of another operand, a
  feature with no value) is undecided: the box stays, and `sysml.filter-undecided` (info, on the box
  on that view, `sysml/viewHints.ts`) says which filter, why, and that it stays (`SysmlView.undecided`,
  never written). Never refused. A name a filter writes resolves in the file and, through the
  file's imports, in the other SysML texts of the workspace (#103, `text/filterContext.ts`: the text
  read again with the others after it, so that the parser's own resolution finds a metadata def of
  a library file, what specializes it, its defaults and a view def there; the import is given the
  workspace's texts, `readSysmlDiagram(text, { context })`, the export each text's others,
  `SysmlSource.context`, never kept), else by its last name (a name of the standard library).
  Where the texts together do not read, the file alone. A text imported before the library it
  names is judged without it.
- **Its notation** (`sysmlViewNotation`): by its rendering where one fits (`asInterconnectionDiagram`
  the interconnection view, `asTreeDiagram` the general view), else by the standard view def it is
  typed by (`InterconnectionView`, `ActionFlowView`, `afv`, `SequenceView`, …), else the general
  view: the interconnection view (SysML 4/10) and the sequence view (SysML 7/10) are their own
  notations. Written (`sysmlViewWritten`):
  as the view says while that gives its notation; else the notation's rendering
  (`Views::asInterconnectionDiagram`), or its standard view def as the type
  (`StandardViewDefinitions::ActionFlowView`).
- **Which views are written** (`sysmlViewsOf`, `Diagram.sysmlViews`): those of the text imported onto
  the view exported, and every other view of its scope or of a box it writes that has SysML data or
  was added in a SysML notation: a `view` with an `expose` for each box on it that the export writes.
  The view inside a package (SysML 2/10) and the view exported are no SysML views: they live in the
  layout annotation only. Into an imported text, a view is renamed, its `expose`s changed only where
  its cards changed (one that brings only boxes still on it stays as written, the others go, a box
  no `expose` brings gets one after the last; what an `expose` brings is what its filters keep, as
  they are now), its rendering and type set anew when its notation changed, a filter or viewpoint
  taken off taken out and one added written after the last of its kind (a filter after the
  exposes, a viewpoint after the filters); a view moved is moved in the text (`moveMember`, its
  names kept found by `keepNamesFound`); a view gone is taken out, a new one written in its owner,
  a new one inside a view of the text in that view. A view inside one that goes, or in a box that
  goes, is written anew where it stands now.
- **Edited after it is made**: a SysML view's filters and viewpoints in its form ("SysML view" under
  "Notation", `SysmlViewForm.vue`: one a line; "A view of" moves it), its doc, its aliases (one a
  line) and whether it "Is a" view or a view def (#103), or by `create_view` with `view_id` (and
  `sysml`, `inside_box_id`). Into an imported text, a doc changed is written in its place, a new one
  as the first member, one taken off goes; an alias added comes after the doc and the aliases there,
  one taken off goes; a view made a view def gets `def` after its keyword and its type written as
  what it specializes (`view summary : PartsView` becomes `view def summary :> PartsView`), and back.
  An alias that does not read is said at its field. Only a view that exposes nothing becomes a view
  def (`sysmlViewMetaclassProblem`; the form's choice waits, disabled, saying why; the tool says it):
  SysML 2.0's grammar has no `expose` in a view def's body, and the pilot refused one (2026-12-12). The event `viewSysmlSet` sets them; changed filters are
  worked out where the parser is (`sysmlViewFiltered`: in the SysML worker, `editSysmlViewInBackground`;
  the page opens without the parser, J72) and travel in the event (`filtered`: the cards after, the
  undecided), so applying it needs no parser and every peer applies the same. Judged: the cards on
  the view now, and the boxes its `expose`s in its text bring that the old filters left out (a box
  taken off by hand stays off); a box drawn by its metaclass alone. A filter or viewpoint that does
  not read is said at its field (`sysmlViewChangeProblem`); the tool refuses it with the same words.
  `viewMoved` moves a SysML view into another box or to the Overview, with the views inside it,
  without the cards it cannot show there (`moveSysmlView`, `SysmlView.moved`).
- **MCP**: `add_relationship` and `edit_relationship` take the allocation's parts in `sysml`;
  `create_view` with `sysml` (`expose`, `render`, `type`, `filters`, `viewpoints`) makes a SysML view
  with those boxes on it (event `viewAdded` with `sysml` and `expose`); with `view_id` it changes
  one (`sysml` without `expose`, `inside_box_id`, empty for the Overview). J7 steps.
- **A box added by hand to a filtered view stays** (`keptPastOwnFilters` in `exportViews.ts`, J147):
  SysML 2.0 applies a view's filters to every element its exposes bring (`ViewUsage::exposedElement`
  keeps those that meet all its owned and inherited `viewCondition`s), so neither an `expose` of
  its own nor one of a single membership gets past them. Where the view's own filters leave out a
  box added by hand (or one new in the diagram, which has no text to judge), the export moves them
  into brackets on each of the view's other exposes (`expose Car::*[@Hazard];`, an expose's own
  filter, which applies to what it brings alone and keeps the same elements there), takes the
  `filter` statements out and gives the box a plain `expose`; read again, the view shows the same
  boxes and the one added. Its own filters are then none (`SysmlView.filters` empty), the exposes'
  brackets carry them. Measured: the pilot reads such a view (`round-trip-filtered-views-by-hand`).
- **Past filters that cannot move** (#103): the filters of the view def a view is typed by, and
  filters changed in the same export, cannot go into brackets. A box added by hand that they leave
  out is exposed by an unnamed view inside the view, written at the end of its body (`view { expose
  radio; }`): SysML 2.0 makes a view inside a view a subview (`View::subviews`), typed by `View`
  alone, so none of the outer view's filters, own or inherited, applies to what it exposes, and the
  subview is rendered as part of the view. The import reads an unnamed view inside a view whose body
  is nothing but exposes as a part of that view (`isExposingSubview`): what it exposes is on the
  view, past its filters (also when they are edited, `sysmlViewFiltered`), and it is no view of its
  own. A box taken off takes its expose out, and the unnamed view with its last one; a second box
  goes into the same one. Measured: the pilot reads both (`round-trip-filtered-views-subviews`).
- **Not yet:** the rest of a view's body (`unmapped`) changes only in the text, and so does a view's
  short name; a view def that specializes several view defs keeps only the first as its type when
  it is made a view; a view of a text imported before the library its filters name is not judged
  again when the library comes; a filter edited does not bring back a box an `expose` of
  another file brings; a view written fresh (a drawn model) keeps its filters in its body.

## Hints (SysML 9/10, J148)

`SYSML_RULES` (`sysml/hints.ts`) is a rule set of the engine of hints (J87, `diagram/hints.ts`),
registered after OCL's: on while a box carries `sysml` data, it checks those boxes and the SysML
connections between two of them, whatever made them (drawing, an agent, an import), and never
refuses anything. The hints show in the hints panel, as a mark on the card or the line, and in the
agent's `check_diagram`, as UML's do; "SysML rules" switches them off for the workspace.

| Rule | Said when | Severity | On |
| --- | --- | --- | --- |
| `sysml.name-not-found` | a usage's type, or a feature's of a compartment, names nothing in the workspace: "… is typed by 'Moter', which is not found: nothing in the workspace has that name" | warning | the box |
| `sysml.library-name` | that name is the standard library's (below): "… is typed by 'ISQ::MassValue', from the standard library (ISQ), not checked" | info | the box |
| `sysml.typing-kind` | a usage (or a feature) is typed by a usage, or by a definition of the wrong kind: a part by a part def, an item by an item or part def, a port by a port def, an attribute by an attribute def; by its type's name or by a line of feature typing | warning | the box, or the line |
| `sysml.multiplicity` | a multiplicity does not parse (`1..`, `*..4`, `-1`), or its lower bound is above its upper one (`5..2`); on a usage or a feature | warning | the box |
| `sysml.redefinition` | a redefinition (`:>>`) of a usage whose owner the redefining usage's owner does not specialize or is not typed by, however far up; or the redefining usage has no owner | warning | the redefinition |
| `sysml.specialization-cycle` | an element specializes itself through specializations, subsettings and redefinitions, with the shortest way round | warning | each element in the cycle |
| `sysml.connection-chain` | an end of a connection, interface, binding or flow written as a chain (`car.engine.fuelIn`) whose step after the box the line is drawn to names a box that moved out of what the step before is (its type, a supertype, or the type of a feature on the way, three deep), and SysML v2 text cuts it to the steps before (or starts it anew at a box in a package); a step the workspace cannot follow (a library type, a name no box has, as a rename leaves it) is not judged; SysML 3/10 | warning | the line |
| `sysml.connection-end` | an end of a connection, interface, binding or flow is no feature of its context: it is a definition or a package, or stands in one below the context (the box nearest above both ends); SysML 4/10 | warning | the line, once for each such end |
| `sysml.flow-item` | what a flow carries (`of Fuel`, `of fuel : Fuel`) or the flow def it is typed by names nothing in the workspace (the standard library's is not checked); the type is no flow def; or the item fits none of the items the port at an end declares (its port def's or a supertype's items with types; the item's type one of them, or a specialization of one, or one they specialize), where the port's type is a port def of the workspace that declares any and the end's chain stops at the port; on a flow line and on each flow or message a connection carries (a message for its names only); SysML 4/10 | warning | the line, once for each such name or end |
| `sysml.requirement-end` | a satisfy or a verify ends at no requirement, a derivation starts or ends at none (SysML 5/10, below "Requirements") | warning | the line |
| `sysml.include-end` | an include starts or ends at no use case (SysML 7/10, "Cases and sequences") | warning | the line |
| `sysml.actor-owner` | an actor stands in no case or requirement (SysML 7/10) | warning | the box |
| `sysml.transition-end` | a transition starts or ends at no state, start or done (SysML 6/10, "Behaviour") | warning | the line, once for each such end |
| `sysml.succession-end` | a succession starts or ends at no action, state, start, done or control node (SysML 6/10) | warning | the line, once for each such end |
| `sysml.perform-action` | a perform names no action: nothing it performs and no type, a box of another kind, or nothing in the workspace (SysML 6/10) | warning | the box |

- **Names** (`nameResolver` in `sysml/hintParts.ts`): a name resolves to a SysML box of that name or
  short name, anywhere in the workspace (a box has no `import` to narrow it down); a qualified name
  `Vehicles::Engine` to a box `Engine` whose owners, going out, are `Vehicles`. A box's owner is the
  box it stands in, or the owner at the other end of its line of feature membership. A name two boxes
  have is the one that fits.
- **The standard library** (`sysml/library.ts`) is known by its package names only,
  `SYSML_LIBRARY_PACKAGES`, read off the Release repository's `sysml.library` folders (one package per
  file, named as the file), and the scalar value types `Real`, `Integer`, `Boolean`, `String` and the
  like (`SYSML_SCALAR_VALUES`), which a model names without their package. No library file is in the
  repository and nothing in it is checked: a name whose first segment is such a package
  (`ISQ::MassValue`, `SI::kg`) is the quiet `sysml.library-name`, never "not found". So is a plain
  name an import kept as text gives from such a package (`libraryImportsOf` in `hintParts.ts`): in
  the box, in an owner going out, or at the top of the text it was read from (`SysmlSource.unmapped`).
  A member imported by its name (`private import ISQBase::MassValue;`) is that package's; any other
  name, of every package imported whole (`import ISQ::*;`, `SI::**`), "(ISQ or SI)", since the
  library's members are not known. A model kept in files names its quantities so: the public drone,
  intersection and timer examples (`elan8/sysml-examples`) had 28, 5 and 5 "not found" before
  (2026-12-12). A box of the workspace of that name wins.
- **Multiplicities** are read by SysML's own literal forms (`sysmlMultiplicityProblem`), not by
  UML's; a bound that is a name or an expression (`[n]`, `0..wheelCount`) is SysML too, and not
  checked.
- **A box is named** by its keyword as the library "SysML" says it, "Part def 'Vehicle'", "Part
  'engine'"; a feature of a compartment "Attribute 'mass' of Part def 'Vehicle'"; a line
  "Redefinition 'motor' to 'engine'" (`sysml/hintParts.ts`, nothing of UML's hint parts).
- **A later slice adds its rules** in a file of its own beside `sysml/hints.ts`, naming boxes and
  lines with `sysml/hintParts.ts`, and lists them in `SYSML_RULES.rules`, with unit tests and a
  journey that shows one. A relationship whose ends must be of a kind is one call of the hook
  `sysmlEndRule({ rule, metaclasses, end, accepts, wanted, why })`: the satisfy and verify of
  SysML 5/10 (#97, an end that is no requirement) is a call of it (`sysml.requirement-end`); a
  connection's or a flow's ends are a rule of their own (`interconnectionHints.ts`, SysML 4/10).

## The official examples check (SysML 10/10)

`deploy/sysml-check/check <image>` checks our SysML v2 against the official files and the official
reader, headless in containers that are thrown away, and fails on anything that is not a known gap.
Like `deploy/xmi-check` it is a separate image, not part of `bin/ci-check`. **Run it before pushing
a change to the parser, the writer, the text editor, the layout annotation, the import or the
export of SysML v2.**

- **What it fetches**, while its image is built, each by its sha256 (`deploy/sysml-check/Dockerfile`):
  the Systems-Modeling/SysML-v2-Release tag `2026-10` (GitHub's archive of the tag), and the pilot
  implementation that release names (`install/jupyter/install.sh`: the Jupyter kernel 0.64.0, the
  asset `jupyter-sysml-kernel-0.64.0.zip` of the pilot's release `2026-10`; the build fails when the
  Release names another). Nothing of either is in the repository or the app (EPL-2.0,
  [licences.md](licences.md)).
- **Read**, in the app's image of the check (`deploy/sysml-check/read.check.ts`, run by vitest with
  its own config, so it is no test of `pnpm test`): every `.sysml` and `.kerml` file under `sysml/`,
  `kerml/` and `sysml.library/` reads with our parser (`.kerml` as KerML), prints back byte for byte,
  and each `.sysml` file imports as the app imports it (`readSysmlDiagram`, `validateDiagram`, the
  event `diagramImported` into an empty workspace, `validateWorkspace`) and exports unedited from
  that view byte for byte (`sysmlDiagramOfView`): the table's "Imported" counts files that do both.
  A `.kerml` file is not imported: the import reads SysML.
- **Write**: the pilot reads, with the standard library it ships loaded, one file at a time
  (`SysMLInteractive`, as its Jupyter kernel does; `SysmlCheck.java` calls it, nothing of it ported):
  - our own models (`sysml/testing/sysmlSamples.ts`, written out by apps/web
    `lib/__tests__/sysmlSamples.spec.ts` with `DRILLGRAM_SYSML_SAMPLES`): written with the model's
    API (`writeSysml`, J140's model and every header part and relationship the writer writes, with
    the layout annotation of `sysmlLayoutMember` and `writeSysmlLayout`, quoted and escaped names,
    negative and fractional places, a view of no boxes), and the round-trip cases
    (`SYSML_ROUND_TRIPS`) as they are and rewritten by the text editor (`rewrittenSysml`: a layout of
    every box, a doc, a multiplicity, a member added). Each must give no error.
  - every example of `sysml/`, imported and rewritten the same way: it must give no error the
    example as published does not give already (many examples import other files, which the pilot,
    reading one file at a time, does not find).
- **The table** says, for each folder and extension and for our samples, how many files were read,
  printed back byte for byte, imported and accepted by the pilot, then the failures grouped by
  production (our step and its message without the place, or the pilot's kind of issue: `Syntax`,
  `Linking`, a validation's name) with the first files. Known gaps are listed by file with the reason
  in `deploy/sysml-check/gaps.tsv`; a gap that no longer fails fails the check, so take it out then.
- **The command**: build the app's image of the check with the change in it, then run the check:
  `DRILLGRAM_CI_IMAGE=<image> bin/ci-check image && deploy/sysml-check/check <image>`. It needs
  Docker and, to build, the network; the check itself runs without. About two to three minutes once the
  images are built.
- **The gaps closed after SysML 4/10, 5/10 and 7/10** are in the samples as a drawn model fresh
  (`exported-gaps-drawn`): a chain kept past a renamed box (`rightSocket.pin`), a requirement's
  stakeholder, concern and frame, a constraint and an expression of two lines, a message between two
  event occurrences. On 2026-12-12 the pilot read all 38 samples and all 252 rewritten examples with
  no new error.
- **What it found (2026-12-12)**: all 252 examples of `sysml/`, 58 `.kerml` files of `kerml/` and
  the 58 `.sysml` and 36 `.kerml` files of `sysml.library/` read and print back byte for byte; the
  310 `.sysml` files import; the pilot reads all 10 of our samples and all 252 rewritten examples
  with no new error. Nothing in `gaps.tsv`. Two of our first samples were wrong models, not wrong
  text, and were changed: an `allocate` of an action inside a part def ("must be an accessible
  feature", the pilot wants it from outside: `allocate car.drive to car.engine`), and a requirement
  usage binding its subject again. With the layout's `Base::Anything` misspelt on purpose, the pilot
  refused 6 of 10 samples and 250 of 252 rewritten examples: the check has teeth.
- **The layout annotation** (`package DiagramLayouts { metadata def DiagramLayout { … } metadata
  DiagramLayout { … } }`, as `layout.ts` writes it) is read by the pilot without an error or a
  warning, in our samples and after each example of the Release: it stays as it is.
- **The export (SysML 3/10)** is in the write check: our samples have a drawn diagram as the export
  writes it fresh (`exported-drawn`: J140's model with its layout, a C4 container that is a part
  def, a box of no SysML, a plain line, so `DiagramBox` and `DiagramLine` too) and each case of
  `SYSML_ROUND_TRIPS` imported and exported after edits (`exportedSysml`: a definition renamed, a part
  def added that specializes it and depends on another box, every box placed); unedited, each gives
  its text back (apps/web `sysmlSamples.spec.ts`). On 2026-12-12 the pilot read all 14 samples; with
  `ScalarValues::Boolean` of `DiagramBox` misspelt on purpose it refused `exported-drawn`.
- **Cases and sequences (SysML 7/10)** are in the samples: `round-trip-cases` (use cases with a subject,
  actors, an objective and an include, an analysis with its result, verification cases, messages of an
  occurrence def, one to an event occurrence), the same edited (`editedCases`: an objective and a subject
  changed, a verify and an include drawn, the messages turned round and one added) and a drawn model
  fresh (`exported-cases-drawn`).
  #95's gaps added three: `exported-drawn-styled` (colours, a shape, icons, a coloured line of SysML
  and a plain one, ports of the compartment "ports"), `exported-c4-enclosed` (C4's boundary and the
  box around it) and `round-trip-vehicles-moved` (a box moved, its names followed, a short name, a
  colour, a port row). On 2026-12-12 the pilot read all 30 samples and the 252 rewritten examples;
  with SysML 7/10 and 8/10 merged, all 40 samples and the 252 rewritten examples.
  SysML 8/10's gaps closed added `round-trip-filtered-views` (metadata, a filter in brackets, a
  view's filter and its view def's, a view inside a view, an allocation def whose ends have no
  names, `end : Seat;`), the same edited in the workspace (`round-trip-filtered-views-edited`: a
  filter and a viewpoint changed and applied, the inner view moved into a part, a box added to a
  filtered view) and an allocation def of no end names in `exported-allocations-drawn`. On
  2026-12-12 the pilot read all 46 samples and the 252 rewritten examples with no new error; the
  310 `.sysml` files still import and export byte for byte, the Release's filtered views
  (`11b-Safety and Security Feature Views`, `SimpleVehicleModel`'s `vehiclePartsTree_Safety`)
  with the parts their `@Safety` filters keep.
- **SysML 7/10's gaps closed** (2026-12-12) are in the samples: `round-trip-cases` has a frame with a
  body in a use case's objective, `require massLimit;`, an event occurrence no message meets and a
  succession that puts a message first; `round-trip-cases-edited` a reply (the package's
  `DiagramMessage`) and a concern added to the objective; `exported-gaps-drawn` a use case with a
  subject and a frame in its objective, a `Require` line, and a reply that follows the message before
  it by a succession. The pilot read all 42 samples and the 252 rewritten examples with no new error;
  on the way it refused a stakeholder in a case's objective ("Subject must be first parameter":
  hence no stakeholder rows for a case) and a concern typed by a part def in our own sample (a wrong
  model, changed). The 310 files still read, print back and import byte for byte. Merged with
  SysML 8/10's and the export's gaps, the pilot read all 47 samples and the 252 rewritten examples.
  A `require`'s name and a message kind's `sequence` follow a box that moved (`movedGaps.spec.ts`).
- **Requirements (SysML 5/10)** are in the samples too: `round-trip-requirements` (requirements with
  ids, text, subject and constraints, nested; satisfy, verify, derivation, refinement), the same
  edited (`editedRequirements`: a subject, a constraint and an expression changed, each line drawn
  anew) and a drawn model fresh (`exported-requirements-drawn`). On 2026-12-12 the pilot read all 19
  samples. What it refused on the way, and the export writes since: `verify` in a part's body (only a
  requirement's body takes it: a verify is written as a verification's objective) and a nested
  feature named with `::` where an accessible feature is wanted (`::> massLimit::fuelLimit`: written
  with dots). A package named `Requirements` is the standard library's name too: the sample's is
  `MassRequirements`.

## Where things are

| What | Where |
| --- | --- |
| Types, the lists and tables, well-formedness, tidying, the keyword, the folder | `packages/model/src/sysml/model.ts` |
| A feature as SysML writes it, read and written; a usage's title | `sysml/features.ts` |
| The text parser and writer (SysML 2/10, 3/10) | `sysml/text/` |
| The fields on the box model, `setConnectionSysml`, `connect(…, uml, sysml)`, the check | `diagram/workspace.ts`, `diagram/model.ts`, `diagram/events.ts` |
| The library "SysML", the form's rows, a card drawn the SysML way (`drawnAsSysml`) | `apps/web/src/components/canvas/kinds.ts`, `canvas/sysmlForm.ts`, `session/boxFormMenu.ts` (what each kind asks), `SysmlFields.vue` in `AddObjectForm.vue`; for the native apps `packages/core/src/session/forms/sysml.rs` |
| The card, its measure | `scene/drawing.ts`, `canvas/cardRoom.ts` (`sysmlProbe`) |
| A line's ends, the line's form; a line's item, type and chains in it | `canvas/sysmlEnds.ts`, `canvas/LineForm.vue`, `canvas/sysmlLineForm.ts` |
| Where SysML is in use; the notation picker's "SysML…" | `lib/sysmlInUse.ts`, `DiagramEditor.vue` |
| The key | `export/key.ts` (`DiagramKey.sysml`, `sysmlKeyParts`), `canvas/CanvasKey.vue`, `scene/drawing.ts` |
| The SVG and PNG: a card, a port, a line's ends | `apps/web/src/scene/drawing.ts` (`sysmlCard`, `portCard`, `sysmlEndMarks`) |
| Mermaid, D2, PlantUML and XMI: a plain box with its «keyword», SysML left out of XMI | `sysml/plain.ts` (`sysmlKeywordOf`, `sysmlNamed`, `withoutSysml`), `diagram/d2.ts` (`drawnSysml`) |
| "Change kind…": the kind's SysML metaclass | `diagram/workspace.ts` (`BoxKind.sysml`, `changeKind`), `canvas/kinds.ts` (`kindLibraries`) |
| The MCP tools | `lib/agentTools.ts` (`sysmlBox`, `sysmlRelationship`, `import_sysml`), `lib/agentEditor.ts` |
| The import: text into boxes, lines and kept text; where a box came from (`SysmlOrigin`, `SysmlSource`) | `sysml/text/import.ts` (`readSysmlDiagram`), `sysml/model.ts`, `Workspace.sysmlSources`, `importDiagram` |
| The import in the app: the menu, the worker, the places, pasted text | `ImportMenu.vue`, `workers/sysml.worker.ts`, `lib/sysmlImport.ts`, `lib/sysmlPlaces.ts`, `bringSysml` in `DiagramEditor.vue`, `lib/pastedKind.ts` |
| The hints: the rules, their parts, the hook of later slices; the standard library's names | `sysml/hints.ts` (`SYSML_RULES`, `sysmlEndRule`), `sysml/hintParts.ts`, `sysml/library.ts` |
| The interconnection view (SysML 4/10): its metaclasses and parts, its hint; read and written; on the canvas | `sysml/interconnection.ts`, `sysml/interconnectionHints.ts`, `sysml/text/importInterconnection.ts`, `sysml/text/exportInterconnection.ts`, `canvas/sysmlInterconnection.ts` |
| The official examples check: the image, the read, the pilot's side, the known gaps; our samples and round-trip cases | `deploy/sysml-check/` (`check`, `Dockerfile`, `read.check.ts`, `SysmlCheck.java`, `gaps.tsv`), `sysml/testing/sysmlSamples.ts`, apps/web `lib/__tests__/sysmlSamples.spec.ts` |
| The export: the format, a view as a diagram, the tree, names and the package at the end; fresh and edited text | `sysml/format.ts` (`sysmlFormat`), `sysml/view.ts` (`sysmlDiagramOfView`), `sysml/tree.ts` (`sysmlTree`, `sysmlReferenceName`, `sysmlDrawingOf`), `sysml/text/export.ts`, `sysml/text/layout.ts` (`readSysmlDrawing`) |
| The names of an edited text that must still find their element; the shortest name from a place | `sysml/text/exportNames.ts` (`keepNamesFound`), `SysmlTextDocument.nameFrom`, `SysmlTextEditor.setReferenceStart`, `setShortName` |
| Requirements: metaclasses, parts, lines and compartments; their import and export; the grid; the hint | `sysml/requirements.ts`, `sysml/text/importRequirements.ts`, `sysml/text/exportRequirements.ts`, `sysml/requirementGrid.ts`, `sysml/requirementHints.ts`, apps/web `canvas/sysmlRequirements.ts`, `RequirementsGrid.vue` |
| Behaviour (SysML 6/10): metaclasses, parts, sizes, notations; the import and the export of actions and states | `sysml/behaviour.ts`, `sysml/text/importBehaviour.ts`, `sysml/text/exportBehaviour.ts` |
| Behaviour in the app: the libraries "SysML action" and "SysML state", the signs, pins and compartments, a transition's fields, the key | `canvas/kinds.ts`, `sysml/features.ts` (`sysmlCompartmentsOf`), `scene/drawing.ts`, `canvas/LineForm.vue`, `export/key.ts` |
| Cases, actors, occurrences and the sequence view: metaclasses, parts, the include, messages; their import and export; the hints | `sysml/cases.ts`, `sysml/occurrences.ts`, `sysml/sequence.ts`, `sysml/caseHints.ts`, `sysml/text/importCases.ts`, `sysml/text/exportCases.ts`, apps/web `canvas/sysmlCases.ts`, `NewSequenceDiagram.vue` |
| Allocations (SysML 8/10): the lines, their parts and keywords; their import and export | `sysml/allocation.ts`, `sysml/text/importAllocation.ts`, `sysml/text/exportAllocation.ts`, apps/web `canvas/sysmlEnds.ts`, `export/key.ts` |
| SysML views (SysML 8/10): a view's data and notation; the views made at the import, written by the export, made, edited and moved by an agent or the form; filters evaluated; the hint | `sysml/viewData.ts`, `sysml/views.ts` (`withSysmlViews`, `sysmlViewsOf`, `withSysmlViewData`, `setSysmlView`, `moveSysmlView`), `sysml/viewLayout.ts`, `sysml/viewHints.ts`, `sysml/text/importViews.ts`, `sysml/text/filters.ts`, `sysml/text/viewFiltered.ts`, `sysml/text/exportViews.ts`, apps/web `lib/sysmlViewPlaces.ts`, `components/SysmlViewForm.vue`, `workers/sysml.worker.ts` (`viewEdit`), `create_view` in `lib/agentEditor.ts` |
| The export in the app: the menu, the worker | `ExportMenu.vue`, `export/download.ts`, `workers/sysml.worker.ts`, `lib/sysmlImport.ts` (`writeSysmlInBackground`), MCP `export_diagram` in `lib/agentEditor.ts` |
