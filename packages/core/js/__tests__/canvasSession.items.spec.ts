// Messages and state changes dragged by hand in sessions (src/session/item_drag.rs, #119): on every
// sequence and timing diagram of the corpus some are taken, held here and there and let go. Where they
// land and what that changes is held to apps/web's session/itemDrag.ts, on the model's layout.
import { isDeepStrictEqual } from 'node:util'
import { expect, it } from 'vitest'
import { applyEvent } from '@drillgram/model'
import type { Point, Workspace, WorkspaceEvent } from '@drillgram/model'
import { itemMoved, messageDropped, timeDropped } from '../../../../apps/web/src/session/itemDrag'
import type { DraggedItem } from '../../../../apps/web/src/session/itemDrag'
import type { ItemDropped, ItemHeld } from '../index'
import { corpusViews, oneOf, seeded } from './canvasWorld'
import type { Random } from './canvasWorld'
import { partsOf } from './lookModel'
import { client, core, labelSize, text } from './lookWorld'
import { below, counted, printed } from './sideBySide'
import type { Counts } from './sideBySide'

/** The fewest cases of each kind: a little under half of what ran on 2026-12-23, never lowered. */
const ITEMS = { 'held: between two rows': 160, 'held: locked': 190, 'held: message of umlSequence': 1_340, 'held: message of umlTiming': 250, 'held: none there': 460, 'held: stateChange of umlTiming': 560, 'kept: message of umlSequence': 72, 'kept: message of umlTiming': 28, 'kept: stateChange of umlTiming': 32, 'let go: message of umlSequence moved': 140, 'let go: message of umlSequence pressed': 140, 'let go: message of umlSequence where it was': 230, 'let go: message of umlTiming moved': 53, 'let go: message of umlTiming pressed': 31, 'let go: message of umlTiming where it was': 14, 'let go: none': 260, 'let go: refused': 5, 'let go: stateChange of umlTiming moved': 78, 'let go: stateChange of umlTiming pressed': 64, 'let go: stateChange of umlTiming where it was': 79 }

const CLOCK = '2026-12-23T12:00:00.000Z'
type Parts = ReturnType<typeof partsOf>

/** What the hand can take on the view. */
const itemsOf = ({ interaction, timing }: Parts): DraggedItem[] => [
  ...(interaction?.messages ?? timing?.messages ?? []).map(({ id }) => ({ type: 'message' as const, id })),
  ...(timing?.bands ?? []).flatMap((band) => band.changes.map(({ id }) => ({ type: 'stateChange' as const, id }))),
]

/** What the layers of the web show and do with it: up and down over the rows, or along the time. */
function heldBy({ interaction, timing }: Parts, item: DraggedItem, from: Point, to: Point): ItemHeld | null {
  if (interaction) {
    if (item.type !== 'message' || !interaction.messages.some((m) => m.id === item.id)) return null
    const by = to.y - from.y
    return { by: { x: 0, y: by }, ...messageDropped(interaction.messages, item.id, by) }
  }
  const there = (item.type === 'message' ? timing?.messages : timing?.bands.flatMap((band) => band.changes))?.find((one) => one.id === item.id)
  if (!timing || !there) return null
  const by = to.x - from.x
  return { by: { x: by, y: 0 }, ...timeDropped(timing.scale, there.at, by) }
}

it('drags the messages and the state changes of every interaction of the corpus as the web does', async () => {
  const random = seeded(107)
  const counts: Counts = {}
  const said: string[] = []
  const wrong = (what: string) => void (said.length < 5 && said.push(what))
  for await (const { name, workspace, view } of corpusViews()) {
    const drawn = workspace.views.find((one) => one.id === view)
    if (!drawn?.interaction) continue
    const handle = core.sessions.open({ base: workspace })
    if (typeof handle !== 'number') throw new Error(`${name}: ${JSON.stringify(handle)}`)
    core.sessions.set(handle, { view })
    for (let nth = drawn.notation === 'umlTiming' ? 15 : 3; nth > 0; nth--) dragged(random, handle, counts, (what) => wrong(`${name}: ${what}`))
    core.sessions.free(handle)
  }
  printed('items dragged', counts)
  expect(said).toEqual([])
  expect(below(counts, ITEMS)).toEqual([])
}, 600_000)

