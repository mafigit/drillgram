// What lies at a point of a kept picture (#119, src/display/hit.rs): which piece a press takes, which
// part of it, and what a second press there is for. On the views of the scene corpus and those made
// by hand for a live picture, at points drawn on and about what there is, beside the slow way that
// asks every piece (hitReference.ts); then one by one what a person sees it by.
import { readFile } from 'node:fs/promises'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, decisionCounts, openView } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { viewPartsOf } from '../../../../apps/web/src/scene/scene'
import type { CardData } from '../../../../apps/web/src/scene/cards'
import type { Piece } from '../../../../apps/web/src/scene/picture'
import { PICTURE_CASES, pathPoints, workspaceOf } from '../../../../apps/web/src/scene/__tests__/pictureCases'
import { isDoubleTap } from '../../../../apps/web/src/components/canvas/doubleTap'
import type { Tap } from '../../../../apps/web/src/components/canvas/doubleTap'
import { canonical } from '../canonical'
import { loadCore } from '../index'
import type { Core, PictureKeep } from '../index'
import { drawnFor, seeded } from './byName'
import type { Random } from './byName'
import { corpusViews } from './canvasWorld'
import { hitOf, isLine } from './hitReference'
import type { Known } from './hitReference'
import { routeOf } from './pictureInput'
import { below } from './sideBySide'

type Point = { x: number; y: number }

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})
beforeEach(() => expect(core.pictures.kept(), 'every picture kept was freed').toBe(0))

function kept(request: PictureKeep): { handle: number; pieces: Piece[] } {
  const answer = core.pictures.keep(request)
  if (!('handle' in answer)) throw new Error(`not kept: ${JSON.stringify(answer).slice(0, 300)}`)
  return { handle: answer.handle, pieces: core.pictures.pieces(answer.handle).pieces as Piece[] }
}

const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!
const about = (random: Random, value: number, by: number) => value + (random() * 2 - 1) * by

/** A point on or about something of the picture: a corner, an edge, a sign, a word, a line, or anywhere. */
function aimed(random: Random, pieces: readonly Piece[]): Point {
  const piece = pick(random, random() < 0.4 ? [...pieces.filter(isLine), ...pieces.slice(0, 1)] : pieces)
  const box = random() < 0.5 && piece.rect ? piece.rect : piece.box
  const way = random()
  if (isLine(piece) && way < 0.7) {
    const points = pathPoints((piece.items[0] as { d: string }).d)
    const i = Math.floor(random() * (points.length - 1))
    const [a, b, along] = [points[i]!, points[i + 1] ?? points[i]!, random()]
    return { x: about(random, a.x + (b.x - a.x) * along, 14), y: about(random, a.y + (b.y - a.y) * along, 14) }
  }
  if (way < 0.25) return { x: box.x + random() * 40, y: box.y + random() * 40 }
  if (way < 0.4) return { x: about(random, box.x + box.width / 2, 16), y: about(random, box.y, 20) }
  if (way < 0.5) return { x: box.x + random() * box.width, y: about(random, box.y + box.height, 12) }
  if (way < 0.6) return { x: pick(random, [box.x, box.x + box.width]), y: pick(random, [box.y, box.y + box.height]) }
  return { x: box.x + random() * box.width, y: box.y + random() * box.height }
}

const LABELS = (text: string) => ({ width: 7 * text.length, height: 16 })
const LABEL_MEASURE = { perCharacter: 7, height: 16 }

