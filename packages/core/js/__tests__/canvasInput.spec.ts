// What a person does on the canvas and what then opens beside it (src/canvas/, #119), in the core
// beside the reference: a turn of the wheel, fingers and the mouse from down to up beside Vue
// Flow's own zoom, keys, camera marks, and where the panels, the forms, a new card and the bar over
// a card go. On every view of the scene corpus, on seeded diagrams and seeded keys, and at the
// edges, compared as JSON text (inputWorld.ts). What of the reference ran is measured.
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { placeForm } from '../../../../apps/web/src/components/canvas/formPlace'
import { placeInSight } from '../../../../apps/web/src/components/canvas/cardPlace'
import { viewPartsOf } from '../../../../apps/web/src/scene/scene'
import { loadCore } from '../index'
import type { CanvasHand, Core, Finger } from '../index'
import { drawnFor } from './byName'
import { CANVASES, corpusViews, oneOf, randomSituation, seeded, vueFlow } from './canvasWorld'
import type { Flowing } from './canvasWorld'
import { clientCounting, coreMeasured, referenceInput, referenceMeasure } from './coreMeasure'
import { InputRules, POWER, paneOf } from './inputWorld'
import { below, blocksOf, printed } from './sideBySide'

let core: Core
let flow: Flowing
let measured: ReturnType<typeof coreMeasured>
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  flow = await vueFlow()
  measured = coreMeasured(core)
})
const rulesOf = () => new InputRules(core, flow, clientCounting(measured).measure)

/** How many seeded diagrams; `CANVAS_SEEDS` plays that many others, and only compares. */
const DIAGRAMS = Number(process.env.CANVAS_SEEDS ?? 2_000)
const FILES = ['canvas/floating.ts', 'canvas/keys.ts', 'canvas/formPlace.ts', 'canvas/cardPlace.ts', 'canvas/clearOfForm.ts', 'canvas/barPlace.ts', 'canvas/cameraMarks.ts', 'canvas/gesture.ts']

/** What of the reference no diagram reaches, and why. */
const NEVER = [
  // A place turned down for reasons of the caller's own: a session's (canvasSession.spec.ts).
  'cardPlace.ts free: ?.(p)',
  // The bar says always which labels are its card's own; without them it is asked by canvas.spec.ts.
  'barPlace.ts placeBeside: ?? []',
  // A finger that moves names all that are on the canvas, as a browser does.
  'gesture.ts : ?? one.at',
]

