// How a session's open view is looked at (src/session/look.rs, #119): its camera and what is
// selected on it, beside a small model of the web's (lookModel.ts). A fit of every view of the
// scene corpus as the web shows it, its labels where the engine's routes put them; seeded sessions
// of selecting, moving the camera, opening views, changing the workspace, undoing, hiding by the
// lens; and what must hold whatever is done: nothing selected that is not on the open view, one
// kind of thing at a time, the workspace and its log as they were.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { beforeAll, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, emptyWorkspace, enclosingOf, ensureViewInside, groupCards, isPort, isStickyNote, openView } from '@drillgram/model'
import type { ElementKind, Point, Workspace, WorkspaceEvent } from '@drillgram/model'
import { triedOn } from '../../../../apps/web/src/lib/tried'
import { resizedCard } from '../../../../apps/web/src/components/canvas/cardResize'
import { linesOfView } from '../../../../apps/web/src/scene/lines'
import { loadLayoutEngine } from '../../../layout/js/index'
import type { LayoutEngine } from '../../../layout/js/index'
import { loadCore } from '../index'
import type { CanvasBox, CanvasPoint, CardsDropped, CardsHeld, Core, LookStep, SessionLook, SessionRoom } from '../index'
import { CANVASES, corpusViews, oneOf, seeded, vueFlow } from './canvasWorld'
import type { Flowing, Random } from './canvasWorld'
import { clientCounting, coreFitting, coreMeasured } from './coreMeasure'
import type { RouteGiven } from './coreMeasure'
import { GRIPS, POWER, nextTouch, openOf, pressedOf, pullsOf, sameButForPower, turnOf } from './inputWorld'
import { labelBox } from '../../../../apps/web/src/components/canvas/labelSize'
import { LookModel, fitOf, partsOf, textOf } from './lookModel'
import { below, counted, printed } from './sideBySide'
import type { Counts } from './sideBySide'

let core: Core
let engine: LayoutEngine
let flow: Flowing
let client: ReturnType<typeof clientCounting>
let labelSize: (text: string) => { width: number; height: number }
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
})

const looked = (answer: SessionLook | { unported: string }): SessionLook => {
  if ('unported' in answer) throw new Error(answer.unported)
  return answer
}
const text = (value: unknown) => JSON.stringify(value, (_, at) => (at instanceof Set ? [...at] : at))

/** The panels over a canvas, as a client says them. */
function roomOf(random: Random): SessionRoom {
  const some = <T>(value: T, chance: number) => (random() < chance ? value : undefined)
  return JSON.parse(
    JSON.stringify({
      corner: some({ width: 280, height: 220.5 }, 0.3),
      minimap: some({ width: 220, height: 160 }, 0.4),
      key: some({ width: 210, height: 180 }, 0.5),
      controls: some({ width: 170, height: 96 }, 0.4),
      above: some({ width: 200, height: 150 }, 0.3),
      said: some(0, 0.3),
      least: some(0.1, 0.1),
    }),
  ) as SessionRoom
}

/** The engine's routes of some lines, each with a place for its label, or none. */
function routesOf(random: Random, workspace: Workspace, view: string): Record<string, RouteGiven> {
  return Object.fromEntries(
    linesOfView(workspace, view, new Set()).flatMap((line): [string, RouteGiven][] => {
      if (random() < 0.4) return []
      const at = { x: random() * 1200 - 200, y: random() * 900 - 100 }
      return [[line.id, { route: [at, { x: at.x + 90, y: at.y }], ...(random() < 0.8 && { labelAt: at }) }]]
    }),
  )
}

/** The fewest cases of each kind: a little under half of what ran on 2026-12-23, never lowered. */
const FITS = { 'a part': 630, 'all of it': 8_000, enclosure: 380, fits: 8_600, frame: 3_000, interaction: 390, sequence: 14, timing: 48, 'with a label to the frame': 360, 'with labels': 1_600 }
const SESSIONS = { 'a card in a frame selected': 1_500, 'a frameLine let go': 22, 'a frameLine selected': 210, 'a item let go': 83, 'a item selected': 480, 'a line let go': 36, 'a line selected': 440, 'a new card: in sight': 3_400, 'a new card: inside a box': 2_300, 'a new card: out of sight': 3_800, 'a new card: placed by the diagram': 5_500, 'a pull not taken': 4_400, 'a pull on what is not resized': 13_000, 'a pull taken': 14_000, 'a pull: a size as nearby': 1_600, 'a selection fades': 1_400, 'a step or a selection fades': 380, 'a view opened': 600, 'a view opened again': 520, 'all of the selection gone': 450, 'brought into sight': 570, 'cards selected on both views': 100, 'delete says a card': 6_000, 'delete says a line': 450, 'delete says nothing': 14_000, 'delete says several': 4_300, 'delete: ask': 1_500, 'delete: asks of a flow': 69, 'delete: asks of diagrams': 290, 'delete: asks of parts': 230, 'delete: asks of several': 670, 'delete: asks of steps': 220, 'delete: item': 210, 'delete: leaveOff': 670, 'delete: leaves off some': 190, 'delete: line': 150, 'delete: nothing': 12_000, 'delete: remove': 5_100, 'group of several': 2_300, 'key: addShape': 5_400, 'key: arrange': 870, 'key: closeCard': 150, 'key: closeCorner': 370, 'key: closeIcons': 210, 'key: closeLabel': 130, 'key: comment': 3_400, 'key: commitAhead': 120, 'key: deleteItem': 76, 'key: deleteLine': 490, 'key: deleteSelection': 3_300, 'key: duplicate': 570, 'key: editLine': 240, 'key: goUp': 210, 'key: group': 510, 'key: leaveAhead': 110, 'key: leaveComment': 210, 'key: openCard': 430, 'key: play': 1_400, 'key: redo': 1_900, 'key: search': 2_200, 'key: shortenAhead': 110, 'key: stopAdding': 140, 'key: stopPicking': 210, 'key: typeAhead': 2_500, 'key: undo': 1_200, 'key: whyNoGroup': 59, 'leaveOff of several': 1_300, 'let go: another place too': 4_200, 'let go: as it was': 1_200, 'let go: kept': 2_200, 'let go: not resized': 5_400, 'let go: refused': 610, 'let go: resized': 5_500, 'look add': 1_100, 'look band': 1_100, 'look camera': 1_200, 'look centre': 1_100, 'look clear': 580, 'look fit': 1_100, 'look frameLine': 110, 'look group': 1_100, 'look item': 340, 'look line': 1_100, 'look mark': 1_300, 'look minimap': 5_100, 'look near': 1_100, 'look pan': 1_100, 'look press': 2_300, 'look reveal': 1_100, 'look select': 1_700, 'look touch down': 2_500, 'look touch move': 5_900, 'look touch up': 1_600, 'look wheel': 5_000, 'look zoom': 1_200, 'move of several': 2_100, 'not whole after a fit': 110, 'resize of several': 2_300, 'seen already': 620, 'sessions: a flow in a card': 19, 'sessions: attached': 19, 'sessions: flow': 19, 'sessions: groups': 19, 'sessions: inside a box': 19, 'sessions: interaction': 19, 'sessions: many cards': 19, 'sessions: many views': 19, 'sessions: nested': 17, 'sessions: nested groups': 19, 'sessions: notes': 19, 'sessions: ports': 19, 'sessions: sequence': 7, 'sessions: tags': 1, 'sessions: timing': 19, 'set lens': 1_000, 'set locked': 300, 'set notesHidden': 430, 'set platform': 320, 'set view': 460, 'several cards selected': 3_200, 'some of the selection gone': 190, 'tool add_box': 570, 'tool add_box refused': 29, 'tool delete_boxes': 460, 'tool delete_boxes refused': 110, 'tool delete_fragment': 1, 'tool delete_message': 34, 'tool delete_relationships': 100, 'tool delete_relationships refused': 540, 'tool delete_state_change': 19, 'tool delete_time_constraint': 8, 'tool group_boxes': 100, 'tool group_boxes refused': 110, 'tool leave_off_view': 120, 'tool leave_off_view refused': 170, 'tool move_history': 850, 'tool move_history refused': 350, 'tool open_view': 990, 'tool open_view refused': 97, 'tool tag_box': 240, 'tool tag_box refused': 65, 'whole after a fit': 1_600 }

