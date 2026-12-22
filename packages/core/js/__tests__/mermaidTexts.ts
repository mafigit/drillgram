// Mermaid texts for the differential of the core's readers of an import (#119; imports.spec.ts):
// what the reference's own tests read, as `pnpm corpus:record` wrote it down, what the journeys
// paste, seeded texts made from the grammar of each kind of diagram, with odd names, styles, notes,
// front matter, HTML, entities, comments and Unicode, and broken variants of any of them.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { CORPUS } from './corpus'
import { pick, seeded } from './sysmlTexts'

export { pick, seeded }

export const KINDS = ['c4', 'flowchart', 'class', 'state', 'sequence', 'communication'] as const
export type Kind = (typeof KINDS)[number]

const WEB = fileURLToPath(new URL('../../../../apps/web', import.meta.url))
const MERMAID = /\b(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|C4(?:Context|Container|Component|Dynamic|Deployment))\b/

/** The texts written in the journeys and the web app's tests that a pattern finds: a string, a template without values, an array of strings joined with a new line. */
export function writtenIn(is: RegExp): string[] {
  const found: string[] = []
  const files = ['e2e', 'src'].flatMap((folder) => readdirSync(join(WEB, folder), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.spec.ts')).sort().map((file) => join(WEB, folder, file)))
  for (const file of files) {
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteralLike(node) && is.test(node.text)) found.push(node.text)
      if (ts.isArrayLiteralExpression(node) && node.elements.length > 0 && node.elements.every((one) => ts.isStringLiteralLike(one))) {
        const text = node.elements.map((one) => (one as ts.StringLiteralLike).text).join('\n')
        if (is.test(text)) found.push(text)
      }
      ts.forEachChild(node, visit)
    }
    visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest))
  }
  return found
}

/** Every text the tests of the model, of the web app and the journeys read as an import, each once, with the format it was given as. */
export function recordedTexts(): [format: string, text: string][] {
  const read = (folder: string) => readdirSync(join(CORPUS, folder)).sort().map((name) => JSON.parse(readFileSync(join(CORPUS, folder, name), 'utf8')) as unknown)
  const all = [
    ...(read('mermaid') as string[][]).flat().map((text): [string, string] => ['mermaid', text]),
    ...(read('imports') as [string, string][][]).flat(),
    ...writtenIn(MERMAID).map((text): [string, string] => ['mermaid', text]),
  ]
  return [...new Map(all.map((one) => [one.join(' '), one])).values()]
}

type Random = () => number
const chance = (random: Random, of: number) => random() < of
const some = <T>(random: Random, most: number, make: () => T): T[] => Array.from({ length: Math.floor(random() * (most + 1)) }, make)

const IDS = ['a', 'b', 'c', 'web', 'db', 'Order', 'order', 'A1', 'x_y', 'my-node', '1st', '2', 'über', 'Ångström', '日本', 'a.b', '_x', 'end1', '𝒳y', 'a--b', 'x9', 'cust', 'shop', 'pay', 'toString'] as const
const PLAIN = ['a', 'b', 'c', 'web', 'db', 'Order', 'A1', 'x_y', 'cust', 'shop', 'pay'] as const
const WORDS = [
  'Shop', 'Orders DB', 'Places an order', 'a <b>bold</b> word', 'two<br>lines', 'two<br/>lines', 'x<BR />y', '#quot;said#quot;', '#9829; love', '&amp; more', '&#35;1', '&35;', '#x41;', '#xZZ;', '#1114112;', '#0;', '#10;', '#nope;', '&nbsp;x', '#hearts;', '#HEARTS;', '#lt;br#gt;',
  '**bold** and *it*', '__init__', 'a_b_c', '_under_', '__a__ __b__', '*x*y', '***x***', '** x**', 'snake_case_name', 'é_x_', '`code`', '<i class="x">i</i>', '<script>', '<h1>H</h1>', '<', '>', 'a;b', 'a%%b', 'a %% b', 'über', '日本語', '😀 grin', '  padded  ', 'tab\there', ' nbsp ', ' ', '﻿bom', 'fa:fa-car Car', 'fab:fa-github', 'x fa:fa-', '', ' ', '{', '}', '[x]', '[x1..10]', 'Runs it [x3]', 'x [x0]', 'x [x2..1]', 'x [x5..*]', '(a)', '|', '\\', 'a\\"b', "it's", '100%', 'a: b', 'a/b', '~T~', 'x'.repeat(130), '#59;', '#35;', 'Ⅷ', 'ſ', 'İ', '#;', '&', '#', 'constructor',
] as const
const TAME = ['Shop', 'Orders DB', 'Places an order', 'two<br>lines', '#quot;said#quot;', '**bold** it', 'über', '日本語', 'a #59; b', 'Pays', 'HTTPS', '[x3]', 'Go, Gin'] as const
const COLOURS = ['#f9f', '#ff0000', '#ff000080', '#0f08', '#fff', '#ffffff', '#000', '#808080', '#e2e8f0', '#e0f2fe', '#abc0', '#12345600', 'red', 'Orange', 'lightblue', 'LightGreen', 'honeydew', 'white', 'grey', 'gray', 'transparent', 'none', 'rgb(255, 0, 0)', 'rgb(10 200 30)', 'rgba(0, 0, 255, 0.5)', 'rgba(0 0 255 / 50%)', 'rgb(300,1,1)', 'rgb(1,2)', 'hsl(1,2%,3%)', 'url(x)', '#ggg', 'teal', 'yellow', 'purple', 'pink', 'blue', 'green', 'constructor', '', '#1e90ff', '#ff8c00', '#9acd32', '#4b0082', '#fa8072', '#00ced1', 'rgb(255,0,0,.2)', 'rgb(1,2,3,.)', 'rgb(1,2,3,1.2.3)'] as const