/** The fewest cases of each kind: a little under half of what ran on 2026-12-22. */
const SEEDED = { 'a bar beside': 550, 'a bar further off': 170, 'a bar of signs alone': 15, 'a bar that asked for the names': 57, 'a card pulled to the least': 940, 'a card smaller than the least pulled': 850, 'a form as large as its diagram': 210, 'a form larger than its diagram': 180, 'a new card moved into sight': 570, 'a new card where it was wanted': 260, 'a view moved under the fingers': 480, 'a wheel that moves nothing': 580, 'a wheel that pans': 990, 'a wheel that zooms': 1_200, barTakesRow: 18_000, cardFormRoom: 920, 'cards lifted clear of a form': 320, 'fingers in one point': 120, 'fingers that move nothing': 1_200, 'fingers that move the view': 1_800, 'fingers that zoom': 1_900, 'key: addShape': 690, 'key: arrange': 100, 'key: closeCard': 16, 'key: closeCorner': 43, 'key: closeIcons': 29, 'key: closeLabel': 19, 'key: comment': 420, 'key: commitAhead': 14, 'key: deleteItem': 62, 'key: deleteLine': 54, 'key: deleteSelection': 330, 'key: duplicate': 91, 'key: editLine': 32, 'key: goUp': 26, 'key: group': 35, 'key: leaveAhead': 14, 'key: leaveComment': 31, 'key: nothing': 15_000, 'key: openCard': 33, 'key: play': 170, 'key: redo': 250, 'key: search': 260, 'key: shortenAhead': 12, 'key: stopAdding': 17, 'key: stopArranging': 44, 'key: stopPicking': 32, 'key: typeAhead': 300, 'key: undo': 140, 'key: whyNoGroup': 59, keyInBar: 18_000, keyOnCard: 18_000, keyOnLine: 18_000, keyPressed: 18_000, liftClearOf: 920, lineToEnter: 18_000, lookAt: 920, markAt: 920, markKey: 140_000, 'marks kept': 8_700, 'marks: close': 11_000, 'marks: jump': 350, 'marks: open': 16_000, 'marks: set': 4_100, marksOf: 18_000, markWords: 18_000, minimapDragged: 2_700, 'minimapDragged in the page': 2_700, minimapScale: 920, 'minimapScale in the page': 920, 'no place in sight': 100, 'on a card: bar': 83, 'on a card: go': 510, 'on a card: move': 150, 'on a line: back': 71, 'on a line: leave': 210, 'on a line: line': 830, placeBar: 950, placeFloating: 18_000, placeForm: 920, placeInRow: 18_000, placeInSight: 920, placeLineForm: 390, placeRing: 18_000, pulledBox: 2_200, toolbarLeft: 18_000, 'tools under their card': 560, toolsBelow: 2_200, touched: 9_100, 'touched in the page': 9_100, wheeled: 2_700, 'wheeled in the page': 2_700 }
const CORPUS = { 'a bar beside': 3_200, 'a bar further off': 730, 'a bar of signs alone': 40, 'a bar that asked for the names': 370, 'a card pulled to the least': 3_800, 'a card smaller than the least pulled': 2_900, 'a form as large as its diagram': 1_400, 'a form larger than its diagram': 570, 'a new card moved into sight': 2_700, 'a new card where it was wanted': 1_100, 'a view moved under the fingers': 2_200, 'a wheel that moves nothing': 2_800, 'a wheel that pans': 4_700, 'a wheel that zooms': 5_700, cardFormRoom: 4_400, 'cards lifted clear of a form': 1_500, 'fingers in one point': 570, 'fingers that move nothing': 5_900, 'fingers that move the view': 8_500, 'fingers that zoom': 9_600, liftClearOf: 4_400, lookAt: 4_400, markAt: 4_400, minimapDragged: 13_000, 'minimapDragged in the page': 13_000, minimapScale: 4_400, 'minimapScale in the page': 4_400, 'no place in sight': 500, placeBar: 4_300, placeForm: 4_400, placeInSight: 4_400, placeLineForm: 1_900, pulledBox: 11_000, 'tools under their card': 2_700, toolsBelow: 12_000, touched: 43_000, 'touched in the page': 43_000, wheeled: 13_000, 'wheeled in the page': 13_000 }