/** The same of the sessions that drag cards, on 2026-12-23. */
const DRAGS = { 'a card in a frame selected': 870, 'a drag of a lifeline': 1_400, 'a drag of one': 10_800, 'a drag of several': 2_700, 'a drag of what does not move': 6_500, 'a drag: a note over a card': 110, 'a drag: among groups': 3_100, 'a drag: equal gaps': 230, 'a drag: in line': 1_400, 'a drag: inside a box': 5_000, 'a drag: inside an enclosure': 280, 'a drag: lands elsewhere': 2_200, 'a drag: something along': 1_000, 'a frameLine let go': 6, 'a frameLine selected': 80, 'a item let go': 60, 'a item selected': 350, 'a line let go': 32, 'a line selected': 300, 'a selection fades': 920, 'a step of cards': 2_400, 'a step of what does not move': 1_100, 'a step or a selection fades': 250, 'a view opened': 410, 'a view opened again': 190, 'all of the selection gone': 250, 'brought into sight': 290, 'cards selected on both views': 55, 'dropped: a lifeline where it was': 930, 'dropped: as it was': 1_000, 'dropped: kept': 3_100, 'dropped: lifelineMoved': 150, 'dropped: locked': 1_800, 'dropped: not moved': 2_500, 'dropped: noteAttached': 41, 'dropped: objectsMoved': 7_700, 'dropped: others glide too': 490, 'dropped: refused': 100, 'dropped: several moved': 1_400, 'group of several': 1_400, 'leaveOff of several': 830, 'look add': 670, 'look band': 640, 'look camera': 630, 'look centre': 680, 'look clear': 330, 'look fit': 620, 'look frameLine': 46, 'look group': 670, 'look item': 250, 'look line': 670, 'look near': 650, 'look pan': 660, 'look press': 1_200, 'look reveal': 630, 'look select': 1_000, 'look zoom': 640, 'move of several': 1_300, 'not whole after a fit': 78, 'resize of several': 1_400, 'seen already': 330, 'sessions: a flow in a card': 18, 'sessions: attached': 18, 'sessions: flow': 18, 'sessions: groups': 18, 'sessions: inside a box': 18, 'sessions: interaction': 18, 'sessions: many cards': 18, 'sessions: many views': 18, 'sessions: nested': 16, 'sessions: nested groups': 18, 'sessions: notes': 18, 'sessions: ports': 18, 'sessions: sequence': 7, 'sessions: tags': 1, 'sessions: timing': 18, 'set lens': 610, 'set locked': 170, 'set notesHidden': 260, 'set platform': 170, 'set view': 240, 'several cards selected': 1_900, 'some of the selection gone': 110, 'tool add_box': 330, 'tool add_box refused': 18, 'tool delete_boxes': 290, 'tool delete_boxes refused': 64, 'tool delete_fragment': 3, 'tool delete_message': 19, 'tool delete_relationships': 85, 'tool delete_relationships refused': 300, 'tool delete_state_change': 15, 'tool delete_time_constraint': 4, 'tool group_boxes': 63, 'tool group_boxes refused': 63, 'tool leave_off_view': 72, 'tool leave_off_view refused': 87, 'tool move_history': 510, 'tool move_history refused': 190, 'tool open_view': 540, 'tool open_view refused': 39, 'tool tag_box': 140, 'tool tag_box refused': 34, 'whole after a fit': 830 }

type World = { name: string; workspace: Workspace; view: string }

/** A number of a text, as evenly spread as at random and the same in every run. */
const numberOf = (text: string) => createHash('sha1').update(text).digest().readUInt32LE(0)
/** How many views of each family are played. */
const PLAYED = 40

describe("a session's camera and selection in the core (#119)", () => {
  it('fits every view of the scene corpus as the web shows it when it opens', async () => {
    const random = seeded(45)
    const counts: Counts = {}
    const said: string[] = []
    let slowest = 0
    for await (const { name, workspace, view } of corpusViews()) {
      const handle = core.sessions.open({ base: workspace })
      if (typeof handle !== 'number') throw new Error(`${name}: ${JSON.stringify(handle)}`)
      const routes = random() < 0.5 ? routesOf(random, workspace, view) : {}
      core.sessions.set(handle, { view, locked: random() < 0.2, platform: { routes } })
      const parts = partsOf(core.sessions.shown(handle), labelSize, routes)
      for (const canvas of random() < 0.5 ? [CANVASES.phone, CANVASES.desktop] : [CANVASES.upright, CANVASES.lying]) {
        const room = random() < 0.5 ? roomOf(random) : {}
        const from = performance.now()
        const answer = looked(core.sessions.look(handle, { do: 'fit', canvas, room }, client.measure))
        slowest = Math.max(slowest, performance.now() - from)
        const { x, y, zoom, whole } = fitOf(parts, canvas, room)
        counted(counts, 'fits')
        counted(counts, whole ? 'all of it' : 'a part')
        for (const what of ['sequence', 'interaction', 'timing', 'frame', 'enclosure'] as const) if (parts[what]) counted(counts, what)
        if (parts.labels.length > 0) counted(counts, 'with labels')
        if (parts.frameLines.some((line) => line.label)) counted(counts, 'with a label to the frame')
        if (text(answer.camera) !== text({ x, y, zoom }) && said.length < 5) said.push(`${name} at ${canvas.width}: ${text(answer.camera)}, the reference ${text({ x, y, zoom })}`)
      }
      core.sessions.free(handle)
    }
    printed('fits of sessions', { ...counts, 'slowest, ms': Math.round(slowest * 100) / 100 })
    expect(said).toEqual([])
    expect(below(counts, FITS)).toEqual([])
  }, 1_800_000)

  it('looks as the web does through seeded sessions, and never changes the workspace by it', () => played(false, SESSIONS), 1_800_000)

  it('drags cards as the web does through seeded sessions, on the layout engine of each', () => played(true, DRAGS), 1_800_000)
})

