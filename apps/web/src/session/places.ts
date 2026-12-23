import { CARD, CARD_GAP, FRAME, cardSize, framePorts, groupFramesStayClear, nestedCards, nestedWith, ownOf, stickyNotes } from '@drillgram/model'
import type { Point, Size, View, Workspace } from '@drillgram/model'
import type { LayoutEngine } from 'tidy-layout'
import type { Box } from '../components/canvas/geometry'
import { framedOf } from '../scene/frames'

// Where a card goes (#114): plain functions of the workspace with the view opened, the layout
// engine where the platform has one. The editor and a session with no editor place alike.

/** The grid cards snap to, in canvas pixels. */
export const SNAP_GRID = 20

/** The workspace with a view opened (`openView`) and that view. */
export interface Opened {
  workspace: Workspace
  view: View
}

export const onTheGrid = (at: Point): Point => ({ x: Math.round(at.x / SNAP_GRID) * SNAP_GRID, y: Math.round(at.y / SNAP_GRID) * SNAP_GRID })

/**
 * A sticky note stuck on a card, a port stuck on its box or on the frame of the opened box (J109):
 * it may lie over anything and is in nobody's way.
 */
export function attachedOf({ workspace, view }: Opened): (id: string) => boolean {
  const onFrame = new Set(framePorts(workspace, view.id))
  return (id) => ownOf(view.attached, id) !== undefined || onFrame.has(id)
}

/**
 * The cards in the way of one that is dropped, and that one: not what is stuck on another card
 * (`attachedOf`), nor the parts in a container's card, which come along with it, or the container in
 * a part's (SysML 4/10; the model's `fitsOnView` likewise).
 */
export function cardsAround(opened: Opened, objectId: string): (Box & { id: string })[] {
  const { workspace, view } = opened
  const attached = attachedOf(opened)
  const nested = nestedWith(workspace, view, objectId)
  return Object.entries(view.positions)
    .filter(([id]) => id === objectId || !(attached(id) || nested.has(id)))
    .map(([id, p]) => ({ id, ...p, ...cardSize(view, id) }))
}

/**
 * Lines as they run between the cards the engine is given (`among`), which knows no other: one to a
 * port runs to the card the port is stuck on, one to a part left out to the container it stands in.
 * A line with an end at none of the cards has no say.
 */
export function linesAmong<L extends { from: string; to: string }>({ workspace, view }: Opened, lines: readonly L[], among: (id: string) => boolean): L[] {
  const nested = nestedCards(workspace, view)
  const standsFor = (id: string): string | undefined => {
    let at: string | undefined = among(id) ? id : (ownOf(view.attached, id) ?? id)
    for (let steps = 0; at !== undefined && !among(at); steps++) at = steps < nested.size ? nested.get(at) : undefined
    return at
  }
  return lines.flatMap((line) => {
    const [from, to] = [standsFor(line.from), standsFor(line.to)]
    return from === undefined || to === undefined || from === to ? [] : [{ ...line, from, to }]
  })
}

/**
 * The free place nearest to `wanted` for a card of `size`, on the grid, clear of the cards of the
 * view and of `alsoTaken`, as the engine finds it; without an engine the place on the grid, which
 * the model moves to its usual free place if it is taken.
 */
export function freePlaceNear(opened: Opened, engine: LayoutEngine | undefined, wanted: Point, size: Size = CARD, alsoTaken: readonly Box[] = []): Point {
  const { view } = opened
  const NEW = '\u0000new'
  const onGrid = onTheGrid(wanted)
  if (!engine) return onGrid
  const attached = attachedOf(opened)
  try {
    const { x, y } = engine.snap({
      cards: [
        ...Object.entries(view.positions)
          .filter(([id]) => !attached(id))
          .map(([id, p]) => ({ id, ...p, ...cardSize(view, id) })),
        ...alsoTaken.map((box, index) => ({ id: `\u0000taken${index}`, ...box })),
        { id: NEW, ...onGrid, ...size },
      ],
      connections: [],
      moving: NEW,
      wanted: onGrid,
      cellSize: SNAP_GRID,
    })
    return { x, y }
  } catch (error) {
    // The model then puts the card at its usual free place if this one is taken.
    console.warn('The layout engine could not place the new card:', error)
    return onGrid
  }
}

/** Where a card stands with another size: where it is if it keeps its gap there, else the nearest free place. */
export function placeForSize({ view }: Opened, engine: LayoutEngine | undefined, objectId: string, size: Size): Point | undefined {
  const here = ownOf(view.positions, objectId)
  if (!here || !engine) return undefined
  try {
    const { x, y } = engine.snap({
      cards: Object.entries(view.positions).map(([id, p]) => ({ id, ...p, ...(id === objectId ? size : cardSize(view, id)) })),
      connections: [],
      moving: objectId,
      wanted: here,
      cellSize: SNAP_GRID,
    })
    return { x, y }
  } catch (error) {
    console.warn('The layout engine could not place the larger card:', error)
    return undefined
  }
}