describe("what is done on the canvas, in the core (#119)", () => {
  // First: V8 counts the blocks only of functions it had not compiled before.
  it('answers as the reference on seeded diagrams and keys, and all of the reference ran', async () => {
    const rules = rulesOf()
    const blocks = await blocksOf(FILES, async () => {
      const random = seeded(73)
      for (let i = 0; i < DIAGRAMS; i++) {
        const s = randomSituation(random, `seeded ${i}`)
        rules.onDiagram(random, s, random() < 0.1 ? { width: 200 + random() * 2000, height: 150 + random() * 1500 } : oneOf(random, Object.values(CANVASES)))
        for (let k = 0; k < 20; k++) rules.onNothing(random)
      }
      const walls = seeded(74)
      for (let i = 0; i < DIAGRAMS / 10; i++) rules.onWalledIn(walls)
    })
    printed('input on seeded diagrams', rules.counts, blocks)
    expect(rules.said()).toBe('')
    expect(rules.counts[POWER] ?? 0).toBeLessThan(rules.counts['a wheel that zooms']! / 500)
    if (process.env.CANVAS_SEEDS) return
    expect(new Set([...blocks.keys()].map((block) => `canvas/${block.split(' ')[0]}`))).toEqual(new Set(FILES))
    expect([...blocks].filter(([, count]) => count === 0).map(([block]) => block)).toEqual(NEVER)
    expect(below(rules.counts, SEEDED)).toEqual([])
  }, 900_000)

  it('answers as the reference on every view of the scene corpus', async () => {
    const rules = rulesOf()
    let views = 0
    for await (const { name, scene, workspace, view } of corpusViews()) {
      const parts = viewPartsOf(workspace, view, referenceInput(workspace, referenceMeasure(core, measured, clientCounting(measured).measure)))
      const cards = parts.cards.map(({ id, position, width, height }) => ({ id, box: { ...position, width, height } }))
      const labels = parts.courses.flatMap(({ line, points }) => (points.length < 2 ? [] : [{ id: line.id, text: line.label ?? '', route: points, at: { x: (points[0]!.x + points[1]!.x) / 2, y: (points[0]!.y + points[1]!.y) / 2 + 14 } }]))
      const random = drawnFor(`input ${scene}`)
      rules.onDiagram(random, { name, scene, cards, lines: [], labels, frames: [], groups: [] }, oneOf(random, Object.values(CANVASES)))
      views++
    }
    printed(`input on ${views} views`, rules.counts)
    printed('slowest call, ms', Object.fromEntries([...rules.slowest].map(([rule, ms]) => [rule, Math.round(ms * 100) / 100])))
    expect(rules.said()).toBe('')
    expect(rules.counts[POWER] ?? 0).toBeLessThan(rules.counts['a wheel that zooms']! / 500)
    expect(views).toBeGreaterThan(5_000)
    expect(below(rules.counts, CORPUS)).toEqual([])
  }, 1_800_000)

  it('places a form and a new card on what no screen has as the reference does, at once', () => {
    const { canvas: rules } = core
    for (const room of [{ width: 1e9, height: 1e9 }, { width: 1e300, height: 800 }, { width: 0, height: 0 }]) {
      const everywhere = { x: -1, y: -1, width: room.width / 2, height: room.height + 2 }
      const form = { at: { x: 400, y: 300 }, across: true, size: { width: 270, height: 130 }, ends: [], room, panels: [everywhere] }
      expect(rules.placeForm(form), `${room.width}`).toEqual(placeForm(form))
      const card = { usual: { x: 0, y: 0 }, size: { width: 220, height: 120 }, cards: [{ x: 0, y: 0, width: 9, height: 9 }], gap: 20, camera: { x: 0, y: 0, zoom: 1 }, room, panels: [], grid: 20 }
      expect(rules.placeInSight(card), `${room.width}`).toEqual(placeInSight(card))
    }
  })

  it('keeps the zoom there is while two fingers lie in one point, as the page does', () => {
    const limits = { min: 0.2, max: 2 }
    const start = { x: 10, y: 20, zoom: 0.8 }
    const at = (id: number, x: number, y = 100): Finger => ({ id, x, y })
    let hand: CanvasHand | undefined
    let camera = start
    const pane = paneOf(flow, start, { width: 800, height: 600 }, limits)
    const touch = (what: 'down' | 'move' | 'up', ...fingers: Finger[]) => {
      ;({ camera, hand } = { hand: undefined, ...core.canvas.touched(camera, hand, what, fingers, limits) })
      expect(pane.touch(what, fingers)).toEqual(camera)
      return { camera }
    }
    touch('down', at(1, 100), at(2, 100))
    expect(touch('move', at(1, 100), at(2, 100)).camera).toEqual(start)
    // They move the view as one finger does.
    expect(touch('move', at(1, 130), at(2, 130)).camera).toEqual({ ...start, x: 40 })
    // Apart by any stretch from no stretch at all is as near as it goes.
    expect(touch('move', at(1, 100), at(2, 150)).camera.zoom).toBe(2)
    touch('up')
    expect(hand).toBeUndefined()
    // Nothing is held: a finger that moves then moves nothing.
    const left = camera
    expect(touch('move', at(1, 300)).camera).toEqual(left)
    pane.close()
  })

  it('says of a request that is none what is wrong', () => {
    const { canvas: rules } = core
    expect(() => rules.placeFloating('menu' as 'tags', { x: 0, y: 0 }, { width: 1, height: 1 })).toThrow('`what`')
    expect(() => rules.touched({ x: 0, y: 0, zoom: 1 }, undefined, 'press' as 'down', [], { min: 0.2, max: 2 })).toThrow('`what`')
    expect(() => rules.keyPressed({} as { key: string }, {}, {})).toThrow('`key` is missing')
  })
})
