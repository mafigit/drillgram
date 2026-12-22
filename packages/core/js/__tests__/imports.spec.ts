// A text read for the tool `import_diagram` in the core (src/import/, #119) against the reference as
// the tool calls it: `readDiagramText` of apps/web and `textReportText` of the model, on the whole
// answer in the order of its keys: the diagram, what was left out, the words of the report, or the
// words of the refusal with its line. Here every kind of Mermaid diagram; D2, Docker Compose and
// PlantUML have specs of their own beside this one (importsD2.spec.ts, importsCompose.spec.ts,
// imports.plantuml.spec.ts).
//
// The texts (mermaidTexts.ts): every one the tests of the model and of the web app read, those the
// journeys paste, seeded ones made from each kind's grammar, and broken variants of all of them.
// `IMPORT_COUNTS=1` prints what was compared, from which the floors are set.
import { isCommunicationFlowchart, mermaidKind } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { CSS_COLOURS } from '../../../model/src/diagram/cssColours'
import { compared as comparedAs, expectFloors, loadReaders, printed, readByCore, saidOf, tally, timed, times, whyLeft as left } from './importCompare'
import type { Floors, Tally } from './importCompare'
import { LINES, REFUSALS, SELDOM } from './importLines'
import { KINDS, brokenText, madeText, pick, recordedTexts, seeded } from './mermaidTexts'
import type { Kind } from './mermaidTexts'

beforeAll(loadReaders)

/** A line of the report or a refusal without what it counts or names: `3 thick arrows, drawn plain` as `# thick arrows, drawn plain`. */
const shapeOf = (said: string) =>
  said
    .replace(/^\d+ /, '# ')
    .replace(/^Line \d+: /, '')
    .replace(/"[^]*"/, '"…"')
    .replace(/ \([^()]*\)$/, (found) => (/^ \((?:rect|autonumber|read as a \w+ diagram)\)$/.test(found) ? found : ' (…)'))

const BY_WORD = new Map<string, Kind>([['classDiagram', 'class'], ['classDiagram-v2', 'class'], ['stateDiagram', 'state'], ['stateDiagram-v2', 'state'], ['sequenceDiagram', 'sequence']])
const kindOf = (format: string, text: string): Kind | 'none' | 'd2' => {
  const unfenced = /```mermaid\s*\n([\s\S]*?)```/.exec(text)?.[1] ?? text
  // Given as D2, what does not start as Mermaid is read as D2 (importsD2.spec.ts), a fence in it or not.
  if (format === 'd2' && !BY_WORD.has(mermaidKind(text)) && !/^(?:C4|(?:flowchart(?:-elk)?|graph)$)/.test(mermaidKind(text))) return 'd2'
  const word = mermaidKind(unfenced)
  if (/^C4/.test(word)) return 'c4'
  if (/^(?:flowchart(?:-elk)?|graph)$/.test(word)) return isCommunicationFlowchart(unfenced) ? 'communication' : 'flowchart'
  return BY_WORD.get(word) ?? 'none'
}

/** What all tests of this file saw together, for the lists at the end. */
const seen = tally()

/** Reads a text in both and compares the whole answer. */
const compared = (format: string, text: string, what: string, into: Tally) => comparedAs(format, text, what, kindOf(format, text), shapeOf, [into, seen])

/** The floors of the seeded texts: read, refused, and at most left. */
const SEEDED: Record<Kind, Floors> = {
  c4: [3400, 5000, 150],
  flowchart: [4400, 4100, 10],
  class: [5400, 3000, 100],
  state: [6200, 2100, 30],
  sequence: [5500, 2800, 200],
  communication: [4100, 3200, 10],
}