/** Asks both at points of a view; what differs, and what was met. */
function comparing() {
  const [met, far]: Record<string, number>[] = [{}, {}]
  const differing: string[] = []
  function view(name: string, workspace: Workspace, viewId: string, points: number, lens?: string): void {
    const random = drawnFor(`hit ${name}`)
    const opened = openView(workspace, viewId)
    const locked = random() < 0.2
    const perspective = workspace.tags?.find(({ id }) => id === lens)
    const reader = { hidden: new Set<string>(), notesHidden: false, perspective }
    const plain = { reader, labelSize: LABELS, routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(opened), iconTitle: (icon: string) => icon, locked }
    const parts = viewPartsOf(opened, viewId, plain)
    const routes = Object.fromEntries(parts.courses.flatMap(({ line }) => {
      const [from, to] = [parts.boxes.get(line.from), parts.boxes.get(line.to)]
      const route = from && to ? routeOf(random, from, to) : undefined
      return route && random() < 0.5 ? [[line.id, route]] : []
    }))
    const { handle, pieces: near } = kept({ workspace, view: viewId, input: { labelMeasure: LABEL_MEASURE, routes, locked, ...(perspective && { perspective }) }, measure: { perEm: 0.6 } })
    if (near.length === 0) return core.pictures.free(handle)
    const cards = new Map(parts.cards.map((card) => [card.id, card.data as CardData]))
    const known: Known = { card: (id) => cards.get(id)!, connections: new Set(workspace.model.connections.map(({ id }) => id)), locked }
    // As they were given last for the zoom: far out names, labels and signs are larger.
    // What is a bar there is still what it stands for.
    const larger = ({ as }: Piece) => as !== undefined && as !== 'names'
    const drawn = (zoom: number) => (core.pictures.pieces(handle, {}, zoom).pieces as Piece[]).map((piece, at) => (larger(piece) ? piece : near[at]!))
    // Before anything was given for a step far out all is as it is near, at whatever zoom; then as
    // many points again on what is given there, with floors of their own.
    let [zoom, pieces] = [1, near]
    for (let i = 0; i < 2 * points; i++) {
      const [out, counts] = i < points ? [false, met] : [true, far]
      const count = (what: string) => (counts[what] = (counts[what] ?? 0) + 1)
      if (out && (i - points) % 4 === 0) pieces = drawn((zoom = pick(random, [0.1, 0.33, 0.5, 0.75])))
      const at = aimed(random, pieces)
      if (!out) zoom = pick(random, [0.1, 0.3, 0.5, 1, 1.7])
      const how = { zoom, finger: random() < 0.4 }
      const answer = core.pictures.hit(handle, at, how)
      const { over, ...reference } = hitOf(pieces, at, known, how)
      count('points')
      count(reference.hit ? reference.hit.of : 'nothing')
      if (reference.hit?.part) count(`${reference.hit.of}, ${reference.hit.part}`)
      const hitting = pieces.find(({ id }) => id === reference.hit?.id)
      if (reference.hit?.part && hitting?.as && !/^(names|waits)/.test(hitting.as)) count(`larger, ${reference.hit.of}, ${reference.hit.part}`)
      if (reference.hit) count(`twice: ${reference.hit.twice ?? 'nothing'}`)
      if (reference.frame !== undefined) count('in a frame')
      if (reference.hit && !reference.hit.part && ['card', 'port', 'note'].includes(reference.hit.of)) {
        const { x, y, width, height } = pieces.find(({ id }) => id === reference.hit!.id)!.rect!
        if (at.x < x || at.x > x + width || at.y < y || at.y > y + height) count('a card by what stands out of it')
      }
      if (over) count('a line under one further off')
      if (reference.hit && isLine(reference.hit as unknown as Piece) && !reference.hit.part) count(how.finger ? 'a line by a finger' : 'a line by a mouse')
      if (canonical(answer) !== canonical(reference)) differing.push(`${name}, at ${at.x} ${at.y} ${JSON.stringify(how)}${locked ? ' locked' : ''}: core ${canonical(answer)} ≠ ${canonical(reference)}`)
    }
    core.pictures.free(handle)
  }
  return { met, far, differing, view }
}

