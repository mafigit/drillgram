import { FOUR_TIMES, growth } from '../../testing/work'
import { describe, expect, it } from 'vitest'
import { applyEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { blocks } from '../testing/blocks'
import { ROOT_VIEW_ID, groupFramesStayClear } from '../workspace'

// After each change the frames of the groups of a view are asked whether they came over a card
// that is not theirs (`clearedFrames`). They were all worked out anew for each of them, and each was
// held against every card: with 30 groups of 300 boxes one box added took 40 ms, and a history of
// 700 changes close to 4 seconds to open (#119).

/** What a person does to the first block, and how many cards that do not take part have to go elsewhere for it. */
const changes: Record<string, { event: (view: string) => WorkspaceEvent; pushed: number }> = {
  'a box added beside the frames': { event: (view) => ({ type: 'objectAdded', view, kind: view === ROOT_VIEW_ID ? 'softwareSystem' : 'container', name: 'New', at: { x: 640, y: 260 } }), pushed: 0 },
  'a card of a frame moved within it': { event: (view) => ({ type: 'objectsMoved', view, moves: [{ object: 'b0x0', to: { x: -10, y: 0 } }] }), pushed: 0 },
  'a card of a frame moved, so that the frame comes over the card beside it': { event: (view) => ({ type: 'objectsMoved', view, moves: [{ object: 'b0x3', to: { x: 480, y: 260 } }] }), pushed: 1 },
  'a card beside a frame put in the frame of another': { event: (view) => ({ type: 'cardsGrouped', view, objects: ['b0x4'], name: 'In 1' }), pushed: 0 },
  'a card put in a frame far away, which goes back to the others of it': { event: (view) => ({ type: 'cardsGrouped', view, objects: ['b0x4'], name: 'In 2' }), pushed: 1 },
  'cards of two blocks put in a frame': { event: (view) => ({ type: 'cardsGrouped', view, objects: ['b0x4', 'b1x4'], name: 'New' }), pushed: 1 },
  'a card of a frame moved past the next block, whose cards and frames go out of the way': { event: (view) => ({ type: 'objectsMoved', view, moves: [{ object: 'b0x3', to: { x: 1840, y: 260 } }] }), pushed: 6 },
  'a card made larger, so that its frames come over the card beside them': { event: (view) => ({ type: 'cardResized', view, object: 'b0x1', size: { width: 340, height: 120 } }), pushed: 1 },
  'a frame taken away': { event: (view) => ({ type: 'groupRemoved', view, group: 'in0' }), pushed: 0 },
  'the last cards of a frame taken out of it': { event: (view) => ({ type: 'cardsUngrouped', view, objects: ['b0x0', 'b0x1', 'b0x2', 'b0x3'] }), pushed: 0 },
}

describe.each([['on a view of no box', 'the Overview'], ['on the view inside a box', 'a box']] as const)('a view with many frames, %s', (_, on) => {
  const view = on === 'a box' ? 'inside-Box' : ROOT_VIEW_ID

  it.each(Object.entries(changes))('costs a change no more than the view is larger: %s', (_name, { event, pushed }) => {
    const ws = blocks(9, on)
    const was = ws.views.find((one) => one.id === view)!.positions
    const now = applyEvent(ws, event(view)).views.find((one) => one.id === view)!.positions
    const said = event(view)
    const taken = said.type === 'objectsMoved' ? said.moves.map((move) => move.object) : []
    expect(Object.keys(was).filter((id) => !taken.includes(id) && (was[id]!.x !== now[id]!.x || was[id]!.y !== now[id]!.y))).toHaveLength(pushed)

    expect(growth(16, (count) => blocks(count, on), (made) => void applyEvent(made, event(view)))).toBeLessThan(FOUR_TIMES)
  })

  it('costs a place tried in a drag no more than that either', () => {
    expect(growth(16, (count) => blocks(count, on).views.at(-1)!, (made) => expect(groupFramesStayClear(made, { b0x3: { x: 270, y: 260 } })).toBe(true))).toBeLessThan(FOUR_TIMES)
  })
})
