// The canvas's pure rules in the core (src/canvas/, #119) beside the reference's own: apps/web
// `components/canvas/` fit.ts, cardFocus.ts, camera.ts, selectionFocus.ts, farLabels.ts and
// barPlace.ts, and Vue Flow with d3's zoom under it for what the web leaves to them. On seeded
// diagrams nobody drew, at the sizes of a phone, a tablet upright and lying and a desktop, and at
// the edges; canvas.views.spec.ts has every view of the scene corpus, beside it. Compared as
// JSON text (canvasWorld.ts): every number to its last bit. What of the reference ran is measured.
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { placeBeside, placeDocked } from '../../../../apps/web/src/components/canvas/barPlace'
import { farLabels, litLabels } from '../../../../apps/web/src/components/canvas/farLabels'
import { SMALLEST } from '../../../../apps/web/src/components/canvas/cardResize'
import { SNAP_GRID } from '../../../../apps/web/src/session/places'
import { MIN_ZOOM, MIN_ZOOM_NARROW, READABLE_ZOOM, SAID, TITLE_ROOM, TOOLBAR_HEIGHT } from '../../../../apps/web/src/components/canvas/fit'
import { loadCore } from '../index'
import type { CanvasBox, Core } from '../index'
import { CANVASES, Rules, bottomOf, labelBetween, randomSituation, seeded, vueFlow } from './canvasWorld'
import type { Flowing, Situation } from './canvasWorld'
import { clientCounting, coreMeasured } from './coreMeasure'
import { below, blocksOf, printed } from './sideBySide'

// A label drawn larger is as wide as its text (`exactLabelSize`): here the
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
  'fit.ts placeWhole: ?? at',
  // `placeAt` asks for the stretch about a place no range blocks, and about the middle of that stretch.
  'fit.ts stretch: return undefined;',
  'fit.ts placeAt: : best.x',
  // Beside a view with the band empty and no card seen there is one with every card off at the side, which is better.
  'fit.ts emptyTop: ? 0',
  // What stands on a card of the page, and which cards are looked into for it: of the DOM, not of the rule (cardFocus.spec.ts).
  'cardFocus.ts rovingCards: && current !== undefined',
  'cardFocus.ts rovingCards: && (0,__vite_ssr_import_0__.cardOf)(current, canvas)?.getAttribute("tabindex") === "0"',
  'cardFocus.ts rovingCards: ? [...touched].filter((card) => card.matches(isCard) && canvas.contains(card))',
  'cardFocus.ts rovingCards: && touched',
  'cardFocus.ts rovingCards: && !touched.has(card)',
  'cardFocus.ts rovingCards: continue;',
  'cardFocus.ts rovingCards: { if (on) { const before = inner.getAttribute(TAKEN); if (before === null) cont',
  'cardFocus.ts : (card) => card.matches(isCard) && canvas.contains(card)',
  // The lines of frames are given by a kept picture alone, whose own specs compare it (kept.spec.ts): the page gives each label those it keeps off.
  'labelPlaces.ts groundOf: for (const edge of (0,__vite_ssr_import_2__.frameEdges)(frame)) solid.put(edge, frame);',
  // Every label placed is among those the ground was made of.
  'labelPlaces.ts placeLabel: ?? piecesOf(label.route)',
  // The lines of frames, again.
  'labelPlaces.ts left: || !holdsPoint(frame, start)',
  'labelPlaces.ts left: || !holdsPoint(frame, end)',
  'labelPlaces.ts : : []',
]

