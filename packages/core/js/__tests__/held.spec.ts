// A kept picture while cards of it are held by a hand (#119, src/display/held.rs): what the core says
// moved, went and is another one, painted over the picture it keeps, is the view laid out again with
// the cards there (heldReference.ts). On the views of the scene corpus and those made by hand for a
// live picture, with cards drawn, places, sizes and routes; then what a person sees it by.
import { readFile } from 'node:fs/promises'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID, decisionCounts, openView } from '@drillgram/model'
import type { Point, Workspace } from '@drillgram/model'
import { reaches } from '../../../../apps/web/src/scene/changes'
import { FarPlaces } from '../../../../apps/web/src/scene/farPlaces'
import type { Names } from '../../../../apps/web/src/scene/farPlaces'
import { farAt, levelAt } from '../../../../apps/web/src/scene/levels'
import type { LiveView, Piece } from '../../../../apps/web/src/scene/picture'
import { liveViewOf } from '../../../../apps/web/src/scene/picture'
import type { SceneInput, ViewParts } from '../../../../apps/web/src/scene/scene'
import { CORPUS_MEASURE } from '../../../../apps/web/src/scene/__tests__/corpusMeasure'
import { PICTURE_CASES, workspaceOf } from '../../../../apps/web/src/scene/__tests__/pictureCases'
import { loadCore } from '../index'
import type { Core, PictureHeld, PictureKeep, PictureWhileHeld } from '../index'
import { drawnFor } from './byName'
import type { Random } from './byName'
import { corpusViews, oneOf } from './canvasWorld'
import { apart, heldPartsOf, shifted } from './heldReference'
import type { Tethers } from './heldReference'
import { routeOf } from './pictureInput'
import type { RouteGiven } from './pictureInput'
import { below, counted } from './sideBySide'
import type { Counts } from './sideBySide'

/** What the picture of the reference is drawn from instead of the view's own parts, while it is set. */
const instead = vi.hoisted(() => ({ parts: undefined as unknown, tethers: undefined as unknown }))
vi.mock('../../../../apps/web/src/scene/scene', async (original) => {
  const web = await original<typeof import('../../../../apps/web/src/scene/scene')>()
  return {
    ...web,
    viewPartsOf: (...of: Parameters<typeof web.viewPartsOf>) => (instead.parts as ViewParts | undefined) ?? web.viewPartsOf(...of),
    tethersOfParts: (...of: Parameters<typeof web.tethersOfParts>) => (instead.tethers as Tethers | undefined) ?? web.tethersOfParts(...of),
  }
})
const { viewPartsOf } = await import('../../../../apps/web/src/scene/scene')

const LABEL_MEASURE = { perCharacter: 7, height: 16 }
const MEASURE = { perEm: 0.6 }
const plainJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})
beforeEach(() => expect(core.pictures.kept(), 'every picture kept was freed').toBe(0))

type Asked = Pick<PictureHeld, 'cards' | 'routes' | 'frameRoutes'>
type Shown = Omit<PictureWhileHeld, 'pieces'> & { pieces: Piece[] }

/** A view as it is kept, on both sides. */
interface Scenery {
  handle: number
  workspace: Workspace
  view: string
  input: SceneInput
  parts: ViewParts
  live: LiveView
  pieces: readonly Piece[]
}
const drawnFrom = (workspace: Workspace, view: string, input: SceneInput) => liveViewOf(workspace, view, input, { measure: CORPUS_MEASURE, icons: new Set() })

function sceneryOf(workspace: Workspace, view: string, more: { routes?: Record<string, RouteGiven>; frameRoutes?: Record<string, RouteGiven>; locked?: boolean; lens?: string } = {}): Scenery {
  const { routes = {}, frameRoutes = {}, locked = false } = more
  const perspective = workspace.tags?.find(({ id }) => id === more.lens)
  const opened = openView(workspace, view)
  const input: SceneInput = {
    reader: { hidden: new Set(), notesHidden: false, perspective },
    labelSize: (text) => ({ width: 7 * text.length, height: 16 }),
    routes: new Map(Object.entries(routes)),
    frameRoutes: new Map(Object.entries(frameRoutes)),
    decisions: decisionCounts(opened),
    iconTitle: (name) => name,
    locked,
  }
  const request: PictureKeep = { workspace, view, input: { labelMeasure: LABEL_MEASURE, routes, frameRoutes, locked, ...(perspective && { perspective }) }, measure: MEASURE }
  const answer = core.pictures.keep(request)
  if (!('handle' in answer)) throw new Error(`not kept: ${JSON.stringify(answer).slice(0, 300)}`)
  const live = drawnFrom(opened, view, input)
  return { handle: answer.handle, workspace: opened, view, input, parts: viewPartsOf(opened, view, input), live, pieces: plainJson(live.pieces) }
}