interface Pools {
  id: () => string
  word: () => string
  colour: () => string
  /** Whether something odd is wanted here. */
  odd: (of?: number) => boolean
}

function poolsOf(random: Random, wild: boolean): Pools {
  const few = wild ? some(random, 6, () => pick(random, IDS)) : some(random, 4, () => pick(random, PLAIN))
  const ids = few.length < 2 ? [...few, 'a', 'b'] : few
  return {
    id: () => (chance(random, 0.9) ? pick(random, ids) : pick(random, wild ? IDS : PLAIN)),
    word: () => (wild && chance(random, 0.75) ? pick(random, WORDS) + (chance(random, 0.2) ? pick(random, WORDS) : '') : pick(random, TAME)),
    colour: () => pick(random, COLOURS),
    odd: (of = 0.1) => wild && chance(random, of),
  }
}

const styleText = (random: Random, { colour, odd }: Pools) =>
  [
    ...(chance(random, 0.7) ? [`fill:${colour()}`] : []),
    ...(chance(random, 0.4) ? [`stroke:${colour()}`] : []),
    ...(chance(random, 0.2) ? ['stroke-width:2px'] : []),
    ...(chance(random, 0.2) ? [`stroke-dasharray:${pick(random, [' 5 5', '0', 'none', '5'])}`] : []),
    ...(odd() ? [pick(random, [':', 'fill', ' FILL : red ', 'color', 'fill:', 'a:b:c'])] : []),
  ].join(pick(random, [',', ',', ', ', ';'])) || 'color:#fff'

/** What any kind may have before its first statement: a front matter, directives, comments, a fence. */
function framed(random: Random, pools: Pools, header: string, lines: string[]): string {
  const front = chance(random, 0.25)
    ? [
        ...(pools.odd() ? [''] : []),
        '---',
        ...(chance(random, 0.8) ? [`${pick(random, ['title: ', 'title:', 'title : ', '  title: '])}${pick(random, [pools.word(), `"${pools.word()}"`, `'${pools.word()}'`, 'My "title"', ''])}`] : []),
        ...(chance(random, 0.3) ? [pick(random, ['config:', '# a note', '  theme: dark', '', 'displayMode: compact'])] : []),
        ...(pools.odd() ? [] : ['---']),
      ]
    : []
  const directive = () => pick(random, ["%%{init: {'theme': 'dark'}}%%", '%%{init: {\n  "theme": "dark"\n}}%%', '%%{ wrap }%%', '%%{', '%% a comment', '%%', ''])
  const before = chance(random, 0.2) ? [directive()] : []
  const inside = lines.flatMap((line) => {
    const extra = pools.odd(0.04) ? [directive()] : []
    const indent = pick(random, ['', '  ', '    ', '\t'])
    const after = pools.odd(0.06) ? pick(random, [' %% why', '%%x', ';', ' ;', '  ', ' ', ' "%%"', '; ;']) : ''
    return [...extra, `${indent}${line}${after}`]
  })
  let text = [...front, ...before, header, ...inside].join('\n') + pick(random, ['', '\n', '\n\n'])
  if (chance(random, 0.06)) text = `${pools.odd(0.4) ? 'Here:\n' : ''}\`\`\`mermaid${pools.odd() ? ' x' : ''}\n${text}\n\`\`\`${pools.odd() ? '\nafter' : ''}`
  if (chance(random, 0.08)) text = text.replace(/\n/g, '\r\n')
  return text
}

// --- C4.

const C4_ELEMENTS = ['Person', 'Person_Ext', 'System', 'System_Ext', 'SystemDb', 'SystemQueue_Ext', 'Container', 'Container_Ext', 'ContainerDb', 'ContainerQueue', 'Component', 'Component_Ext', 'ComponentDb_Ext', 'ComponentQueue'] as const
const C4_BOUNDARIES = ['System_Boundary', 'Container_Boundary', 'Enterprise_Boundary', 'Boundary'] as const
const C4_NODES = ['Deployment_Node', 'Node', 'Node_L', 'Node_R'] as const
const C4_RELS = ['Rel', 'Rel', 'Rel', 'BiRel', 'Rel_U', 'Rel_Down', 'BiRel_L', 'Rel_Back', 'Rel_Back_Neighbor', 'Rel_Neighbor', 'RelIndex', 'RelIndex_Back', 'RelIndex_R'] as const
const C4_REST = ['SHOW_LEGEND()', 'LAYOUT_WITH_LEGEND()', 'SHOW_FLOATING_LEGEND(x)', 'LAYOUT_TOP_DOWN()', 'LAYOUT_LANDSCAPE', 'HIDE_STEREOTYPE()', 'Lay_D(a, b)', 'Lay_Distance(a, b, 2)', 'UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")', 'UpdateLayoutConfig()', 'accTitle: A title', 'accDescr: What it shows', 'accDescr { one }'] as const
const C4_ODD = ['Rel(a)', 'Person()', 'Person(a)', 'Nope(a, b)', 'Nope', 'Person(a, "x) {', 'Person(1a, "x")', 'toString(a, b)', 'constructor', 'Person(a, "x" "y")', 'Person(a, x"y)', 'System(s, "S") {', '{', '}', 'Boundary(a, "x", $nope="1", $nope=2, $more="")', 'Rel(a, b, 1, 2, 3, 4, 5, 6, 7)', 'accDescr {', 'accDescr {\n one\n two }', 'title', 'title   ', 'Person(,)', 'Person("a", "b",)', 'Rel(a, b, "x\\"y")', 'Person(a, "x\\")', 'System_Boundary(q, "Q")', 'Node(q, "Q")', 'UpdateElementStyle($bgColor="red")', 'AddRelTag(, $lineColor="red")'] as const

