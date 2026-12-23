// Cards dragged in seeded sessions (src/session/drag.rs, #119, lookWorld.ts): before each step of them
// a card, or all that are selected, taken by one, held here and there, and let go, or moved by a
// step of the keyboard, on the layout engine of each.
import { isDeepStrictEqual } from 'node:util'
import { it } from 'vitest'
import { applyEvent } from '@drillgram/model'
import type { Point, Workspace, WorkspaceEvent } from '@drillgram/model'
import type { CardsDropped, CardsHeld } from '../index'
import { oneOf, seeded } from './canvasWorld'
import type { Random } from './canvasWorld'
import type { LookModel } from './lookModel'
import { client, core, played, text } from './lookWorld'
import type { Side } from './lookWorld'
import { counted } from './sideBySide'
import type { Counts } from './sideBySide'

/** The fewest cases of each kind: a little under half of what ran on 2026-12-23, never lowered. */
const DRAGS = { 'a card in a frame selected': 870, 'a drag of a lifeline': 1_400, 'a drag of one': 10_800, 'a drag of several': 2_700, 'a drag of what does not move': 6_500, 'a drag: a note over a card': 110, 'a drag: among groups': 3_100, 'a drag: equal gaps': 230, 'a drag: in line': 1_400, 'a drag: inside a box': 5_000, 'a drag: inside an enclosure': 280, 'a drag: lands elsewhere': 2_200, 'a drag: something along': 1_000, 'a frameLine let go': 6, 'a frameLine selected': 80, 'a item let go': 60, 'a item selected': 350, 'a line let go': 32, 'a line selected': 300, 'a selection fades': 920, 'a step of cards': 2_400, 'a step of what does not move': 1_100, 'a step or a selection fades': 250, 'a view opened': 410, 'a view opened again': 190, 'all of the selection gone': 250, 'brought into sight': 290, 'cards selected on both views': 55, 'dropped: a lifeline where it was': 930, 'dropped: as it was': 1_000, 'dropped: kept': 3_100, 'dropped: lifelineMoved': 150, 'dropped: locked': 1_800, 'dropped: not moved': 2_500, 'dropped: noteAttached': 41, 'dropped: objectsMoved': 7_700, 'dropped: others glide too': 490, 'dropped: refused': 100, 'dropped: several moved': 1_400, 'group of several': 1_400, 'leaveOff of several': 830, 'look add': 670, 'look band': 640, 'look camera': 630, 'look centre': 680, 'look clear': 330, 'look fit': 620, 'look frameLine': 46, 'look group': 670, 'look item': 250, 'look line': 670, 'look near': 650, 'look pan': 660, 'look press': 1_200, 'look reveal': 630, 'look select': 1_000, 'look zoom': 640, 'move of several': 1_300, 'not whole after a fit': 78, 'resize of several': 1_400, 'seen already': 330, 'sessions: a flow in a card': 18, 'sessions: attached': 18, 'sessions: flow': 18, 'sessions: groups': 18, 'sessions: inside a box': 18, 'sessions: interaction': 18, 'sessions: many cards': 18, 'sessions: many views': 18, 'sessions: nested': 16, 'sessions: nested groups': 18, 'sessions: notes': 18, 'sessions: ports': 18, 'sessions: sequence': 7, 'sessions: tags': 1, 'sessions: timing': 18, 'set lens': 610, 'set locked': 170, 'set notesHidden': 260, 'set platform': 170, 'set view': 240, 'several cards selected': 1_900, 'some of the selection gone': 110, 'tool add_box': 330, 'tool add_box refused': 18, 'tool delete_boxes': 290, 'tool delete_boxes refused': 64, 'tool delete_fragment': 3, 'tool delete_message': 19, 'tool delete_relationships': 85, 'tool delete_relationships refused': 300, 'tool delete_state_change': 15, 'tool delete_time_constraint': 4, 'tool group_boxes': 63, 'tool group_boxes refused': 63, 'tool leave_off_view': 72, 'tool leave_off_view refused': 87, 'tool move_history': 510, 'tool move_history refused': 190, 'tool open_view': 540, 'tool open_view refused': 39, 'tool tag_box': 140, 'tool tag_box refused': 34, 'whole after a fit': 830 }

it('drags cards as the web does through seeded sessions, on the layout engine of each', () => {
  const besides = (seed: number) => {
    const drags = seeded(seed + 137)
    return (side: Side) => dragOf(drags, side)
  }
  return played('drags', DRAGS, { apart: 23, steps: 60, besides })
}, 1_800_000)

/** Cards dragged by one of them, or moved by a step of the keyboard, and let go. */
function dragOf(random: Random, { handle, model, counts, wrong, kept }: Side): void {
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
  const before = kept.now()
  let after: Workspace | undefined
  const made = (event: WorkspaceEvent) => {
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
    theirs = held ? model.drop(held, undefined, made) : undefined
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
    theirs = now ? model.drop(now, card, made) : undefined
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
  if (!after || !clock) return kept.unchanged('a card dragged changed the workspace, unasked')
  kept.changed()
  const now = kept.now()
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
