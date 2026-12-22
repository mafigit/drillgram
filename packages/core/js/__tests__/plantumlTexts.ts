// PlantUML texts for the differential of the core's readers of an import (#119;
// imports.plantuml.spec.ts): what the model's own tests read, as `pnpm corpus:record` wrote it down,
// what the journeys and the web app's tests write, what the model's writers write of the corpus's
// views, seeded texts made from the grammar of each kind of diagram, with odd names, colours,
// stereotypes, notes, creole, styles, the preprocessor and comments, and broken variants of any.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diagramOfView, plantumlFormat, plantumlWrites } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import ts from 'typescript'
import { CORPUS, corpusCases } from './corpus'
import { brokenText, pick } from './mermaidTexts'

export const PUML_KINDS = ['class', 'description', 'activity', 'sequence', 'state', 'timing'] as const
export type PumlKind = (typeof PUML_KINDS)[number]

const WEB = fileURLToPath(new URL('../../../../apps/web', import.meta.url))

/** The texts written in the journeys and the web app's tests that open a diagram of PlantUML's: a string, a template without values, an array of strings joined with a new line. */
function writtenTexts(): string[] {
  const found: string[] = []
  const files = ['e2e', 'src'].flatMap((folder) => readdirSync(join(WEB, folder), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.spec.ts')).sort().map((file) => join(WEB, folder, file)))
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    if (!source.includes('@start')) continue
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteralLike(node) && node.text.includes('@start')) found.push(node.text)
      if (ts.isArrayLiteralExpression(node) && node.elements.length > 0 && node.elements.every((one) => ts.isStringLiteralLike(one))) {
        const text = node.elements.map((one) => (one as ts.StringLiteralLike).text).join('\n')
        if (text.includes('@start')) found.push(text)
      }
      ts.forEachChild(node, visit)
    }
    visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest))
  }
  return found
}

