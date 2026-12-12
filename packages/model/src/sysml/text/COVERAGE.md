# What the SysML v2 parser reads

The parser in this folder reads the textual notation of SysML v2, based on OMG SysML 2.0, with the
parts of KerML that SysML uses, and KerML's own textual notation (based on OMG KerML 1.0) for a
KerML file: `parseSysml(text, { language: 'kerml' })`, which reads with KerML's reserved words. It was written from the spec's grammar (SysML 2.0 clause 8.2,
KerML clause 8.2); no grammar, example or library file of the Release repository is in this
repository (#91). The tests are our own small examples.

Each production group below is either **read and tested** (the spec file that tests it) or a
**gap**, with the reason.

## Read and tested

| Production group (spec clause) | Tests |
| --- | --- |
| Lexical structure: whitespace, line ends (`\n`, `\r\n`, `\r`), notes `//` and `//* */`, regular comments, basic and quoted names with escapes, strings, integers, reals, reserved words, symbols (KerML 8.2.2) | `lexer.spec.ts` |
| A lossless tree: every token, whitespace and note in the tree once, in order; printing it gives the text back byte for byte | `parser.spec.ts` (examples and a property on generated texts) |
| Packages, library packages, `standard library`, short names, quoted names, visibility (SysML 8.2.2.1–8.2.2.3) | `structure.spec.ts` |
| Imports: membership, namespace `::*`, recursive `::**`, `all`, filters `[ … ]`, with a body (8.2.2.3) | `structure.spec.ts`, `names.spec.ts` |
| Aliases, element filters `filter …;` (8.2.2.3) | `structure.spec.ts` |
| Comments (bare, named, `about`, `locale`), documentation, textual representations (8.2.2.2) | `structure.spec.ts` |
| Dependencies, with and without a name, several clients and suppliers (8.2.2.1) | `structure.spec.ts` |
| Definitions of every kind: attribute, enumeration, occurrence, individual, item, part, port, connection, flow, interface, allocation, action, calculation, state, constraint, requirement, concern, case, analysis, verification, use case, view, viewpoint, rendering, metadata, and extended (`#M def`) (8.2.2.4–8.2.2.27) | `structure.spec.ts` |
| Usages of every kind, the reference usage without a keyword (`x : T;`, `:>> x = 1;`) and extended usages (`#M x;`) | `structure.spec.ts` |
| Specialization, typing (`:`, `defined by`), subsetting, redefinition, reference subsetting (`::>`), cross subsetting (`=>`, `crosses`), conjugated port typing (`~`) (8.2.2.5–8.2.2.6) | `structure.spec.ts` |
| Multiplicities `[n]`, `[a..b]`, `[*]`, `ordered`, `nonunique` | `structure.spec.ts` |
| Feature values `=`, `:=`, `default`, `default =`, `default :=` | `structure.spec.ts` |
| Feature chains in relationships and ends (`a.b::c.d`) | `structure.spec.ts`, `names.spec.ts` |
| Modifiers: `in`, `out`, `inout`, `abstract`, `variation`, `variant`, `derived`, `constant`, `ref`, `end` (with its cross feature), `individual`, `snapshot`, `timeslice` | `structure.spec.ts`, `behaviour.spec.ts` |
| Metadata: `#` prefixes, `@M`, `metadata m : M about …`, `typed by`, metadata bodies that set features (8.2.2.27) | `structure.spec.ts` |
| Connections, `connect` binary and n-ary, interfaces with ends, allocations, bindings `bind`, successions `first … then …` (8.2.2.12–8.2.2.15) | `behaviour.spec.ts` |
| Flows, succession flows, payloads `of`, messages, events (8.2.2.16, 8.2.2.11) | `behaviour.spec.ts` |
| Actions: `first`, `then` before a member and as a target, control nodes (merge, decide, join, fork), guarded and default successions, send, accept (payload, `at`, `after`, `when`, `via`), assign, terminate, if/else, while, loop/until, for, perform (8.2.2.17) | `behaviour.spec.ts` |
| States: entry, do, exit, transitions of every form (with name, `first`, trigger, guard, effect), target transitions after a state, `parallel`, exhibit (8.2.2.18) | `behaviour.spec.ts` |
| Calculations with parameters, `return` and a result expression; constraints, `assert`, `assert not` (8.2.2.19–8.2.2.20) | `behaviour.spec.ts`, `expressions.spec.ts` |
| Requirements: `subject`, `assume`, `require`, `frame`, `verify`, `actor`, `stakeholder`, `satisfy … by …`, `assert not satisfy`, `not satisfy` (8.2.2.21) | `behaviour.spec.ts` |
| Cases, analyses, verifications, use cases, `objective`, `include` (8.2.2.22–8.2.2.25) | `behaviour.spec.ts` |
| Views, viewpoints, renderings, `expose`, `render`, filters in views (8.2.2.26) | `behaviour.spec.ts` |
| Occurrences, individuals, snapshots, timeslices (8.2.2.8) | `behaviour.spec.ts` |
| Expressions: every operator with KerML's precedence and grouping (`**` and `^` to the right), unary operators, conditional `if ? else`, classification (`istype`, `hastype`, `@`, `as`), metaclassification (`@@`, `meta`), extent `all`, literals, `null`, `()`, sequences, invocations with positional and named arguments, `new`, feature chains, brackets (`5 [kg]`), indexes `#( )`, collect `.{ }`, select `.?{ }`, `->` with a body, a function or arguments, `.metadata`, body expressions (KerML 8.2.5.8) | `expressions.spec.ts` |
| Name resolution within a file: siblings, outward, qualified names, `$::`, imports (member, namespace, recursive), aliases by name and short name, inherited members through specialization, typing, subsetting and redefinition, a redefinition found by the name it redefines, feature chains through types, no endless loop on cycles (KerML 8.2.3.5) | `names.spec.ts` |
| Every step of a feature chain in an expression (`engine.mass.value`): one reference, each step resolved as far as the file knows the types (`resolveSteps`) | `names.spec.ts` |
| The typed API: elements, owners, members, spans, name spans, references with roles and spans | `names.spec.ts` |
| KerML: types and classifiers of every kind (`type`, `classifier`, `datatype`, `class`, `struct`, `assoc`, `assoc struct`, `behavior`, `function`, `predicate`, `interaction`, `metaclass`), `all`, conjugation (`~`, `conjugates`), `disjoint from`, `unions`, `intersects`, `differences` (KerML 8.2.4–8.2.5) | `kerml.spec.ts` |
| KerML: features with and without `feature`, their prefixes (`in`, `out`, `inout`, `derived`, `abstract`, `composite`, `portion`, `var`, `const`, `end`, `member`), `typed by`, `chains`, `inverse of`, `featured by`; steps, `expr`, `bool`, `inv` (`true`, `false`), results of functions and predicates | `kerml.spec.ts` |
| KerML: connectors (binary, n-ary, `from … to`, `all`), bindings (`of … =`), successions (`first … then`), flows and succession flows, ends with multiplicities | `kerml.spec.ts` |
| KerML: the relationships written on their own (`specialization … subtype`, `subclassifier`, `typing`, `subset`, `redefinition`, `conjugation … conjugate`, `disjoining … disjoint`, `inverting … inverse`, `featuring … of … by`), namespaces, `multiplicity` members, metadata features with nameless declarations | `kerml.spec.ts` |
| Errors: line and column from 1, what was expected and what was found, where an unclosed body opens; nothing thrown but `SysmlSyntaxError`, also on any text and on generated texts cut anywhere | `parser.spec.ts`, `lexer.spec.ts`, `expressions.spec.ts` |
| Speed: a generated file of 10,000 lines, read with every name resolved, under a second (about 0.17 s on a laptop) | `speed.spec.ts` |

## Gaps

| What | Why |
| --- | --- |
| Telling a `.kerml` file from a `.sysml` one | The caller says which (`language`), by the file's extension: the two languages reserve different words (`type`, `feature` are names in SysML, `part`, `def` in KerML). |
| KerML read as leniently as SysML | As for SysML: prefixes in any order, every member in every body. A property test on generated KerML texts is not there; the Release corpus below stands in for it. |
| Error recovery | The first error stops the read: an import with an error imports nothing (#93), so a partial tree would not be used. |
| Strict order of modifiers, and members only where the grammar allows them | Read leniently on purpose: nothing is refused for SysML's rules (#91). `in abstract part` reads like `abstract in part`, a `subject` in a package reads. Hints about such things are for SysML 9/10. |
| Visibility in name resolution | In one file, a private member is found from outside its namespace too. |
| Steps of a chain whose type the file does not have (`x.value` where `x : ISQ::MassValue`) | They need the standard library's types; they stay as written (`resolveSteps` gives undefined for them). A chain after anything but a name (`f(x).y`, `(a).b`) is not a reference; the names in it are. |
| The standard library | Not bundled (#93): its names stay references as written; hints about them come in SysML 9/10. Inheritance that only the library gives (every part is a `Parts::Part`) is not followed. |
| Directions of conjugated ports | `~P` is marked `conjugated` on the reference; what that turns around is for the model. |

## Measured on the Release repository (not committed)

On 2026-12-12, outside the repository, over the Release repository's tag `2026-10`:

| Files | Read | Printed back byte for byte | References | Resolved in the file | Steps of chains resolved |
| --- | --- | --- | --- | --- | --- |
| 310 `.sysml` (examples, training, the SysML library) | 310 | 310 | 21,644 | 9,210 | 10,594 of 23,822 |
| 94 `.kerml` (examples, the Kernel library), read as KerML | 94 | 94 | 5,151 | 2,791 | 3,111 of 5,488 |

A reference counts as resolved when all its steps are. Before chains in expressions were one
reference, the `.sysml` files gave 9,274 of 21,644, counting only the first name of a chain in
an expression. What does not resolve is mostly the standard library, which is not bundled.

# Writing SysML v2 text (SysML 3/10)

Three parts, for the slices that import into boxes and export from them, and the export itself.
Tests: `edit.spec.ts`, `write.spec.ts`, `layout.spec.ts`, `export.spec.ts`, and the properties in
`writeProperties.spec.ts` and `exportProperties.spec.ts`.

## Edits on a parsed text: `SysmlTextEditor`

`new SysmlTextEditor(document)` edits a copy of the document's tree; the document stays as it was.
An element is named by the `SysmlTextElement` of that document or by the handle an edit gave back
(`{ node }`); it stays the same through any edit, so edits compose. `print()` gives the text,
`document()` reads it again, `span(target)`, `owner(target)` and `members(owner?)` say where things
are now.

| Edit | What it writes |
| --- | --- |
| `rename(target, name)` | The name token, quoted as needed (`sysmlName`); after a short name, or before the header when there was no name |
| `setReferences(target, role, names)` | `typing` `:`, `specialization` `:>` (a usage's subsetting), `subsetting`, `redefinition` `:>>`, as written (`~P` conjugated). Keeps `defined by`, `specializes`; `[]` takes them out; the same names change nothing |
| `setMultiplicity(target, text \| undefined)` | `[0..*]`, after the type, before the rest; `ordered` and `nonunique` stay |
| `setAbstract`, `setDirection` | `abstract`, `in` / `out` / `inout`, in SysML's order of prefixes: visibility, membership, direction, `derived`, `abstract`, `constant`, `ref` … |
| `setDoc(target, text \| undefined)` | The first `doc /* … */`, or a new first member; a text of several lines is written ` * ` a line |
| `setValue(target, text \| undefined, operator?)` | `= expr`, or the operator given or there before (`:=`, `default`) |
| `addMember(owner \| undefined, text \| description, { before? })` | One element, indented like its siblings or 4 spaces (a tab in a file of tabs) deeper than its owner; `;` becomes `{ … }`; the text's own line ends |
| `removeMember(target)` | With the notes and bare comments on the lines right above it and a note after it on its line. Around it, no more blank lines than on either side, and none more after `{` or before `}` |
| `moveMember(target, owner \| undefined, { before? })` | Taken out as above and added with its notes, indented anew |
| `renameInReference(reference, index, name)` | One name of a reference (counted over its steps, `A::B.c` has three), quoted as needed: what the export does for each name that points to a renamed element |

- A relationship statement is a member: `addMember(owner, 'satisfy R by x;')` or a described one.
- An edit throws `SysmlEditError` and changes nothing when the text given does not read, when the
  element is gone or is no definition or usage (for header edits), or when an edit of a header
  would leave the element unreadable (checked by reading the element's text alone).
- Names that point to a renamed or moved element are not changed: the caller edits them
  (`renameInReference`, `setReferences`), as the export does for a rename.

## Fresh text from a description: `writeSysml`, `readSysmlMembers`

A description is a list of members: `element` (a package, or a definition or usage of
`SYSML_WRITTEN_KEYWORDS`, with name, short name, `isAbstract`, direction, type, `isConjugated`,
multiplicity, `specializes`, `redefines`, value, doc and members), `relationship` (`connect`,
`bind`, `allocate`, `flow`, `succession`, `satisfy`, `dependency`, from a source to a target) and
`text` (anything else, as written). The writer uses 4 spaces a level, one element a line, a blank
line between the elements at the top, the members in the order given. `readSysmlMembers` reads a
text back: an element is described only when the writer would write its header the same character
for character, else it stays `text`; notes and the layout's package are left out.

## The layout annotation

`writeSysmlLayout(editor, views)` puts one package at the end of the text, in place of the one
there; `removeSysmlLayout(editor)` takes it out; `readSysmlLayout(document)` reads the views back;
`sysmlLayoutMember(views)` is the package as the last member of a fresh text; `sysmlDrawingText`,
`writeSysmlDrawing` and `readSysmlDrawing` do the same for the whole package, with the metadata the
export adds where a diagram draws more than SysML says (`DiagramView`, `DiagramBox`, `DiagramLine`,
docs/agents/sysml.md, "The export"). An element is named
by its qualified name as a string (names unquoted, joined by `::`), so a renamed element leaves a
row nobody reads, not a broken reference. Each row is the name, x, y, width, height; numbers are
kept to a hundredth. It is plain metadata as SysML 2.0 writes it (8.2.2.27): the usages' bodies
only redefine the definition's features with literal values and sequences of them, which
metadata takes; `view` is a reserved word, hence `viewName`. The pilot implementation of the Release 2026-10 (0.64.0) reads it without
an error or a warning, with its standard library loaded (`deploy/sysml-check`, SysML 10/10).

```
package DiagramLayouts {
    doc /* Where each view draws its elements: qualified name, x, y, width and height. Not part of the model: delete this package to drop the layout. */
    metadata def DiagramLayout {
        attribute viewName : ScalarValues::String;
        attribute boxes : Base::Anything[0..*] ordered nonunique;
    }
    metadata DiagramLayout {
        viewName = "Vehicles";
        boxes = (
            ("Vehicles::Car", 40, 40, 160, 80),
            ("Vehicles::Engine", 260, 40, 160, 80)
        );
    }
}
```

## Gaps

| What | Why |
| --- | --- |
| A layout written and taken out again gives the text back byte for byte, but for a text that ends in a line of spaces or mixes line ends | Taking a member out keeps no more blank lines than were on either side and writes the text's first line end; 308 of the 310 files below come back byte for byte |
| References to a renamed or moved element | Not followed by the editor: the export knows what it renamed and edits each name that resolves to it (`renameInReference`); the names that point to a moved element are not changed yet: one that found it where it was may find nothing where it is now |
| `*/` in a doc | A comment cannot hold it: written `* /` |

## Measured on the Release repository (not committed)

On 2026-12-12, outside the repository, over the 310 `.sysml` files of tag `2026-10`: every file
prints back unedited; 4,484 renames (up to 20 a file) each changed the name's text alone and read;
2,926 members added (up to 10 a file) stayed inside their owner's text and read; of 3,014
removals, 3,002 stayed inside their owner and read and 12 were refused (actions written inside
another action's syntax: `send`, `assign`, `if`, `perform`); 1,355 of 1,455 usages took a new type
and a doc of two lines and read, 100 were refused, nearly all for the type: statements such as
`flow`, `first … then`, `connect`, `bind` and transitions have no place for `: T`, which the check
of the header caught; the layout was written into all 310, read back the same, and left the
model's text as it was.

## The export: `writeSysmlDiagram`, `readSysmlFormat` (`export.ts`)

What `sysmlFormat` writes and reads (SysML 3/10, J142): a diagram without a text of its own fresh
with `writeSysml`, one imported from a text from that text with `SysmlTextEditor`, changed only where
the diagram differs from what the text says, found by comparing each box with its element as the
import reads it. The rules are in docs/agents/sysml.md, "The export".

| What | Tests |
| --- | --- |
| A drawn model: nested members, rows, doc, header lines, dependencies, the package at the end; read back the same | `export.spec.ts` |
| Names in a header and in a dependency: the shortest that finds the box from there, else qualified, else from the top (`$::`) | `export.spec.ts`, `exportProperties.spec.ts` |
| C4's data through SysML v2: kinds, descriptions, technologies, a boundary, plain lines, the level (the format's contract) | `export.spec.ts` |
| An imported text unedited: byte for byte; renamed: the name and the names that point to it; a row of a compartment renamed, added, taken out; type, multiplicity, `abstract`, direction, doc; boxes added, moved, taken out; header lines and dependencies added and taken out; the layout written anew only where boxes moved or a box it names was renamed | `export.spec.ts`, `../../__tests__/exportView.spec.ts` |
| export(import(text)) is the text, on generated texts; import(export(model)) is the model, on generated drawn models | `exportProperties.spec.ts` |

Measured on 2026-12-12 over the Release repository's 310 `.sysml` files of tag `2026-10` (not
committed): 310 of 310 written back byte for byte, read as the format and through a workspace; one
element of a plain name renamed in each of the 295 files that have one: 295 changed that name and
the 210 names that pointed to it alone, and read again.

# Reading into boxes (SysML 2/10)

`readSysmlDiagram(text)` (`import.ts`) reads a text for the import: a `Diagram` in the notation
`sysmlGeneral` of the boxes and lines of the general view, with what it does not draw kept as text
(`SysmlElement.unmapped`, `SysmlSource.unmapped`), the text whole (`Diagram.sysmlSource`), where each
box came from (`SysmlElement.origin`), the places of the layout annotation, and what the rest of its
package says beyond SysML (an id, a C4 kind, a plain line: SysML 3/10). The rules are in
`docs/agents/sysml.md`, "The import". Requirements (SysML 5/10) are read and written by `importRequirements.ts` and `exportRequirements.ts`:
boxes with their subject, constraints and expression, and satisfy, verify, derivation and refinement
as lines (tests: `requirements.spec.ts`; `SysmlTextEditor.setResult` sets the expression at the end of
a body). Cases and sequences (SysML 7/10) by `importCases.ts` and `exportCases.ts`: use cases,
analyses, verifications and occurrences as boxes, actors as boxes in their case, a subject and an
objective, includes and a verification case's verifies as lines, messages as sequences (tests:
`cases.spec.ts`). Tests: `import.spec.ts` (examples, and a property on generated
texts: every element is a box, a row, a doc, a line or kept text on its owner). Over the 310 `.sysml`
files of the Release repository's tag `2026-10` (not committed): all read and imported, 7,613 boxes,
732 lines, 6,017 members kept as text.

# Behaviour (SysML 6/10)

The import and the export of actions and states (`importBehaviour.ts`, `exportBehaviour.ts`); the
rules are in docs/agents/sysml.md, "Behaviour".

| What | Tests |
| --- | --- |
| An action def's parameters, actions and control nodes, its start and done; successions `first … then …`, `then …` and in a header; a state def's states, entry, do and exit, its start and transitions; send, accept, perform, decisions with guards, merges; what is kept as text | `behaviourDiagram.spec.ts` |
| An imported text written back unedited, byte for byte; a transition and a succession added, one taken out, a guard edited in place; a state added with its entry, states renamed in transitions; parameters edited in place; a drawn action flow and state machine fresh | `behaviourDiagram.spec.ts` |
| Generated action flows and state machines, written and read again, are the same model; written again from their own text, the same text | `behaviourDiagram.spec.ts` |
# The interconnection view (SysML 4/10)

`importInterconnection.ts` reads connection, interface and flow definitions as boxes and the
statements `connect`, `interface`, `bind`, `flow` and `succession flow` as lines between the boxes of
their ends' feature chains, the chains kept as written; `exportInterconnection.ts` writes them, a
drawn line in its context, an imported statement as it was while its line is the same. The rules
are in `docs/agents/sysml.md`, "The interconnection view". Tests: `interconnection.spec.ts`
(examples: two levels of nesting, a chain into a part's type, every form, what stays text, edits),
and the properties of `exportProperties.spec.ts` with these statements in the generated texts and
lines in the generated models.

# Allocations and views (SysML 8/10)

The import and the export of allocations (`importAllocation.ts`, `exportAllocation.ts`) and of
SysML's views (`importViews.ts`, `exportViews.ts`); the rules are in docs/agents/sysml.md,
"Allocations and views".

| What | Tests |
| --- | --- |
| An allocation as a line, named and typed; an allocation def between the types of its ends; nested allocations, a chain past a box, what stays text | `allocationDiagram.spec.ts` |
| An imported text unedited, byte for byte; an allocation added in the box around both ends, one taken out, one changed written anew in its place, those nested in one taken out written anew; drawn allocations fresh, read back the same (and a property on generated ones) | `allocationDiagram.spec.ts` |
| A view of a box with the boxes it exposes (`::*`, `::**`, a name), its filters, viewpoints, rendering, type and the rest kept; a view def; the notation by rendering or standard view def | `../../__tests__/views.spec.ts` |
| A view written back unedited; a box added exposed after the other exposes, one taken off, an expose of many written as those that stay; a view renamed, its rendering written anew; a drawn view fresh, read back with its places | `../../__tests__/views.spec.ts` |
