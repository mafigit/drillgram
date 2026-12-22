// The canvas's pure rules in the core (src/canvas/, #119) beside the reference's own: apps/web
// `components/canvas/` fit.ts, cardFocus.ts, camera.ts, selectionFocus.ts, farLabels.ts and
// barPlace.ts, and Vue Flow with d3's zoom under it for what the web leaves to them. On every view
// of the scene corpus at the sizes of a phone, a tablet upright and lying and a desktop, with
// panels over the canvas and without; on seeded diagrams nobody drew; and at the edges. Compared as
// JSON text (canvasWorld.ts): every number to its last bit. What of the reference ran is measured.
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Workspace } from '@drillgram/model'
import { placeBeside, placeDocked } from '../../../../apps/web/src/components/canvas/barPlace'
import { farLabels, litLabels } from '../../../../apps/web/src/components/canvas/farLabels'
import { SMALLEST } from '../../../../apps/web/src/components/canvas/cardResize'
import { SNAP_GRID } from '../../../../apps/web/src/session/places'
import { MIN_ZOOM, MIN_ZOOM_NARROW, READABLE_ZOOM, TITLE_ROOM, TOOLBAR_HEIGHT } from '../../../../apps/web/src/components/canvas/fit'
import { viewPartsOf } from '../../../../apps/web/src/scene/scene'
import { loadCore } from '../index'
import type { CanvasBox, Core } from '../index'
import { CANVASES, LARGE, Rules, bottomOf, corpusViews, labelBetween, oneOf, randomSituation, seeded, vueFlow } from './canvasWorld'
import type { Flowing, Situation } from './canvasWorld'
import { clientCounting, coreMeasured, referenceInput, referenceMeasure } from './coreMeasure'
import { below, blocksOf, printed } from './sideBySide'

// A label drawn larger is as wide as its text at ten times its size (`exactLabelSize`): here the
// core's own width, which is not rounded either.
const widths = vi.hoisted(() => ({ of: (_: string): number => 0 }))
vi.mock('../../../../apps/web/src/components/canvas/labelSize', async (original) => ({ ...(await original<object>()), exactLabelSize: (text: string) => ({ width: widths.of(text) + 12, height: 22 }) }))

let core: Core
let flow: Flowing
let measured: ReturnType<typeof coreMeasured>
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  flow = await vueFlow()
  measured = coreMeasured(core)
  const known = new Map<string, number>()
  widths.of = (text) => {
    let width = known.get(text)
    if (width === undefined) known.set(text, (width = core.text.width('label', text, clientCounting(measured).measure)))
    return width
  }
})
const rulesOf = () => new Rules(core, flow, clientCounting(measured).measure)

/** How many seeded diagrams; `CANVAS_SEEDS` plays that many others, and only compares. */
const DIAGRAMS = Number(process.env.CANVAS_SEEDS ?? 1_500)

/** What of the reference no diagram reaches, and why. */
const NEVER = [
  // Placed again at the zoom a place was found at, it has the same candidates: there is one.
  'fit.ts placeFit: ?? at',
  // `placeAt` asks for the stretch about a place no range blocks, and about the middle of that stretch.
  'fit.ts stretch: return undefined;',
  'fit.ts placeAt: : best.x',
  // Beside a view with the band empty and no card seen there is one with every card off at the side, which is better.
  'fit.ts emptyTop: ? 0',
  // What stands on a card of the page: of the DOM, not of the rule.
  'cardFocus.ts rovingCards: { if (on) { const before = inner.getAttribute(TAKEN); if (before === null) cont',
  // Every label placed is among those the ground was made of.
  'farLabels.ts placeLabel: ?? piecesOf(label.route)',
]

