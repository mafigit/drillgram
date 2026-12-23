// The canvas's pure rules in the core beside the reference's own, as canvas.spec.ts has them, on every
// view of the scene corpus at the sizes of a phone, a tablet upright and lying and a desktop, with
// panels over the canvas and without. A file of its own, as the two take three minutes each and
// Vitest runs files side by side.
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Workspace } from '@drillgram/model'
import { viewPartsOf } from '../../../../apps/web/src/scene/scene'
import { loadCore } from '../index'
import type { Core } from '../index'
import { drawnFor } from './byName'
import { CANVASES, LARGE, Rules, corpusViews, oneOf, vueFlow } from './canvasWorld'
import type { Flowing, Situation } from './canvasWorld'
import { clientCounting, coreMeasured, referenceInput, referenceMeasure } from './coreMeasure'
import { below, printed } from './sideBySide'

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

/** The fewest cases of each kind: a little under half of what ran on 2026-12-22. */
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
  it('answers as the reference on every view of the scene corpus, at four sizes of the canvas, with panels and without', async () => {
    const rules = rulesOf()
    let views = 0
    for await (const { name, scene, workspace, view } of corpusViews()) {
      const s = { ...situationOf(name, workspace, view), scene }
      const random = drawnFor(`rules ${scene}`)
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
})
