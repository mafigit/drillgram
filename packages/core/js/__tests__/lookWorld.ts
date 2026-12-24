// What the specs of a session's open view share (canvasSession.*.spec.ts, #119): the core beside the
// small model of the web's (lookModel.ts), and seeded sessions of selecting, moving the camera,
// opening views, changing the workspace, undoing, hiding by the lens. What must hold whatever is
// done: nothing selected that is not on the open view, one kind of thing at a time, the workspace
// and its log as they were.
import { readFile } from 'node:fs/promises'
import { beforeAll, expect } from 'vitest'
import { isPort, isStickyNote } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { labelBox } from '../../../../apps/web/src/components/canvas/labelSize'
import type { Measure } from '../../../../apps/web/src/components/canvas/frameNames'
import { linesOfView } from '../../../../apps/web/src/scene/lines'
import { loadLayoutEngine } from '../../../layout/js/index'
import type { LayoutEngine } from '../../../layout/js/index'
import { loadCore } from '../index'
import type { Core, LookStep, SessionLook, SessionRoom } from '../index'
import { numberOf } from './byName'
import { CANVASES, corpusViews, oneOf, seeded, vueFlow } from './canvasWorld'
import type { Flowing, Random } from './canvasWorld'
import { clientCounting, coreMeasured, nameWidthOf } from './coreMeasure'
import type { RouteGiven } from './coreMeasure'
import { LookModel, textOf } from './lookModel'
import { below, counted, printed } from './sideBySide'
import type { Counts } from './sideBySide'

export let core: Core
export let engine: LayoutEngine
export let flow: Flowing
export let client: ReturnType<typeof clientCounting>
export let labelSize: (text: string) => { width: number; height: number }
export let nameWidth: Measure
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  engine = await loadLayoutEngine(await readFile(new URL('../../../layout/pkg/tidy_layout.wasm', import.meta.url)))
  flow = await vueFlow()
  client = clientCounting(coreMeasured(core))
  const known = new Map<string, { width: number; height: number }>()
  labelSize = (text) => {
    let size = known.get(text)
    if (!size) known.set(text, (size = labelBox(core.text.width('label', text, client.measure))))
    return size
  }
  nameWidth = nameWidthOf(core, client.measure)
})

export const looked = (answer: SessionLook | { unported: string }): SessionLook => {
  if ('unported' in answer) throw new Error(answer.unported)
  return answer
}
export const text = (value: unknown) => JSON.stringify(value, (_, at) => (at instanceof Set ? [...at] : at))

/** The panels over a canvas, as a client says them. */
export function roomOf(random: Random): SessionRoom {
  const some = <T>(value: T, chance: number) => (random() < chance ? value : undefined)
  return JSON.parse(
    JSON.stringify({
      corner: some({ width: 280, height: 220.5 }, 0.3),
      minimap: some({ width: 220, height: 160 }, 0.4),
      key: some({ width: 210, height: 180 }, 0.5),
      controls: some({ width: 170, height: 96 }, 0.4),
      above: some({ width: 200, height: 150 }, 0.3),
      said: some({ width: 0, height: 0 }, 0.3),
      least: some(0.1, 0.1),
    }),
  ) as SessionRoom
}

/** The engine's routes of some lines, each with a place for its label, or none. */
export function routesOf(random: Random, workspace: Workspace, view: string): Record<string, RouteGiven> {
  return Object.fromEntries(
    linesOfView(workspace, view, new Set()).flatMap((line): [string, RouteGiven][] => {
      if (random() < 0.4) return []
      const at = { x: random() * 1200 - 200, y: random() * 900 - 100 }
      return [[line.id, { route: [at, { x: at.x + 90, y: at.y }], ...(random() < 0.8 && { labelAt: at }) }]]
    }),
  )
}

type World = { name: string; workspace: Workspace; view: string }

/** How many views of each family are played. */
const PLAYED = 40

