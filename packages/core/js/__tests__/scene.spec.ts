// What a view shows, in the core against the reference (#116, stage 2.4 of #105): every view of
// the scene corpus (`pnpm scene:record` in apps/web: every view of every example and of every
// workspace of the core's corpus, with `sceneOfView`'s answer recorded under the corpus's fixed
// measures) drawn by the core gives the same scene, as canonical JSON. A view of a family the core
// does not draw yet answers "not ported" and is counted, not compared; the families left are
// listed in SCENE_NOT_PORTED (src/scene/mod.rs) and may only go.
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, decisionCounts, emptyWorkspace, openView } from '@drillgram/model'
import type { TagGroup, Workspace, WorkspaceEvent } from '@drillgram/model'
import { sceneOfView, viewPartsOf } from '../../../../apps/web/src/scene/scene'
import type { SceneInput } from '../../../../apps/web/src/scene/scene'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'

const SCENES = fileURLToPath(new URL('../../corpus/scenes', import.meta.url))

/** The families of views the core does not draw yet (`SCENE_NOT_PORTED` in src/scene/mod.rs): this list only shrinks. */
const NOT_PORTED = ['interaction']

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

/** A path with its list positions left out: where differences of one kind gather. */
const pathKind = (said: string) => said.split(':')[0]!.replace(/\[\d+\]/g, '[]')

describe('the scene of a view (#116)', () => {
  it('draws every view of the scene corpus as the reference does, or says which family it does not draw yet', async () => {
    expect(existsSync(SCENES), 'the scene corpus is recorded: pnpm scene:record in apps/web').toBe(true)
    const files = readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()
    let compared = 0
    const unported = new Map<string, number>()
    const differing = new Map<string, { count: number; first: string }>()
    for (const file of files) {
      const lines = createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })
      for await (const line of lines) {
        if (line === '') continue
        const { workspace, view, scene } = JSON.parse(line) as { workspace: unknown; view: string; scene: unknown }
        const answer = core.sceneOfView({ workspace, view, input: { labelMeasure: CORPUS_MEASURE } })
        if (typeof answer === 'object' && answer !== null && 'unported' in answer) {
          const why = String((answer as { unported: string }).unported)
          unported.set(why, (unported.get(why) ?? 0) + 1)
          continue
        }
        compared++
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
  }, 900_000)

  it('draws as the reference with what the reader hides and looks through, a lock, and the engine\'s routes', async () => {
    const random = seeded(116)
    const files = readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()
    let compared = 0
    const said: string[] = []
    for (const file of files) {
      const lines = createInterface({ input: createReadStream(join(SCENES, file), 'utf8'), crlfDelay: Infinity })
      for await (const line of lines) {
        if (line === '' || random() > 0.04) continue
        const { workspace, view } = JSON.parse(line) as { workspace: Workspace; view: string }
        const found = workspace.views.find((one) => one.id === view)
        if (!found || found.interaction !== undefined) continue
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
          if (from && to && random() < 0.7) routes.set(line.id, routeBetween(from, to))
        }
        const frameRoutes = new Map<string, RouteGiven>()
        for (const frameLine of parts.frameLines) {
          const card = parts.boxes.get(frameLine.other)
          if (parts.frame && card && random() < 0.7) frameRoutes.set(frameLine.key, frameLine.inwards ? routeBetween(card, parts.frame) : routeBetween(parts.frame, card))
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
    expect(compared).toBeGreaterThan(500)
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
        if (!found || found.interaction !== undefined) continue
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
})
