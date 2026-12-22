import { cardSize, enclosingStaysClear, fitsOnView, groupFramesStayClear, stickyNotes } from '@drillgram/model'
import type { Point, Size, WorkspaceEvent } from '@drillgram/model'
import { nearestPlace } from '../components/canvas/blockPlace'
import type { Box } from '../components/canvas/geometry'
import { FRAME_CARD } from '../scene/frameLines'
import { framedOf } from '../scene/frames'
import { ENCLOSURE_CARD, aroundTheFrame } from './arrange'
import type { ArrangeContext } from './arrange'
import { SNAP_GRID, attachedOf, cardsAround, frameStaysClear, linesAmong, onTheGrid } from './places'

// Where a card a person drags lands, and what a pull on its handles makes of it (#105): plain
// functions of the open view, what it draws and the platform's engine, as the editor drags and
// resizes (J68, J174), so that a session with no page, a native app among them, does the same.

/** What landing a card works from: what arranging does, without the engine's arrange. */
export type LandingContext = Omit<ArrangeContext, 'arrange'>

/** The words when cards dragged together would take a frame over a card not in it. */
export const FRAME_IN_THE_WAY = 'A frame would run over a card that is not in it there, so the cards stay where they were.'

/** Where the engine finds the best free place for a card wanted at a place, around the frame of the opened box where it stands outside it. */
function bestPlace(ctx: LandingContext, objectId: string, wanted: Point): Point {
  const { opened, engine, boundary: frame, enclosure: around, labelSize } = ctx
  const { workspace, view } = opened
  const fallback = { x: Math.round(wanted.x), y: Math.round(wanted.y) }
  if (!engine) return fallback
  const cards = cardsAround(opened, objectId)
  /** The place among these cards, for the lines that run between them. */
  const among = (others: readonly (Box & { id: string })[], lines: readonly { from: string; to: string; label?: Size }[]): Point => {
    const ids = new Set(others.map((card) => card.id))
    try {
      const { x, y } = engine.snap({ cards: [...others], connections: linesAmong(opened, lines, (id) => ids.has(id)), moving: objectId, wanted, cellSize: SNAP_GRID })
      return { x, y }
    } catch (error) {
      console.warn('The layout engine could not place the card:', error)
      return fallback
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
 * Where a dragged card lands: what the engine finds best, unless a frame would then run over a
 * card outside it: the frame of the opened box, or of a group (a card of the group moved out, or a
 * card outside moved in). Then the nearest place where neither the card nor a frame is in the way
 * of another card; with none near, the card stays where it is. `alone`: the card is dragged by
 * itself; cards dragged together are checked against the groups' frames together (`landed`). A
 * sticky note stuck on a card, or a port on its box, stays right where it is let go, on the grid.
 */
export function landingPlace(ctx: LandingContext, objectId: string, wanted: Point, alone = true): Point {
  const { opened } = ctx
  const { workspace, view } = opened
  if (attachedOf(opened)(objectId)) return onTheGrid(wanted)
  const place = bestPlace(ctx, objectId, wanted)
  const inside = framedOf(workspace, view.id)?.isInside(objectId) ?? false
  const notes = stickyNotes(workspace)
  const clear = (at: Point) =>
    (!inside || frameStaysClear(opened, objectId, at)) &&
    (!alone || groupFramesStayClear(view, { [objectId]: at }, notes)) &&
    (!alone || enclosingStaysClear(workspace, view.id, { [objectId]: at }))
  if (clear(place)) return place
  const fits = (at: Point) => fitsOnView(workspace, view.id, objectId, at) && clear(at)
  return nearestPlace(wanted, SNAP_GRID, fits) ?? { ...view.positions[objectId]! }
}

/**
 * Cards let go together, each where it was dropped (one drag is one change, however many went
 * along): where each lands, or the words why none moves, where a group's frame would run over a
 * card outside it once they all land.
 */
export function landed(ctx: LandingContext, dropped: readonly { id: string; at: Point }[]): { event: WorkspaceEvent & { type: 'objectsMoved' } } | { refused: string } {
  const { workspace, view } = ctx.opened
  const moves = dropped.map(({ id, at }) => ({ object: id, to: landingPlace(ctx, id, at, dropped.length === 1) }))
  const all = Object.fromEntries(moves.map((move) => [move.object, move.to]))
  if (moves.length > 1 && !(groupFramesStayClear(view, all, stickyNotes(workspace)) && enclosingStaysClear(workspace, view.id, all))) {
    return { refused: FRAME_IN_THE_WAY }
  }
  return { event: { type: 'objectsMoved', view: view.id, moves } }
}

/**
 * A corner or side of a card pulled (J68) to a box: the sides that moved land on the grid, the
 * others stay. Never smaller than its text (`fits`, the platform's `cardFits`): a side pulled in
 * goes back out a step of the grid at a time, the height first, until all of the text shows; a
 * card already too small for it may grow. A card that would then reach into another one, or take
 * its frame over one outside, keeps its size: then the words why. `same`: nothing to change.
 */
export function pulledTo(
  ctx: LandingContext,
  fits: ((objectId: string, size: Size) => boolean) | undefined,
  objectId: string,
  box: Point & Size,
): { event: WorkspaceEvent & { type: 'cardResized' } } | { same: true } | { refused: string } {
  const { opened } = ctx
  const { workspace, view } = opened
  const at = view.positions[objectId]
  if (!at) return { same: true }
  const was = { ...at, ...cardSize(view, objectId) }
  const onGrid = (value: number) => Math.round(value / SNAP_GRID) * SNAP_GRID
  const moved = (a: number, b: number) => Math.abs(a - b) > 0.5
  let left = moved(box.x, was.x) ? onGrid(box.x) : was.x
  let top = moved(box.y, was.y) ? onGrid(box.y) : was.y
  let right = moved(box.x + box.width, was.x + was.width) ? onGrid(box.x + box.width) : was.x + was.width
  let bottom = moved(box.y + box.height, was.y + was.height) ? onGrid(box.y + box.height) : was.y + was.height
  for (let step = 0; fits && step < 100; step++) {
    const lower = bottom - top < was.height
    const narrower = right - left < was.width
    if (!(lower || narrower) || fits(objectId, { width: right - left, height: bottom - top })) break
    if (lower && moved(box.y, was.y)) top -= SNAP_GRID
    else if (lower) bottom += SNAP_GRID
    else if (moved(box.x, was.x)) left -= SNAP_GRID
    else right += SNAP_GRID
  }
  const size = { width: right - left, height: bottom - top }
  const to = { x: left, y: top }
  if (to.x === was.x && to.y === was.y && size.width === was.width && size.height === was.height) return { same: true }
  const name = workspace.model.objects.find((o) => o.id === objectId)?.name ?? objectId
  const refused = { refused: `"${name}" would reach into another card at that size, so it keeps its size.` }
  const changed = { [objectId]: { ...to, ...size } }
  if (!(frameStaysClear(opened, objectId, to, size) && groupFramesStayClear(view, changed, stickyNotes(workspace)) && enclosingStaysClear(workspace, view.id, changed))) return refused
  return { event: { type: 'cardResized', view: view.id, object: objectId, size, ...((to.x !== was.x || to.y !== was.y) && { to }) } }
}