/** Every PlantUML text the tests of the model read and the journeys and the web app's tests write, each once. */
export function recordedPlantUml(): string[] {
  const folder = join(CORPUS, 'plantuml')
  const recorded = readdirSync(folder).sort().flatMap((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')) as string[])
  return [...new Set([...recorded, ...writtenTexts()])]
}

/** What the model writes in PlantUML of every view of the corpus's workspaces that has a UML notation, each text once; at most `most` of them, taken evenly. */
export function writtenPlantUml(most: number): string[] {
  const texts = new Set<string>()
  const seen = new Set<string>()
  for (const { line } of corpusCases()) {
    if (!line.includes('"notation":"uml')) continue
    const { workspace } = JSON.parse(line) as { workspace: Workspace }
    for (const view of workspace.views) {
      if (!plantumlWrites(view.notation)) continue
      const key = JSON.stringify([view, workspace.model])
      if (seen.has(key)) continue
      seen.add(key)
      try {
        texts.add(plantumlFormat.serialize(diagramOfView(workspace, view.id)))
      } catch {
        // A view the writer refuses in words has no text.
      }
    }
  }
  const all = [...texts]
  const step = Math.max(1, all.length / most)
  return Array.from({ length: Math.min(all.length, most) }, (_, n) => all[Math.floor(n * step)]!)
}

type Random = () => number
const chance = (random: Random, of: number) => random() < of
const some = <T>(random: Random, most: number, make: () => T): T[] => Array.from({ length: Math.floor(random() * (most + 1)) }, make)

const PLAIN = ['Order', 'Shop', 'Shelf', 'A', 'B', 'C', 'Till', 'Bank', 'Oven', 'Cart', 'x_y', 'A1'] as const
const IDS = [...PLAIN, 'a', 'net.shop.Cart', 'net.shop.Order', 'net.shop', 'Oven.Cold', 'Oven.Cold.Deep', 'über', '日本', 'State', 'Queue', 'Object', 'Note', 'N1', '$x', 'a-b', "it's", 'x/y', '1st', '.a', 'a.', 'a..b', 'List<T>', 'Map<K, V>', 'constructor', 'toString', '__proto__', 'box', 'note1', 'o', 'x', '𝒳y', 'ORDER', 'order', 'Initial', 'end', 'Ⅷ'] as const
const QUOTED = ['Long name', 'Order', 'two\\nlines', 'a <b>bold</b> word', 'A : B', 'x : Order', 'Shop [2]', '**bold**', '<$cart> Cart', '<&star> Fav', '', ' ', '//it//', 'a "b', '日本語', 'net.shop.Cart', 'say <<it>>', 'über uns', 'C:\\\\dir', 'x'.repeat(90)] as const
const COLOURS = ['#red', '#LightBlue', '#ADD8E6', '#back:pink;line:red', '#pink;line:green;text:blue', '#line.dashed', '#fff', '#000', '#808080', '##red', '##[dashed]blue', '#red|blue', '#red-green', '#back:', '#nope', '#a', '#abcd', '#12345678', '#text:red', '#white', '#palegreen', '#', '#;line:red', '#yellow;back:green', '#business', '#red/blue', '#CC\\blue', '#transparent', '#abc'] as const
const TEXTS = ['places', 'uses it', 'a [HTTPS]', '<<include>>', '<<extend>> (point) later', '<<extend>> () later', '<<use>> later', '<<import>>', '<<access>> x', '<<merge>>', '<<deploy>>', '<<manifest>>', '<<delegate>> d', '<<apply>>', '<<constructor>>', '<< Include >>', '> reads', 'reads <', '<', '> ', '"quoted"', '**bold** it', '//italic// it', '""mono""', '__under__', '~~wave~~', '<color:red>red</color>', '<size:14>big</size>', '<b></b>', 'one\\ntwo', 'see https://a.org//b//c', '[[https://a.org the help]]', '[[https://a.org]]', '[[https://a.org{tip} help me]] now', '<$cart>', '<&star>', '<img:x.png>', '[only]', 'x []', 'x [ ]', '[a] b [c]', '', ' ', 'include', 'extends (p) x', 'extend', 'includes', 'über 日本 😀', "it's", 'x ; y', '#red', '{a}', 'a : b', '**', '****', '** x **', '//', '////', '<<x', 'x>>', 'tab\there', 'x\u2028y', ' '] as const
const TAME = ['places', 'pays', 'uses it', 'two\\nlines', 'reads [HTTPS]', '**bold** it', '<<include>>', 'opens', 'closes at night'] as const
const STEREOTYPES = ['<<service>>', '<<Entity>>', '<<interface>>', '<<enumeration>>', '<<dataType>>', '<< (S,#FF7700) Singleton >>', '<<(S,red)>>', '<<a, b>>', '<<$cart>>', '<< >>', '<<abstract>>', '<<component>>', '<<executionEnvironment>>', '<<port>>', '<<actor>>', '<<database>>', '<<node>>', '<<Folder>>', '<<x>> <<y>>'] as const
const STEREOTYPES_ODD = ['<<constructor>>', '<<__proto__>>', '<<x', '<<x>', '<<(>>', '<<(a>>', '<<é>>', '<<x>><<x>>', '<<toString>>'] as const
const STATE_STEREOTYPES = ['<<choice>>', '<<fork>>', '<<join>>', '<<history>>', '<<history*>>', '<<entryPoint>>', '<<exitPoint>>', '<<start>>', '<<end>>', '<<Terminate>>', '<<x>>', '<<fork>> <<x>>', '<<x>> <<end>>'] as const

interface Pools {
  /** A name of the few this text knows, or any. */
  id: () => string
  /** A name as an end of a line may be written: in quotes too. */
  name: () => string
  quoted: () => string
  text: () => string
  colour: () => string
  stereotype: () => string
  /** Whether something odd is wanted here. */
  odd: (of?: number) => boolean
}

function poolsOf(random: Random, wild: boolean): Pools {
  const few = wild ? some(random, 6, () => pick(random, IDS)) : some(random, 4, () => pick(random, PLAIN))
  const ids = [...few, 'A', 'Order']
  const odd = (of = 0.1) => wild && chance(random, of)
  const id = () => (chance(random, 0.9) ? pick(random, ids) : pick(random, wild ? IDS : PLAIN))
  const quoted = () => `"${odd(0.8) ? pick(random, QUOTED) : pick(random, ['Long name', 'Order', 'two\\nlines', 'Baker shop'])}"`
  return {
    id,
    quoted,
    name: () => (chance(random, 0.08) ? quoted() : id()),
    text: () => (odd(0.6) ? pick(random, TEXTS) + (chance(random, 0.1) ? pick(random, TEXTS) : '') : pick(random, TAME)),
    colour: () => (odd(0.6) ? pick(random, COLOURS) : pick(random, ['#red', '#LightBlue', '#ADD8E6', '#back:pink;line:red'])),
    stereotype: () => (odd(0.12) ? pick(random, STEREOTYPES_ODD) : pick(random, STEREOTYPES)),
    odd,
  }
}

/** A line of the preprocessor, a comment, or one that only says how a diagram looks. */
const LOOKS = [
  'skinparam handwritten true', 'skinparam class {\n BackgroundColor red\n Font {\n size 12\n }\n}', 'skin rose', 'hide empty members', 'show methods', 'remove @unlinked', 'restore A', 'left to right direction', 'top  to  bottom direction', 'scale 1.5', 'caption Fig. 1', 'center caption x', 'mainframe x',
  'allowmixing', 'allow_mixing', 'newpage', 'newpage A title', 'autonumber', 'autonumber 10 5', 'legend\n one\nendlegend', 'legend right\n x\nend legend', 'top left legend\n|= a |\nendlegend', 'header\n x\nendheader', 'center footer\n x\nend footer', 'header Shop', 'right footer Page %page%', '<style>\n class { x }\n</style>', '<style> x </style>', 'sprite $cart [8x8/16] {\n 00\n 11\n}', 'sprite $x img.svg', 'sprite $y {x}',
  'title The shop', 'title: The shop', 'title\n Two\n lines\nend title', 'title\nend title', 'title one\\ntwo', 'title **bold**', 'Title x',
  "' a comment", "/' one '/", "/' two\nlines '/", "/' a '/ /' b '/", '```', '!theme plain', '!theme "x" from https://a.org', '!include a.puml', '!include <aws/common>', '!includeurl https://a.org', '!import x.zip', '!pragma teoz true', '!log x', '!assert 1', '!$x = "Order"', '!$name ?= Shop', '!global $x = \'a\'', '!local $y=1', '!define SHOP Shop', '!define NONE', '!define BIG(a) class a', '!define TWO(a, b="x") a -> b', '!define 1x y', '!undef SHOP', '!definelong X\n a\n!enddefinelong',
  '!procedure $row($n, $kind="x")\n$n --> A\n!endprocedure', '!procedure $say()\nnote "hi" as N9\n!endprocedure', '!unquoted procedure $u($a)\n$a : x\n!end procedure', '!function $f($a)\n!return $a\n!endfunction', '!function $twice($a) !return $a + $a', '!final function $g() !return 1', '!procedure nothing\n x\n!endprocedure',
  '!ifdef SHOP\nA -> B\n!else\nB -> A\n!endif', '!ifndef SHOP\nA -> B\n!endif', '!if ($x == 1)\nA -> B\n!elseif 2\nC -> A\n!else\n!endif', '!ifdef NOPE\nnonsense here\n!elseif x\nA --> B\n!endif',
] as const
const CALLS = ['$row(Order)', '$row("Shop", 3)', '$row()', '$say()', '$u(A)', 'BIG(Shop)', 'TWO(A, B)', 'TWO("a, b", (c, d))', 'BIG()', '$name --> A', 'SHOP --> A', 'A --> $x', 'NONE A --> B', '$f(1)', '$nope(1)'] as const

/** The preprocessor used as people use it: a name, a macro, a procedure or a condition round lines of the kind, and the calls of it. */
function preprocessed(random: Random, line: () => string): string[] {
  const [one, two] = [line(), line()]
  return pick(random, [
    () => [`!procedure $twice($n, $m="x")`, one, '$n', two, '!endprocedure', `$twice("${line().replace(/"/g, '')}")`],
    () => ['!procedure $all()', one, two, '!endprocedure', '$all()', ...(chance(random, 0.3) ? ['$all()'] : [])],
    () => ['!unquoted procedure $u($a)', '$a', '!end procedure', `$u(${line()})`],
    () => [`!define ONE ${one}`, 'ONE'],
    () => ['!define SAY(a) a', `SAY(${line()})`],
    () => ['!define GONE', `GONE ${one}`],
    () => ['!definelong LONG(x)', one, 'x', '!enddefinelong', `LONG(${two})`],
    () => [`!$line = "${one.replace(/"/g, "'")}"`, '$line'],
    () => ['!define YES', `!${pick(random, ['ifdef', 'ifndef'])} ${pick(random, ['YES', 'NO'])}`, one, ...(chance(random, 0.6) ? ['!else', two] : []), '!endif'],
    () => ['!if ($x == 1)', one, '!elseif (%true())', two, '!endif'],
    () => ['!function $f($a) !return $a', '!function $g($a)', '!return $a', '!endfunction', one],
    () => ['!procedure $in($n)', '$n', '!endprocedure', '!procedure $out($n)', '$in($n)', two, '!endprocedure', `$out(${line().replace(/[(),]/g, '')})`],
  ])()
}
const LOOKS_ODD = ['!else', '!endif', '!elseif 1', '!if 1', '!ifdef X', 'title\n x', 'legend\n x', 'header\n', '<style>', 'sprite $x {', 'skinparam x {', "/' open", '!procedure $p()', '!definelong X', '!include <C4/C4_Context>', '!include https://x.org/C4_Container.puml', 'Person(a, "A")', 'LAYOUT_WITH_LEGEND()', 'Rel(a, b, "x")', '!procedure $a()\n$a()\n!endprocedure\n$a()', '!procedure $b()\n$b()\n$b()\n!endprocedure\n$b()', '(*) --> "First"', '--> (*top)', '!define a( b', '!', '!!', '@enduml', '@startuml\nA -> B\n@enduml', '!procedure $r($a, $a=2, =3)\n$a\n!endprocedure\n$r(1)', '!define ()x y', '!$x=$x$x', 'AWS(a, b)', 'Business_Actor(a, "b")', 'legend endlegend', '!$ = 3', '!define A Shop', '!define Order'] as const

/** A text of a kind with what any may have: a fence, comments, the preprocessor, looks, a title, tags, line ends. */
function framed(random: Random, pools: Pools, lines: string[], line: () => string): string {
  const looks = some(random, chance(random, 0.4) ? 4 : 0, () => (pools.odd(0.05) ? pick(random, LOOKS_ODD) : pick(random, LOOKS)))
  const calls = looks.length > 0 && pools.odd(0.12) ? some(random, 3, () => pick(random, CALLS)) : []
  const all = [...lines]
  for (const look of looks) all.splice(chance(random, 0.6) ? 0 : Math.floor(random() * (all.length + 1)), 0, look)
  all.push(...calls, ...(chance(random, 0.12) ? preprocessed(random, line) : []))
  /** A line as another hand writes it: its words in capitals, its blanks doubled or left out. */
  const otherwise = (line: string) =>
    pick(random, [
      () => line.replace(/^\s*[a-z]+(?: [a-z]+)?/, (words) => words.toUpperCase()),
      () => line.replace(/\b[a-z]+\b/g, (word) => (chance(random, 0.3) ? word[0]!.toUpperCase() + word.slice(1) : word)),
      () => line.replace(/ /g, () => pick(random, [' ', '  ', '\t'])),
      () => line.replace(/ (?=[^\w])|(?<=[^\w]) /g, () => (chance(random, 0.5) ? '' : ' ')),
      () => line.replace(/(?<=\w)(?=[^\w\s])|(?<=[^\w\s])(?=\w)/g, () => (chance(random, 0.2) ? ' ' : '')),
    ])()
  const inside = all.map((said) => {
    const line = pools.odd(0.05) ? otherwise(said) : said
    const indent = pick(random, ['', '  ', '    ', '\t'])
    const after = pools.odd(0.025) ? pick(random, ['  ', " /' why '/", ' $tag', ' $a $b', ' \\', '\\\n  more', ' {', ';', ' [[https://a.org x]]', ' <&star>', "'"]) : ''
    const before = pools.odd(0.01) ? pick(random, ["/' x '/ ", "' ", '& ']) : ''
    return `${indent}${before}${line}${after}`
  })
  const start = pools.odd(0.03) ? pick(random, ['@startuml shop.png', '@StartUML', ' @startuml', '@startmindmap', '@start', '@startuml(id=x)', "/' x '/ @startuml", '', '@startjson']) : '@startuml'
  const end = pools.odd(0.05) ? pick(random, ['', '@enduml\n@startuml\nA -> B\n@enduml', '@end', '@enduml x', '@endfoo']) : '@enduml'
  let text = [...(pools.odd(0.06) ? [pick(random, ["' a note", 'Some words', '', "/' x\ny '/"])] : []), start, ...inside, end].join('\n') + pick(random, ['', '\n', '\n\n'])
  if (chance(random, 0.04)) text = `\`\`\`plantuml\n${text}\n\`\`\``
  if (chance(random, 0.06)) text = text.replace(/\n/g, '\r\n')
  return text
}

/** A note in any of its forms, on one of `targets`. */
function noteOf(random: Random, pools: Pools, target: () => string): string {
  const { text, colour, odd } = pools
  const tint = () => (chance(random, 0.2) ? ` ${colour()}` : '')
  const body = () => some(random, 3, () => text() || 'x').join('\n')
  const constraint = () => pick(random, ['{inv: self.n > 0}', '{context Order\\ninv small: self.n < 9}', '{}', '{ }', '{x}', `{${'long '.repeat(24)}}`])
  const said = () => (chance(random, 0.12) ? constraint() : text())
  return pick(random, [
    () => `note ${pick(random, ['left', 'right', 'top', 'bottom'])} of ${target()}${tint()} : ${said()}`,
    () => `note ${pick(random, ['left', 'right', 'top', 'bottom', 'Left'])}${tint()} : ${said()}`,
    () => `note ${pick(random, ['left', 'right'])} of ${target()}${tint()}\n${chance(random, 0.15) ? constraint() : body()}\n${pick(random, ['end note', 'endnote', 'End Note'])}`,
    () => `note over ${target()}${chance(random, 0.5) ? `, ${target()}` : ''}${tint()} : ${said()}`,
    () => `note "${pick(random, ['Mind it', 'two\\nlines', '{inv: self.x > 1}', ...(odd() ? ['a \\"b\\" c', ''] : [])])}" as ${pick(random, ['N1', 'N2', target()])}${tint()}`,
    () => `note as ${pick(random, ['N1', 'N2'])}${tint()}\n${body()}\nend note`,
    () => `note on link${tint()} : ${said()}`,
    () => `note ${pick(random, ['right', 'left'])} on link${tint()}\n${chance(random, 0.3) ? constraint() : body()}\nend note`,
    () => `${pick(random, ['hnote', 'rnote'])} over ${target()} : ${said()}`,
    () => `note across : ${said()}`,
    () => `floating note ${pick(random, ['left', 'right'])} : ${said()}`,
    ...(odd() ? [() => pick(random, ['note', 'note left of', 'note of A : x', 'note A : x', 'note left of A::b : x', 'note "x', 'note "x" as', 'note as', 'note left of A\nx', 'note right of "Long name" : x', 'note link : x', 'note left of A , : x', 'note over', 'note bottom of A #red', 'note left of N1 : on a note', 'end note'])] : []),
  ])()
}

// --- a class diagram, with objects and packages.

const MEMBERS = [
  '+name : String', '-String id', '#total() Money', '~items', '+place(item : Item, inout n : int = 3) : Order', 'int age()', '+int age(String unit)', 'List<String> names()', '{static} int count', '{abstract} void run()', '+{abstract} run()', '- {static} x : int', '{field} odd (thing)', '{method} odd thing', 'RED', 'GREEN,', 'BLUE;', 'MAX(3)', 'too many words here', 'x : int {readOnly, ordered}', 'f() : int {query}', 'f() : int {query, x}', '* id : int <<PK>>', '*id', '<<FK>> shop_id', '«id» n : int', 'x : int <<a>> <<b>>', '<<only>>', '--', '..', '==', '__', '-- secret --', '.. more ..', '== x', '+/total : Money [0..1] = 0', '"odd name" : int', '()', '+', 'a = 3', 'price = 3 {x}', 'x[1..*]', 'über : Straße', 'void f(int a, int b) {x}', 'boolean is?', 'f(x: Map<string, int>, y)', '{static} {abstract} f()', '{classifier} n', '{field}', '{method} {field} x', 'public int x', '+ ', '* * x', '𝒳 : int', 'a => b', 'London *-> UK', 'x *--> y', 'k =>',
] as const
const HEADS = ['<|', '*', 'o', '<', '', '', '', '^', 'x', '#', '+', '}', '||', '}o', '|o', '}|', '0', '()', '(', ')', '<<', '<||', '(0)', '0)'] as const
const TAILS = ['|>', '*', 'o', '>', '>', '', '', '^', 'x', '#', '+', '{', '||', 'o{', 'o|', '|{', '0', '()', '(', ')', '>>', '||>', '(0', '0('] as const
const BODIES = ['--', '--', '..', '-', '.', '---', '==', '~~', '-up-', '.down.', '-[#red]-', '-[#red,dashed]-', '-[hidden]-', '-[bold]-', '.[#blue].', '-l-', '-[thickness=4]-', '-[dotted]->', '-[#line:green;line.bold]-', '-[#nope]-', '..left..', '-right[#red]-', '-(0-', '-0)-', '-(0)-', '-0-', '-()-', '-(-'] as const

/** A line between two things: `Order "1" *-- "0..*" Line : has`. */
function lineOf(random: Random, pools: Pools, end: () => string): string {
  const { text, odd } = pools
  const many = () => (chance(random, 0.2) ? ` "${pick(random, ['1', '0..1', '*', '1..*', '1\\nowner', 'owner', 'a\\nb\\n2', 'n', '', ' ', '0 .. *', '1..x'])}"` : '')
  const qualifier = () => (chance(random, 0.04) ? ' [code]' : '')
  const plain = chance(random, 0.6)
  const arrow = plain
    ? pick(random, ['-->', '--', '..>', '..|>', '--|>', '<|--', '<|..', '*--', 'o--', '<--', '<..', '..', '-->', '->', '<-', '--*', '--o', '-up->', '-[#red,dashed]->', '-[hidden]->', '--()', '()--', '-(', '--(', ')--', '-0)-', '-(0-', '<-->', '<<--', '-->>', '-->x', '=>', '==>', '~~>', '||--o{', '}|..|{', '#--', '--+', 'x-->', '-[bold]->'])
    : `${pick(random, HEADS)}${pick(random, BODIES)}${pick(random, TAILS)}`
  const gap = odd(0.08) ? '' : ' '
  const after = chance(random, 0.06) ? ` ${pick(random, ['#red', '#red;line.dashed', '#line:red;text:blue', '#blue;line.bold', '#green;line.dotted'])}` : ''
  return `${end()}${qualifier()}${many()}${gap}${arrow}${many()}${gap}${qualifier() && '[id] '}${end()}${after}${chance(random, 0.45) ? `${pick(random, [' : ', ': ', ' :', ':'])}${text()}` : ''}`
}

const CLASS_WORDS = ['class', 'class', 'class', 'abstract class', 'abstract', 'interface', 'enum', 'annotation', 'entity', 'exception', 'struct', 'protocol', 'metaclass', 'stereotype', 'record', 'dataclass', 'circle', 'diamond', 'Class', 'abstract  class'] as const
const CLASS_ODD = ['class', 'class {', '}', '{', 'class "x', 'class A B', 'class A as', 'class A [', 'class A {x', 'class A : B', 'package {', 'package A [', 'package A { x }', 'object', 'object A : B : C', 'object "o : " as p', 'object ": Order"', 'json x', 'json $x {', 'A : ', ': x', 'A - B - C', '<> ', '(A, B) ..', '(A,B) C', 'together', 'set separator', 'nonsense here', 'class A<<x>>{', 'class A extends', 'class A extends B extends C implements D, , E {', 'interface A implements B', 'map M => x', 'A::b --> C::d', 'A::b::c --> C', '"A"::b --> C', 'A <|--|> B', 'class A {}', 'class A { x; y }', 'package a.b.c.', 'class net..x', 'enum E { A, B ,C }', 'component X', 'package "" {\n}'] as const

function classDiagram(random: Random, pools: Pools): string[] {
  const { id, name, quoted, text, colour, stereotype, odd } = pools
  const member = () => (chance(random, 0.9) ? pick(random, MEMBERS) : text() || 'x')
  const naming = () => pick(random, [id, id, id, () => `${quoted()} as ${id()}`, () => `${id()} as ${quoted()}`, quoted, () => `${id()} as ${id()}`, () => `${quoted()} as ${quoted()}`])()
  const tail = () => `${chance(random, 0.2) ? ` ${stereotype()}` : ''}${chance(random, 0.12) ? ` ${colour()}` : ''}${chance(random, 0.12) ? ` extends ${id()}${chance(random, 0.3) ? `, ${id()}` : ''}` : ''}${chance(random, 0.1) ? ` implements ${id()}` : ''}${chance(random, 0.04) ? ' $tag' : ''}`
  const body = (make: () => string) => (chance(random, 0.12) ? [` { ${some(random, 3, make).join(pick(random, ['; ', ', ', ' ;']))} }`] : [' {', ...some(random, 6, make), '}'])
  const withBody = (head: string, make: () => string): string[] => {
    if (chance(random, 0.45)) return [head]
    const [first, ...rest] = body(make)
    return [head + first!, ...rest]
  }
  const klass = () => withBody(`${pick(random, CLASS_WORDS)} ${naming()}${tail()}`, member)
  const instance = () => {
    const map = chance(random, 0.3)
    const titled = () => (chance(random, 0.4) ? `"${pick(random, ['o', 'order1', '', 'a b'])} : ${pick(random, ['Order', 'Shop ', ''])}" as ${id()}` : naming())
    return withBody(`${map ? 'map' : 'object'} ${titled()}${chance(random, 0.15) ? ` ${stereotype()}` : ''}${chance(random, 0.1) ? ` ${colour()}` : ''}`, () => (map ? pick(random, ['UK => London', 'USA *--> Washington', 'a => ', 'x']) : pick(random, ['total = 42', 'name = "x"', 'open', 'a = b = c', '= 3', '--', 'x : int = 3'])))
  }
  const end = () => (odd(0.08) ? `${name()}::${pick(random, ['id', 'x y', 'über'])}` : name())
  const block = (depth: number): string[] =>
    some(random, depth === 0 ? 8 : 3, () => {
      if (depth < 3 && chance(random, 0.14)) {
        const head = chance(random, 0.12) ? 'together' : `${pick(random, ['package', 'namespace'])} ${naming()}${chance(random, 0.3) ? ` ${chance(random, 0.6) ? pick(random, ['<<Database>>', '<<Node>>', '<<Cloud>>', '<<Frame>>', '<<Rectangle>>', '<<Folder>>', '<<layer>>']) : stereotype()}` : ''}${chance(random, 0.12) ? ` ${colour()}` : ''}`
        return [`${head} {`, ...block(depth + 1), '}']
      }
      const roll = random()
      if (roll < 0.33) return klass()
      if (roll < 0.42) return instance()
      if (roll < 0.75) return [lineOf(random, pools, end)]
      if (roll < 0.87) return [noteOf(random, pools, () => (odd(0.08) ? `${id()}::x` : name()))]
      return pick(random, [
        () => [`${name()} : ${chance(random, 0.2) ? stereotype() : member()}`],
        () => [`(${name()}, ${name()}) ${pick(random, ['..', '--', '.'])} ${name()}`],
        () => [`${name()} ${pick(random, ['..', '-'])} (${name()}, ${name()})`],
        () => [`<> ${id()}`],
        () => [`N1 ${pick(random, ['..', '--', '-->'])} ${name()}`],
        () => [`${name()} .. N2`],
        () => ['json J {', '"a": {"b": 1}', '}'],
        () => [`set ${pick(random, ['separator none', 'namespaceSeparator ::', 'separator .', 'separator NONE', 'separator /'])}`],
        () => [`package ${id()}`],
      ])()
    }).flat()
  const lines = [...klass(), ...block(0)]
  if (odd(0.25)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, CLASS_ODD))
  return lines
}

// --- a use case, component or deployment diagram.

const DESCRIPTION_WORDS = ['actor', 'actor/', 'person', 'usecase', 'usecase/', 'component', 'component', 'interface', 'port', 'portin', 'portout', 'node', 'artifact', 'package', 'boundary', 'control', 'entity', 'folder', 'cloud', 'database', 'storage', 'queue', 'file', 'card', 'hexagon', 'collections', 'circle', 'label', 'rectangle', 'rectangle', 'frame', 'agent', 'stack', 'action', 'process', 'Component'] as const
const DESCRIPTION_ODD = ['component', '[', '[Web', '(Pay', ':User', '()', '() "x', 'component A {x}', 'component A : b', 'actor A [', 'component A [\n x', 'class A {\n x', 'constructor {\n}', 'Constructor{\n[A]\n}', '}', '{', 'cloud', 'cloud{\n}', 'usecase UC as "a\nb"', 'usecase "a\nb\nc" as UC', 'usecase UC as "a\nb', 'nonsense here', 'A #red', 'A as', 'A as "x', '"x" as (y) #red', '[a] as [b]', ':a:/ as b', '(x)/', 'component P {\nport Q\n}\ncomponent Q', '[A] --> [B] --> [C]', 'A --> ', 'component A <<port>>', 'rectangle R <<port>>', '[x] as "a : b"', '() I - [C]', '[C] -( I', '"q" << Human >>', 'interface', 'port p', 'port "p : T [1]"', 'port " : T"', 'package A {\nA --> B\n}', 'component A {\ncomponent A {\n}\n}', 'component A {\ncomponent B\n}\ncomponent B {\ncomponent A\n}', 'port P {\ncomponent B\n}\ncomponent B {\nport P\n}', 'port P {\nportin Q\n}\nportout Q {\nport P\n}', 'package A {\nP --> [Q]\ncomponent B {\nport P\n}\nnode C {\n[D]\n}\n}\nnote left of P : x', 'package A {\nport P\n}\ncomponent B {\nport P\n}\nnode P', 'node N {\ncomponent B {\nport P\n}\n}\nport P {\nnode Q\n}\nnote left of Q : x', 'note "x" as N1\ncircle N1'] as const

function description(random: Random, pools: Pools): string[] {
  const { id, quoted, colour, stereotype, odd } = pools
  const bracketed = () => pick(random, [() => `[${id()}]`, () => `(${id()})`, () => `:${id()}:`, () => `[Long name]`, () => '(Bake bread)', () => ':Main Baker:'])()
  const name = () => pick(random, [id, id, id, bracketed, bracketed, quoted, () => `() ${id()}`, () => '() "Pay in"'])()
  const naming = () => pick(random, [id, id, id, () => `${quoted()} as ${id()}`, () => `${id()} as ${quoted()}`, quoted, () => `${bracketed()} as ${id()}`, () => `"${pick(random, ['engine : Engine [2]', 'p : IPort', 'x : [3]', 'a : b : c', 'e : E [ 0 .. 1 ]'])}" as ${id()}`, () => `${id()} as ${bracketed()}`])()
  const tail = () => `${chance(random, 0.2) ? ` ${stereotype()}` : ''}${chance(random, 0.12) ? ` ${colour()}` : ''}${chance(random, 0.03) ? ' $tag' : ''}`
  const block = (depth: number): string[] =>
    some(random, depth === 0 ? 9 : 4, () => {
      const roll = random()
      if (depth < 4 && roll < 0.18) return [`${pick(random, DESCRIPTION_WORDS)} ${naming()}${tail()} {`, ...block(depth + 1), '}']
      if (depth < 4 && roll < 0.21) return [`${pick(random, ['cloud', 'node', 'database', 'package', 'rectangle', 'Frame'])} {`, ...block(depth + 1), '}']
      if (roll < 0.42) return [`${pick(random, DESCRIPTION_WORDS)} ${naming()}${tail()}`]
      if (roll < 0.5) return [`${bracketed()}${chance(random, 0.1) ? '/' : ''}${chance(random, 0.4) ? ` as ${id()}` : ''}${tail()}`]
      if (roll < 0.54) return [`() ${chance(random, 0.5) ? id() : quoted()}${chance(random, 0.3) ? ` as ${id()}` : ''}${tail()}`]
      if (roll < 0.58) return [`${pick(random, [id(), quoted()])} ${pick(random, [`as ${id()}`, stereotype(), colour(), `as ${bracketed()}`])}`]
      if (roll < 0.61) return [`${pick(random, ['component', 'rectangle', 'usecase', 'card'])} ${id()} [`, ...some(random, 3, () => pick(random, ['One', '----', 'two **bold**', ''])), ']']
      if (roll < 0.64) return [`${pick(random, ['class', 'enum', 'abstract class', 'class'])} ${id()} {`, ...some(random, 4, () => pick(random, MEMBERS)), '}']
      if (roll < 0.9) return [lineOf(random, pools, name)]
      if (roll < 0.93) return [`N1 .. ${name()}`]
      return [noteOf(random, pools, name)]
    }).flat()
  const lines = [chance(random, 0.7) ? `${pick(random, ['[Web]', '(Pay)', ':User:', 'component Order', 'actor A', 'node Order', 'usecase A', 'artifact A', 'cloud A'])}` : lineOf(random, pools, name), ...block(0)]
  if (odd(0.25)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, DESCRIPTION_ODD))
  return lines
}