/** The fewest cases of each kind: a little under half of what ran on 2026-12-22. */
const SEEDED = { 'a band over all': 160, 'a band over nothing': 2_100, 'a band over some': 360, 'a bar beside its card': 880, 'a bar docked': 280, 'a bar with no place beside its card': 260, 'a bar with no place to dock': 1, 'a box behind the corner': 460, 'a box in sight': 8_900, 'a box out of sight': 8_200, 'a box under the key': 1_600, 'a card that way': 3_700, 'a far label placed': 2_400, 'a far label waiting': 4_200, 'a fit of a part': 520, 'a fit of all': 2_100, 'a label out of the way': 1_100, 'a lit label placed': 1_100, 'a lit label waiting': 2_200, 'a pointed label placed': 340, 'a pointed label with no room': 860, 'a selection that fades nothing': 410, 'a selection that fades': 200, 'a step played': 47, alongToolbar: 660, 'another view': 1_900, bandBox: 2_700, bandTakes: 2_700, boxOfPlace: 1_100, 'buttons in no clear order': 12, centred: 2_300, farLabels: 1_200, focusOf: 670, groupTakes: 670, inSight: 2_700, leavingWith: 670, litLabels: 1_200, minimapOf: 2_700, movingWith: 670, near: 2_700, nearestThatWay: 5_800, 'no card that way': 2_100, onCanvas: 2_700, outOfTheWay: 890, panelsOver: 2_700, panned: 2_700, partShown: 2_700, placeBeside: 1_100, placeDocked: 290, placeFit: 1_000, pointedLabel: 1_200, pressed: 670, rovingCard: 670, sameView: 2_700, shortLabel: 3_800, sizes: 2_700, 'the same view': 750, underKey: 2_700, viewShowing: 1_600, 'zoomed to a limit': 1_200, zoomed: 2_700 }

describe("the canvas's rules in the core (#119)", () => {
  it('has the reference\'s numbers', () => {
    expect(core.canvas.constants()).toEqual({ titleRoom: TITLE_ROOM, toolbarHeight: TOOLBAR_HEIGHT, minZoom: MIN_ZOOM, minZoomNarrow: MIN_ZOOM_NARROW, maxZoom: 2, readableZoom: READABLE_ZOOM, zoomStep: 1.2, said: SAID, grid: SNAP_GRID, smallest: SMALLEST })
    for (const width of [0, 320, 639, 639.5, 640, 1440]) expect(core.canvas.bottom(width), `${width}`).toEqual(bottomOf(width))
  })

  // First: V8 counts the blocks only of functions it had not compiled before.
  it('answers as the reference on seeded diagrams, and all of the reference ran', async () => {
    const rules = rulesOf()
    const files = ['canvas/fit.ts', 'canvas/camera.ts', 'canvas/cardFocus.ts', 'canvas/selectionFocus.ts', 'canvas/farLabels.ts', 'canvas/labelPlaces.ts', 'canvas/byPlace.ts', 'canvas/barPlace.ts']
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
    // Things of any size and in any place are in the way as they are for the reference: larger than a
    // diagram, thinner than a hair, off to where numbers have no parts, and lines through all of it.
    const near = (id: string, x: number, y: number) => ({ id, text: 'Uses', route: [{ x, y }, { x: x + 300, y }, { x: x + 300, y: y + 200 }], at: { x: x + 150, y } })
    const labels = [near('a', 0, 0), near('b', -5000, 700), near('c', 1e7, -1e7), near('d', 0, 260), { ...near('through', 0, 0), route: [{ x: -1e9, y: 40 }, { x: 1e9, y: 40 }], at: { x: 150, y: 40 } }, { ...near('slanted', 0, 0), route: [{ x: -900, y: -900 }, { x: 4000, y: 3000 }], at: { x: 1000, y: 700 } }]
    for (const thing of [{ x: -1e12, y: -30, width: 2e12, height: 20 }, { x: 140, y: -1e9, width: 1e-9, height: 2e9 }, { x: 1e7, y: -1e7 - 60, width: 400, height: 1 }, { x: 511.9, y: 200, width: 0.2, height: 500 }, { x: -1e300, y: 0, width: 1e300, height: 1e300 }]) {
      const all = { labels, obstacles: [thing], room: { x: -1e13, y: -1e13, width: 2e13, height: 2e13 }, font: 20 }
      const [ours, theirs] = [rules.farLabels(all, measure)!, farLabels(all)!]
      expect([[...ours.places], [...ours.waiting]], JSON.stringify(thing)).toEqual([[...theirs.places], [...theirs.waiting]])
    }
    // A label of a line without a route has no place beside it: it waits.
    const loose = { labels: [{ id: 'l', text: 'Uses', route: [], at: { x: 0, y: 0 } }], ...around }
    expect(rules.litLabels(loose, measure)).toEqual(litLabels(loose))
    expect([...rules.litLabels(loose, measure).waiting]).toEqual(['l'])
    expect(() => rules.sizes(undefined as unknown as number)).toThrow('`zoom` is missing')
    expect(() => rules.nearestThatWay(card, [], 'north' as 'up')).toThrow('`direction`')
  })
})
