// XMI read for an import in the core (src/import/xmi/, #119) against the reference (`answerXmi` of
// the web app), on the whole answer in the order of its keys: the diagram, where its boxes stood,
// the report and its words, or the words of the refusal; each file as it is, and for its
// interaction alone, as an open sequence diagram asks for it.
//
// The files (xmiTexts.ts): every one the tests of the model read and the journeys open, those of
// other tools among them, what our own export writes of every kind of diagram, seeded ones as other
// tools write them, and changed and broken variants of all of them; and one for each line of the
// report and each refusal (xmiLines.ts). `IMPORT_COUNTS=1` prints what was compared, from which the
// floors are set, `IMPORT_COUNTS=2` also the lines and refusals met; `IMPORT_ROUNDS=n` reads n
// times as many seeded files.
import { readFile } from 'node:fs/promises'
import { DiagramFormatError } from '@drillgram/model'
import { readXmiDiagram, xmiReportText } from '@drillgram/model/xmi-read'
import type { XmiRead } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { answerXmi } from '../../../../apps/web/src/lib/reading/xmi'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { drawnFor, picker, seeded } from './byName'
import { NOTED, REFUSED, foreign, one, own } from './xmiLines'
import { changedXmi, flavours, madeXmi, recordedXmi, writtenXmi } from './xmiTexts'
import { brokenXml } from './xmlTexts'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

type Theirs = { read: XmiRead; words: string } | { refused: string } | { engine: string }

/** What the reference makes of a file; an error of the engine's own is none of its words. */
function byReference(text: string, interaction: boolean): Theirs {
  const answer = answerXmi(text, interaction)
  if ('read' in answer) return { read: answer.read, words: xmiReportText(answer.read.report) }
  try {
    readXmiDiagram(text, { interaction })
  } catch (error) {
    if (error instanceof DiagramFormatError || (error as Error).constructor === Error) return { refused: answer.error }
    return { engine: String(error) }
  }
  throw new Error('read once and refused once')
}

interface Tally {
  read: number
  refused: number
  boxes: number
  lines: number
  notes: Map<string, number>
  refusals: Map<string, number>
  unported: Map<string, number>
}
const tally = (): Tally => ({ read: 0, refused: 0, boxes: 0, lines: 0, notes: new Map(), refusals: new Map(), unported: new Map() })
const add = (to: Map<string, number>, what: string): void => void to.set(what, (to.get(what) ?? 0) + 1)
const count = (of: Map<string, number>) => [...of.values()].reduce((sum, n) => sum + n, 0)

function comparedOnce(text: string, interaction: boolean, what: string, into: Tally): void {
  const ours = core.imports.xmi(text, interaction)
  const theirs = byReference(text, interaction)
  const fail = (why: string) => expect.fail(`${what}${interaction ? ', its interaction' : ''}: ${why}\n${JSON.stringify(text.slice(0, 6000))}`)
  if ('unported' in ours) return add(into.unported, ours.unported)
  if ('engine' in theirs) return fail(`the core answers where JavaScript throws ${theirs.engine}: ${JSON.stringify(ours).slice(0, 300)}`)
  if (JSON.stringify(ours) !== JSON.stringify(theirs)) return fail(firstDifference(ours, theirs) ?? 'the order of keys')
  if ('refused' in theirs) {
    into.refused++
    return add(into.refusals, theirs.refused)
  }
  into.read++
  into.boxes += theirs.read.report.elements
  into.lines += theirs.read.report.relationships
  for (const note of theirs.read.report.notes) add(into.notes, `${note.what} ${note.how}`)
}
/** Compares a file read as it is and read for its interaction. */
function compared(text: string, what: string, into: Tally): void {
  for (const interaction of [false, true]) comparedOnce(text, interaction, what, into)
}