/** One session in the core and in the model, and what is counted and found of the two. */
export interface Side {
  handle: number
  model: LookModel
  counts: Counts
  wrong: (what: string) => void
  kept: Kept
}
interface Played {
  apart: number
  steps: number
  /** What is asked before each step, which draws from streams of its own. */
  besides: (seed: number) => (of: Side) => void
}

/** The workspace and the history a session holds, asked for once from one change of it to the next: nothing in between changes them. */
class Kept {
  private known: { state: CoreState; text: string } | undefined

  constructor(
    private readonly handle: number,
    private readonly wrong: (what: string) => void,
  ) {}

  private ask() {
    const state = core.sessions.state(this.handle)
    return { state, text: textOf(state) }
  }

  now(): CoreState {
    return (this.known ??= this.ask()).state
  }

  /** It was changed on purpose. */
  changed(): void {
    this.known = undefined
  }

  /** It is as it was when it was last changed on purpose, or else that is `wrong`. */
  unchanged(otherwise: string): void {
    const was = this.known
    this.known = this.ask()
    if (was && was.text !== this.known.text) this.wrong(otherwise)
  }
}
type CoreState = ReturnType<Core['sessions']['state']>

/**
 * Seeded sessions of every family of views, printed and held to the fewest of each kind there are to
 * be (`least`); each is `steps` long, drawn by its seed and `apart`, and `besides` is done before each step.
 */
export async function played(title: string, least: Counts, { apart, steps, besides }: Played): Promise<void> {
  // Of the corpus, some views of every family the camera and the selection know. Which ones, and
  // what is drawn for each, comes from its own name alone: a new case of the corpus changes the
  // sessions it is in, not those of all others.
  const pools = new Map<string, { world: World; seed: number }[]>()
  const named = new Map<string, number>()
  for await (const world of corpusViews()) {
    const nth = (named.get(world.name) ?? 0) + 1
    named.set(world.name, nth)
    const view = world.workspace.views.find((one) => one.id === world.view)
    if (!view) continue
    const objects = world.workspace.model.objects.filter((object) => object.id in view.positions)
    const families = [
      view.interaction && (view.notation === 'umlTiming' ? 'timing' : 'interaction'),
      view.flow && (view.flow.style === 'sequence' ? 'sequence' : 'flow'),
      // A flow of the inside of one of its cards goes with the card.
      world.workspace.views.some((one) => one.flow && one.scope !== undefined && Object.hasOwn(view.positions, one.scope)) && 'a flow in a card',
      view.groups?.some((group) => group.parent) ? 'nested groups' : view.groups && 'groups',
      world.workspace.tags && 'tags',
      objects.some(isStickyNote) && 'notes',
      view.attached && 'attached',
      objects.some(isPort) && 'ports',
      view.notation === 'sysmlInterconnection' && 'nested',
      view.scope && view.connections.length > 0 && 'inside a box',
      objects.length > 6 && objects.length < 60 && 'many cards',
      world.workspace.views.length > 3 && 'many views',
    ].filter((family) => typeof family === 'string')
    for (const family of families) {
      const pool = pools.get(family) ?? []
      pools.set(family, pool)
      const seed = numberOf(`${family} ${world.name} ${nth}`)
      // The least of them stay, in their order.
      const at = pool.findIndex((one) => one.seed > seed)
      if (at < 0) pool.push({ world, seed })
      else pool.splice(at, 0, { world, seed })
      pool.splice(PLAYED)
    }
  }
  const counts: Counts = {}
  const said: string[] = []
  for (const [family, pool] of [...pools].sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (const { world, seed } of pool) {
      counted(counts, `sessions: ${family}`)
      runOf(world, counts, said, { random: seeded(seed + apart), steps, beside: besides(seed) })
    }
  }
  printed(title, counts)
  expect(said).toEqual([])
  expect(below(counts, least)).toEqual([])
}