/** About half of what was met when this was written (2026-12-23); HIT_COUNTS=1 prints it. */
const CORPUS: Record<string, number> = {
  ...{ points: 64_000, nothing: 15_000, 'in a frame': 1_200, 'a line under one further off': 190, 'a line by a finger': 4_400, 'a line by a mouse': 4_500, 'a card by what stands out of it': 280 },
  ...{ card: 33_000, 'card, title': 4_400, 'card, open': 3_000, port: 800, 'port, title': 340, note: 1_200, 'note, pin': 35 },
  ...{ line: 8_500, 'line, label': 1_800, message: 1_100, 'message, label': 120, frameLine: 1_400, 'frameLine, label': 280 },
  ...{ group: 33, fragment: 7, constraint: 11, stateChange: 22 },
  ...{ 'twice: form': 8_400, 'twice: nothing': 14_000, 'twice: open': 5_500, 'twice: rename': 3_300, 'twice: write': 16_000 },
}
const BY_HAND: Record<string, number> = {
  ...{ points: 15_000, nothing: 1_800, 'in a frame': 900, 'a line under one further off': 11, 'a line by a finger': 330, 'a line by a mouse': 300, 'a card by what stands out of it': 11 },
  ...{ card: 4_000, 'card, title': 590, 'card, open': 410, 'card, link': 12, port: 50, note: 300 },
  ...{ line: 380, 'line, label': 110, message: 330, 'message, label': 40, frameLine: 130, 'frameLine, label': 60 },
  ...{ group: 110, fragment: 7, constraint: 39, stateChange: 70 },
  ...{ 'twice: form': 1_100, 'twice: nothing': 1_900, 'twice: open': 220, 'twice: rename': 430, 'twice: write': 1_900 },
}
/** The same of what is given far out, where names, labels and signs are larger. */
const FAR_CORPUS: Record<string, number> = {
  points: 61_000,
  ...{ 'a card by what stands out of it': 560, 'a line by a finger': 6_400, 'a line by a mouse': 5_800, 'a line under one further off': 260, 'in a frame': 1_200, nothing: 17_000 },
  ...{ card: 29_000, 'card, open': 4_100, 'card, title': 6_800, note: 1_000, 'note, pin': 40, port: 670, 'port, title': 460 },
  ...{ frameLine: 1_300, 'frameLine, label': 75, line: 10_000, 'line, label': 780, message: 1_100, 'message, label': 120 },
  ...{ 'larger, card, open': 4_100, 'larger, card, title': 6_800, 'larger, frameLine, label': 7, 'larger, group, title': 74, 'larger, line, label': 39, 'larger, port, title': 460 },
  ...{ constraint: 14, fragment: 11, 'fragment, operator': 11, group: 79, 'group, title': 79, stateChange: 24 },
  ...{ 'twice: form': 9_200, 'twice: nothing': 14_000, 'twice: open': 4_500, 'twice: rename': 4_900, 'twice: write': 11_000 },
}
const FAR_BY_HAND: Record<string, number> = {
  points: 10_000,
  ...{ 'a card by what stands out of it': 31, 'a line by a finger': 510, 'a line by a mouse': 470, 'a line under one further off': 37, 'in a frame': 1_100, nothing: 2_500 },
  ...{ card: 5_600, 'card, link': 11, 'card, open': 1_000, 'card, title': 1_400, note: 400, 'note, pin': 2, port: 58 },
  ...{ frameLine: 120, 'frameLine, label': 14, line: 610, 'line, label': 35, message: 330, 'message, label': 37 },
  ...{ 'larger, card, link': 11, 'larger, card, open': 1_000, 'larger, card, title': 1_400, 'larger, group, title': 96 },
  ...{ constraint: 38, fragment: 6, 'fragment, operator': 6, group: 150, 'group, title': 150, stateChange: 71 },
  ...{ 'twice: form': 1_200, 'twice: nothing': 2_800, 'twice: open': 250, 'twice: rename': 940, 'twice: write': 2_100 },
}

describe('what lies at a point of a picture (#119)', () => {
  it('is what every piece asked from the top down says, on the views of the scene corpus', async () => {
    const { met, far, differing, view } = comparing()
    for await (const { scene, workspace, view: id } of corpusViews()) if (workspace.views.some((one) => one.id === id)) view(scene, workspace, id, 12)
    if (process.env.HIT_COUNTS) for (const counts of [met, far]) console.info(JSON.stringify(Object.fromEntries(Object.entries(counts).sort())))
    expect(differing.slice(0, 5).join('\n'), `${differing.length} differ`).toBe('')
    expect(below(met, CORPUS)).toEqual([])
    expect(below(far, FAR_CORPUS)).toEqual([])
  }, 900_000)

  it('is that too where a view has all a live picture says', () => {
    const { met, far, differing, view } = comparing()
    for (const { why, workspace, view: id, perspective } of PICTURE_CASES) for (let i = 0; i < 4; i++) view(`${why} ${i}`, workspace, id, 250, perspective)
    if (process.env.HIT_COUNTS) for (const counts of [met, far]) console.info(JSON.stringify(Object.fromEntries(Object.entries(counts).sort())))
    expect(differing.slice(0, 5).join('\n'), `${differing.length} differ`).toBe('')
    expect(below(met, BY_HAND)).toEqual([])
    expect(below(far, FAR_BY_HAND)).toEqual([])
  }, 300_000)
})

