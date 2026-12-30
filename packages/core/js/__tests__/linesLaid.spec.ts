// How the lines of a view run (#112, J201), in the core against the web's own rules: `linesAsked` of
// `session_editor`, what the layout engine is asked to lay the lines of the open view for: the cards and the
// names of frames in the way, the halves of ports, the heads of containers, each line with its label's size,
// the frames whose lines the labels keep off, and the lines to the frame of the opened box (apps/web
// scene/routes.ts, components/canvas/portRoutes.ts, frameNames.ts, scene/frameLines.ts), as JSON text.
// On every view of the corpus's workspaces and on the same shaken by seed: cards moved onto each other and
// onto frames, new frames around some of them, one in another.
// Then `lines_laid`, which asks no session, against the web laying the same (lib/lineRouter.ts `layLines`,
// components/canvas/routeLabels.ts) with the engine's own module: every route and every label's place, laid
// once more where the lines took the frame of the opened box further, and the lines to that frame.
// And `export_diagram` as SVG in a session opened with `lines`, which lays them itself (J201), against the web's
// SVG with its lines laid, to the letter.
// `LINES_LAID_COUNTS=<file>` writes what was compared there, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { ROOT_VIEW_ID, emptyWorkspace, openView } from '@drillgram/model'
import type { View, ViewGroup, Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { layLines } from '../../../../apps/web/src/lib/lineRouter'
import { framesOff, routeWithClearLabels } from '../../../../apps/web/src/components/canvas/routeLabels'
import { frameLinesOf, frameRouteRequestOf, outsideOf } from '../../../../apps/web/src/scene/frameLines'
import { routeRequestOfView } from '../../../../apps/web/src/scene/routes'
import { sceneOfView, viewPartsOf } from '../../../../apps/web/src/scene/scene'
import { displayListOf } from '../../../../apps/web/src/scene/drawing'
import { partOf } from '../../../../apps/web/src/scene/part'
import type { Area } from '../../../../apps/web/src/scene/part'
import { svgOf } from '../../../../apps/web/src/export/svg'
import { LayoutEngineError, loadLayoutEngine } from '../../../layout/js/index'
import type { LayoutEngine } from '../../../layout/js/index'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { ClientMeasure, Core, LinesLaid } from '../index'
import { among, drawnFor, seeded } from './byName'
import type { Random } from './byName'
import { clientCounting, coreMeasured, referenceInput, referenceMeasure } from './coreMeasure'
import { corpusCases, namesAlone } from './corpus'

let core: Core
let engine: LayoutEngine
let client: ClientMeasure
let measure: (text: string, font: string) => number

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  engine = await loadLayoutEngine(await readFile(new URL('../../../layout/pkg/tidy_layout.wasm', import.meta.url)))
  const measured = coreMeasured(core)
  client = clientCounting(measured).measure
  measure = referenceMeasure(core, measured, client)
})

/** A text in a CSS font of frameNames.ts, which names no weight where it is the ordinary one. */
const textWidth = (text: string, font: string) => measure(text, /^\d+px/.test(font) ? `400 ${font}` : font)

type Counts = Record<string, number>
const add = (counts: Counts, what: string, by = 1) => (counts[what] = (counts[what] ?? 0) + by)
function expectFloors(what: string, counts: Counts, floors: Counts) {
  if (process.env['LINES_LAID_COUNTS']) appendFileSync(process.env['LINES_LAID_COUNTS'], `${what}: ${JSON.stringify(counts)}\n`)
  for (const [name, floor] of Object.entries(floors)) expect(counts[name] ?? 0, `${what}: ${name}`).toBeGreaterThanOrEqual(floor)
  expect(counts['unported'] ?? 0, what).toBe(0)
}