/** One session: opened on the world, then changed and looked at, the core and the model side by side. */
function runOf(world: World, counts: Counts, said: string[], { random, steps, beside }: { random: Random; steps: number; beside: (of: Side) => void }): void {
  const { sessions } = core
  const handle = sessions.open({ base: world.workspace })
  if (typeof handle !== 'number') throw new Error(`${world.name}: ${JSON.stringify(handle)}`)
  sessions.set(handle, { view: world.view })
  const model = new LookModel({ ...sessions.shown(handle), view: 'landscape' }, labelSize, nameWidth, flow, engine)
  model.settle(sessions.shown(handle))
  const did: unknown[] = []
  const wrong = (what: string) => void (said.length < 5 && said.push(`${world.name}: ${what}\n  after ${text(did.slice(-6)).slice(0, 1500)}`))
  const kept = new Kept(handle, wrong)
  for (let step = 0; step < steps && said.length < 5; step++) {
    beside({ handle, model, counts, wrong, kept })
    if (random() < 0.3) {
      const before = sessions.shown(handle)
      const change = changeOf(random, before, model)
      did.push(change)
      if ('set' in change) {
        sessions.set(handle, change.set)
        if (change.set.platform) model.routes = change.set.platform.routes
        counted(counts, `set ${Object.keys(change.set).join(' ')}`)
      } else {
        const answer = sessions.tool(handle, change.name, change.args, { at: '2026-12-22T10:00:00.000Z' }, client.measure)
        counted(counts, `tool ${change.name}${'answer' in answer ? '' : ' refused'}`)
      }
      kept.changed()
      const shown = sessions.shown(handle)
      model.settle(shown)
      if (shown.view !== before.view) counted(counts, shown.left ? 'a view opened again' : 'a view opened')
      const [was, is] = [before.selection, shown.selection]
      if (is.cards.length < was.cards.length) counted(counts, is.cards.length > 0 ? 'some of the selection gone' : 'all of the selection gone')
      else if (is.cards.length > 0 && shown.view !== before.view) counted(counts, 'cards selected on both views')
      for (const kind of ['line', 'frameLine', 'item'] as const) if (was[kind] && !is[kind]) counted(counts, `a ${kind} let go`)
      const [ours, theirs] = [{ camera: shown.camera, left: shown.left, selection: shown.selection }, model.say()]
      if (text(ours) !== text(theirs)) wrong(`shown ${text(ours)}, the model ${text(theirs)}`)
      for (const broken of model.invariants(shown)) wrong(broken)
      continue
    }
    const look = stepOf(random, sessions.shown(handle), model)
    did.push(look)
    kept.now()
    const answer = looked(sessions.look(handle, look, client.measure))
    model.step(look)
    const theirs = model.say()
    counted(counts, `look ${look.do}`)
    if (answer.whole !== undefined) counted(counts, answer.whole ? 'whole after a fit' : 'not whole after a fit')
    if (look.do === 'reveal') counted(counts, answer.whole === undefined ? 'seen already' : 'brought into sight')
    for (const kind of ['line', 'frameLine', 'item'] as const) if (answer.selection[kind]) counted(counts, `a ${kind} selected`)
    if (answer.selection.cards.length > 1) counted(counts, 'several cards selected')
    if (text(answer) !== text(theirs)) wrong(`${look.do}: ${text(answer)}, the model ${text(theirs)}`)
    for (const broken of model.invariants(answer)) wrong(broken)
    kept.unchanged(`${look.do} changed the workspace or its history`)

    const played = random() < 0.2 ? Math.floor(random() * 5) : undefined
    const [focus, theirFocus] = [sessions.focus(handle, played), model.focus(played)]
    if (text(focus) !== text(theirFocus)) wrong(`focus ${text(focus)}, the model ${text(theirFocus)}`)
    if (theirFocus.flowing.size > 0) counted(counts, played === undefined ? 'a selection fades' : 'a step or a selection fades')
    const card = random() < 0.5 ? undefined : oneOf(random, [...model.parts().cards.map((one) => one.id), 'gone'])
    const [acts, theirActs] = [sessions.acts(handle, card), model.acts(card)]
    if (text(acts) !== text(theirActs)) wrong(`acts on ${card}: ${text(acts)}, the model ${text(theirActs)}`)
    for (const [act, on] of Object.entries(theirActs)) if (Array.isArray(on) && on.length > 1) counted(counts, `${act} of several`)
    if (theirActs.grouped) counted(counts, 'a card in a frame selected')
  }
  sessions.free(handle)
}