function c4(random: Random, pools: Pools): string {
  const { id, word, colour, odd } = pools
  const quoted = () => `"${word()}"`
  const args = (texts: number) =>
    [
      ...some(random, texts, () => (chance(random, 0.85) ? quoted() : pick(random, ['""', '', 'bare words']))),
      ...(chance(random, 0.15) ? [`$tags="${pick(random, ['v1', 'v1+old', ' old + + v1 ', 'none'])}"`] : []),
      ...(chance(random, 0.06) ? ['$link="https://example.org"'] : []),
      ...(chance(random, 0.06) ? ['$sprite="user"'] : []),
      ...(odd(0.05) ? ['$nope="x"'] : []),
      ...(odd(0.05) ? [`$descr=${quoted()}`] : []),
    ].join(pick(random, [', ', ',', ' , ']))
  let made = 0
  const made_ = () => (odd(0.04) ? id() : `${pick(random, ['a', 'b', 'c', 'web', 'db'])}${made++ || ''}`)
  const known: string[] = []
  const fresh = () => {
    const one = made_()
    known.push(one)
    return one
  }
  const deployment = chance(random, 0.25)
  const block = (depth: number): string[] =>
    some(random, depth === 0 ? 5 : 3, () => {
      if (depth < 3 && chance(random, 0.35)) {
        const macro = deployment && chance(random, 0.8) ? pick(random, C4_NODES) : pick(random, C4_BOUNDARIES)
        const node = macro.includes('Node')
        const text = node ? `"${word()}"${chance(random, 0.6) ? `, ${quoted()}` : ''}${chance(random, 0.5) ? `, "${pick(random, ['Runs it [x3]', 'x [x2..4]', '[x5]', word()])}"` : ''}` : `${quoted()}${macro === 'Boundary' && chance(random, 0.5) ? ', "zone"' : ''}${chance(random, 0.2) ? ', $tags="v1"' : ''}`
        const open = chance(random, 0.85) ? [`${macro}(${fresh()}, ${text}) {`] : [`${macro}(${fresh()}, ${text})`, '{']
        return [...open, ...block(depth + 1), '}']
      }
      return [`${pick(random, C4_ELEMENTS)}(${fresh()}, ${quoted()}${chance(random, 0.7) ? `, ${args(3)}` : ''})`]
    }).flat()
  const boxes = [`${pick(random, C4_ELEMENTS)}(${fresh()}, ${quoted()})`, ...block(0)]
  const end = () => (odd(0.03) ? id() : pick(random, known))
  const rels = some(random, 6, () => {
    const macro = pick(random, C4_RELS)
    return `${macro}(${macro.startsWith('RelIndex') ? `${pick(random, ['1', '2', '"3"'])}, ` : ''}${end()}, ${end()}${chance(random, 0.9) ? `, ${quoted()}` : ''}${chance(random, 0.4) ? `, ${args(2)}` : ''})`
  })
  const style = () =>
    some(random, 3, () => pick(random, [`$bgColor="${colour()}"`, `$fontColor="${colour()}"`, `$borderColor="${colour()}"`, '$shadowing="true"', '$shadowing="false"', '$shape="EightSidedShape()"', '$shape="RoundedBoxShape()"', '$sprite="x"', '$techn="Go"', '$legendText="Old"']))
      .map((one) => `, ${one}`)
      .join('')
  const relStyle = () =>
    some(random, 3, () => pick(random, [`$textColor="${colour()}"`, `$lineColor="${colour()}"`, '$offsetX="-40"', '$offsetY="10"']))
      .map((one) => `, ${one}`)
      .join('')
  const tag = () => pick(random, ['v1', 'old'])
  const looks = some(random, 5, () =>
    pick(random, [
      () => `UpdateElementStyle(${end()}${style()})`,
      () => `AddElementTag(${tag()}${style()})`,
      () => `UpdateRelStyle(${end()}, ${end()}${relStyle()})`,
      () => `AddRelTag(${tag()}, $lineStyle="${pick(random, ['DashedLine()', 'DottedLine()', 'BoldLine()', 'SolidLine()', 'x'])}"${chance(random, 0.5) ? `, $lineColor="${colour()}"` : ''})`,
      () => pick(random, C4_REST),
      () => `title ${word()}`,
    ])(),
  )
  const lines = [...boxes, ...rels, ...looks]
  if (odd(0.35)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, C4_ODD))
  const header = deployment ? 'C4Deployment' : pick(random, ['C4Context', 'C4Container', 'C4Component', 'C4Dynamic', ...(odd(0.1) ? ['C4Nope', 'C4Context x', 'toString', 'hasOwnProperty'] : [])])
  return framed(random, pools, header, lines)
}

// --- a flowchart.

