import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mount } from '@vue/test-utils'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import type { CanvasCore, Core } from '@drillgram/core'
import { loadCore } from '@drillgram/core'
import { loadCanvasCore } from '@drillgram/core/canvas'
import { computed, nextTick, ref } from 'vue'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { CanvasPlace } from '../../../lib/onCanvas'
import { CORPUS_MEASURE } from '../../../scene/__tests__/corpusMeasure'
import { MONO, SANS } from '../../../scene/text'
import type { SceneInput } from '../../../scene/scene'
import type { CanvasSeen } from '../editorCanvas'
import PaintedCanvas from '../PaintedCanvas.vue'
import { CANVAS_ACTIONS, CANVAS_FADED } from '../types'
import type { CanvasActions, ObjectNode } from '../types'

/** How the page measures a text: as the core does, or as another font would have it. */
const page = vi.hoisted(() => ({ measure: undefined as unknown as (text: string, font: string) => number }))
vi.mock('../../../export/measurer', () => ({ facesReady: () => true, measureNow: () => page.measure }))

// PaintedCanvas.vue as the core for a canvas comes, where the page has drawn the diagram: what it is
// asked in each frame, counted and not timed. Keeping the picture of a thousand cards, asking for all
// of it, and painting what is in sight held the page for a sixth of a second in one go (#105).
let core: CanvasCore
/** The full build: it alone says how wide a text is. */
let full: Core
beforeAll(async () => {
  const module = async (build: string) => new Uint8Array(await readFile(join(process.cwd(), `../../packages/core/pkg/drillgram_${build}.wasm`)))
  ;[core, full] = await Promise.all([module('canvas').then(loadCanvasCore), module('core').then(loadCore)])
})
function measuredByCore() {
  const roles = new Map(core.text.roles().map(({ role, family, weight, size }) => [`${weight} ${size}px ${family === 'mono' ? MONO : SANS}`, role]))
  return (text: string, font: string) => full.text.width(roles.get(font)!, text, (runs) => runs.map(([, run]) => CORPUS_MEASURE(run, font)))
}

/** What the core is asked, in short; `all`: every piece of the picture. */
let asked: string[]
let canvas: ReturnType<typeof mounted> | undefined
beforeEach(() => {
  asked = []
  page.measure = measuredByCore()
  const { keep, pieces } = core.pictures
  vi.spyOn(core.pictures, 'keep').mockImplementation((...of) => (asked.push('keep'), keep.call(core.pictures, ...of)))
  vi.spyOn(core.pictures, 'pieces').mockImplementation((...of) => (asked.push(of[1]?.area ? 'in sight' : of[1]?.ids ? 'some' : 'all'), pieces.call(core.pictures, ...of)))
  Object.defineProperties(HTMLElement.prototype, { clientWidth: { configurable: true, get: () => 1000 }, clientHeight: { configurable: true, get: () => 800 } })
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
})
afterEach(() => {
  canvas?.unmount()
  canvas = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const size of ['clientWidth', 'clientHeight'] as const) Reflect.deleteProperty(HTMLElement.prototype, size)
  expect([core.pictures.kept(), core.sessions.kept()], 'every picture and session was let go of').toEqual([0, 0])
})

const AT = '2026-01-01T09:00:00.000Z'
/** The log of a diagram of so many cards in the core, and the same workspace as the page has it, with what is done to both. */
function world(cards: number) {
  const opened = core.logs.open({ head: 0, entries: [] })
  if ('unported' in opened) throw new Error(opened.unported)
  let [workspace, made]: [Workspace, number] = [emptyWorkspace(), 0]
  const it = {
    place: { core, log: opened.log, take: vi.fn() } as CanvasPlace,
    do(event: WorkspaceEvent) {
      core.logs.give(opened.log, { do: 'change', event, at: AT, id: `e${++made}` })
      workspace = applyEvent(workspace, event)
    },
    nodes: () => workspace.model.objects.map(({ id, name }) => ({ id, position: { x: 0, y: 0 }, data: { name }, selected: false }) as unknown as ObjectNode),
    seen: (): CanvasSeen => {
      const [routes, frameRoutes] = [new Map(), new Map()] as [CanvasSeen['routes'], CanvasSeen['frameRoutes']]
      const input = () => ({ reader: { hidden: new Set<string>(), notesHidden: false }, labelSize: () => ({ width: 0, height: 0 }), routes, frameRoutes, decisions: new Map(), iconTitle: (name: string) => name }) as unknown as SceneInput
      return { workspace: openView(workspace, ROOT_VIEW_ID), view: ROOT_VIEW_ID, lens: { focus: [], hidden: [] }, notesHidden: false, input, routes, frameRoutes, icons: undefined }
    },
    rename: (at: number, name: string) => it.do({ type: 'objectRenamed', object: workspace.model.objects[at]!.id, name }),
  }
  for (let at = 0; at < cards; at++) it.do({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: `System ${at}` })
  return it
}
type World = ReturnType<typeof world>

