// What a view shows, in the core against the reference (#116, stage 2.4 of #105): every view of
// the scene corpus (`pnpm scene:record` in apps/web: every view of every example and of every
// workspace of the core's corpus, with `sceneOfView`'s answer recorded under the corpus's fixed
// measures) drawn by the core gives the same scene, as canonical JSON. A view of a family the core
// does not draw yet would answer "not ported" and be counted, not compared, as long as it is
// listed in SCENE_NOT_PORTED (src/scene/mod.rs); since interactions none is (#116, slice 3).
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, decisionCounts, emptyWorkspace, interactionMessages, openView, validateWorkspace } from '@drillgram/model'
import type { Interaction, TagGroup, Workspace, WorkspaceEvent } from '@drillgram/model'
import { sceneOfView, viewPartsOf } from '../../../../apps/web/src/scene/scene'
import type { SceneInput } from '../../../../apps/web/src/scene/scene'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'

const SCENES = fileURLToPath(new URL('../../corpus/scenes', import.meta.url))

/** The families of views the core does not draw yet (`SCENE_NOT_PORTED` in src/scene/mod.rs): this list only shrinks. */
const NOT_PORTED: string[] = []

/** The measure the corpus is recorded with (CORPUS_INPUT in apps/web scene/__tests__/corpus.spec.ts). */
const CORPUS_MEASURE = { perCharacter: 7, height: 16 }

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** mulberry32: a seeded stream of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Point = { x: number; y: number }
type Box = Point & { width: number; height: number }
type RouteGiven = { route: Point[]; labelAt?: Point }

/** A route the engine might have laid: from the middle of one box's left side, round to the left of both, into the other's. */
function routeBetween(from: Box, to: Box): RouteGiven {
  const [a, b] = [{ x: from.x, y: from.y + from.height / 2 }, { x: to.x, y: to.y + to.height / 2 }]
  const left = Math.min(a.x, b.x) - 30
  return { route: [a, { x: left, y: a.y }, { x: left, y: b.y }, b], labelAt: { x: left - 20, y: (a.y + b.y) / 2 } }
}

/**
 * A route as the engine might give it: mostly laid where the cards stand, some without a place for
 * the label, some stale (laid before a card moved: they no longer join their cards, so the line
 * goes with one bend), some lines none. Counts what it gave.
 */
function routeOf(random: () => number, from: Box, to: Box, given: Map<string, number>): RouteGiven | undefined {
  const r = random()
  const kind = r < 0.5 ? 'laid' : r < 0.65 ? 'stale' : r < 0.75 ? 'bare' : 'none'
  given.set(kind, (given.get(kind) ?? 0) + 1)
  if (kind === 'none') return undefined
  const route = routeBetween(from, to)
  if (kind === 'bare') return { route: route.route }
  if (kind === 'stale') return { route: route.route.map((p) => ({ x: p.x + 500, y: p.y + 500 })), labelAt: route.labelAt }
  return route
}

/** A path with its list positions left out: where differences of one kind gather. */
const pathKind = (said: string) => said.split(':')[0]!.replace(/\[\d+\]/g, '[]')