const FLOW_WRAPS: readonly (readonly [string, string])[] = [['[', ']'], ['(', ')'], ['([', '])'], ['[[', ']]'], ['[(', ')]'], ['((', '))'], ['(((', ')))'], ['{', '}'], ['{{', '}}'], ['[/', '/]'], ['[/', '\\]'], ['[\\', '\\]'], ['[\\', '/]'], ['>', ']']]
const FLOW_ARROWS = ['-->', '-->', '-->', '---', '--->', '==>', '===', '-.->', '-.-', '-..->', '~~~', '--o', '--x', '<-->', 'o--o', 'x--x', '<-.->', '<==>', '---->', 'o-->'] as const
const FLOW_ODD_ARROWS = ['--', '->', '<--', '=>', '-.', '~~', '-->>', '--)'] as const
const FLOW_NAMED = ['cyl', 'diam', 'person', 'rect', 'doc', 'nope', 'hex', 'DB', 'text', 'brace-r', 'h-cyl', 'stop', 'cloud'] as const
const FLOW_ODD = ['a -->', '--> b', 'a b', 'a[x', 'a["x]', 'end', 'subgraph', 'subgraph x', 'a@{ shape: cyl', 'a@{ label: "x }', 'linkStyle', 'linkStyle x stroke:red', 'linkStyle 1,,2 stroke:red', 'linkStyle 1 2 stroke:red', 'class a', 'class a, b', 'classDef', 'style a', 'click', 'direction', 'a --> b & ', 'a -- b', 'a --> |x b', "a@{ label: 'x' }", 'a:::', 'a:::x-y', '`a`', '"a"', 'a-->b-->c-->', 'a[x]y', 'a & b', '&', 'graph TD', 'a-b-->c.d', 'a-.->b', 'a-', 'a@', 'a@{', 'constructor[x]', '__proto__ --> a', '```', 'accDescr {', 'e1@{', 'a[(x])', 'a(((x))', 'a["x"y]', 'a["x\\"y"]', 'a[#quot;x#quot;]'] as const