describe('a press on a diagram', () => {
  const box = (id: string, more: object = {}) => ({ id, kind: 'softwareSystem', name: id, ...more })
  const connection = (id: string, from: string, to: string, more: object = {}) => ({ id, from, to, ...more })
  /** The view shown, asked at a point; let go of when it is done. */
  function shown<T>(workspace: Workspace, input: object, ask: (hit: (at: Point, how?: { zoom?: number; finger?: boolean }) => ReturnType<Core['pictures']['hit']>, piece: (id: string) => Piece) => T, view = ROOT_VIEW_ID): T {
    const { handle, pieces } = kept({ workspace, view, input: { labelMeasure: LABEL_MEASURE, ...input }, measure: { perEm: 0.6 } })
    try {
      return ask((at, how) => core.pictures.hit(handle, at, how), (id) => pieces.find((one) => one.id === id)!)
    } finally {
      core.pictures.free(handle)
    }
  }
  const middle = ({ rect }: Piece): Point => ({ x: rect!.x + rect!.width / 2, y: rect!.y + rect!.height / 2 })

  it('takes a card before the line that ends at it, the line beside it and nothing further off', () => {
    const ws = workspaceOf([box('Shop'), box('Bank')], [connection('pays', 'Shop', 'Bank', { label: 'Pays' })])
    shown(ws, {}, (hit, piece) => {
      const { rect } = piece('card:Shop')
      const edge = { x: rect!.x + rect!.width, y: rect!.y + rect!.height / 2 }
      expect(hit({ ...edge, x: edge.x - 2 }).hit).toMatchObject({ id: 'card:Shop', of: 'card', thing: 'Shop' })
      expect(hit({ ...edge, x: edge.x + 8 }).hit).toEqual({ id: 'line:pays', of: 'line', thing: 'pays', twice: 'form' })
      expect(hit({ x: edge.x + 8, y: edge.y + 9 }).hit?.thing).toBe('pays')
      expect(hit({ x: edge.x + 12, y: edge.y + 11 })).toEqual({})
      const label = piece('line:pays').items.find((item) => item.type === 'rect') as unknown as { x: number; y: number }
      expect(hit({ x: label.x + 1, y: label.y + 1 }).hit).toMatchObject({ thing: 'pays', part: 'label' })
    })
  })

  it('takes a line further off with a finger, a fingertip of the screen however far out', () => {
    const ws = workspaceOf([box('Shop'), box('Bank')], [connection('pays', 'Shop', 'Bank')])
    shown(ws, {}, (hit, piece) => {
      const { rect } = piece('card:Shop')
      const at = { x: rect!.x + rect!.width + 60, y: rect!.y + rect!.height / 2 + 35 }
      expect(hit(at, { zoom: 0.3 })).toEqual({})
      expect(hit(at, { zoom: 0.3, finger: true }).hit?.thing).toBe('pays')
      expect(hit(at, { zoom: 0.5, finger: true })).toEqual({})
    })
  })

  it('takes the nearer of two lines, whichever lies on top', () => {
    const ws = workspaceOf([box('Shop'), box('Bank')], [connection('one', 'Shop', 'Bank'), connection('two', 'Shop', 'Bank')])
    const route = (y: number) => ({ route: [{ x: 260, y }, { x: 360, y }] })
    shown(ws, { routes: { one: route(100), two: route(108) } }, (hit) => {
      for (const [y, thing] of [[95, 'one'], [101, 'one'], [103, 'one'], [105, 'two'], [112, 'two']] as const) expect(hit({ x: 320, y }).hit?.thing, `at ${y}`).toBe(thing)
    })
  })

  it('takes a frame at its name alone: elsewhere it lets the cards through, and says in which one the point is', () => {
    const ws = workspaceOf([box('Shop'), box('Bank')], [], { view: { groups: [{ id: 'all', name: 'Everything', members: ['Shop', 'Bank'] }, { id: 'one', name: 'Ours', members: ['Shop'], parent: 'all' }] } })
    shown(ws, {}, (hit, piece) => {
      expect(hit(middle(piece('card:Shop')))).toMatchObject({ hit: { thing: 'Shop' }, frame: 'one' })
      expect(hit(middle(piece('card:Bank')))).toMatchObject({ hit: { thing: 'Bank' }, frame: 'all' })
      const { rect } = piece('group:all')
      expect(hit({ x: rect!.x + 16, y: rect!.y + 14 })).toEqual({ hit: { id: 'group:all', of: 'group', thing: 'all', part: 'title', twice: 'form' }, frame: 'all' })
      expect(hit({ x: rect!.x + rect!.width - 3, y: rect!.y + rect!.height - 3 })).toEqual({ frame: 'all' })
    })
  })

  it('says of a frame pressed at its name that one, though a smaller one lies over it', () => {
    const positions = { Bank: { x: 400, y: 100 }, Shop: { x: 400, y: 260 }, Till: { x: 800, y: 260 } }
    const ws = workspaceOf([box('Shop'), box('Bank'), box('Till')], [], { view: { positions, groups: [{ id: 'wide', name: 'Wide', members: ['Shop', 'Till'] }, { id: 'small', name: 'Small', members: ['Bank'] }] } })
    shown(ws, {}, (hit, piece) => {
      const { rect } = piece('group:wide')
      const at = { x: rect!.x + 16, y: rect!.y + 13 }
      expect(piece('group:small').rect).toSatisfy((one: { y: number; height: number }) => one.y + one.height >= at.y)
      expect(hit(at)).toMatchObject({ hit: { thing: 'wide', part: 'title' }, frame: 'wide' })
      expect(hit({ ...at, x: at.x + 180 })).toEqual({ frame: 'small' })
    })
  })

  it('takes what a card has to press, its name, a link, and says what a second press there is for', () => {
    const ws = workspaceOf([box('Shop', { description: '[the site](https://shop.example)' }), box('Note', { kind: 'box', shape: 'stickyNote' }), { ...box('Web'), kind: 'container', parent: 'Shop' }], [], { view: { attached: { Note: 'Shop' } } })
    const asked = (input: object) =>
      shown(ws, input, (hit, piece) => {
        const { rect } = piece('card:Shop')
        const at = (x: number, y: number) => hit({ x: rect!.x + x, y: rect!.y + y }).hit
        const title = piece('card:Shop').items.flatMap((item) => (item.type === 'group' ? item.items : [])).find((item) => 'part' in item && item.part === 'title') as unknown as Point
        const note = piece('card:Note').rect!
        return {
          open: at(12, 12),
          name: hit(title).hit,
          besideName: hit({ x: rect!.x + 4, y: title.y }).hit,
          text: at(6, rect!.height - 6),
          link: hit({ x: title.x, y: title.y + 20 }).hit,
          pin: hit({ x: note.x + note.width / 2, y: note.y - 8 }).hit,
          paper: hit(middle(piece('card:Note'))).hit,
        }
      })
    expect(asked({})).toMatchObject({
      open: { thing: 'Shop', part: 'open' },
      name: { part: 'title', twice: 'open' },
      besideName: { part: 'title' },
      text: { thing: 'Shop', twice: 'open' },
      link: { part: 'link', href: 'https://shop.example' },
      pin: { thing: 'Note', part: 'pin' },
      paper: { of: 'note', twice: 'write' },
    })
    expect(asked({}).text).not.toHaveProperty('part')
    expect(asked({}).link).not.toHaveProperty('twice')
    expect(asked({}).open).not.toHaveProperty('twice')
    expect(asked({}).pin).not.toHaveProperty('twice')
    // Locked, a box opens still, and nothing is written.
    expect(asked({ locked: true }).name).toMatchObject({ twice: 'open' })
    expect(asked({ locked: true }).paper).not.toHaveProperty('twice')
  })

  it('takes no link of a text where the card has no room for it any more', () => {
    const description = Array.from({ length: 12 }, () => '- [the site](https://shop.example)').join('\n')
    for (let height = 100; height < 130; height += 3)
      shown(workspaceOf([box('Shop', { description })], [], { view: { sizes: { Shop: { width: 220, height } } } }), {}, (hit, piece) => {
        const { rect, items } = piece('card:Shop')
        const text = items.flatMap((item) => (item.type === 'group' ? item.items : [])).find((item) => item.type === 'group' && item.part === 'text')
        if (text?.type !== 'group' || !text.at || !text.clip) throw new Error('all of the text has room')
        const cut = text.at.y + text.clip.y + text.clip.height
        const at = (y: number) => ({ x: text.at!.x + 40, y })
        expect(hit(at(text.at.y + 8)).hit).toMatchObject({ part: 'link' })
        expect(rect!.y + rect!.height - cut).toBeGreaterThan(4)
        for (let y = cut + 0.5; y < rect!.y + rect!.height; y += 0.5) expect(hit(at(y)).hit, `at ${y} of ${height}`).toEqual({ id: 'card:Shop', of: 'card', thing: 'Shop', twice: 'write' })
      })
  })

  it('takes a name, a label and what opens a card as large as they were given last for that step of the zoom', () => {
    const [positions, size] = [{ Shop: { x: 0, y: 0 }, Bank: { x: 700, y: 0 } }, { width: 220, height: 120 }]
    const ws = workspaceOf([box('Shop'), box('Bank'), { ...box('Web'), kind: 'container', parent: 'Shop' }], [connection('pays', 'Shop', 'Bank', { label: 'Pays' })], { view: { positions, sizes: { Shop: size, Bank: size } } })
    const { handle } = kept({ workspace: ws, view: ROOT_VIEW_ID, measure: { perEm: 0.6 } })
    const badge = { x: 40, y: 124 }
    const under = (zoom: number) => core.pictures.hit(handle, badge, { zoom }).hit
    expect(under(0.4)).toBeUndefined()
    const pieces = new Map((core.pictures.pieces(handle, {}, 0.4).pieces as Piece[]).map((piece) => [piece.id, piece]))
    expect(under(0.4)).toMatchObject({ thing: 'Shop', part: 'open' })
    // Of another step of the zoom nothing was given.
    expect(under(0.8)).toBeUndefined()
    const label = pieces.get('line:pays')!.items.find((item) => item.type === 'rect')
    if (label?.type !== 'rect') throw new Error('no label')
    expect(label.height).toBeGreaterThan(40)
    const corner = { x: label.x + 1, y: label.y + 1 }
    expect(core.pictures.hit(handle, corner, { zoom: 0.4 }).hit).toMatchObject({ thing: 'pays', part: 'label' })
    expect(core.pictures.hit(handle, corner, { zoom: 1 }).hit?.part).toBeUndefined()
    core.pictures.free(handle)
  })

  it('says the form is what a second press on a card is for whose text a notation has its place for', () => {
    const inForm = [{ shape: 'table' }, { uml: { metaclass: 'Class' } }, { uml: { metaclass: 'InstanceSpecification' } }, { uml: { metaclass: 'DecisionNode' } }, { sysml: { metaclass: 'PartUsage' } }, { sysml: { metaclass: 'ForkNode' } }]
    const written = [{}, { uml: { metaclass: 'CallBehaviorAction' } }, { sysml: { metaclass: 'ForkNode' }, shape: 'cylinder' }]
    for (const [twice, list] of [['form', inForm], ['write', written]] as const)
      for (const data of list) shown(workspaceOf([box('It', data)]), {}, (hit, piece) => expect(hit({ x: piece('card:It').rect!.x + 2, y: middle(piece('card:It')).y + 50 }).hit, JSON.stringify(data)).toMatchObject({ thing: 'It', twice }))
  })

  it('finds things where they are now, and says so where there is no such picture', () => {
    const { handle } = kept({ workspace: workspaceOf([box('Shop')]), view: ROOT_VIEW_ID })
    expect(core.pictures.hit(handle, { x: 60, y: 60 }).hit?.thing).toBe('Shop')
    kept({ handle, workspace: workspaceOf([box('Shop')], [], { view: { positions: { Shop: { x: 900, y: 40 } } } }) })
    expect(core.pictures.hit(handle, { x: 60, y: 60 })).toEqual({})
    expect(core.pictures.hit(handle, { x: 920, y: 60 }).hit?.thing).toBe('Shop')
    core.pictures.free(handle)
    expect(() => core.pictures.hit(handle, { x: 0, y: 0 })).toThrow(/no picture/)
  })
})

it('two taps are one double tap where the page takes them for one', () => {
  const random = seeded(119)
  let both = 0
  for (let i = 0; i < 5_000; i++) {
    const tap = (at: number, click: number): Tap => ({ at, x: about(random, 100, 14), y: about(random, 100, 14), click, ...(random() < 0.5 && { answered: at + random() * 700 }) })
    const before = random() < 0.05 ? undefined : tap(1000, 4)
    const now = tap(1000 + random() * 900, random() < 0.8 ? 5 : 6)
    const said = isDoubleTap(before, now)
    if (said) both++
    expect(core.canvas.isDoubleTap(before, now), JSON.stringify([before, now])).toBe(said)
  }
  expect(both).toBeGreaterThan(500)
})