type Change = { set: { view?: string; lens?: { focus: string[]; hidden: string[]; perspective?: string }; notesHidden?: boolean; locked?: boolean; platform?: { routes: Record<string, RouteGiven> } } } | { name: string; args: unknown }

/** A change of the session: a view opened, the lens, a tool of an agent's, undo and redo. */
function changeOf(random: Random, shown: { workspace: Workspace; view: string; selection: SessionLook['selection'] }, model: LookModel): Change {
  const { workspace, view } = shown
  const open = workspace.views.find((one) => one.id === view)!
  const cards = Object.keys(open.positions)
  const card = () => (shown.selection.cards.length > 0 && random() < 0.6 ? oneOf(random, shown.selection.cards) : cards.length > 0 ? oneOf(random, cards) : 'nobody')
  const { item, line } = shown.selection
  // An item is chosen for a few steps only: what deletes it is tried while it is.
  const roll = item && random() < 0.25 ? 1 : random()
  if (roll < 0.14) return { name: 'open_view', args: random() < 0.6 ? { view_id: oneOf(random, workspace.views).id } : { inside_box_id: card() } }
  if (roll < 0.2) return { set: { view: random() < 0.9 ? oneOf(random, workspace.views).id : 'gone' } }
  if (roll < 0.36) return { name: 'move_history', args: oneOf(random, [{ action: 'undo' }, { action: 'undo' }, { action: 'redo' }, { action: 'go_to', position: Math.floor(random() * 4) }]) }
  if (roll < 0.5) {
    const tags = workspace.tags?.flatMap((group) => group.tags.map((tag) => tag.id)) ?? []
    const perspective = workspace.tags && random() < 0.5 ? oneOf(random, workspace.tags)?.id : undefined
    return { set: { lens: { focus: tags.filter(() => random() < 0.15), hidden: tags.filter(() => random() < 0.25), ...(perspective && { perspective }) } } }
  }
  if (roll < 0.56) return { set: { notesHidden: random() < 0.5 } }
  if (roll < 0.6) return { set: { locked: random() < 0.4 } }
  if (roll < 0.64) return { set: { platform: { routes: routesOf(random, workspace, view) } } }
  if (roll < 0.72) return { name: 'add_box', args: { name: random() < 0.95 ? 'New' : ' ', kind: 'box', at: { x: Math.round(random() * 1000), y: Math.round(random() * 800) } } }
  if (roll < 0.8) return { name: 'delete_boxes', args: { box_ids: [card()] } }
  if (roll < 0.84) return { name: 'leave_off_view', args: { box_ids: [card()] } }
  if (roll < 0.88) return { name: 'tag_box', args: { box_id: card(), group: 'Team', tag: oneOf(random, ['Red', 'Blue']) } }
  if (roll < 0.91) return { name: 'group_boxes', args: { box_ids: cards.filter(() => random() < 0.4), name: 'Ours' } }
  if (item?.type === 'message') return { name: 'delete_message', args: { message_id: item.id } }
  if (item?.type === 'fragment') return { name: 'delete_fragment', args: { fragment_id: item.id } }
  if (item?.type === 'constraint') return { name: 'delete_time_constraint', args: { constraint_id: item.id } }
  if (item?.type === 'stateChange') return { name: 'delete_state_change', args: { state_change_id: item.id } }
  const drawn = model.parts().lines
  return { name: 'delete_relationships', args: { relationship_ids: [line ?? (drawn.length > 0 ? oneOf(random, drawn).id : 'gone')] } }
}