function flowchart(random: Random, pools: Pools): string {
  const { id, word, colour, odd } = pools
  const label = () => {
    const said = word()
    return chance(random, 0.5) ? `"${said}"` : odd(0.2) ? `"\`${said}\`"` : said.replace(/[[\](){}|"]/g, '')
  }
  const node = (): string => {
    const css = chance(random, 0.1) ? `:::${pick(random, ['hot', 'cold', 'x-y'])}` : ''
    if (chance(random, 0.08)) {
      const keys = some(random, 3, () => pick(random, [`shape: ${pick(random, FLOW_NAMED)}`, `label: "${word().replace(/"/g, '')}"`, "label: 'one'", 'label: bare words', 'icon: "fa:x"', 'img: "x.png"', 'w: 60', 'shape: "cyl"']))
      return `${id()}@{ ${keys.join(pick(random, [', ', ',', '\n  ']))} }${css}`
    }
    if (chance(random, 0.55)) {
      const [open, close] = pick(random, FLOW_WRAPS)
      return `${id()}${open}${label()}${close}${css}`
    }
    return `${id()}${css}`
  }
  const group = () => [node(), ...(chance(random, 0.12) ? [node()] : [])].join(' & ')
  const arrow = () => {
    const sign = `${chance(random, 0.04) ? 'e1@' : ''}${pick(random, odd(0.05) ? FLOW_ODD_ARROWS : FLOW_ARROWS)}`
    if (chance(random, 0.2)) return `${sign}|${label()}|`
    if (chance(random, 0.15)) return pick(random, [`-- ${label()} -->`, `-. ${label()} .->`, `== ${label()} ==>`, `<-- ${label()} -->`, `-- ${label()} --x`, `--${label()}---`])
    return sign
  }
  const gap = () => (chance(random, 0.1) ? '' : chance(random, 0.04) ? '\n  ' : ' ')
  const chain = () => {
    let said = group()
    for (let n = 0; n < 3 && (n === 0 ? chance(random, 0.85) : chance(random, 0.3)); n++) said += `${gap()}${arrow()}${gap()}${group()}`
    return said
  }
  const look = (): string =>
    pick(random, [
      () => `style ${id()} ${styleText(random, pools)}`,
      () => `classDef ${pick(random, ['hot', 'cold', 'default', 'hot,cold', 'x-y', ' hot , cold'])} ${styleText(random, pools)}`,
      () => `class ${id()}${chance(random, 0.3) ? `,${chance(random, 0.3) ? ' ' : ''}${id()}` : ''} ${pick(random, ['hot', 'cold'])}`,
      () => `linkStyle ${pick(random, ['0', '1', '0,1', '0, 2', 'default', '99', '007'])} ${pick(random, ['', '', 'interpolate basis '])}${pick(random, [`stroke:${colour()}`, `stroke:${colour()},stroke-width:4px`, 'stroke-dasharray:5 5', 'fill:none,stroke:red', 'stroke-dasharray:0', 'fill:red'])}`,
      () => `click ${id()} ${pick(random, ['"https://example.org" "tip"', 'callback', 'href "x" _blank'])}`,
      () => `direction ${pick(random, ['TB', 'LR', 'td', 'BT'])}`,
      () => pick(random, ['accTitle: A title; with more', 'accDescr: What it shows', 'accDescr {\n one\n two\n}', 'accDescr { x }']),
      () => `e1@{ ${pick(random, ['animate: true', 'animation: fast', 'curve: linear', 'x: y'])} }`,
    ])()
  const block = (depth: number): string[] =>
    some(random, depth === 0 ? 7 : 3, () => {
      if (depth < 3 && chance(random, 0.15)) return [`subgraph ${pick(random, [id(), `${id()}[${label()}]`, `${id()} ["${word()}"]`, word(), `"${word()}"`, '" "', `${id()}[" "]`])}`, ...block(depth + 1), 'end']
      return [chance(random, 0.7) ? chain() : look()]
    }).flat()
  const lines = [chain(), ...block(0), ...some(random, 3, look)]
  if (odd(0.35)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, FLOW_ODD))
  const joined = chance(random, 0.08) ? [lines.join('; ')] : lines
  return framed(random, pools, pick(random, ['flowchart TD', 'flowchart LR', 'graph TB', 'flowchart', 'flowchart-elk LR', 'graph RL;', ...(odd(0.1) ? ['flowchart TD x', 'flowchart  bt', 'graph\tLR', 'graph;a-->b'] : [])]), joined)
}

// --- a class diagram.

const MEMBERS = [
  '+name : String', '-String id', '#total() Money', '~items', '+place(item : Item, inout n: int = 3) Order', '+count$', '+run()*', '+make()$ Shop', 'List~Item~ items', 'Map~string, List~int~~ byName', '+get(List~Item~ all) List~Item~', 'RED', 'GREEN', 'too many words here', '{static} x : int', '{abstract} +run()', 'x : int {readOnly, ordered}', 'f() : int {query}',
  '+/total: Money [0..1] = 0', '"odd name" : int', '+"odd name"(a, b) : int', '"open', 'x [1..*]', 'x []', 'String[] args', 'a = b = c', 'a : = 3', 'f(', 'f)', '()', '+', '-', 'über : Straße', 'x: Map<string, int>', 'f(x: Map<string, int>, y)', 'f(out x: int, in y)', 'x{static}', 'f(){abstract}', 'f()$*', 'x$*', '~', '~~', 'a~b', 'a~b~ c', '<<x>>', 'f(a b c)', '"q\\"q" : int', '/x', '+ / x', '{ static } { abstract } x', 'x { static , query , ordered}', 'f(x = "a, b") : int', 'f() : ', '𝒳~T~ x', 'x~𝒳~', 'a:b:c', 'f(:int)', 'x[ ]', 'x[1][2]', 'f(x[1..2]: int)', 'end', 'f(in : A, inout = 3)', 'f(in [2], out in: B, out)',
] as const
const RELATIONS = ['<|--', '--|>', '<|..', '..|>', '*--', '--*', 'o--', '--o', '-->', '<--', '<-->', '--', '..>', '<..', '..', '()--', '--()', '<|--|>', '*--*', 'o--o', '<|--*', '*..>', 'o..', '..o', '()..()', '*-->', '<--o'] as const
const CLASS_ODD = ['class', 'class {', 'class A {', '}', 'namespace {', 'namespace N', 'note "x', 'note for A', 'note for A "a', 'A -- ', 'A - B', '<<x>>', '<<x>> A B', 'class A["x"', 'class A~T', 'A : ', ': x', 'class A B', 'nonsense here', 'class `a b`["x"]:::hot <<interface>>', 'class A <<interface>> {', 'class A <<x>>:::hot <<y>> {}', 'namespace a.b.c {', 'constructor -- A', 'class toString', 'link A "x" "y"', 'callback A "f"', 'style A', 'cssClass "A" ', '```'] as const

function classDiagram(random: Random, pools: Pools): string {
  const { id, word, odd } = pools
  const name = () => (odd(0.12) ? `\`${pick(random, ['Tea Kettle', 'a b', '1', 'x', 'é'])}\`` : id().replace(/\./g, '_'))
  const generic = () => (chance(random, 0.1) ? pick(random, ['~T~', '~K, V~', '~~']) : '')
  const annotation = () => `<<${pick(random, ['interface', 'enumeration', 'Enum', 'dataType', 'data type', 'abstract', 'service', ' entity ', ...(odd() ? ['constructor', 'toString', 'a b', 'über'] : [])])}>>`
  const member = () => (chance(random, 0.85) ? pick(random, MEMBERS) : word().replace(/[{}]/g, '') || 'x')
  const klass = (): string[] => {
    const head = `class ${name()}${generic()}${chance(random, 0.2) ? `["${word().replace(/"/g, '')}"]` : ''}${chance(random, 0.1) ? ` ${annotation()}` : ''}${chance(random, 0.12) ? ':::hot' : ''}`
    if (chance(random, 0.6)) return [`${head}${pick(random, [' ', ''])}{`, ...some(random, 5, () => (chance(random, 0.12) ? annotation() : member())), '}']
    return [`${head}${chance(random, 0.1) ? ' {}' : ''}`]
  }
  const many = () => (chance(random, 0.25) ? `"${pick(random, ['1', '0..1', '*', 'many', ' ', '1..*', word().replace(/"/g, '')])}"` : '')
  const relation = () => {
    const [left, right] = [many(), many()]
    const gap = chance(random, 0.92) ? ' ' : ''
    return `${name()}${generic()}${gap}${left ? `${left} ` : ''}${pick(random, RELATIONS)}${right ? ` ${right}` : ''}${gap}${name()}${chance(random, 0.4) ? `${pick(random, [' : ', ': ', ':'])}${pick(random, [word(), 'uses [HTTPS]', 'x []', '[x]', 'a [b] c'])}` : ''}`
  }
  const other = (): string =>
    pick(random, [
      () => `${annotation()} ${name()}`,
      () => `${name()} : ${chance(random, 0.1) ? annotation() : member()}`,
      () => `note for ${name()} "${word().replace(/"/g, '')}${chance(random, 0.3) ? pick(random, ['\\nmore', '\nmore lines\n  here']) : ''}"`,
      () => `note "${word().replace(/"/g, '')}"`,
      () => `style ${name()} ${styleText(random, pools)}`,
      () => `classDef ${pick(random, ['hot', 'default', 'hot,cold'])} ${styleText(random, pools)}`,
      () => `cssClass "${name()}${chance(random, 0.4) ? `, ${name()}` : ''}" ${pick(random, ['hot', 'cold'])}`,
      () => pick(random, ['click A href "x"', 'link A "x"', 'callback A "f" "tip"', 'direction LR', 'direction TB', 'direction rl', 'title A title', 'accTitle: x', 'accDescr: y', 'accDescr {\n a\n b }', 'accDescr {x}']),
    ])()
  const block = (depth: number): string[] =>
    some(random, depth === 0 ? 7 : 3, () => {
      if (depth < 3 && chance(random, 0.12)) return [`namespace ${pick(random, ['Shop', 'a.b', '`x`', 'N-1'])}${chance(random, 0.2) ? ` ["${word().replace(/"/g, '')}"]` : ''} {`, ...block(depth + 1), '}']
      const roll = random()
      return roll < 0.4 ? klass() : roll < 0.7 ? [relation()] : [other()]
    }).flat()
  const lines = [...klass(), ...block(0)]
  if (odd(0.35)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, CLASS_ODD))
  return framed(random, pools, pick(random, ['classDiagram', 'classDiagram', 'classDiagram-v2', ...(odd(0.05) ? ['classDiagram x', 'classDiagram;'] : [])]), lines)
}