/** Seeded sessions of every family of views, looked at or, more of them, with their cards `dragged`. */
async function played(dragged: boolean, least: Counts): Promise<void> {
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
      runOf(seed, world, counts, said, dragged)
    }
  }
  printed(dragged ? 'drags' : 'sessions', counts)
  expect(said).toEqual([])
  expect(below(counts, least)).toEqual([])
}

describe('a card pulled and let go in a session (#119, J68)', () => {
  it('is one change, size and place, and nothing before its text was measured', () => {
    const { sessions } = core
    const handle = sessions.open() as number
    sessions.tool(handle, 'add_box', { name: '\u10e1\u10d0\u10ec\u10e7\u10dd\u10d1\u10d8', at: { x: 400, y: 400 } }, {}, client.measure)
    const card = sessions.shown(handle).workspace.model.objects[0]!.id
    const from = { x: 400, y: 400 }
    const shown = sessions.pull(handle, { card, grip: 'top-left', from, to: { x: 340, y: 371 } }, client.measure)
    expect(shown).toEqual({ x: 340, y: 380, width: 280, height: 140 })
    // A client that measures nothing is asked, and the card is as it was.
    core.text.forget()
    const smaller = { x: 460, y: 400, width: 160, height: 120 }
    expect(() => sessions.resize(handle, card, smaller, '2026-12-22T11:00:00.000Z')).toThrow('a run no font of the core draws')
    expect(sessions.state(handle).length).toBe(1)
    expect(sessions.resize(handle, card, shown as CanvasBox, '2026-12-22T11:00:00.000Z', client.measure)).toEqual({ box: shown, resized: true })
    const { log } = sessions.state(handle)
    expect(log).toHaveLength(2)
    expect(log[1]).toMatchObject({ at: '2026-12-22T11:00:00.000Z', event: { type: 'cardResized', view: 'landscape', object: card, size: { width: 280, height: 140 }, to: { x: 340, y: 380 } } })
    sessions.free(handle)
  })

  it('takes the room its text needs where the core does not lay the text out at a size', () => {
    const { sessions } = core
    const name = '\u8a02\u55ae\u670d\u52d9'
    const large = { width: 400, height: 300 }
    expect(core.text.cardFits({ name, kind: 'box', icons: 0 }, large, client.measure)).toHaveProperty('unported')
    const room = core.text.cardRoom({ name, kind: 'box', icons: 0 }, client.measure)
    if ('unported' in room) throw new Error(room.unported)
    const handle = sessions.open() as number
    sessions.tool(handle, 'add_box', { name, at: { x: 0, y: 0 } }, {}, client.measure)
    const card = sessions.shown(handle).workspace.model.objects[0]!.id
    expect(sessions.resize(handle, card, { x: 0, y: 0, ...large }, '2026-12-22T11:00:00.000Z', client.measure)).toMatchObject({ resized: true })
    const up = (length: number) => Math.ceil(length / 20) * 20
    const least = { x: 0, y: 0, width: up(room.width), height: up(room.height) }
    // Down to that room and no further: a side pulled in more goes back out to it.
    expect(sessions.resize(handle, card, least, undefined, client.measure)).toEqual({ box: least, resized: true })
    expect(sessions.resize(handle, card, { ...least, height: least.height - 40 }, undefined, client.measure)).toEqual({ box: least, resized: true })
    sessions.free(handle)
  })

  // As in cardResize.spec.ts of the web app: the log would take the size and move the other card away.
  const box = (name: string, view: string, x: number, kind: ElementKind = 'box'): WorkspaceEvent => ({ type: 'objectAdded', view, kind, name, at: { x, y: 40 } })
  const placed = (object: string, view: string, x: number): WorkspaceEvent => ({ type: 'objectPlaced', view, object, at: { x, y: 40 } })
  it.each<[string, string, number, WorkspaceEvent[]]>([
    ['the frame of the opened box', 'inside-Shop', 560, [box('Shop', ROOT_VIEW_ID, 40), box('Ann', ROOT_VIEW_ID, 480), box('Pulled', 'inside-Shop', 40), placed('Ann', 'inside-Shop', 640)]],
    ['the frame of a group', ROOT_VIEW_ID, 580, [box('Pulled', ROOT_VIEW_ID, 40), box('Ann', ROOT_VIEW_ID, 640), { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Pulled'], name: 'Team' }]],
    [
      'the boundary of the box around the opened one',
      'inside-Web',
      620,
      [box('Shop', ROOT_VIEW_ID, 40, 'softwareSystem'), box('Ann', ROOT_VIEW_ID, 480, 'person'), box('Web', 'inside-Shop', 40, 'container'), box('Pulled', 'inside-Web', 40, 'component'), placed('Ann', 'inside-Web', 740)],
    ],
  ])('keeps the size of a card that would take %s over another one', (_, view, first, events) => {
    const { sessions } = core
    const base = events.reduce((ws, event) => applyEvent(ws, event), emptyWorkspace())
    const handle = sessions.open({ base }) as number
    sessions.set(handle, { view })
    const at = base.views.find((one) => one.id === view)!.positions['Pulled']!
    const pulled = (width: number) => sessions.resize(handle, 'Pulled', { ...at, width, height: 120 }, undefined, client.measure)
    expect(pulled(first)).toMatchObject({ resized: false, refused: expect.stringMatching(/^"Pulled" would reach into another card/) as string })
    expect(pulled(first - 20)).toMatchObject({ resized: true })
    sessions.free(handle)
  })

  it('lets a card that already stood in the way of the boundary of the box around take another size there', () => {
    const { sessions } = core
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop')
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Payments')
    ws = ensureViewInside(ws, 'Shop')
    ws = addObject(ws, 'inside-Shop', 'container', 'Web')
    ws = addObject(ws, 'inside-Shop', 'container', 'Orders')
    ws = ensureViewInside(ws, 'Web')
    ws = addObject(ws, 'inside-Web', 'component', 'Checkout')
    ws = { ...ws, model: { ...ws.model, connections: [{ id: 'c1', from: 'Checkout', to: 'Orders' }, { id: 'c2', from: 'Checkout', to: 'Payments' }] } }
    ws = openView(ws, 'inside-Web')
    // The boundary of the shop goes around Checkout's frame and Orders, and so over Payments.
    const positions = { Checkout: { x: 40, y: 40 }, Orders: { x: 700, y: 600 }, Payments: { x: 700, y: 40 } }
    ws = { ...ws, views: ws.views.map((view) => (view.id === 'inside-Web' ? { ...view, positions } : view)) }
    expect(enclosingOf(ws, 'inside-Web')).toMatchObject({ members: ['Orders'] })
    const handle = sessions.open({ base: ws }) as number
    sessions.set(handle, { view: 'inside-Web' })
    const larger = { x: 700, y: 40, width: 300, height: 240 }
    expect(sessions.resize(handle, 'Payments', larger, undefined, client.measure)).toEqual({ box: larger, resized: true })
    const { workspace } = sessions.shown(handle)
    const opened = { workspace, view: workspace.views.find((view) => view.id === 'inside-Web')! }
    expect(resizedCard(opened, 'Payments', larger, coreFitting(core, client.measure), (event, view) => triedOn(workspace, event, view)).event).toBeDefined()
    sessions.free(handle)
  })
})

/** A session of some boxes on the Overview, each at its place, open in the core. */
function sessionOf(places: Record<string, Point>, made: (ws: Workspace) => Workspace = (ws) => ws): number {
  let ws = emptyWorkspace()
  for (const name of Object.keys(places)) ws = addObject(ws, ROOT_VIEW_ID, 'box', name, name === 'Idea' ? { shape: 'stickyNote' } : {})
  ws = made({ ...ws, views: ws.views.map((view) => ({ ...view, positions: { ...places } })) })
  const handle = core.sessions.open({ base: ws })
  if (typeof handle !== 'number') throw new Error(JSON.stringify(handle))
  return handle
}
const NOON = '2026-12-22T12:00:00.000Z'

describe('cards dragged and let go in a session (#119, J23, J26, J27)', () => {
  it('land beside the card they are held over, as one change once the client gives its clock', () => {
    const { sessions } = core
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Billing: { x: 603, y: 0 } })
    const drag = { card: 'Billing', from: { x: 700, y: 50 }, to: { x: 700, y: 50 } }
    // Off the grid until now: taken, it goes onto it.
    expect(sessions.drag(handle, drag)).toMatchObject({ cards: [{ card: 'Billing', at: { x: 600, y: 0 } }], lands: { x: 600, y: 0 }, frames: { groups: [] } })
    const over = { ...drag, to: { x: 120, y: 61 } }
    const held = sessions.drag(handle, over) as CardsHeld
    expect(held.cards).toEqual([{ card: 'Billing', at: { x: 20, y: 20 } }])
    const { x, y } = held.lands!
    expect(x >= 240 || y >= 140).toBe(true)
    const dropped = { moved: true, glides: [{ card: 'Billing', from: { x: 20, y: 20 }, to: { x, y } }] }
    expect(sessions.drop(handle, over)).toEqual(dropped)
    expect(sessions.state(handle).log).toEqual([])
    expect(sessions.drop(handle, over, NOON)).toEqual(dropped)
    expect(sessions.state(handle).log).toMatchObject([{ at: NOON, event: { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: 'Billing', to: { x, y } }] } }])
    // Of what does not move nothing is said, and nothing is made.
    expect(sessions.drag(handle, { ...over, card: 'gone' })).toBeNull()
    sessions.set(handle, { locked: true })
    expect(sessions.drag(handle, over)).toBeNull()
    expect(sessions.drop(handle, over, NOON)).toBeNull()
    expect(sessions.state(handle).length).toBe(1)
    sessions.free(handle)
  })

  it('go together by one step of the grid, that of the first, and all go back where a frame would run over another card', () => {
    const { sessions } = core
    const places = { A: { x: 0, y: 0 }, B: { x: 7, y: 300 }, C: { x: 700, y: 0 }, D: { x: 700.6, y: 1200 } }
    const handle = sessionOf(places, (ws) => groupCards(ws, ROOT_VIEW_ID, ['A', 'B'], 'Zone'))
    sessions.look(handle, { do: 'select', cards: ['D', 'B'] })
    const drag = { card: 'D', from: { x: 710, y: 1210 }, to: { x: 2110.4, y: 1210 } }
    const held = sessions.drag(handle, drag) as CardsHeld
    // B at 7 goes to 1400, on the grid; D as far, off it, to whole pixels.
    expect(held).toMatchObject({ cards: [{ card: 'B', at: { x: 1400, y: 300 } }, { card: 'D', at: { x: 2094, y: 1200 } }], frames: { groups: [{ box: { x: -14 } }] } })
    expect(held).not.toHaveProperty('lands')
    // Up beside C: the frame of the zone would run over it.
    const over = { ...drag, to: { x: 2110.4, y: 910 } }
    const said = sessions.drop(handle, over, NOON) as CardsDropped
    expect(said).toMatchObject({ moved: false, refused: 'A frame would run over a card that is not in it there, so the cards stay where they were.' })
    expect(said.glides).toEqual([{ card: 'B', from: { x: 1400, y: 0 }, to: places.B }, { card: 'D', from: { x: 2094, y: 900 }, to: places.D }])
    expect(sessions.state(handle).length).toBe(0)
    // Shift and an arrow key: a step, from where the cards are.
    const step = sessions.drop(handle, { card: 'D', by: { x: 0, y: 20 } }, NOON) as CardsDropped
    expect(step.moved).toBe(true)
    expect(sessions.state(handle).length).toBe(1)
    sessions.free(handle)
  })

  it('take a note along, and a note let go over a card sticks on it', () => {
    const { sessions } = core
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Idea: { x: 600, y: 0 } })
    const drag = { card: 'Idea', from: { x: 610, y: 10 }, to: { x: 17, y: -21 } }
    expect(sessions.drag(handle, drag)).toMatchObject({ lands: { x: 0, y: -40 }, over: 'Shop' })
    expect(sessions.drop(handle, drag, NOON)).toEqual({ moved: true, glides: [] })
    expect(sessions.state(handle).log).toMatchObject([{ event: { type: 'noteAttached', view: ROOT_VIEW_ID, note: 'Idea', object: 'Shop', to: { x: 0, y: -40 } } }])
    const both = { card: 'Shop', from: { x: 5, y: 5 }, to: { x: 105, y: 45 } }
    expect(sessions.drag(handle, both)).toMatchObject({ cards: [{ card: 'Shop', at: { x: 100, y: 40 } }, { card: 'Idea', at: { x: 100, y: 0 } }] })
    sessions.free(handle)
    // Over a card that lies on a larger one it is the smaller's, whichever is drawn first.
    const over = sessionOf({ Small: { x: 40, y: 40 }, Large: { x: 0, y: 0 }, Idea: { x: 900, y: 0 } }, (ws) => ({ ...ws, views: ws.views.map((view) => ({ ...view, sizes: { Large: { width: 800, height: 600 } } })) }))
    expect(sessions.drag(over, { card: 'Idea', from: { x: 900, y: 0 }, to: { x: 40, y: 40 } })).toMatchObject({ over: 'Small' })
    expect(sessions.drag(over, { card: 'Idea', from: { x: 900, y: 0 }, to: { x: 500, y: 400 } })).toMatchObject({ over: 'Large' })
    sessions.free(over)
  })

  // The page runs d3-zoom with one line mended (patches/). A camera of nulls here, or in the seeded
  // sessions, is an install from before that: `pnpm install`.
  it('moves the view with two fingers in one point and keeps its zoom, as the page does', () => {
    const { sessions } = core
    const handle = sessionOf({ A: { x: 0, y: 0 } })
    const model = new LookModel(sessions.shown(handle), labelSize, flow, engine)
    model.settle(sessions.shown(handle))
    const look = (step: LookStep) => {
      const answer = looked(sessions.look(handle, step, client.measure))
      model.step(step)
      // By their text: no number is null there, and `NaN` would be equal to `NaN`.
      expect(text(answer)).toBe(text(model.say()))
      return answer.camera
    }
    const [x, y] = [138.63, 78.87]
    const at = (dx: number, second = dx) => [{ id: 308533597, x: x + dx, y }, { id: 107169207, x: x + second, y }]
    const start = { x: 10, y: 20, zoom: 0.8 }
    look({ do: 'camera', camera: start })
    look({ do: 'touch', what: 'down', fingers: at(0).slice(0, 1) })
    look({ do: 'touch', what: 'down', fingers: at(0) })
    expect(look({ do: 'touch', what: 'move', fingers: at(0) })).toEqual(start)
    const moved = look({ do: 'touch', what: 'move', fingers: at(30) })!
    expect(moved.x).toBeCloseTo(40)
    expect(moved).toMatchObject({ y: expect.closeTo(20) as number, zoom: 0.8 })
    // The next look starts from a camera there is.
    expect(look({ do: 'zoom', canvas: CANVASES.phone, by: 1.2 })!.zoom).toBeCloseTo(0.96)
    // Held anew where they lie, they grow apart as near as it goes, and come back into one point as far as it goes.
    expect(look({ do: 'touch', what: 'move', fingers: at(0, 50) })!.zoom).toBe(2)
    look({ do: 'touch', what: 'up', fingers: [] })
    look({ do: 'touch', what: 'down', fingers: at(0, 50) })
    expect(look({ do: 'touch', what: 'move', fingers: at(0) })!.zoom).toBe(0.2)
    sessions.free(handle)
  })

  /** A drag in a session and by the web's rules, which must say the same. */
  function besideTheWeb(handle: number, card: string, by: CanvasPoint): CardsHeld {
    const { sessions } = core
    const model = new LookModel(sessions.shown(handle), labelSize, flow, engine)
    model.settle(sessions.shown(handle))
    const from = { x: 0, y: 0 }
    const held = model.grab(card, from)!
    const shown = sessions.drag(handle, { card, from, to: by }, client.measure) as CardsHeld
    expect(shown).toEqual(model.drag(card, held.to(by)))
    held.letGo(by)
    return shown
  }

  it('leave a note on a lifeline behind until it is let go, as the web does', () => {
    const { sessions } = core
    const talk = (ws: Workspace) => {
      let now = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Talk', notation: 'umlSequence' } as WorkspaceEvent)
      const { id } = now.views.at(-1)!
      for (const object of ['Shop', 'Bank']) now = applyEvent(now, { type: 'objectPlaced', view: id, object } as WorkspaceEvent)
      now = addObject(now, id, 'box', 'Reminder', { shape: 'stickyNote' })
      return applyEvent(now, { type: 'noteAttached', view: id, note: 'Reminder', object: 'Shop', to: { x: 20, y: 20 } } as WorkspaceEvent)
    }
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Bank: { x: 600, y: 0 } }, talk)
    const view = sessions.state(handle).workspace.views.at(-1)!
    expect(view.attached).toEqual({ Reminder: 'Shop' })
    sessions.set(handle, { view: view.id })
    expect(besideTheWeb(handle, 'Shop', { x: 700, y: 40 }).cards.map(({ card }) => card)).toEqual(['Shop'])
    sessions.free(handle)
  })

  it('that hold a part land right beside where they were: the part goes along and is in no way', () => {
    const { sessions } = core
    // Two steps right, the frame of the group would run over Other; one is free, where the part stood.
    const handle = sessionOf({ Car: { x: 0, y: 0 }, Engine: { x: 40, y: 80 }, Other: { x: 460, y: 0 } }, (ws) => ({
      ...ws,
      model: { ...ws.model, objects: ws.model.objects.map((object) => (object.id === 'Engine' ? { ...object, parent: 'Car' } : object)) },
      views: ws.views.map((view) => ({ ...view, notation: 'sysmlInterconnection' as const, sizes: { Car: { width: 400, height: 300 } }, groups: [{ id: 'g', name: 'Zone', members: ['Car'] }] })),
    }))
    expect(besideTheWeb(handle, 'Car', { x: 40, y: 0 }).lands).toEqual({ x: 20, y: 0 })
    sessions.free(handle)
  })

  it('in the frame of the opened box land where that keeps clear, which no note in it makes larger', () => {
    const { sessions } = core
    const shop = (ws: Workspace) => {
      let now = ensureViewInside(ws, 'Shop')
      const { id } = now.views.at(-1)!
      for (const name of ['Cart', 'Prices']) now = addObject(now, id, 'box', name)
      now = addObject(now, id, 'box', 'Reminder', { shape: 'stickyNote' })
      // Bank stands under the note, not under the frame.
      return { ...now, views: now.views.map((view) => (view.id === id ? { ...view, positions: { Cart: { x: 0, y: 0 }, Prices: { x: 400, y: 0 }, Reminder: { x: 0, y: 640 }, Bank: { x: 0, y: 800 } } } : view)) }
    }
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Bank: { x: 600, y: 0 } }, shop)
    sessions.set(handle, { view: sessions.state(handle).workspace.views.at(-1)!.id })
    // Free there, but the frame would run over Bank: up to where it does not.
    const { x, y } = besideTheWeb(handle, 'Prices', { x: 0, y: 760 }).lands!
    expect(x).toBeGreaterThan(100)
    expect(y).toBeGreaterThan(300)
    expect(y).toBeLessThan(700)
    sessions.free(handle)
  })

  it('ask for the widths of labels no font of the core draws, and change nothing before', () => {
    const { sessions } = core
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Bank: { x: 600, y: 0 } }, (ws) => applyEvent(ws, { type: 'connected', view: ROOT_VIEW_ID, from: 'Shop', to: 'Bank', label: '\u10e1\u10d0\u10ec\u10e7\u10dd\u10d1\u10d8' } as WorkspaceEvent))
    core.text.forget()
    const drag = { card: 'Bank', from: { x: 610, y: 10 }, to: { x: 310, y: 10 } }
    expect(() => sessions.drop(handle, drag, NOON)).toThrow('a run no font of the core draws')
    expect(sessions.state(handle).length).toBe(0)
    expect(sessions.drop(handle, drag, NOON, client.measure)).toMatchObject({ moved: true })
    sessions.free(handle)
  })
})