/** A look at it: the camera moved or something selected, mostly what is there. */
function stepOf(random: Random, shown: { selection: SessionLook['selection']; camera: SessionLook['camera'] }, model: LookModel): LookStep {
  const parts = model.parts()
  const ids = parts.cards.map((card) => card.id)
  const canvas = oneOf(random, Object.values(CANVASES))
  const card = () => (ids.length > 0 && random() < 0.95 ? oneOf(random, ids) : 'gone')
  const some = () => ids.filter(() => random() < 0.4)
  const room = random() < 0.6 ? roomOf(random) : undefined
  const messages = [...(parts.interaction?.messages ?? []), ...(parts.timing?.messages ?? [])]
  const items = [
    ...messages.map(({ id }) => ({ type: 'message' as const, id })),
    ...(parts.interaction?.fragments ?? []).map(({ id }) => ({ type: 'fragment' as const, id })),
    ...(parts.timing?.constraints ?? []).map(({ id }) => ({ type: 'constraint' as const, id })),
    ...(parts.timing?.bands.flatMap((band) => band.changes) ?? []).map(({ id }) => ({ type: 'stateChange' as const, id })),
  ]
  // An item of a family the view has none of is no item of it.
  if (items.length > 0 && random() < 0.35) return { do: 'item', item: random() < 0.9 ? oneOf(random, items) : { ...oneOf(random, items), type: oneOf(random, ['message', 'fragment', 'constraint', 'stateChange'] as const) } }
  if (parts.frameLines.length > 0 && random() < 0.12) return { do: 'frameLine', line: random() < 0.9 ? oneOf(random, parts.frameLines).key : 'gone' }
  const steps: (() => LookStep)[] = [
    () => ({ do: 'camera', camera: { x: random() * 800 - 400, y: random() * 600 - 300, zoom: 0.1 + random() * 1.9 } }),
    () => ({ do: 'zoom', canvas, ...oneOf(random, [{}, { by: 1 / 1.2 }, { to: random() * 3 }]), ...(random() < 0.5 && { at: { x: random() * canvas.width, y: random() * canvas.height } }), ...(random() < 0.3 && { narrow: true }) }),
    () => ({ do: 'pan', by: { x: random() * 200 - 100, y: random() * 200 - 100 } }),
    () => ({ do: 'fit', canvas, ...(room && { room }) }),
    () => ({ do: 'centre', canvas, card: card() }),
    () => ({
      do: 'reveal',
      canvas,
      card: card(),
      ...(room && { room }),
      ...(random() < 0.3 && { whole: true }),
      ...(random() < 0.2 && { fitted: true }),
      ...(random() < 0.4 && { panels: [{ x: 0, y: canvas.height - 200, width: 200, height: 200 }] }),
      ...(random() < 0.5 && { title: { x: 0, y: 0, width: 300, height: 48 } }),
    }),
    () => ({ do: 'near', canvas, cards: random() < 0.8 ? some() : ['gone'], bottom: oneOf(random, [80, 240]), ...(random() < 0.3 && { most: 1.4 }), ...(random() < 0.3 && { narrow: true }) }),
    () => ({ do: 'select', cards: random() < 0.9 ? [...some()].reverse() : ['gone', card()] }),
    () => ({ do: 'add', cards: random() < 0.9 ? some() : ['gone'] }),
    () => ({ do: 'press', card: card(), ...(random() < 0.5 && { several: true }) }),
    () => ({ do: 'press', card: shown.selection.cards.length > 0 ? oneOf(random, shown.selection.cards) : card(), several: random() < 0.7 }),
    () => ({ do: 'band', band: { x: random() * canvas.width * 0.5, y: random() * canvas.height * 0.5, width: random() * canvas.width, height: random() * canvas.height } }),
    () => ({ do: 'group', group: random() < 0.95 && parts.view.groups?.length ? oneOf(random, parts.view.groups).id : 'gone', ...(random() < 0.5 && { besides: true }) }),
    () => ({ do: 'line', line: parts.lines.length > 0 && random() < 0.95 ? oneOf(random, parts.lines).id : 'gone' }),
    () => (random() < 0.5 ? { do: 'clear' } : { do: 'select', cards: ids }),
  ]
  return oneOf(random, steps)()
}
