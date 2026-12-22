// A text of D2's read for the tool `import_diagram` in the core (src/import/d2/, #119) against the
// reference as the tool calls it, `readDiagramText` with the web app's reader of D2 loaded, on the
// whole answer in the order of its keys (importCompare.ts).
import { isDrawioText, isExcalidrawText, isPlantUmlText, mermaidKind } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { D2_LINES, D2_REFUSALS, D2_SELDOM } from './d2Lines'
import { FORMS, madeD2, pick, recordedD2, seeded } from './d2Texts'
import type { Form } from './d2Texts'
import { compared as comparedAs, expectFloors, loadReaders, printed, readByCore, saidOf, tally, timed, times, whyLeft as left } from './importCompare'
import type { Floors, Tally } from './importCompare'
import { brokenText } from './mermaidTexts'

beforeAll(loadReaders)

/** A line or a refusal without its numbers and what it names. */
const shapeOf = (said: string) =>
  said
    .replace(/^Line \d+: /, '')
    .replace(/ \((?:setting )?"[^]*"\)$/, (found) => (found.startsWith(' (setting') ? ' (setting …)' : ' (…)'))
    .replace(/^(the (?:direction|layout) )"[^]*"$/, '$1…')
    .replace(/^(Unexpected )("[^]*"|undefined)$/, '$1…')
    .replace(/^(No connection )[^]*( to refer to)$/, '$1…$2')
    .replace(/^(The variable |No variable |No map )[^]*?( is a map: | is declared )/, '$1…$2')
    .replace(/^(Expected a setting of )[^]*$/, '$1…')
    .replace(/^"[^]*"( is a setting of D2)/, '"…"$1')
    .replace(/^\d+ /, (n) => (n === '1 ' ? '1 ' : 'n '))
    .replace(/ of \d+ /, (n) => (n === ' of 1 ' ? n : ' of n '))

/** What all tests of this file saw together, for the lists at the end. */
const seen = tally()
const compared = (text: string, what: string, into: Tally) => comparedAs('d2', text, what, kindOf(text), shapeOf, [into, seen])
/** What is a drawing, PlantUML or Mermaid is read as that, whatever it was given as, and its words stand in their specs' lists: broken variants take lines of it from another text. */
const kindOf = (text: string) => (isDrawioText(text) ? 'drawio' : isPlantUmlText(text) ? 'plantuml' : isExcalidrawText(text) ? 'excalidraw' : MERMAID.test(mermaidKind(text)) ? 'mermaid' : 'd2')
const MERMAID = /^(?:C4\w+|flowchart(?:-elk)?|graph|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|sequenceDiagram|gantt|erDiagram)$/

const SEEDED: Record<Form, Floors> = {
  people: [6000, 3100, 0],
  wild: [2700, 6300, 30],
  sequence: [5000, 3900, 5],
  own: [7600, 1300, 5],
}

/** Of the texts as our own export writes them, so many at least are read by its own reader and say a level other than the lowest. */
const LEVELS = 1900

/** Texts with some thousand boxes, each with a line to another, as an export of a large workspace has. */
const LARGE: Record<string, (n: number) => string> = {
  'boxes and connections': (n) => ['vars: {red: "#dc2626"}', ...times(n, (i) => `n${i}: Service ${i} {shape: cylinder; style.fill: "#a5d8ff"}`), ...times(n, (i) => `n${i} -> n${(i * 7 + 1) % n}: calls {style.stroke: ${'${red}'}}`)].join('\n'),
  'boxes in boxes, with globs and classes': (n) =>
    ['classes: {hot.style.fill: red}', '**: {&leaf: true; &connected: true; shape: circle}', ...times(n / 100, (c) => `c${c}: {\n${times(100, (i) => `  n${i}.class: hot\n  n${i} -> n${(i * 7 + 1) % 100}`).join('\n')}\n}`), '(** -> **)[*].style.stroke: blue'].join('\n'),
  'messages': (n) => ['shape: sequence_diagram', ...times(n / 20, (i) => `a${i}`), ...times(n, (i) => `a${i % (n / 20)} -> a${(i * 7 + 1) % (n / 20)}: message ${i}`)].join('\n'),
  'our own export': (n) =>
    ['vars: {\n  c4-level: container\n}', ...times(n, (i) => `"n${i}": "«interface»\\nService ${i}" {\n  shape: class\n  "+total": "int"\n  "+add(x: int)": "bool"\n  style: {fill: "#ffffff"}\n}`), ...times(n, (i) => `"n${i}" -> "n${(i * 7 + 1) % n}": "calls" {\n  # UML Association\n  target-arrowhead: "1" {shape: arrow}\n}`)].join('\n'),
}