// --- a state diagram.

const STATE_ODD = ['state', 'state {', 'state A {', '}', '{', '--', '||', 'A -->', '--> A', 'A -> B', 'note left of A', 'note above A : x', 'note right of A', 'end note', 'state "x" as', 'state "x', 'A B', '[*]', '[*] : x', 'state A <<nope>>', 'state A [[fork]]', 'state A : x', 'state A <<choice>> {', 'a"b', 'hide empty description', 'scale 350', 'toString --> A', 'A --> B --> C', 'A:::hot : x', '```', 'state A <<fork>> : x', '#13;'] as const
const TRANSITIONS = ['tick', 'tick [ready]', 'tick [ready] / count()', '/ go', '[x]', '[x] / y', 'a / b / c', 'a [b', 'a]b', 'a<br/>b / c', 'after(5 s)', '[]', '/', 'x [ ] / ', 'a [b] c', '#13;', 'a#59;b [c]', '<', 'a < b [c]', 'x<br>y'] as const

function state(random: Random, pools: Pools): string {
  const { id, word, odd } = pools
  const end = () => (chance(random, 0.2) ? '[*]' : `${id()}${chance(random, 0.06) ? ':::hot' : ''}`)
  const transition = () => `${end()}${pick(random, [' --> ', ' --> ', '-->'])}${end()}${chance(random, 0.5) ? `${pick(random, [' : ', ': ', ':'])}${chance(random, 0.75) ? pick(random, TRANSITIONS) : word()}` : ''}`
  const other = (): string =>
    pick(random, [
      () => id(),
      () => `${id()}:::hot`,
      () => `${id()} : ${word()}`,
      () => `state ${id()}`,
      () => `state "${word().replace(/"/g, '')}" as ${id()}`,
      () => `state "${word().replace(/"/g, '')}" as ${id()} : ${word()}`,
      () => `state ${id()} ${pick(random, ['<<choice>>', '<<fork>>', '<<join>>', '[[choice]]', '<<Fork>>', '<< join >>', '<<history>>'])}`,
      () => `note ${pick(random, ['left', 'right'])} of ${id()} : ${word()}`,
      () => `note ${pick(random, ['left', 'right'])} of ${id()}\n${some(random, 3, word).join('\n')}\nend note`,
      () => `style ${id()} ${styleText(random, pools)}`,
      () => `classDef ${pick(random, ['hot', 'default', 'hot,cold'])} ${styleText(random, pools)}`,
      () => `class ${id()}${chance(random, 0.4) ? `${pick(random, [',', ', '])}${id()}` : ''} hot`,
      () => pick(random, ['click a "x"', 'direction LR', 'direction TB', 'title A title', 'accTitle: x', 'accDescr: y; z', 'accDescr {\n a\n b }', 'hide empty description', 'scale 1']),
    ])()
  const block = (depth: number): string[] => [
    ...some(random, depth === 0 ? 7 : 4, () => {
      if (depth < 3 && chance(random, 0.15)) return [...(chance(random, 0.85) ? [`state ${chance(random, 0.3) ? `"${word().replace(/"/g, '')}" as ` : ''}${id()} {`] : [`state ${id()}`, '{']), ...block(depth + 1), ...(chance(random, 0.4) ? ['--', ...block(depth + 1)] : []), '}']
      return [chance(random, 0.6) ? transition() : other()]
    }).flat(),
  ]
  const lines = [transition(), ...block(0)]
  if (odd(0.35)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, STATE_ODD))
  return framed(random, pools, pick(random, ['stateDiagram-v2', 'stateDiagram-v2', 'stateDiagram', ...(odd(0.05) ? ['stateDiagram-v2 x', 'stateDiagram-v2;'] : [])]), chance(random, 0.08) ? [lines.join('; ')] : lines)
}

