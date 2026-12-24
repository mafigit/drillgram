// Seeded sessions of a session's open view (src/session/look.rs, #119, lookWorld.ts), and before each
// step of them what is asked of it as it is: the wheel, the fingers, a camera mark, what Delete and
// a key do, a drag on the minimap, a card pulled at a corner, the place of a new card.
import { isDeepStrictEqual } from 'node:util'
import { it } from 'vitest'
import { applyEvent } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import type { LookStep } from '../index'
import { CANVASES, oneOf, seeded } from './canvasWorld'
import type { Random } from './canvasWorld'
import { coreFitting } from './coreMeasure'
import { GRIPS, POWER, nextTouch, openOf, pressedOf, pullsOf, sameButForPower, turnOf } from './inputWorld'
import { client, core, looked, played, text } from './lookWorld'
import type { Side } from './lookWorld'
import { counted } from './sideBySide'

/** The fewest cases of each kind: a little under half of what ran on 2026-12-23, never lowered. */
const SESSIONS = { 'a card in a frame selected': 1_500, 'a frameLine let go': 22, 'a frameLine selected': 210, 'a item let go': 83, 'a item selected': 480, 'a line let go': 36, 'a line selected': 440, 'a new card: in sight': 3_400, 'a new card: inside a box': 2_300, 'a new card: out of sight': 3_800, 'a new card: placed by the diagram': 5_500, 'a pull not taken': 4_400, 'a pull on what is not resized': 13_000, 'a pull taken': 14_000, 'a pull: a size as nearby': 1_600, 'a selection fades': 1_400, 'a step or a selection fades': 380, 'a view opened': 600, 'a view opened again': 520, 'all of the selection gone': 450, 'brought into sight': 570, 'cards selected on both views': 100, 'delete says a card': 6_000, 'delete says a line': 450, 'delete says nothing': 14_000, 'delete says several': 4_300, 'delete: ask': 1_500, 'delete: asks of a flow': 69, 'delete: asks of diagrams': 290, 'delete: asks of parts': 230, 'delete: asks of several': 670, 'delete: asks of steps': 220, 'delete: item': 210, 'delete: leaveOff': 670, 'delete: leaves off some': 190, 'delete: line': 150, 'delete: nothing': 12_000, 'delete: remove': 5_100, 'group of several': 2_300, 'key: addShape': 5_400, 'key: arrange': 870, 'key: closeCard': 150, 'key: closeCorner': 370, 'key: closeIcons': 210, 'key: closeLabel': 130, 'key: comment': 3_400, 'key: commitAhead': 120, 'key: deleteItem': 76, 'key: deleteLine': 490, 'key: deleteSelection': 3_300, 'key: duplicate': 570, 'key: editLine': 240, 'key: goUp': 210, 'key: group': 510, 'key: leaveAhead': 110, 'key: leaveComment': 210, 'key: openCard': 430, 'key: play': 1_400, 'key: redo': 1_900, 'key: search': 2_200, 'key: shortenAhead': 110, 'key: stopAdding': 140, 'key: stopArranging': 350, 'key: stopPicking': 210, 'key: typeAhead': 2_500, 'key: undo': 1_200, 'key: whyNoGroup': 59, 'leaveOff of several': 1_300, 'let go: another place too': 4_200, 'let go: as it was': 1_200, 'let go: kept': 2_200, 'let go: not resized': 5_400, 'let go: refused': 610, 'let go: resized': 5_500, 'look add': 1_100, 'look band': 1_100, 'look camera': 1_200, 'look centre': 1_100, 'look clear': 580, 'look fit': 1_100, 'look frameLine': 110, 'look group': 1_100, 'look item': 340, 'look line': 1_100, 'look mark': 1_300, 'look minimap': 5_100, 'look near': 1_100, 'look pan': 1_100, 'look press': 2_300, 'look reveal': 1_100, 'look select': 1_700, 'look touch down': 2_500, 'look touch move': 5_900, 'look touch up': 1_600, 'look wheel': 5_000, 'look zoom': 1_200, 'move of several': 2_100, 'not whole after a fit': 110, 'resize of several': 2_300, 'seen already': 620, 'sessions: a flow in a card': 19, 'sessions: attached': 19, 'sessions: flow': 19, 'sessions: groups': 19, 'sessions: inside a box': 19, 'sessions: interaction': 19, 'sessions: many cards': 19, 'sessions: many views': 19, 'sessions: nested': 17, 'sessions: nested groups': 19, 'sessions: notes': 19, 'sessions: ports': 19, 'sessions: sequence': 7, 'sessions: tags': 1, 'sessions: timing': 19, 'set lens': 1_000, 'set locked': 300, 'set notesHidden': 430, 'set platform': 320, 'set view': 460, 'several cards selected': 3_200, 'some of the selection gone': 190, 'tool add_box': 570, 'tool add_box refused': 29, 'tool delete_boxes': 460, 'tool delete_boxes refused': 110, 'tool delete_fragment': 1, 'tool delete_message': 34, 'tool delete_relationships': 100, 'tool delete_relationships refused': 540, 'tool delete_state_change': 19, 'tool delete_time_constraint': 8, 'tool group_boxes': 100, 'tool group_boxes refused': 110, 'tool leave_off_view': 120, 'tool leave_off_view refused': 170, 'tool move_history': 850, 'tool move_history refused': 350, 'tool open_view': 990, 'tool open_view refused': 97, 'tool tag_box': 240, 'tool tag_box refused': 65, 'whole after a fit': 1_600 }