// --- an activity, in the new syntax.

const ACTIVITY_ODD = [':open', ':', ':;', ': ;', 'if (x) then', 'if (x)', 'endif', 'else', 'elseif (x) then', 'endswitch', 'case (x)', 'endwhile', 'repeat while (x)', 'repeat while', 'backward :x;', 'break', 'fork again', 'end fork', 'end merge', 'split again', 'end split', '}', 'end group', 'partition {', 'partition x', '| |', '||', '|x', '|x|', '()', '( )', '(A', 'group', 'group {', 'label', 'goto', 'nonsense here', '->', '--', '- ', '**', '* ', '-> ;', 'detach', 'start start', ':a; :b;', ':ref ;', ':ref x; <<procedure>>', ':sd ;', 'switch (x)', 'while (x)', 'fork', 'split', 'repeat', 'if (x) then (y)\nelse\nelse\nendif', 'if (a) then\nelse\nelseif (b) then\nendif', 'partition x {'] as const

function activity(random: Random, pools: Pools): string[] {
  const { colour, odd } = pools
  const words = () => (odd(0.02) ? 'a;\nb' : odd(0.4) ? pick(random, TEXTS) : pick(random, ['Bake', 'Buy flour', 'Sell bread', 'Read the <b>price</b>', 'one\ntwo', '- a\n- b', 'Pack\\nit']))
  const guard = () => (chance(random, 0.7) ? ` (${pick(random, ['yes', 'no', '[paid]', 'x > 1', '', '[]', 'a (b)', '**y**'])})` : '')
  const step = () => {
    const stereotype = chance(random, 0.12) ? pick(random, [' <<procedure>>', ' <<object>>', ' <<input>>', '<<Procedure>>', ' << >>', ' <<save>>']) : ''
    return `${chance(random, 0.1) ? colour().replace(/:.*/, '') : ''}:${chance(random, 0.12) ? pick(random, ['ref Checkout', 'sd Refund', 'ref  Pay\nmore\nlines', 'sd x']) : words()}${pick(random, [';', ';', ';', ';', ';', '|', '>', '<', '/', '}', ']', '\\'])}${stereotype}`
  }
  const arrow = () => pick(random, ['-> next;', '->', '--> then', '-[#red]-> x;', '-[#blue,dashed]-> y;', '-[hidden]->', '-[bold]->', '-> [ready] go;', '-> [ready];', '-[dotted]-> z', '-[dashed]->', '-> **bold**;', '-[#nope]->', '-[#green;line.dashed]->', '->;', '-> [ ] x;', '-[#red]-> [ok] go;'])
  const ask = () => pick(random, ['open?', 'x > 1', '', 'a (b)', 'Is **it**?', 'flour?'])
  const block = (depth: number): string[] =>
    some(random, depth === 0 ? 7 : 3, (): string[] => {
      const roll = random()
      if (depth < 4 && roll < 0.3)
        return pick(random, [
          () => [`if (${ask()})${chance(random, 0.15) ? ` ${pick(random, ['is', 'equals'])} (${ask()})` : ''} then${guard()}`, ...block(depth + 1), ...some(random, 2, () => [`${chance(random, 0.2) ? '(no) ' : ''}${pick(random, ['elseif', 'else if'])} (${ask()})${chance(random, 0.8) ? ` then${guard()}` : ''}`, ...block(depth + 1)]).flat(), ...(chance(random, 0.7) ? [`else${guard()}`, ...block(depth + 1)] : []), pick(random, ['endif', 'end if'])],
          () => [`switch (${ask()})`, ...some(random, 3, () => [`case (${ask()})`, ...block(depth + 1)]).flat(), 'endswitch'],
          () => [`while (${ask()})${chance(random, 0.6) ? ` is${guard() || ' (y)'}` : ''}`, ...block(depth + 1), ...(chance(random, 0.15) ? ['backward :again;'] : []), ...(chance(random, 0.15) ? ['break'] : []), `${pick(random, ['endwhile', 'end while'])}${guard()}`],
          () => [chance(random, 0.2) ? 'repeat :first;' : 'repeat', ...block(depth + 1), ...(chance(random, 0.25) ? [`backward ${step().replace(/^#[^:]*/, '')}`] : []), `repeat while (${ask()})${chance(random, 0.6) ? ` is${guard() || ' (y)'}` : ''}${chance(random, 0.4) ? ` not${guard() || ' (n)'}` : ''}`],
          () => ['fork', ...block(depth + 1), ...some(random, 2, () => ['fork again', ...block(depth + 1)]).flat(), pick(random, ['end fork', 'endfork', 'end merge', 'end fork {or}'])],
          () => ['split', ...block(depth + 1), ...some(random, 2, () => ['split again', ...block(depth + 1)]).flat(), 'end split'],
          () => [`partition ${pick(random, ['Shop', '"The shop"', '#red Shop', 'Shop #LightBlue', '#ADD8E6 "x"', '#fff Shop'])} {`, ...block(depth + 1), '}'],
          () => [pick(random, ['group Baking', 'package x {', 'rectangle "x" {', 'card y {']), ...block(depth + 1), pick(random, ['end group', '}'])],
        ])()
      if (roll < 0.75) return [step()]
      if (roll < 0.84) return [arrow()]
      return pick(random, [
        () => ['stop'], () => ['end'], () => ['kill'], () => ['detach'], () => [chance(random, 0.1) ? 'break' : 'end'],
        () => [`label ${pick(random, ['here', 'there'])}`], () => [`goto ${pick(random, ['here', 'there', 'here;'])}`],
        () => [`label ${pick(random, ['here', 'there'])}`, 'goto here'],
        () => [`(${pick(random, ['A', 'B'])})`], () => ['(A)'],
        () => [`|${pick(random, ['Sales', 'Baker', '#palegreen|b', 'b', '#red|c'])}|${chance(random, 0.3) ? ' Long name' : ''}`],
        () => [pick(random, ['- Bake', '* Bake', '** Pay', '*** x', '-Sell', '* **bold**'])],
        () => [noteOf(random, pools, pools.id)],
      ])()
    }).flat()
  const lines = [...(chance(random, 0.7) ? ['start'] : []), step(), ...block(0), ...(chance(random, 0.6) ? ['stop'] : [])]
  if (odd(0.25)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, ACTIVITY_ODD))
  return lines
}