/** A text of a kind with some thousand boxes, each with a line to another, as an export of a large workspace has. */
const LARGE: Record<Kind, (n: number) => string> = {
  c4: (n) => ['C4Container', ...times(n, (i) => `Container(c${i}, "Service ${i}", "Go", "Does part ${i}")`), ...times(n, (i) => `Rel(c${i}, c${(i * 7 + 1) % n}, "calls", "HTTPS")`)].join('\n'),
  flowchart: (n) => ['flowchart LR', ...times(n, (i) => `  n${i}["Service ${i}<br>does its part"] -->|calls| n${(i * 7 + 1) % n}`), ...times(n, (i) => `  style n${i} fill:#a5d8ff,stroke:#333`)].join('\n'),
  class: (n) => ['classDiagram', ...times(n, (i) => `class C${i} {\n  +String name\n  -int[0..1] count = ${i}\n  +place(order: Order) bool\n}\nC${i} "1" --> "*" C${(i * 7 + 1) % n} : has`)].join('\n'),
  state: (n) => ['stateDiagram-v2', '[*] --> s0', ...times(n, (i) => `s${i} --> s${(i * 7 + 1) % n} : go [ready] / count()`)].join('\n'),
  sequence: (n) => ['sequenceDiagram', ...times(n, (i) => `participant p${i} as Service ${i}`), ...times(n, (i) => `p${i}->>p${(i * 7 + 1) % n}: call ${i}`)].join('\n'),
  communication: (n) =>
    ['flowchart LR', ...times(n, (i) => `  n${i}["Service ${i}"]`), ...times(n, (i) => `  n${i} -->|"${i + 1}: call ${i}"| n${(i * 7 + 1) % n}`), `  %% UML interaction ${JSON.stringify({ lifelines: times(n, (i) => `n${i}`), fragments: times(n, (i) => ({ message: `${i + 1}`, kind: 'sync' })) })}`].join('\n'),
}