const provide = {
  [CANVAS_ACTIONS as symbol]: { locked: ref(false), umlView: ref(false), sysmlView: ref(false) } as unknown as CanvasActions,
  [CANVAS_FADED as symbol]: computed(() => new Set<string>()),
}
const mounted = (it: World, place?: CanvasPlace) =>
  mount(PaintedCanvas, { props: { nodes: it.nodes(), edges: [], minZoom: 0.1, maxZoom: 2, seen: it.seen(), icon: { url: () => undefined, title: (name: string) => name, ratio: () => undefined }, ...(place && { place }) }, global: { provide }, attachTo: document.body })
/** The diagram as the page has drawn it, all of it. */
async function drawnByPage(cards: number) {
  const it = world(cards)
  canvas = mounted(it)
  await settle()
  expect(names().slice(0, 3)).toEqual(['System 0', 'System 1', 'System 2'])
  expect(asked).toEqual([])
  return { it, canvas }
}
async function flushed() {
  for (let i = 0; i < 8; i++) await nextTick()
}
/** What the core is asked with each frame, until there is none any more. */
async function settle(): Promise<string[][]> {
  const each: string[][] = []
  await flushed()
  while (vi.getTimerCount() > 0) {
    asked = []
    vi.advanceTimersToNextFrame()
    await flushed()
    each.push(asked)
  }
  return each.filter((some) => some.length > 0)
}
const names = () => canvas!.findAll('[data-piece^="card:"]').map((card) => card.text().split('Software system')[0]!)
const elements = () => canvas!.findAll('[data-piece]').map(({ element }) => element)
const told = () => ((canvas!.emitted('waits') ?? []) as unknown[][]).flat()
/** Whether what is on the canvas can be moved, as only the core moves it. */
const movable = () => canvas!.getComponent({ name: 'DisplayCanvas' }).props('movable')

it('has the core keep a large diagram, compare all of it with what the page drew, and paint it, a frame each, busy until then', async () => {
  const { it, canvas } = await drawnByPage(310)
  const [painted, before] = [elements(), told().length]
  await canvas.setProps({ place: it.place })
  await flushed()
  expect([asked, told().at(-1), movable()]).toEqual([[], 'places', false])
  expect(await settle()).toEqual([['keep'], ['all'], ['in sight']])
  expect(movable()).toBe(true)
  expect(told().slice(before)).toEqual(['places', 'flush', 'nothing'])
  // What both draw alike is not painted anew.
  expect(painted.length).toBeGreaterThan(10)
  expect(elements().every((element, at) => element === painted[at])).toBe(true)
  // From then on the core says what became of it.
  it.rename(1, 'Bank')
  asked = []
  await canvas.setProps({ seen: it.seen() })
  await settle()
  expect(names()).toContain('Bank')
})

it('has what the core draws otherwise all over painted some with each frame then, as after any change of it all', async () => {
  page.measure = CORPUS_MEASURE
  const { it, canvas } = await drawnByPage(310)
  let before = new Set(elements())
  const anew: number[] = []
  await canvas.setProps({ place: it.place })
  await flushed()
  while (vi.getTimerCount() > 0) {
    vi.advanceTimersToNextFrame()
    await flushed()
    const now = elements()
    anew.push(now.filter((element) => !before.has(element)).length)
    before = new Set(now)
  }
  expect(anew.slice(0, 3)).toEqual([0, 0, 0])
  expect(anew.reduce((sum, some) => sum + some, 0)).toBeGreaterThan(10)
  expect(told().at(-1)).toBe('nothing')
})

it('has a small diagram, and one the page has not drawn, from the core at once', async () => {
  const { it, canvas } = await drawnByPage(20)
  await canvas.setProps({ place: it.place })
  await flushed()
  expect([asked, movable()]).toEqual([['keep', 'all', 'in sight'], true])
  canvas.unmount()
  const large = world(310)
  asked = []
  const other = mounted(large, large.place)
  await flushed()
  expect(asked.slice(0, 2)).toEqual(['keep', 'all'])
  expect(other.getComponent({ name: 'DisplayCanvas' }).props('movable')).toBe(true)
  other.unmount()
})