/** What of a view the web asks the engine first: the view's lines, and those to the frame, all of them. */
function askedOnTheWeb(ws: Workspace, view: string) {
  const input = referenceInput(ws, measure)
  const { labelSize } = input
  const { lines, frame, boxes, cards } = viewPartsOf(ws, view, input)
  const asking = routeRequestOfView(ws, view, lines, { labelSize, textWidth })
  const first = asking?.ask(asking.first)
  const toFrame = frame ? frameLinesOf(ws, view, cards, lines) : []
  return {
    lines: first && { request: first.request, keepOff: first.keepOff, ids: [...asking!.ends.keys()] },
    toFrame: toFrame.length > 0 ? { outside: outsideOf(ws, view, boxes), lines: toFrame.map((line) => ({ key: line.key, other: line.other, inwards: line.inwards, ...(line.label && { label: labelSize(line.label) }) })) } : undefined,
  }
}

/** The lines of a view as the web lays them (own-diagram/page.ts `withLinesLaid`), all of them at once; `again`: once more where they took the frame further. */
function laidOnTheWeb(ws: Workspace, view: string, again = true) {
  const input = referenceInput(ws, measure)
  const { labelSize } = input
  const asking = routeRequestOfView(ws, view, viewPartsOf(ws, view, input).lines, { labelSize, textWidth })
  let [rounds, refused] = [0, 0]
  // As DiagramEditor.vue has it: what the engine refuses runs with one bend.
  const unlessRefused = (lay: () => void) => {
    try {
      lay()
    } catch (error) {
      if (!(error instanceof LayoutEngineError)) throw error
      refused++
    }
  }
  if (asking) {
    unlessRefused(() => {
      input.routes = layLines(again ? asking : { ...asking, grown: () => undefined }, ({ request, keepOff }) => {
        rounds++
        return routeWithClearLabels(engine, request, (i) => (keepOff ? framesOff(keepOff, i) : []))
      }).found
    })
  }
  const { frame, boxes, cards, lines } = viewPartsOf(ws, view, input)
  const toFrame = frame && frameRouteRequestOf(frame, outsideOf(ws, view, boxes), frameLinesOf(ws, view, cards, lines), labelSize)
  if (toFrame) {
    unlessRefused(() => {
      const answer = routeWithClearLabels(engine, toFrame.request)
      input.frameRoutes = new Map(toFrame.routed.map((line, i) => [line.key, { route: answer.routes[i] ?? [], labelAt: answer.labels[i] ?? undefined }]))
    })
  }
  return { rounds, refused, laid: { routes: Object.fromEntries(input.routes), frameRoutes: Object.fromEntries(input.frameRoutes) } as LinesLaid }
}

/** The lines of a view laid by the core and by the web, where the diagram is no larger than `most` cards by lines. */
function laidAlike(name: string, ws: Workspace, view: string, counts: Counts, most = 1500): void {
  onView(ws, view, (handle) => {
    const asked = core.sessions.linesAsked(handle, client)
    if (!asked) return
    if ('unported' in asked) {
      add(counts, 'unported')
      return
    }
    const { request } = asked.lines ?? { request: { cards: [], connections: [] } }
    if (request.cards.length * request.connections.length > most) {
      add(counts, 'tooLarge')
      return
    }
    const ours = core.linesLaid(asked)
    if ('unported' in ours) {
      add(counts, 'unported')
      return
    }
    const { rounds, refused, laid } = laidOnTheWeb(ws, view)
    if (canonical(ours) !== canonical(laid)) expect.fail(`${name}: ${firstDifference(ours, JSON.parse(JSON.stringify(laid)))}`)
    add(counts, 'views')
    add(counts, 'lines', Object.keys(laid.routes).length)
    add(counts, 'labels', Object.values(laid.routes).filter((line) => line.labelAt).length)
    add(counts, 'frameLines', Object.keys(laid.frameRoutes).length)
    if (rounds > 1) add(counts, 'grown')
    if (refused > 0) add(counts, 'refused')
  })
}

