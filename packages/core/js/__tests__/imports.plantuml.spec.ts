// A PlantUML text read for the tool `import_diagram` in the core (src/import/plantuml/, #119)
// against the reference as the tool calls it: `answerPlantUml` of apps/web and `textReportText` of
// the model, on the whole answer in the order of its keys: the diagram, what was left out, the words
// of the report, or the words of the refusal with its line.
//
// The texts (plantumlTexts.ts): every one the tests of the model and of the web app read, those the
// journeys paste, what the model's writers write of the corpus's views, seeded ones made from the
// grammar of each of the six kinds, broken variants of all of them, every start of a statement with
// every mark after it, and texts made from the patterns of the reference's own readers. The kind of
// a text is the one the reference reads it as; a refusal has none. `IMPORT_COUNTS=1` prints what was
// compared, from which the floors are set, `IMPORT_COUNTS=2` each line and refusal too.
import { readFile } from 'node:fs/promises'
import { isDrawioText, isPlantUmlText, textReportText } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { answerPlantUml } from '../../../../apps/web/src/lib/reading/plantuml'
import { CSS_COLOURS } from '../../../model/src/diagram/cssColours'
import { readActivityDiagram } from '../../../model/src/uml/plantumlReadActivity'
import { readClassDiagram } from '../../../model/src/uml/plantumlReadClass'
import { readDescriptionDiagram } from '../../../model/src/uml/plantumlReadDescription'
import { plantumlLines } from '../../../model/src/uml/plantumlReadLines'
import { readSequenceDiagram } from '../../../model/src/uml/plantumlReadSequence'
import { readStateDiagram } from '../../../model/src/uml/plantumlReadState'
import { readTimingDiagram } from '../../../model/src/uml/plantumlReadTiming'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { PUML_LINES, PUML_LINES_OF_ALL, PUML_REFUSALS, PUML_SELDOM } from './plantumlLines'
import { PUML_KINDS, brokenPlantUml, madePlantUml, markedPlantUml, patternedPlantUml, recordedPlantUml, writtenPlantUml } from './plantumlTexts'
import type { PumlKind } from './plantumlTexts'
import { pick, seeded } from './sysmlTexts'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** What the web app answers. */
function byApp(text: string): { read: unknown } | { refused: string } {
  const answer = answerPlantUml(text)
  if (!('read' in answer)) return { refused: answer.error }
  const { read } = answer
  return { read: { diagram: read.diagram, from: 'PlantUML', left: read.left, report: textReportText(read) } }
}

/** The readers of the kinds, in the order the reference tries them. */
const READERS = [
  ['sequence', readSequenceDiagram], ['class', readClassDiagram], ['state', readStateDiagram], ['description', readDescriptionDiagram], ['activity', readActivityDiagram], ['timing', readTimingDiagram],
] as const
/** The kind the reference reads a text as that it reads. */
function kindOf(text: string): PumlKind {
  const source = plantumlLines(text)
  for (const [kind, read] of READERS)
    try {
      read(source)
      return kind
    } catch {
      // The next one.
    }
  throw new Error('a text no kind reads')
}

/** A line of the report or a refusal without what it counts or names. */
const shapeOf = (said: string) =>
  said
    .replace(/^\d+ /, '# ')
    .replace(/^Line \d+: /, '')
    .replace(/^(Cannot read this line of an? [\w, ]+ diagram|This lifeline is declared twice|.* macros \(Archimate, AWS, …\) are not read): [^]*$/, '$1')
    .replace(/moved on by [^ ]+/, 'moved on by #')
    .replace(/(?<!named )"[^]*"/, '"…"')
    .replace(/ \(lines? [^()]*\)$/, '')

interface Tally {
  read: Record<string, number>
  refused: number
  unported: Map<string, number>
  left: Map<string, number>
  refusals: Map<string, number>
}
const tally = (): Tally => ({ read: {}, refused: 0, unported: new Map(), left: new Map(), refusals: new Map() })
const add = (to: Map<string, number>, what: string) => to.set(what, (to.get(what) ?? 0) + 1)
const sum = (of: Iterable<number>) => [...of].reduce((all, one) => all + one, 0)
/** What all tests of this file saw together, for the lists at the end. */
const seen = tally()