describe('a port on the frame of the opened box, in a session (#119, J109)', () => {
  it('stands where it is drawn, not where the view has it, for the minimap and for a new card', () => {
    const { sessions } = core
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Checkout', { uml: { metaclass: 'Component' } })
    ws = ensureViewInside(ws, 'Checkout')
    ws = addObject(ws, 'inside-Checkout', 'box', 'orders', { uml: { metaclass: 'Port' } })
    ws = addObject(ws, 'inside-Checkout', 'box', 'Engine')
    ws = addObject(ws, 'inside-Checkout', 'box', 'New')
    // The frame goes round what is shown: with Engine hidden it ends well left of where the port was put.
    ws = {
      ...ws,
      tags: [{ id: 'status', name: 'Status', tags: [{ id: 't1', name: 'Old' }] }],
      model: { ...ws.model, objects: ws.model.objects.map((object) => (object.id === 'Engine' ? { ...object, tags: ['t1'] } : object)) },
      views: ws.views.map((view) => {
        if (view.id !== 'inside-Checkout') return view
        const positions = { orders: { x: 1200, y: 100 }, Engine: { x: 900, y: 40 }, New: { x: 100, y: 40 } }
        return { ...view, positions, groups: [{ id: 'g1', name: 'Way in', members: ['New', 'orders'] }] }
      }),
    }
    const handle = sessions.open({ base: ws }) as number
    sessions.set(handle, { view: 'inside-Checkout', lens: { focus: [], hidden: ['t1'] } })
    const shown = sessions.shown(handle)
    expect(shown.hidden).toEqual(['Engine'])
    const model = new LookModel(shown, labelSize, flow, engine)
    model.settle(shown)
    const port = model.parts().cards.find((card) => card.id === 'orders')!.position
    expect(port.x).toBeLessThan(400)
    const steps: LookStep[] = [
      { do: 'camera', camera: { x: 20, y: 10, zoom: 1 } },
      { do: 'minimap', canvas: CANVASES.phone, map: { width: 180, height: 120 }, by: { x: -25.5, y: 13 } },
    ]
    for (const step of steps) {
      model.step(step)
      expect(sessions.look(handle, step, client.measure)).toEqual(model.say())
    }
    // The frame of the last card and the port ends at the port: the new card goes beside it.
    const event = { type: 'objectAdded', view: 'inside-Checkout', kind: 'box', name: 'Newer' } as WorkspaceEvent
    for (const canvas of Object.values(CANVASES)) for (const added of ['New', 'Engine']) expect(sessions.placeNew(handle, event, { canvas, added }, client.measure)).toEqual(model.placeNew(event, { canvas, added }))
    sessions.free(handle)
  })
})