function countAsked(counts: Counts, { lines, toFrame }: ReturnType<typeof askedOnTheWeb>) {
  add(counts, 'views')
  if (!lines && !toFrame) add(counts, 'none')
  const ids = lines?.request.cards.map((card) => card.id) ?? []
  add(counts, 'cards', ids.length)
  add(counts, 'names', ids.filter((id) => id.startsWith('\0name ')).length)
  add(counts, 'ports', ids.filter((id) => id.startsWith('\0port ')).length)
  add(counts, 'inward', ids.filter((id) => id.startsWith('\0port ') && id.endsWith(' in')).length)
  add(counts, 'heads', ids.filter((id) => id.startsWith('\0head ')).length)
  add(counts, 'lines', lines?.request.connections.length ?? 0)
  add(counts, 'labels', lines?.request.connections.filter((line) => line.label).length ?? 0)
  add(counts, 'frames', lines?.keepOff.frames.length ?? 0)
  add(counts, 'holding', lines?.keepOff.holding.filter((held) => held.length > 0).length ?? 0)
  add(counts, 'toFrame', toFrame?.lines.length ?? 0)
}

/** The same workspace with cards of a view moved, some onto others and onto frames, and frames around some, one in another. */
function shaken(ws: Workspace, id: string, random: Random): Workspace {
  const shake = (view: View): View => {
    const cards = Object.keys(view.positions)
    const step = () => Math.round((random() - 0.5) * 30) * (random() < 0.3 ? 20 : 4)
    const positions = Object.fromEntries(Object.entries(view.positions).map(([card, at]) => [card, random() < 0.6 ? { x: at.x + step(), y: at.y + step() } : at]))
    const groups: ViewGroup[] = [...(view.groups ?? [])]
    const free = cards.filter((card) => view.attached?.[card] === undefined && !groups.some((group) => group.members.includes(card)))
    for (let i = 0; i < 3 && free.length > 0; i++) {
      const members = free.splice(0, 1 + Math.floor(random() * 3))
      const parent = groups.length > 0 && random() < 0.5 ? groups[Math.floor(random() * groups.length)]!.id : undefined
      groups.push({ id: `shaken${i}`, name: ['Zone', 'A longer name of a frame', 'EU'][i]!, members, ...(random() < 0.5 && { type: 'Region' }), ...(random() < 0.4 && { style: 'awsVpc' as never }), ...(parent !== undefined && { parent }) })
    }
    return { ...view, positions, groups }
  }
  return { ...ws, views: ws.views.map((view) => (view.id === id ? shake(view) : view)) }
}

/**
 * An interconnection view (SysML v2) at random: parts in parts up to three deep, ports on the borders of
 * some, lines between parts, from port to port and from a port to what its own part holds; opened or at the
 * top; frames around parts.
 */