/** Reads a text in both and compares the whole answer. */
function compared(text: string, what: string, into: Tally, format = 'plantuml'): void {
  const ours = core.imports.read(format, text)
  // What draw.io's reader takes first, whatever the format named: not this test's.
  if (isDrawioText(text)) return
  if ('unported' in ours) {
    for (const each of [into, seen]) add(each.unported, ours.unported)
    return
  }
  const theirs = byApp(text)
  if (JSON.stringify(ours) !== JSON.stringify(theirs)) expect.fail(`${what} (${format}): ${firstDifference(ours, theirs) ?? 'the order of keys'}\n${JSON.stringify(text.slice(0, 3000))}`)
  const kind = 'read' in ours ? kindOf(text) : undefined
  for (const each of [into, seen]) {
    if ('refused' in ours) {
      each.refused++
      add(each.refusals, shapeOf(ours.refused))
    } else {
      each.read[kind!] = (each.read[kind!] ?? 0) + 1
      for (const said of ours.read.left) add(each.left, `${kind}: ${shapeOf(said)}`)
    }
  }
}

function printed(what: string, of: Tally): void {
  if (!process.env.IMPORT_COUNTS) return
  const sorted = (from: Map<string, number>) => [...from].sort(([a], [b]) => (a < b ? -1 : 1)).map(([said, n]) => `  ${n}\t${said}`)
  console.log([`${what}: read ${JSON.stringify(of.read)}, refused ${of.refused}, unported ${sum(of.unported.values())}`, ...sorted(of.unported), ...(process.env.IMPORT_COUNTS === '2' ? [...sorted(of.left), ...sorted(of.refusals)] : [])].join('\n'))
}

/** At least so many texts read as each kind and refused, at most so many left. */
type Floors = Partial<Record<PumlKind, number>> & { refused: number; unported: number }
function expectFloors(of: Tally, { refused, unported, ...kinds }: Floors): void {
  for (const [kind, read] of Object.entries(kinds)) expect(of.read[kind] ?? 0, `${kind} read`).toBeGreaterThanOrEqual(read)
  expect(of.refused, 'refused').toBeGreaterThanOrEqual(refused)
  expect(sum(of.unported.values()), 'left').toBeLessThanOrEqual(unported)
}

/** The floors of the seeded texts: read as the kind, refused, and at most left. */
const SEEDED: Record<PumlKind, [read: number, refused: number, unported: number]> = {
  class: [3600, 3000, 130],
  description: [3200, 3300, 5],
  activity: [3100, 3500, 5],
  sequence: [2900, 3800, 5],
  state: [3000, 3200, 80],
  timing: [2100, 4500, 5],
}

function times<T>(n: number, make: (i: number) => T): T[] {
  return Array.from({ length: n }, (_, i) => make(i))
}