/** The view with the cards held, all drawn again. */
function heldView({ workspace, view, input, parts }: Scenery, asked: Asked): LiveView {
  const held = heldPartsOf(workspace, view, input, parts, asked)
  Object.assign(instead, held)
  try {
    return drawnFrom(workspace, view, held.input)
  } finally {
    Object.assign(instead, { parts: undefined, tethers: undefined })
  }
}

const NEAR: Names = { groups: new Map(), frame: { scale: 1, kind: true } }
/**
 * These pieces of the view with the cards held as they are drawn far out: the names of frames as large
 * as the kept picture has them there, `asked` for at that zoom, and where they stand on their frame;
 * a label waits on every line that is laid anew.
 */
function farOf(kept: LiveView, now: LiveView, ids: readonly string[], zoom: number, asked: boolean): Piece[] {
  const frames = vi.spyOn(FarPlaces.prototype, 'frames', 'get')
  try {
    kept.goTo(zoom)
    for (const piece of kept.pieces) if (piece.of === 'group' || piece.of === 'frame') kept.at(piece)
    const names = frames.mock.results.at(-1)?.value as Names | undefined
    frames.mockReturnValue(asked && names ? names : NEAR)
    now.goTo(zoom)
    const pieces = new Map(now.pieces.map((piece) => [piece.id, piece]))
    return ids.map((id) => {
      const { soon: _, ...piece } = now.at(pieces.get(id)!)
      return piece
    })
  } finally {
    frames.mockRestore()
  }
}

function held(handle: number, asked: Asked, seen: Pick<PictureHeld, 'area' | 'zoom'> = {}): Shown {
  const answer = core.pictures.held({ handle, ...asked, ...seen })
  if ('needs' in answer) throw new Error(`needs ${JSON.stringify(answer.needs)}`)
  return answer as Shown
}

/** The kept picture painted over by what is said of it. */
function painted(kept: readonly Piece[], { moved, gone, put, pieces }: Shown): Piece[] {
  const [by, away, anew] = [new Map(moved.map((one) => [one.id, one.by])), new Set(gone.map(({ id }) => id)), new Map(pieces.map((piece) => [piece.id, piece]))]
  const now = kept.filter(({ id }) => !away.has(id)).map((piece) => anew.get(piece.id) ?? (by.has(piece.id) ? shifted(piece, by.get(piece.id)!) : piece))
  const there = new Set(kept.map(({ id }) => id))
  for (const { id, after } of put) if (!there.has(id)) now.splice(after === undefined ? 0 : now.findIndex((one) => one.id === after) + 1, 0, anew.get(id)!)
  return now
}

/** The arrowheads pieces end in, each once, in the order they come. */
function endsOf(pieces: readonly Piece[]): unknown[] {
  const ends: unknown[] = []
  for (const item of pieces.flatMap(({ items }) => items)) if ('end' in item && item.end && ends.every((one) => apart(one, item.end))) ends.push(item.end)
  return ends
}