function interconnected(random: Random): { ws: Workspace; view: string } {
  const empty = emptyWorkspace()
  const scoped = random() < 0.5
  const objects: Record<string, unknown>[] = [{ id: 'whole', kind: 'box', name: 'Vehicle', sysml: { metaclass: 'PartUsage' } }]
  const positions: Record<string, { x: number; y: number }> = {}
  const sizes: Record<string, { width: number; height: number }> = {}
  const attached: Record<string, string> = {}
  const parts: string[] = []
  const ports: string[] = []
  const place = (parent: string | undefined, at: { x: number; y: number }, deep: number): { width: number; height: number } => {
    const id = `p${parts.length}`
    parts.push(id)
    objects.push({ id, kind: 'box', name: `Part ${id}`, parent: parent ?? (scoped ? 'whole' : undefined), sysml: { metaclass: 'PartUsage' } })
    positions[id] = at
    let size = { width: 160 + Math.round(random() * 8) * 10, height: 80 + Math.round(random() * 4) * 10 }
    if (deep > 0 && random() < 0.5) {
      let right = 24
      let low = 0
      for (let i = 0; i < 1 + Math.floor(random() * 3); i++) {
        // Now and then a part does not keep clear of the one beside it.
        const inner = place(id, { x: at.x + right, y: at.y + 60 + (random() < 0.1 ? -20 : 0) }, deep - 1)
        right += inner.width + (random() < 0.15 ? 0 : 60)
        low = Math.max(low, inner.height)
      }
      size = { width: right, height: low + 84 }
    }
    sizes[id] = size
    for (let i = 0; i < Math.floor(random() * 4); i++) {
      const port = `q${ports.length}`
      ports.push(port)
      objects.push({ id: port, kind: 'box', name: port, parent: id, sysml: { metaclass: 'PortUsage' } })
      const along = 0.15 + 0.25 * i
      positions[port] = [
        { x: at.x - 8, y: at.y + size.height * along },
        { x: at.x + size.width - 8, y: at.y + size.height * along },
        { x: at.x + size.width * along, y: at.y - 8 },
        { x: at.x + size.width * along, y: at.y + size.height - 8 },
      ][Math.floor(random() * 4)]!
      attached[port] = id
    }
    return size
  }
  let x = 0
  for (let i = 0; i < 2 + Math.floor(random() * 4); i++) x += place(undefined, { x, y: Math.round(random() * 10) * 40 }, 2).width + (random() < 0.1 ? 0 : 90)
  const any = [...parts, ...ports, ...ports]
  const connections = Array.from({ length: 2 + Math.floor(random() * any.length) }, (_, i) => {
    const from = any[Math.floor(random() * any.length)]!
    const of = attached[from]
    const held = of === undefined || random() < 0.5 ? [] : objects.filter((one) => one['parent'] === of && one['id'] !== from).map((one) => one['id'] as string)
    const to = (held.length > 0 ? held : any)[Math.floor(random() * (held.length > 0 ? held : any).length)]!
    return { id: `c${i}`, from, to, ...(random() < 0.4 && { label: ['power', 'commands to the engine', 'fuel'][i % 3]! }) }
  }).filter((line) => line.from !== line.to)
  const top = parts.filter((id) => objects.find((one) => one['id'] === id)!['parent'] === (scoped ? 'whole' : undefined))
  const groups = random() < 0.4 ? [{ id: 'g', name: 'Chassis', members: top.slice(0, 2) }] : []
  const view = { id: 'inside', name: 'Inside', ...(scoped && { scope: 'whole' }), notation: 'sysmlInterconnection', positions, sizes, attached, connections: connections.map((line) => line.id), groups }
  const ws = { ...empty, model: { objects, connections }, views: [...empty.views, view] } as unknown as Workspace
  return { ws: openView(ws, 'inside'), view: 'inside' }
}

/** Each view of the corpus's workspaces, each workspace once: of a part of them as it is, of another shaken. */
function* views(share: (name: string) => 'as it is' | 'shaken' | undefined): Generator<{ name: string; ws: Workspace; view: string }> {
  const seen = new Set<string>()
  for (const { file, line } of corpusCases()) {
    if (namesAlone(file)) continue
    const start = line.slice(0, line.lastIndexOf(',"event":'))
    if (seen.has(start)) continue
    seen.add(start)
    const how = share(start)
    if (!how) continue
    const { workspace } = JSON.parse(line) as { workspace: Workspace }
    for (const { id, positions } of workspace.views) {
      if (Object.keys(positions).length < 2) continue
      const name = `${file} ${id}${how === 'shaken' ? ', shaken' : ''}`
      const ws = how === 'shaken' ? shaken(workspace, id, drawnFor(`${start} ${id}`)) : workspace
      yield { name, ws: openView(ws, id), view: id }
    }
  }
}

/** A session on a view in the core, for as long as it is asked. */
function onView<T>(ws: Workspace, view: string, asked: (handle: number) => T): T | undefined {
  const handle = core.sessions.open({ base: ws })
  if (typeof handle !== 'number') return undefined
  try {
    core.sessions.set(handle, { view })
    return asked(handle)
  } finally {
    core.sessions.free(handle)
  }
}