function dragged(random: Random, handle: number, counts: Counts, wrong: (what: string) => void): void {
  const { sessions } = core
  const locked = random() < 0.08
  sessions.set(handle, { locked })
  const parts = partsOf(sessions.shown(handle), labelSize)
  const items = itemsOf(parts)
  const item: DraggedItem = items.length > 0 && random() < 0.96 ? oneOf(random, items) : { type: oneOf(random, ['message', 'stateChange'] as const), id: 'gone' }
  const drawing = parts.interaction ? 'umlSequence' : 'umlTiming'
  const kind = `${item.type} of ${drawing}`
  const from = { x: Math.round(random() * 900), y: Math.round(random() * 600) }
  const rows = parts.interaction?.messages ?? []
  const own = rows.find((m) => m.id === item.id)
  /** Not at all, a little, a row or a tick or so, far; right between two rows. */
  const to = (): Point => {
    const upper = Math.floor(random() * (rows.length - 1))
    if (own && rows.length > 1 && random() < 0.15) {
      counted(counts, 'held: between two rows')
      return { x: from.x, y: from.y + (rows[upper]!.y + rows[upper + 1]!.y) / 2 - own.y }
    }
    const by = oneOf(random, [0, 5, 60, 60, 200, 2_000])
    return { x: from.x + (random() - 0.5) * 2 * by, y: from.y + (random() - 0.5) * 2 * by }
  }
  let last = from
  let held: ItemHeld | null = null
  for (let step = 1 + Math.floor(random() * 4); step > 0; step--) {
    last = to()
    held = locked ? null : heldBy(parts, item, from, last)
    const ours = sessions.dragItem(handle, { item, from, to: last }, client.measure)
    if (text(ours) !== text(held)) wrong(`${kind} ${item.id} held ${text({ from, to: last })}: ${text(ours)}, the web ${text(held)}`)
    counted(counts, held ? `held: ${kind}` : locked ? 'held: locked' : 'held: none there')
  }
  const before = sessions.state(handle)
  const clock = random() < 0.5 ? CLOCK : undefined
  const view = before.workspace.views.find((one) => one.id === before.view)!
  const { event, refused }: { event?: WorkspaceEvent; refused?: string } = held?.lands === undefined ? {} : itemMoved({ workspace: before.workspace, view }, item, held.lands)
  const after: Workspace | undefined = event && applyEvent(before.workspace, event)
  const theirs: ItemDropped | null = held && (refused !== undefined ? { refused } : event ? (clock ? { moved: after !== before.workspace } : { event }) : held.press ? { press: true } : {})
  const ours = sessions.dropItem(handle, { item, from, to: last }, clock, client.measure)
  if (text(ours) !== text(theirs)) wrong(`${kind} ${item.id} let go: ${text(ours)}, the web ${text(theirs)}`)
  if (event && after === before.workspace) wrong(`${text(event)} changes nothing, and nobody is told`)
  counted(counts, `let go: ${!theirs ? 'none' : theirs.press ? `${kind} pressed` : refused ? 'refused' : event ? `${kind} moved` : `${kind} where it was`}`)
  const now = sessions.state(handle)
  if (!theirs || !('moved' in theirs) || !theirs.moved) {
    if (now.cursor !== before.cursor || !isDeepStrictEqual(now.workspace, before.workspace)) wrong(`${kind} ${item.id} changed the workspace, unasked`)
    return
  }
  const entry = now.log[before.cursor] as { event: unknown; at?: string } | undefined
  if (now.cursor !== before.cursor + 1 || !isDeepStrictEqual(entry?.event, event) || entry?.at !== clock) wrong(`a drop is kept as ${text(entry)}, the web's change is ${text(event)}`)
  if (!isDeepStrictEqual(now.workspace, JSON.parse(JSON.stringify(after)))) wrong(`${text(event)} leaves another workspace than the model's`)
  counted(counts, `kept: ${kind}`)
}