// --- a sequence diagram.

const SEQUENCE_ARROWS = ['->>', '->>', '-->>', '-)', '-x', '->', '-->', '--x', '--)', '<<->>', '<<-->>'] as const
const SEQUENCE_ODD = ['A->>', '->>B: x', 'A B: x', 'participant', 'participant  as x', 'actor', 'end', 'else', 'and x', 'option', 'alt', 'toString', 'constructor x', '__proto__', 'hasOwnProperty x', 'destroy', 'create participant', 'create A', 'participant A@{ "type": "constructor" }', 'participant A@{ "type": "database"', 'alt #35;', 'A->>B', 'A->B->C: x', 'A-B->>C: x', 'note over', 'Note over A: ref ', 'autonumber 1', 'opt <b></b>', '"title"', 'title', 'A->>+B', 'A-->>-B: x', '```', 'par', 'link A: x', 'rect rgb(1,2,3)', 'break'] as const

function sequence(random: Random, pools: Pools): string {
  const { id, word, odd } = pools
  const who = () => (odd(0.1) ? pick(random, ['Head cook', 'my-shop', 'A B', 'Ünal', '1']) : id())
  const message = () =>
    `${who()}${odd(0.06) ? '()' : ''}${pick(random, ['', '', ' '])}${pick(random, SEQUENCE_ARROWS)}${chance(random, 0.12) ? pick(random, ['+', '-']) : ''}${odd(0.06) ? '()' : ''}${who()}${chance(random, 0.92) ? `${pick(random, [': ', ':', ' : '])}${word()}` : ''}`
  const declared = () => {
    const type = chance(random, 0.12) ? `@{ ${pick(random, ['"type": "database"', '"type" : "queue"', 'type: collections', '"type": "boundary"', '"type": "entity"', '"type": "actor"', '"type": "participant"', '"type": "database", "alias": "The DB"', '"alias": "Only"'])} }` : ''
    return `${pick(random, ['participant', 'participant', 'actor'])} ${who()}${type}${chance(random, 0.5) ? ` as ${chance(random, 0.2) ? `"${word().replace(/"/g, '')}"` : word() || 'x'}` : ''}`
  }
  const other = (): string =>
    pick(random, [
      () => `Note over ${who()}${chance(random, 0.4) ? `,${who()}` : ''}: ${chance(random, 0.6) ? 'ref ' : ''}${word()}`,
      () => `note ${pick(random, ['left', 'right'])} of ${who()}: ${word()}`,
      () => pick(random, ['autonumber', 'accTitle: x', 'accDescr: y', 'accDescr {\n a\n b }', 'title A title', ...(odd(0.2) ? ['title: Colon'] : []), 'links A: {"x": "y"}', 'link A: x @ y', 'properties A: {}', 'details A: x']),
      () => `${pick(random, ['activate', 'deactivate'])} ${who()}`,
      () => `create ${declared()}`,
      () => `destroy ${who()}`,
    ])()
  const block = (depth: number): string[] =>
    some(random, depth === 0 ? 8 : 3, () => {
      if (depth < 3 && chance(random, 0.15)) {
        const word_ = pick(random, ['alt', 'opt', 'loop', 'par', 'critical', 'break', 'rect', 'box'])
        const next = word_ === 'alt' ? 'else' : word_ === 'par' ? 'and' : word_ === 'critical' ? 'option' : undefined
        const guard = () => (chance(random, 0.7) ? ` ${word()}` : '')
        return [`${word_}${guard()}`, ...block(depth + 1), ...(next && chance(random, 0.6) ? [`${next}${guard()}`, ...block(depth + 1)] : []), 'end']
      }
      return [chance(random, 0.72) ? message() : other()]
    }).flat()
  const lines = [...some(random, 3, declared), message(), ...block(0)]
  if (odd(0.35)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, SEQUENCE_ODD))
  return framed(random, pools, pick(random, ['sequenceDiagram', 'sequenceDiagram', 'sequenceDiagram;A->>B: x', ...(odd(0.05) ? ['sequenceDiagram x', 'sequencediagram'] : [])]), chance(random, 0.08) ? [lines.join('; ')] : lines)
}

// --- a communication diagram, as the export writes it, and as someone changed it.

