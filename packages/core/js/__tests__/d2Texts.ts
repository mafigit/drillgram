// D2 texts for the differential of the core's reader of D2 (#119; importsD2.spec.ts): what the
// reference's own tests read and write, as `pnpm corpus:record` wrote it down, what the web app's
// tests and the journeys paste, and four kinds of seeded ones: files as people write them, files
// with everything the language has in odd places, sequence diagrams, and files as Drillgram's own
// export writes them (vars with the C4 level, comments that carry UML), whole and spoiled.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { CORPUS } from './corpus'
import { pick, seeded, writtenIn } from './mermaidTexts'

export { pick, seeded }

type Random = () => number
const chance = (random: Random, of: number) => random() < of
const some = <T>(random: Random, most: number, make: () => T): T[] => Array.from({ length: Math.floor(random() * (most + 1)) }, make)

/** Every text of D2 the tests and the journeys read, each once. */
export function recordedD2(): string[] {
  const read = (folder: string) => readdirSync(join(CORPUS, folder)).sort().map((name) => JSON.parse(readFileSync(join(CORPUS, folder, name), 'utf8')) as unknown)
  return [
    ...new Set([
      ...(read('d2') as string[][]).flat(),
      ...(read('imports') as [string, string][][]).flat().filter(([format]) => format === 'd2').map(([, text]) => text),
      ...writtenIn(/^\s*[\w".-]+\s*(?:->|<->|--|: \{)|shape\s*:|c4-level/m).filter((text) => !/@start|<\?xml|<svg|^\s*(?:sequenceDiagram|stateDiagram|classDiagram|flowchart|graph|C4\w+)\b/m.test(text)),
    ]),
  ]
}

const KEYS = ['a', 'b', 'c', 'web', 'db', 'Order', 'order', 'x_y', 'my node', 'shop', 'pay', 'api'] as const
const ODD_KEYS = ['"a.b"', "'c'", '"Shape"', '"*"', '"_"', '""', "' '", 'über', 'ÜBER', 'İ', 'ſ', 'S', '日本', '😀', 'a\\.b', 'a\\-\\>b', '1st', '2', 'toString', '__proto__', 'constructor', 'a-b', 'x#y', "it's", '"say \\"hi\\""', '"a\\nb"', '"a\\qb"', 'layout', 'vars', 'layers', 'a\tb', 'a\u{a0}b', '(x', 'a)', '$x', 'a<b', 'a>b', 'near', '\\', '"new\\\\"', 'σς', 'ΣΑΣ', 'ß', 'ẞ', 'K', 'k'] as const
const WORDS = ['Shop', 'Orders DB', 'Places an order', 'über', '日本語', '"quoted: {x}"', "'single ${x}'", '"two\\nlines"', 'two\\nlines', '"a\\n\\nb"', 'a \\{ b', '"[Container: Go]"', '""', '" "', "''", 'yes # why', 'x#y', 'https://example.org', '100%', 'a: b', '😀 grin', '"\\"q\\""', '"tab\\tx"', "it's", '1', '0', 'true', 'false', 'Null', 'NULL', '\\null', '"null"', '${x}', '${nope}', '${pot}', 'a ${x} b', '"${ x }"', '\\${x}', '"\\${x}"', '${pot.lid}', '${x', '$x', '${}', '${x}${x}', '${list}', '|md # Head |', '|md\n  # Head\n  some *text*\n|', '|md\n\n  one **two** `three` [four](x)\n    - five\n|', '||md a | b ||', '|`md a | b `|', '|go\n  func main() {}\n|', '|| x ||', '|tex \\frac{a}{b} |', '|\n x ${x} \\${x} ${nope}\n|', '|markdown\n ## _Head_ ##\n rest\n|', '|', '[a; b]', '[1, 2]', '["a"; \'b\'; ${x}]', '[', '@people', '@a/b.d2', '...@x', 'suspend', 'unsuspend', 'Suspend'] as const
const TAME = ['Shop', 'Orders DB', 'Places an order', 'über', '日本語', '"quoted"', '"two\\nlines"', 'Pays', 'HTTPS', '|md\n  # Head\n  some *text*\n|', '|go func main() |', "it's", '"[Container: Go]"', '${x}'] as const
const COLOURS = ['red', '"#ff0000"', '"#f9f"', 'lightblue', 'honeydew', 'white', 'transparent', 'none', '"#ff000080"', '"#0f08"', 'B4', 'N7', 'AA2', '#fff', 'grey', 'Orange', 'constructor', '"rgb(255, 0, 0)"', '"hsl(1,2%,3%)"', '"linear-gradient(#f69d3c, #3f87a6)"', '""', 'yellow', 'teal', 'purple', '"#1e90ff"', '"#e2e8f0"'] as const
const SHAPES = ['rectangle', 'square', 'page', 'parallelogram', 'document', 'cylinder', 'queue', 'package', 'step', 'callout', 'stored_data', 'stored-data', 'person', 'c4-person', 'diamond', 'oval', 'circle', 'hexagon', 'cloud', 'text', 'code', 'class', 'sql_table', 'sql-table', 'image', 'sequence_diagram', 'sequence-diagram', 'hierarchy', ' Oval ', 'CIRCLE', 'nope', '"text"', 'constructor'] as const
const TAME_SHAPES = ['rectangle', 'square', 'page', 'document', 'cylinder', 'queue', 'package', 'step', 'callout', 'stored_data', 'person', 'c4-person', 'diamond', 'oval', 'circle', 'hexagon', 'cloud', 'text', 'code'] as const
const SETTINGS = [
  'icon: https://icons.example/x.svg', 'icon.near: top-left', 'icon.shape: x', 'tooltip: More', 'tooltip.near: x', 'link: https://example.org', 'near: top-center', 'near: Top-Left', 'near: a', 'top: 10', 'left: 20', 'width: 100', 'height: 50', 'label.near: outside-top-left', 'direction: right', 'direction: " down "', 'layout: grid', 'layout: sequence', 'layout: Cycle', 'layout: x', 'layout.gap: 3', 'layout: hierarchical',
  'grid-rows: 2', 'grid-columns: 3', 'grid-gap: 0', 'vertical-gap: 1', 'horizontal-gap: 1', 'elk-layer-constraint: first', 'annotation: note', 'annotation.x: y', 'constraint: primary_key', 'constraint: [primary_key; unique]', 'constraint: [unique; foreign_key; unique; nope]', 'constraint: NOT NULL', 'constraint: constructor', 'class: hot', 'class: [hot; cold]', 'class: Hot', 'class: " cold "', 'class: nope', 'class: ${x}',
  'style.animated: true', 'style.animated: false', 'style.3d: true', 'style.3d: 0', 'style.multiple: true', 'style.multiple: " False "', 'style.opacity: 0.4', 'style.bold: true', 'style.italic: false', 'style.font-size: 20', 'style.border-radius: 8', 'style.shadow: true', 'style.double-border: true', 'style.stroke-width: 3', 'style: {bold: true; font-color: red}', 'style: ${look}', 'style: null', 'style.fill: null', 'style: {fill: null; stroke: red}', 'label: null', 'label: ""', 'label: A label', 'label: |md # H |', 'label: {near: top-left}', 'Style.Fill: Red', 'style.nope: 1', 'style.fill-pattern: dots',
  'source-arrowhead: 1', 'target-arrowhead: {shape: diamond; style.filled: true}', 'target-arrowhead.shape: arrow', 'source-arrowhead.label: x', 'shape: null', 'style.fill.x: 2', 'icon: null', 'style: @look', 'style', 'shape', 'width: suspend', 'style: {a -> b}', 'style: {...${look}}', 'style: {&x: y; bold: true}', 'grid-map: |md\n a a b\n _ "c d" b\n|', 'grid-map: |md a.x near |', "grid-map: |md 'it''s' \"q\\\"r\" \"\" |", 'layout: grid {map: |md x y |}', 'grid-map: a b',
] as const
const GLOBS = ['*', '**', '***', 'a*', '*b*', '*.*', 'a.*', '**.b', '*.**', 'A*B', '*_*', '"*"', '*\u{fc}*', '_.*', '*.a', '**.**', '* *'] as const
const FILTERS = ['&shape: circle', '&shape: [circle; person]', '!&shape: person', '&leaf: true', '&leaf: false', '&level: 0', '&level: 1', '&connected: true', '&connected', '&label: a', '&label: Shop', '!&label: [a; b]', '&style.fill: red', '&class: hot', '&a: a', '!&b: b', '&a.b: x', '&"shape": a', '&src: a', '&dst: a.b', '&src.shape: circle', '&dst.leaf: true', '&src.label: a', '&link: null', '&link: suspend', '&link: @x', '&nope: ${x}', '&label: |md a |', '&x: ${nope}', '&: x', '&_.a: b', '&a.shape: b', '&src: _', '&level', '&animated: true'] as const
const CLASSES = ['hot: {style.fill: red}', 'cold: {style: {fill: lightblue; stroke: blue}}', 'hot.style.fill: orange', 'cold: {shape: circle}', 'Hot: {label: From a class; icon: x}', 'cold.shape: oval', 'hot: Label', 'cold: ${look}', 'hot: null', 'hot: {class: cold}', 'cold: {a: b; a -> b}', 'hot.style: {bold: true; stroke-dash: 3}', 'hot', 'cold: {target-arrowhead: 1; style.stroke: green}', 'x.y', 'hot: suspend'] as const
const VARS = ['x: 1', 'x: Shop', 'x: ${y}', 'y: two words', 'pot: {lid: gold; body: {clay: red}}', 'pot.lid: silver', 'look: {fill: red; bold: true}', 'look: {fill: ${x}}', 'list: [a; b]', 'd2-config: {layout-engine: elk}', 'd2-legend: {a; b}', 'd2-config.sketch: true', 'x: |md block |', 'x: null', 'pot: {...${look}}', 'a -> b', '"x": 3', 'X: up', 'colors: {main: "#ff0000"}', 'pot: ${look}', 'x: @y'] as const

interface Pen {
  random: Random
  odd: (of?: number) => boolean
  key: () => string
  word: () => string
  depth: number
}

function penOf(random: Random, wild: boolean): Pen {
  const few = [...some(random, 4, () => pick(random, wild && chance(random, 0.3) ? ODD_KEYS : KEYS)), 'a', 'b']
  const odd = (of = 0.1) => wild && chance(random, of)
  return {
    random,
    odd,
    key: () => (chance(random, 0.85) ? pick(random, few) : pick(random, odd(0.4) ? ODD_KEYS : KEYS)),
    word: () => (odd(0.35) ? pick(random, WORDS) : pick(random, TAME)),
    depth: 0,
  }
}

const separator = (pen: Pen) => (pen.odd(0.2) ? pick(pen.random, ['; ', ';', '\n\n', '\r\n', ' # why\n', ';;\n', '\n"""\nnot read { \n"""\n', '\n# a note\n', '  \n']) : '\n')

/** A block of statements, its lines indented, or in one line. */
function block(pen: Pen, lines: string[]): string {
  const { random } = pen
  if (lines.length === 0) return pick(random, ['{}', '{ }', '{\n}'])
  if (chance(random, 0.25) && lines.every((line) => !line.includes('\n') && !line.includes('#'))) return `{${lines.join('; ')}}`
  const indented = lines.map((line) => `  ${line.replace(/\n(?=.)/g, '\n  ')}`)
  return `{\n${indented.map((line) => line + separator(pen).replace(/\n+$/, '\n')).join('')}}`
}

const path = (pen: Pen): string => {
  const { random } = pen
  const keys = [pen.key(), ...(chance(random, 0.25) ? some(random, 2, pen.key) : [])]
  if (pen.odd(0.06)) keys.unshift('_')
  if (pen.odd(0.03)) keys.push(pick(random, ['_', 'style', 'near', 'shape', 'label', '']))
  return keys.join(pen.odd(0.05) ? ' . ' : '.')
}

const setting = (pen: Pen): string => {
  const { random } = pen
  const kind = random()
  if (kind < 0.3) return `shape: ${pick(random, pen.odd(0.4) ? SHAPES : TAME_SHAPES)}`
  if (kind < 0.42) return `style.fill: ${pick(random, COLOURS)}`
  if (kind < 0.5) return `style: {${pick(random, ['fill', 'stroke'])}: ${pick(random, COLOURS)}; stroke-dash: ${pick(random, ['2', '3', '0', '5', '"3"'])}}`
  if (kind < 0.56) return `label: ${pen.word()}`
  if (pen.odd(0.5)) return pick(random, SETTINGS)
  return pick(random, SETTINGS.slice(0, 5).concat(SETTINGS.slice(8, 14) as never))
}

const edgeSetting = (pen: Pen): string => {
  const { random } = pen
  const kind = random()
  if (kind < 0.35) return `style.stroke: ${pick(random, COLOURS)}`
  if (kind < 0.55) return `style.stroke-dash: ${pick(random, ['2', '3', '0', '5', '-1', '1.5', 'x', '""', '0x2', '1e1', 'Infinity', '${x}'])}`
  if (kind < 0.65) return pick(random, ['style.animated: true', 'style.opacity: 0.4', 'style.bold: true', 'label: over', 'class: hot', 'icon: x'])
  if (kind < 0.8) return pick(random, ['source-arrowhead: 1', 'target-arrowhead: {shape: diamond; style.filled: true}', 'target-arrowhead.shape: cf-many', 'source-arrowhead: {shape: circle; label: 1}'])
  return pen.odd(0.5) ? pick(random, SETTINGS) : 'link: https://example.org'
}

const arrow = (pen: Pen): string => pick(pen.random, pen.odd(0.2) ? ['<-', '<->', '--', '--->', '<--', '---', '<--->', '-', '<', '->>'] : ['->', '->', '->', '<-', '<->', '--'])

const settled = (pen: Pen, make: () => string): string => {
  const lines = some(pen.random, 3, make)
  return lines.length > 0 ? ` ${block(pen, lines)}` : ''
}

function edge(pen: Pen): string {
  const { random } = pen
  const end = () => {
    if (pen.odd(0.08)) return `(${pen.key()} ${arrow(pen)} ${pen.key()})[${pick(random, ['0', '1', '*', '007', ''])}]`
    if (pen.odd(0.1)) return pick(random, GLOBS)
    return path(pen)
  }
  const chain = [end(), ...Array.from({ length: chance(random, 0.2) ? 2 : 1 }, () => `${arrow(pen)} ${end()}`)].join(pen.odd(0.1) ? '' : ' ')
  const label = chance(random, 0.5) ? `: ${pen.word()}` : ''
  const map = chance(random, 0.3) ? settled(pen, () => edgeSetting(pen)) : ''
  return `${chain}${label || (map && chance(random, 0.7) ? ':' : '')}${map}`
}

function reference(pen: Pen): string {
  const { random } = pen
  const end = () => (pen.odd(0.25) ? pick(random, GLOBS) : pen.odd(0.08) ? `(${pen.key()} -> ${pen.key()})[0]` : path(pen))
  const said = `${pen.odd(0.15) ? `${pick(random, [pen.key(), '*', '**', '_'])}.` : ''}(${end()} ${arrow(pen)} ${end()})[${pick(random, pen.odd(0.4) ? ['1', '*', '2', ' 0 ', '1000000000000000000000000', 'x', ''] : ['0', '0', '*'])}]`
  const kind = random()
  if (kind < 0.35) return `${said}.${edgeSetting(pen)}`
  if (kind < 0.5) return `${said}: ${pick(random, ['null', 'suspend', 'unsuspend', 'null'])}${pen.odd(0.2) ? ` {${pick(random, FILTERS)}}` : ''}`
  if (kind < 0.65) return `${said}: ${pen.word()}`
  const filter = pen.odd(0.4) ? [pick(random, FILTERS)] : []
  return `${said}: ${block(pen, [...filter, ...some(random, 3, () => edgeSetting(pen))])}`
}

function glob(pen: Pen): string {
  const { random } = pen
  const said = pick(random, GLOBS)
  const kind = random()
  if (kind < 0.35) return `${said}.${setting(pen)}`
  if (kind < 0.45) return `${said}: ${pick(random, ['suspend', 'unsuspend', 'null', 'A label'])}${chance(random, 0.6) ? ` {${pick(random, FILTERS)}}` : ''}`
  if (kind < 0.55) return `${said} ${arrow(pen)} ${pick(random, [...GLOBS, 'a', 'b'])}${chance(random, 0.3) ? ': all' : ''}`
  return `${said}: ${block(pen, [...some(random, 2, () => pick(random, FILTERS)), ...some(random, 3, () => (chance(random, 0.85) ? setting(pen) : statement(pen)))])}`
}

const table = (pen: Pen): string =>
  `${path(pen)}: ${block(pen, ['shape: sql_table', ...some(pen.random, 4, () => `${pen.key()}: ${pick(pen.random, ['int', 'uuid', 'varchar(20)', '""', 'timestamp with time zone'])}${chance(pen.random, 0.4) ? ` {constraint: ${pick(pen.random, ['primary_key', 'foreign_key', 'unique', '[primary_key; foreign_key]', '[unique; unique]', '"primary-key"', 'NOT NULL'])}}` : ''}`)])}`

const classShape = (pen: Pen): string =>
  `${path(pen)}: ${block(pen, ['shape: class', ...some(pen.random, 5, () => `${pick(pen.random, ['+total', '-items', '"#secret"', '\\#hidden', 'name', '"+add(item Item)"', 'scale(factor float, n int)', 'close()', '"get(id: string, x y z)"', '"name [0..1] = 1"', '~pack', '"weird(((" ', '"a(b)c(d)"', '"  "', '")("', '"+x {readOnly}"'])}${chance(pen.random, 0.7) ? `: ${pick(pen.random, ['int', 'string', '"[]Item"', 'bool', '(a, b int)', '""', 'x[]'])}` : ''}`)])}`

function box(pen: Pen): string {
  const { random } = pen
  const kind = random()
  if (kind < 0.25) return path(pen)
  if (kind < 0.5) return `${path(pen)}: ${pen.word()}`
  if (kind < 0.6) return `${path(pen)}.${setting(pen)}`
  if (pen.odd(0.06)) return `${path(pen)}: ${pick(random, ['null', 'suspend', 'unsuspend'])}${chance(random, 0.2) ? ' {shape: circle}' : ''}`
  pen.depth++
  const inside = pen.depth > 3 ? [setting(pen)] : some(random, 4, () => (chance(random, 0.45) ? setting(pen) : statement(pen)))
  pen.depth--
  return `${path(pen)}${chance(random, 0.6) ? `: ${pen.word()}` : pick(random, [':', ''])} ${block(pen, inside)}`
}

const ODD = ['...${pot}', '...${look}', '...${nope}', '...@people', '... ${pot}', '...x', '}', '{', '"open', 'a: |md open', 'a: [1; 2', '"""', 'a.', '.a', 'a..b', ': x', '(a -> b', '(a -> b)', '(a -> b)[', '(a -> b)[0', '(a b)[0]', '(a -> )[0]', '(-> b)[0]', '(a -> b)[0].', '(a -> b)[0].x: 1', '((a -> b)[0] -> c)[0].style.opacity: 0.4', '(a -> b)[0] -> c', 'c -> (a -> b)[*]', 'c <- (a -> b)[0]: x', '((a -> b)[0] -> c)[0]: suspend', '((a -> b)[0] -> c)[0]: null', '((a -> b)[0] -> c)[1]: x', '((a -> b)[0] -> c)[*]: {style.bold: true}', '(((a -> b)[0] -> c)[0] -> d)[0]', '(a -> b)[0] -> (b -> a)[0]', '(a -> b)[0] -> (a -> b)[0]', 'x.(a -> b)[0] -> c', '&shape: circle', '!&a', 'a -> ', 'a: x y: z', 'a: "x" y', 'a {b} c', 'a: {b} {c}', '"a" b', 'a: }', '_: x', '_.a: b', 'a: ...${pot}', 'layers: {one: {a; b}; two: {c}}', 'layers.one: {a}', 'scenarios: {s: {a.style.fill: red}}', 'steps: {1: {a}; 2: {b}; a -> b}', 'steps', 'classes', 'classes: null', 'vars: null', 'a: ${pot} {c}', 'a: ${pot}', 'a -> b: ${look}', 'a -> b: ${pot}', 'a -> b: {c}', 'a -> b: {&shape: x; ...${look}}', '(a -> b)[0]: {c: d}', 'a.shape -> b', 'a -> b.style', '(a -> b)[0]', 'a:', 'a: ;b', 'a: 😀{', 'a: "x" 😀😀😀😀😀😀😀', 'a: "x" \u{1}\u{7f}\u{2028}', 'near.a', 'a.near.b: c', 'layout.map: |md p q |', 'a <-> b <- c -- d', 'a -> *', '** -> b', '* -> *', 'b.** -> a', '*.a -> a.*: x {style.stroke: red}', 'a -> b: suspend', '(* -> *)[*].style.stroke: red', '(* -> *)[0].label: first', '*.(a -> b)[0].style.opacity: 1', '(a* -> **)[*]: {&src.shape: circle; style.stroke: green}', '((* -> b)[0] -> c)[0]: x', '(* -> b)[0] -> c', 'grid-map: |md a b |', 'vars.x: 3', 'vars.pot.lid: tin', 'Vars: {x: 9}', '"vars": {x: 9}'] as const

function statement(pen: Pen): string {
  const { random } = pen
  if (pen.odd(0.07)) return pick(random, ODD)
  const kind = random()
  if (kind < 0.42) return box(pen)
  if (kind < 0.76) return edge(pen)
  if (kind < 0.8) return table(pen)
  if (kind < 0.83) return classShape(pen)
  if (kind < 0.89) return reference(pen)
  if (kind < 0.95) return pen.odd(0.6) ? glob(pen) : `${pick(random, ['*', '**'])}.style.fill: ${pick(random, COLOURS)}`
  return `classes: ${block(pen, some(random, 3, () => pick(random, CLASSES)))}`
}

/** What a file has before its boxes: vars, classes, a direction, a title. */
const top = (pen: Pen): string[] => {
  const { random } = pen
  return [
    ...(pen.odd(0.08) ? [`\u{feff}`] : []),
    ...(chance(random, 0.75) ? [`vars: ${block(pen, ['x: 1', ...(pen.odd(0.8) ? some(random, 4, () => pick(random, VARS)) : ['pot: {lid: gold}'])])}`] : []),
    ...(chance(random, 0.3) ? [`classes: ${block(pen, some(random, 3, () => pick(random, CLASSES.slice(0, 5))))}`] : []),
    ...(chance(random, 0.25) ? [pick(random, ['direction: right', 'direction: down', 'title: The shop {near: top-center; shape: text}', 'title: |md # The shop | {near: top-center}', 'layout: grid', 'grid-rows: 2'])] : []),
  ]
}

function sequence(pen: Pen): string {
  const { random } = pen
  const actors = ['a', 'b', 'c', ...(pen.odd(0.3) ? [pick(random, ODD_KEYS)] : [])]
  const actor = () => (pen.odd(0.05) ? path(pen) : pick(random, actors))
  const LABELS = ['alt [paid]', 'opt', 'Loop [each item]', 'par', 'break x', 'critical: x', 'ref Pay', 'alternative', 'One group', '"alt\\n[two lines]"', '[else]', '""', 'ALT', 'loop []', '"[a] b"']
  let made = 0
  const line = (depth: number): string => {
    const kind = random()
    const span = () => (chance(random, 0.2) ? `${actor()}.${pick(random, ['s', 't', '"1"'])}` : actor())
    if (kind < 0.55 || depth > 3) {
      const dash = chance(random, 0.2) ? ` {style.stroke-dash: ${pick(random, ['3', '0', 'x'])}}` : ''
      const said = chance(random, 0.85) ? `: ${pick(random, [...TAME, '"«create» Order"', '"«destroy»"', '«create»x', '""'])}` : dash && ':'
      return `${span()} ${arrow(pen)} ${span()}${said}${dash}`
    }
    if (kind < 0.68) return `${actor()}.${pick(random, ['note', '"Note: x"', 'ref', 'r2'])}${chance(random, 0.7) ? `: ${pick(random, ['ref Pay the bill', 'REF x', 'ref', 'A note', '"ref\\nTwo lines"', 'reference'])}` : ''}${pen.odd(0.2) ? ' {shape: page; style.fill: red}' : ''}`
    if (kind < 0.76) return `${actor()}${chance(random, 0.5) ? `: ${pen.word()}` : ''}${chance(random, 0.3) ? ` {shape: ${pick(random, TAME_SHAPES)}}` : ''}`
    if (kind < 0.8 && pen.odd(0.5)) return statement(pen)
    const inside = [...some(random, 2, () => line(depth + 1)), ...some(random, 3, () => line(depth + 1))]
    return `${pick(random, ['g', 'group', 'f', 'm1', '"m2"'])}${chance(random, 0.7) ? ++made : ''}: ${pick(random, LABELS)} ${block(pen, inside)}`
  }
  const lines = [...some(random, 3, actor), ...Array.from({ length: 1 + Math.floor(random() * 7) }, () => line(0))]
  const says = pick(random, ['shape: sequence_diagram', 'shape: sequence_diagram', 'shape: sequence-diagram', 'layout: sequence', 'shape: Sequence_Diagram'])
  if (chance(random, 0.55)) return [...(chance(random, 0.2) ? top(pen) : []), says, ...lines].join('\n')
  const whole = `${pick(random, ['s', 'Checkout flow', '"seq"'])}: ${pick(random, ['', 'How to pay', '"two\\nlines"'])} ${block(pen, [says, ...lines])}`
  return [...(chance(random, 0.2) ? top(pen) : []), whole, ...(chance(random, 0.4) ? some(random, 3, () => statement(pen)) : [])].join('\n')
}

const UML = ['Class', 'Interface', 'Enumeration', 'Actor', 'UseCase', 'Component', 'Port', 'Property', 'InstanceSpecification', 'Constraint', 'Node', 'Artifact', 'Package', 'State', 'Pseudostate', 'Action', 'Stereotype', 'Nope', 'constructor'] as const
const LINES = ['Association', 'Generalization', 'Realization', 'Dependency', 'Transition', 'Include', 'Extend', 'ControlFlow', 'ObjectFlow', 'Connector', 'Link', 'PackageImport', 'Deployment', 'Nope'] as const
const PARTS = ['{"stereotypes":["Entity","x\\ny"]}', '{"type":"Engine","multiplicity":"2"}', '{"classifier":"Order","slots":[{"feature":"total","value":"42"},{"feature":"x"}]}', '{"specification":"a > b\\nc"}', '{"kind":"initial"}', '{}', '{"isAbstract":true,"attributes":[{"name":"x"}]}', '{"provided":["Pay"],"required":["Ship"]}', '{"literals":"ab"}', '{"literals":3}', '[1]', '{bad', '{"nope":1}', '{"metaclass":"Interface"}'] as const
const LINE_PARTS = ['{"guard":"ok"}', '{"technology":null}', '{"source":{"navigable":false},"target":{"multiplicity":"1"}}', '{"kind":"assembly"}', '{"kind":"delegation"}', '{"interrupting":true,"guard":"stop"}', '{"association":"pays"}', '{"visibility":"private"}', '{"metaclass":"Nope"}', '{"metaclass":"Include"}', '[]', '{', '{"stereotypes":["x"]}'] as const

/** What a label says over the name for some of them, as the export writes it. */
const KEYWORD = new Map<string, string>([['Component', '«component»'], ['Artifact', '«artifact»'], ['Interface', '«interface»'], ['Stereotype', '«stereotype»']])
/** Of the parts and the metaclasses, those the export writes. */
const isOurs = (said: string) => !/^\[|^\{$|bad|nope|Nope|constructor|"literals"|"metaclass"|Pseudostate/.test(said)

/** A file as Drillgram's export writes one, now and then with a line it would not write. */
function own(pen: Pen): string {
  const { random } = pen
  const q = JSON.stringify
  const lines: string[] = ['vars: {', `  c4-level: ${pen.odd(0.03) ? 'nope' : pick(random, ['context', 'container', 'component', 'code'])}`]
  if (chance(random, 0.4)) lines.push(`  notation: ${pen.odd(0.1) ? 'nope' : pick(random, ['umlClass', 'umlUseCase', 'umlState', 'c4', 'umlActivity', 'umlCommunication', 'umlComponent'])}`)
  lines.push('}')
  if (chance(random, 0.3)) lines.push(`diagram-title: ${q(pick(random, ['The shop', '', 'a "b"\n c']))}${chance(random, 0.7) ? ' {\n  near: top-center\n  shape: text\n}' : ''}`)
  if (chance(random, 0.2)) lines.push('direction: right')
  if (pen.odd(0.06)) lines.push(pick(random, ['# a comment', '', 'x', 'style.fill: "red"', 'shape: circle', '}', 'diagram-title: "again"', '"open', 'vars: {', '  notation: c4', '}', '# UML interaction {"fragments":[]}', '# UML interaction {', 'layout: x']))
  const ids: string[] = []
  const paths = new Map<string, string>()
  const name = () => pick(random, ['Shop', 'Orders DB', 'über', 'a "b"', 'back\\slash', 'Tab\tx', '😀', '«x»', 'x : Engine [2]', '[x]'])
  const kindRow = () => pick(random, ['[Person]', '[External Person]', '[Software System]', '[Container: Go, Gin]', '[External Container]', '[Component: ]', '[Code]', '[Deployment Node: Docker] x4', '[Infrastructure Node]', '[Deployment Node] x1..2', ...(pen.odd(0.1) ? ['[Nope]', '[Person] x3', '[Container', '[Container: a]b]'] : [])])
  const element = (indent: string, within: string): void => {
    const id = pen.odd(0.02) ? 'not-an-id' : `${pick(random, ['shop', 'db', 'x_', 'Order'])}${ids.length}`
    ids.push(id)
    paths.set(id, within)
    const ours = (from: readonly string[]) => (pen.odd(0.3) ? from : from.filter(isOurs))
    const metaclass = pick(random, ours(UML)) as (typeof UML)[number]
    const isClass = chance(random, 0.25)
    const says = chance(random, isClass ? 0.2 : 0.4)
    const comments = [
      ...(says ? [`# UML ${metaclass}`] : []),
      ...(pen.odd(0.1) || ((says || isClass) && chance(random, 0.3)) ? [`# UML ${pick(random, ours(PARTS))}`] : []),
      ...(pen.odd(0.1) ? [pick(random, ['# UML note', `# UML note on ${pick(random, ids)}`, `# UML port of ${pick(random, ids)}`, '# UML note on x-y', '# SysML PartUsage', '# SysML Nope', '#UML Class', '# UML'])] : []),
    ]
    const keywords = pick(random, ['«interface»', '«enumeration»', '«Entity»', '«component» «Entity»', '«useCase»', '«part»', '«»'])
    const rows = isClass
      ? [...(chance(random, 0.4) ? [keywords] : []), name(), ...(chance(random, 0.2) ? ['{abstract}'] : []), ...(chance(random, 0.2) ? [kindRow()] : []), ...(pen.odd(0.03) ? ['more'] : [])]
      : [
          ...(says && KEYWORD.get(metaclass) && chance(random, 0.8) ? [KEYWORD.get(metaclass)] : pen.odd(0.1) ? [pick(random, [keywords, '«entity»', '«part»'])] : []),
          `${name()}${says && chance(random, 0.3) ? pick(random, [' : Order', ' : Engine [2]']) : ''}`,
          ...(pen.odd(0.1) ? [pick(random, ['total = 42', '', '{a > b', 'c}'])] : says && comments.join('').includes('slots') ? ['total = 42', 'x'] : []),
          ...(chance(random, 0.4) ? [kindRow()] : []), ...(chance(random, 0.25) ? ['', 'What it is', ...(chance(random, 0.3) ? ['and more'] : [])] : []),
        ]
    const type = () => q(pick(random, ['int', 'string', '', 'Order[]']))
    const inside = isClass
      ? [
          'shape: class',
          ...(chance(random, 0.3) ? [`tooltip: ${q('What it is')}`] : []),
          ...some(random, 4, () => pick(random, [`"+total [0..1] = 0 {readOnly}": ${type()}`, `"-id": ${type()}`, '"RED"', `"+add(x: int) {static}": ${type()}`, '"close()"', `"get() {query, abstract}": ${type()}`, `"~x {odd}": ${type()}`, ...(pen.odd(0.1) ? ['"x" "y"', '"x": y', '"a\\nb": "c"', 'x: "y"', '"": ""', '"(": "x"'] : [])])),
        ]
      : [
          ...(chance(random, 0.5) ? [`shape: ${pick(random, ['cylinder', 'oval', 'c4-person', 'package', 'stored_data', 'sql_table', 'text', 'nope'])}`] : []),
          ...(chance(random, 0.15) ? some(random, 3, () => `"id": ${type()}${chance(random, 0.4) ? ` {constraint: ${pick(random, ['primary_key', 'foreign_key', 'unique', 'nope'])}}` : ''}`) : []),
        ]
    const style = pick(random, ['style: {fill: "#ffffff"; stroke: "#666666"; font-color: "#222222"}', 'style.fill: "#ffffff"', 'near: top-left', ...(pen.odd(0.04) ? ['icon: x', 'x: {', 'style.bold'] : [])])
    lines.push(`${indent}${q(id)}: ${q(rows.join('\n'))} {`, ...[...inside, ...comments, style].map((line) => `${indent}  ${line}`), `${indent}}`)
    if (chance(random, 0.06)) lines.push(`${indent}"${id}-provides-1": "Pay" {`, `${indent}  shape: circle`, `${indent}  # UML drawn only`, `${indent}  style: {fill: "#ffffff"}`, `${indent}}`)
  }
  let frames = 0
  const frame = (indent: string, within: string, depth: number): void => {
    const id = pen.odd(0.05) ? 'f0' : `f${frames++}`
    lines.push(`${indent}"frame-${id}": ${q(name())} {`, `${indent}  # UML frame${chance(random, 0.6) ? ` ${pick(random, ['umlPartition', 'umlInterruptibleRegion', 'awsVpc', ...(pen.odd(0.05) ? ['nope'] : [])])}` : ''}`, `${indent}  style: {fill: transparent; stroke-dash: 4}`)
    const path = `${within}"frame-${id}".`
    for (let n = Math.floor(random() * 3); n > 0; n--) {
      if (depth < 2 && chance(random, 0.25)) frame(`${indent}  `, path, depth + 1)
      else element(`${indent}  `, path)
    }
    lines.push(`${indent}}`)
  }
  const boundary = (indent: string, id: string, within: string, inner: boolean): void => {
    lines.push(`${indent}${q(id)}: ${q(`${name()}\n${pen.odd(0.05) ? '[Person]' : pick(random, ['[Software System]', '[Container]'])}`)} {`, `${indent}  style: {fill: transparent; stroke: "#444444"; stroke-dash: 4}`)
    if (chance(random, 0.25)) lines.push(`${indent}  # UML ${pick(random, ['Component', 'Class', 'Package', 'StateMachine'])}`)
    const path = `${within}${q(id)}.`
    if (inner) boundary(`${indent}  `, 'inner', path, pen.odd(0.05))
    for (let n = Math.floor(random() * 4); n > 0; n--) chance(random, 0.2) ? frame(`${indent}  `, path, 0) : element(`${indent}  `, path)
    lines.push(`${indent}}`)
  }
  if (chance(random, 0.45)) boundary('', 'outer', '', chance(random, 0.3))
  for (let n = 1 + Math.floor(random() * 3); n > 0; n--) chance(random, 0.2) ? frame('', '', 0) : element('', '')
  const at = () => ((id) => `${paths.get(id) ?? ''}${q(id)}`)(pen.odd(0.02) ? 'nowhere' : pick(random, ids))
  for (let n = Math.floor(random() * 5); n > 0; n--) {
    const label = pick(random, ['Pays', 'Pays\n[HTTPS]', '[HTTPS]', '«include»\nPays', '[ok]\nGo', '⚡\n[stop]\nx', 'pay [ok] / ship', '[a]\n[b]', '', '«access»', 'pays'])
    if (chance(random, 0.45)) {
      const style = [...(chance(random, 0.4) ? [`style.stroke: "${pick(random, ['#dc2626', '#2563eb', '#808080'])}"`] : []), ...(chance(random, 0.4) ? [`style.stroke-dash: ${pick(random, ['5', '2', '3', '0', '3.5', ...(pen.odd(0.05) ? ['x'] : [])])}`] : [])]
      lines.push(`${at()} ${pen.odd(0.03) ? '--' : '->'} ${at()}${chance(random, 0.8) ? `: ${[...(chance(random, 0.9) ? [q(label)] : []), ...(style.length > 0 ? [`{${style.join('; ')}}`] : [])].join(' ') || '""'}` : ''}`)
      continue
    }
    const metaclass = pick(random, pen.odd(0.2) ? LINES : LINES.filter(isOurs))
    const head = () => `${chance(random, 0.6) ? `${q(pick(random, ['1', '0..*', 'buyer\n1', 'role\n', '']))} ` : ''}${chance(random, 0.7) ? `{shape: ${pick(random, ['diamond; style.filled: true', 'diamond; style.filled: false', 'arrow', 'cross', 'triangle; style.filled: false'])}}` : ''}`
    lines.push(
      `${at()} ${pick(random, ['->', '--', '<->', '<-'])} ${at()}: ${chance(random, 0.7) ? `${q(label)} ` : ''}{`,
      ...(chance(random, 0.95) ? [`  # UML ${metaclass}${pick(random, ['', '', '', ', source not navigable', ', source and target not navigable', ', extension point pay, later'])}`] : []),
      ...(chance(random, 0.3) ? [`  # UML ${pick(random, pen.odd(0.3) ? LINE_PARTS : LINE_PARTS.filter(isOurs))}`] : []),
      ...(chance(random, 0.1) ? ['  # UML drawn back'] : []),
      ...(chance(random, 0.1) ? [`  # UML constrained by ${pick(random, ids)}${pen.odd(0.2) ? ', x-y' : ''}`] : []),
      ...(chance(random, 0.5) ? [`  source-arrowhead: ${head()}`] : []),
      ...(chance(random, 0.5) ? [`  target-arrowhead: ${head()}`] : []),
      ...(chance(random, 0.3) ? [`  style.stroke-dash: ${pick(random, ['5', '2', '0'])}`] : []),
      ...(chance(random, 0.3) ? [`  style.stroke: "${pick(random, ['#dc2626', '#2563eb'])}"`] : []),
      ...(pen.odd(0.05) ? [pick(random, ['  style.opacity: 0', '  # a note', '', '  x: y', '  source-arrowhead: x'])] : []),
      '}',
    )
  }
  if (chance(random, 0.03)) lines.push(`# UML interaction ${pick(random, ['{"fragments":[]}', '{"lifelines":[]}', `{"lifelines":["${ids[0]}"],"fragments":["1"]}`, '{"fragments":["1","2"]}'])}`)
  return `${lines.join(chance(random, 0.05) ? '\r\n' : '\n')}\n`
}

export const FORMS = ['people', 'wild', 'sequence', 'own'] as const
export type Form = (typeof FORMS)[number]

/** A text of D2's of a kind: always the same for the same seed. */
export function madeD2(random: Random, form: Form): string {
  if (form === 'own') return own(penOf(random, chance(random, 0.5)))
  if (form === 'sequence') return sequence(penOf(random, chance(random, 0.4)))
  const pen = penOf(random, form === 'wild')
  const lines = [...top(pen), ...Array.from({ length: 1 + Math.floor(random() * 7) }, () => statement(pen))]
  const text = lines.map((line) => line + (pen.odd(0.5) ? separator(pen) : '\n')).join('')
  if (chance(random, 0.05)) return text.replace(/\n/g, '\r\n')
  return text
}