/** What is said against what is: the first thing that is otherwise. */
function faultOf(scenery: Scenery, asked: Asked, shown: Shown, now: readonly Piece[]): string | undefined {
  const kept = new Map(scenery.pieces.map((piece) => [piece.id, piece]))
  const theirs = new Map(now.map((piece) => [piece.id, piece]))
  const all = painted(scenery.pieces, shown)
  if (all.map(({ id }) => id).join() !== now.map(({ id }) => id).join()) return `the order: ${all.map(({ id }) => id).join()} ≠ ${now.map(({ id }) => id).join()}`
  const went = new Set(shown.moved.map(({ id }) => id))
  for (const [i, piece] of all.entries()) {
    const [ours, its] = [piece, now[i]!]
    // Signs on a line are drawn at a tenth of a pixel; one that goes along keeps its own, rounded where it was.
    const hair = went.has(ours.id) && ours.of === 'line' ? 0.1001 : undefined
    const found = apart({ ...ours, items: 0 }, { ...its, items: 0 }, ours.id) ?? apart(ours.items, its.items, `${ours.id}.items`, hair)
    if (found) return found
  }
  for (const { id, was } of shown.gone) if (apart(was, kept.get(id)!.box)) return `${id} went from elsewhere`
  for (const { id, by, box } of shown.moved) {
    if (by.x === 0 && by.y === 0) return `${id} moved by nothing`
    if (apart(box, theirs.get(id)!.box)) return `${id} moved to elsewhere`
  }
  const put = new Set(shown.put.map(({ id }) => id))
  if ([...put].join() !== now.flatMap(({ id }) => (put.has(id) ? [id] : [])).join()) return 'not from back to front'
  if (shown.put.map(({ id }) => id).join() !== shown.pieces.map(({ id }) => id).join()) return 'other pieces than put'
  for (const { id, box, was, after } of shown.put) {
    if (apart(box, theirs.get(id)!.box) || apart(was, kept.get(id)?.box)) return `${id} is put elsewhere`
    if ((was === undefined) !== kept.has(id) === false) return `${id} was there`
    if (kept.has(id) ? after !== undefined : after !== now[now.findIndex((one) => one.id === id) - 1]?.id) return `${id} is put after ${after}`
    if (kept.has(id) && !apart(kept.get(id), theirs.get(id))) return `${id} is put and the same`
  }
  const [had, ends] = [endsOf(scenery.pieces), endsOf(now)]
  const other = apart(shown.arrowheads, ends.filter((end) => had.every((one) => apart(one, end))), 'arrowheads')
  if (other) return other
  const nothing = asked.cards.length === 0 && !asked.routes && !asked.frameRoutes
  return nothing && shown.put.length + shown.moved.length + shown.gone.length > 0 ? 'something for nothing' : undefined
}

const STEPS = [20, 40, 160, 400, 7.5]
const some = (random: Random): Point => ({ x: oneOf(random, STEPS) * (random() < 0.5 ? -1 : 1), y: oneOf(random, STEPS) * (random() < 0.5 ? -1 : 1) })

/** Cards a hand might hold on a view: one, with where it would land or resized; several; all. */
function handOn({ parts, workspace, view }: Scenery, random: Random): string[] {
  const ids = [...parts.boxes.keys()]
  const way = random()
  const taken = way < 0.6 ? [oneOf(random, ids)] : way < 0.9 ? ids.filter(() => random() < 0.4) : ids
  const { attached } = workspace.views.find((one) => one.id === view)!
  const along = random() < 0.7 ? Object.entries(attached ?? {}).filter(([note, on]) => taken.includes(on) && !taken.includes(note) && parts.boxes.has(note)).map(([note]) => note) : []
  return [...taken, ...along]
}

