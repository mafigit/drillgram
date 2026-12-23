import { cardSize, enclosingStaysClear, groupFramesStayClear, ownOf, stickyNotes } from '@drillgram/model'
import type { Point, Size, WorkspaceEvent } from '@drillgram/model'
import { SNAP_GRID, frameStaysClear } from '../../session/places'
import type { Opened } from '../../session/places'
import type { TryOut } from '../../lib/tried'
import type { CardText } from './cardRoom'
import type { Box } from './geometry'

// Resizing a card by hand (J68): what size a pull on a corner or a side may take (ObjectNode.vue),
// and where the card comes to lie when it is let go (DiagramEditor.vue, and the tool pull_box).

/** The least a card is made by hand: room for a short name and its kind. */
export const SMALLEST: Size = { width: 100, height: 60 }
/** The least a card of this size is pulled to: a card that is smaller already (a start or an end, a small box of a drawing) is made no smaller than it is. */
export const leastSize = (now: Size): Size => ({ width: Math.min(SMALLEST.width, now.width), height: Math.min(SMALLEST.height, now.height) })
/** The most steps of the grid a side pulled in goes back out. */
const MOST_STEPS = 100

/** Whether all of a card's text shows at a size: in the page `cardFits` of cardRoom.ts, which lays it out. */
export type Fits = (card: CardText, size: Size) => boolean

/**
 * A step of a resize is taken where all of the text still shows at the new size (`cardFits`),
 * or where the card grows: a card already too small for its text can still be made larger.
 */
export function takesSize(card: CardText, now: Size, to: Size, fits: Fits): boolean {
  return (to.width >= now.width && to.height >= now.height) || fits(card, to)
}

/**
 * Where a card that was `was` lies when it is let go pulled to `box`: the sides that moved land on
 * the grid, the others stay. Never smaller than its text: a side pulled in goes back out a step of
 * the grid at a time, the height first, until all of the text shows. A card already too small for
 * it may grow.
 */
export function landedBox(was: Box, box: Box, card: CardText | undefined, fits: Fits): Box {
  const onGrid = (value: number) => Math.round(value / SNAP_GRID) * SNAP_GRID
  const moved = (a: number, b: number) => Math.abs(a - b) > 0.5
  let left = moved(box.x, was.x) ? onGrid(box.x) : was.x
  let top = moved(box.y, was.y) ? onGrid(box.y) : was.y
  let right = moved(box.x + box.width, was.x + was.width) ? onGrid(box.x + box.width) : was.x + was.width
  let bottom = moved(box.y + box.height, was.y + was.height) ? onGrid(box.y + box.height) : was.y + was.height
  for (let step = 0; card && step < MOST_STEPS; step++) {
    const lower = bottom - top < was.height
    const narrower = right - left < was.width
    if (!(lower || narrower) || fits(card, { width: right - left, height: bottom - top })) break
    if (lower && moved(box.y, was.y)) top -= SNAP_GRID
    else if (lower) bottom += SNAP_GRID
    else if (moved(box.x, was.x)) left -= SNAP_GRID
    else right += SNAP_GRID
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** What a card's text is, to measure it by. */
function textOf({ workspace }: Opened, objectId: string): CardText | undefined {
  const object = workspace.model.objects.find((o) => o.id === objectId)
  if (!object) return undefined
  const { name, kind, description, technology, external, shape, columns, uml, sysml } = object
  return { name, kind, description, technology, external, shape, columns, uml, sysml, icons: object.icons?.length ?? 0 }
}

/**
 * The change of a card let go pulled to `box`, nothing where it lies as it did. A card that would
 * then reach into another one, or take a frame over one that is not in it, keeps its size:
 * `refused` says so. `tried`: the store's; the log may not take the size.
 */
export function resizedCard(opened: Opened, objectId: string, box: Box, fits: Fits, tried: TryOut): { event?: WorkspaceEvent; refused?: string } {
  const { workspace, view } = opened
  const at = ownOf(view.positions, objectId)
  if (!at) return {}
  const was = { ...at, ...cardSize(view, objectId) }
  const { x, y, ...size } = landedBox(was, box, textOf(opened, objectId), fits)
  const to = { x, y }
  const sized = size.width !== was.width || size.height !== was.height
  const placed = to.x !== was.x || to.y !== was.y
  if (!sized && !placed) return {}
  const changed = { [objectId]: { ...to, ...size } }
  const event: WorkspaceEvent = { type: 'cardResized', view: view.id, object: objectId, size, ...(placed && { to }) }
  const clear = frameStaysClear(opened, objectId, to, size) && groupFramesStayClear(view, changed, stickyNotes(workspace)) && enclosingStaysClear(workspace, view.id, changed)
  if (clear && tried(event, view.id).changed) return { event }
  if (!sized) return {}
  const name = workspace.model.objects.find((o) => o.id === objectId)?.name ?? objectId
  return { refused: `"${name}" would reach into another card at that size, so it keeps its size.` }
}