// --- a sequence diagram.

const PARTICIPANTS = ['participant', 'participant', 'actor', 'boundary', 'control', 'entity', 'database', 'collections', 'queue', 'Participant', 'create participant', 'create actor', 'create database'] as const
const SEQUENCE_ARROWS = ['->', '->', '->', '-->', '-->', '->>', '-->>', '<-', '<--', '<<-', '<->', '-\\', '-/', '-\\\\', '-//', '\\\\-', '//--', '->x', '->o', 'x<-', 'o<-', 'o->', '-[#red]>', '-[#red,dashed]->', '<[#blue]-', '--[#red]>', '->(10)', '<<-->>', '<-o', '-\\\\o', '-x', '[#red]->'] as const
const SEQUENCE_ODD = ['A - B : x', 'A -- B', '->', '-> ', 'A', 'A -> B -> C', '[-> ]', '[ -> [', '? -> ?', 'participant', 'participant A {', 'participant A : x', 'participant A [', 'create', 'create A B', 'activate', 'activate A B', 'destroy', 'return', 'end', 'else', 'alt', 'ref over A', 'ref over', 'ref over A : ', 'ref over A B : x', 'group', 'loop 3', 'nonsense here', 'autoactivate', 'box', 'end box', 'note over A', '... ', '|||', '||45||', '||x||', '== x', '====', 'A - B', '- Open', 'A->B:', 'A..b -> C', 'A -> B ++ -- : x', 'A -> B ** : x', 'A -> B !! : x', '&', '& ', 'note "x" as N1\nN1 -> A : x', 'note "x" as N1\nref over N1 : x', 'participant A as "x', 'ref over A\n x\nend ref', 'end ref', 'A -> "B', 'par2 x\nend', 'Else x', 'A -> B as "x y" : z'] as const

