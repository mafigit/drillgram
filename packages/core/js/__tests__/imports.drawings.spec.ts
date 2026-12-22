// Drawings read for the tool `import_diagram` in the core (src/import/excalidraw/, drawio/ and xml/,
// #119) against the reference as the tool calls it (readByApp.ts), on the whole answer in the order
// of its keys: the diagram, what was left out, the words of the report, or the words of the refusal.
// The XML under draw.io's files, and the diagram a PNG carries, each on their own too.
//
// The texts: every one the tests of the model and of the web app read and the journeys paste or
// open (drawingTexts.ts), seeded ones made as somebody draws (excalidrawTexts.ts, drawioTexts.ts,
// xmlTexts.ts), and broken variants of all of them. `IMPORT_COUNTS=1` prints what was compared, from
// which the floors are set.
import { readFile } from 'node:fs/promises'
import { deflateRawSync } from 'node:zlib'
import { DiagramFormatError } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadD2Reader } from '../../../../apps/web/src/lib/pastedKind'
import { drawioOfPng } from '../../../model/src/diagram/drawioPng'
import { HTML_ENTITIES } from '../../../model/src/diagram/htmlEntities'
import { inflateRaw } from '../../../model/src/diagram/inflate'
import { parseXml } from '../../../model/src/uml/xmiDom'
import type { XmiElement } from '../../../model/src/uml/xmiDom'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { LINES, REFUSALS, SELDOM_DRAWIO, SELDOM_XML } from './drawingLines'
import { recorded, recordedDrawings, writtenDrawings } from './drawingTexts'
import { brokenBytes, brokenDrawio, madeDrawio, madePng, madeStream, streamed } from './drawioTexts'
import { brokenScene, madeExcalidraw, packedText } from './excalidrawTexts'
import { brokenText, pick, seeded } from './mermaidTexts'
import { byApp } from './readByApp'
import { brokenXml, madeXml } from './xmlTexts'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  await loadD2Reader()
})

type Kind = 'excalidraw' | 'drawio' | 'png' | 'xml'
type Answer = { read: unknown } | { refused: string; line?: number } | { unported: string }
type Theirs = { read: unknown } | { refused: string; line?: number } | { elsewhere: true } | { engine: string }
interface Tally {
  read: number
  refused: number
  unported: Map<string, number>
  left: Map<string, number>
  refusals: Map<string, number>
}
const tally = (): Tally => ({ read: 0, refused: 0, unported: new Map(), left: new Map(), refusals: new Map() })
const add = (to: Map<string, number>, what: string) => to.set(what, (to.get(what) ?? 0) + 1)
/** What all tests of this file saw together, for the lists at the end. */
const seen: Record<Kind, Tally> = { excalidraw: tally(), drawio: tally(), png: tally(), xml: tally() }

/** A line of a report or a refusal without what it counts or names. */
const shapeOf = (said: string) => said.replace(/^\d+ /, '# ').replace(/"[^]*"/, '"…"')

/** Compares an answer with the reference's, whole, and counts it. */
function told(kind: Kind, ours: Answer, theirs: Theirs, what: string, given: string, into: Tally): void {
  const fail = (why: string) => expect.fail(`${what} (${kind}): ${why}\n${JSON.stringify(given.slice(0, 3000))}`)
  const both = [into, seen[kind]]
  if ('unported' in ours) return both.forEach((each) => add(each.unported, ours.unported))
  if ('elsewhere' in theirs) return fail(`the core answers what another reader takes: ${JSON.stringify(ours).slice(0, 300)}`)
  if ('engine' in theirs) return fail(`the core answers where JavaScript throws ${theirs.engine}: ${JSON.stringify(ours).slice(0, 300)}`)
  if (JSON.stringify(ours) !== JSON.stringify(theirs)) return fail(firstDifference(ours, theirs) ?? 'the order of keys')
  for (const each of both) {
    if ('refused' in ours) {
      each.refused++
      add(each.refusals, kind === 'xml' ? ours.refused : shapeOf(ours.refused))
    } else {
      each.read++
      if (kind === 'excalidraw' || kind === 'drawio') for (const said of (ours.read as { left: string[] }).left) add(each.left, shapeOf(said))
    }
  }
}