describe('a text of D2’s read for an import in the core against the reference (#119)', { timeout: Number(process.env.IMPORT_ROUNDS ?? 0) > 30_000 ? 7_200_000 : 600_000 }, () => {
  it('reads every text of the reference’s tests and of the journeys as the reference does', () => {
    const found = tally()
    for (const [n, text] of [...recordedD2(), ...D2_SELDOM].entries()) compared(text, `text ${n}`, found)
    printed('recorded', found)
    expectFloors(found, { d2: [720, 200, 4] })
  })

  it('reads broken variants of them as the reference does, or refuses them in its words', () => {
    const found = tally()
    const random = seeded(119)
    const texts = [...recordedD2(), ...D2_SELDOM]
    for (const [n, text] of texts.entries()) {
      for (let variant = 0; variant < 24; variant++) {
        let made = brokenText(random, text, pick(random, texts))
        while (random() < 0.25) made = brokenText(random, made, pick(random, texts))
        compared(made, `text ${n}, variant ${variant}`, found)
      }
    }
    printed('broken', found)
    expectFloors(found, { d2: [11_800, 10_500, 90] })
  })

  it.each(FORMS)('reads seeded texts of the kind %s as the reference does, and broken variants of them', (form) => {
    const found = tally()
    const random = seeded(3000 + FORMS.indexOf(form))
    let last = ''
    let levels = 0
    for (let n = 0; n < Number(process.env.IMPORT_ROUNDS ?? 12_000); n++) {
      const text = madeD2(random, form)
      compared(text, `${form} ${n}`, found)
      if (n % 2 === 0) compared(brokenText(random, text, last), `${form} ${n}, broken`, found)
      last = text
      // Only the reader of our own export knows a level: the reader of any D2 says "context".
      const answer = form === 'own' ? readByCore('d2', text) : undefined
      if (answer && 'read' in answer && (answer.read.diagram as { level: string }).level !== 'context') levels++
    }
    printed(form, found)
    if (process.env.IMPORT_COUNTS && form === 'own') console.log(`with a level: ${levels}`)
    expectFloors(found, { d2: SEEDED[form] })
    if (form === 'own' && !process.env.IMPORT_ROUNDS) expect(levels).toBeGreaterThan(LEVELS)
  })

  it('says each thing the reference can say of what it leaves out, one and more of it, and refuses in all its words', () => {
    // Both ways: a line or a refusal the reference has new is added to the list.
    expect(saidOf(seen.left, 'd2').sort()).toEqual([...D2_LINES].sort())
    expect(saidOf(seen.refusals, 'd2').sort()).toEqual([...D2_REFUSALS].sort())
    expect([...seen.unported.keys()].filter((why) => !/^another reader's: |the name of what every object of JavaScript has$/.test(why))).toEqual([])
  })

  it.each(Object.keys(LARGE))('reads a large text, %s, as the reference does', (what) => {
    const text = LARGE[what]!(2000)
    const found = tally()
    compared(text, what, found)
    expect(found.counts.d2!.read).toBe(1)
    timed('d2', text, what)
  })

  it('reads what stands deep in one another as far as it says, and says so beyond', () => {
    const nested = (n: number, open: string, inside: string) => `${open.repeat(n)}${inside}${'}'.repeat(n)}`
    const path = (n: number) => times(n, () => 'a').join('.')
    const calls = (n: number) => `shape: sequence_diagram\na; b\n${nested(n, 'g: loop x {', 'a -> b')}`
    for (const text of [nested(199, 'a: {', 'b -> _.c'), `${path(400)} -> b`, calls(100), `a.style.${path(5000)}: 1`]) {
      const found = tally()
      compared(text, 'nested', found)
      expect(found.counts.d2!.read, text.slice(0, 40)).toBe(1)
    }
    // At once, whatever the depth: the reference reads a while, and further down its stack is at its end.
    for (const [text, what] of [
      [nested(200, 'a: {', 'b'), 'blocks of D2'], [nested(100_000, 'a: {', 'b'), 'blocks of D2'], [path(401), 'boxes of D2'], [path(100_000), 'boxes of D2'], [calls(101), 'groups of messages'],
      // A map that spreads itself, where the reference runs until its stack is at its end.
      ['vars: {a: {...${a}}}\n...${a}', 'maps of D2'], ['vars: {a: {bold: ${a}; ...${a}}}\nx.style: {y: 1; ...${a}}', undefined],
    ] as const)
      if (what) expect(readByCore('d2', text)).toEqual({ unported: `${what} too deep in one another` })
      else compared(text, 'a spread among settings', tally())
  })

  it('gives up what would take without end: texts and maps that double, more connections than a diagram can use', () => {
    // Forty doublings: some 10^12 boxes, or characters.
    const maps = `vars: {\n${times(40, (i) => `m${i}: {...\${m${i + 1}}; b: {...\${m${i + 1}}}}`).join('\n')}\nm40: {z}\n}\n...\${m0}`
    const texts = `vars: {\nm0: xxxxxxxxxx\n${times(40, (i) => `m${i + 1}: \${m${i}}\${m${i}}`).join('\n')}\n}\nq: \${m40}`
    expect(left('d2', maps)).toBe('D2 that takes too long to evaluate')
    expect(left('d2', texts)).toBe('vars of D2 that make too long a text')
    expect(left('d2', `${times(500, (i) => `n${i}`).join('\n')}\n* -> *`)).toBe('more connections than the core makes')
    // Below that, all of them, lazily and at once; and globs of any depth, which the reference tries each way there is.
    for (const text of [`* -> *\n${times(60, (i) => `n${i}`).join('\n')}`, `${times(60, (i) => `n${i}`).join('\n')}\n* -> *`, `${times(14, () => 'a').join('.')}\n${times(6, () => '**').join('.')}.style.fill: red`]) compared(text, 'globs', tally())
    expect('read' in readByCore('d2', `${times(390, () => 'a').join('.')}\n${times(100, () => '**').join('.')}.style.fill: red`)).toBe(true)
  })

  it('leaves what JavaScript answers in ways of its own', () => {
    expect(left('d2', 'a: \ud83d')).toBe('a text with half of a character')
    // The names every object has, which the reference finds in its table of shapes.
    expect(left('d2', 'a.shape: constructor')).toBe('a shape with the name of what every object of JavaScript has')
    expect(left('d2', 'constructor')).toBe('a text that starts with the name of what every object of JavaScript has')
    // Not where it only holds them against a list: a constraint, a key, a class.
    for (const text of ['a: {shape: sql_table; b: int {constraint: constructor}}', 'b\nconstructor: {toString.class: __proto__}\n__proto__ -> constructor']) {
      const found = tally()
      compared(text, 'inherited names', found)
      expect(found.counts.d2!.read).toBe(1)
    }
  })
})