it('looks as the web does through seeded sessions, and never changes the workspace by it', () => {
  const besides = (seed: number) => {
    // What was asked later draws from a stream of its own.
    const [later, hands] = [seeded(seed + 7), seeded(seed + 91)]
    return (side: Side) => {
      asksOf(later, side)
      handsOf(hands, side)
    }
  }
  return played('sessions', SESSIONS, { apart: 0, steps: 100, besides })
}, 1_800_000)

/** The wheel, the fingers, a camera mark; then what Delete and a key do with what is selected. */
function asksOf(random: Random, { handle, model, counts, wrong }: Side): void {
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
function handsOf(random: Random, side: Side): void {
  const { handle, model, counts, wrong } = side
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
  if (random() < 0.5) placeOf(random, side, canvas)
  if (random() < 0.5) pullOf(random, side)
}

function placeOf(random: Random, { handle, model, counts, wrong }: Side, canvas: { width: number; height: number }): void {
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

function pullOf(random: Random, { handle, model, counts, wrong, kept }: Side): void {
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
  const before = kept.now()
  const { said, event } = model.resize(card, box, fits)
  const clock = random() < 0.4 ? '2026-12-22T11:00:00.000Z' : undefined
  const answer = sessions.resize(handle, card, box, clock, client.measure)
  if (text(answer) !== text(said)) wrong(`resize ${card} to ${text(box)}: ${text(answer)}, the model ${text(said)}`)
  counted(counts, !said ? 'let go: not resized' : said.refused ? 'let go: refused' : said.resized ? 'let go: resized' : 'let go: as it was')
  if (event?.type === 'cardResized' && event.to) counted(counts, 'let go: another place too')
  if (!event || !clock) return kept.unchanged('a card pulled changed the workspace, unasked')
  kept.changed()
  const after = kept.now()
  const entry = after.log[before.cursor] as { event: unknown; by?: string } | undefined
  if (after.cursor !== before.cursor + 1 || text(entry?.event) !== text(event)) wrong(`resized is kept as ${text(entry)}, the model's change is ${text(event)}`)
  if (!isDeepStrictEqual(after.workspace, JSON.parse(JSON.stringify(applyEvent(before.workspace, event))))) wrong(`${text(event)} leaves another workspace than the model's`)
  counted(counts, 'let go: kept')
  model.settle(sessions.shown(handle))
}