it('has the core keep the picture once where a change brings other routes along, and not where nothing is new', async () => {
  const { it, canvas } = await drawnByPage(20)
  await canvas.setProps({ place: it.place })
  await settle()
  it.rename(1, 'Bank')
  const seen = it.seen()
  asked = []
  await canvas.setProps({ seen })
  await flushed()
  expect([asked.filter((one) => one === 'keep'), names()[1]]).toEqual([['keep'], 'Bank'])
  asked = []
  await canvas.setProps({ seen: { ...seen, routes: new Map() } })
  await flushed()
  expect(asked.filter((one) => one === 'keep')).toEqual(['keep'])
  // One that failed is asked for again, though nothing else is new.
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(core.pictures.keep).mockImplementationOnce(() => {
    throw new Error('It broke')
  })
  it.rename(1, 'Till')
  await canvas.setProps({ seen: it.seen() })
  await settle()
  expect([said.mock.calls.length, names()[1]]).toEqual([1, 'Till'])
})

// What the core is asked from a change on that comes before each of these frames, or after the last: it
// puts nothing off, and what was compared before it is not gone by.
for (const [frame, asks] of [
  [['keep'], ['all'], ['in sight']],
  [['keep', 'all'], ['in sight']],
  [['keep', 'all', 'in sight']],
  [['keep', 'in sight']],
].entries())
  it(`shows a change that comes after ${frame} of these frames, and never goes back to before it`, async () => {
    const { it, canvas } = await drawnByPage(310)
    await canvas.setProps({ place: it.place })
    await flushed()
    for (let i = 0; i < frame; i++) {
      vi.advanceTimersToNextFrame()
      await flushed()
    }
    it.rename(1, 'Bank')
    asked = []
    await canvas.setProps({ seen: it.seen() })
    const each: string[][] = []
    let there = names().includes('Bank')
    for (;;) {
      await flushed()
      if (asked.length > 0) each.push(asked)
      asked = []
      if (vi.getTimerCount() === 0) break
      vi.advanceTimersToNextFrame()
      await flushed()
      const now = names().includes('Bank')
      expect(now || !there, 'once shown it stays').toBe(true)
      there = now
    }
    expect(each.map((some) => some.filter((one) => one !== 'some'))).toEqual(asks)
    expect([there, movable(), told().at(-1)]).toEqual([true, true, 'nothing'])
    // All that stands on the canvas is what the core has.
    expect(canvas.getComponent({ name: 'DisplayCanvas' }).props('picture').things).toHaveLength(310)
    expect(canvas.findAll('.canvas-card').filter((card) => card.html().includes('Bank'))).toHaveLength(1)
  })

it('has all of it at once where a hand takes something in between, and where that fails asks once', async () => {
  const { it, canvas } = await drawnByPage(310)
  const take = () => canvas.getComponent({ name: 'DisplayCanvas' }).props('take')({ at: { x: 260, y: 100 }, card: 'System0', line: true, shift: false, adds: false } as never)
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(core.pictures.keep).mockImplementationOnce(() => {
    throw new Error('It broke')
  })
  await canvas.setProps({ place: it.place })
  take()?.move({ x: 400, y: 300 })
  expect([said.mock.calls.length, movable()]).toEqual([1, false])
  await canvas.setProps({ place: { ...it.place } })
  asked = []
  const grip = take()
  grip?.move({ x: 400, y: 300 })
  expect(asked).toEqual(['keep', 'all'])
  await flushed()
  expect([asked, movable(), said.mock.calls.length]).toEqual([['keep', 'all', 'in sight'], true, 1])
  grip?.cancel()
})

it('lets go of what the core has of it where it is left, or where that core breaks, in between', async () => {
  const { it, canvas } = await drawnByPage(310)
  await canvas.setProps({ place: it.place })
  vi.advanceTimersToNextFrame()
  expect([core.pictures.kept(), core.sessions.kept()]).toEqual([1, 1])
  // It broke while it was asked for all: the page goes on drawing, and says once that it does.
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(core.pictures.pieces).mockImplementationOnce(() => {
    throw new Error('It broke')
  })
  await settle()
  expect(said).toHaveBeenCalledTimes(1)
  expect([core.pictures.kept(), core.sessions.kept(), movable(), told().at(-1)]).toEqual([0, 0, false, 'nothing'])
  await canvas.setProps({ place: undefined })
  it.rename(1, 'Bank')
  await canvas.setProps({ seen: it.seen() })
  await settle()
  expect(names()).toContain('Bank')
  // Another core comes, and the canvas is left before it has all.
  await canvas.setProps({ place: { ...it.place } })
  vi.advanceTimersToNextFrame()
  expect(core.pictures.kept()).toBe(1)
})
