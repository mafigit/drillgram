import { getViewportForBounds } from '@xyflow/vue'
import { FRAME } from '@drillgram/model'
import type { Box } from './geometry'

// "Fit to screen": the whole diagram on the canvas, clear of what stands over its edges. Vue
// Flow fits the cards alone and to the very edge; the room around them is said here, in pixels
// of the screen (a number is pixels since Vue Flow 2, a share of the diagram before).

/** The title of the diagram and the tabs of its views, top left. */
const TITLE_ROOM = 56
/** The floating toolbar at the bottom of the canvas. */
export const TOOLBAR_HEIGHT = 80
/** Narrower than this (a phone), the zoom buttons and the key stand in a row above the toolbar. */
const NARROW = 640
/**
 * The smallest zoom (Vue Flow's `min-zoom`). A phone goes further: at 0.2 a diagram as wide as the
 * example ran off both sides of its screen. Far out a card says its name alone (CanvasControls.vue).
 */
export const MIN_ZOOM = 0.2
export const MIN_ZOOM_NARROW = 0.1
const ABOVE_THE_TOOLBAR = 50

/** The room the toolbar takes at the bottom of a canvas this wide, and on a phone what stands above it. */
export function toolbarRoom(canvasWidth: number): number {
  return TOOLBAR_HEIGHT + (canvasWidth < NARROW ? ABOVE_THE_TOOLBAR : 0)
}
/** Between the outermost card and the edge of the canvas. */
const AIR = 24

export type FitPadding = { top: number; bottom: number; left: number; right: number }

/**
 * The room a fit leaves around the cards. `framed`: the open diagram draws a frame around its
 * cards (an opened box), which is no card and reaches further out; the fit never zooms in past
 * full size, so the frame's own measures are enough on the screen. `corner`: the room the
 * minimap (or the steps of a flow) takes top right. Only a diagram that would put a card under
 * it starts below it, or beside it when it is taller than wide:
 * a wide diagram loses nothing by that, and a small one stays in the middle. `minimap`: the room
 * of a minimap that shows only while the diagram does not fit (J45): kept only where the diagram
 * cannot be shown whole without it, else the minimap hides and its room would be lost.
 */
export function fitPadding(cards: readonly Box[], canvas: { width: number; height: number }, room: FitRoom & { minimap?: Corner }): FitPadding {
  const { minimap, ...rest } = room
  if (!minimap || rest.corner) return padded(cards, canvas, rest)
  const without = padded(cards, canvas, rest)
  return whole(cards, canvas, without, rest) ? without : padded(cards, canvas, { ...rest, corner: minimap })
}

type Corner = { width: number; height: number }
type FitRoom = {
  framed?: boolean
  corner?: Corner
  /** The key, bottom left: its width from the left edge, its height from the bottom one. */
  key?: Corner
  minZoom?: number
  maxZoom?: number
}

/** The box around all the cards. */
function boundsOf(cards: readonly Box[]): Box {
  const left = Math.min(...cards.map((card) => card.x))
  const top = Math.min(...cards.map((card) => card.y))
  return {
    x: left,
    y: top,
    width: Math.max(...cards.map((card) => card.x + card.width)) - left,
    height: Math.max(...cards.map((card) => card.y + card.height)) - top,
  }
}

/** Whether a fit with this padding shows all the cards: not where even the smallest zoom is too large. */
function whole(cards: readonly Box[], canvas: Corner, padding: FitPadding, room: FitRoom): boolean {
  if (cards.length === 0) return true
  const bounds = boundsOf(cards)
  const { zoom } = getViewportForBounds(bounds, canvas.width, canvas.height, room.minZoom ?? MIN_ZOOM, room.maxZoom ?? 1, padding)
  return bounds.width * zoom <= canvas.width - padding.left - padding.right + 0.5 && bounds.height * zoom <= canvas.height - padding.top - padding.bottom + 0.5
}

function padded(cards: readonly Box[], canvas: Corner, room: FitRoom): FitPadding {
  const side = AIR + (room.framed ? FRAME.side : 0)
  const padding = {
    top: TITLE_ROOM + (room.framed ? FRAME.top : 0),
    bottom: toolbarRoom(canvas.width) + (room.framed ? FRAME.bottom : 0),
    left: side,
    right: side,
  }
  if (cards.length === 0) return padding
  const bounds = boundsOf(cards)
  const viewWith = (around: FitPadding) => getViewportForBounds(bounds, canvas.width, canvas.height, room.minZoom ?? MIN_ZOOM, room.maxZoom ?? 1, around)
  const onScreen = (card: Box, view: { x: number; y: number; zoom: number }) => ({
    left: card.x * view.zoom + view.x,
    right: (card.x + card.width) * view.zoom + view.x,
    top: card.y * view.zoom + view.y,
    bottom: (card.y + card.height) * view.zoom + view.y,
  })
  const clearOfCorner = (around: FitPadding): FitPadding => {
    const corner = room.corner
    if (!corner || around.top >= corner.height) return around
    const view = viewWith(around)
    const under = cards.some((card) => onScreen(card, view).right > canvas.width - corner.width && onScreen(card, view).top < corner.height)
    if (!under) return around
    // Below a corner that is wider than tall (the minimap); beside one that is taller (the steps of
    // a flow, J13), which would leave little room under it; with the room a frame takes beside its cards.
    return corner.height <= corner.width ? { ...around, top: corner.height } : { ...around, right: corner.width + around.right - AIR }
  }
  const fitted = clearOfCorner(padding)
  // The key in its corner. Where it folds into the row above the toolbar (a phone's window) the
  // caller gives none: that row is in the toolbar's room already. A canvas narrow beside a lesson
  // (a tablet) still has the key in its corner.
  const key = room.key
  if (!key) return fitted
  const underKey = (around: FitPadding) => {
    const view = viewWith(around)
    return cards.some((card) => onScreen(card, view).left < key.width && onScreen(card, view).bottom > canvas.height - key.height)
  }
  if (!underKey(fitted)) return fitted
  // Beside the key or above it: whichever shows the diagram larger. Compared as the zoom each would
  // need, not held to the smallest: on a canvas as narrow as a tablet's beside a lesson both can
  // need less, and beside would then run the diagram off the canvas where above shows it.
  const beside = clearOfCorner({ ...padding, left: Math.max(padding.left, key.width + AIR) })
  const above = clearOfCorner({ ...padding, bottom: Math.max(padding.bottom, key.height + AIR) })
  const needs = (around: FitPadding) => getViewportForBounds(bounds, canvas.width, canvas.height, 0, room.maxZoom ?? 1, around).zoom
  return needs(beside) >= needs(above) ? beside : above
}