/**
 * Where a card dragged from the toolbar lands: its middle on the point. A note right there, on
 * anything; another card at the free place nearest to it.
 */
export function droppedPlace(opened: Opened, engine: LayoutEngine | undefined, middle: Point, size: Size, note: boolean): Point {
  const corner = { x: middle.x - size.width / 2, y: middle.y - size.height / 2 }
  return note ? onTheGrid(corner) : freePlaceNear(opened, engine, corner, size)
}

/**
 * Whether the frame keeps the gap to every card outside it with a card of its own at a place:
 * the frame reaches further than its cards (`FRAME`), so a card inside can be clear of a card
 * outside while the frame around it is not.
 */
export function frameStaysClear(opened: Opened, objectId: string, place: Point, size?: Size): boolean {
  return frameClearWith(opened, objectId, size)(place)
}

/** `frameStaysClear` for many places of one card: what no place changes is worked out once. */
export function frameClearWith(opened: Opened, objectId: string, size?: Size): (place: Point) => boolean {
  const { workspace, view } = opened
  const framed = framedOf(workspace, view.id)
  if (!framed) return () => true
  const { isInside, sizes } = framed
  const onFrame = new Set(framePorts(workspace, view.id))
  const attached = attachedOf(opened)
  const all = Object.entries(view.positions).map(([id, p]) => ({ id, ...p, ...(id === objectId && size ? size : cardSize(view, id)) }))
  // A card not here yet is a new part (`placeSeen`).
  const fresh = Object.hasOwn(view.positions, objectId) ? [] : [{ id: objectId, x: 0, y: 0, ...(size ?? CARD) }]
  // The ports on the frame stand on it, not in it (J109).
  const own = [...all.filter((card) => sizes(card.id) && !onFrame.has(card.id)), ...fresh]
  if (own.length === 0) return () => true
  const others = all.filter((card) => !isInside(card.id) && !attached(card.id))
  // The one card tried is where it is tried, the rest where they are.
  const rest = (cards: typeof all) => cards.filter((card) => card.id !== objectId)
  const mineOf = (cards: typeof all) => cards.filter((card) => card.id === objectId)
  const [still, inTheWay, moved, movedOutside] = [rest(own), rest(others), mineOf(own), mineOf(others)]
  const least = { x: Math.min(...still.map((card) => card.x)), y: Math.min(...still.map((card) => card.y)) }
  const most = { x: Math.max(...still.map((card) => card.x + card.width)), y: Math.max(...still.map((card) => card.y + card.height)) }
  return (place) => {
    const at = (card: Box) => ({ ...card, x: place.x, y: place.y })
    const mine = moved.map(at)
    const left = Math.min(least.x, ...mine.map((card) => card.x)) - FRAME.side
    const top = Math.min(least.y, ...mine.map((card) => card.y)) - FRAME.top
    const right = Math.max(most.x, ...mine.map((card) => card.x + card.width)) + FRAME.side
    const bottom = Math.max(most.y, ...mine.map((card) => card.y + card.height)) + FRAME.bottom
    const clear = (card: Box) =>
      card.x >= right + CARD_GAP ||
      card.x + card.width + CARD_GAP <= left ||
      card.y >= bottom + CARD_GAP ||
      card.y + card.height + CARD_GAP <= top
    return inTheWay.every(clear) && movedOutside.map(at).every(clear)
  }
}

/** Whether a card may have this size at its place: clear of the opened box's frame and of frames it does not stand in. */
export function fitsAt(opened: Opened, id: string, size: Size): boolean {
  const at = ownOf(opened.view.positions, id)
  return at !== undefined && frameStaysClear(opened, id, at, size) && groupFramesStayClear(opened.view, { [id]: { ...at, ...size } }, stickyNotes(opened.workspace))
}

/** Place copies beside their originals, with room for the other copies in the same change. */
export function copyPlacements(opened: Opened, engine: LayoutEngine | undefined, ids: readonly string[]): { object: string; at: Point }[] {
  const { view } = opened
  const taken: Box[] = []
  return ids
    .filter((id) => Object.hasOwn(view.positions, id))
    .map((object) => {
      const size = cardSize(view, object)
      const from = view.positions[object]!
      const at = freePlaceNear(opened, engine, { x: from.x + size.width + 3 * SNAP_GRID, y: from.y }, size, taken)
      taken.push({ ...at, ...size })
      return { object, at }
    })
}