/** They are held somewhere, and routes laid for some lines. */
function askOf(scenery: Scenery, ids: readonly string[], random: Random): Asked {
  const { parts, workspace, view, input } = scenery
  const by = some(random)
  const apartEach = random() < 0.15
  const cards: PictureHeld['cards'][number][] = ids.map((card) => {
    const { x, y } = parts.boxes.get(card)!
    const go = apartEach ? some(random) : by
    return { card, at: { x: x + go.x, y: y + go.y } }
  })
  const [first] = cards
  if (ids.length === 1 && first) {
    const { width, height } = parts.boxes.get(first.card)!
    const way = random()
    if (way < 0.2) first.size = { width: Math.max(40, width + oneOf(random, [-40, 20, 100])), height: Math.max(40, height + oneOf(random, [-20, 0, 60])) }
    else if (way < 0.7) first.lands = { x: Math.round(first.at.x / 20) * 20 + 20, y: Math.round(first.at.y / 20) * 20 }
  }
  if (random() < 0.3) return { cards }
  const places = new Map(parts.boxes)
  for (const { card, at, size, lands } of cards) places.set(card, { ...places.get(card)!, ...at, ...size, ...lands })
  const routes: Record<string, RouteGiven | null> = {}
  for (const { line } of parts.courses) {
    const touched = ids.includes(line.from) || ids.includes(line.to)
    if (random() < (touched ? 0.6 : 0.1)) routes[line.id] = routeOf(random, places.get(line.from)!, places.get(line.to)!) ?? null
  }
  const { parts: now } = heldPartsOf(workspace, view, input, parts, { cards, routes })
  const frameRoutes: Record<string, RouteGiven | null> = {}
  for (const { key, other, inwards } of now.frameLines) {
    const card = now.boxes.get(other)!
    if (random() < 0.5) frameRoutes[key] = (inwards ? routeOf(random, card, now.frame!) : routeOf(random, now.frame!, card)) ?? null
  }
  return { cards, routes, frameRoutes }
}

/** Views walked with cards in the hand, what was met and what was otherwise than it is. */
function walking() {
  const met: Counts = {}
  const count = (what: string, by = 1) => counted(met, what, by)
  const differing: string[] = []
  function view(name: string, workspace: Workspace, viewId: string, hands: number, lens?: string): void {
    const random = drawnFor(`held ${name}`)
    const plain = sceneryOf(workspace, viewId)
    core.pictures.free(plain.handle)
    if (plain.parts.boxes.size === 0) return
    const { parts } = plain
    const routes = Object.fromEntries(parts.courses.flatMap(({ line }) => {
      const route = random() < 0.7 && routeOf(random, parts.boxes.get(line.from)!, parts.boxes.get(line.to)!)
      return route ? [[line.id, route]] : []
    }))
    const frameRoutes = Object.fromEntries(parts.frameLines.flatMap(({ key, other, inwards }) => {
      const card = parts.boxes.get(other)!
      const route = inwards ? routeOf(random, card, parts.frame!) : routeOf(random, parts.frame!, card)
      return route ? [[key, route]] : []
    }))
    const scenery = sceneryOf(workspace, viewId, { routes, frameRoutes, locked: random() < 0.1, lens })
    /** The step of the zoom the picture was asked for last far out. */
    let went: string | undefined
    for (let hand = 0; hand < hands; hand++) {
      const ids = handOn(scenery, random)
      for (let step = 0; step < 2; step++) {
        const asked = askOf(scenery, ids, random)
        const view = heldView(scenery, asked)
        const now = plainJson(view.pieces)
        const shown = held(scenery.handle, asked)
        const fault = faultOf(scenery, asked, shown, now)
        if (fault) differing.push(`${name}, holding ${JSON.stringify(asked.cards)}: ${fault}`)
        const zoom = random() < 0.35 ? 0.1 + 0.8 * random() : 1
        const area = { x: random() * 1200 - 300, y: random() * 900 - 300, width: 200 + random() * 900, height: 200 + random() * 700 }
        const far = farAt(zoom) !== undefined
        if (far && random() < 0.8) {
          core.pictures.pieces(scenery.handle, { ids: [] }, zoom)
          went = farAt(zoom)!.step
        }
        const tile = held(scenery.handle, asked, { area, zoom })
        const all = far ? farOf(scenery.live, view, shown.pieces.map(({ id }) => id), zoom, went === farAt(zoom)!.step) : shown.pieces
        const wanted = { ...shown, level: levelAt(zoom), pieces: plainJson(all.filter((piece) => reaches(piece, area))) }
        if (far) for (const { of, as } of tile.pieces) count(`far: ${of} ${as === undefined ? 'near' : /^waits/.test(as) ? 'waits' : as === 'names' ? as : 'larger'}`)
        const other = apart(tile, wanted)
        if (other) differing.push(`${name}, a part of it at ${zoom}: ${other}`)
        count('steps')
        count(ids.length === 1 ? (asked.cards[0]!.size ? 'resized' : asked.cards[0]!.lands ? 'one that lands' : 'one') : ids.length === parts.boxes.size ? 'all' : 'several')
        for (const { id } of shown.moved) count(`moved: ${id.split(':')[0]}`)
        for (const { id } of shown.gone) count(`gone: ${id.split(':')[0]}`)
        for (const { id, was } of shown.put) count(`${was ? 'put' : 'new'}: ${id.split(':')[0]}`)
        count('left alone', scenery.pieces.length - shown.moved.length - shown.gone.length - shown.put.length)
        count('in a part of it', tile.pieces.length)
      }
    }
    const { pieces } = core.pictures.pieces(scenery.handle) as { pieces: Piece[] }
    if (apart(pieces, scenery.pieces)) differing.push(`${name}: the picture kept is another one: ${apart(pieces, scenery.pieces)}`)
    core.pictures.free(scenery.handle)
  }
  function done(floors: Counts): void {
    if (process.env.HELD_COUNTS) console.info(JSON.stringify(Object.fromEntries(Object.entries(met).sort())))
    expect(differing.slice(0, 5).map((one) => one.slice(0, 1500)).join('\n'), `${differing.length} differ (core ≠ reference)`).toBe('')
    expect(below(met, floors)).toEqual([])
  }
  return { view, done }
}

