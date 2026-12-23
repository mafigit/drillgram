// Pictures the core keeps for a live canvas (#119, src/display/kept.rs) against the reference:
// whatever changes, the workspace, the reader's lens, a route, the icons, a lock, the view, the
// picture painted before with what the core says became of it is the one the reference makes anew,
// what it says is what `changesOf` (apps/web scene/changes.ts) says, and the pieces of a part of the
// view at a zoom are the reference's. The corpus' scenes come in the order they were made in, each
// the next state of a workspace: a run of them is what somebody does. Each run draws from a stream of
// its own, seeded by its first case.
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, decisionCounts, emptyWorkspace, openView, startHistory } from '@drillgram/model'
import type { TagGroup, Workspace, WorkspaceEvent } from '@drillgram/model'
import { sceneOfParts, viewPartsOf } from '../../../../apps/web/src/scene/scene'
import type { SceneInput } from '../../../../apps/web/src/scene/scene'
import { liveViewOf } from '../../../../apps/web/src/scene/picture'
import type { Box, LiveView, Picture, Piece } from '../../../../apps/web/src/scene/picture'
import { changed, changesOf, piecesIn } from '../../../../apps/web/src/scene/changes'
import type { Changes } from '../../../../apps/web/src/scene/changes'
import { farAt, holdsAt, levelAt, pieceAt } from '../../../../apps/web/src/scene/levels'
import { CORPUS_MEASURE } from '../../../../apps/web/src/scene/__tests__/corpusMeasure'
import { laidField } from '../../../../apps/web/src/scene/__tests__/labelField'
import { PICTURE_CASES, itemsIn, workspaceOf } from '../../../../apps/web/src/scene/__tests__/pictureCases'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core, PictureChanged, PictureKeep, PictureLit, PictureLook, PictureSight } from '../index'
import { among, drawnFor } from './byName'
import { sceneName } from './corpus'
import { iconsNamed, routeOf } from './pictureInput'
import type { RouteGiven } from './pictureInput'

const SCENES = fileURLToPath(new URL('../../corpus/scenes', import.meta.url))
const MEASURE = { perEm: 0.6 }
const LABEL_MEASURE = { perCharacter: 7, height: 16 }

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})
beforeEach(() => expect(core.pictures.kept(), 'every picture kept was freed').toBe(0))

const plainJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const same = (a: Piece, b: Piece) => canonical(a) === canonical(b)

/** Keeps a picture; what the core refuses is a failure. */
function keep(request: PictureKeep, measure?: Parameters<Core['pictures']['keep']>[1]): PictureChanged {
  const answer = core.pictures.keep(request, measure)
  if (!('handle' in answer)) throw new Error(`not kept: ${JSON.stringify(answer).slice(0, 300)}`)
  return answer
}
const piecesOf = (handle: number, which?: Parameters<Core['pictures']['pieces']>[1], zoom?: number) => core.pictures.pieces(handle, which, zoom) as { level: string; pieces: Piece[] }
const putOf = (handle: number, { put }: PictureChanged) => new Map(piecesOf(handle, { ids: put.map((one) => one.id) }).pieces.map((piece) => [piece.id, piece]))
const ids = (list: { id: string }[]) => list.map((one) => one.id)

/** How a reader sees a view, as the reference takes it. */
interface Seen {
  workspace: Workspace
  view: string
  hidden: string[]
  notesHidden: boolean
  perspective?: TagGroup
  routes: Record<string, RouteGiven>
  frameRoutes: Record<string, RouteGiven>
  icons: string[]
  iconTitles: Record<string, string>
  iconRatios: Record<string, number>
  locked: boolean
}
const plainly = (workspace: Workspace, view: string): Seen => ({ workspace, view, hidden: [], notesHidden: false, routes: {}, frameRoutes: {}, icons: [], iconTitles: {}, iconRatios: {}, locked: false })
const inputOf = (opened: Workspace, seen: Seen): SceneInput => ({
  reader: { hidden: new Set(seen.hidden), notesHidden: seen.notesHidden, perspective: seen.perspective },
  labelSize: (text) => ({ width: 7 * text.length, height: 16 }),
  routes: new Map(Object.entries(seen.routes)),
  frameRoutes: new Map(Object.entries(seen.frameRoutes)),
  decisions: decisionCounts(opened),
  iconTitle: (name) => (Object.hasOwn(seen.iconTitles, name) ? seen.iconTitles[name]! : name),
  iconRatio: (name) => seen.iconRatios[name],
  locked: seen.locked,
})
function referenceOf(seen: Seen): { picture: Picture; live: LiveView } {
  const opened = openView(seen.workspace, seen.view)
  const live = liveViewOf(opened, seen.view, inputOf(opened, seen), { measure: CORPUS_MEASURE, icons: new Set(seen.icons) })
  const { title, credits, arrowheads, pieces } = live
  return { live, picture: plainJson({ title, credits, arrowheads, pieces }) }
}