function communication(random: Random, pools: Pools): string {
  const { odd } = pools
  const boxes = ['a', 'b', 'shop', 'A1'].slice(0, 2 + Math.floor(random() * 3))
  const box = () => pick(random, boxes)
  const messages = some(random, 5, () => ({ from: box(), to: box() }))
  const rows = messages.map(({ from, to }, n) => ({ from, to, number: chance(random, 0.7) ? `${n + 1}` : `${n + 1}.1`, text: pick(random, ['placeOrder()', 'pay', 'new', 'a: b', ...(odd() ? ['', ' ', '#quot;x#quot;', 'x<br>9: y', '<b>b</b>'] : [])]) }))
  const item = (row: (typeof rows)[number]) => ({
    message: odd(0.03) ? pick(random, [1, null, 'x', '1', true, 1e21, ['1']]) : row.number,
    kind: odd(0.03) ? pick(random, ['nope', 7, null]) : pick(random, ['sync', 'async', 'reply', 'create', 'destroy']),
    ...(chance(random, 0.2) && { operation: odd(0.1) ? 4 : 'o1' }),
  })
  const items = rows.map(item) as unknown[]
  const fragments: unknown[] = []
  while (items.length > 0) {
    if (chance(random, 0.25)) {
      const operands = Array.from({ length: 1 + Math.floor(random() * 2) }, () => ({ ...(chance(random, 0.6) && { guard: pick(random, ['ready', 'x > 1', 'else', ...(odd() ? [3, ''] : [])]) }), fragments: items.splice(0, Math.floor(random() * 3)) }))
      fragments.push({ operator: pick(random, ['alt', 'opt', 'loop', 'par', 'critical', 'break', ...(odd() ? ['nope', null, 'ref'] : [])]), operands: odd(0.04) ? 'x' : operands, ...(odd(0.1) && { text: pick(random, ['x', 3]) }), ...(odd(0.1) && { covers: pick(random, [['a'], ['zz'], 'a', [], [3]]) }) })
    } else if (chance(random, 0.1)) fragments.push({ operator: 'ref', operands: [], text: odd() ? '' : 'Pay', covers: [box(), ...(odd() ? [box()] : [])] })
    else fragments.push(items.shift())
  }
  const outline = { lifelines: odd(0.05) ? pick(random, [['a', 'a'], ['zz'], [null], 'a', []]) : boxes, fragments: odd(0.03) ? pick(random, [null, 'x', [[]], [null], [{}]]) : fragments }
  const kept = () => pick(random, [{ kind: 'person' }, { uml: { metaclass: 'InstanceSpecification', classifier: 'Order' } }, { kind: 'softwareSystem', uml: { metaclass: 'Class', name: 'x' } }, { uml: { metaclass: 'Actor' } }, ...(odd(0.12) ? [{ kind: 'nope' }, { kind: 3 }, { kind: null }, { uml: { metaclass: 'nope' } }, { uml: null }, { uml: 3 }, {}] : [])])
  const json = JSON.stringify(outline)
  const lines = [
    ...(chance(random, 0.5) ? [`accTitle: ${pools.word()}`] : []),
    `%% UML interaction ${odd(0.06) ? pick(random, ['{', '{}', '{"lifelines":[]}', json.slice(0, -2) + '}', `${json}}`, json.replace(/"/, '"\\u00e9'), json.replace(/:/, ' :\t')]) : json}`,
    ...boxes.flatMap((id) => [`${id}["${pools.word().replace(/"/g, '')}"]`, ...(chance(random, 0.4) ? [`%% UML ${id} ${odd(0.06) ? '{x}' : JSON.stringify(kept())}`] : [])]),
    ...rows.map(({ from, to, number, text }) => `${from} -->|"${number}: ${text}"| ${to}`),
    ...(chance(random, 0.2) ? [`${box()} ---|"x"| ${box()}`] : []),
  ]
  return framed(random, pools, 'flowchart LR', lines)
}

const MAKERS: Record<Kind, (random: Random, pools: Pools) => string> = { c4, flowchart, class: classDiagram, state, sequence, communication }

/** A text of a kind made from its grammar; `wild` with what is odd, else as people write them. */
export function madeText(random: Random, kind: Kind, wild: boolean): string {
  return MAKERS[kind](random, poolsOf(random, wild))
}

const BITS = ['"', "'", '`', '%%', '%%{', '}%%', ';', ':', ':::', '\n', '\r\n', '\r', ' ', '\t', ' ', ' ', '{', '}', '[', ']', '(', ')', '((', '|', '<', '>', '<<', '>>', '-', '--', '-->', '->>', '#', '&', '#quot;', '<br>', '<b>', '*', '**', '_', '__', '~', '=', ',', '.', '\\', '\\"', '---', '```', '@{', '$', '+', 'end', 'title', 'é', '日', '😀', '﻿', '\0', '0', '[*]', 'as', '..'] as const

/** A text with something wrong or odd in it: cut, a stretch doubled, taken out or swapped, a character put in, lines of another text. */
export function brokenText(random: Random, text: string, other: string, bits: readonly string[] = BITS): string {
  const lines = text.split('\n')
  const at = () => Math.floor(random() * (text.length + 1))
  const line = () => Math.floor(random() * lines.length)
  let made = text
  switch (Math.floor(random() * 10)) {
    case 0: made = text.slice(0, at()); break
    case 1: { const [a, n] = [at(), 1 + Math.floor(random() * 3)]; made = text.slice(0, a) + text.slice(a + n); break }
    case 2: case 3: { const a = at(); made = text.slice(0, a) + pick(random, bits) + text.slice(a); break }
    case 4: { const a = at(); made = text.slice(0, a) + pick(random, bits) + text.slice(a + 1); break }
    case 5: { const one = line(); lines.splice(one, 0, lines[one]!); made = lines.join('\n'); break }
    case 6: { const [a, b] = [line(), line()]; [lines[a], lines[b]] = [lines[b]!, lines[a]!]; made = lines.join('\n'); break }
    case 7: lines.splice(line(), 1); made = lines.join('\n'); break
    case 8: { const others = other.split('\n'); lines.splice(line() + 1, 0, ...others.slice(Math.floor(random() * others.length)).slice(0, 1 + Math.floor(random() * 3))); made = lines.join('\n'); break }
    case 9: { const [a, n] = [at(), Math.floor(random() * 12)]; made = text.slice(0, a) + text.slice(a, a + n) + text.slice(a); break }
  }
  // A half of a character of two is no text the tool can be given as JSON alike everywhere: the core says so (by hand in the spec).
  return made.replace(/\p{Surrogate}/gu, '\ufffd')
}