function sequence(random: Random, pools: Pools): string[] {
  const { id, name, quoted, text, colour, stereotype, odd } = pools
  const end = () => (chance(random, 0.05) ? pick(random, ['[', ']', '?', '']) : name())
  const message = () => `${chance(random, 0.03) ? '& ' : ''}${end()}${pick(random, [' ', ' ', ''])}${pick(random, SEQUENCE_ARROWS)}${pick(random, [' ', ' ', ''])}${end()}${chance(random, 0.05) ? ` as ${chance(random, 0.7) ? id() : quoted()}` : ''}${chance(random, 0.12) ? pick(random, [' ++', ' --', ' **', ' !!', '++ #red', ' --++']) : ''}${chance(random, 0.85) ? ` : ${text()}` : ''}`
  const naming = () => pick(random, [id, id, () => `${quoted()} as ${id()}`, () => `${id()} as ${quoted()}`, quoted])()
  const declared = () => {
    const said = `${pick(random, PARTICIPANTS)} ${naming()}${chance(random, 0.12) ? ` order ${pick(random, ['1', '20', '-3', '0', '-0', '007'])}` : ''}${chance(random, 0.12) ? ` ${stereotype()}` : ''}${chance(random, 0.12) ? ` ${colour()}` : ''}`
    return chance(random, 0.06) ? [`${said} [`, ...some(random, 3, () => pick(random, ['=Title', '----', 'two **bold**'])), ']'] : [said]
  }
  const other = (): string[] =>
    pick(random, [
      () => [noteOf(random, pools, name)],
      () => [noteOf(random, pools, name)],
      () => [`${pick(random, ['activate', 'activate', 'deactivate', 'destroy', 'Activate'])} ${name()}${chance(random, 0.15) ? ' #red' : ''}`],
      () => [`return${chance(random, 0.7) ? ` ${text()}` : ''}`],
      () => [`create ${name()}`],
      () => [`ref${chance(random, 0.1) ? '#red' : ''} over ${name()}${chance(random, 0.4) ? `, ${name()}` : ''} : ${text()}`],
      () => [`ref over ${name()}`, 'Pay', ...some(random, 2, text), pick(random, ['end ref', 'endref'])],
      () => [pick(random, ['== Later ==', '...', '...5 minutes later...', '|||', '||45||', 'autoactivate on', 'autoactivate off', 'box "Shop" #LightBlue', 'end box'])],
    ])()
  const block = (depth: number): string[] =>
    some(random, depth === 0 ? 9 : 3, () => {
      if (depth < 4 && chance(random, 0.14)) {
        const guard = () => (chance(random, 0.7) ? ` ${pick(random, ['open', '[open]', '[]', '**x**', 'a [b]', text()])}` : '')
        const word = pick(random, ['alt', 'alt', 'opt', 'loop', 'par', 'par2', 'break', 'critical', 'group', 'Alt'])
        return [`${word}${chance(random, 0.12) ? `${pick(random, ['#red', '#Gold #LightBlue', ' #red'])}` : ''}${guard()}`, ...block(depth + 1), ...some(random, 2, () => [`else${guard()}`, ...block(depth + 1)]).flat(), pick(random, ['end', 'end', 'end', 'end group'])]
      }
      return chance(random, 0.72) ? [message()] : other()
    }).flat()
  const lines = [...some(random, 3, declared).flat(), message(), ...block(0)]
  if (odd(0.25)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, SEQUENCE_ODD))
  return lines
}

