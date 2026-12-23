import { allClear, cardsKeptClear, enclosingKeptClear, enclosingStaysClear, groupFramesStayClear, groupsKeptClear, stickyNotes } from '@drillgram/model'
import type { Point, Size, WorkspaceEvent } from '@drillgram/model'
import { nearestClear } from '../components/canvas/blockPlace'
import type { Box } from '../components/canvas/geometry'
import { FRAME_CARD } from '../scene/frameLines'
import { framedOf } from '../scene/frames'
import { ENCLOSURE_CARD, aroundTheFrame } from './arrange'
import type { ArrangeContext } from './arrange'
import { SNAP_GRID, attachedOf, cardsAround, frameKeptClear, linesAmong, onTheGrid } from './places'

// Where a card a person drags lands (#105): plain functions of the open view, what it draws and the
// platform's engine, as the editor drags (J174), so that a session with no page, a native app among
// them, does the same. What a pull on its handles makes of it: components/canvas/cardResize.ts.

/** What landing a card works from: what arranging does, without the engine's arrange. */
export type LandingContext = Omit<ArrangeContext, 'arrange'>

/** The words when cards dragged together would take a frame over a card not in it. */
export const FRAME_IN_THE_WAY = 'A frame would run over a card that is not in it there, so the cards stay where they were.'
/** The words when a card is let go where none is free, or one of several is. */
export const NO_PLACE = 'There is no free place near there, so the card stays where it was.'
export const NO_PLACES = 'There is no free place near there for each of the cards, so they stay where they were.'
/** How many rings of the grid a free place is looked for in: as many as the engine looks at. */
const REACH = 100

/**
 * Where the engine finds the best free place for a card wanted at a place, around the frame of the
 * opened box where it stands outside it; `undefined` where it finds none. Without an engine it is
 * the wanted place.
 */
function bestPlace(ctx: LandingContext, objectId: string, wanted: Point): Point | undefined {
  const { opened, engine, boundary: frame, enclosure: around, labelSize } = ctx
  const { workspace, view } = opened
  if (!engine) return { x: Math.round(wanted.x), y: Math.round(wanted.y) }
  const cards = cardsAround(opened, objectId)
  /** The place among these cards, for the lines that run between them. */
  const among = (others: readonly (Box & { id: string })[], lines: readonly { from: string; to: string; label?: Size }[]): Point | undefined => {
    const ids = new Set(others.map((card) => card.id))
    try {
      const { x, y } = engine.snap({ cards: [...others], connections: linesAmong(opened, lines, (id) => ids.has(id)), moving: objectId, wanted, cellSize: SNAP_GRID })
      return { x, y }
    } catch (error) {
      console.warn('The layout engine could not place the card:', error)
      return undefined
    }
  }
  // A card outside the frame lands among the other cards outside and the frame, one card; one
  // outside the boundary around (J96) among the others and that boundary, one card.
  const framed = framedOf(workspace, view.id)
  const outside = framed && frame && !framed.isInside(objectId)
  if (outside && around && !around.members.has(objectId)) {
    const held = (id: string) => framed.isInside(id) || around.members.has(id)
    const end = (id: string) => (id === FRAME_CARD || held(id) ? ENCLOSURE_CARD : id)
    return among(
      [...cards.filter((card) => !held(card.id)), { id: ENCLOSURE_CARD, x: around.x, y: around.y, width: around.width, height: around.height }],
      aroundTheFrame(ctx).map((link) => ({ ...link, from: end(link.from), to: end(link.to) })),
    )
  }
  if (outside) return among([...cards.filter((card) => !framed.isInside(card.id)), { id: FRAME_CARD, x: frame.x, y: frame.y, width: frame.width, height: frame.height }], aroundTheFrame(ctx))
  // A label gets room between its two cards.
  return among(cards, ctx.lines.map((link) => ({ from: link.from, to: link.to, label: link.label ? labelSize(link.label) : undefined })))
}

/**
 * Where a dragged card lands: what the engine finds best, unless that is on a card, or a frame would
 * then run over a card outside it: the frame of the opened box, or of a group (a card of the group
 * moved out, or a card outside moved in). Then the nearest place where neither the card nor a frame
 * is in the way of another card; `undefined` with none near. `alone`: the card is dragged by
 * itself; cards dragged together are checked against the groups' frames together (`landed`). A
 * sticky note stuck on a card, or a port on its box, stays right where it is let go, on the grid.
 */
function freeLanding(ctx: LandingContext, objectId: string, wanted: Point, alone: boolean): Point | undefined {
  const { opened } = ctx
  const { workspace, view } = opened
  if (attachedOf(opened)(objectId)) return onTheGrid(wanted)
  const inside = framedOf(workspace, view.id)?.isInside(objectId) ?? false
  // What is in the way is worked out once for the card, however many places are looked at.
  const kept = [
    ...cardsKeptClear(workspace, view.id, objectId),
    ...(inside ? frameKeptClear(opened, objectId) : []),
    ...(alone ? [...groupsKeptClear(view, objectId, stickyNotes(workspace)), ...enclosingKeptClear(workspace, view.id, objectId)] : []),
  ]
  // Where there is none the engine is not asked: it would hold every place in its reach against all
  // cards, at each step of the hand, half a second with 1,600 of them (#105).
  const nearest = nearestClear(wanted, SNAP_GRID, kept, REACH)
  if (!nearest) return undefined
  const best = bestPlace(ctx, objectId, wanted)
  return best && allClear(kept, best) ? best : nearest
}

/** Where a dragged card would land (`freeLanding`); with no free place near it is where it stands. */
export function landingPlace(ctx: LandingContext, objectId: string, wanted: Point): Point {
  return freeLanding(ctx, objectId, wanted, true) ?? { ...ctx.opened.view.positions[objectId]! }
}

/**
 * Cards let go together, each where it was dropped (one drag is one change, however many went
 * along): where each lands, or the words why none moves: one of them has no free place near, or a
 * group's frame would run over a card outside it once they all land.
 */
export function landed(ctx: LandingContext, dropped: readonly { id: string; at: Point }[]): { event: WorkspaceEvent & { type: 'objectsMoved' } } | { refused: string } {
  const { workspace, view } = ctx.opened
  const moves: { object: string; to: Point }[] = []
  for (const { id, at } of dropped) {
    const to = freeLanding(ctx, id, at, dropped.length === 1)
    if (!to) return { refused: dropped.length === 1 ? NO_PLACE : NO_PLACES }
    moves.push({ object: id, to })
  }
  const all = Object.fromEntries(moves.map((move) => [move.object, move.to]))
  if (moves.length > 1 && !(groupFramesStayClear(view, all, stickyNotes(workspace)) && enclosingStaysClear(workspace, view.id, all))) {
    return { refused: FRAME_IN_THE_WAY }
  }
  return { event: { type: 'objectsMoved', view: view.id, moves } }
}