function printed(what: string, of: Tally): void {
  if (!process.env.IMPORT_COUNTS) return
  const sorted = (from: Map<string, number>) => [...from].sort(([a], [b]) => (a < b ? -1 : 1)).map(([said, n]) => `  ${n}\t${said.slice(0, 200)}`)
  console.log([`${what}: ${of.read} read, ${of.refused} refused, ${count(of.unported)} left; ${of.boxes} boxes and ${of.lines} lines`, ...sorted(of.unported), ...(process.env.IMPORT_COUNTS === '2' ? [...sorted(of.notes), ...sorted(of.refusals)] : [])].join('\n'))
}
/** Holds what was compared above its floors, of what was read and refused, and below its ceiling of what the core leaves, for reasons that are known. */
function expectFloors(of: Tally, [read, refused, unported]: readonly [read: number, refused: number, unported: number]): void {
  expect([...of.unported.keys()].filter((why) => !UNPORTED.some((known) => known.test(why)))).toEqual([])
  if (ROUNDS !== 1) return
  expect(of.read, 'read').toBeGreaterThanOrEqual(read)
  expect(of.refused, 'refused').toBeGreaterThanOrEqual(refused)
  expect(count(of.unported), 'left').toBeLessThanOrEqual(unported)
}
const ROUNDS = Number(process.env.IMPORT_ROUNDS ?? 1)

/** The floors, at about half of what was compared when they were set: read, refused, and at most left. */
const FLOORS = {
  recorded: [620, 190, 0],
  written: [680, 0, 0],
  changed: [1800, 670, 10],
  broken: [800, 1700, 10],
  seeded: [3300, 1600, 0],
  edges: [85, 100, 0],
} as const
/** Why the core leaves a file. */
const UNPORTED: RegExp[] = [
  // What the reader of XML leaves (imports.drawings.spec.ts).
  /^an attribute whose name is a number/,
  /^a DOCTYPE with declarations within the document$/,
  /^half of a character by its code$/,
  /^words of an error that (?:name|start in) half a character$/,
  /^a tag cut within a character$/,
]

/** What our own export writes, made once: writing it takes longer than reading it. */
let ours: string[] | undefined
const written = (): string[] => (ours ??= [...writtenXmi(24)])

const times = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i))
const cls = (id: string, inside = '', said = '') => `<packagedElement xmi:type="uml:Class" xmi:id="${id}" name="${id}" ${said}>${inside}</packagedElement>`