// --- a state diagram.

const TRANSITIONS = ['tick', 'tick [ready]', 'tick [ready] / count()', '/ go', '[x]', '[x] / y', 'a / b / c', 'a [b', 'a]b', '//morning// x', '**b** [c]', '[]', '/', 'x [ ] / ', '<b></b>', 'after(5 s)', ''] as const
const STATE_ODD = ['state', 'state {', '}', '{', '--', '||', 'state A [', 'state A { x }', 'state "x', 'state A B', 'state A as', 'A --|> B', 'A *-- B', '<--> B', 'A <--> B', 'A [q] --> B', 'A -0)- B', 'nonsense here', 'A : ', '[*] : x', '[H] --> [H*]', 'A[H] --> B', 'A.B[H*] --> B', 'note left of A[H][H*] : x', 'note left of [*] : x', 'state A <<constructor>>', 'frame F {', 'frame {\n}', 'node N as {\n}', 'note "x" as N1\nstate N1 <<foo>>', 'frame F {\n}\nstate F <<foo>>', 'state A.B.C', 'A.B.C.D --> E', 'state A.B as "x"', 'scale 350', 'state A {\n--\n--\n[*] --> B\n}', 'state A {\n}\nstate A {\nstate B\n--\nstate C\n}'] as const

function state(random: Random, pools: Pools): string[] {
  const { id, quoted, text, colour, odd } = pools
  const end = () => pick(random, [id, id, id, id, () => '[*]', () => '[*]', () => pick(random, ['[H]', '[H*]', `${id()}[H]`, `${id()}[H*]`]), quoted, () => `${id()}.${id()}`])()
  const transition = () => `${end()} ${pick(random, ['-->', '-->', '-->', '->', '--->', '-up->', '-[#red]->', '-[#red,dashed]->', '..>', '<--', '-[hidden]->', '-[bold]->', '--', '-[dotted]->', '<-'])} ${end()}${chance(random, 0.55) ? ` : ${chance(random, 0.8) ? pick(random, TRANSITIONS) : text()}` : ''}`
  const naming = () => pick(random, [id, id, id, () => `${quoted()} as ${id()}`, () => `${id()} as ${quoted()}`, quoted, () => `${id()}.${id()}`, () => `${id()} as ${id()}`])()
  const tail = () => `${chance(random, 0.25) ? ` ${chance(random, 0.85) ? pick(random, STATE_STEREOTYPES) : pools.stereotype()}` : ''}${chance(random, 0.1) ? ` ${colour()}` : ''}`
  const block = (depth: number): string[] =>
    some(random, depth === 0 ? 8 : 4, () => {
      const roll = random()
      if (depth < 4 && roll < 0.16) return [`state ${naming()}${tail()} {`, ...block(depth + 1), ...some(random, 2, () => [pick(random, ['--', '||', '-----']), ...block(depth + 1)]).flat(), '}']
      if (depth < 4 && roll < 0.2) return [`${pick(random, ['frame', 'rectangle', 'card', 'package', 'folder', 'node', 'cloud', 'database', 'Package'])} ${naming()}${chance(random, 0.2) ? ' <<x>>' : ''}${chance(random, 0.2) ? ` ${colour()}` : ''} {`, ...block(depth + 1), '}']
      if (roll < 0.35) return [`state ${naming()}${tail()}${chance(random, 0.2) ? ` : ${text()}` : ''}`]
      if (roll < 0.45) return [`${chance(random, 0.9) ? id() : quoted()} : ${text()}`]
      if (roll < 0.52) return [noteOf(random, pools, () => (chance(random, 0.1) ? '[*]' : id()))]
      return [transition()]
    }).flat()
  const lines = [transition(), ...block(0)]
  if (odd(0.25)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, STATE_ODD))
  return lines
}

// --- a timing diagram.

const TIMING_ODD = ['robust', 'robust "x', 'robust A {', 'robust A : x', 'clock', '@', '@x', '@:nope', '@nope*2', '@0 as x', 'A as :x', '@A as :x', 'A is', 'A is ""', 'A is " "', 'A is #red', 'is x', 'Z is x', 'A has x', 'Z has x', 'A -> Z', 'A@0 -> B@ : x', '@0 <-> @5', '@0 <-> @5 : ', 'highlight 1 to 2', 'mode compact', 'manual time-axis', 'use date format "x"', 'nonsense here', `@${'9'.repeat(400)}`, `@${'9'.repeat(30)}`, '@0050/01/01', '@2026/00/00', '@2026/99/99', 'note left of Z : x', '@1e3', '@-0', 'concise A', '@+', '@99999999999999999999*2'] as const