describe('a text read for an import in the core against the reference (#119)', { timeout: 600_000 }, () => {
  it('reads every Mermaid text of the reference’s tests and of the journeys as the reference does', () => {
    const found = tally()
    for (const [n, [format, text]] of recordedTexts().entries()) for (const as of new Set([format, 'mermaid', 'd2'])) compared(as, text, `text ${n}`, found)
    for (const [n, text] of SELDOM.entries()) compared('mermaid', text, `seldom ${n}`, found)
    printed('recorded', found)
    expectFloors(found, { c4: [240, 500, 5], flowchart: [480, 260, 0], class: [220, 2, 0], state: [220, 3, 0], sequence: [230, 4, 0], communication: [65, 1, 0] })
  })

  it('reads broken variants of them as the reference does, or refuses them in its words', () => {
    const found = tally()
    const random = seeded(119)
    const texts = recordedTexts().map(([, text]) => text)
    for (const [n, text] of texts.entries()) {
      for (let variant = 0; variant < (text.length > 20_000 ? 2 : 24); variant++) {
        let made = brokenText(random, text, pick(random, texts))
        while (random() < 0.25) made = brokenText(random, made, pick(random, texts))
        compared('mermaid', made, `text ${n}, variant ${variant}`, found)
      }
    }
    printed('broken', found)
    expectFloors(found, { c4: [1700, 6600, 0], flowchart: [2300, 4600, 0], class: [1250, 1000, 5], state: [1300, 640, 5], sequence: [1150, 800, 30], communication: [290, 380, 0] })
  })

  it.each(KINDS)('reads seeded texts of the kind %s as the reference does, and broken variants of them', (kind) => {
    const found = tally()
    const random = seeded(1000 + KINDS.indexOf(kind))
    let last = ''
    for (let n = 0; n < 12_000; n++) {
      const text = madeText(random, kind, n % 3 !== 0)
      compared(random() < 0.95 ? 'mermaid' : 'd2', text, `${kind} ${n}`, found)
      if (n % 2 === 0) compared('mermaid', brokenText(random, text, last), `${kind} ${n}, broken`, found)
      last = text
    }
    printed(kind, found)
    expectFloors(found, { [kind]: SEEDED[kind] })
  })

  it('says each thing the reference can say of what it leaves out, one and more of it, and refuses in all its words', () => {
    // Both ways: a line the reference has new is added to the list.
    for (const kind of KINDS) expect(saidOf(seen.left, kind).sort(), kind).toEqual([...LINES[kind]].sort())
    for (const [kind, words] of Object.entries(REFUSALS)) {
      const refused = saidOf(seen.refusals, kind)
      expect(words.filter((part) => !refused.some((one) => one.includes(part))), kind).toEqual([])
    }
    // What the core leaves is one of these: not a refusal it has no words for.
    expect([...seen.unported.keys()].filter((why) => !/^another reader's: |the name of what every object of JavaScript has$|^a title that JavaScript cannot read/.test(why))).toEqual([])
  })

  it('takes every letter and digit there is in an id, and none of what stands beside them', () => {
    const found = tally()
    const isLetter = (code: number) => /^[\p{L}\p{N}_]$/u.test(String.fromCodePoint(code))
    let letters: string[] = []
    const flush = () => {
      if (letters.length > 0) compared('mermaid', ['classDiagram', ...letters.map((letter) => `class a${letter}`)].join('\n'), `the letters from ${letters[0]}`, found)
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
      compared('mermaid', `classDiagram\nclass a${String.fromCodePoint(is ? code - 1 : code)}`, `the character ${(is ? code - 1 : code).toString(16)}`, found)
    }
    flush()
    printed('letters', found)
    expect(found.counts.class!.read).toBeGreaterThan(280)
    expect(found.counts.class!.refused).toBeGreaterThan(1000)
    expect(found.counts.class!.unported).toBe(0)
  })

  it('gives a box and a line the colour of ours the reference gives it, for every colour of CSS and each of three digits', () => {
    const random = seeded(7)
    const two = () => Math.floor(random() * 256).toString(16).padStart(2, '0')
    const colours = [
      ...Object.keys(CSS_COLOURS),
      ...times(4096, (i) => `#${i.toString(16).padStart(3, '0')}`),
      ...times(1500, () => `#${two()}${two()}${two()}${pick(random, ['', '', '00', '80'])}`),
      // Close to white and to grey, where a tint begins.
      ...times(1500, () => `#${times(3, () => Math.floor(232 + random() * 24).toString(16)).join('')}`),
      ...times(500, () => `rgb${pick(random, ['', 'a'])}(${times(3, () => Math.floor(random() * 300)).join(pick(random, [',', ' ', ' , ']))}${pick(random, ['', ', 0', ', .5', ' / 50%', ', 0%', ', 1.', ', .', ', 1.2.3'])})`),
      // An alpha that is just none, and just some.
      'rgba(9, 9, 250, .001)', 'rgba(9, 9, 250, .0019)', 'rgba(9, 9, 250, .002)', 'rgba(9, 9, 250, .0031)', 'rgba(9, 9, 250, 0.2%)', 'rgba(9, 9, 250, 0.1%)',
      ...['Red', ' yellow ', 'grey', 'gray', 'none', 'transparent', '#12', '#12345', '#ggg', '', 'nope'],
    ]
    const text = ['flowchart LR', ...colours.map((_, i) => `a${i} --> a${i + 1}`), ...colours.flatMap((colour, i) => [`style a${i} fill:${colour}`, `linkStyle ${i} stroke:${colour}`])].join('\n')
    const found = tally()
    compared('mermaid', text, 'the colours', found)
    expect(found.counts.flowchart!.read).toBe(1)
  })

  it.each(KINDS)('reads a large text of the kind %s as the reference does', (kind) => {
    const text = LARGE[kind](2000)
    compared('mermaid', text, `a large ${kind}`, tally())
    timed('mermaid', text, kind)
  })

  it('reads what stands deep in one another as far as it says, and says so beyond', () => {
    const nested = (n: number, open: (i: number) => string, close: string, header: string, inside: string) => [header, ...times(n, open), inside, ...times(n, () => close)].join('\n')
    const subgraphs = (n: number) => nested(n, (i) => `subgraph g${i}`, 'end', 'flowchart LR', 'a --> b')
    const states = (n: number) => nested(n, (i) => `state g${i} {`, '}', 'stateDiagram-v2', 'a --> b')
    const blocks = (n: number) => nested(n, (i) => `loop g${i}`, 'end', 'sequenceDiagram', 'A->>B: hi')
    const boundaries = (n: number) => nested(n, (i) => `System_Boundary(g${i}, "G") {`, '}', 'C4Context', 'Person(a, "A")')
    for (const text of [subgraphs(900), states(900), blocks(100), boundaries(900)]) {
      const found = tally()
      compared('mermaid', text, 'nested', found)
      expect(found.unported.size, text.slice(0, 40)).toBe(0)
    }
    const namespaces = (n: number) => nested(n, (i) => `namespace g${i} {`, '}', 'classDiagram', 'class A')
    // At once, whatever the depth: the reference reads a while, and further down its stack is at its end.
    for (const [text, what] of [
      [subgraphs(1001), 'subgraphs'], [subgraphs(50_000), 'subgraphs'], [states(1001), 'states'], [states(50_000), 'states'], [namespaces(50_000), 'namespaces'],
      [blocks(101), 'blocks of an interaction'], [blocks(50_000), 'blocks of an interaction'], [boundaries(1001), 'boundaries or nodes'], [boundaries(50_000), 'boundaries or nodes'],
    ] as const)
      expect(readByCore('mermaid', text)).toEqual({ unported: `${what} too deep in one another` })
  })

  it('leaves what JavaScript answers in ways of its own, and the languages it does not read yet', () => {
    // Half of a character of two, written, by its code, and where a text is cut for the words of an error.
    expect(left('mermaid', 'flowchart LR\na[\ud83d]')).toBe('a text with half of a character')
    expect(left('mermaid', 'flowchart LR\na[#55357;]')).toBe('half of a character by its code')
    expect(left('mermaid', `flowchart LR\na ${'x'.repeat(19)}💡`)).toBe('words of an error that end in half a character')
    // The names every object has, which the reference finds in its tables.
    expect(left('mermaid', 'toString')).toMatch(/what every object of JavaScript has/)
    expect(left('mermaid', 'classDiagram\nclass A\n<<constructor>> A')).toMatch(/what every object of JavaScript has/)
    expect(left('mermaid', 'flowchart LR\na["&constructor;x"]')).toMatch(/what every object of JavaScript has/)
    expect(left('mermaid', 'C4Context\ntoString(a, "b")')).toMatch(/what every object of JavaScript has/)
    expect(left('mermaid', 'sequenceDiagram\nparticipant A@{ "type": "constructor" }')).toMatch(/what every object of JavaScript has/)
    expect(left('mermaid', '---\ntitle: "a\n---\nsequenceDiagram')).toMatch(/own words/)
    // Which reader takes a text, whatever the format named: PlantUML's, but XMI's and draw.io's come before it.
    const plantuml = (format: string, text: string) => expect(readByCore(format, text), format).toMatchObject({ read: { from: 'PlantUML' } })
    for (const format of ['mermaid', 'd2', 'compose', 'excalidraw', 'plantuml', 'sysml']) for (const text of ['@startuml\na -> b\n@enduml', "' a note\n@StartUML\na -> b\n@enduml"]) plantuml(format, text)
    for (const format of ['xmi', 'drawio']) expect(left(format, '@startuml\na -> b\n@enduml')).toBe(`the format ${format}`)
    expect(left('plantuml', '<mxfile/>')).toBe("a diagram of draw.io's")
    // Named PlantUML, whatever it is.
    expect(readByCore('plantuml', 'a: b')).toEqual({ refused: 'Line 1: Not a PlantUML diagram: it has no @startuml, the line a PlantUML diagram starts with' })
    expect(left('mermaid', '<mxfile/>')).toBe("a diagram of draw.io's")
    expect(left('mermaid', '{"type":"excalidraw","elements":[]}')).toBe('an Excalidraw drawing')
    for (const format of ['xmi', 'drawio', 'excalidraw', 'sysml']) expect(left(format, 'a: b')).toBe(`the format ${format}`)
  })
})
