import { FRAME } from '@drillgram/model'
import { FAR_NAME_MOST, farLabelFont, litLabelFont } from './labelPlaces'
import { placeFit, placeWhole, toolbarRoom } from './fit'
import type { Fit, FitRoom, View } from './fit'
import type { Box } from './geometry'

// What the canvas's controls (CanvasControls.vue) decide by the view alone: what of the diagram is
// in sight, how much of it a fit shows, the sizes that go with the zoom. Pure, so that the core has
// the same rules (packages/core src/canvas/camera.rs, #119).

type Room = { width: number; height: number }

/** Zoomed out below it a card says its name larger, and its kind by a chip (main.css `.is-far`). */
export const FAR = 0.9
/** Below it a line's label waits, or is drawn larger (main.css `.is-far-labels`). */
export const FAR_LABELS = 0.7

/** How far the canvas zooms in (how far out: fit.ts), and how much a press on a zoom button does. */
export const MAX_ZOOM = 2
export const ZOOM_STEP = 1.2

export interface Limits {
  min: number
  max: number
}

/** Zoomed about a point of the canvas, within the limits: what stands under the point stays there. */
export function zoomed(camera: View, zoom: number, at: { x: number; y: number }, limits: Limits): View {
  const [x, y] = [(at.x - camera.x) / camera.zoom, (at.y - camera.y) / camera.zoom]
  const to = Math.max(limits.min, Math.min(limits.max, zoom))
  return { x: at.x - x * to, y: at.y - y * to, zoom: to }
}

/** A point of the diagram in the middle of the canvas. */
export const centred = (at: { x: number; y: number }, zoom: number, canvas: Room): View => ({ x: canvas.width / 2 - at.x * zoom, y: canvas.height / 2 - at.y * zoom, zoom })

/**
 * Some cards brought near (those a step of the tour works on): as large as the room left inside the
 * `padding`, px of the canvas, and the limits let them be, in the middle of the canvas or, where they
 * would reach into the padding there, moved out of it as far as that goes. As Vue Flow's `fitView`.
 */
export function near(boxes: readonly Box[], canvas: Room, padding: { top: number; bottom: number; left: number; right: number }, { min, max }: Limits): View {
  const [left, top] = [Math.min(...boxes.map(({ x }) => x)), Math.min(...boxes.map(({ y }) => y))]
  const [width, height] = [Math.max(...boxes.map((box) => box.x + box.width)) - left, Math.max(...boxes.map((box) => box.y + box.height)) - top]
  const kept = { top: Math.floor(padding.top), bottom: Math.floor(padding.bottom), left: Math.floor(padding.left), right: Math.floor(padding.right) }
  const zoom = Math.min(max, Math.max(min, Math.min((canvas.width - kept.left - kept.right) / width, (canvas.height - kept.top - kept.bottom) / height)))
  /** Where the camera stands along one side of the canvas. */
  const along = (from: number, long: number, side: number, before: number, after: number) => {
    const at = side / 2 - (from + long / 2) * zoom
    const lacks = (is: number, asked: number) => Math.max(0, asked - Math.floor(is))
    return at + lacks(from * zoom + at, before) - lacks(side - ((from + long) * zoom + at), after)
  }
  return { x: along(left, width, canvas.width, kept.left, kept.right), y: along(top, height, canvas.height, kept.top, kept.bottom), zoom }
}

/** Where a box of the diagram is on the canvas. */
export function onCanvas(box: Box, { x, y, zoom }: View): Box {
  return { x: box.x * zoom + x, y: box.y * zoom + y, width: box.width * zoom, height: box.height * zoom }
}

/** Whether two boxes lie clear of each other, side by side at the least. */
export function apart(a: Box, b: Box): boolean {
  return a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height
}

/**
 * Whether a card is in sight: on the canvas, clear of the toolbar and of the minimap. On a
 * diagram with a frame around its cards, with the room the frame takes beyond them (`framed`): the
 * frame is no card, and a card at the edge of the screen has its frame cut off. `corner`: the room
 * taken top right.
 */
export function inSight(box: Box, { x, y, zoom }: View, canvas: Room, corner: Room | null, framed = false): boolean {
  const left = box.x * zoom + x
  const top = box.y * zoom + y
  const right = left + box.width * zoom
  const bottom = top + box.height * zoom
  const room = framed ? { side: FRAME.side * zoom, top: FRAME.top * zoom, bottom: FRAME.bottom * zoom } : { side: 0, top: 0, bottom: 0 }
  const { width: canvasWidth, height: canvasHeight } = canvas
  if (left - room.side < 0 || top - room.top < 0 || right + room.side > canvasWidth || bottom + room.bottom > canvasHeight - toolbarRoom(canvasWidth)) return false
  return !corner || right <= canvasWidth - corner.width || top >= corner.height
}