function askedAlike(name: string, ws: Workspace, view: string, counts: Counts): void {
  onView(ws, view, (handle) => {
    const ours = core.sessions.linesAsked(handle, client)
    if (ours && 'unported' in ours) {
      add(counts, 'unported')
      return
    }
    const theirs = askedOnTheWeb(ws, view)
    const same = {
      lines: ours?.lines && { request: ours.lines.request, keepOff: ours.lines.keepOff, ids: ours.lines.drawn.map((line) => line.id) },
      toFrame: ours?.toFrame && { outside: ours.toFrame.outside, lines: ours.toFrame.lines },
    }
    if (canonical(same) !== canonical(theirs)) expect.fail(`${name}: ${firstDifference(same, JSON.parse(JSON.stringify(theirs)))}`)
    countAsked(counts, theirs)
  })
}

describe('what the layout engine is asked for the lines of a view (#112, #119)', () => {
  it('is what the web asks, on views of the corpus', () => {
    const counts: Counts = {}
    for (const { name, ws, view } of views((start) => (among(start, 0.25) ? 'as it is' : undefined))) askedAlike(name, ws, view, counts)
    expectFloors('asked', counts, { views: 1700, cards: 2100, names: 160, ports: 90, lines: 1100, labels: 500, holding: 70, toFrame: 180 })
  })

  it('is what the web asks with cards moved onto each other and frames around them', () => {
    const counts: Counts = {}
    for (const { name, ws, view } of views((start) => (among(`shaken ${start}`, 0.25) ? 'shaken' : undefined))) askedAlike(name, ws, view, counts)
    expectFloors('asked, shaken', counts, { views: 1700, cards: 2700, names: 1000, ports: 100, lines: 1000, labels: 450, holding: 650, toFrame: 200 })
  })

  it('is what the web asks for parts in parts with ports, on views by seed', () => {
    const random = seeded(410)
    const counts: Counts = {}
    for (let run = 0; run < 600; run++) {
      const { ws, view } = interconnected(random)
      askedAlike(`run ${run}`, ws, view, counts)
    }
    expectFloors('asked, parts in parts', counts, { views: 300, cards: 3600, names: 200, ports: 1700, inward: 120, heads: 260, lines: 1900, labels: 770, holding: 900 })
  })
})

describe('the lines of a view laid (#112, #119)', () => {
  it('run as the web lays them, on views of the corpus', () => {
    const counts: Counts = {}
    for (const { name, ws, view } of views((start) => (among(`laid ${start}`, 0.1) ? 'as it is' : undefined))) laidAlike(name, ws, view, counts)
    expectFloors('laid', counts, { views: 250, lines: 400, labels: 200, frameLines: 50, grown: 3 })
  })

  it('run as the web lays them with cards moved onto each other and frames around them', () => {
    const counts: Counts = {}
    for (const { name, ws, view } of views((start) => (among(`laid shaken ${start}`, 0.1) ? 'shaken' : undefined))) laidAlike(name, ws, view, counts)
    expectFloors('laid, shaken', counts, { views: 250, lines: 400, labels: 200, frameLines: 50, grown: 2 })
  })

  it('run as the web lays them for parts in parts with ports, on views by seed', () => {
    const random = seeded(411)
    const counts: Counts = {}
    for (let run = 0; run < 120; run++) {
      const { ws, view } = interconnected(random)
      laidAlike(`run ${run}`, ws, view, counts, 400)
    }
    expectFloors('laid, parts in parts', counts, { views: 60, lines: 350, labels: 150, grown: 30 })
  })

  it('are none where nothing is asked, and a request that is none is said to be none', () => {
    expect(core.linesLaid({})).toEqual({ routes: {}, frameRoutes: {} })
    expect(() => core.linesLaid({ lines: {} } as never)).toThrow('the request is no lines to lay')
  })
})

/** A view as an SVG, drawn by the web from its lines as given (export/svg.ts), with no fonts and no pictures of icons. */
function svgOnTheWeb(ws: Workspace, view: string, laid: LinesLaid = { routes: {}, frameRoutes: {} }, area?: Area) {
  const input = referenceInput(ws, measure, { frameRoutes: new Map(Object.entries(laid.frameRoutes)) }, laid.routes)
  const all = sceneOfView(ws, view, input)
  const part = area && partOf(all, measure, { area })
  return svgOf(displayListOf(part?.scene ?? all, { measure, icons: new Set(), ...(part && { area: part.area }) }), { fonts: [], icons: new Map() })
}

