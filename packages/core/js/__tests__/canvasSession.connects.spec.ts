// Lines drawn from cards in seeded sessions (src/session/connect.rs, #119, lookWorld.ts): before each
// step of them a line is drawn from a card, the hand goes here and there with it, and it is let go, or
// its end is picked from what "Connect to…" lists. Which card takes it is held to Vue Flow with a
// handle as large as each card, what it makes to apps/web's session/connect.ts.
import { isDeepStrictEqual } from 'node:util'
import { expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { Point, WorkspaceEvent } from '@drillgram/model'
import { framedOf } from '../../../../apps/web/src/scene/frames'
import { lineDrawn } from '../../../../apps/web/src/session/connect'
import type { LineDropped, LineHeld } from '../index'
import { corpusViews, oneOf, seeded } from './canvasWorld'
import type { Random } from './canvasWorld'
import { partsOf } from './lookModel'
import { client, core, labelSize, played, text } from './lookWorld'
import type { Side } from './lookWorld'
import { below, counted, printed } from './sideBySide'
import type { Counts } from './sideBySide'

/** The fewest cases of each kind: a little under half of what ran on 2026-12-23, never lowered. */
const LINES = { 'a card in a frame selected': 870, 'a frameLine let go': 20, 'a frameLine selected': 160, 'a item let go': 51, 'a item selected': 320, 'a line back on its card': 3_800, 'a line let go': 77, 'a line of no card': 9_100, 'a line over a card': 10_000, 'a line over no card': 5_000, 'a line selected': 640, 'a line still on its card': 6_400, 'a line that makes a refusal': 910, 'a line that makes line': 11_000, 'a line that makes message': 1_600, 'a line that makes nothing': 860, 'a line that makes step': 91, 'a list of cards': 2_100, 'a selection fades': 2_300, 'a step or a selection fades': 600, 'a view opened': 440, 'a view opened again': 180, 'all of the selection gone': 230, 'brought into sight': 320, 'cards selected on both views': 73, 'group of several': 1_400, 'leaveOff of several': 810, 'let go: a step back': 22, 'let go: event': 5_100, 'let go: kept': 1_700, 'let go: message': 790, 'let go: no line': 3_000, 'let go: nothing': 3_900, 'let go: refused': 490, 'let go: step': 49, 'look add': 650, 'look band': 670, 'look camera': 670, 'look centre': 660, 'look clear': 340, 'look fit': 670, 'look frameLine': 100, 'look group': 690, 'look item': 220, 'look line': 670, 'look near': 660, 'look pan': 660, 'look press': 1_300, 'look reveal': 680, 'look select': 960, 'look zoom': 650, 'move of several': 1_300, 'no list of cards': 860, 'not whole after a fit': 68, 'resize of several': 1_400, 'seen already': 350, 'sessions: a flow in a card': 18, 'sessions: attached': 18, 'sessions: flow': 18, 'sessions: groups': 18, 'sessions: inside a box': 18, 'sessions: interaction': 18, 'sessions: many cards': 18, 'sessions: many views': 18, 'sessions: nested': 17, 'sessions: nested groups': 18, 'sessions: notes': 18, 'sessions: ports': 18, 'sessions: sequence': 7, 'sessions: tags': 1, 'sessions: timing': 18, 'set lens': 580, 'set locked': 170, 'set notesHidden': 280, 'set platform': 190, 'set view': 270, 'several cards selected': 1_900, 'some of the selection gone': 130, 'tool add_box': 330, 'tool add_box refused': 22, 'tool delete_boxes': 280, 'tool delete_boxes refused': 57, 'tool delete_fragment': 2, 'tool delete_message': 18, 'tool delete_relationships': 210, 'tool delete_relationships refused': 180, 'tool delete_state_change': 14, 'tool delete_time_constraint': 1, 'tool group_boxes': 68, 'tool group_boxes refused': 74, 'tool leave_off_view': 86, 'tool leave_off_view refused': 100, 'tool move_history': 490, 'tool move_history refused': 230, 'tool open_view': 540, 'tool open_view refused': 36, 'tool tag_box': 150, 'tool tag_box refused': 24, 'whole after a fit': 930 }

it('draws lines as the web does through seeded sessions', () => {
  const besides = (seed: number) => {
    const lines = seeded(seed + 411)
    return (side: Side) => lineOf(lines, side)
  }
  return played('connects', LINES, { apart: 29, steps: 60, besides })
}, 1_800_000)

/** The fewest lines of each kind on the views of the corpus: a little under half, never lowered. */
const CORPUS = { event: 13_000, message: 800, nothing: 700, refused: 480, step: 20 }

it('says of every view of the corpus what a line makes, or why nothing, as the web does', async () => {
  const random = seeded(147)
  const counts: Counts = {}
  const said: string[] = []
  for await (const { name, workspace, view } of corpusViews()) {
    const handle = core.sessions.open({ base: workspace })
    if (typeof handle !== 'number') throw new Error(`${name}: ${JSON.stringify(handle)}`)
    core.sessions.set(handle, { view })
    const { cards, opened } = openedIn(handle)
    for (let nth = 0; nth < Math.min(cards.length, 6); nth++) {
      const [from, to] = [oneOf(random, cards), oneOf(random, cards)]
      const [ours, theirs] = [core.sessions.connected(handle, { card: from, onto: to }, undefined, client.measure), lineDrawn(opened, from, to)]
      if (text(ours) !== text(theirs) && said.length < 5) said.push(`${name}, ${from} to ${to}: ${text(ours)}, the web ${text(theirs)}`)
      counted(counts, Object.keys(theirs)[0] ?? 'nothing')
    }
    core.sessions.free(handle)
  }
  printed('lines on the corpus', counts)
  expect(said).toEqual([])
  expect(below(counts, CORPUS)).toEqual([])
}, 600_000)

/** What a session shows, for the web's functions, and its cards. */
function openedIn(handle: number) {
  const shown = core.sessions.shown(handle)
  return { cards: partsOf(shown, labelSize).cards.map((card) => card.id), opened: { workspace: shown.workspace, view: shown.workspace.views.find((one) => one.id === shown.view)! } }
}

it('refuses in words a line between two cards of a SysML view that shows none of the parts of its box', () => {
  let ws = emptyWorkspace()
  for (const name of ['Views', 'Wheel', 'Seat']) ws = addObject(ws, ROOT_VIEW_ID, 'box', name)
  const [scope, wheel, seat] = ws.model.objects.map((object) => object.id) as [string, string, string]
  const [root] = ws.views
  const { [scope]: _, ...positions } = root!.positions
  const view = { ...root!, id: 'exposing', name: 'partsView', scope, sysml: { metaclass: 'ViewUsage' as const }, positions }
  const handle = core.sessions.open({ base: { ...ws, views: [root!, view] } }) as number
  core.sessions.set(handle, { view: view.id })
  const { cards, opened } = openedIn(handle)
  expect(cards).toEqual([wheel, seat])
  expect(framedOf(opened.workspace, view.id)).toBeUndefined()
  const refused = 'Cards outside the frame are connected on a diagram they are on, not here.'
  expect(lineDrawn(opened, wheel, seat)).toEqual({ refused })
  expect(core.sessions.connected(handle, { card: wheel, onto: seat }, undefined, client.measure)).toEqual({ refused })
  const over = opened.view.positions[seat]!
  expect(core.sessions.connect(handle, { card: wheel, to: { x: over.x + 50, y: over.y + 50 }, left: true }, client.measure)).toMatchObject({ over: seat, refused })
  core.sessions.free(handle)
})

const CLOCK = '2026-12-23T12:00:00.000Z'

/** A line drawn from a card, by its handle or by "Connect to…", and let go. */
function lineOf(random: Random, { handle, model, counts, wrong, kept }: Side): void {
  const { sessions } = core
  const { cards, boxes, lines } = model.parts()
  const at = Math.floor(random() * cards.length)
  const card = (random() < 0.98 && cards[at]?.id) || 'gone'
  const was = boxes[at] ?? { x: 0, y: 0, width: 220, height: 120 }
  const near = (point: Point, by: number) => ({ x: point.x + (random() - 0.5) * 2 * by, y: point.y + (random() - 0.5) * 2 * by })
  const joined = cards.flatMap(({ id }, nth) => (lines.some((line) => (line.from === card && line.to === id) || (line.to === card && line.from === id)) ? [boxes[nth]!] : []))
  /** On a card it is joined with already, on any, beside a small one, at the edge of its own, anywhere. */
  const to = (): Point => {
    if (joined.length > 0 && random() < 0.2) {
      const other = oneOf(random, joined)
      return { x: other.x + random() * other.width, y: other.y + random() * other.height }
    }
    const small = boxes.filter((box) => box.width < 60 || box.height < 60)
    const other = small.length > 0 && random() < 0.3 ? oneOf(random, small) : oneOf(random, boxes.length > 0 ? boxes : [was])
    const middle = { x: other.x + other.width / 2, y: other.y + other.height / 2 }
    const roll = random()
    if (roll < 0.4) return { x: other.x + random() * other.width, y: other.y + random() * other.height }
    if (roll < 0.65) return near(middle, 26)
    if (roll < 0.9) return near({ x: was.x + oneOf(random, [0, 0.5, 1]) * was.width, y: was.y + oneOf(random, [0, 0.5, 1]) * was.height }, 16)
    return near(middle, 900)
  }
  const before = kept.now()
  const clock = random() < 0.35 ? CLOCK : undefined
  let answer: ReturnType<typeof sessions.connected>
  let theirs: LineDropped | null
  if (random() < 0.2) {
    const [listed, theirList] = [sessions.connectTargets(handle, card, client.measure), model.connectTargets(card)]
    if (text(listed) !== text(theirList)) wrong(`"Connect to…" on ${card} lists ${text(listed)}, the model ${text(theirList)}`)
    counted(counts, theirList ? 'a list of cards' : 'no list of cards')
    if (!theirList || theirList.length === 0) return
    const onto = random() < 0.95 ? oneOf(random, theirList).id : 'gone'
    theirs = model.lineMade(onto === 'gone' ? undefined : { source: card, target: onto })
    answer = sessions.connected(handle, { card, onto }, clock, client.measure)
  } else {
    const hand = model.lineFrom(card)
    let last = { card, to: to(), left: false }
    // A px from where it went down the mouse draws nothing yet: that is the client's to wait for.
    while (Math.hypot(last.to.x - was.x - was.width, last.to.y - was.y - was.height / 2) <= 1) last = { ...last, to: to() }
    for (let step = 1 + Math.floor(random() * 5); step > 0; step--) {
      const shown: LineHeld | null = hand && model.lineTo(card, hand, last.to)
      const ours = sessions.connect(handle, last, client.measure)
      if (text(ours) !== text(shown)) wrong(`a line ${text(last)}: ${text(ours)}, the model ${text(shown)}`)
      countLine(counts, card, shown)
      if (step > 1) last = { card, to: to(), left: shown?.left ?? false }
    }
    theirs = hand && model.lineMade(hand.letGo())
    // Letting go is the last step asked again.
    answer = sessions.connected(handle, last, clock, client.measure)
  }
  const event = theirs?.event as WorkspaceEvent | undefined
  const after = event && applyEvent(before.workspace, event)
  const made = theirs && event && clock ? { line: after!.views.find((view) => view.id === (event as { view: string }).view)!.connections.at(-1) } : theirs
  if (text(answer) !== text(made)) wrong(`a line of ${card} let go: ${text(answer)}, the model ${text(made)}`)
  counted(counts, `let go: ${!theirs ? 'no line' : (Object.keys(theirs)[0] ?? 'nothing')}`)
  if (theirs?.step?.back) counted(counts, 'let go: a step back')
  if (!event || !clock) return kept.unchanged('a line drawn changed the workspace, unasked')
  kept.changed()
  const now = kept.now()
  const entry = now.log[before.cursor] as { event: unknown; at?: string } | undefined
  if (now.cursor !== before.cursor + 1 || text(entry?.event) !== text(event) || entry?.at !== clock) wrong(`a line is kept as ${text(entry)}, the model's change is ${text(event)}`)
  if (!isDeepStrictEqual(now.workspace, JSON.parse(JSON.stringify(after)))) wrong(`${text(event)} leaves another workspace than the model's`)
  counted(counts, 'let go: kept')
  model.settle(sessions.shown(handle))
}

function countLine(counts: Counts, card: string, shown: LineHeld | null): void {
  if (!shown) return counted(counts, 'a line of no card')
  if (shown.over === undefined) return counted(counts, shown.left ? 'a line over no card' : 'a line still on its card')
  counted(counts, shown.over === card ? 'a line back on its card' : 'a line over a card')
  counted(counts, `a line that makes ${shown.makes ?? (shown.refused === undefined ? 'nothing' : 'a refusal')}`)
}
