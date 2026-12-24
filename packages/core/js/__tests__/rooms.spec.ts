// The room a piece takes of a kept picture at any zoom (#105, #119, src/display/far_rooms.rs), said to who
// asks for it: far out names and labels are drawn larger and reach out of a piece's box, a frame's name
// over the frame, a card's chip past its edge. What is painted is asked for here step by step, as a
// painter has it, and the room is the box round all of that, no more and no less, after any change.
import { createReadStream, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, startHistory } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { changed, reaches } from '../../../../apps/web/src/scene/changes'
import type { Changes } from '../../../../apps/web/src/scene/changes'
import type { Box, Piece } from '../../../../apps/web/src/scene/picture'
import { laidField } from '../../../../apps/web/src/scene/__tests__/labelField'
import { PICTURE_CASES, workspaceOf } from '../../../../apps/web/src/scene/__tests__/pictureCases'
import { loadCore } from '../index'
import type { Core, PictureChanged, PictureKeep } from '../index'
import { among, drawnFor } from './byName'
import { sceneName } from './corpus'

const SCENES = fileURLToPath(new URL('../../corpus/scenes', import.meta.url))

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** Keeps a picture and asks for the rooms; what the core refuses is a failure. */
function keep(request: PictureKeep, rooms = true): PictureChanged {
  const answer = core.pictures.keep({ ...request, ...(rooms && { rooms }) }, (runs) => runs.map(([, run]) => 7 * run.length))
  if (!('handle' in answer)) throw new Error(`not kept: ${JSON.stringify(answer).slice(0, 300)}`)
  return answer
}
const measure = (runs: readonly (readonly string[])[]) => runs.map(([, run]) => 7 * run!.length)
const piecesAt = (handle: number, zoom: number, which = {}) => core.pictures.pieces(handle, which, zoom, measure) as { holds: { from: number }; pieces: Piece[]; more?: boolean }

/** Edges, not sizes, so that what is compared is not rounded twice. */
type Edges = [left: number, top: number, right: number, bottom: number]
const edgesOf = ({ x, y, width, height }: Box): Edges => [x, y, x + width, y + height]
const around = (a: Edges, b: Edges): Edges => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
const alike = (a: Edges, b: Edges) => a.every((edge, i) => Math.abs(edge - b[i]!) < 1e-6)

/** What every piece paints at all zooms, near and at each way the picture is drawn further out, once every label has its place; and at how many. */
function painted(handle: number): { rooms: Map<string, Edges>; ways: number } {
  const rooms = new Map<string, Edges>()
  let ways = 0
  for (let zoom = 1; ; ways++) {
    let { more = false } = piecesAt(handle, zoom)
    while (more) ({ more } = core.pictures.rest(handle, measure))
    const { holds, pieces } = piecesAt(handle, zoom)
    for (const { id, box } of pieces) rooms.set(id, around(rooms.get(id) ?? edgesOf(box), edgesOf(box)))
    if (holds.from === 0) return { rooms, ways }
    zoom = holds.from * (1 - 1e-9)
  }
}

/** What a client knows of the pieces by what it was told of them alone. */
interface Told {
  handle: number
  pieces: readonly Piece[]
  rooms: ReadonlyMap<string, { box: Box; room?: Box }>
}
const met: Record<string, number> = {}
const count = (what: string, more = 1) => (met[what] = (met[what] ?? 0) + more)

