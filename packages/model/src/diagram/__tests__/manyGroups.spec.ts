import { FOUR_TIMES, growth } from '../../testing/work'
import { describe, expect, it } from 'vitest'
import { applyEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { ROOT_VIEW_ID, groupFramesStayClear, validateWorkspace } from '../workspace'
import type { Point, ViewGroup, Workspace } from '../workspace'

// After each change the frames of the groups of a view are asked whether they came over a card
// that is not theirs (`clearedFrames`). They were all worked out anew for each of them, and each was
// held against every card: with 30 groups of 300 boxes one box added took 40 ms, and a history of
// 700 changes close to 4 seconds to open (#119).

/** From one block of cards to the next, right and down. */
const [ACROSS, DOWN] = [1200, 700]

/**
 * Blocks of five boxes: four in a frame, two of them in a frame of their own inside it, all in one
 * more that has no card itself, and one right of the frames in none. On the view of no box, or on the one inside a box, its people around.
 */
function blocks(count: number, inside = false): Workspace {
  const across = Math.ceil(Math.sqrt(count))
  const place = (block: number): Point => ({ x: (block % across) * ACROSS, y: Math.floor(block / across) * DOWN })
  const all = Array.from({ length: count }, (_, block) => block)
  const cards = all.flatMap((block) => {
    const { x, y } = place(block)
    return [[x, y], [x + 260, y], [x, y + 260], [x + 260, y + 260], [x + 640, y]].map(([left, top], i) => ({ id: `b${block}x${i}`, at: { x: left!, y: top! } }))
  })
  const groups: ViewGroup[] = all.flatMap((block) => [
    { id: `in${block}`, name: `In ${block}`, parent: `out${block}`, members: [`b${block}x0`, `b${block}x1`] },
    { id: `all${block}`, name: `All ${block}`, members: [] },
    { id: `out${block}`, name: `Out ${block}`, parent: `all${block}`, members: [`b${block}x2`, `b${block}x3`] },
  ])
  const positions = Object.fromEntries(cards.map(({ id, at }) => [id, at]))
  const boxes = cards.map(({ id }) => ({ id, name: id, kind: inside ? ('container' as const) : ('softwareSystem' as const), ...(inside && { parent: 'Box' }) }))
  const ws: Workspace = inside
    ? {
        model: { objects: [{ id: 'Box', kind: 'softwareSystem', name: 'Box' }, { id: 'Rider', kind: 'person', name: 'Rider' }, ...boxes], connections: [] },
        views: [
          { id: ROOT_VIEW_ID, positions: { Box: { x: 0, y: 0 }, Rider: { x: 400, y: 0 } }, connections: [] },
          { id: 'inside-Box', scope: 'Box', positions: { ...positions, Rider: { x: 0, y: -400 } }, connections: [], groups },
        ],
      }
    : { model: { objects: boxes, connections: [] }, views: [{ id: ROOT_VIEW_ID, positions, connections: [], groups }] }
  validateWorkspace(ws)
  return ws
}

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

describe.each([['on a view of no box', false], ['on the view inside a box', true]] as const)('a view with many frames, %s', (_, inside) => {
  const view = inside ? 'inside-Box' : ROOT_VIEW_ID

  it.each(Object.entries(changes))('costs a change no more than the view is larger: %s', (_name, { event, pushed }) => {
    const ws = blocks(9, inside)
    const was = ws.views.find((one) => one.id === view)!.positions
    const now = applyEvent(ws, event(view)).views.find((one) => one.id === view)!.positions
    const said = event(view)
    const taken = said.type === 'objectsMoved' ? said.moves.map((move) => move.object) : []
    expect(Object.keys(was).filter((id) => !taken.includes(id) && (was[id]!.x !== now[id]!.x || was[id]!.y !== now[id]!.y))).toHaveLength(pushed)

    expect(growth(16, (count) => blocks(count, inside), (made) => void applyEvent(made, event(view)))).toBeLessThan(FOUR_TIMES)
  })

  it('costs a place tried in a drag no more than that either', () => {
    expect(growth(16, (count) => blocks(count, inside).views.at(-1)!, (made) => expect(groupFramesStayClear(made, { b0x3: { x: 270, y: 260 } })).toBe(true))).toBeLessThan(FOUR_TIMES)
  })
})