function comparedText(kind: 'excalidraw' | 'drawio', text: string, what: string, into: Tally, format: string = kind): void {
  const ours = core.imports.read(format, text)
  const theirs = byApp(format, text)
  told(kind, ours, theirs, `${what}, as ${format}`, text, into)
}

/** What the reference makes of something: read, or refused in its words, or an error of the engine's own. */
function byReference(read: () => unknown): Theirs {
  try {
    return { read: read() }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    // The XML parser's own errors are plain ones.
    if (!(error instanceof DiagramFormatError) && error.constructor !== Error) return { engine: `${error.name}: ${error.message}` }
    return { refused: error.message, ...(error instanceof DiagramFormatError && error.line !== undefined && { line: error.line }) }
  }
}

const comparedPng = (bytes: Uint8Array, what: string, into: Tally) => told('png', core.imports.drawioOfPng(bytes), byReference(() => drawioOfPng(bytes)), what, Buffer.from(bytes).toString('base64'), into)

/** An element without the way up, its keys in the order the core gives them. */
const plain = ({ ns, local, attributes, children, text, parent: _, ...said }: XmiElement): unknown => ({ ns, local, attributes, children: children.map(plain), text, ...said })
const comparedXml = (text: string, what: string, into: Tally) => told('xml', core.imports.xml(text), byReference(() => plain(parseXml(text))), what, text, into)

const count = (of: Map<string, number>) => [...of.values()].reduce((sum, n) => sum + n, 0)
function printed(what: string, of: Tally): void {
  if (!process.env.IMPORT_COUNTS) return
  const sorted = (from: Map<string, number>) => [...from].sort(([a], [b]) => (a < b ? -1 : 1)).map(([said, n]) => `  ${n}\t${said.slice(0, 200)}`)
  console.log([`${what}: ${of.read} read, ${of.refused} refused, ${count(of.unported)} left`, ...sorted(of.unported), ...(process.env.IMPORT_COUNTS === '2' ? [...sorted(of.left), ...sorted(of.refusals)] : [])].join('\n'))
}
/** Holds what was compared above its floors, of what was read and refused, and below its ceiling of what the core leaves. */
function expectFloors(of: Tally, [read, refused, unported]: readonly [read: number, refused: number, unported: number]): void {
  expect(of.read, 'read').toBeGreaterThanOrEqual(read)
  expect(of.refused, 'refused').toBeGreaterThanOrEqual(refused)
  expect(count(of.unported), 'left').toBeLessThanOrEqual(unported)
}

/** The floors, at about half of what was compared when they were set: read, refused, and at most left. */
const FLOORS = {
  excalidraw: { recorded: [500, 22, 0], broken: [1900, 640, 80], seeded: [5300, 570, 300] },
  drawio: { recorded: [200, 9, 0], broken: [1200, 480, 20], seeded: [4500, 1900, 250] },
  png: { recorded: [470, 400, 0], seeded: [7000, 4800, 0] },
  xml: { recorded: [1750, 1850, 20], seeded: [8700, 10_700, 2000] },
} as const
/** Why the core leaves a drawing that is not made to be too much for it. */
const UNPORTED: Record<Kind, RegExp[]> = {
  excalidraw: [/^a field of a type Excalidraw never writes/, /what every object of JavaScript has$/, /^JSON that JavaScript reads and the core does not$/],
  drawio: [/^a placeholder with the name of a function of every object$/, /^half of a character by its code$/, /^words of an error that (?:name|start in) half a character$/, /^an attribute whose name is a number/, /^D2$/],
  png: [],
  xml: [/^an attribute whose name is a number/, /what every object of JavaScript has$/, /^a DOCTYPE with declarations within the document$/, /^half of a character by its code$/, /^words of an error that (?:name|start in) half a character$/, /^a tag cut within a character$/],
}