/** About half of what was met when this was written (2026-12-23); HELD_COUNTS=1 prints it. */
const CORPUS: Counts = { all: 1000, 'gone: frameLine': 140, 'gone: tether': 9, 'in a part of it': 3000, 'left alone': 93000, 'moved: card': 29000, 'moved: enclosing': 120, 'moved: frame': 870, 'moved: group': 170, 'moved: line': 1000, 'moved: tether': 180, 'new: frameLine': 2, 'new: tether': 16, 'one that lands': 4000, one: 2000, 'put: card': 2000, 'put: enclosing': 130, 'put: frame': 920, 'put: frameLine': 850, 'put: group': 160, 'put: groupFill': 1, 'put: line': 5000, 'put: tether': 220, resized: 2000, several: 2000, steps: 11000, 'far: card larger': 110, 'far: port larger': 7, 'far: frame larger': 75, 'far: frame waits': 60, 'far: group larger': 26, 'far: line waits': 190, 'far: frameLine waits': 26 }
const BY_HAND: Counts = { all: 120, 'gone: frameLine': 8, 'gone: tether': 1, 'in a part of it': 120, 'left alone': 7000, 'moved: card': 2000, 'moved: frame': 31, 'moved: group': 140, 'moved: groupFill': 88, 'moved: line': 14, 'moved: tether': 35, 'one that lands': 350, one: 210, 'put: card': 130, 'put: frame': 3, 'put: frameLine': 50, 'put: group': 17, 'put: groupFill': 10, 'put: line': 120, 'put: tether': 36, resized: 130, several: 210, steps: 1000, 'far: card larger': 16, 'far: group larger': 1, 'far: line waits': 16 }

describe('a picture while cards of it are held (#119)', () => {
  it('is the view laid out again with the cards there, on the views of the scene corpus', async () => {
    const { view, done } = walking()
    for await (const { scene, workspace, view: id } of corpusViews()) if (workspace.views.some((one) => one.id === id)) view(scene, workspace, id, 1)
    done(CORPUS)
  }, 900_000)

  it('is that too where a view has all a live picture says', () => {
    const { view, done } = walking()
    for (const { why, workspace, view: id, perspective } of PICTURE_CASES) for (let i = 0; i < 5; i++) view(`${why} ${i}`, workspace, id, 12, perspective)
    done(BY_HAND)
  }, 300_000)
})

