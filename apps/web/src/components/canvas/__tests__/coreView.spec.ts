import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { loadCore } from '@drillgram/core'
import type { CanvasCore } from '@drillgram/core'
import { loadCanvasCore } from '@drillgram/core/canvas'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { CanvasPlace } from '../../../lib/onCanvas'
import { CORPUS_MEASURE } from '../../../scene/__tests__/corpusMeasure'
import type { Piece } from '../../../scene/picture'
import { bandInHand, bandTakes } from '../bandInHand'
import { CoreView, iconsNamed } from '../coreView'
import type { IconsKnown } from '../coreView'
import type { CanvasSeen } from '../editorCanvas'
import { pageDraws } from '../livePicture'
import { whole } from '../../../scene/picture'
import type { LiveView, Making } from '../../../scene/picture'
import { ViewPicture } from '../viewPicture'

vi.mock('../../../export/measurer', () => ({ facesReady: () => true, measureNow: () => CORPUS_MEASURE }))

// The picture of an editor's canvas (viewPicture.ts), which the page draws and then the core keeps,
// of a view of the open log (coreView.ts): asked of the core for a canvas itself.
let core: CanvasCore
beforeAll(async () => {
  core = await loadCanvasCore(new Uint8Array(await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_canvas.wasm'))))
})

const AT = '2026-01-01T09:00:00.000Z'
const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const NO_ICONS: IconsKnown = { iconTitles: {}, iconRatios: {}, icons: {} }

/** A log of the core and the same workspace of the model, with what is done to both. */
function world(...events: WorkspaceEvent[]) {
  const opened = core.logs.open({ head: 0, entries: [] })
  if ('unported' in opened) throw new Error(opened.unported)
  const handle = opened.log
  let [workspace, made]: [Workspace, number] = [emptyWorkspace(), 0]
  const it = {
    place: { core, log: handle, take: vi.fn() } as CanvasPlace,
    get workspace() {
      return workspace
    },
    do(event: WorkspaceEvent) {
      core.logs.give(handle, { do: 'change', event, at: AT, id: `e${++made}` })
      workspace = applyEvent(workspace, event)
    },
    seen: (more: Partial<CanvasSeen> = {}): CanvasSeen => ({ workspace, view: ROOT_VIEW_ID, lens: { focus: [], hidden: [] }, notesHidden: false, input: () => undefined as never, routes: new Map(), frameRoutes: new Map(), icons: undefined, ...more }),
  }
  for (const event of events) it.do(event)
  return it
}
const drawn = (workspace: Workspace) =>
  whole(pageDraws(openView(workspace, ROOT_VIEW_ID), ROOT_VIEW_ID, { reader: { hidden: new Set<string>(), notesHidden: false }, labelSize: () => ({ width: 0, height: 0 }), routes: new Map(), frameRoutes: new Map(), decisions: new Map(), iconTitle: (name: string) => name }, () => undefined) as Making<LiveView>)
afterEach(() => expect([core.pictures.kept(), core.sessions.kept()], 'every picture and session was let go of').toEqual([0, 0]))

describe('a view of the open log in the core', () => {
  it('says all of its picture first, then what became of it, and nothing where nothing did', () => {
    const it = world(add('Shop'), add('Bank'))
    const view = new CoreView(it.place)
    expect(view.hand).toBeUndefined()
    const seen = it.seen()
    expect(view.keep(seen, false, NO_ICONS).put.map(({ id }) => id)).toEqual(it.workspace.model.objects.map(({ id }) => `card:${id}`))
    expect(view.keep(seen, false, NO_ICONS)).toMatchObject({ gone: [], put: [] })
    const [shop, bank] = it.workspace.model.objects.map(({ id }) => id)
    it.do({ type: 'objectRenamed', object: bank!, name: 'Payments' })
    expect(view.keep(it.seen(), false, NO_ICONS).put.map(({ id }) => id)).toEqual([`card:${bank}`])
    it.do({ type: 'objectsRemoved', objects: [shop!] })
    expect(view.keep(it.seen(), false, NO_ICONS).gone.map(({ id }) => id)).toEqual([`card:${shop}`])
    view.hand!.take()
    expect(it.place.take).toHaveBeenCalledOnce()
    view.free()
  })

  it('makes the changes of who works at the page, not of an agent', () => {
    const it = world(add('Shop'), add('Bank'))
    const view = new CoreView(it.place)
    view.keep(it.seen(), false, NO_ICONS)
    const { session, measure } = view.hand!
    const [shop, bank] = it.workspace.model.objects.map(({ id }) => id)
    core.sessions.connected(session, { card: shop!, to: it.workspace.views[0]!.positions[bank!]!, left: true }, AT, measure)
    const [entry] = core.sessions.noted(session, ['taken']).entries
    expect(entry).toMatchObject({ type: 'change', event: { type: 'connected', from: shop, to: bank } })
    expect(entry).not.toHaveProperty('by')
    view.free()
  })

  it('knows which lines are laid otherwise than in the picture, for as long as cards are held', () => {
    const it = world(add('Shop'))
    const view = new CoreView(it.place)
    expect(view.laid(it.seen())).toEqual({})
    const [a, b, c] = [1, 2, 3].map((n) => ({ route: [{ x: n, y: 0 }], labelAt: undefined }))
    const routes = new Map([['a', a!], ['b', b!]]) as unknown as CanvasSeen['routes']
    const seen = it.seen({ routes })
    view.keep(seen, false, NO_ICONS)
    expect(view.laid(seen)).toEqual({})
    // The same said again in another map is no other line.
    expect(view.laid({ ...seen, routes: new Map(structuredClone([...routes])) })).toEqual({})
    const other = new Map([['a', a!], ['c', c!]]) as unknown as CanvasSeen['routes']
    expect(view.laid({ ...seen, routes: other, frameRoutes: other })).toEqual({ routes: { c, b: null }, frameRoutes: { a, c } })
    view.free()
  })

  it('looks a line that was laid anew through once, however many steps the hand takes', () => {
    const it = world(add('Shop'))
    const view = new CoreView(it.place)
    let looked = 0
    const line = (x: number) => ({ get route() { return looked++, [{ x, y: 0 }] }, labelAt: undefined })
    const lines = (...of: [string, number][]) => new Map(of.map(([id, x]) => [id, line(x)])) as unknown as CanvasSeen['routes']
    const seen = it.seen({ routes: lines(['a', 1], ['b', 2]) })
    view.keep(seen, false, NO_ICONS)
    looked = 0
    const [same, other] = [...lines(['a', 1], ['b', 3])]
    const step = () => Object.keys(view.laid({ ...seen, routes: new Map([same!, other!]) }).routes ?? {})
    expect(step()).toEqual(['b'])
    const once = looked
    expect(once).toBeGreaterThan(0)
    // The same lines in another map, as with each step of a card.
    expect([step(), step()]).toEqual([['b'], ['b']])
    expect(looked).toBe(once)
    // Against another picture they are looked through again.
    view.keep(it.seen({ routes: lines(['a', 4], ['b', 3]) }), false, NO_ICONS)
    expect(step()).toEqual(['a'])
    view.free()
  })
})

describe('what of the page crosses', () => {
  it('is said again only as it is another: the lines, those to the frame, the icons', () => {
    const it = world(add('Shop'))
    const view = new CoreView(it.place)
    const set = vi.spyOn(core.sessions, 'set')
    const seen = it.seen()
    const crossed = (more: Partial<CanvasSeen>, icons = NO_ICONS) => {
      set.mockClear()
      view.keep({ ...seen, ...more }, false, icons)
      return 'platform' in set.mock.calls[0]![1]
    }
    expect([crossed({}), crossed({})]).toEqual([true, false])
    const frameRoutes: CanvasSeen['frameRoutes'] = new Map()
    expect([crossed({ frameRoutes }), crossed({ frameRoutes })]).toEqual([true, false])
    const routes: CanvasSeen['routes'] = new Map()
    expect([crossed({ frameRoutes, routes }), crossed({ frameRoutes, routes })]).toEqual([true, false])
    const icons = { ...NO_ICONS, iconTitles: { postgresql: 'PostgreSQL' } }
    expect([crossed({ frameRoutes, routes }, icons), crossed({ frameRoutes, routes }, structuredClone(icons))]).toEqual([true, false])
    set.mockRestore()
    view.free()
  })
})

describe('the picture of an editor', () => {
  const ids = (pieces: readonly { id: string }[]) => pieces.map(({ id }) => id)

  it('goes from the page to the core and back without a piece lost, each as whoever draws it has it', () => {
    const it = world(add('Shop'), add('Bank'))
    const picture = new ViewPicture()
    picture.show(drawn(it.workspace))
    expect(ids(picture.keep().put)).toEqual(ids(picture.things))
    const byPage = picture.things
    const view = new CoreView(it.place)
    const edition = picture.edition.value
    picture.keptBy(core, view.keep(it.seen(), false, NO_ICONS))
    expect(picture.edition.value).not.toBe(edition)
    const { gone, put } = picture.keep()
    expect(gone).toEqual([])
    expect(picture.things).toEqual(core.pictures.pieces(view.hand!.picture, {}, 1).pieces)
    // What both draw alike is the object it was, and is not painted anew.
    const again = new Set(put.map(({ id }) => id))
    for (const [at, piece] of picture.things.entries()) if (!again.has(piece.id)) expect(piece).toBe(byPage[at])
    expect(picture.keep()).toEqual({ gone: [], put: [], arrowheads: [] })
    expect(ids(picture.only([picture.things[1]!.id], 1))).toEqual([picture.things[1]!.id])
    expect(ids(picture.pieces({ x: -5000, y: -5000, width: 10_000, height: 10_000 }, 0.3).pieces)).toEqual(ids(picture.things))
    // The core broke: the page draws again.
    it.do(add('Store'))
    picture.show(drawn(it.workspace))
    picture.keep()
    expect(picture.things).toEqual(drawn(it.workspace).pieces)
    expect(ids(picture.only([`card:${it.workspace.model.objects[2]!.id}`], 1))).toHaveLength(1)
    view.free()
  })

  it('of many cards elsewhere at once is shown in pieces, and all pieces are asked for once somebody wants them', () => {
    const it = world(...Array.from({ length: 310 }, (_, at) => add(`System ${at}`)))
    const objects = it.workspace.model.objects.map(({ id }) => id)
    const [picture, view] = [new ViewPicture(), new CoreView(it.place)]
    const keep = (mayWait = true) => picture.keptBy(core, view.keep(it.seen(), false, NO_ICONS), mayWait)
    const arrange = (many: number, down: number) => it.do({ type: 'viewArranged', view: ROOT_VIEW_ID, cards: objects.slice(0, many).map((object, at) => ({ object, to: { x: at * 300, y: down * 100 }, size: { width: 220, height: 120 } })) })
    keep()
    // A new one is there at once.
    expect(picture.mayWait).toBe(false)
    picture.keep()
    const before = picture.things
    const asked = vi.spyOn(core.pictures, 'pieces')
    arrange(310, 1)
    keep(false)
    expect(picture.mayWait, 'what a hand did').toBe(false)
    keep()
    expect(picture.mayWait, 'nothing more came').toBe(false)
    picture.keep()
    arrange(310, 2)
    keep()
    expect([picture.mayWait, picture.much]).toEqual([true, true])
    expect(picture.keep().put.length).toBe(310)
    expect([picture.much, asked.mock.calls.length]).toEqual([false, 0])
    // One more change before anybody wanted them, and one the canvas did not ask about yet.
    arrange(1, 3)
    keep()
    expect([picture.mayWait, picture.much]).toEqual([true, false])
    expect(picture.keep().put.map(({ id }) => id)).toEqual([`card:${objects[0]}`])
    arrange(2, 4)
    keep()
    const now = asked.getMockImplementation() ?? core.pictures.pieces
    expect(picture.things).toEqual(now(view.hand!.picture, {}, 1).pieces)
    expect(picture.things).not.toEqual(before)
    expect(picture.keep().put).toHaveLength(2)
    expect(picture.things).toEqual(now(view.hand!.picture, {}, 1).pieces)
    asked.mockRestore()
    view.free()
  })

  it('of a large diagram that the page draws is shown in pieces too, for as long as no core has it', () => {
    const it = world(add('Shop'), add('Bank'))
    const picture = new ViewPicture()
    picture.show(drawn(it.workspace))
    expect([picture.mayWait, picture.much]).toEqual([false, false])
    picture.keep()
    it.do(add('Store'))
    picture.show(drawn(it.workspace), true)
    expect([picture.mayWait, picture.much]).toEqual([true, true])
    expect(picture.keep().put).toHaveLength(1)
    // What a hand did comes at once, and so does what the core has, seen for the first time.
    picture.show(drawn(it.workspace))
    expect(picture.mayWait).toBe(false)
    picture.show(drawn(it.workspace), true)
    const view = new CoreView(it.place)
    picture.keptBy(core, view.keep(it.seen(), false, NO_ICONS), true)
    expect(picture.mayWait).toBe(false)
    view.free()
  })

  it('goes by what was compared before the core has it, unless the page drew another one since', () => {
    const it = world(add('Shop'), add('Bank'))
    const [picture, view] = [new ViewPicture(), new CoreView(it.place)]
    picture.show(drawn(it.workspace))
    picture.keep()
    const news = view.keep(it.seen(), false, NO_ICONS)
    picture.ready(core, news)
    const pieces = vi.spyOn(core.pictures, 'pieces')
    // Drawn by the page and seen in between, a moment before the core says it too.
    const [shop, bank] = it.workspace.model.objects.map(({ id }) => id)
    const other = applyEvent(it.workspace, { type: 'objectsRemoved', objects: [bank!] })
    picture.show(drawn(other))
    picture.keep()
    picture.keptBy(core, news, true)
    expect(picture.mayWait).toBe(false)
    expect(picture.keep().put.map(({ id }) => id)).toContain(`card:${bank}`)
    expect([ids(picture.things), pieces.mock.calls.length]).toEqual([[`card:${shop}`, `card:${bank}`], 1])
    pieces.mockRestore()
    view.free()
  })

  it('is after every change what the core keeps, and what nothing became of is the object it was', () => {
    // Twenty cards: a change of one is put in, a change of many asked for whole.
    const it = world(...Array.from({ length: 20 }, (_, at) => add(`System ${at}`)))
    const objects = it.workspace.model.objects.map(({ id }) => id)
    const picture = new ViewPicture()
    const view = new CoreView(it.place)
    const keep = (seen = it.seen()) => picture.keptBy(core, view.keep(seen, false, NO_ICONS))
    keep()
    picture.keep()
    const steps: WorkspaceEvent[][] = [
      [{ type: 'objectRenamed', object: objects[3]!, name: 'Third' }],
      [{ type: 'connected', view: ROOT_VIEW_ID, from: objects[0]!, to: objects[1]!, label: 'asks' }],
      [{ type: 'objectsRemoved', objects: [objects[5]!] }],
      objects.slice(6).map((object) => ({ type: 'objectRenamed', object, name: `${object} anew` })),
      [add('One more')],
      // Two at once before the canvas asks.
      [{ type: 'objectRenamed', object: objects[1]!, name: 'First' }],
    ]
    for (const [at, events] of steps.entries()) {
      const before = new Map(picture.things.map((piece) => [piece.id, piece]))
      for (const event of events) it.do(event)
      keep()
      if (at === steps.length - 1) {
        it.do({ type: 'objectRenamed', object: objects[2]!, name: 'Second' })
        keep()
      }
      const { gone, put } = picture.keep()
      const now = core.pictures.pieces(view.hand!.picture, {}, 1).pieces as Piece[]
      expect(picture.things, `step ${at}`).toEqual(now)
      const said = new Set(put.map(({ id }) => id))
      for (const piece of picture.things) if (!said.has(piece.id)) expect(piece, `step ${at}: ${piece.id}`).toBe(before.get(piece.id))
      expect(gone.length + put.length, `step ${at}`).toBeGreaterThan(0)
      expect(gone.map(({ id }) => id).filter((id) => ids(now).includes(id))).toEqual([])
      expect(picture.keep(), `step ${at}: said once`).toEqual({ gone: [], put: [], arrowheads: [] })
    }
    view.free()
  })
})

/** mulberry32: a seeded stream of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('a band drawn around cards', () => {
  const cards = [{ id: 'a', x: 0, y: 0, width: 100, height: 50 }, { id: 'b', x: 200, y: 0, width: 100, height: 50 }]
  const drawn = () => {
    const said = { shown: [] as unknown[], selected: [] as string[][] }
    const grip = bandInHand({ x: 10, y: 10 }, { camera: () => ({ x: 20, y: 20, zoom: 0.5 }), cards: () => cards, show: (band) => void said.shown.push(band), select: (ids) => void said.selected.push([...ids]) })
    return { grip, said }
  }

  it('selects those wholly in it as it grows, and is gone when it is let go of', () => {
    const { grip, said } = drawn()
    grip.move({ x: 10, y: 11 })
    expect(said.shown).toEqual([])
    grip.move({ x: 60, y: 60 })
    grip.move({ x: 75, y: 60 })
    grip.move({ x: 200, y: 60 })
    expect(said.selected).toEqual([[], ['a'], ['a', 'b']])
    expect(said.shown.at(-1)).toEqual({ x: 10, y: 10, width: 190, height: 50 })
    grip.drop({ x: 200, y: 60 })
    grip.move({ x: 5, y: 5 })
    expect([said.shown.at(-1), said.selected.length]).toEqual([undefined, 3])
  })

  it('is drawn to any side of where it began', () => {
    const { grip, said } = drawn()
    grip.move({ x: -30, y: -10 })
    expect(said.shown).toEqual([{ x: -30, y: -10, width: 40, height: 20 }])
    grip.cancel()
    expect(said.shown.at(-1)).toBeUndefined()
  })

  it('takes the cards the core says a band takes, wherever it is drawn', async () => {
    // The full build's rule: no page asks for it.
    const full = await loadCore(new Uint8Array(await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_core.wasm'))))
    const random = seeded(119)
    const upTo = (most: number) => Math.round(random() * most * 4) / 4
    const counts = [0, 0]
    for (let round = 0; round < 500; round++) {
      const camera = { x: upTo(200) - 100, y: upTo(200) - 100, zoom: 0.1 + random() * 2 }
      const some = Array.from({ length: 6 }, (_, at) => ({ id: `${at}`, x: upTo(400), y: upTo(400), width: 1 + upTo(120), height: 1 + upTo(80) }))
      // Half of them end right at the edge of a card, to less than a px² of it.
      const edge = some[0]!
      const from = { x: edge.x * camera.zoom + camera.x, y: edge.y * camera.zoom + camera.y }
      const short = round % 2 ? 0 : random() / 20
      const band = { ...from, width: (edge.width - short) * camera.zoom + (round % 4 < 2 ? 0 : upTo(300)), height: (edge.height - short) * camera.zoom + (round % 4 < 2 ? 0 : upTo(300)) }
      const taken = bandTakes(some, band, camera)
      expect(taken, JSON.stringify({ camera, band, some })).toEqual(full.canvas.bandTakes(some, band, camera))
      counts[taken.includes('0') ? 1 : 0]!++
    }
    expect(Math.min(...counts)).toBeGreaterThan(50)
  })
})

describe('iconsNamed', () => {
  it('names the icon of a code element\'s language, which it shows without having one of its own (J46), and none beside its own', () => {
    const code = (name: string, technology: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'code', name, details: { technology } })
    const { workspace } = world(code('Order', 'Go struct'), code('Cart', 'C++ class'), { type: 'objectIconsSet', object: 'Cart', icons: ['redis'] }, code('Repo', 'Rust trait'), add('Shop'))
    const [named, frames] = [iconsNamed(workspace), iconsNamed(emptyWorkspace())]
    expect([...named].filter((name) => !frames.has(name)).sort()).toEqual(['go', 'redis'])
  })
})