/** The fewest cases of each kind: a little under half of what ran on 2026-12-22. */
const SEEDED = { 'a band over all': 160, 'a band over nothing': 2_100, 'a band over some': 360, 'a bar beside its card': 880, 'a bar docked': 280, 'a bar with no place beside its card': 260, 'a bar with no place to dock': 1, 'a box behind the corner': 460, 'a box in sight': 8_900, 'a box out of sight': 8_200, 'a box under the key': 1_600, 'a card that way': 3_700, 'a far label placed': 2_400, 'a far label waiting': 4_200, 'a fit of a part': 520, 'a fit of all': 2_100, 'a label out of the way': 1_100, 'a lit label placed': 1_100, 'a lit label waiting': 2_200, 'a pointed label placed': 340, 'a pointed label with no room': 860, 'a selection that fades nothing': 410, 'a selection that fades': 200, 'a step played': 47, alongToolbar: 660, 'another view': 1_900, bandBox: 2_700, bandTakes: 2_700, boxOfPlace: 1_100, 'buttons in no clear order': 12, centred: 2_300, farLabels: 1_200, focusOf: 670, groupTakes: 670, inSight: 2_700, leavingWith: 670, litLabels: 1_200, minimapOf: 2_700, movingWith: 670, near: 2_700, nearestThatWay: 5_800, 'no card that way': 2_100, onCanvas: 2_700, outOfTheWay: 890, panelsOver: 2_700, panned: 2_700, partShown: 2_700, placeBeside: 1_100, placeDocked: 290, placeFit: 1_000, pointedLabel: 1_200, pressed: 670, rovingCard: 670, sameView: 2_700, shortLabel: 3_800, sizes: 2_700, 'the same view': 750, underKey: 2_700, viewShowing: 1_600, 'zoomed to a limit': 1_200, zoomed: 2_700 }
const CORPUS = { 'a band over all': 1_700, 'a band over nothing': 27_000, 'a band over some': 5_400, 'a bar beside its card': 15_100, 'a bar docked': 4_200, 'a bar with no place beside its card': 1_600, 'a box behind the corner': 3_300, 'a box in sight': 99_100, 'a box out of sight': 69_700, 'a box under the key': 13_100, 'a card that way': 21_900, 'a far label placed': 3_500, 'a far label waiting': 10_000, 'a fit of a part': 3_000, 'a fit of all': 31_200, 'a label out of the way': 1_300, 'a lit label placed': 2_100, 'a lit label waiting': 5_500, 'a pointed label placed': 3_700, 'a pointed label with no room': 7_400, 'a selection that fades nothing': 2_900, 'a selection that fades': 1_100, 'a step played': 290, alongToolbar: 4_300, 'another view': 24_600, bandBox: 34_200, bandTakes: 34_200, boxOfPlace: 2_100, centred: 33_600, farLabels: 11_200, focusOf: 4_300, groupTakes: 4_300, inSight: 34_200, leavingWith: 4_300, litLabels: 11_200, minimapOf: 34_200, movingWith: 4_300, near: 34_200, nearestThatWay: 46_500, 'no card that way': 24_500, onCanvas: 34_200, outOfTheWay: 7_700, panelsOver: 34_200, panned: 34_200, partShown: 34_200, placeBeside: 16_800, placeDocked: 4_200, placeFit: 13_700, pointedLabel: 11_200, pressed: 4_300, rovingCard: 4_300, sameView: 34_200, shortLabel: 18_600, sizes: 34_200, 'the same view': 9_600, underKey: 34_200, viewShowing: 20_500, 'zoomed to a limit': 16_100, zoomed: 34_200 }

/** A view of a workspace as the rules are given it: its cards, its lines and their labels, its frames. */
function situationOf(name: string, workspace: Workspace, viewId: string): Situation {
  const measure = referenceMeasure(core, measured, clientCounting(measured).measure)
  const parts = viewPartsOf(workspace, viewId, referenceInput(workspace, measure))
  const view = workspace.views.find((one) => one.id === viewId)
  const inside = new Set(workspace.model.objects.map((object) => object.parent))
  return {
    name,
    cards: parts.cards.map(({ id, position, width, height, data }) => ({ id, box: { ...position, width, height }, first: (data.kind === 'person' && !data.uml) || inside.has(id) })),
    lines: parts.lines.map(({ id, from, to }) => ({ id, from, to })),
    labels: parts.courses.flatMap(({ line, points }) => {
      if (!line.label || points.length < 2) return []
      const [a, b] = [points[Math.floor((points.length - 1) / 2)]!, points[Math.floor((points.length - 1) / 2) + 1]!]
      return [{ id: line.id, text: line.label, route: points, at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 14 } }]
    }),
    frames: [...parts.groups, ...(parts.enclosure ? [parts.enclosure] : []), ...(parts.frame ? [parts.frame] : [])].map(({ x, y, width, height }) => ({ x, y, width, height })),
    groups: view?.groups ?? [],
    ...(view?.attached && { attached: view.attached }),
  }
}