/** What a reader has far out besides the zoom: what the canvas has put in sight, and lines that are lit. */
interface Out {
  sight?: PictureSight
  lit: PictureLit
}

/** A kept picture, and the same painted by its changes alone. */
interface Kept {
  handle: number
  seen: Seen
  reference: Picture
  painted: readonly Piece[]
  out: Out
}

/** Pictures walked from step to step, with what was met on the way and where the core said something else than the reference. */
function walking() {
  const met: Record<string, number> = {}
  const count = (what: string, more = 1) => (met[what] = (met[what] ?? 0) + more)
  const differing: string[] = []

  /** Another look at the view, and what of it the core is told. */
  function lookAgain(seen: Seen, random: () => number): { seen: Seen; told: PictureLook } {
    const opened = openView(seen.workspace, seen.view)
    const parts = viewPartsOf(opened, seen.view, inputOf(opened, seen))
    const next = { ...seen }
    const input: NonNullable<PictureLook['input']> = {}
    const told: PictureLook = { input }
    const of = Math.floor(random() * 9)
    if (of === 0) input.hidden = next.hidden = seen.workspace.model.objects.map((object) => object.id).filter(() => random() < 0.2)
    if (of === 1) input.notesHidden = next.notesHidden = !seen.notesHidden
    if (of === 2) {
      next.perspective = seen.perspective ? undefined : seen.workspace.tags?.[Math.floor(random() * seen.workspace.tags.length)]
      input.perspective = next.perspective ?? null
      if (next.perspective) count('perspectives')
    }
    if (of === 3) input.locked = next.locked = !seen.locked
    if (of === 4) {
      const named = [...iconsNamed(sceneOfParts(opened, seen.view, inputOf(opened, seen), parts))]
      told.icons = next.icons = named.filter(() => random() < 0.7)
      input.iconTitles = next.iconTitles = Object.fromEntries(named.map((name) => [name, `${random() < 0.5 ? 'Icon' : 'Picture'} ${name}`]))
      if (random() < 0.5) input.iconRatios = next.iconRatios = Object.fromEntries(named.filter(() => random() < 0.8).map((name) => [name, 0.4 + 3 * random()]))
      if (named.length > 0) count('icons')
    }
    if (of >= 5) {
      const found: [string, RouteGiven | undefined][] = parts.courses.map(({ line }) => {
        const [from, to] = [parts.boxes.get(line.from), parts.boxes.get(line.to)]
        return [line.id, from && to ? routeOf(random, from, to) : undefined]
      })
      if (of === 5) {
        input.routes = next.routes = Object.fromEntries(found.flatMap(([id, route]) => (route ? [[id, route]] : [])))
        input.frameRoutes = next.frameRoutes = Object.fromEntries(
          parts.frameLines.flatMap((line) => {
            const card = parts.boxes.get(line.other)
            const route = parts.frame && card && (line.inwards ? routeOf(random, card, parts.frame) : routeOf(random, parts.frame, card))
            return route ? [[line.key, route]] : []
          }),
        )
        count('routed', Object.keys(next.routes).length + Object.keys(next.frameRoutes).length)
      } else {
        const some = found.filter(() => random() < 0.4)
        input.rerouted = Object.fromEntries(some.map(([id, route]) => [id, route ?? null]))
        const others = Object.entries(seen.routes).filter(([id]) => !Object.hasOwn(input.rerouted!, id))
        next.routes = Object.fromEntries([...others, ...some.flatMap(([id, route]) => (route ? [[id, route] as const] : []))])
        count('rerouted', some.length)
      }
    }
    return { seen: next, told }
  }

  /** The picture far out, at two zooms after each other, as a reader goes in and out, points at lines and brings a card into sight. */
  function farOut(handle: number, live: LiveView, area: Box, out: Out, random: () => number): string | undefined {
    for (let i = 0; i < 2; i++) {
      const zoom = 0.1 + 0.85 * random()
      const where = `${i ? 'then ' : ''}at ${zoom}`
      const put = random() < 0.4
      if (put) {
        const panels = [{ x: area.x, y: area.y, width: area.width / 3, height: 60 / zoom }]
        out.sight = { zoom: random() < 0.7 ? zoom : 0.5, part: { ...area, y: area.y + 20 }, panels }
        count('sights')
      }
      const tile = piecesOf(handle, { area, ...(put && { sight: out.sight }) }, zoom)
      let theirs: { pieces: Piece[]; more?: boolean } = { pieces: piecesIn(live, area).map((piece) => pieceAt(piece, levelAt(zoom))) }
      if (farAt(zoom)) {
        live.goTo(zoom, out.sight, out.lit)
        const { more } = live.place(200)
        theirs = { pieces: live.within(area), ...(more && { more }) }
      }
      const other = firstDifference(tile, plainJson({ level: levelAt(zoom), holds: holdsAt(zoom), ...theirs }))
      if (other) return `${where}: ${other}`
      count(levelAt(zoom))
      count('in tiles', tile.pieces.length)
      for (const { as = 'near', of } of tile.pieces) count(`${of} ${/^[\d]+( names)?$/.test(as) ? 'larger' : /^(near|names|waits)$/.test(as) ? as : /^waits/.test(as) ? 'waits' : 'placed'}`)
      const lines = live.pieces.filter(({ of }) => of === 'line' || of === 'frameLine' || of === 'message').map(({ id }) => id)
      const some = () => lines.filter(() => random() < 0.3)
      if (random() < 0.5) {
        out.lit = { lines: some(), pointed: random() < 0.5 ? some().slice(0, 2) : [] }
        const [lit, reference] = [core.pictures.light(handle, out.lit, zoom), farAt(zoom) ? live.light(out.lit, zoom) : []]
        const unlike = firstDifference(lit, plainJson(reference))
        if (unlike) return `${where}, lit ${JSON.stringify(out.lit)}: ${unlike}`
        count('lit', reference.length)
      }
      if (random() < 0.3) {
        const reference = live.place(200)
        const unlike = firstDifference(core.pictures.rest(handle), plainJson(reference))
        count('placed later', reference.pieces.length)
        if (unlike) return `${where}, the rest: ${unlike}`
      }
    }
    return undefined
  }

  /** One step of a picture: the core keeps it, and all it says is held against the reference. */
  function step(before: Kept | undefined, seen: Seen, told: PictureLook & { workspace?: Workspace }, random: () => number, where: string): Kept | undefined {
    const { picture: reference, live } = referenceOf(seen)
    const first = { workspace: seen.workspace, view: seen.view, input: { labelMeasure: LABEL_MEASURE }, measure: MEASURE }
    const answer = before ? keep({ handle: before.handle, ...told }) : keep(first)
    const { handle } = answer
    const theirs: Changes = plainJson(changesOf(before?.reference.pieces ?? [], reference.pieces, same))
    const painted = changed(before?.painted ?? [], answer as unknown as Changes, putOf(handle, answer))
    const { width, height } = { width: 200 + random() * 1200, height: 200 + random() * 900 }
    const area = { x: random() * 1500 - 300, y: random() * 1200 - 300, width, height }
    const out: Out = { lit: { lines: [], pointed: [] }, ...before?.out }
    const far = random() < 0.9 ? farOut(handle, live, area, out, random) : undefined
    const zoom = 1 + random()
    const tile = piecesOf(handle, { area }, zoom)
    const level = levelAt(zoom)
    const found =
      firstDifference({ gone: answer.gone, put: answer.put }, theirs) ??
      firstDifference(painted, reference.pieces) ??
      firstDifference([answer.title, answer.credits, answer.arrowheads], [reference.title, reference.credits, reference.arrowheads]) ??
      firstDifference(tile, plainJson({ level, holds: holdsAt(zoom), pieces: piecesIn(reference, area).map((piece) => pieceAt(piece, level)) })) ??
      far
    count('steps')
    count('in tiles', tile.pieces.length)
    if (before) {
      count('gone', answer.gone.length)
      count('put', answer.put.length)
      count('left alone', reference.pieces.length - answer.put.length)
      if (answer.put.length === 0 && answer.gone.length === 0) count('nothing')
    }
    if (found === undefined) return { handle, seen, reference, painted, out }
    differing.push(`${where}: ${found}`)
    core.pictures.free(handle)
    return undefined
  }

  /** Nothing differed, and enough of each was met: about half of what ran when this was written. */
  function held(floors: Record<string, number>): void {
    if (process.env.KEPT_COUNTS) console.info(JSON.stringify(Object.fromEntries(Object.entries(met).sort())))
    expect(differing.slice(0, 5).join('\n'), `${differing.length} steps that differ (core ≠ reference), of ${JSON.stringify(met)}`).toBe('')
    const few = Object.entries(floors).filter(([what, floor]) => (met[what] ?? 0) < floor)
    expect(few, `met too seldom, of ${JSON.stringify(met)}`).toEqual([])
  }
  return { count, step, lookAgain, held }
}