/** The picture kept once more: what the client has been told by now is what is painted. */
function step(before: Told | undefined, request: PictureKeep, where: string): Told {
  const answer = keep(request)
  const { handle, gone, put } = answer
  const now = new Map(piecesAt(handle, 1, { ids: put.map(({ id }) => id) }).pieces.map((piece) => [piece.id, piece]))
  const pieces = changed(before?.pieces ?? [], answer as unknown as Changes, now)
  const rooms = new Map(before?.rooms)
  for (const { id } of gone) rooms.delete(id)
  for (const { id, box, room } of put) rooms.set(id, { box, ...(room && { room }) })
  expect(pieces.map(({ id }) => id), `${where}: the order`).toEqual(piecesAt(handle, 1).pieces.map(({ id }) => id))
  const all = painted(handle)
  expect(all.ways).toBeGreaterThanOrEqual(12)
  const wrong = pieces.flatMap(({ id, of, box: near }) => {
    const [is, { box, room }] = [all.rooms.get(id)!, rooms.get(id)!]
    expect(box, `${where}: ${id}, near`).toEqual(near)
    if (room) count(`${of} larger`)
    else count('as near')
    if (room ? alike(is, edgesOf(room)) && !alike(is, edgesOf(box)) : alike(is, edgesOf(box))) return []
    return [`${id}: painted in ${is}, told ${edgesOf(room ?? box)}${room ? '' : ', as near'}`]
  })
  expect(wrong.slice(0, 5), `${where}: ${wrong.length} of ${pieces.length}`).toEqual([])
  count('steps')
  if (before) count('told again', put.filter(({ id, box, was }) => was && before.rooms.has(id) && JSON.stringify(box) === JSON.stringify(was)).length)
  return { handle, pieces, rooms }
}
function enough(floors: Record<string, number>): void {
  if (process.env.ROOM_COUNTS) console.info(JSON.stringify(met))
  expect(Object.entries(floors).filter(([what, floor]) => (met[what] ?? 0) < floor), `met too seldom, of ${JSON.stringify(met)}`).toEqual([])
  for (const what of Object.keys(met)) delete met[what]
}

/** The same with some cards of a view elsewhere, and one called otherwise. */
function moved(workspace: Workspace, view: string, random: () => number): Workspace {
  const next = structuredClone(workspace)
  for (const at of Object.values(next.views.find(({ id }) => id === view)?.positions ?? {})) if (random() < 0.15) Object.assign(at, { x: at.x + Math.round(random() * 400 - 200), y: at.y + Math.round(random() * 300 - 150) })
  const one = next.model.objects[Math.floor(random() * next.model.objects.length)]
  if (one && random() < 0.5) one.name = ['A', 'Another one', 'Donaudampfschifffahrtsgesellschaft', 'The shop that sells all there is to everybody'][Math.floor(random() * 4)]!
  return next
}

