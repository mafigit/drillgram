import type { Point, Size } from '@drillgram/model'
import { BoxIndex } from './boxIndex'
import { stepThrough } from './geometry'
import type { Box } from './geometry'
import { TOOLBAR_HEIGHT } from './fit'
import type { View } from './fit'

/** Between the form and the edge of the canvas, in px of the screen. */
const EDGE = 8
/** Between the form and the line, in px of the screen. */
const BESIDE = 12
/** The steps in which a place is looked for when no side of the line has one (px). */
const STEP = 16
/** The most places looked at, in steps of 16 px those of a canvas of 51 million px: more than an 8K screen has. */
export const MOST_PLACES = 200_000

/**
 * The panels that float over the canvas (the key, the zoom buttons, the minimap, the title), those
 * open in its corner (the decisions, the hints) and the toolbar of the diagram's tools, in px from `origin`'s top left corner (the canvas's unless
 * given). A form, a bar or a new card keeps clear of them. `title: false` leaves the title out:
 * a card whose edge lies under it is still seen (an empty diagram's first card stands there).
 */
export function floatingPanels(canvas: Element, origin: DOMRect = canvas.getBoundingClientRect(), { title = true } = {}): Box[] {
  const toolbar = canvas.ownerDocument.querySelector('[role="toolbar"][aria-label="Diagram tools"]')
  const panels = title ? '.vue-flow__panel:not(.pointer-events-none)' : '.vue-flow__panel:not(.pointer-events-none):not(.view-title-panel)'
  // The toolbar's own row: a form open in it (a new card's name) grows it upwards for a moment.
  const row = (element: Element, box: DOMRect) => (element === toolbar ? Math.max(box.top, box.bottom - TOOLBAR_HEIGHT) : box.top)
  // The panels open beside the canvas in its corner (the decisions, the hints, the history,
  // DiagramEditor.vue `side-panel`): a form or the bar over a card under one hid its words (#62).
  const beside = canvas.ownerDocument.querySelectorAll('.side-panel')
  return [...canvas.querySelectorAll(panels), ...beside, ...(toolbar ? [toolbar] : [])]
    .map((element) => [element, element.getBoundingClientRect()] as const)
    .filter(([, box]) => box.width > 0 && box.height > 0)
    .map(([element, box]) => ({ x: box.left - origin.left, y: row(element, box) - origin.top, width: box.width, height: box.bottom - row(element, box) }))
}

/** A box of the diagram (a card's rectangle) as the camera has it, in px of the canvas. */
export const seenAt = ({ x, y, width, height }: Box, camera: View): Box => ({ x: x * camera.zoom + camera.x, y: y * camera.zoom + camera.y, width: width * camera.zoom, height: height * camera.zoom })

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * Where the middle of the form for a line's label goes, in px of the canvas: beside the line, not
 * on it (under a line that runs across, right of one that runs down), past the cards at its ends
 * it would cover there, and on the canvas. Where that is under a panel floating over the canvas
 * (the key, the toolbar, the zoom buttons, the minimap, the title), on the line's other side, or
 * on one of the other two; failing all four, the free place nearest to the first. Where it can,
 * clear of every card (`cards`, the ends among them): a card lies over it and takes its presses.
 */
export function placeForm(o: {
  at: Point
  across: boolean
  /** Above the line (or the card) first, then below: a bar over a card. */
  above?: boolean
  size: { width: number; height: number }
  ends: readonly Box[]
  cards?: readonly Box[]
  /** The cards, where they are looked through more than once. */
  among?: BoxIndex
  room: { width: number; height: number }
  panels: readonly Box[]
}): Point {
  const { at, size, ends, room, panels } = o
  const cards = o.among ?? new BoxIndex(o.cards ?? [], room)
  const [halfW, halfH] = [size.width / 2, size.height / 2]
  const within = (want: number, half: number, length: number) => (length < 2 * (half + EDGE) ? length / 2 : Math.min(Math.max(want, half + EDGE), length - half - EDGE))
  const onCanvas = (p: Point): Point => ({ x: within(p.x, halfW, room.width), y: within(p.y, halfH, room.height) })
  const boxAt = (p: Point): Box => ({ x: p.x - halfW, y: p.y - halfH, ...size })
  // The cards at its ends that the form would cover there: across the form's width, or its height.
  const inColumn = ends.filter((end) => end.x < at.x + halfW && end.x + end.width > at.x - halfW)
  const inRow = ends.filter((end) => end.y < at.y + halfH && end.y + end.height > at.y - halfH)
  const below = { x: at.x, y: Math.max(at.y, ...inColumn.map((end) => end.y + end.height)) + BESIDE + halfH }
  const above = { x: at.x, y: Math.min(at.y, ...inColumn.map((end) => end.y)) - BESIDE - halfH }
  const right = { x: Math.max(at.x, ...inRow.map((end) => end.x + end.width)) + BESIDE + halfW, y: at.y }
  const left = { x: Math.min(at.x, ...inRow.map((end) => end.x)) - BESIDE - halfW, y: at.y }
  const sides = (o.above ? [above, below, right, left] : o.across ? [below, above, right, left] : [right, left, below, above]).map(onCanvas)

  const free = (p: Point) => !panels.some((panel) => overlaps(boxAt(p), panel))
  const clear = (p: Point) => {
    const box = boxAt(p)
    return !ends.some((end) => overlaps(box, end)) && !cards.any(box) && !(at.x > box.x && at.x < box.x + box.width && at.y > box.y && at.y < box.y + box.height)
  }
  const beside = sides.find((p) => free(p) && clear(p))
  if (beside) return beside
  // Nowhere beside the line: the free place nearest to where it wanted to be, clear of the cards;
  // else the first free side, or the free place nearest.
  const wanted = sides[0]!
  const places: Point[] = []
  const step = stepThrough({ width: room.width - 2 * (halfW + EDGE), height: room.height - 2 * (halfH + EDGE) }, STEP, MOST_PLACES)
  for (let y = halfH + EDGE; y <= room.height - halfH - EDGE; y += step) {
    for (let x = halfW + EDGE; x <= room.width - halfW - EDGE; x += step) if (free({ x, y })) places.push({ x, y })
  }
  const far = (p: Point) => Math.hypot(p.x - wanted.x, p.y - wanted.y)
  places.sort((a, b) => far(a) - far(b))
  return places.find(clear) ?? sides.find(free) ?? places[0] ?? wanted
}

