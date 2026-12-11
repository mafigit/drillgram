# What the SysML v2 parser reads

The parser in this folder reads the textual notation of SysML v2, based on OMG SysML 2.0, and the
parts of KerML that SysML uses. It was written from the spec's grammar (SysML 2.0 clause 8.2,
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
| The typed API: elements, owners, members, spans, name spans, references with roles and spans | `names.spec.ts` |
| Errors: line and column from 1, what was expected and what was found, where an unclosed body opens; nothing thrown but `SysmlSyntaxError`, also on any text and on generated texts cut anywhere | `parser.spec.ts`, `lexer.spec.ts`, `expressions.spec.ts` |
| Speed: a generated file of 10,000 lines, read with every name resolved, under a second (about 0.17 s on a laptop) | `speed.spec.ts` |

## Gaps

| What | Why |
| --- | --- |
| KerML's own textual notation (`type`, `classifier`, `class`, `struct`, `assoc`, `datatype`, `behavior`, `function`, `predicate`, `interaction`, `metaclass`, `feature`, `step`, `expr`, `bool`, `inv`, KerML's `connector`, `binding`, `succession` and `flow`, `namespace`, `multiplicity` members, the standalone relationships `specialization`, `subclassifier`, `typing`, `subset`, `redefinition`, `conjugation`, `disjoining`, `featuring`, `inverting`; `.kerml` files) | Not SysML text: SysML uses KerML's names, comments, imports, multiplicities and expressions, which are read. A `.kerml` file, KerML's own library say, is refused where it uses that notation. Its words (`type`, `feature` …) are names in SysML. |
| Error recovery | The first error stops the read: an import with an error imports nothing (#93), so a partial tree would not be used. |
| Strict order of modifiers, and members only where the grammar allows them | Read leniently on purpose: nothing is refused for SysML's rules (#91). `in abstract part` reads like `abstract in part`, a `subject` in a package reads. Hints about such things are for SysML 9/10. |
| Visibility in name resolution | In one file, a private member is found from outside its namespace too. |
| Names after a `.` inside an expression (`b` and `c` of `a.b.c`) | Only the first name is a reference of the element; the others are features of what comes before them and need the types the standard library gives. They are in the tree. |
| The standard library | Not bundled (#93): its names stay references as written; hints about them come in SysML 9/10. Inheritance that only the library gives (every part is a `Parts::Part`) is not followed. |
| Directions of conjugated ports | `~P` is marked `conjugated` on the reference; what that turns around is for the model. |

## Measured on the Release repository (not committed)

On 2026-12-11, outside the repository, over the `.sysml` files of the Release repository's tag
`2026-10` (examples, training and the SysML library): 310 files, 310 read, 310 printed back
byte for byte, in about 0.2 s together. Its 94 `.kerml` files are KerML text (see Gaps).