describe('a picture kept by the core (#119)', () => {
  it('is, painted before and changed as it says, the one made anew, whatever changes', async () => {
    expect(existsSync(SCENES), 'the scene corpus is recorded: pnpm scene:record in apps/web').toBe(true)
    const { count, step, lookAgain, held } = walking()
    for (const file of readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()) {
      let at = 0
      let taken = false
      let random = drawnFor(`pictures ${file}`)
      let kept = new Map<string, Kept>()
      const done = () => {
        for (const { handle } of kept.values()) core.pictures.free(handle)
        kept = new Map()
      }
      for await (const line of createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })) {
        if (line === '') continue
        at++
        // A run of eight or so, which ends where a case says so by its name: one more in the corpus
        // changes the run it is in and leaves the others where they are.
        const name = sceneName(line)
        if (among(`first ${name}`, 1 / 8)) {
          done()
          random = drawnFor(`pictures ${name}`)
          taken = random() < 0.12
        }
        if (!taken) continue
        const { workspace, view } = JSON.parse(line) as { workspace: Workspace; view: string }
        if (!workspace.views.some((one) => one.id === view)) continue
        // Its own picture, seldom that of another view, which shows this one from now on.
        const other = !kept.has(view) && random() < 0.3 ? [...kept][0] : undefined
        if (other) {
          kept.delete(other[0])
          count('views changed')
        }
        const before = kept.get(view) ?? other?.[1]
        const seen: Seen = before ? { ...before.seen, workspace, view } : plainly(workspace, view)
        let now = step(before, seen, { workspace, ...(other && { view }) }, random, `${file} ${at} ${view}`)
        // Then its reader does something.
        for (let i = 0; now && i < 2; i++) {
          const next = lookAgain(now.seen, random)
          now = step(now, next.seen, next.told, random, `${file} ${at} ${view}, ${JSON.stringify(next.told).slice(0, 200)}`)
        }
        if (now) kept.set(view, now)
        else kept.delete(view)
      }
      done()
    }
    held({ steps: 4_500, put: 20_000, gone: 4_000, 'left alone': 200_000, nothing: 2_500, routed: 120, rerouted: 200, 'views changed': 200, 'in tiles': 6_000, full: 5_400, names: 2_900, sights: 3_300, lit: 290, 'card larger': 10_000, 'port larger': 95, 'frame placed': 350, 'frame waits': 290, 'group placed': 45, 'line placed': 95, 'line waits': 250, 'frameLine placed': 7, 'frameLine waits': 23 })
  }, 900_000)

  it('is that too where a view has all a live picture says: tags, icons, routes, diagrams of messages and time', () => {
    const { step, lookAgain, held } = walking()
    for (const { why, workspace, view } of PICTURE_CASES) {
      const random = drawnFor(why)
      let now = step(undefined, plainly(workspace, view), {}, random, why)
      for (let i = 0; now && i < 300; i++) {
        const next = lookAgain(now.seen, random)
        now = step(now, next.seen, next.told, random, `${why}, ${JSON.stringify(next.told).slice(0, 200)}`)
      }
      if (now) core.pictures.free(now.handle)
    }
    held({ steps: 1_900, put: 1_200, 'left alone': 10_000, routed: 30, rerouted: 60, icons: 110, perspectives: 10, sights: 2_100, lit: 110, 'card larger': 6_000, 'port larger': 150, 'frame placed': 25, 'frame waits': 24, 'group placed': 330, 'line placed': 16, 'line waits': 89, 'frameLine placed': 2, 'frameLine waits': 9 })
  }, 120_000)

  it('is that far out where every line has a label and most have the room for it, and where not all are placed at once', () => {
    const { step, count, held } = walking()
    const fields = [...Array.from({ length: 24 }, (_, seed) => laidField(seed, 5, 4, { groups: seed % 2 === 0 })), laidField(24, 14, 12, { groups: true })]
    for (const [seed, { workspace, routes }] of fields.entries()) {
      const why = `field ${seed}`
      const random = drawnFor(why)
      // One in nine runs a little aslant: its label has no side to stand at.
      const laid = Object.fromEntries([...routes].map(([id, [from, to]], i) => [id, { route: [from!, i % 9 > 0 ? to! : from!.x === to!.x ? { x: to!.x + 9, y: to!.y } : { x: to!.x, y: to!.y + 9 }] }]))
      const plain = plainly(workspace, ROOT_VIEW_ID)
      let now = step(step(undefined, plain, {}, random, why), { ...plain, routes: laid }, { input: { routes: laid } }, random, why)
      for (let i = 0; now && i < 30; i++) {
        now = step(now, now.seen, {}, random, `${why}, ${i}`)
        count('looks')
      }
      if (now) core.pictures.free(now.handle)
    }
    held({ looks: 750, 'in tiles': 12_000, sights: 280, lit: 2_700, 'placed later': 300, 'card larger': 2_500, 'group placed': 330, 'line placed': 1_700, 'line waits': 1_700 })
  }, 120_000)
})