type Svg = { file_name: string; format: string; area: Area; diagram_area: Area; text: string; note?: string }
/** `export_diagram` as SVG on a view, in a session that lays the lines itself (`lines`) or does not. */
function exported(ws: Workspace, view: string, lines: boolean, area?: Area): Svg | undefined {
  const handle = core.sessions.open({ base: ws, lines })
  if (typeof handle !== 'number') return undefined
  try {
    core.sessions.set(handle, { view })
    const said = core.sessions.tool(handle, 'export_diagram', { format: 'svg', ...(area && { area }) }, {}, client)
    return 'answer' in said ? (said.answer as Svg) : undefined
  } finally {
    core.sessions.free(handle)
  }
}

/** So many boxes in rows, a line from each to the next and to the one under it, with a label. */
function rows(count: number): Workspace {
  const empty = emptyWorkspace()
  const ids = Array.from({ length: count }, (_, i) => `b${i}`)
  const objects = ids.map((id) => ({ id, kind: 'softwareSystem', name: id }))
  const line = (from: number, to: number) => ({ id: `${from}-${to}`, from: `b${from}`, to: `b${to}`, label: 'Reads from' })
  const connections = ids.flatMap((_, i) => [i + 1, i + 8].filter((to) => to < count).map((to) => line(i, to)))
  const positions = Object.fromEntries(ids.map((id, i) => [id, { x: (i % 8) * 320, y: Math.floor(i / 8) * 260 }]))
  return openView({ ...empty, model: { objects, connections }, views: [{ ...empty.views[0]!, positions, connections: connections.map(({ id }) => id) }] } as unknown as Workspace, ROOT_VIEW_ID)
}