describe('the scene of a view (#116)', () => {
  it('draws every view of the scene corpus as the reference does, or says which family it does not draw yet', async () => {
    expect(existsSync(SCENES), 'the scene corpus is recorded: pnpm scene:record in apps/web').toBe(true)
    const files = readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()
    let compared = 0
    const perFamily = new Map<string, number>()
    const unported = new Map<string, number>()
    const differing = new Map<string, { count: number; first: string }>()
    for (const file of files) {
      const lines = createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })
      for await (const line of lines) {
        if (line === '') continue
        const { workspace, view, scene } = JSON.parse(line) as { workspace: Workspace; view: string; scene: unknown }
        const answer = core.sceneOfView({ workspace, view, input: { labelMeasure: CORPUS_MEASURE } })
        const shown = workspace.views.find((one) => one.id === view)
        const family = shown?.flow ? 'flow' : shown?.interaction ? 'interaction' : 'boxes'
        if (typeof answer === 'object' && answer !== null && 'unported' in answer) {
          const why = String((answer as { unported: string }).unported)
          unported.set(why, (unported.get(why) ?? 0) + 1)
          continue
        }
        compared++
        perFamily.set(family, (perFamily.get(family) ?? 0) + 1)
        if (canonical(answer) === canonical(scene)) continue
        const said = firstDifference(answer, scene) ?? '$'
        const kind = pathKind(said)
        const entry = differing.get(kind) ?? { count: 0, first: `${file} ${view}: ${said}` }
        entry.count++
        differing.set(kind, entry)
      }
    }
    const report = [...differing].map(([kind, { count, first }]) => `${count}× ${kind}\n    ${first}`).join('\n')
    expect(report, `scenes that differ (core ≠ reference) of ${compared} compared`).toBe('')
    // The families not ported yet, each still met in the corpus: one that is ported leaves the list.
    expect([...unported.keys()].sort()).toEqual(NOT_PORTED.map((family) => `scene: ${family}`))
    expect(compared).toBeGreaterThan(15_000)
    // Each family compared often enough to say something (22,745, 2,123 and 983 on 2026-12-21).
    expect(Object.fromEntries(perFamily), 'views compared per family').toEqual({ boxes: expect.any(Number), flow: expect.any(Number), interaction: expect.any(Number) })
    expect(perFamily.get('boxes')).toBeGreaterThan(15_000)
    expect(perFamily.get('flow')).toBeGreaterThan(1_500)
    expect(perFamily.get('interaction')).toBeGreaterThan(700)
  }, 900_000)

  it('draws as the reference with what the reader hides and looks through, a lock, and the engine\'s routes', async () => {
    const random = seeded(116)
    const files = readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()
    let compared = 0
    const given = new Map<string, number>()
    const givenFrame = new Map<string, number>()
    const said: string[] = []
    for (const file of files) {
      const lines = createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })
      for await (const line of lines) {
        if (line === '' || random() > 0.4) continue
        const { workspace, view } = JSON.parse(line) as { workspace: Workspace; view: string }
        const found = workspace.views.find((one) => one.id === view)
        if (!found) continue
        const boxes = workspace.model.objects.map((object) => object.id)
        const hidden = boxes.filter(() => random() < 0.15)
        const perspective: TagGroup | undefined = random() < 0.5 ? workspace.tags?.[Math.floor(random() * workspace.tags.length)] : undefined
        const notesHidden = random() < 0.3
        const locked = random() < 0.3
        const labelSize = (text: string) => ({ width: 7 * text.length, height: 16 })
        const plain: SceneInput = { reader: { hidden: new Set(hidden), notesHidden, perspective }, labelSize, routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(workspace), iconTitle: (name) => `Icon ${name}`, locked }
        // Routes for most lines and lines to the frame, as the engine lays them where the cards stand.
        const parts = viewPartsOf(workspace, view, plain)
        const routes = new Map<string, RouteGiven>()
        for (const { line } of parts.courses) {
          const [from, to] = [parts.boxes.get(line.from), parts.boxes.get(line.to)]
          const route = from && to ? routeOf(random, from, to, given) : undefined
          if (route) routes.set(line.id, route)
        }
        const frameRoutes = new Map<string, RouteGiven>()
        for (const frameLine of parts.frameLines) {
          const card = parts.boxes.get(frameLine.other)
          const route = parts.frame && card ? (frameLine.inwards ? routeOf(random, card, parts.frame, givenFrame) : routeOf(random, parts.frame, card, givenFrame)) : undefined
          if (route) frameRoutes.set(frameLine.key, route)
        }
        const input: SceneInput = { ...plain, routes, frameRoutes }
        const reference = JSON.parse(JSON.stringify(sceneOfView(workspace, view, input)))
        // The icon library's titles of the icons on the cards, a code element's language's too.
        const icons = Object.fromEntries((reference.cards as { icons: string[] }[]).flatMap((card) => card.icons).map((name) => [name, `Icon ${name}`]))
        const answer = core.sceneOfView({
          workspace,
          view,
          input: { hidden, notesHidden, ...(perspective && { perspective }), labelMeasure: CORPUS_MEASURE, routes: Object.fromEntries(routes), frameRoutes: Object.fromEntries(frameRoutes), iconTitles: icons, locked },
        })
        compared++
        const differs = firstDifference(answer, reference)
        if (differs && said.length < 5) said.push(`${file} ${view}: ${differs}`)
      }
    }
    expect(said, `of ${compared} compared`).toEqual([])
    console.info(`scenes with a reader's choices: ${JSON.stringify({ compared, given: Object.fromEntries(given), givenFrame: Object.fromEntries(givenFrame) })}`)
    expect(compared).toBeGreaterThan(5_000)
    // Routes of each kind given often enough, to lines and to the frame: half of the fewest on 2026-12-22 (474 and 74).
    for (const [counts, floor] of [[given, 230], [givenFrame, 35]] as const) for (const kind of ['laid', 'stale', 'bare']) expect(counts.get(kind) ?? 0, kind).toBeGreaterThan(floor)
  }, 900_000)

  // What the corpus never shows (the model's tests make these without applyEvent): cases of SysML
  // with a subject and without, and UML connectors of no kind beside an assembly and a delegation.
  it('draws as the reference what the corpus has none of: SysML cases and their subjects, a connector of no kind', () => {
    const made = (events: WorkspaceEvent[]) => events.reduce(applyEvent, emptyWorkspace())
    const id = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id
    const box = (name: string, details: object): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name, details } as WorkspaceEvent)
    const cases = made([
      box('Drive', { sysml: { metaclass: 'UseCaseUsage', subject: { name: 'vehicle', type: 'Vehicle' } } }),
      box('Check range', { sysml: { metaclass: 'AnalysisCaseUsage' } }),
      box('Verify brakes', { sysml: { metaclass: 'VerificationCaseDefinition', subject: { name: 'brakes' }, objective: 'Stops in 40 m.' } }),
      box('Driver', { sysml: { metaclass: 'ActorUsage', type: 'Person' } }),
    ])
    const unsubjected = made([box('Drive', { sysml: { metaclass: 'UseCaseUsage' } }), box('Park', { sysml: { metaclass: 'UseCaseDefinition' } })])
    let structure = made([
      { type: 'viewNotationSet', view: ROOT_VIEW_ID, notation: 'umlComponent' },
      box('Shop', { uml: { metaclass: 'Component' } }),
      box('Store', { uml: { metaclass: 'Component' } }),
      box('Bank', { uml: { metaclass: 'Component' } }),
    ])
    const plainOnly = made([
      { type: 'viewNotationSet', view: ROOT_VIEW_ID, notation: 'umlComponent' },
      box('Shop', { uml: { metaclass: 'Component' } }),
      box('Store', { uml: { metaclass: 'Component' } }),
    ])
    const plainConnected = applyEvent(plainOnly, { type: 'connected', view: ROOT_VIEW_ID, from: id(plainOnly, 'Shop'), to: id(plainOnly, 'Store'), label: 'reads', uml: { metaclass: 'Connector' } })
    structure = applyEvent(structure, { type: 'connected', view: ROOT_VIEW_ID, from: id(structure, 'Shop'), to: id(structure, 'Store'), uml: { metaclass: 'Connector' } })
    structure = applyEvent(structure, { type: 'connected', view: ROOT_VIEW_ID, from: id(structure, 'Shop'), to: id(structure, 'Bank'), uml: { metaclass: 'Connector', kind: 'assembly' } })
    const labelSize = (text: string) => ({ width: 7 * text.length, height: 16 })
    const reference = (workspace: Workspace) =>
      JSON.parse(JSON.stringify(sceneOfView(workspace, ROOT_VIEW_ID, { reader: { hidden: new Set(), notesHidden: false }, labelSize, routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(workspace), iconTitle: (name) => name, locked: false }))) as { key: Record<string, Record<string, unknown> | undefined> }
    const crafted = { cases, unsubjected, structure, plainConnected }
    // Each reaches what it is for in the reference's key.
    expect(reference(cases).key.sysml?.subjects).toBe(true)
    expect(reference(unsubjected).key.sysml?.subjects).toBe(false)
    expect(reference(structure).key.structure).toEqual(expect.arrayContaining(['connector', 'assembly']))
    expect(reference(plainConnected).key.structure).toEqual(expect.arrayContaining(['connector']))
    for (const [name, workspace] of Object.entries(crafted)) {
      const answer = core.sceneOfView({ workspace, view: ROOT_VIEW_ID, input: { labelMeasure: CORPUS_MEASURE } })
      expect(firstDifference(answer, reference(workspace)), name).toBeUndefined()
    }
  })

  it('draws as the reference at the edges the corpus never reaches: a sticky note under a perspective, a card touching the frame', async () => {
    const labelSize = (text: string) => ({ width: 7 * text.length, height: 16 })
    const plain = (workspace: Workspace, perspective?: TagGroup): SceneInput => ({ reader: { hidden: new Set(), notesHidden: false, perspective }, labelSize, routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(workspace), iconTitle: (name) => name, locked: false })
    const compare = (workspace: Workspace, view: string, perspective?: TagGroup) => {
      const reference = JSON.parse(JSON.stringify(sceneOfView(workspace, view, plain(workspace, perspective))))
      const answer = core.sceneOfView({ workspace, view, input: { labelMeasure: CORPUS_MEASURE, ...(perspective && { perspective }) } })
      return { reference, differs: firstDifference(answer, reference) }
    }

    // A perspective fades what has none of its tags, but never a sticky note.
    const box = (name: string, details?: object): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name, ...(details && { details }) } as WorkspaceEvent)
    let ws = [box('Shop'), box('Store'), box('Remember the audit', { shape: 'stickyNote' })].reduce(applyEvent, emptyWorkspace())
    ws = applyEvent(ws, { type: 'objectTagged', object: ws.model.objects[0]!.id, group: 'Team', tag: 'Payments' })
    const seen = compare(ws, ROOT_VIEW_ID, ws.tags![0]!)
    const faded = (seen.reference.cards as { name: string; faded?: boolean }[]).filter((card) => card.faded).map((card) => card.name)
    expect(faded).toEqual(['Store'])
    expect(seen.differs).toBeUndefined()

    // A card whose edge lies on the frame's has no line to it drawn: the engine takes no cards that touch.
    const files = readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()
    let touched = 0
    for (const file of files) {
      const lines = createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })
      for await (const line of lines) {
        if (line === '' || touched >= 20) continue
        const { workspace, view } = JSON.parse(line) as { workspace: Workspace; view: string }
        const found = workspace.views.find((one) => one.id === view)
        if (!found) continue
        const parts = viewPartsOf(workspace, view, plain(workspace))
        const frameLine = parts.frameLines[0]
        const card = frameLine && parts.boxes.get(frameLine.other)
        if (!parts.frame || !card || !(frameLine.other in found.positions)) continue
        // Its right edge on the frame's left, its top on the frame's top.
        const at = found.positions[frameLine.other]!
        const to = { x: at.x + parts.frame.x - (card.x + card.width), y: at.y + parts.frame.y - card.y }
        const moved: Workspace = { ...workspace, views: workspace.views.map((one) => (one === found ? { ...one, positions: { ...one.positions, [frameLine.other]: to } } : one)) }
        const after = viewPartsOf(moved, view, plain(moved))
        const now = after.boxes.get(frameLine.other)!
        if (!after.frame || now.x + now.width !== after.frame.x || now.y !== after.frame.y) continue
        // The line to it is no longer drawn.
        expect(after.frameLines.some((one) => one.other === frameLine.other && one.key === frameLine.key)).toBe(false)
        touched++
        expect(compare(moved, view).differs, `${file} ${view}`).toBeUndefined()
      }
    }
    expect(touched).toBe(20)
  }, 300_000)

  // The corpus's flows drawn as sequences are all on views of no box: here one inside a box, its
  // parts framed together between those outside, a reply, a label wider than its columns' gap.
  it('draws a flow drawn as a sequence inside a box as the reference does, its parts framed together', () => {
    const play = (events: WorkspaceEvent[], ws: Workspace) => events.reduce(applyEvent, ws)
    const inside = 'inside-OnlineShop'
    let ws = play(
      [
        { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Customer' },
        { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Online Shop' },
        { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Bank' },
      ],
      emptyWorkspace(),
    )
    ws = play(
      [
        { type: 'objectAdded', view: inside, kind: 'container', name: 'Web App' },
        { type: 'objectAdded', view: inside, kind: 'container', name: 'API' },
        { type: 'objectPlaced', view: inside, object: 'Customer' },
        { type: 'objectPlaced', view: inside, object: 'Bank' },
        { type: 'connected', view: inside, from: 'Customer', to: 'WebApp', label: 'Uses' },
        { type: 'connected', view: inside, from: 'WebApp', to: 'API', label: 'Calls' },
        { type: 'connected', view: inside, from: 'API', to: 'Bank', label: 'Charges' },
        { type: 'flowAdded', view: inside, name: 'Checkout' },
      ],
      openView(ws, inside),
    )
    const flow = ws.views.at(-1)!.id
    const [uses, calls, charges] = ws.model.connections.map((c) => c.id)
    ws = play(
      [
        { type: 'flowStepAdded', view: flow, connection: uses!, text: 'Submits the cart', technology: 'HTTPS' },
        { type: 'flowStepAdded', view: flow, connection: charges!, text: 'Charges the card of the customer for the whole of the order', technology: 'HTTPS' },
        { type: 'flowStepAdded', view: flow, connection: calls!, text: 'Places the order' },
        { type: 'flowStepAdded', view: flow, connection: uses!, text: 'Shows the order', reverse: true },
        { type: 'objectAdded', view: flow, kind: 'box', name: 'Ask the bank first', details: { shape: 'stickyNote' } },
        { type: 'flowStyleSet', view: flow, style: 'sequence' },
      ],
      openView(ws, flow),
    )
    const labelSize = (text: string) => ({ width: 7 * text.length, height: 16 })
    for (const hidden of [[], ['Customer']]) {
      const reference = JSON.parse(JSON.stringify(sceneOfView(ws, flow, { reader: { hidden: new Set(hidden), notesHidden: false }, labelSize, routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(ws), iconTitle: (name) => name, locked: false })))
      // It is what it is for: a frame, lifelines, a reply dashed, the parts between Bank and Customer.
      expect(reference.boundary).toBeDefined()
      expect(reference.lifelines).toHaveLength(4)
      const middles = (reference.lifelines as { x: number }[]).map((l) => l.x)
      expect(middles[0]! < reference.boundary.x && reference.boundary.x + reference.boundary.width < middles[3]!).toBe(true)
      expect(reference.connectors.filter((c: { line?: string }) => c.line === 'dashed')).toHaveLength(1)
      const answer = core.sceneOfView({ workspace: ws, view: flow, input: { hidden, labelMeasure: CORPUS_MEASURE } })
      expect(firstDifference(answer, reference), `hidden ${hidden}`).toBeUndefined()
    }
  })

  // The corpus's interactions (#116, slice 3) never reach these: fragments nested past the depth
  // their inset stops shrinking at, break and critical, a fragment that says what it covers, a
  // sticky note beside the lifelines, a lifeline whose card is not on the view; a timing diagram's
  // calls, replies, creates, destroys, a time constraint, a value too long for its span and a
  // lifeline not on the view; SysML's event occurrences on a sequence view, of the messages and
  // those its boxes declare, nested boxes' too.
  describe('draws the interactions the corpus has none of as the reference does', () => {
    const play = (events: WorkspaceEvent[], ws: Workspace) => events.reduce(applyEvent, ws)
    const labelSize = (text: string) => ({ width: 7 * text.length, height: 16 })
    type Drawn = { connectors: { line?: string; points: unknown[] }[]; cards: { name: string }[]; lifelines?: unknown[]; interaction?: { fragments: { depth: number; operator: string; text?: string }[]; activations: { box: { x: number } }[]; destroyed: unknown[]; events: { name: string; y: number }[] }; timing?: { bands: { id: string; style: string; changes: unknown[] }[]; constraints: { to?: number }[]; axis: { ticks: unknown[] } }; key: Record<string, unknown> & { interaction?: { messages: string[]; events?: boolean }; timing?: Record<string, boolean> } }
    /** The reference's scene and the core's, the workspace first checked as the model checks a saved one. */
    const compare = (ws: Workspace, view: string, hidden: string[] = []): Drawn => {
      validateWorkspace(ws)
      const opened = openView(ws, view)
      const reference = JSON.parse(JSON.stringify(sceneOfView(opened, view, { reader: { hidden: new Set(hidden), notesHidden: false }, labelSize, routes: new Map(), frameRoutes: new Map(), decisions: decisionCounts(opened), iconTitle: (name) => name, locked: false })))
      const answer = core.sceneOfView({ workspace: ws, view, input: { hidden, labelMeasure: CORPUS_MEASURE } })
      expect(firstDifference(answer, reference), `${view} hidden ${hidden}`).toBeUndefined()
      return reference
    }
    const interactionOf = (ws: Workspace, view: string): Interaction => ws.interactions![ws.views.find((v) => v.id === view)!.interaction!]!
    const ids = (ws: Workspace, view: string) => interactionMessages(interactionOf(ws, view)).map((m) => m.id)
    /** The workspace with the interaction of `view` changed. */
    const withInteraction = (ws: Workspace, view: string, change: (interaction: Interaction) => Interaction): Workspace => {
      const id = ws.views.find((v) => v.id === view)!.interaction!
      return { ...ws, interactions: { ...ws.interactions, [id]: change(ws.interactions![id]!) } }
    }
    /** The workspace without the card `object` on `view`. */
    const without = (ws: Workspace, view: string, object: string): Workspace => ({ ...ws, views: ws.views.map((v) => (v.id === view ? { ...v, positions: Object.fromEntries(Object.entries(v.positions).filter(([id]) => id !== object)) } : v)) })
    const systems = (...names: string[]): WorkspaceEvent[] => names.map((name) => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name }))

    it('a sequence diagram: nested activations, a destroy, fragments five deep, break, critical, par over what it says it covers, a ref, a sticky note', () => {
      let ws = play([...systems('Shop', 'Bank', 'Store', 'Log'), { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Pay', lifelines: ['Shop', 'Bank', 'Store', 'Log'] }], emptyWorkspace())
      const view = ws.views.at(-1)!.id
      const message = (kind: string, from: string, to: string, text: string): WorkspaceEvent => ({ type: 'messageAdded', view, kind, from, to, text } as WorkspaceEvent)
      ws = play(
        [
          message('sync', 'Shop', 'Bank', 'charge()'),
          message('sync', 'Shop', 'Bank', 'hold()'),
          message('async', 'Bank', 'Bank', 'check the limits of the card()'),
          message('reply', 'Bank', 'Shop', 'held'),
          message('reply', 'Bank', 'Shop', 'charged'),
          message('create', 'Shop', 'Log', 'new'),
          message('sync', 'Shop', 'Store', 'reserve()'),
          message('destroy', 'Shop', 'Store', 'drop'),
          message('async', 'Shop', 'Store', 'late'),
          message('destroy', 'Shop', 'Log', 'close'),
          message('sync', 'Store', 'Bank', 'left open'),
          { type: 'objectAdded', view, kind: 'box', name: 'Mind the bank', details: { shape: 'stickyNote' } } as WorkspaceEvent,
        ],
        openView(ws, view),
      )
      const [, , check, , , , reserve, drop] = ids(ws, view)
      const around = (operator: string, messages: string[], guard?: string): WorkspaceEvent => ({ type: 'fragmentAdded', view, operator, operands: [{ ...(guard && { guard }), messages }] } as WorkspaceEvent)
      ws = play(
        [
          around('opt', [check!], 'over the limit'),
          around('loop', [check!]),
          around('break', [check!], 'a guard far wider than the lifelines it stands between'),
          around('critical', [check!]),
          around('alt', [check!], 'deepest'),
          { type: 'fragmentAdded', view, operator: 'par', operands: [{ guard: 'first', messages: [reserve!] }, { guard: 'second', messages: [drop!] }], covers: ['Shop', 'Store'] },
          { type: 'fragmentAdded', view, operator: 'ref', operands: [], text: 'Audit trail' },
        ],
        ws,
      )
      const drawn = compare(ws, view)
      // It shows what it is for.
      expect(Math.max(...drawn.interaction!.fragments.map((f) => f.depth))).toBe(4)
      expect(drawn.interaction!.fragments.map((f) => f.operator)).toEqual(expect.arrayContaining(['break', 'critical', 'par', 'ref']))
      expect(drawn.interaction!.destroyed).toHaveLength(1)
      expect(new Set(drawn.interaction!.activations.map((a) => a.box.x)).size).toBeGreaterThan(2)
      expect(drawn.cards.map((card) => card.name)).toContain('Mind the bank')
      expect(drawn.lifelines).toHaveLength(4)
      expect(drawn.key.interaction!.messages).toEqual(['sync', 'async', 'create', 'destroy'])
      compare(ws, view, ['Bank'])

      // A lifeline whose card is not on the view: its messages run to nowhere, as the reference draws them.
      const taken = without(ws, view, 'Bank')
      const gone = compare(taken, view)
      expect(gone.lifelines).toHaveLength(3)
      expect(gone.connectors.some((c) => c.points.some((p) => (p as { x: unknown }).x === null))).toBe(true)

      // Activations that cross: the one closed first opened last, and is drawn after the other.
      let crossing = play([...systems('Shop', 'Bank', 'Store'), { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Cross', lifelines: ['Shop', 'Bank', 'Store'] }], emptyWorkspace())
      const cross = crossing.views.at(-1)!.id
      crossing = play(
        [
          { type: 'messageAdded', view: cross, kind: 'sync', from: 'Shop', to: 'Bank', text: 'charge()' },
          { type: 'messageAdded', view: cross, kind: 'sync', from: 'Shop', to: 'Store', text: 'reserve()' },
          { type: 'messageAdded', view: cross, kind: 'reply', from: 'Store', to: 'Shop', text: 'reserved' },
          { type: 'messageAdded', view: cross, kind: 'reply', from: 'Bank', to: 'Shop', text: 'charged' },
        ],
        openView(crossing, cross),
      )
      const crossed = compare(crossing, cross)
      const xs = crossed.interaction!.activations.map((a) => a.box.x)
      expect(xs).toHaveLength(2)
      expect(xs[0]!).toBeLessThan(xs[1]!)
    })

    it('a timing diagram: calls, replies, creates and destroys at their times, a time constraint, a value too long for its span, a lifeline not on the view', () => {
      let ws = play([...systems('Shop', 'Bank', 'Store', 'Log'), { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Pay', lifelines: ['Shop', 'Bank', 'Store', 'Log'] }], emptyWorkspace())
      const view = ws.views.at(-1)!.id
      const message = (kind: string, from: string, to: string, text: string, at?: number): WorkspaceEvent => ({ type: 'messageAdded', view, kind, from, to, text, ...(at !== undefined && { at }) } as WorkspaceEvent)
      ws = play(
        [
          { type: 'viewNotationSet', view, notation: 'umlTiming' },
          message('create', 'Shop', 'Store', 'new', 1),
          message('sync', 'Shop', 'Bank', 'charge()', 2),
          message('reply', 'Bank', 'Shop', 'charged', 3),
          message('async', 'Bank', 'Bank', 'check()', 5),
          message('async', 'Store', 'Shop', 'at its row'),
          message('async', 'Shop', 'Log', 'to what is not on the view', 4),
          message('destroy', 'Shop', 'Store', 'drop', 9),
          { type: 'timelineStyled', view, lifeline: 'Bank', style: 'value' },
          { type: 'stateChangeAdded', view, lifeline: 'Shop', at: 0, state: 'idle' },
          { type: 'stateChangeAdded', view, lifeline: 'Shop', at: 2, state: 'busy' },
          { type: 'stateChangeAdded', view, lifeline: 'Shop', at: 7, state: 'idle' },
          { type: 'stateChangeAdded', view, lifeline: 'Shop', at: 33, state: 'busy' },
          { type: 'stateChangeAdded', view, lifeline: 'Bank', at: 0, state: 'ready' },
          { type: 'stateChangeAdded', view, lifeline: 'Bank', at: 1, state: 'a value far too long for its span' },
          { type: 'stateChangeAdded', view, lifeline: 'Bank', at: 1.5, state: 'x' },
          { type: 'stateChangeAdded', view, lifeline: 'Log', at: 12, state: 'late' },
          { type: 'timeConstraintAdded', view, lifeline: 'Shop', from: 0, to: 3, text: '{0..3}' },
          { type: 'timeConstraintAdded', view, lifeline: 'Store', from: 4, text: 't = 4' },
          { type: 'timeConstraintAdded', view, lifeline: 'Log', from: 1, to: 400, text: '{1..400}' },
        ],
        openView(ws, view),
      )
      const all = compare(ws, view)
      expect(all.timing!.bands.map((band) => band.id)).toEqual(['Shop', 'Bank', 'Store', 'Log'])
      // Ticks 50 apart up to 450, for a time of 400.
      expect(all.timing!.axis.ticks).toHaveLength(10)
      const drawn = compare(without(ws, view, 'Log'), view)
      // It shows what it is for.
      expect(drawn.timing!.bands.map((band) => band.id)).toEqual(['Shop', 'Bank', 'Store'])
      expect(drawn.timing!.constraints.some((c) => c.to === undefined)).toBe(true)
      expect(drawn.connectors.filter((c) => c.line === 'dashed')).toHaveLength(2)
      expect(drawn.key.replies).toBe(true)
      expect(drawn.key.interaction!.messages).toEqual(['sync', 'async', 'create', 'destroy'])
      expect(drawn.key.timing).toEqual({ states: true, values: true, constraints: true })
      // Ticks 5 apart up to 35, for a time of 33.
      expect(drawn.timing!.axis.ticks).toHaveLength(8)
      compare(without(ws, view, 'Log'), view, ['Shop'])
    })

    it("SysML's sequence view: the event occurrences of its messages and those its boxes declare, nested boxes' too; a UML sequence diagram of it only the messages'", () => {
      const part = (name: string, view = ROOT_VIEW_ID): WorkspaceEvent => ({ type: 'objectAdded', view, kind: 'box', name, details: { sysml: { metaclass: 'PartUsage' } } } as WorkspaceEvent)
      let ws = play([part('Driver'), part('Car')], emptyWorkspace())
      const [driver, car] = ws.model.objects.map((o) => o.id)
      ws = play([part('engine start', `inside-${car}`)], ws)
      const engine = ws.model.objects.find((o) => o.name === 'engine start')!
      expect(engine.parent).toBe(car)
      ws = play([part('part', `inside-${engine.id}`)], ws)
      const inner = ws.model.objects.find((o) => o.name === 'part')!
      expect(inner.parent).toBe(engine.id)
      ws = play([{ type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Start', lifelines: [driver!, car!], notation: 'sysmlSequence' }], ws)
      const view = ws.views.at(-1)!.id
      ws = play(
        [
          { type: 'messageAdded', view, kind: 'sync', from: driver!, to: car!, text: 'start of StartCmd' },
          { type: 'messageAdded', view, kind: 'async', from: car!, to: car!, text: 'warm' },
          { type: 'messageAdded', view, kind: 'reply', from: car!, to: driver!, text: 'started' },
        ],
        openView(ws, view),
      )
      const events = [{ fromEvent: 'pressed', toEvent: 'ignited' }, { toEvent: 'done' }, { fromEvent: 'started' }]
      ws = withInteraction(ws, view, (interaction) => ({ ...interaction, fragments: interaction.fragments.map((f, i) => ({ ...f, sysml: events[i] })) }))
      const declared: Record<string, string[]> = {
        [driver!]: ['event occurrence waiting;'],
        [car!]: ['event occurrence started;', 'action honk;', "then event occurrence 'stopped engine' : Stop { }", 'event occurrence ignited;', 'event occurrence started;', 'event occurrence done;'],
        [engine.id]: ['event occurrence sparked;'],
        [inner.id]: ['event occurrence turned;', 'event occurrence x::y;'],
      }
      ws = { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (declared[o.id] ? { ...o, sysml: { ...o.sysml!, unmapped: declared[o.id] } } : o)) } }
      const drawn = compare(ws, view)
      // It shows what it is for: every one of them, the nested boxes' by the way down to them.
      expect(drawn.interaction!.events.map((e) => e.name).sort()).toEqual(
        ['done', 'ignited', 'pressed', 'started', 'stopped engine', 'waiting', "'engine start'.sparked", "'engine start'.'part'.turned"].sort(),
      )
      expect(drawn.key.interaction!.events).toBe(true)
      const uml = compare({ ...ws, views: ws.views.map((v) => (v.id === view ? { ...v, notation: 'umlSequence' as const } : v)) }, view)
      expect(uml.interaction!.events.map((e) => e.name).sort()).toEqual(['done', 'ignited', 'pressed', 'started'])
    })
  })
})