function timing(random: Random, pools: Pools): string[] {
  const { quoted, text, colour, stereotype, odd } = pools
  const lifelines = ['A', 'B', 'W'].slice(0, 1 + Math.floor(random() * 3))
  const [clocked, anchored] = [chance(random, 0.6), chance(random, 0.7)]
  const who = () => (odd(0.04) ? pools.id() : pick(random, lifelines))
  const n = () => pick(random, ['0', '5', '100', '250', '-10', '0.5', '1.25', '-0.1', '7', '1000000', '0.30000000000000004'])
  const time = () => pick(random, [n, n, n, () => `+${n().replace('-', '')}`, () => (anchored || odd(0.1) ? `:open${pick(random, ['', '+5', '-3', '-300.5'])}` : n()), () => (clocked || odd(0.1) ? `T*${pick(random, ['2', '0', '1.5'])}` : n()), () => pick(random, ['1:15:00', '0:00', '12:30', '2026/01/02', '1969/12/31', '2024/02/30'])])()
  const said = () => pick(random, [() => pick(random, ['Idle', 'Busy', '"Long state"', 'Idle #red', '{-}', '{Idle,Busy}', '{"a", b, -}', '{}', '**x**', '0', 'high #LightBlue']), text])()
  const declared = [
    ...(clocked ? [`clock ${pick(random, ['T', '"The clock" as T'])}${chance(random, 0.8) ? ` with period ${pick(random, ['50', '1.5'])}${chance(random, 0.3) ? ' pulse 10' : ''}${chance(random, 0.3) ? ' offset 5' : ''}` : ''}`] : []),
    ...lifelines.map((one) => `${chance(random, 0.1) ? 'compact ' : ''}${pick(random, ['robust', 'concise', 'binary', 'analog', 'rectangle', 'Robust'])} ${pick(random, [one, `${quoted()} as ${one}`, `${one} as ${quoted()}`])}${chance(random, 0.1) ? ' between 0 and 5' : ''}${chance(random, 0.1) ? ` ${stereotype()}` : ''}${chance(random, 0.12) ? ` ${colour()}` : ''}`),
  ]
  const lines = [
    ...declared,
    ...(anchored ? [`@${n()} as :open`] : []),
    ...some(random, 14, () =>
      pick(random, [
        () => `@${time()}`,
        () => `@${time()}`,
        () => `${who()} is ${said()}`,
        () => `${who()} is ${said()}`,
        () => `@${who()}`,
        () => [`@${pick(random, lifelines)}`, ...some(random, 3, () => `${time()} is ${said()}`), ...(odd(0.1) ? [] : [`@${n()}`])].join('\n'),
        () => `${who()}${chance(random, 0.2) ? `@${time()}` : ''} ${pick(random, ['->', '-->', '<-', '<--'])} ${who()}${chance(random, 0.3) ? `@${time()}` : ''}${chance(random, 0.8) ? ` : ${text()}` : ''}`,
        () => `${chance(random, 0.6) ? who() : ''}@${time()} <-> @${time()} : ${pick(random, ['{200 ms}', '{5s}', text() || 'x'])}`,
        () => pick(random, [`${who()} has Idle,Busy`, 'highlight 100 to 200 #red : x', 'mode compact', 'manual time-axis']),
        () => noteOf(random, pools, who),
      ])(),
    ),
  ]
  if (odd(0.25)) lines.splice(Math.floor(random() * (lines.length + 1)), 0, pick(random, TIMING_ODD))
  return lines
}

const MAKERS: Record<PumlKind, (random: Random, pools: Pools) => string[]> = { class: classDiagram, description, activity, sequence, state, timing }
/** A line every text of a kind may have, for the preprocessor to write. */
const LINES_OF: Record<PumlKind, (random: Random, pools: Pools) => string> = {
  class: (random, { id }) => pick(random, [`class ${id()}`, `${id()} --> ${id()}`, `${id()} : name`]),
  description: (random, { id }) => pick(random, [`component ${id()}`, `[${id()}] --> (${id()})`, `actor ${id()}`]),
  activity: (random) => pick(random, [':Bake;', 'stop', '-> next;']),
  sequence: (random, { id }) => pick(random, [`${id()} -> ${id()} : pay`, `participant ${id()}`, 'return ok']),
  state: (random, { id }) => pick(random, [`${id()} --> ${id()} : go [x]`, `state ${id()}`, `${id()} : waits`]),
  timing: (random) => pick(random, ['A is Idle', '@20', 'A -> A : go']),
}

/** A text of a kind made from its grammar; `wild` with what is odd, else as people write them. */
export function madePlantUml(random: Random, kind: PumlKind, wild: boolean): string {
  const pools = poolsOf(random, wild)
  return framed(random, pools, MAKERS[kind](random, pools), () => LINES_OF[kind](random, pools))
}

/** What a statement may start with, up to where its own text begins. */
const STARTS = ['', 'class ', 'class A ', 'class "', 'class A {\n', 'enum E {\n', 'map M {\n', 'object o {\n', 'class A {\n+f(', 'package ', 'A -> B : ', 'A --> B : ', 'A ', 'A -', 'A -[', '-[', '"', '[', '(', ':', '#', '|', '*', '@', 'A <|-- B\nA ', 'component ', 'component A <<', 'interface I\nI ', 'usecase (', 'actor/ ', 'port "p : ', 'component P {\nport p : ', 'note left of A : ', 'note left of ', 'note "x" as ', 'title ', 'if (', 'if (a) then (', 'while (', 'repeat\n:a;\nrepeat while (', 'switch (', ':a;\n-> ', 'state ', 'state A : ', '[*] --> A\nA : ', 'participant ', 'A -> B : x\nref over A : ', 'A -> B : x\nnote over ', 'alt ', 'group ', 'robust A\n@', 'robust A\n@0\nA is ', 'robust A\nA@0 <-> @5 : ', '!define A ', '!procedure $p(', '!$a = ', '!if ', '!x', 'sprite $a ', 'hide ', 'left to right', '<style', 'legend '] as const
/** Marks and words that mean something somewhere. */
const MARKS = ['a', '"', '"a', '"a"', '<<', '<<a>>', '<<a, b>>', '<<(S,red) a>>', '>>', '[', '[a]', '[a', '(', '()', '(a)', '(a', '-', '.', '=', '~', ' ', '\t', '\\n', '**', '**a**', '*', '<b>', '<b>a</b>', '</b>', '<color:red>', '__', '__a__', '~~', '//', '//a//', '""', '""a""', '#', '#red', '#red;line:blue', '##', '##red', ':', '::', '::a', ': ', ' : ', ' : a', '[[', '[[a]]', '[[a b]]', '[[a b', '<$a', '<$a>', '<&a>', '<', '>', '$a ', ' $a', '$', "/'", "/' '/", "'", '{', '{}', ' {}', '{a}', '}', '|', '||', '\\', '/', ';', ',', 'a,', 'a, ', '!', '&', '+', 'o', 'x', '0', '9', '-9', '1.5', 'é', '日', '😀', 'a.', '.a', 'a.b', '[H]', '[*]', ' as ', ' as a', ' as "a"', ' extends ', ' extends a', ' implements a', 'a b ', '-[#red]', '-[#red]->', '"a" ', '-->', ' -> ', '->a', ' -> a', '--', '..', 'then', ' then', ' is ', ' over ', '<img:a', '<img:a>', '<img a', '{static}', '«a»', 'a:', 'a=', ' = ', '=>', 'a => b', '<a', 'a<', '<a>', '(){', '<(', ')>', '%', '`'] as const

/** Each start of a statement with each mark after it, `repeated` times, alone and before another word. */
export function* markedPlantUml(repeated: number): Generator<string> {
  for (const start of STARTS) for (const mark of MARKS) for (const end of ['', ' b', '\nb']) yield `@startuml\n${start}${mark.repeat(repeated)}${end}\n@enduml`
}

// --- texts made from the reference's own patterns.

const MODEL = fileURLToPath(new URL('../../../model/src/uml', import.meta.url))