const added = (...names: string[]): Workspace => names.reduce<Workspace>((ws, name) => applyEvent(ws, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name }), emptyWorkspace())

describe('what a kept picture is of', () => {
  const ws = added('Shop', 'Customer', 'Bank')
  const [shop, customer] = ids(ws.model.objects)
  const renamed: WorkspaceEvent = { type: 'objectRenamed', object: shop!, name: 'Store' }
  const all = (more = {}) => core.pictureOf({ workspace: ws, view: ROOT_VIEW_ID, measure: 'core', ...more }) as Picture

  it('is a history of the core as it is each time, by its handle', () => {
    const history = core.histories.open(ws)
    const first = keep({ history, view: ROOT_VIEW_ID, measure: 'core' })
    expect(first.put).toHaveLength(3)
    expect(piecesOf(first.handle).pieces).toEqual(all().pieces)
    expect(keep({ handle: first.handle }).put).toEqual([])
    core.histories.apply(history, { op: 'change', event: renamed, at: 't', id: 'e' })
    expect(ids(keep({ handle: first.handle }).put)).toEqual([`card:${shop}`])
    const { workspace } = core.histories.view(history)
    expect(piecesOf(first.handle).pieces).toEqual(all({ workspace }).pieces)
    // A history let go of leaves the picture as it was, and another takes its place.
    core.histories.free(history)
    expect(() => keep({ handle: first.handle })).toThrow(/no history/)
    expect(piecesOf(first.handle).pieces).toEqual(all({ workspace }).pieces)
    expect(ids(keep({ handle: first.handle, workspace: ws }).put)).toEqual([`card:${shop}`])
    core.pictures.free(first.handle)
  })

  it('is a session of the core, seen as its reader sees it', () => {
    const { base, log, cursor, comments } = startHistory(ws)
    const session = core.sessions.open({ history: { base, log, cursor, comments } } as never) as number
    const { handle, put } = keep({ session })
    expect(put).toHaveLength(3)
    core.sessions.set(session, { locked: true })
    expect(keep({ handle }).put).toHaveLength(3)
    expect(piecesOf(handle).pieces).toEqual(all({ input: { locked: true } }).pieces)
    core.sessions.event(session, renamed, 't')
    expect(ids(keep({ handle }).put)).toEqual([`card:${shop}`])
    expect(() => keep({ handle, view: ROOT_VIEW_ID })).toThrow(/session says itself/)
    core.sessions.free(session)
    core.pictures.free(handle)
  })

  it('draws a session\'s logos as wide as its platform says they are', () => {
    const of = workspaceOf([{ id: 'a', kind: 'code', name: 'Shop', icons: ['go'] }, { id: 'b', kind: 'box', name: 'Bank' }])
    const { base, log, cursor, comments } = startHistory(of)
    const session = core.sessions.open({ history: { base, log, cursor, comments } } as never) as number
    core.sessions.set(session, { platform: { icons: { go: 'data:,' } } })
    const { handle } = keep({ session })
    core.sessions.set(session, { platform: { iconRatios: { go: 2 } } })
    expect(ids(keep({ handle }).put)).toEqual(['card:a'])
    expect(piecesOf(handle).pieces).toEqual((core.pictureOf({ workspace: of, view: ROOT_VIEW_ID, measure: 'core', icons: ['go'], input: { iconRatios: { go: 2 } } }) as Picture).pieces)
    expect(JSON.stringify(piecesOf(handle).pieces)).toContain('"width":36')
    core.sessions.free(session)
    core.pictures.free(handle)
  })

  it('waits for the widths of the client, and is as it was until it has them; other widths are another picture where they stand', () => {
    core.text.forget()
    const of = workspaceOf([{ id: 'a', kind: 'box', name: 'Shop' }, { id: 'b', kind: 'box', name: 'Bank' }])
    const { handle } = keep({ workspace: of, view: ROOT_VIEW_ID, measure: 'core' })
    const before = piecesOf(handle)
    const next = workspaceOf([{ id: 'a', kind: 'box', name: 'Shop' }, { id: 'b', kind: 'box', name: '発送' }])
    expect(core.pictures.keep({ handle, workspace: next })).toMatchObject({ needs: [['name', '発送'], ['name', '発'], ['name', '送']] })
    expect(piecesOf(handle)).toEqual(before)
    const wide = (width: number) => (runs: readonly unknown[]) => runs.map(() => width)
    const widthOf = () => [...itemsIn(piecesOf(handle, { ids: ['card:b'] }).pieces[0]!.items)].flatMap(({ item }) => (item.type === 'text' && item.text === '発送' ? [item.width] : []))
    expect(ids(keep({ handle, workspace: next }, wide(40)).put)).toEqual(['card:b'])
    expect(widthOf()).toEqual([40])
    // Measured again in a font that came late.
    expect(ids(keep({ handle, forget: true }, wide(60)).put)).toEqual(['card:b'])
    expect(widthOf()).toEqual([60])
    core.pictures.free(handle)
    core.text.forget()
  })

  it('is measured in two rounds, a name of forty letters that no font of the core draws too: Chinese gave up after six', () => {
    const of = (letters: string) => Array.from({ length: 40 }, (_, i) => [...letters][i % [...letters].length]).join('')
    for (const [script, name] of [['Chinese', of('发货管理系统国际配送追踪')], ['Thai', of('ระบบจัดการคำสั่งซื้อ')], ['Arabic', of('نظامإدارةالطلبات')]] as const) {
      const objects = [{ id: 'a', kind: 'box', name, description: name }, { id: 'b', kind: 'box', name, shape: 'stickyNote', description: name }]
      const workspace = workspaceOf(objects, [{ id: 'c', from: 'a', to: 'b', label: name }])
      core.text.forget()
      let rounds = 0
      const { handle } = keep({ workspace, view: ROOT_VIEW_ID, measure: 'core' }, (runs) => {
        rounds++
        return runs.map(([, run]) => [...run].length * 12)
      })
      core.pictures.free(handle)
      expect(rounds, script).toBeLessThanOrEqual(2)
    }
    core.text.forget()
  })

  it('asks for the widths larger names and shorter labels need too, some labels at a time, and says the same in the end as where it had them', () => {
    const many = [...Array(230).keys()]
    const objects = [...many, 230].map((i) => ({ id: `n${i}`, kind: 'box', name: `発送管理システム${i}` }))
    const lines = many.map((i) => ({ id: `c${i}`, from: `n${i}`, to: `n${i + 1}`, label: `${i} 送る [発送]` }))
    const request = { workspace: workspaceOf(objects, lines), view: ROOT_VIEW_ID, measure: 'core' } as const
    const asked: string[] = []
    const measure = (runs: readonly (readonly [string, string])[]) => {
      asked.push(...runs.map((run) => run.join()))
      return runs.map(([, run]) => [...run].length * 12)
    }
    const all = (): unknown[] => {
      const { handle } = keep(request, measure)
      asked.length = 0
      expect(() => core.pictures.pieces(handle, {}, 0.4)).toThrow(/width a client measured/)
      const first = core.pictures.pieces(handle, {}, 0.4, measure)
      expect(first.more).toBe(true)
      const lit = core.pictures.light(handle, { lines: [], pointed: ['line:c1'] }, 0.4, measure)
      const pieces = new Map([...(first.pieces as Piece[]), ...(lit as Piece[])].map((piece) => [piece.id, piece]))
      for (let more = true, i = 0; more; i++) {
        const rest = core.pictures.rest(handle, measure)
        for (const piece of rest.pieces as Piece[]) pieces.set(piece.id, piece)
        more = rest.more
        expect(i).toBeLessThan(5)
      }
      expect([...pieces.values()].filter(({ soon }) => soon)).toEqual([])
      expect(pieces).toEqual(new Map((piecesOf(handle, {}, 0.4).pieces).map((piece) => [piece.id, piece])))
      core.pictures.free(handle)
      return [...pieces]
    }
    core.text.forget()
    const waited = all()
    expect(asked.length).toBeGreaterThan(0)
    core.text.forget()
    core.text.width('label', '送る', measure)
    expect(all()).toEqual(waited)
    core.text.forget()
  })

  it('is refused in words, and kept as it was, where a request makes no sense or the view is none', () => {
    expect(() => keep({ view: ROOT_VIEW_ID } as never)).toThrow(/of a workspace, a history, a log or a session/)
    expect(() => keep({ workspace: ws } as never)).toThrow(/of a view/)
    expect(() => keep({ workspace: ws, history: 1, view: ROOT_VIEW_ID } as never)).toThrow(/of one/)
    expect(() => keep({ handle: 7 })).toThrow(/no picture 7/)
    expect(() => piecesOf(7)).toThrow(/no picture 7/)
    const { handle } = keep({ workspace: ws, view: ROOT_VIEW_ID })
    expect(() => keep({ handle, colour: 'red' } as never)).toThrow(/colour/)
    expect(() => keep({ handle, view: 'nowhere' })).toThrow(/not kept/)
    expect(keep({ handle }).put).toEqual([])
    core.pictures.free(handle)
    expect(() => keep({ handle })).toThrow(/no picture/)
  })

  it('has its pieces by id and in a part of the view, both where both are said', () => {
    const { handle } = keep({ workspace: ws, view: ROOT_VIEW_ID })
    const [card] = piecesOf(handle, { ids: [`card:${customer}`] }).pieces
    expect(card?.name).toBe('Customer')
    expect(ids(piecesOf(handle, { area: card!.box }).pieces)).toEqual([`card:${customer}`])
    expect(piecesOf(handle, { area: card!.box, ids: [`card:${shop}`] }).pieces).toEqual([])
    expect(piecesOf(handle, {}, 0.3).level).toBe('names')
    expect(piecesOf(handle).level).toBe('full')
    core.pictures.free(handle)
  })
})