describe('a diagram as SVG with its lines laid, for an agent without a browser (J201)', () => {
  it('is the web’s to the letter', () => {
    const counts: Counts = {}
    const compare = (name: string, ws: Workspace, view: string) => {
      const ours = exported(ws, view, true)
      if (!ours) return add(counts, 'unported')
      const { laid, refused } = laidOnTheWeb(ws, view)
      if (refused > 0) add(counts, 'refused')
      expect(ours.note, name).toBe(refused > 0 ? 'Some lines are drawn simply, with one bend at most: boxes on this diagram touch or overlap, and no lines are laid around those.' : undefined)
      if (ours.text !== svgOnTheWeb(ws, view, laid)) expect.fail(`${name}: another SVG`)
      add(counts, 'svgs')
      if (Object.keys(laid.routes).length > 0) add(counts, 'withLines')
      // What laying them changes: without it these would be other pictures.
      const simple = Object.keys(laid.routes).length > 0 ? exported(ws, view, false) : undefined
      if (simple && ours.text !== simple.text) add(counts, 'other')
      // Laid, a line may run further out than a simple one: a part is one of the diagram with its lines laid.
      const { x, y, width, height } = ours.diagram_area
      for (const [side, area] of Object.entries({ above: { x, y, width, height: 20 }, below: { x, y: y + height - 20, width, height: 20 }, left: { x, y, width: 20, height }, right: { x: x + width - 20, y, width: 20, height } })) {
        if (!simple || exported(ws, view, false, area)) continue
        expect(exported(ws, view, true, area)?.text, `${name}, ${side}`).toBe(svgOnTheWeb(ws, view, laid, area))
        add(counts, 'furtherOut')
      }
      if (Object.keys(laid.frameRoutes).length > 0) add(counts, 'withFrameLines')
      return undefined
    }
    for (const { name, ws, view } of views((start) => (among(`svg ${start}`, 0.05) ? 'shaken' : undefined))) compare(name, ws, view)
    const random = seeded(412)
    for (let run = 0; run < 30; run++) {
      const { ws, view } = interconnected(random)
      if (ws.views.at(-1)!.connections.length <= 12) compare(`run ${run}`, ws, view)
    }
    expectFloors('svg', counts, { svgs: 380, withLines: 110, other: 100, withFrameLines: 13, furtherOut: 1 })
  })

  it('says where the engine lays none, as boxes overlap', () => {
    const empty = emptyWorkspace()
    const objects = [
      { id: 'shop', kind: 'softwareSystem', name: 'Shop' },
      { id: 'api', kind: 'container', name: 'API', parent: 'shop' },
      { id: 'ann', kind: 'person', name: 'Ann' },
      { id: 'bob', kind: 'person', name: 'Bob' },
    ]
    const connections = ['ann', 'bob'].map((from) => ({ id: from, from, to: 'shop', label: 'Buys from' }))
    const seen = (bob: number) => openView({ ...empty, model: { objects, connections }, views: [...empty.views, { id: 'inside', scope: 'shop', positions: { api: { x: 0, y: 0 }, ann: { x: 0, y: -500 }, bob: { x: bob, y: -480 } }, connections: [] }] } as unknown as Workspace, 'inside')
    expect(exported(seen(400), 'inside', true)!.note).toBeUndefined()
    const said = exported(seen(40), 'inside', true)!
    expect(said.note).toBe('Some lines are drawn simply, with one bend at most: boxes on this diagram touch or overlap, and no lines are laid around those.')
    expect(said.text).toBe(svgOnTheWeb(seen(40), 'inside'))
  })

  it('is laid once where a second round for the frame would take too long, and says so', () => {
    // 20 boxes in an opened one, 80 lines: 80 * 80 * (40 + 21) is within the limit once and not twice.
    const empty = emptyWorkspace()
    const ids = Array.from({ length: 20 }, (_, i) => `b${i}`)
    const objects = [{ id: 'shop', kind: 'softwareSystem', name: 'Shop' }, ...ids.map((id) => ({ id, kind: 'container', name: id, parent: 'shop' }))]
    const connections = Array.from({ length: 80 }, (_, i) => ({ id: `c${i}`, from: `b${i % 20}`, to: `b${(i * 7 + 3 + Math.floor(i / 20)) % 20}`, label: 'Reads from' })).filter((line) => line.from !== line.to)
    const positions = Object.fromEntries(ids.map((id, i) => [id, { x: (i % 5) * 320, y: Math.floor(i / 5) * 260 }]))
    const ws = openView({ ...empty, model: { objects, connections }, views: [...empty.views, { id: 'inside', scope: 'shop', positions, connections: connections.map(({ id }) => id) }] } as unknown as Workspace, 'inside')
    const said = exported(ws, 'inside', true)!
    expect(said.note).toBe(
      `The lines are laid around the boxes, but some labels may lie on the line or the name of the frame: the lines made the frame larger, and this diagram is too large to lay them once more for that here (21 boxes and names of frames, ${connections.length} lines). An SVG exported in the app has them so.`,
    )
    expect(said.text).toBe(svgOnTheWeb(ws, 'inside', laidOnTheWeb(ws, 'inside', false).laid))
  })

  it('has simple lines where the diagram is too large to lay them, and says so', () => {
    const large = rows(96)
    const said = exported(large, ROOT_VIEW_ID, true)!
    expect(said.text).toBe(svgOnTheWeb(large, ROOT_VIEW_ID))
    expect(said.note).toBe(
      'The lines are drawn simply, with one bend at most, so some may run behind boxes and labels may lie on them: this diagram is too large to lay its lines around the boxes here (96 boxes and names of frames, 183 lines). An SVG exported in the app has them laid.',
    )
    // The same without the switch, where nothing is said: the client lays them itself.
    expect(exported(large, ROOT_VIEW_ID, false)).toEqual({ ...said, note: undefined })
    // The same diagram gives the same file, whatever else runs meanwhile.
    expect(exported(large, ROOT_VIEW_ID, true)).toEqual(said)
  })
})