/** The source of every regular expression in the reference's readers of PlantUML, and of the pieces they are put together from. */
function patternsOfTheReaders(): string[] {
  const found = new Set<string>()
  for (const file of readdirSync(MODEL).filter((name) => /^plantumlRead\w+\.ts$/.test(name)).sort()) {
    const visit = (node: ts.Node): void => {
      if (ts.isRegularExpressionLiteral(node)) found.add(node.text.replace(/^\/([^]*)\/[a-z]*$/, '$1'))
      if (ts.isTaggedTemplateExpression(node) && node.tag.getText() === 'String.raw') {
        // A pattern of pieces: a time, or a name in each form an end of a line may have.
        const raw = node.template.getText().slice(1, -1)
        found.add(raw.replace(/\$\{[^{}]*\}/g, (piece) => (piece === '${TIME}' ? '(?:5|\\+3|:a|T\\*2)' : piece === '${STYLE}' ? '\\[#red\\]' : '(?:A|B|"A"|x|\\[A\\]|\\(B\\))')))
      }
      ts.forEachChild(node, visit)
    }
    visit(ts.createSourceFile(file, readFileSync(join(MODEL, file), 'utf8'), ts.ScriptTarget.Latest, true))
  }
  return [...found]
}

/** A text a pattern may match: a way of each choice, none, one or more of what may repeat, a character of each class; what it looks ahead or behind for is left out. Now and then one that just misses: nothing where there must be something, a word before its start or after its end. */
function matching(random: Random, source: string): string {
  let at = 0
  const letters = ['a', 'B', '1', 'é', '日', ' ', '-', ':', '#', 'x'] as const
  const escaped = (c: string): string =>
    c === 's' ? pick(random, [' ', ' ', '\t', '  ']) : c === 'd' ? pick(random, ['0', '1', '7']) : c === 'w' ? pick(random, ['a', 'Z', '0', '_']) : c === 'S' || c === 'W' || c === 'D' ? pick(random, ['-', '.', '#']) : c === 'b' || c === 'B' ? '' : c === 'n' ? '\n' : /\d/.test(c) ? '"' : c
  const property = () => {
    const name = source.slice(at, source.indexOf('}', at) + 1)
    at += name.length
    return name === '{N}' ? pick(random, ['2', '٣']) : pick(random, ['A', 'b', 'é', '日'])
  }
  const set = (): string => {
    const [negated, had] = [source[at] === '^', [] as string[]]
    if (negated) at++
    while (at < source.length && source[at] !== ']') {
      let c = source[at++]!
      if (c === '\\') {
        const e = source[at++]!
        c = e === 'p' ? property() : escaped(e)
      } else if (source[at] === '-' && source[at + 1] !== ']') {
        c = String.fromCharCode(c.charCodeAt(0) + Math.floor(random() * (source.charCodeAt(at + 1) - c.charCodeAt(0) + 1)))
        at += 2
      }
      had.push(c)
    }
    at++
    if (!negated) return had.length === 0 ? '' : pick(random, had)
    // Now and then what it is not.
    return chance(random, 0.05) && had.length > 0 ? pick(random, had) : pick(random, letters.filter((one) => !had.includes(one)))
  }
  const either = (): string => {
    const ways = ['']
    while (at < source.length && source[at] !== ')') {
      const c = source[at++]!
      if (c === '|') {
        ways.push('')
        continue
      }
      const from = at - 1
      const once = (): string => {
        if (c === '(') {
          const looks = /^\?<?[=!]/.exec(source.slice(at))
          at += looks?.[0].length ?? /^(?:\?:|\?<\w+>)?/.exec(source.slice(at))![0].length
          const inside = either()
          at++
          return looks ? '' : inside
        }
        if (c === '[') return set()
        if (c === '\\') {
          const e = source[at++]!
          return e === 'p' ? property() : escaped(e)
        }
        if (c === '^' || c === '$') return chance(random, 0.03) ? pick(random, ['a', ' ', '"', '1']) : ''
        return c === '.' ? pick(random, letters) : c
      }
      let made = once()
      const after = /^(?:([*+?])|\{(\d+)(,(\d*))?\})\??/.exec(source.slice(at))
      if (after) {
        const least = after[2] !== undefined ? Number(after[2]) : after[1] === '+' && !chance(random, 0.04) ? 1 : 0
        const most = after[2] !== undefined ? (after[3] === undefined ? least : after[4] ? Number(after[4]) : least + 2) : after[1] === '?' ? 1 : least + 2
        const times = least + Math.floor(random() * (most - least + 1))
        const end = at + after[0].length
        if (times === 0) made = ''
        for (let n = 1; n < times; n++) {
          at = from + 1
          made += once()
        }
        at = end
      }
      ways[ways.length - 1] += made
    }
    return pick(random, ways)
  }
  return either()
}

/** Where a line, or the text of one, is read: each kind of diagram, and what stands in its blocks. */
const PLACES: [before: string, after: string][] = [
  ['', ''], ['class A\nclass B\n', ''], ['class A {\n', '\n}'], ['enum A {\n', '\n}'], ['object A {\n', '\n}'], ['class A ', ''], ['A --> B : ', '\nclass A'], ['class A\nA "', '" --> B'], ['A -[', ']-> B\nclass A'], ['class A\nA ', ' B'], ['class A\nnote left of A\n', '\nend note'], ['class A\nA --> B\nnote on link : ', ''],
  ['[A] --> [B]\n', ''], ['component A {\n', '\n}'], ['component A ', ''], ['[A] --> [B] : ', ''], ['component A\nA ', ' B'], ['actor ', ''], ['component A {\nport ', '\n}'], ['usecase A\nusecase B\nA ..> B : ', ''],
  ['start\n:a;\n', ''], ['start\n:a;\n', '\n:b;\nend'], ['if (a) then\n:a;\n', '\n:b;\nendif'], ['repeat\n:a;\n', ''], ['fork\n:a;\n', '\nend fork'], ['label a\n:', ';\ngoto a'],
  ['A -> B : x\n', ''], ['A -> B : ', ''], ['A ', ' B : x'], ['participant A ', '\nA -> B : x'], ['alt a\nA -> B : x\n', '\nend'], ['A -> B : x\nref over A : ', ''],
  ['[*] --> A\n', ''], ['state A {\n', '\n}'], ['[*] --> A : ', ''], ['state A ', '\n[*] --> A'],
  ['robust A\n@0\nA is x\n', ''], ['clock T with period 5\nrobust A\n@0 as :a\n@', '\nA is y'], ['robust A\n@0\nA is ', ''], ['clock T ', '\nrobust A\n@T*2\nA is x'], ['robust A ', '\n@0\nA is x'],
  ['!', '\nclass A'], ['!procedure $p($a)\n$a\n!endprocedure\n', '\nclass A'], ['!define A(b) b\n', '\nA(class B)'],
]

/** Texts with what each pattern of the reference's readers may match, `each` times in every place a line may stand: whole, and now and then with a character off or its letters in capitals. */
export function* patternedPlantUml(random: Random, each: number): Generator<string> {
  for (const source of patternsOfTheReaders())
    for (const [before, after] of PLACES)
      for (let n = 0; n < each; n++) {
        let made = matching(random, source)
        if (chance(random, 0.15)) made = made.replace(/[a-z]+/i, (word) => (chance(random, 0.5) ? word.toUpperCase() : word[0]!.toUpperCase() + word.slice(1)))
        const at = Math.floor(random() * (made.length + 1))
        if (chance(random, 0.15)) made = made.slice(0, at) + made.slice(at + 1)
        else if (chance(random, 0.1)) made = made.slice(0, at) + pick(random, [' ', 'a', '"', '}', ':']) + made.slice(at)
        yield `@startuml\n${before}${made}${after}\n@enduml`
      }
}

const BITS = ['"', "'", "/'", "'/", '`', ':', '::', ';', '\n', '\r\n', '\r', ' ', '\t', '\u00a0', '\u2028', '{', '}', '[', ']', '(', ')', '()', '|', '<', '>', '<<', '>>', '<|', '-', '--', '-->', '..', '#', '#red', '&', '<b>', '*', '**', '//', '__', '~~', '~', '=', ',', '.', '\\', '\\n', '\\\n', '$', '$x', '!', '@', '+', '++', '%', 'end', 'end note', 'as ', 'note ', 'title ', '[*]', '[H]', '0', 'x', 'o', '^', 'é', '日', '😀', '\ufeff', '\0', ' extends ', '@0'] as const

/** A text with something wrong or odd in it, as `brokenText` breaks a Mermaid one, with PlantUML's own bits. */
export const brokenPlantUml = (random: Random, text: string, other: string): string => brokenText(random, text, other, BITS)