/** A text of a kind with some thousand boxes, each with a line to another, as an export of a large model has. */
const LARGE: Record<PumlKind, (n: number) => string[]> = {
  class: (n) => [...times(n, (i) => `class C${i} {\n  +name : String\n  -count : int[0..1] = ${i}\n  +place(order : Order) : boolean\n}\nC${i} "1" *-- "0..*" C${(i * 7 + 1) % n} : has`), ...times(n / 10, (i) => `note left of C${i} : note ${i}`)],
  description: (n) => [...times(n / 10, (i) => `package P${i} {\n${times(10, (j) => `component "Part ${i} ${j}" as c${i * 10 + j} <<service>> #LightBlue`).join('\n')}\n}`), ...times(n, (i) => `c${i} --> c${(i * 7 + 1) % n} : calls [HTTPS]`)],
  activity: (n) => ['start', ...times(n / 4, (i) => `:Step ${i};\nif (open ${i}?) then (yes)\n:Do ${i};\nelse (no)\n:Leave ${i};\nendif`), 'stop'],
  sequence: (n) => [...times(n, (i) => `participant "Service ${i}" as p${i}`), ...times(n, (i) => `p${i} -> p${(i * 7 + 1) % n} : call ${i}`)],
  state: (n) => ['[*] --> s0', ...times(n, (i) => `s${i} --> s${(i * 7 + 1) % n} : go [ready] / count()`), ...times(n / 10, (i) => `state t${i} {\n[*] --> u${i}\n}`)],
  timing: (n) => [...times(n / 10, (i) => `robust "Lamp ${i}" as L${i}`), ...times(n, (i) => `@${i}\nL${i % (n / 10)} is ${i % 3 ? 'On' : 'Off'}`)],
}
const uml = (...lines: string[]) => ['@startuml', ...lines, '@enduml'].join('\n')

describe('a PlantUML text read for an import in the core against the reference (#119)', { timeout: 600_000 }, () => {
  it('reads every PlantUML text of the reference’s tests and of the journeys as the reference does', () => {
    const found = tally()
    for (const [n, text] of recordedPlantUml().entries()) for (const format of isPlantUmlText(text) ? ['plantuml', 'mermaid', 'd2', 'compose', 'excalidraw'] : ['plantuml']) compared(text, `text ${n}`, found, format)
    for (const [n, text] of PUML_SELDOM.entries()) compared(text, `seldom ${n}`, found)
    printed('recorded', found)
    expectFloors(found, { class: 140, description: 130, activity: 320, sequence: 70, state: 290, timing: 25, refused: 2000, unported: 0 })
  })

  it('reads what the writers of PlantUML make of every view of the corpus as the reference does', () => {
    const found = tally()
    for (const [n, text] of writtenPlantUml(4000).entries()) compared(text, `view ${n}`, found)
    printed('written', found)
    expectFloors(found, { class: 170, description: 80, activity: 105, sequence: 28, timing: 5, refused: 7, unported: 0 })
  })

  it('reads broken variants of them as the reference does, or refuses them in its words', () => {
    const found = tally()
    const random = seeded(119)
    const texts = [...recordedPlantUml(), ...writtenPlantUml(600)]
    for (const [n, text] of texts.entries()) {
      for (let variant = 0; variant < (text.length > 20_000 ? 2 : 12); variant++) {
        let made = brokenPlantUml(random, text, pick(random, texts))
        while (random() < 0.25) made = brokenPlantUml(random, made, pick(random, texts))
        compared(made, `text ${n}, variant ${variant}`, found)
      }
    }
    printed('broken', found)
    expectFloors(found, { class: 990, description: 530, activity: 930, sequence: 200, state: 220, timing: 48, refused: 7900, unported: 5 })
  })

  it.each(PUML_KINDS)('reads seeded texts of the kind %s as the reference does, and broken variants of them', (kind) => {
    const found = tally()
    const random = seeded(2000 + PUML_KINDS.indexOf(kind))
    let last = ''
    for (let n = 0; n < 9000; n++) {
      const text = madePlantUml(random, kind, n % 3 !== 0)
      compared(text, `${kind} ${n}`, found)
      if (n % 2 === 0) compared(brokenPlantUml(random, text, last), `${kind} ${n}, broken`, found)
      last = text
    }
    printed(kind, found)
    const [read, refused, unported] = SEEDED[kind]
    expectFloors(found, { [kind]: read, refused, unported })
  })

  it('reads every start of a statement with every mark after it as the reference does', () => {
    const found = tally()
    for (const repeated of [1, 2, 3, 40]) for (const text of markedPlantUml(repeated)) compared(text, `${repeated} marks`, found)
    printed('marks', found)
    expectFloors(found, { class: 1000, description: 280, activity: 1600, sequence: 2200, state: 1100, timing: 1000, refused: 42000, unported: 5 })
  })

  it('reads what each pattern of the reference’s readers may match, wherever a line may stand, as the reference does', () => {
    const found = tally()
    for (const text of patternedPlantUml(seeded(53), 8)) compared(text, 'patterns', found)
    printed('patterns', found)
    expectFloors(found, { class: 9000, description: 3000, activity: 1700, sequence: 2600, state: 1400, timing: 1300, refused: 25000, unported: 5 })
  })

  it('says each thing the reference can say of what it leaves out, one and more of it, and refuses in all its words', () => {
    const said = (kind: string) => [...seen.left.keys()].filter((key) => key.startsWith(`${kind}: `)).map((key) => key.slice(kind.length + 2))
    // Both ways: a line the reference has new is added to the list.
    for (const kind of PUML_KINDS) expect(said(kind).filter((line) => !PUML_LINES_OF_ALL.includes(line)).sort(), kind).toEqual([...PUML_LINES[kind]].sort())
    const every = new Set(PUML_KINDS.flatMap(said))
    expect(PUML_LINES_OF_ALL.filter((line) => !every.has(line))).toEqual([])
    const refused = [...seen.refusals.keys()]
    expect(refused.filter((one) => !PUML_REFUSALS.some((words) => words.test(one)))).toEqual([])
    expect(PUML_REFUSALS.filter((words) => !refused.some((one) => words.test(one)))).toEqual([])
  })

  it('takes a text named otherwise for PlantUML’s where the reference does, by its first line that says something', () => {
    const random = seeded(41)
    const pieces = ['@startuml', '@startuml shop', '@StartUML', '@startjson', '@start', '@start_x', '@startuml(id=x)', '@starters', '@enduml', 'start', "' a note", "/' a '/", "/'", "'/", "a '/", "/' a\nb '/", '```', '```plantuml', '', ' ', '\t', '\u00a0', '\ufeff', 'A -> B', 'flowchart LR', '\r']
    const taken = { yes: 0, no: 0 }
    for (let n = 0; n < 6000; n++) {
      const text = times(1 + Math.floor(random() * 5), () => pick(random, pieces) + pick(random, ['\n', '\n', '\n', ' ', ''])).join('') + '\nA -> B\n@enduml'
      const [named, other] = ['plantuml', 'mermaid'].map((format) => JSON.stringify(core.imports.read(format, text)))
      const is = isPlantUmlText(text)
      expect(other === named, JSON.stringify(text)).toBe(is)
      taken[is ? 'yes' : 'no']++
    }
    expect(taken.yes).toBeGreaterThan(1000)
    expect(taken.no).toBeGreaterThan(1000)
  })

  it('takes every letter and digit there is in a name, and none of what stands beside them', () => {
    const found = tally()
    const isLetter = (code: number) => /^[\p{L}\p{N}_]$/u.test(String.fromCodePoint(code))
    let letters: string[] = []
    const flush = () => {
      if (letters.length === 0) return
      // A name of its own, one of a line's end, and the start of a literal, which only a letter is.
      compared(uml(...letters.flatMap((letter) => [`class a${letter}`, `a${letter} --> ${letter}`]), 'enum E {', ...letters.map((letter) => `${letter}x(1)`), '}'), `the letters from ${letters[0]}`, found)
      letters = []
    }
    let before = isLetter(0)
    for (let code = 1; code <= 0x10ffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue
      const is = isLetter(code)
      if (is) letters.push(String.fromCodePoint(code))
      if (letters.length >= 500) flush()
      if (is === before) continue
      before = is
      // Where letters start and end: the one that is none, for itself.
      const none = String.fromCodePoint(is ? code - 1 : code)
      compared(uml(`class a${none}`), `the character ${(is ? code - 1 : code).toString(16)}`, found)
      compared(uml(`A -> a${none} : hi`, `x${none}->B`), `the character ${(is ? code - 1 : code).toString(16)} in a message`, found)
    }
    flush()
    printed('letters', found)
    expectFloors(found, { class: 280, refused: 1500, unported: 0 })
  })

  it('gives a box and a line the colour of ours the reference gives it, for every colour of CSS and each of three digits', () => {
    const random = seeded(7)
    const two = () => Math.floor(random() * 256).toString(16).padStart(2, '0')
    const colours = [
      ...Object.keys(CSS_COLOURS),
      ...times(4096, (i) => i.toString(16).padStart(3, '0')),
      ...times(1500, () => `${two()}${two()}${two()}${pick(random, ['', '', '00', '80'])}`),
      // Close to white and to grey, where a tint begins.
      ...times(1500, () => times(3, () => Math.floor(232 + random() * 24).toString(16)).join('')),
      ...['Red', 'grey', 'Transparent', '12', '12345', 'ggg', 'nope', 'back:pink', 'line:red', 'text:blue', 'red;line:blue', 'line:red;back:green', 'line.dashed', 'red|blue', 'red-green', 'red/blue', 'red\\blue', 'line.bold', 'pink;line:red;line.dotted;text:red'],
    ]
    const boxes = colours.flatMap((colour, i) => [`rectangle a${i} #${colour}`, `card b${i} #back:${colour};line:${colour}`])
    const lines = colours.flatMap((colour, i) => [`a${i} -[#${colour}]-> b${i}`, `b${i} --> a${i} #${colour}`, `a${i} --> b${i} #line:${colour};line.dashed`])
    const found = tally()
    for (const [what, all] of [['boxes', boxes], ['lines', lines]] as const)
      for (let from = 0; from < all.length; from += 1000) compared(uml('cloud c', ...all.slice(from, from + 1000)), `the colours of ${what} from ${from}`, found)
    printed('colours', found)
    // Most are read; a few of the odd ones refuse the stretch they stand in.
    expectFloors(found, { description: 36, refused: 1, unported: 0 })
  })

  it.each(PUML_KINDS)('reads a large text of the kind %s as the reference does', (kind) => {
    const text = uml(...LARGE[kind](2000))
    const found = tally()
    compared(text, `a large ${kind}`, found)
    expect(found.read).toEqual({ [kind]: 1 })
    if (!process.env.IMPORT_COUNTS) return
    const took = (run: () => unknown) => Math.min(...times(5, () => ((from) => (run(), performance.now() - from))(performance.now())))
    console.log(`large ${kind}, ${text.length} characters: the core ${took(() => core.imports.read('plantuml', text)).toFixed(1)} ms, the reference ${took(() => byApp(text)).toFixed(1)} ms`)
  })

  it('reads what stands deep in one another as far as it says, and says so beyond', () => {
    const nested = (n: number, open: (i: number) => string, close: string, inside: string, before: string[] = []) => uml(...before, ...times(n, open), inside, ...times(n, () => close))
    const packages = (n: number) => nested(n, (i) => `package g${i} {`, '}', 'class A')
    const nodes = (n: number) => nested(n, (i) => `node g${i} {`, '}', '[A]')
    const states = (n: number) => nested(n, (i) => `state g${i} {`, '}', '[*] --> A')
    const ifs = (n: number) => nested(n, (i) => `if (g${i}) then (yes)`, 'endif', ':A;', ['start'])
    const loops = (n: number) => nested(n, (i) => `loop g${i}`, 'end', 'A -> B : hi')
    for (const text of [packages(900), nodes(900), states(900), ifs(900), loops(100)]) {
      const found = tally()
      compared(text, 'nested', found)
      expect(found.unported.size, text.slice(0, 40)).toBe(0)
      expect(found.refused, text.slice(0, 40)).toBe(0)
    }
    // At once, whatever the depth: the reference reads a while, and further down its stack is at its end.
    for (const text of [packages(1002), packages(50_000), nodes(1002), nodes(50_000), states(1002), states(50_000), ifs(1002), ifs(50_000)]) expect(core.imports.read('plantuml', text), text.slice(0, 40)).toEqual({ unported: 'blocks too deep in one another' })
    for (const text of [loops(102), loops(50_000)]) expect(core.imports.read('plantuml', text)).toEqual({ unported: 'fragments too deep in one another' })
  })

  it('leaves what JavaScript answers in ways of its own, and what grows without end', () => {
    const left = (text: string) => {
      const answer = core.imports.read('plantuml', text)
      return 'unported' in answer ? answer.unported : `answered: ${JSON.stringify(answer).slice(0, 200)}`
    }
    expect(left(uml('class "\ud83d" as A'))).toBe('a text with half of a character')
    // A constraint's name is its first 80 characters, which may end in half of one.
    expect(left(uml('class A', `note left of A : {${'x'.repeat(79)}😀 y}`))).toBe('a name cut in two halves of a character')
    // The names every object has, which the reference finds in its tables.
    for (const name of ['constructor', '__proto__']) {
      expect(left(uml(`class A <<${name}>>`))).toMatch(/what every object of JavaScript has/)
      expect(left(uml('[*] --> A', `state A <<${name}>>`))).toMatch(/what every object of JavaScript has/)
    }
    // A text that names itself twice, thirty times, and flows that double at each split: the reference's memory is at its end.
    expect(left(uml('!$a = "xxxxxxxxxxxxxxxx"', ...times(30, () => '!$a = $a$a'), 'class A'))).toBe('more text made by the preprocessor than the core follows')
    expect(left(uml('start', ':a;', ...times(40, () => 'split\nsplit again\nend split'), ':b;'))).toBe('more flows than the core follows')
    expect(left(uml(`class ${'a.'.repeat(1500)}b`))).toBe('blocks too deep in one another')
    expect(left(uml('[*] --> A', `A --> ${'a.'.repeat(1500)}b`))).toBe('a name of more parts than the core follows')
    // Two times each a number, the later no more when both are moved on to begin at 0.
    expect(left(uml('robust A', `@-1${'0'.repeat(308)}`, 'A is x', `@1${'0'.repeat(308)}`, 'A is y'))).toBe('a time beyond a number')
  })
})