describe("the canvas's rules in the core (#119)", () => {
  it('has the reference\'s numbers', () => {
    expect(core.canvas.constants()).toEqual({ titleRoom: TITLE_ROOM, toolbarHeight: TOOLBAR_HEIGHT, minZoom: MIN_ZOOM, minZoomNarrow: MIN_ZOOM_NARROW, maxZoom: 2, readableZoom: READABLE_ZOOM, zoomStep: 1.2, said: 48, grid: SNAP_GRID, smallest: SMALLEST })
    for (const width of [0, 320, 639, 639.5, 640, 1440]) expect(core.canvas.bottom(width), `${width}`).toEqual(bottomOf(width))
  })

  // First: V8 counts the blocks only of functions it had not compiled before.
  it('answers as the reference on seeded diagrams, and all of the reference ran', async () => {
    const rules = rulesOf()
    const files = ['canvas/fit.ts', 'canvas/camera.ts', 'canvas/cardFocus.ts', 'canvas/selectionFocus.ts', 'canvas/farLabels.ts', 'canvas/barPlace.ts']
    const blocks = await blocksOf(files, async () => {
      const random = seeded(78)
      for (let i = 0; i < DIAGRAMS; i++) {
        // Of a diagram this large only some of the moves along an axis are tried (`MOVES`).
        const s = randomSituation(random, `seeded ${i}`, i % 50 === 0 ? 70 : 0)
        for (const canvas of Object.values(CANVASES)) rules.onCanvas(random, s, random() < 0.1 ? { width: 200 + random() * 2000, height: 150 + random() * 1500 } : canvas, random() < 0.7)
        rules.onCards(random, s)
      }
    })
    printed('rules on seeded diagrams', rules.counts, blocks)
    expect(rules.said()).toBe('')
    if (process.env.CANVAS_SEEDS) return
    expect(new Set([...blocks.keys()].map((block) => `canvas/${block.split(' ')[0]}`))).toEqual(new Set(files))
    expect([...blocks].filter(([, count]) => count === 0).map(([block]) => block)).toEqual(NEVER)
    expect(below(rules.counts, SEEDED)).toEqual([])
  }, 900_000)

  it('answers as the reference on every view of the scene corpus, at four sizes of the canvas, with panels and without', async () => {
    const rules = rulesOf()
    const random = seeded(119)
    let views = 0
    for await (const { name, workspace, view } of corpusViews()) {
      const s = situationOf(name, workspace, view)
      views++
      if (s.cards.length > LARGE) rules.onCanvas(random, s, oneOf(random, Object.values(CANVASES)), random() < 0.7)
      else for (const canvas of Object.values(CANVASES)) for (const panelled of [false, true]) rules.onCanvas(random, s, canvas, panelled)
      rules.onCards(random, s)
    }
    printed(`rules on ${views} views`, rules.counts)
    printed('slowest call, ms', Object.fromEntries([...rules.slowest].map(([rule, ms]) => [rule, Math.round(ms * 100) / 100])))
    expect(rules.said()).toBe('')
    expect(views).toBeGreaterThan(5_000)
    expect(below(rules.counts, CORPUS)).toEqual([])
  }, 1_800_000)

  it('answers as the reference at the edges: no card, one, a thousand, all in one place, huge and below zero', () => {
    const rules = rulesOf()
    const random = seeded(1000)
    const size = { width: 220, height: 120 }
    const at = (x: number, y: number, more: Partial<CanvasBox> = {}) => ({ x, y, ...size, ...more })
    const diagram = (name: string, boxes: CanvasBox[]): Situation => {
      const cards = boxes.map((box, i) => ({ id: `card ${i}`, box, ...(i % 7 === 0 && { first: true }) }))
      const lines = cards.slice(1).map((card, i) => ({ id: `line ${i}`, from: cards[i]!.id, to: card.id }))
      return { name, cards, lines, labels: lines.slice(0, 12).map(({ id }, i) => labelBetween(random, id, boxes[i]!, boxes[i + 1]!)), frames: boxes.length > 2 ? [boxes[1]!] : [], groups: [{ id: 'g', name: 'All', members: cards.map((card) => card.id) }] }
    }
    const grid = (count: number, step = 300) => Array.from({ length: count }, (_, i) => at((i % 32) * step, Math.floor(i / 32) * step))
    const edges: Situation[] = [
      diagram('no card', []),
      diagram('one card', [at(40, 40)]),
      diagram('one far below zero', [at(-1e6, -2e6)]),
      diagram('one as large as a city', [at(0, 0, { width: 19_000, height: 12_000 })]),
      diagram('one with no size', [at(10, 10, { width: 0, height: 0 }), at(10, 10, { width: 0, height: 0 })]),
      diagram('all in one place', Array.from({ length: 40 }, () => at(5, 5))),
      diagram('one beside another by a hair', [at(0, 0), at(220 + 1e-7, 0), at(440, 1e-9)]),
      diagram('places as large as a number is exact', [at(9e15, 0), at(-9e15, 4e15), at(0, 1e300)]),
      diagram('two a long way apart', [at(0, 0), at(3e8, 40), at(3e8, 5e7)]),
      diagram('a diagonal', Array.from({ length: 30 }, (_, i) => at(i * 400, i * 300))),
      diagram('a line of 33 cards, one more than a word has bits', grid(33, 900).map((b, i) => ({ ...b, x: i * 260, y: 0 }))),
    ]
    for (const s of edges) {
      for (let i = 0; i < 12; i++) for (const canvas of [...Object.values(CANVASES), { width: 0, height: 0 }, { width: 60, height: 60 }]) rules.onCanvas(random, s, canvas, i % 2 === 0)
      for (let i = 0; i < 20; i++) rules.onCards(random, s)
    }
    const thousand = diagram('a thousand cards', grid(1000))
    for (const canvas of [CANVASES.phone, CANVASES.desktop]) rules.onCanvas(random, thousand, canvas, true)
    rules.onCards(random, thousand)
    expect(rules.said()).toBe('')
  }, 300_000)

  it('finds a place beside what no canvas has as the reference does, at once, and says of a request that is none what is wrong', () => {
    const { canvas: rules } = core
    const { measure } = clientCounting(measured)
    const card = { x: 0, y: 0, width: 200, height: 100 }
    const room = { width: 1000, height: 800 }
    // Every step along these was tried until the page was out of memory (#119).
    const size = { width: 200, height: 40 }
    for (const huge of [{ ...card, width: 1e9 }, { ...card, height: 1e9 }, { x: -1e15, y: 90, width: 2e15, height: 1e200 }, { x: -1e300, y: 90, width: 2e300, height: 10 }]) {
      const beside = { card: huge, size, cards: [], labels: [], panels: [], room }
      expect(rules.placeBeside(beside), `${huge.width}`).toEqual(placeBeside(beside))
    }
    for (const long of [{ width: 1e9, height: 1e9 }, { width: 1e9, height: 56 }, { width: 216, height: 1e12 }]) {
      const docked = { card, size, names: [], covers: [], room: long }
      expect(rules.placeDocked(docked), `${long.width}`).toEqual(placeDocked(docked))
    }
    const around = { obstacles: [{ x: 3e11 - 200, y: -90, width: 500, height: 180 }], room: { x: -1e13, y: -1e13, width: 2e13, height: 2e13 }, font: 20 }
    for (const to of [{ x: 1e12, y: 0 }, { x: 0, y: 1e15 }]) {
      const label = { id: 'l', text: 'Uses', route: [{ x: 0, y: 0 }, to], at: { x: 3e11, y: 0 } }
      const placed = rules.farLabels({ labels: [label], ...around }, measure)!
      expect([...placed.places]).toEqual([...farLabels({ labels: [label], ...around })!.places])
    }
    // A label of a line without a route has no place beside it: it waits.
    const loose = { labels: [{ id: 'l', text: 'Uses', route: [], at: { x: 0, y: 0 } }], ...around }
    expect(rules.litLabels(loose, measure)).toEqual(litLabels(loose))
    expect([...rules.litLabels(loose, measure).waiting]).toEqual(['l'])
    expect(() => rules.sizes(undefined as unknown as number)).toThrow('`zoom` is missing')
    expect(() => rules.nearestThatWay(card, [], 'north' as 'up')).toThrow('`direction`')
  })

  it('fits 500 cards in a few milliseconds', () => {
    const boxes = Array.from({ length: 500 }, (_, i) => ({ x: (i % 25) * 300, y: Math.floor(i / 25) * 220, width: 220, height: 120 }))
    const took: Record<string, number> = {}
    const room = { key: { width: 210, height: 180 }, corner: { width: 280, height: 220 }, focus: boxes.slice(0, 40) }
    for (const [name, canvas] of Object.entries(CANVASES)) {
      // The quickest of a few: the others say how busy the machine is.
      const times = Array.from({ length: 9 }, () => {
        const from = performance.now()
        core.canvas.placeFit(boxes, canvas, room)
        return performance.now() - from
      })
      took[name] = Math.round(Math.min(...times) * 100) / 100
    }
    printed('a fit of 500 cards, ms', took)
    // The machine that runs this may be slow and busy: a bound for what goes with the square of the cards.
    for (const [name, ms] of Object.entries(took)) expect(ms, name).toBeLessThan(150)
  })
})
