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
 * a wide diagram loses nothing by that, and a small one stays in the middle.
 */
export function fitPadding(
  cards: readonly Box[],
  canvas: { width: number; height: number },
  room: {
    framed?: boolean
    corner?: { width: number; height: number }
    /** The key, bottom left: its width from the left edge, its height from the bottom one. */
    key?: { width: number; height: number }
    minZoom?: number
    maxZoom?: number
  },
): FitPadding {
  const side = AIR + (room.framed ? FRAME.side : 0)
  const padding = {
    top: TITLE_ROOM + (room.framed ? FRAME.top : 0),
    bottom: toolbarRoom(canvas.width) + (room.framed ? FRAME.bottom : 0),
    left: side,
    right: side,
  }
  if (cards.length === 0) return padding
  const left = Math.min(...cards.map((card) => card.x))
  const top = Math.min(...cards.map((card) => card.y))
  const bounds = {
    x: left,
    y: top,
    width: Math.max(...cards.map((card) => card.x + card.width)) - left,
    height: Math.max(...cards.map((card) => card.y + card.height)) - top,
  }
  const viewWith = (around: FitPadding) => getViewportForBounds(bounds, canvas.width, canvas.height, room.minZoom ?? 0.2, room.maxZoom ?? 1, around)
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
  const key = room.key
  // On a phone the key stands in the row above the toolbar, in its room already.
  if (!key || canvas.width < NARROW) return fitted
  const underKey = (around: FitPadding) => {
    const view = viewWith(around)
    return cards.some((card) => onScreen(card, view).left < key.width && onScreen(card, view).bottom > canvas.height - key.height)
  }
  if (!underKey(fitted)) return fitted
  // Beside the key or above it: whichever shows the diagram larger.
  const beside = clearOfCorner({ ...padding, left: Math.max(padding.left, key.width + AIR) })
  const above = clearOfCorner({ ...padding, bottom: Math.max(padding.bottom, key.height + AIR) })
  return viewWith(beside).zoom >= viewWith(above).zoom ? beside : above
}