/** One session: opened on the world, then changed and looked at, the core and the model side by side. */
function runOf(seed: number, world: World, counts: Counts, said: string[], dragged: boolean): void {
  const { sessions } = core
  const handle = sessions.open({ base: world.workspace })
  if (typeof handle !== 'number') throw new Error(`${world.name}: ${JSON.stringify(handle)}`)
  sessions.set(handle, { view: world.view })
  const model = new LookModel({ ...sessions.shown(handle), view: 'landscape' }, labelSize, flow, engine)
  model.settle(sessions.shown(handle))
  const did: unknown[] = []
  const wrong = (what: string) => void (said.length < 5 && said.push(`${world.name}: ${what}\n  after ${text(did.slice(-6)).slice(0, 1500)}`))

  // What is asked later draws from a stream of its own.
  const random = seeded(dragged ? seed + 23 : seed)
  const later = seeded(seed + 7)
  const hands = seeded(seed + 91)
  const drags = seeded(seed + 137)
  for (let step = 0; step < (dragged ? 60 : 100) && said.length < 5; step++) {
    if (dragged) dragOf(drags, handle, model, counts, wrong)
    else {
      asksOf(later, handle, model, counts, wrong)
      handsOf(hands, handle, model, counts, wrong)
    }
    if (random() < 0.3) {
      const change = changeOf(random, sessions.shown(handle), model)
      did.push(change)
      const before = sessions.shown(handle)
      if ('set' in change) {
        sessions.set(handle, change.set)
        if (change.set.platform) model.routes = change.set.platform.routes
        counted(counts, `set ${Object.keys(change.set).join(' ')}`)
      } else {
        const answer = sessions.tool(handle, change.name, change.args, { at: '2026-12-22T10:00:00.000Z' }, client.measure)
        counted(counts, `tool ${change.name}${'answer' in answer ? '' : ' refused'}`)
      }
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
    const before = textOf(sessions.state(handle))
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
    if (textOf(sessions.state(handle)) !== before) wrong(`${look.do} changed the workspace or its history`)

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

/** The wheel, the fingers, a camera mark; then what Delete and a key do with what is selected. */
function asksOf(random: Random, handle: number, model: LookModel, counts: Counts, wrong: (what: string) => void): void {
  const { sessions } = core
  const canvas = oneOf(random, Object.values(CANVASES))
  const roll = random()
  const narrow = random() < 0.3 && { narrow: true }
  const touched = nextTouch(random, model.fingers, canvas, Math.floor(random() * 1e9))
  const look: LookStep | undefined =
    roll < 0.2
      ? { do: 'wheel', canvas, turn: turnOf(random, canvas), ...narrow }
      : roll < 0.6
        ? { do: 'touch', ...touched, ...narrow }
        : roll < 0.65
          ? { do: 'mark', canvas, mark: { x: random() * 900 - 300, y: random() * 900 - 300, zoom: 0.2 + random() } }
          : undefined
  if (look) {
    const answer = looked(sessions.look(handle, look, client.measure))
    model.step(look)
    counted(counts, look.do === 'touch' ? `look touch ${look.what}` : `look ${look.do}`)
    let theirs = model.say()
    if (look.do === 'wheel' && answer.camera && theirs.camera && sameButForPower(answer.camera, theirs.camera)) {
      counted(counts, POWER)
      model.step({ do: 'camera', camera: answer.camera })
      theirs = model.say()
    }
    if (text(answer) !== text(theirs)) wrong(`${text(look)}: ${text(answer)}, the model ${text(theirs)}`)
  }

  const there = model.parts().cards.map((card) => card.id)
  if (random() < 0.8) {
    const given = random() < 0.5 ? undefined : random() < 0.1 ? ['gone'] : [...there].reverse().filter(() => random() < 0.3)
    const left = random() < 0.3
    const [ours, theirs] = [sessions.deletion(handle, given, left), model.deletion(given, left)]
    if (text(ours) !== text(theirs)) wrong(`delete ${text(given)}: ${text(ours)}, the model ${text(theirs)}`)
    counted(counts, `delete: ${theirs === null ? 'nothing' : theirs.do}`)
    if (theirs?.do === 'leaveOff' && theirs.rest.length > 0) counted(counts, 'delete: leaves off some')
    if (theirs?.do === 'ask' && theirs.cards.length > 1) counted(counts, 'delete: asks of several')
    if (theirs?.do === 'ask' && /diagram/.test(theirs.text)) counted(counts, 'delete: asks of diagrams')
    if (theirs?.do === 'ask' && /the flow/.test(theirs.text)) counted(counts, 'delete: asks of a flow')
    if (theirs?.do === 'ask' && /its |their /.test(theirs.text)) counted(counts, 'delete: asks of parts')
    if (theirs?.do === 'ask' && /flow step/.test(theirs.text)) counted(counts, 'delete: asks of steps')
  }
  for (let i = 0; i < 6; i++) {
    const press = pressedOf(random)
    const { where, open } = openOf(random)
    const on = { ...where, ...(random() < 0.1 && { line: 'line' }), ...(random() < 0.4 && { card: there.length > 0 && random() < 0.9 ? oneOf(random, there) : 'gone' }) }
    const [ours, theirs] = [sessions.key(handle, press, on, open), model.key(press, on, open)]
    if (text(ours) !== text(theirs)) wrong(`key ${text({ press, on, open })}: ${text(ours)}, the model ${text(theirs)}`)
    if (theirs.deed) counted(counts, `key: ${theirs.deed.do}`)
  }
}

/** A drag on the minimap, what the button that deletes says, a card pulled at a corner and let go, and where a new card is seen. */
function handsOf(random: Random, handle: number, model: LookModel, counts: Counts, wrong: (what: string) => void): void {
  const { sessions } = core
  const canvas = oneOf(random, Object.values(CANVASES))
  if (random() < 0.2) {
    const look: LookStep = { do: 'minimap', canvas, map: { width: 180, height: 120 }, by: { x: (random() - 0.5) * 80, y: (random() - 0.5) * 60 } }
    const answer = looked(sessions.look(handle, look, client.measure))
    model.step(look)
    const theirs = model.say()
    counted(counts, 'look minimap')
    if (text(answer) !== text(theirs)) wrong(`${text(look)}: ${text(answer)}, the model ${text(theirs)}`)
  }
  const [title, theirTitle] = [sessions.deletionTitle(handle), model.deletionTitle()]
  if (title !== theirTitle) wrong(`the title of delete is ${text(title)}, the model's ${theirTitle}`)
  counted(counts, `delete says ${theirTitle.startsWith('Select') ? 'nothing' : / the line /.test(theirTitle) ? 'a line' : / cards$/.test(theirTitle) ? 'several' : 'a card'}`)
  if (random() < 0.5) placeOf(random, handle, model, counts, wrong, canvas)
  if (random() < 0.5) pullOf(random, handle, model, counts, wrong)
}

function placeOf(random: Random, handle: number, model: LookModel, counts: Counts, wrong: (what: string) => void, canvas: { width: number; height: number }): void {
  const { sessions } = core
  const ids = model.parts().cards.map((card) => card.id)
  const { view } = sessions.shown(handle)
  const kind = oneOf(random, ['box', 'person', 'softwareSystem', 'container', 'component'])
  const event = {
    type: 'objectAdded',
    view: random() < 0.97 ? view : 'gone',
    kind,
    name: 'New',
    ...(random() < 0.15 && { details: { shape: 'stickyNote' } }),
    ...(random() < 0.3 && { size: { width: 220, height: oneOf(random, [160, 300]) } }),
  } as WorkspaceEvent
  const asked = {
    canvas,
    ...(random() < 0.6 && { panels: [{ x: 0, y: canvas.height - 220, width: 220, height: 220 }, { x: canvas.width / 2 - 200, y: canvas.height - 60, width: 400, height: 48 }] }),
    ...(random() < 0.3 && { added: ids.length > 0 && random() < 0.9 ? oneOf(random, ids) : 'gone' }),
  }
  const ours = sessions.placeNew(handle, event, asked, client.measure)
  const theirs = model.placeNew(event, asked)
  if ('unported' in ours) return counted(counts, 'a new card: not ported')
  if (text(ours) !== text(theirs)) wrong(`place ${text({ event, asked })}: ${text(ours)}, the model ${text(theirs)}`)
  counted(counts, `a new card: ${!theirs.at ? 'placed by the diagram' : theirs.unseen ? 'out of sight' : 'in sight'}`)
  if (theirs.at && model.parts().frame) counted(counts, 'a new card: inside a box')
}

function pullOf(random: Random, handle: number, model: LookModel, counts: Counts, wrong: (what: string) => void): void {
  const { sessions } = core
  const fits = coreFitting(core, client.measure)
  const parts = model.parts()
  const at = Math.floor(random() * parts.cards.length)
  const [card, was] = random() < 0.97 && parts.cards[at] ? [parts.cards[at].id, parts.boxes[at]!] : ['gone', { x: 0, y: 0, width: 220, height: 120 }]
  const [grip, from] = [oneOf(random, GRIPS), { x: was.x + random() * was.width, y: was.y + random() * was.height }]
  const held = model.hold(card, grip, from, fits)
  let shown = was
  let to = from
  let changed: { width: boolean; height: boolean } | undefined
  for (to of pullsOf(random, from)) {
    const asked = { card, grip, from, to, ...((shown !== was || random() < 0.5) && { last: shown }) }
    const ours = sessions.pull(handle, asked, client.measure)
    const theirs = held?.to(to) ?? null
    if (text(ours) !== text(theirs)) wrong(`pull ${text(asked)}: ${text(ours)}, the model ${text(theirs)}`)
    if (!theirs) counted(counts, 'a pull on what is not resized')
    else counted(counts, text(theirs) === text(shown) ? 'a pull not taken' : 'a pull taken')
    shown = theirs ?? shown
    const [marks, theirMarks] = [sessions.sameSizes(handle, card, shown, changed), model.sameSizes(card, shown, changed)]
    if (text(marks) !== text(theirMarks)) wrong(`sizes of ${card} at ${text(shown)}: ${text(marks)}, the model ${text(theirMarks)}`)
    if (theirMarks && theirMarks.sizes.length > 0) counted(counts, 'a pull: a size as nearby')
    changed = theirMarks?.changed
  }
  held?.letGo(to)
  // Let go off the grid and further than its text allows, too: another client's resizer may.
  const box = random() < 0.7 ? shown : { x: shown.x - random() * 90, y: shown.y - random() * 60, width: Math.max(1, shown.width + (random() - 0.7) * 200), height: Math.max(1, shown.height + (random() - 0.7) * 160) }
  const before = sessions.state(handle)
  const { said, event } = model.resize(card, box, fits)
  const clock = random() < 0.4 ? '2026-12-22T11:00:00.000Z' : undefined
  const answer = sessions.resize(handle, card, box, clock, client.measure)
  if (text(answer) !== text(said)) wrong(`resize ${card} to ${text(box)}: ${text(answer)}, the model ${text(said)}`)
  counted(counts, !said ? 'let go: not resized' : said.refused ? 'let go: refused' : said.resized ? 'let go: resized' : 'let go: as it was')
  if (event?.type === 'cardResized' && event.to) counted(counts, 'let go: another place too')
  const after = sessions.state(handle)
  if (!event || !clock) {
    if (textOf(after) !== textOf(before)) wrong('a card pulled changed the workspace, unasked')
    return
  }
  const entry = after.log[before.cursor] as { event: unknown; by?: string } | undefined
  if (after.cursor !== before.cursor + 1 || text(entry?.event) !== text(event)) wrong(`resized is kept as ${text(entry)}, the model's change is ${text(event)}`)
  if (!isDeepStrictEqual(after.workspace, JSON.parse(JSON.stringify(applyEvent(before.workspace, event))))) wrong(`${text(event)} leaves another workspace than the model's`)
  counted(counts, 'let go: kept')
  model.settle(sessions.shown(handle))
}

/** Cards dragged by one of them, or moved by a step of the keyboard, and let go. */
function dragOf(random: Random, handle: number, model: LookModel, counts: Counts, wrong: (what: string) => void): void {
  const { sessions } = core
  const parts = model.parts()
  const { locked, selection } = sessions.shown(handle)
  const movable = parts.cards.filter((one) => selection.cards.includes(one.id))
  const at = Math.floor(random() * parts.cards.length)
  const lead = movable.length > 0 && random() < 0.5 ? oneOf(random, movable) : parts.cards[at]
  const card = random() < 0.98 && lead ? lead.id : 'gone'
  const was = parts.boxes[parts.cards.findIndex((one) => one.id === card)] ?? { x: 0, y: 0, width: 220, height: 120 }
  const from = { x: was.x + random() * was.width, y: was.y + random() * was.height }
  /** A little, a good way, onto another card, far away, back. */
  const to = (): Point => {
    const other = oneOf(random, parts.boxes.length > 0 ? parts.boxes : [was])
    const by = oneOf(random, [9, 60, 260, 260, 900])
    if (random() < 0.35) return { x: from.x + other.x - was.x + (random() - 0.5) * 90, y: from.y + other.y - was.y + (random() - 0.5) * 90 }
    return random() < 0.05 ? from : { x: from.x + (random() - 0.5) * 2 * by, y: from.y + (random() - 0.5) * 2 * by }
  }
  const before = sessions.state(handle)
  let after: Workspace | undefined
  const kept = (event: WorkspaceEvent) => {
    const next = applyEvent(before.workspace, event)
    return (after = next === before.workspace ? undefined : next)
  }
  const clock = random() < 0.4 ? '2026-12-22T12:00:00.000Z' : undefined
  let answer: ReturnType<typeof sessions.drop>
  let theirs: ReturnType<LookModel['drop']> | undefined
  let count = 0
  if (random() < 0.25) {
    const by = oneOf(random, [{ x: 20, y: 0 }, { x: -20, y: 0 }, { x: 0, y: 20 }, { x: 0, y: -20 }])
    const held = model.stepped(card, by)
    theirs = held ? model.drop(held, undefined, kept) : undefined
    count = held?.length ?? 0
    answer = sessions.drop(handle, { card, by }, clock, client.measure)
    counted(counts, held ? 'a step of cards' : 'a step of what does not move')
  } else {
    const held = model.grab(card, from)
    let last = from
    let now = held?.to(from)
    for (let step = 1 + Math.floor(random() * 3); step > 0; step--) {
      // A pointer that comes to rest on a point of the grid moves nothing in Vue Flow until it leaves it.
      last = to()
      now = held?.to(last)
      const ours = sessions.drag(handle, { card, from, to: last }, client.measure)
      const shown = now ? model.drag(card, now) : null
      if (text(ours) !== text(shown)) wrong(`drag ${text({ card, from, to: last })}: ${text(ours)}, the model ${text(shown)}`)
      if (!shown || !now) counted(counts, 'a drag of what does not move')
      else countDrag(counts, shown, now.length, now[0]!.at)
    }
    theirs = now ? model.drop(now, card, kept) : undefined
    count = now?.length ?? 0
    held?.letGo(last)
    answer = sessions.drop(handle, { card, from, to: last }, clock, client.measure)
  }
  const said: CardsDropped | null = theirs?.said ?? null
  if (text(answer) !== text(said)) wrong(`drop of ${card}: ${text(answer)}, the model ${text(said)}`)
  const { event } = theirs ?? {}
  counted(counts, !said ? (locked ? 'dropped: locked' : 'dropped: not moved') : said.refused ? 'dropped: refused' : !event ? 'dropped: a lifeline where it was' : said.moved ? `dropped: ${event.type}` : 'dropped: as it was')
  if (said && said.glides.length > count) counted(counts, 'dropped: others glide too')
  if (said?.moved && count > 1) counted(counts, 'dropped: several moved')
  const now = sessions.state(handle)
  if (!after || !clock) {
    if (textOf(now) !== textOf(before)) wrong('a card dragged changed the workspace, unasked')
    return
  }
  const entry = now.log[before.cursor] as { event: unknown; at?: string } | undefined
  if (now.cursor !== before.cursor + 1 || text(entry?.event) !== text(event) || entry?.at !== clock) wrong(`a drop is kept as ${text(entry)}, the model's change is ${text(event)}`)
  if (!isDeepStrictEqual(now.workspace, JSON.parse(JSON.stringify(after)))) wrong(`${text(event)} leaves another workspace than the model's`)
  counted(counts, 'dropped: kept')
  if (now.view !== before.view) wrong('a drop opened another view')
  model.settle(sessions.shown(handle))
}

function countDrag(counts: Counts, shown: CardsHeld, dragged: number, first: Point): void {
  counted(counts, dragged > 1 ? 'a drag of several' : shown.lands ? 'a drag of one' : 'a drag of a lifeline')
  if (shown.lands && (shown.lands.x !== first.x || shown.lands.y !== first.y)) counted(counts, 'a drag: lands elsewhere')
  if (shown.over !== undefined) counted(counts, 'a drag: a note over a card')
  if (shown.cards.length > dragged) counted(counts, 'a drag: something along')
  if (shown.guides.length > 0) counted(counts, 'a drag: in line')
  if (shown.gaps.length > 0) counted(counts, 'a drag: equal gaps')
  if (shown.frames.frame) counted(counts, 'a drag: inside a box')
  if (shown.frames.enclosing) counted(counts, 'a drag: inside an enclosure')
  if (shown.frames.groups.length > 0) counted(counts, 'a drag: among groups')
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