describe('what a person sees while they hold a card', () => {
  const box = (id: string, more: object = {}) => ({ id, kind: 'softwareSystem', name: id, ...more })
  const line = (id: string, from: string, to: string, more: object = {}) => ({ id, from, to, ...more })
  const ids = (list: readonly { id: string }[]) => list.map(({ id }) => id).sort()
  function on<T>(workspace: Workspace, input: Parameters<typeof sceneryOf>[2], see: (scenery: Scenery) => T, view = ROOT_VIEW_ID): T {
    const scenery = sceneryOf(workspace, view, input)
    try {
      return see(scenery)
    } finally {
      core.pictures.free(scenery.handle)
    }
  }
  const three = workspaceOf([box('Shop'), box('Bank'), box('Till')], [line('pays', 'Shop', 'Bank', { label: 'Pays' }), line('rings', 'Bank', 'Till')])

  it('the card goes with the hand and its line after it; what does not touch it stays', () => {
    on(three, {}, ({ handle, parts }) => {
      const { x, y } = parts.boxes.get('Shop')!
      const shown = held(handle, { cards: [{ card: 'Shop', at: { x: x + 20, y: y + 300 } }] })
      expect(shown.moved).toMatchObject([{ id: 'card:Shop', by: { x: 20, y: 300 } }])
      expect(ids(shown.put)).toEqual(['line:pays'])
      expect(shown.gone).toEqual([])
      expect(held(handle, { cards: [{ card: 'Shop', at: { x, y } }] })).toMatchObject({ moved: [], put: [], gone: [] })
      expect(held(handle, { cards: [{ card: 'Nobody', at: { x, y } }] })).toMatchObject({ moved: [], put: [], gone: [] })
    })
  })

  it('two cards held take the line between them along, with the route it was laid', () => {
    const route = { route: [{ x: 150, y: 160 }, { x: 150, y: 220 }, { x: 470, y: 220 }, { x: 470, y: 160 }], labelAt: { x: 300, y: 210 } }
    on(three, { routes: { pays: route } }, ({ handle, parts }) => {
      const cards = ['Shop', 'Bank'].map((card) => ({ card, at: { x: parts.boxes.get(card)!.x, y: parts.boxes.get(card)!.y + 100 } }))
      const shown = held(handle, { cards })
      expect(ids(shown.moved)).toEqual(['card:Bank', 'card:Shop', 'line:pays'])
      expect(ids(shown.put)).toEqual(['line:rings'])
      // A route given for it is the one it takes: a client that would have it straight says `null`.
      expect(ids(held(handle, { cards, routes: { pays: null } }).put)).toEqual(['line:pays', 'line:rings'])
    })
  })

  it('a line laid to where the card would land runs there, whatever the hand does meanwhile', () => {
    on(three, {}, ({ handle, parts }) => {
      const { x, y, width, height } = parts.boxes.get('Shop')!
      const lands = { x, y: y + 300 }
      const route = { route: [{ x: x + width, y: lands.y + height / 2 }, { x: 470, y: lands.y + height / 2 }, { x: 470, y: 160 }] }
      const at = (by: number) => held(handle, { cards: [{ card: 'Shop', at: { x: x + by, y: lands.y + by }, lands }], routes: { pays: route } }).pieces.find(({ id }) => id === 'line:pays')
      expect(at(7)).toBeDefined()
      expect(at(7)).toEqual(at(-9))
    })
  })

  it('a card made larger is drawn at its new size, and the frames round it reach further', () => {
    const groups = [{ id: 'all', name: 'Everything', members: ['Shop', 'Bank'] }, { id: 'one', name: 'Ours', members: ['Shop'], parent: 'all' }, { id: 'other', name: 'Theirs', members: ['Till'] }]
    on(workspaceOf([box('Shop'), box('Bank'), box('Till')], [], { view: { groups } }), {}, ({ handle, parts }) => {
      const { x, y } = parts.boxes.get('Shop')!
      const shown = held(handle, { cards: [{ card: 'Shop', at: { x, y }, size: { width: 300, height: 400 } }] })
      expect(ids(shown.put)).toEqual(['card:Shop', 'group:all', 'group:one'])
      expect(shown.pieces.find(({ id }) => id === 'card:Shop')?.rect).toEqual({ x, y, width: 300, height: 400 })
    })
  })

  it('a card taken off the frame of the opened box gets its line to it, with the arrowhead, over the frame', () => {
    const parts = [box('Desk', { kind: 'container', parent: 'Shop' }), box('Shop'), box('Bank')]
    const workspace = workspaceOf(parts, [line('pays', 'Shop', 'Bank')], { view: { scope: 'Shop', positions: { Desk: { x: 0, y: 0 }, Bank: { x: 40, y: 20 } } } })
    on(workspace, {}, ({ handle }) => {
      const shown = held(handle, { cards: [{ card: 'Bank', at: { x: 900, y: 20 } }] })
      const [put] = shown.put.filter(({ was }) => !was)
      expect(put).toMatchObject({ id: expect.stringMatching(/^frameLine:/), after: 'frame' })
      expect(shown.arrowheads).toHaveLength(1)
    })
  })

  it('a line from a card to itself is the loop at the corner of the card in the hand', () => {
    on(workspaceOf([box('Shop'), box('Bank')], [line('again', 'Shop', 'Shop', { label: 'Retries' })]), {}, (scenery) => {
      const { x, y, width, height } = scenery.parts.boxes.get('Shop')!
      const loop = (asked: Asked) => {
        const shown = held(scenery.handle, asked)
        expect(faultOf(scenery, asked, shown, plainJson(heldView(scenery, asked).pieces))).toBeUndefined()
        return shown
      }
      // Dragged it goes along as it is, pulled to another size it is at the new corner.
      expect(loop({ cards: [{ card: 'Shop', at: { x: x - 60, y: y + 40 } }] }).moved).toMatchObject([{ id: 'card:Shop', by: { x: -60, y: 40 } }, { id: 'line:again', by: { x: -60, y: 40 } }])
      const wide = loop({ cards: [{ card: 'Shop', at: { x, y }, size: { width: width + 100, height } }] })
      expect(ids(wide.put)).toEqual(['card:Shop', 'line:again'])
      const ends = (pieces: readonly Piece[]) => pieces.find(({ id }) => id === 'line:again')!.box
      expect(ends(wide.pieces).x).toBeCloseTo(ends(scenery.pieces).x + 100)
      // Another card in the hand leaves it alone.
      expect(ids(loop({ cards: [{ card: 'Bank', at: { x: x + 900, y } }] }).moved)).toEqual(['card:Bank'])
    })
  })

  it('a port on the frame of a sequence stays where the sequence has it', () => {
    const parts = [box('Door', { kind: 'box', parent: 'Shop', uml: { metaclass: 'Port' } }), box('Desk', { kind: 'container', parent: 'Shop' }), box('Shop'), box('Bank')]
    const flow = { steps: [{ id: 's1', connection: 'pays', text: 'Pays' }, { id: 's2', connection: 'asks', text: 'Asks' }], style: 'sequence' }
    const positions = { Door: { x: 0, y: 0 }, Desk: { x: 0, y: 300 }, Bank: { x: 900, y: 20 } }
    on(workspaceOf(parts, [line('pays', 'Bank', 'Door'), line('asks', 'Door', 'Desk')], { view: { scope: 'Shop', flow, positions } }), {}, (scenery) => {
      expect(scenery.parts.sequence).toBeDefined()
      expect(scenery.parts.frame).toBeDefined()
      const { x, y } = scenery.parts.boxes.get('Desk')!
      const asked = { cards: [{ card: 'Desk', at: { x: x + 400, y: y + 700 } }] }
      const shown = held(scenery.handle, asked)
      expect(ids(shown.moved)).toEqual(['card:Desk'])
      expect(faultOf(scenery, asked, shown, plainJson(heldView(scenery, asked).pieces))).toBeUndefined()
    })
  })

  it('refuses in words what makes no sense', () => {
    on(three, {}, ({ handle }) => {
      expect(() => core.pictures.held({ handle: handle + 1, cards: [] })).toThrow(/no picture/)
      expect(() => core.pictures.held({ handle } as never)).toThrow(/held/)
    })
  })

  it('is said against the picture as it is kept last', () => {
    on(three, {}, ({ handle, parts }) => {
      const { x, y } = parts.boxes.get('Shop')!
      const cards = [{ card: 'Shop', at: { x: x + 40, y: y + 300 } }]
      expect(held(handle, { cards }).moved).toHaveLength(1)
      const there = workspaceOf(three.model.objects as never, three.model.connections as never, { view: { positions: { ...three.views[0]!.positions, Shop: cards[0]!.at } } })
      core.pictures.keep({ handle, workspace: there })
      expect(held(handle, { cards })).toMatchObject({ moved: [], put: [], gone: [] })
    })
  })
})