describe('XMI read for an import in the core against the reference (#119)', { timeout: 600_000 }, () => {
  it('reads every file of the reference’s tests, the journeys and other tools as the reference does', () => {
    expect(flavours().length).toBeGreaterThanOrEqual(10)
    const found = tally()
    for (const [n, text] of recordedXmi().entries()) compared(text, `file ${n}`, found)
    printed('recorded', found)
    expectFloors(found, FLOORS.recorded)
  })

  it('reads back what our own export writes of every kind of diagram as the reference does', () => {
    const found = tally()
    for (const [n, text] of written().entries()) compared(text, `diagram ${n}`, found)
    printed('written', found)
    expect(found.lines).toBeGreaterThan(1000)
    expectFloors(found, FLOORS.written)
  })

  it('reads changed and broken variants of all of them as the reference does', () => {
    const [changed, broken] = [tally(), tally()]
    const made = seeded(114)
    const text = picker([...recordedXmi(), ...written(), ...times(600, (n) => madeXmi(made, n % 2 === 0))].filter((text) => text.length < 30_000))
    for (let n = 0; n < 2500 * ROUNDS; n++) {
      const [changes, breaks] = [drawnFor(`changed ${n}`), drawnFor(`broken ${n}`)]
      compared(changedXmi(changes, text(changes), text(changes)), `changed ${n}`, changed)
      compared(brokenXml(breaks, text(breaks), text(breaks)), `broken ${n}`, broken)
    }
    printed('changed', changed)
    printed('broken', broken)
    expectFloors(changed, FLOORS.changed)
    expectFloors(broken, FLOORS.broken)
  })

  it('reads seeded files as other tools write them as the reference does', () => {
    const found = tally()
    const random = seeded(1114)
    for (let n = 0; n < 5000 * ROUNDS; n++) compared(madeXmi(random, n % 2 === 0), `seeded ${n}`, found)
    printed('seeded', found)
    expect(found.lines).toBeGreaterThan(8500)
    expectFloors(found, FLOORS.seeded)
  })

  it.each(REFUSED)('refuses as the reference does: %s', (words, file, interaction) => {
    expect(core.imports.xmi(file, interaction === true)).toEqual({ refused: words })
    compared(file, words, tally())
  })

  it.each(NOTED)('reports as the reference does: %s', (line, file, interaction) => {
    const ours = core.imports.xmi(file, interaction === true)
    expect('words' in ours && ` ${ours.words}`).toContain(` ${line}`)
    compared(file, line, tally())
  })

  it('names the line where a file is no XML', () => {
    expect(core.imports.xmi('<a>\n<b></c>\n</a>', false)).toEqual({ refused: "Line 2: This is no XML: Expected closing tag 'b' (opened in line 2, col 1) instead of closing tag 'c'." })
  })

  it('reads as the reference does what lies on an edge that seeds seldom meet', () => {
    const found = tally()
    const literal = (type: string, said: string) => `<packagedElement xmi:type="uml:InstanceSpecification" xmi:id="i" name="i"><slot><value xmi:type="uml:${type}" ${said}/></slot></packagedElement>`
    const bounds = (low: string, high: string) => cls('a', `<ownedAttribute name="x"><lowerValue ${low}/><upperValue ${high}/></ownedAttribute>`)
    for (const [n, text] of [
      // Values: each literal with and without what it says, the numbers of a multiplicity as JavaScript reads them.
      ...['LiteralNull', 'LiteralString', 'LiteralBoolean', 'LiteralInteger', 'LiteralReal', 'OpaqueExpression', 'Comment', 'Expression', 'InstanceValue'].flatMap((type) => ['', 'value="x"', 'body="b"', 'body="b" value="x"'].map((said) => foreign(literal(type, said)))),
      ...['0', '1', '-1', '*', '', ' ', '0x10', '1e3', '1.0', '1.5', 'x', '1e21', '1e400', '123456789012345678901234', '-0', '+2'].flatMap((value) => [foreign(bounds(`value="${value}"`, 'value="3"')), foreign(bounds('', `value="${value}"`))]),
      // The same id for many things, an empty one, one of the names every object of JavaScript has.
      foreign(cls('constructor') + cls('') + cls('__proto__') + cls('toString'), '<umldi:UMLClassDiagram><ownedElement xmi:type="umldi:UMLShape" modelElement="constructor"><bounds x="1" y="2"/></ownedElement><ownedElement xmi:type="umldi:UMLShape" modelElement="__proto__"><bounds x="3" y="4"/></ownedElement></umldi:UMLClassDiagram>'),
      foreign(cls('', '<generalization general="gone"/><ownedAttribute name="x" type="gone"/>') + '<packagedElement xmi:type="uml:Dependency"/>'),
      own('constructor __proto__', one('Class', 'constructor', 'uml="none"') + one('Class', '__proto__', 'uml="none"'), { beside: '<umldi:UMLClassDiagram><ownedElement xmi:type="umldi:UMLShape" modelElement="constructor"><bounds x="1" y="2"/></ownedElement></umldi:UMLClassDiagram>' }),
      foreign(cls('a'), '<S:__proto__ base_Class="a" size="1"/><S:constructor base_Class="a" _1="1"/>'),
      foreign(cls('a'), '<S:constructor base_Class="a" __proto__="x"/>'),
      own('a', one('Class', 'a'), { beside: '<S:__proto__ base_Element="a" size="1"/><S:s base_Element="a" a="1"><xmi:Extension extender="Drillgram"><drillgram><tag name="10" value="b"/><tag name="2" value="c"/><tag name="a" value="d"/></drillgram></xmi:Extension></S:s>' }),
      // A state that is not there, a profile that is no box.
      foreign('<packagedElement xmi:type="uml:Interaction" xmi:id="i"><lifeline xmi:id="a" name="b"/><fragment xmi:type="uml:StateInvariant" covered="a"><invariant constrainedElement="gone"/></fragment></packagedElement>'),
      `<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001"><uml:Profile name="P" href="x"><packagedElement xmi:type="uml:Extension" memberEnd="e"/><ownedAttribute xmi:id="e" name="base_Class"/></uml:Profile></xmi:XMI>`,
      // Elements without an id: a line of one, a pin of one, an empty id and a uuid, a uuid alone.
      foreign('<packagedElement xmi:type="uml:Class" name="A"><generalization general="b"/><ownedOperation name="go"/></packagedElement><packagedElement xmi:type="uml:Class" name="C"><generalization general="b"/></packagedElement>' + cls('b')),
      foreign(`<packagedElement xmi:type="uml:Activity" xmi:id="act"><node xmi:type="uml:OpaqueAction" name="A"><outputValue xmi:type="uml:OutputPin" xmi:id="p"/></node><node xmi:type="uml:OpaqueAction" xmi:id="b" name="B"/><edge xmi:type="uml:ObjectFlow" xmi:id="f" source="p" target="b"/></packagedElement>`),
      foreign('<packagedElement xmi:type="uml:Class" xmi:id="" xmi:uuid="u" name="A"/><packagedElement xmi:type="uml:Class" xmi:uuid="" xmi:id="v" name="B"/><packagedElement xmi:type="uml:Class" xmi:uuid="w" name="C"/><packagedElement xmi:type="uml:Dependency" client="u" supplier="v"/><packagedElement xmi:type="uml:Dependency" client="w" supplier=""/>'),
      // Boundaries without an id, or of a box's.
      ...['', 'xmi:id=""', 'xmi:id="undefined"', 'xmi:id="a"', 'xmi:id="1"'].flatMap((id) => ['boundary', 'enclosing'].map((role) => own('a undefined', one('Class', 'a', 'uml="none"') + one('Class', 'undefined', 'uml="none"') + `<packagedElement xmi:type="uml:Component" ${id} name="S"><xmi:Extension extender="Drillgram"><drillgram role="${role}" members="a"/></xmi:Extension></packagedElement>`))),
      // Ids that become the same, ids that begin with a digit, places by number.
      foreign(cls('a-b') + cls('a.b') + cls('a_b') + cls('1') + cls('_1') + cls('日本') + cls('a_b_2')),
      foreign(cls('b') + cls('10') + cls('2') + cls('01'), `<umldi:UMLClassDiagram>${['b', '10', '01', '2'].map((id, x) => `<ownedElement xmi:type="umldi:UMLShape" modelElement="${id}"><bounds x="${x}" y="0"/></ownedElement>`).join('')}</umldi:UMLClassDiagram>`),
      // Packages around all, one in another, and one that holds a note alone.
      foreign(`<packagedElement xmi:type="uml:Package" xmi:id="p"><packagedElement xmi:type="uml:Package" xmi:id="q">${cls('a')}${cls('b')}</packagedElement></packagedElement>`),
      foreign('<packagedElement xmi:type="uml:Package" xmi:id="p"/>'),
      foreign('<packagedElement xmi:type="uml:Package" xmi:id="p"><ownedRule xmi:type="uml:Constraint"><specification xmi:type="uml:OpaqueExpression" body="x"/></ownedRule></packagedElement>'),
      // A model of two, a package for a model, a model with nothing in it.
      `<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001"><uml:Package name="P"/><uml:Model name="M"><packagedElement xmi:type="uml:Actor"/></uml:Model></xmi:XMI>`,
      foreign(''),
      // Half of nothing: an interaction of lifelines alone, one of nothing.
      foreign('<packagedElement xmi:type="uml:Interaction" xmi:id="i"/>'),
      foreign('<packagedElement xmi:type="uml:Interaction" xmi:id="i"><lifeline xmi:id="a"/><lifeline xmi:id="a" name="b"/></packagedElement>'),
    ].entries())
      compared(text, `edge ${n}`, found)
    printed('edges', found)
    expectFloors(found, FLOORS.edges)
  })

  it('reads a large file of either kind as the reference does', () => {
    const large = foreign(
      times(3000, (i) => cls(`c${i}`, `<ownedAttribute xmi:id="a${i}" name="other" type="c${(i * 7) % 3000}"/><ownedComment><body>Says ${i}</body></ownedComment><generalization general="c${(i * 3 + 1) % 3000}"/>`)).join(''),
      `<umldi:UMLClassDiagram>${times(3000, (i) => `<ownedElement xmi:type="umldi:UMLShape" modelElement="c${i}"><bounds x="${i}" y="0" width="100" height="50"/></ownedElement>`).join('')}</umldi:UMLClassDiagram>`,
    )
    const ours = own(times(2000, (i) => `c${i}`).join(' '), times(2000, (i) => one('Class', `c${i}`, 'uml="none"')).join('') + times(1999, (i) => one('Dependency', `c${i}.to.c${i + 1}`, 'uml="none"', '', '')).join(''), { relationships: times(1999, (i) => `c${i}.to.c${i + 1}`).join(' ') })
    const found = tally()
    for (const [what, text] of [['another tool’s', large], ['our own', ours]] as const) {
      comparedOnce(text, false, what, found)
      if (!process.env.IMPORT_COUNTS) continue
      const took = (run: () => unknown) => Math.min(...times(3, () => ((from) => (run(), performance.now() - from))(performance.now())))
      console.log(`large, ${what}, ${text.length} characters: the core ${took(() => core.imports.xmi(text, false)).toFixed(1)} ms, the reference ${took(() => byReference(text, false)).toFixed(1)} ms`)
    }
    expect(found.read).toBe(2)
  })

  // That more of each is no more work each is counted in src/import/xmi/mod.rs.
  it('answers for a file that is deep, and says so of one that makes more of itself than the memory holds', () => {
    const long = 'x'.repeat(100_000)
    const nested = (n: number, inside: string) => `${'<packagedElement xmi:type="uml:Package">'.repeat(n)}${inside}${'</packagedElement>'.repeat(n)}`
    const files: [what: string, file: string, interaction: boolean, answer: object][] = [
      ['packages in packages', foreign(nested(90, cls('a') + cls('b'))), false, { read: expect.anything() }],
      ['more packages in packages than the reader of XML takes', foreign(nested(5000, cls('a'))), false, { refused: 'Maximum nested tags exceeded' }],
      ['a long name each of many features refers to', foreign(cls('a', times(20_000, () => '<ownedAttribute name="x" type="t"/>').join('')) + `<packagedElement xmi:type="uml:Class" xmi:id="t" name="${long}"/>`), false, { unported: 'a file that makes more text of itself than the memory holds' }],
      ['many constraints of one relationship each', foreign(cls('a') + times(4000, (i) => `<packagedElement xmi:type="uml:Dependency" xmi:id="d${i}" client="a" supplier="a"/><packagedElement xmi:type="uml:Constraint" constrainedElement="d${i}"/>`).join('')), false, { read: expect.anything() }],
      ['many messages on gates none of which binds', foreign(`<packagedElement xmi:type="uml:Interaction" xmi:id="i">${times(3000, (i) => `<formalGate xmi:id="g${i}" name="g"/><message xmi:id="m${i}" sendEvent="g${i}" receiveEvent="r${i}"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="r${i}" message="m${i}"/>`).join('')}${times(3000, () => '<fragment xmi:type="uml:InteractionUse" refersTo="i"/>').join('')}</packagedElement>`), true, { read: expect.anything() }],
      ['a use of many gates that refers to its interaction after them', foreign(`<packagedElement xmi:type="uml:Interaction" xmi:id="i">${times(20_000, (i) => `<message xmi:id="m${i}" sendEvent="g${i}" receiveEvent="r"/>`).join('')}<fragment xmi:type="uml:OccurrenceSpecification" xmi:id="r"/>${times(20_000, (i) => `<fragment xmi:type="uml:MessageOccurrenceSpecification" message="m${i}"/>`).join('')}<fragment xmi:type="uml:InteractionUse">${times(20_000, (i) => `<actualGate xmi:id="g${i}"/>`).join('')}<refersTo xmi:idref="i"/></fragment></packagedElement>`), true, { read: expect.anything() }],
      ['boxes of our own each in the next', own(times(5000, (i) => `c${i}`).join(' '), times(5000, (i) => one('Class', `c${i}`, `uml="none"${i < 4999 ? ` inside="c${i + 1}"` : ''}`)).join('')), false, { read: expect.anything() }],
    ]
    for (const [what, file, interaction, answer] of files) expect(core.imports.xmi(file, interaction), what).toMatchObject(answer)
  })
})