describe('the room of a piece of a kept picture at any zoom (#105)', () => {
  it('is all it paints at each step far out, and no more, for all a view may have, after cards are moved and renamed', () => {
    for (const { why, workspace, view } of PICTURE_CASES)
      for (const how of [{ measure: { perEm: 0.6 } }, { measure: 'core' as const }]) {
        const random = drawnFor(`rooms ${why} ${JSON.stringify(how)}`)
        let now = step(undefined, { workspace, view, ...how }, why)
        let of = workspace
        for (let i = 0; i < 4; i++) {
          of = moved(of, view, random)
          now = step(now, { handle: now.handle, workspace: of }, `${why}, ${i}`)
        }
        core.pictures.free(now.handle)
      }
    enough({ steps: 120, 'card larger': 430, 'port larger': 55, 'group larger': 30, 'line larger': 25, 'frameLine larger': 2, 'as near': 600, 'told again': 70 })
  }, 300_000)

  it('is that where every line has a label, which finds another place as cards and lines come and go', () => {
    for (let seed = 0; seed < 10; seed++) {
      const { workspace, routes } = seed < 9 ? laidField(seed, 5, 4, { groups: seed % 2 === 0 }) : laidField(seed, 12, 12, { groups: true })
      const random = drawnFor(`rooms of field ${seed}`)
      const laid = Object.fromEntries([...routes].map(([id, route]) => [id, { route }]))
      let now = step(undefined, { workspace, view: ROOT_VIEW_ID, measure: { perEm: 0.6 }, input: { labelMeasure: { perCharacter: 7, height: 16 }, routes: laid } }, `field ${seed}`)
      const cards = workspace.model.objects.map(({ id }) => id)
      for (let i = 0; i < 4; i++) now = step(now, { handle: now.handle, input: { hidden: cards.filter(() => random() < 0.1) } }, `field ${seed}, ${i}`)
      core.pictures.free(now.handle)
    }
    enough({ steps: 25, 'card larger': 740, 'line larger': 1_100, 'group larger': 17, 'told again': 39 })
  }, 300_000)

  it('is that for the views of the scene corpus', async () => {
    for (const file of readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort())
      for await (const line of createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })) {
        if (line === '' || !among(`rooms ${sceneName(line)}`, 0.01)) continue
        const { workspace, view } = JSON.parse(line) as { workspace: Workspace; view: string }
        if (!workspace.views.some((one) => one.id === view)) continue
        const { handle } = step(undefined, { workspace, view, measure: { perEm: 0.6 } }, `${file} ${view}`)
        core.pictures.free(handle)
      }
    enough({ steps: 140, 'card larger': 1_900, 'as near': 4_500 })
  }, 300_000)

  it('is said to who asks for it alone, and of all there is where it was not said before', () => {
    const { workspace } = laidField(1, 3, 2, { groups: true })
    const { base, log, cursor, comments } = startHistory(workspace)
    const session = core.sessions.open({ history: { base, log, cursor, comments } } as never) as number
    const first = keep({ session }, false)
    expect(first.put.filter((one) => 'room' in one)).toEqual([])
    const told = keep({ handle: first.handle })
    // Nothing is another one, but of these it was not said.
    expect(told.put.length).toBeGreaterThan(0)
    expect(told.put.every(({ box, was, room }) => room !== undefined && JSON.stringify(box) === JSON.stringify(was))).toBe(true)
    expect(keep({ handle: first.handle }).put).toEqual([])
    expect(keep({ handle: first.handle }, false).put).toEqual([])
    core.pictures.free(first.handle)
    core.sessions.free(session)
  })

  it('waits for a width that only a name far out needs, and the picture is as it was until then', () => {
    core.text.forget()
    const { workspace } = laidField(1, 2, 1)
    workspace.model.objects[0]!.name = '発送'.repeat(20)
    const { handle } = keep({ workspace, view: ROOT_VIEW_ID, measure: 'core' }, false)
    const asks = core.pictures.keep({ handle, rooms: true })
    expect(asks).toHaveProperty('needs')
    expect(keep({ handle }).put.find(({ id }) => id === `card:${workspace.model.objects[0]!.id}`)).toHaveProperty('room')
    core.pictures.free(handle)
    core.text.forget()
  })
})

describe('the pieces of a part of a kept picture far out (#119)', () => {
  it('are all that paint in it, those too whose box near lies further out: a port by its long name, a low card by its badge', () => {
    const word = 'Donaudampfschifffahrtsgesellschaft'
    const members = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ name }))
    const workspace = workspaceOf(
      [
        { id: 'port', kind: 'box', name: word, uml: { metaclass: 'Port' } },
        { id: 'wraps', kind: 'box', name: `${word} ${word} of all of them`, uml: { metaclass: 'Port' } },
        { id: 'low', kind: 'box', name: word, uml: { metaclass: 'Class', stereotypes: ['one', 'two'], attributes: members } },
        ...[1, 2, 3].map((i) => ({ id: `in ${i}`, kind: 'box', name: `Part ${i}`, parent: 'low' })),
      ],
      [],
      { view: { sizes: Object.fromEntries(['port', 'wraps', 'low'].map((id) => [id, { width: 130, height: 40 }])) } },
    )
    const { handle, put } = keep({ workspace, view: ROOT_VIEW_ID, measure: { perEm: 0.6 } })
    let further = 0
    for (let zoom = 1; zoom > 0; ) {
      const { holds, pieces } = piecesAt(handle, zoom)
      for (const { id, box: { x, y, width, height } } of pieces) {
        const near = put.find((one) => one.id === id)!.box
        for (const area of [{ x: x - 99, y, width: 100, height }, { x: x + width - 1, y, width: 100, height }, { x, y: y - 99, width, height: 100 }, { x, y: y + height - 1, width, height: 100 }]) {
          expect(piecesAt(handle, zoom, { area }).pieces, `beside ${id} at ${zoom}`).toEqual(pieces.filter((piece) => reaches(piece, area)))
          if (!reaches({ box: near }, area)) further++
        }
      }
      zoom = holds.from * (1 - 1e-9)
    }
    expect(further).toBeGreaterThan(50)
    core.pictures.free(handle)
  })
})