/** Whether a card stands under the key as it takes this room (fit.ts): bottom left of the canvas. */
export function underKey(box: Box, { x, y, zoom }: View, canvas: Room, key: Room): boolean {
  const left = box.x * zoom + x
  const bottom = (box.y + box.height) * zoom + y
  return left < key.width && bottom > canvas.height - key.height
}

/**
 * What of the diagram is on the canvas, px of the diagram, clear of the title and the toolbar, in
 * steps of 40 px of the screen: a selected card's labels are placed in it (#78), and not again at
 * every step of a drag.
 */
export function partShown({ x, y, zoom }: View, { width, height }: Room): Box {
  const step = (value: number) => Math.round(value / 40) * 40
  return { x: (24 - step(x)) / zoom, y: (56 - step(y)) / zoom, width: (width - 48) / zoom, height: (height - toolbarRoom(width) - 56) / zoom }
}

/** The panels floating over the canvas, px of the diagram, 4 px of the screen round each: far labels keep clear of them (#77, #78). */
export function panelsOver(panels: readonly Box[], { x, y, zoom }: View): Box[] {
  return panels.map((p) => ({ x: (p.x - 4 - x) / zoom, y: (p.y - 4 - y) / zoom, width: (p.width + 8) / zoom, height: (p.height + 8) / zoom }))
}

/** A card's name far out: 12 px of the screen at the least, up to FAR_NAME_MOST px of the diagram (three lines in a card), in steps of 2. */
export const farNameSize = (zoom: number) => Math.min(FAR_NAME_MOST, Math.max(22, Math.ceil(12 / zoom / 2) * 2))

/** The size a selected card's line labels are drawn at: grown below FAR_LABELS alone (farLabels.ts `litLabelFont`). */
export const litFontAt = (zoom: number) => (zoom < FAR_LABELS ? litLabelFont(zoom) : 12)

/** Whether two views are the same to the eye. */
export const sameView = (a: View, b: View) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.zoom - b.zoom) < 1e-3

/**
 * Whether the lines' labels wait at this zoom: not drawn, unless their line is pointed at or tapped.
 * `drawnAt`: whether they are drawn at this size of a label zoomed out; none: always.
 */
export function labelsWait(zoom: number, drawnAt?: (font: number) => boolean): boolean {
  return drawnAt !== undefined && zoom < FAR_LABELS && !drawnAt(farLabelFont(zoom))
}

/** The view that shows the cards, the frames and the lines' labels (`placeFit`), the labels left out where they wait at that zoom. */
export function viewShowing({ cards, canvas, room, frames, labels, drawnAt }: { cards: readonly Box[]; canvas: Room; room: FitRoom; frames: readonly Box[]; labels: readonly Box[]; drawnAt?: (font: number) => boolean }): Fit {
  const view = placeFit(cards, canvas, { ...room, maxZoom: 1 }, [...frames, ...labels])
  // Where the labels wait at that zoom, they are not drawn: what is, the cards and the frames, as
  // large as it fits while they still wait (#66). A label the engine put far beside its line kept
  // the opened Kubernetes Cluster on a tablet at 0.26, where its names are 9 px.
  if (labels.length > 0 && labelsWait(view.zoom, drawnAt)) {
    const far = { ...room, maxZoom: Math.min(1, FAR_LABELS - 0.005) }
    // Where not all of it is shown, the part that reads has no say of the labels: without them it is
    // the one just found, which takes the longest to look for on a large diagram (#105).
    const bare = view.whole ? placeFit(cards, canvas, far, frames) : placeWhole(cards, canvas, far, frames)
    if (bare && bare.zoom > view.zoom && labelsWait(bare.zoom, drawnAt)) return bare
  }
  return view
}

/**
 * The minimap (J45): whether the view has room for it (`room`), whether it stays whatever is in
 * sight (`kept`: the diagram has camera marks, J73, which are on it), and whether it shows: while
 * the diagram does not fit. `cornerTaken`: a panel holds the top right corner; `ownList`: a flow or
 * an interaction, whose list takes that corner.
 */
export function minimapOf({ cards, cornerTaken, ownList, marks, fits }: { cards: number; cornerTaken: boolean; ownList: boolean; marks: number; fits: boolean }): { room: boolean; kept: boolean; shown: boolean } {
  const room = cards > 0 && !cornerTaken && !ownList
  const kept = room && marks > 0
  return { room, kept, shown: room && (kept || !fits) }
}