/** Whether a line runs more across than down where its label goes: the piece of its route nearest the label. */
export function runsAcross(route: readonly Point[], label: Point): boolean {
  let nearest = { dx: 1, dy: 0, far: Infinity }
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [route[i - 1]!, route[i]!]
    const far = Math.hypot((a.x + b.x) / 2 - label.x, (a.y + b.y) / 2 - label.y)
    if (far < nearest.far && (a.x !== b.x || a.y !== b.y)) nearest = { dx: b.x - a.x, dy: b.y - a.y, far }
  }
  return Math.abs(nearest.dx) >= Math.abs(nearest.dy)
}

/**
 * Where the form of a line's label stands, drawn on the diagram beside the line (`placeForm`): the
 * point of the diagram its middle goes to, and how much larger than the diagram it is drawn. Where
 * the diagram is shown small it keeps its own size (`form`, px), so that what is typed is as big as
 * on any form. `label`, `route` and `ends` in px of the diagram, what is in the way in px of the canvas.
 */
export function placeLineForm(o: {
  label: Point
  route: readonly Point[]
  form: Size
  ends: readonly Box[]
  camera: Point & { zoom: number }
  room: Size
  panels: readonly Box[]
  cards?: readonly Box[]
}): { at: Point; scale: number } {
  const { x, y, zoom } = o.camera
  const scale = Math.max(1, 1 / zoom)
  const middle = placeForm({
    at: { x: o.label.x * zoom + x, y: o.label.y * zoom + y },
    across: runsAcross(o.route, o.label),
    size: { width: o.form.width * scale * zoom, height: o.form.height * scale * zoom },
    ends: o.ends.map((end) => seenAt(end, o.camera)),
    cards: o.cards,
    room: o.room,
    panels: o.panels,
  })
  return { at: { x: (middle.x - x) / zoom, y: (middle.y - y) / zoom }, scale }
}

/** The room a card's tools take over its top edge, px of the screen. */
const TOOLS_ROOM = 40

/**
 * Whether a card's tools float under it rather than over its top edge: where they would leave the
 * canvas there, or lie under a panel floating over it. All in px of the canvas.
 */
export function toolsBelow(card: Box, panels: () => readonly Box[]): boolean {
  const above = { x: card.x, y: card.y - TOOLS_ROOM, width: card.width, height: TOOLS_ROOM }
  return above.y < 0 || panels().some((panel) => overlaps(above, panel))
}

/** The least height of a card's form, from its title to Save: lower, it lies over the toolbar. */
const FORM_ROOM = 240

/**
 * Where a card's form floats (#80), in px of the screen: by the card's top right corner `at`, as
 * wide as `width`, inside the canvas and over no toolbar under it. It is the room the form may
 * take: from `top`, `height` high, with its left edge at `left`; the form starts `offset` down in
 * it, 60 px above the corner, and comes up as far as it needs to show all of it. Where it is
 * higher than the room, its fields scroll under Save and Cancel. Where the canvas above the
 * toolbar is lower than a form can be (`FORM_ROOM`), it may lie over the toolbar.
 */
export function cardFormRoom(o: { at: Point; width: number; canvas: Box; toolbar?: Box }): { left: number; top: number; height: number; offset: number } {
  const { at, width, canvas, toolbar } = o
  const left = Math.max(canvas.x + EDGE, Math.min(at.x + 8, canvas.x + canvas.width - width - EDGE))
  const top = canvas.y + EDGE
  let floor = canvas.y + canvas.height - EDGE
  const under = toolbar && toolbar.x < left + width && left < toolbar.x + toolbar.width
  if (under && toolbar.y - EDGE - top >= FORM_ROOM) floor = Math.min(floor, toolbar.y - EDGE)
  const height = Math.max(0, floor - top)
  return { left, top, height, offset: Math.max(0, Math.min(at.y - 60 - top, height)) }
}
