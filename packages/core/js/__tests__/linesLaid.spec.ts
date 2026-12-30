// How the lines of a view run (#112, J201), in the core against the web's own rules: `linesAsked` of
// `session_editor`, what the layout engine is asked to lay the lines of the open view for: the cards and the
// names of frames in the way, the halves of ports, the heads of containers, each line with its label's size,
// the frames whose lines the labels keep off, and the lines to the frame of the opened box (apps/web
// scene/routes.ts, components/canvas/portRoutes.ts, frameNames.ts, scene/frameLines.ts), as JSON text.
// On every view of the corpus's workspaces and on the same shaken by seed: cards moved onto each other and
// onto frames, new frames around some of them, one in another.
// `LINES_LAID_COUNTS=<file>` writes what was compared there, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { emptyWorkspace, openView } from '@drillgram/model'
import type { View, ViewGroup, Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { frameLinesOf, outsideOf } from '../../../../apps/web/src/scene/frameLines'
import { routeRequestOfView } from '../../../../apps/web/src/scene/routes'
import { viewPartsOf } from '../../../../apps/web/src/scene/scene'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { ClientMeasure, Core } from '../index'
import { among, drawnFor, seeded } from './byName'
import type { Random } from './byName'
import { clientCounting, coreMeasured, referenceInput, referenceMeasure } from './coreMeasure'
import { corpusCases, namesAlone } from './corpus'

let core: Core
let client: ClientMeasure
let measure: (text: string, font: string) => number

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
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