const times = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i))
const model = (cells: string) => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`
const page = (stream: Uint8Array | string) => `<diagram>${deflateRawSync(stream).toString('base64')}</diagram>`
const vertex = (id: string, more: { value?: string; style?: string; parent?: string; at?: readonly [x: number, y: number, width: number, height: number] } = {}) => {
  const [x, y, width, height] = more.at ?? [0, 0, 40, 30]
  return `<mxCell id="${id}" value="${more.value ?? 'x'}" style="${more.style ?? ''}" vertex="1" parent="${more.parent ?? '1'}"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`
}
const element = (id: string, type: string, x: number, y: number, width: number, height: number, more: object = {}) => ({ id, type, x, y, width, height, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', groupIds: [], frameId: null, ...more })
const scene = (elements: readonly object[]) => JSON.stringify({ type: 'excalidraw', version: 2, elements, files: {} })

/** Drawings of so many shapes, each with a text and an arrow to another. */
const LARGE = {
  excalidraw: (n: number) =>
    scene(
      times(n, (i) => {
        const [x, y] = [(i % 40) * 260, Math.floor(i / 40) * 140]
        const to = (i * 7 + 1) % n
        const by = [((to % 40) - (i % 40)) * 260, (Math.floor(to / 40) - Math.floor(i / 40)) * 140]
        return [
          element(`s${i}`, 'rectangle', x, y, 180, 80, { backgroundColor: '#a5d8ff' }),
          element(`t${i}`, 'text', x + 10, y + 10, 100, 25, { text: `Service ${i}\ndoes its part`, containerId: `s${i}` }),
          element(`a${i}`, 'arrow', x + 90, y + 40, 1, 1, { points: [[0, 0], by], startBinding: { elementId: `s${i}` }, endBinding: { elementId: `s${to}` }, endArrowhead: 'arrow' }),
        ]
      }).flat(),
    ),
  drawio: (n: number) =>
    `<mxfile><diagram name="Large">${model(
      times(n, (i) => {
        const box = vertex(`c${i}`, { value: `Service ${i}&lt;br&gt;does its part`, style: 'rounded=1;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;', at: [(i % 40) * 200, Math.floor(i / 40) * 100, 160, 60] })
        return `${box}<mxCell id="e${i}" value="calls" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="c${i}" target="c${(i * 7 + 1) % n}"><mxGeometry relative="1" as="geometry"/></mxCell>`
      }).join(''),
    )}</diagram></mxfile>`,
}

describe('a drawing read for an import in the core against the reference (#119)', { timeout: 600_000 }, () => {
  it('finds the drawings the journeys and the web app’s tests make', () => {
    for (const [kind, files] of [
      ['excalidraw', ['e2e/j180-excalidraw-import.spec.ts']],
      ['drawio', ['e2e/j182-drawio-import.spec.ts']],
    ] as const)
      for (const file of files) expect(writtenDrawings(kind).get(file)?.length, file).toBeGreaterThan(0)
  })

  it('reads every drawing of Excalidraw’s of the reference’s tests and of the journeys as the reference does, and broken variants of them', () => {
    const texts = recordedDrawings('excalidraw')
    const [whole, broken] = [tally(), tally()]
    for (const [n, text] of texts.entries()) for (const format of ['excalidraw', 'mermaid']) comparedText('excalidraw', text, `text ${n}`, whole, format)
    const random = seeded(180)
    for (const [n, text] of texts.entries())
      for (let variant = 0; variant < (text.length > 30_000 ? 1 : 10); variant++)
        comparedText('excalidraw', (random() < 0.7 ? brokenScene(random, text) : undefined) ?? brokenText(random, text, pick(random, texts)), `text ${n}, variant ${variant}`, broken)
    printed('Excalidraw, recorded', whole)
    printed('Excalidraw, broken', broken)
    expectFloors(whole, FLOORS.excalidraw.recorded)
    expectFloors(broken, FLOORS.excalidraw.broken)
  })

  it('reads seeded drawings of Excalidraw’s as the reference does, and broken variants of them', () => {
    const found = tally()
    const random = seeded(1180)
    for (let n = 0; n < 6000; n++) {
      const text = madeExcalidraw(random, n % 3 !== 0)
      comparedText('excalidraw', text, `drawing ${n}`, found)
      const broken = brokenScene(random, text)
      if (broken !== undefined) comparedText('excalidraw', broken, `drawing ${n}, broken`, found)
      // Cut or changed anywhere, and named as another format, as somebody pastes it.
      if (n % 5 === 0) comparedText('excalidraw', brokenText(random, text, text), `drawing ${n}, cut`, found, 'mermaid')
    }
    printed('Excalidraw, seeded', found)
    expectFloors(found, FLOORS.excalidraw.seeded)
  })

  it('reads every diagram of draw.io’s of the reference’s tests and of the journeys as the reference does, and broken variants of them', () => {
    const texts = recordedDrawings('drawio')
    const [whole, broken] = [tally(), tally()]
    for (const [n, text] of [...texts, ...SELDOM_DRAWIO].entries()) for (const format of ['drawio', 'mermaid']) comparedText('drawio', text, `text ${n}`, whole, format)
    const random = seeded(182)
    for (const [n, text] of texts.entries())
      for (let variant = 0; variant < (text.length > 30_000 ? 1 : 16); variant++) comparedText('drawio', brokenDrawio(random, text, pick(random, texts)), `text ${n}, variant ${variant}`, broken)
    printed('draw.io, recorded', whole)
    printed('draw.io, broken', broken)
    expectFloors(whole, FLOORS.drawio.recorded)
    expectFloors(broken, FLOORS.drawio.broken)
  })

  it('reads seeded diagrams of draw.io’s as the reference does, and broken variants of them', () => {
    const found = tally()
    const random = seeded(1182)
    for (let n = 0; n < 6000; n++) {
      const text = madeDrawio(random, n % 3 !== 0)
      comparedText('drawio', text, `diagram ${n}`, found)
      comparedText('drawio', brokenDrawio(random, text, text), `diagram ${n}, broken`, found)
      if (n % 5 === 0) comparedText('drawio', brokenDrawio(random, text, text), `diagram ${n}, broken`, found, pick(random, ['mermaid', 'd2', 'excalidraw']))
    }
    printed('draw.io, seeded', found)
    expectFloors(found, FLOORS.drawio.seeded)
  })

  it('takes the diagram out of a PNG as the reference does, and unpacks what a page or a PNG packs', () => {
    const found = tally()
    const random = seeded(2182)
    const bytes = (one: string) => new Uint8Array(Buffer.from(one, 'base64'))
    for (const [n, png] of recorded<string>('png').map(bytes).entries()) {
      comparedPng(png, `PNG ${n}`, found)
      for (let variant = 0; variant < 6; variant++) comparedPng(brokenBytes(random, png), `PNG ${n}, variant ${variant}`, found)
    }
    for (const [n, stream] of recorded<string>('packed').map(bytes).entries()) comparedPng(streamed(stream), `stream ${n}`, found)
    printed('PNG, recorded', found)
    expectFloors(found, FLOORS.png.recorded)
    const made = tally()
    for (let n = 0; n < 6000; n++) {
      const png = madePng(random, n % 2 ? madeDrawio(random, false).slice(0, 400) : 'aé b+c', n % 3 !== 0)
      comparedPng(png, `made PNG ${n}`, made)
      comparedPng(brokenBytes(random, png), `made PNG ${n}, broken`, made)
      const stream = madeStream(random)
      comparedPng(streamed(stream), `made stream ${n}`, made)
      comparedPng(streamed(brokenBytes(random, stream)), `made stream ${n}, broken`, made)
    }
    printed('PNG, seeded', made)
    expectFloors(made, FLOORS.png.seeded)
  })

  it('reads XML as the reference does, whole and broken: the documents of its tests and seeded ones', () => {
    const texts = [...new Set(recorded<string>('xml'))]
    const [whole, made] = [tally(), tally()]
    for (const [n, text] of [...texts, ...SELDOM_XML].entries()) comparedXml(text, `document ${n}`, whole)
    const random = seeded(37)
    const small = texts.filter((text) => text.length < 20_000)
    for (const [n, text] of small.entries()) for (let variant = 0; variant < 5; variant++) comparedXml(brokenXml(random, text, pick(random, small)), `document ${n}, variant ${variant}`, whole)
    let last = '<a/>'
    for (let n = 0; n < 20_000; n++) {
      const text = madeXml(random, n % 4 !== 0)
      comparedXml(text, `seeded ${n}`, made)
      comparedXml(brokenXml(random, text, last), `seeded ${n}, broken`, made)
      last = text
    }
    printed('XML, recorded and broken', whole)
    printed('XML, seeded', made)
    expectFloors(whole, FLOORS.xml.recorded)
    expectFloors(made, FLOORS.xml.seeded)
  })

  it('says each thing the reference can say of what it leaves out, one and more of it, and refuses in all its words', () => {
    // Both ways: a line the reference has new is added to the list.
    for (const kind of ['excalidraw', 'drawio'] as const) expect([...seen[kind].left.keys()].sort(), kind).toEqual([...LINES[kind]].sort())
    for (const kind of ['excalidraw', 'drawio', 'png', 'xml'] as const) {
      const refused = [...seen[kind].refusals.keys()]
      expect(REFUSALS[kind].filter((part) => !refused.some((one) => one.includes(part))), kind).toEqual([])
      // What the core leaves is one of these: not a refusal it has no words for.
      expect([...seen[kind].unported.keys()].filter((why) => !UNPORTED[kind].some((known) => known.test(why))), kind).toEqual([])
    }
  })

  it.each(['excalidraw', 'drawio'] as const)('reads a large drawing of the kind %s as the reference does', (kind) => {
    const text = LARGE[kind](2000)
    const found = tally()
    comparedText(kind, text, 'a large one', found)
    expect(found.read).toBe(1)
    if (!process.env.IMPORT_COUNTS) return
    const took = (run: () => unknown) => Math.min(...times(5, () => ((from) => (run(), performance.now() - from))(performance.now())))
    console.log(`large ${kind}, ${text.length} characters: the core ${took(() => core.imports.read(kind, text)).toFixed(1)} ms, the reference ${took(() => byApp(kind, text)).toFixed(1)} ms`)
  })

  it('reads every character HTML has a name for, and none of another name', () => {
    const names = [...HTML_ENTITIES.keys(), ...[...HTML_ENTITIES.keys()].flatMap((name) => [name.toUpperCase(), name.toLowerCase(), `${name}x`]), 'check', 'phone', 'NotEqual', 'bigstar', 'constructor', 'toString']
    const found = tally()
    comparedText('drawio', model(names.map((name, i) => vertex(`c${i}`, { value: `[&amp;${name};]`, style: 'html=1' })).join('')), 'the names', found)
    expect(found.read).toBe(1)
  })

  it('takes a text that runs over the edge of a shape for its label as far as the reference does', () => {
    const found = tally()
    // The rim that may stand out is a tenth of the text's height, 24 at most.
    for (const [width, height] of [[600, 300], [600, 100], [90, 25]] as const)
      for (let x = -30; x <= 2; x += 0.5) comparedText('excalidraw', scene([element('a', 'rectangle', 0, 0, 1000, 1000), element('t', 'text', x, 300, width, height, { text: 'A text of some length\nover two lines' })]), `at ${x}`, found)
    expectFloors(found, [195, 0, 0])
  })

  it('reads as the reference does what lies on an edge that seeds seldom meet', () => {
    const [drawings, pages, pictures] = [tally(), tally(), tally()]
    const box = (id: string, x: number, y: number, more: object = {}) => element(id, 'rectangle', x, y, 200, 100, more)
    const line = (type: string, points: readonly (readonly [number, number])[]) => element('l', type, 0, 0, 50, 50, { points, backgroundColor: '#ffc9c9', fillStyle: 'solid' })
    const obsidian = (packed: string) => `---\nexcalidraw-plugin: parsed\n---\n\`\`\`compressed-json\n${packed}\n\`\`\`\n`
    const small = packedText(scene([box('a', 0, 0)]))
    for (const [n, text] of [
      // Piles that go less than one to a side, both ways, and a note that covers less than one of a shape.
      ...[[0.5, 10], [10, 0.5], [0.5, -10], [-0.5, 10], [0.5, 0.5], [0, 10]].map(([dx, dy]) => scene([box('a', 0, 0), box('b', dx!, dy!), box('c', 2 * dx!, 2 * dy!)])),
      ...[0.5, 1, 2, 0].map((over) => scene([box('a', 0, 0), element('n', 'stickynote', 200 - over, 99.5, 100, 100, { containerId: null })])),
      // Lines of two and three points that end where they start.
      ...['line', 'arrow', 'freedraw'].flatMap((type) => [line(type, [[0, 0], [0, 0]]), line(type, [[0, 0], [9, 9], [0, 0]]), line(type, [[0, 0], [9, 9], [9, 0], [0, 0]])]).map((one) => scene([one, box('a', 300, 0)])),
      // Next to nothing turned, by one turn or more.
      ...[5e-7, 2e-6, -5e-7, 2 * Math.PI, 7, Math.PI, 4 * Math.PI + 5e-7].map((angle) => scene([box('a', 0, 0, { angle })])),
      ...[0, 0.5, 1, -1].map((fontSize) => scene([element('l', 'line', 0, 0, 50, 50, { points: [[0, 0], [50, 50]], groupIds: ['g'] }), element('t', 'text', 5, 5, 20, 20, { text: 'so', fontSize, groupIds: ['g'] })])),
      ...[small, `${small}~`, `${small}\u00e9`, `~${small}`, small.slice(0, -4), 'Q===', 'Q'].map(obsidian),
    ].entries()) comparedText('excalidraw', text, `drawing ${n}`, drawings)
    const loose = (more: string) => `<mxCell id="e" edge="1" parent="1" value="so" style="${more}"><mxGeometry relative="1" as="geometry"><mxPoint x="3" y="4" as="sourcePoint"/><mxPoint x="90" y="70" as="targetPoint"/></mxGeometry></mxCell>`
    const stack = (style: string) => vertex('s', { style, at: [0, 0, 200, 90], value: 'orders' }) + vertex('r', { parent: 's', style: 'text', value: 'id: int', at: [0, 30, 200, 30] })
    for (const [n, cells] of [
      ...['', 'align=left', 'align=right;verticalAlign=top', 'endArrow=none'].map(loose),
      ...['shape=swimlane', 'swimlane', 'shape=swimlane;fillColor=#d5e8d4', 'swimlane;ellipse', 'ellipse;swimlane'].map((style) => vertex('a', { style })),
      ...['childLayout=tableLayout', 'childLayout=tableLayout;swimlane', 'childLayout=stackLayout', 'shape=table;childLayout=tableLayout'].map(stack),
      // A row that is a lane of its own, and a container as large as what lies on it.
      vertex('s', { style: 'swimlane;childLayout=stackLayout', at: [0, 0, 200, 90] }) + vertex('r', { parent: 's', style: 'swimlane', at: [0, 30, 200, 30] }),
      vertex('s', { style: 'container=1', at: [0, 0, 200, 90] }) + vertex('r', { at: [0, 0, 200, 90] }),
    ].entries()) comparedText('drawio', model(cells), `page ${n}`, pages)
    // Every pair of first bytes that may be zlib's header, before what is packed as zlib and as nothing.
    const raw = deflateRawSync(model(vertex('a')))
    for (let method = 0; method < 256; method++)
      for (const flags of [...times(9, (i) => i * 31 + ((31 - ((method * 256) % 31)) % 31)).filter((one) => one < 256), 7]) comparedPng(streamed(Buffer.from([method, flags, ...raw, 0, 0, 0, 0])), `the header ${method} ${flags}`, pictures)
    for (const [what, found] of [['edges of Excalidraw', drawings], ['edges of draw.io', pages], ['headers of zlib', pictures]] as const) printed(what, found)
    expectFloors(drawings, [30, 2, 0])
    expectFloors(pages, [12, 0, 0])
    expectFloors(pictures, [8, 1000, 0])
  })

  it('takes every character there is in a name of XML, or refuses it, as the reference does', () => {
    const found = tally()
    // Where names start and end by the reference's check, each side of it alone, and every 97th besides.
    for (const before of ['', 'a']) {
      const passes = (code: number) => !('refused' in byReference(() => parseXml(`<${before}${String.fromCodePoint(code)}/>`)))
      let last = passes(0)
      for (let code = 1; code <= 0xffff; code++) {
        if (code === 0xd800) code = 0xe000
        const now = passes(code)
        if (now !== last || code % 97 === 0) for (const one of [code - 1, code]) if (one !== 0xdfff) comparedXml(`<${before}${String.fromCodePoint(one)}/>`, `the character ${one.toString(16)}`, found)
        last = now
      }
      for (let code = 0x10000; code <= 0x10ffff; code += 4999) comparedXml(`<${before}${String.fromCodePoint(code)}/>`, `the character ${code.toString(16)}`, found)
    }
    printed('XML names', found)
    expectFloors(found, [1100, 440, 0])
  })

  it('asks which format a text is in the order the tool does', () => {
    const texts = ['<mxfile/>', `<svg content="&lt;mxfile&gt;&lt;/mxfile&gt;"/>`, model(vertex('a')), scene([element('a', 'rectangle', 0, 0, 90, 90)]), '{"type":"excalidraw/clipboard","elements":[]}', '---\nexcalidraw-plugin: raw\n---\n', 'flowchart LR\na --> b', '@startuml\na -> b\n@enduml', '```plantuml\n@startuml\n```', '', '  ', '<a/>', 'package P;', 'nothing of all']
    for (const format of ['drawio', 'plantuml', 'excalidraw', 'mermaid', 'd2', 'compose', 'xmi'])
      for (const text of texts) {
        const ours = core.imports.read(format, text)
        const theirs = byApp(format, text)
        if ('elsewhere' in theirs) expect(ours, `${format}: ${text}`).toEqual({ unported: `the format ${format}` })
        else expect(ours, `${format}: ${text}`).toEqual(theirs)
      }
  })

  it('reads what is deep, wide or of many parts as far as it says, and says so beyond, at once', () => {
    const answer = (format: string, text: string) => {
      const from = performance.now()
      const ours = core.imports.read(format, text)
      return { ours, took: performance.now() - from }
    }
    const nested = (n: number) => model(times(n, (i) => vertex(`c${i}`, { style: 'container=1', parent: i === 0 ? '1' : `c${i - 1}`, at: [1, 1, 9, 9] })).join(''))
    const round = (n: number) => model(times(n, (i) => vertex(`c${i}`, { style: 'container=1', at: [i, i, 9000 - 2 * i, 9000 - 2 * i] })).join('') + vertex('in', { at: [4000, 4000, 5, 5] }))
    const through = (n: number) => model(`<mxCell id="e" edge="1" parent="1"><mxGeometry as="geometry"><mxPoint as="sourcePoint"/><mxPoint x="5" as="targetPoint"/><Array as="points">${times(n, (i) => `<mxPoint x="${i}" y="1"/>`).join('')}</Array></mxGeometry></mxCell>`)
    // Shapes drawn round shapes, each a frame of the next.
    const shapes = (n: number) => scene(times(n, (i) => element(`r${i}`, 'rectangle', i * 40, i * 40, (n - i) * 100, (n - i) * 100)))
    for (const [kind, text] of [
      ['drawio', nested(900)], ['drawio', round(900)], ['drawio', through(50_000)],
      // As many containers beside as many shapes, none in another; ids that differ in no letter of ours.
      ['drawio', model(times(1500, (i) => vertex(`s${i}`, { style: 'container=1', at: [i * 10, 0, 5, 5] }) + vertex(`c${i}`, { at: [i * 10, 100, 9, 9] })).join(''))],
      ['drawio', model(times(1500, (i) => vertex(String.fromCodePoint(0x4e00 + i))).join(''))],
      ['excalidraw', shapes(300)],
      // A shape as wide as many screens, with one in it.
      ['excalidraw', scene([element('wide', 'rectangle', 0, 0, 1e8, 90), element('in', 'rectangle', 5e7, 5, 20, 20)])],
    ] as const) {
      const found = tally()
      comparedText(kind, text, 'many', found)
      expect(found.read, text.slice(0, 200)).toBe(1)
    }
    // What unpacks, fills in or nests to more than the memory holds: the reference goes on until its engine ends it.
    for (const [format, text, why] of [
      ['drawio', nested(1002), 'cells that lie too deep in one another'],
      ['drawio', nested(50_000), 'cells that lie too deep in one another'],
      ['excalidraw', shapes(1003), 'frames too deep in one another'],
      ['drawio', round(1002), 'containers that lie too deep in one another'],
      ['drawio', through(150_000), 'an edge with too many points'],
      ['drawio', `<mxfile>${page('a'.repeat(70 << 20))}</mxfile>`, 'a packed text that unpacks to more than 64 MB'],
      ['drawio', `<mxfile>${page(`<mxGraphModel>${' '.repeat(20 << 20)}</mxGraphModel>`).repeat(5)}</mxfile>`, 'packed pages that unpack to more than 32 MB'],
      ['drawio', `<mxfile>${page(`<mxGraphModel>${'<a/>'.repeat(600_000)}</mxGraphModel>`)}</mxfile>`, 'a packed page of more than 500,000 tags'],
      ['drawio', `<mxGraphModel>${'<a/>'.repeat(2_100_000)}</mxGraphModel>`, 'an XML document of more than two million tags'],
      ['drawio', `<object label="${'%a%'.repeat(100_000)}" a="${'y'.repeat(100_000)}" placeholders="1" id="o"><mxCell vertex="1"/></object>`, 'placeholders that fill in more than 64 MB'],
    ] as const) {
      const { ours, took } = answer(format, text.startsWith('<object') ? model(text) : text)
      expect(ours).toEqual({ unported: why })
      expect(took, why).toBeLessThan(5000)
    }
    expect(core.imports.drawioOfPng(streamed(deflateRawSync('a'.repeat(70 << 20))))).toEqual({ unported: 'a packed text that unpacks to more than 64 MB' })
    // Comments before the root, over which the reference's pattern for a web page goes back without end.
    expect(core.imports.xml(`${'<!-- a -->'.repeat(100_000)}<a/>`)).toMatchObject({ read: { local: 'a' } })
  })

  it('leaves what JavaScript answers in ways of its own', () => {
    const left = (answer: Answer) => ('unported' in answer ? answer.unported : `answered: ${JSON.stringify(answer).slice(0, 200)}`)
    const drawio = (cells: string) => left(core.imports.read('drawio', model(cells)))
    // Half of a character by its code, and the names every object has, which the reference finds in its data.
    expect(drawio(vertex('a', { value: '&amp;#xD800;', style: 'html=1' }))).toBe('half of a character by its code')
    expect(drawio('<object id="o" label="%toString%" placeholders="1"><mxCell vertex="1"/></object>')).toBe('a placeholder with the name of a function of every object')
    expect(drawio(vertex('a', { at: [1e60, 0, 1, 1] }))).toBe('a cell too far away or too large')
    // A field of a type Excalidraw never writes, which JavaScript throws at, or takes for another.
    expect(left(core.imports.read('excalidraw', scene([element('a', 'rectangle', 0, 0, 90, 90, { text: 1 })])))).toMatch(/type Excalidraw never writes/)
    // An element so far away that the reference counts its cells for ever.
    expect(left(core.imports.read('excalidraw', scene([element('a', 'rectangle', 1e20, 0, 90, 90), element('b', 'rectangle', 0, 0, 90, 90)])))).toBe('a drawing wider than the core measures')
    expect(left(core.imports.xml('<a><!DOCTYPE a [<!ENTITY z "1">]></a>'))).toBe('a DOCTYPE with declarations within the document')
  })

  it('unpacks a drawing of Excalidraw for Obsidian however long it is', () => {
    const text = `---\nexcalidraw-plugin: parsed\n---\n\`\`\`compressed-json\n${packedText(LARGE.excalidraw(200))}\n\`\`\`\n`
    const found = tally()
    comparedText('excalidraw', text, 'packed', found)
    expect(found.read).toBe(1)
  })

  it('unpacks by the reference’s own reader what these tests pack', () => {
    const random = seeded(5)
    for (let n = 0; n < 200; n++) {
      const text = 'shop '.repeat(n)
      expect(Buffer.from(inflateRaw(deflateRawSync(text, { level: pick(random, [0, 1, 9]) }))).toString()).toBe(text)
    }
  })
})
