import { FRAME, GROUP_FRAME } from '@drillgram/model'
import type { Point } from '@drillgram/model'
import type { Box } from './geometry'
import { SANS } from '../../scene/text'

/**
 * The most a card's name takes zoomed far out, px of the diagram (CanvasControls.vue `farName`):
 * a label is never larger than the names of the cards it joins.
 */
export const FAR_NAME_MOST = 34

// The names on frames, where they are drawn (DiagramEditor.vue's template): a line runs around
// them as around a card, and no label lies on them (J42, J79). The frame itself is crossed by the
// lines into it. Measured as the template draws them, with a text measure (`textWidth`).

export { frameTag } from '../../scene/frames'

/** How wide a text is in a CSS font. */
export type Measure = (text: string, font: string) => number

const FONT = SANS
/** Beyond the name as measured: the browser lays text out a little differently from the canvas. */
const SLACK = 2

/**
 * The name of a frame around cards (a group): a button at its top left, `top-1` and `left-1.5`
 * inside the 1 px line (`left-8` after a cloud's icon, which then counts as part of the name),
 * `px-1.5 py-0.5`, the name semibold at 12 px and what it is at 10 px under it, each a line of
 * 1.25; never wider than the frame less 36 px (62 with the icon), and above the frame's cards.
 */
export function groupNameBox(frame: Box, name: { name: string; type?: string; icon?: boolean }, measure: Measure): Box {
  const inner = { x: frame.x + 1, y: frame.y + 1, width: frame.width - 2 }
  const left = name.icon ? 32 : 6
  const text = Math.max(measure(name.name, `600 12px ${FONT}`), name.type ? measure(`[${name.type}]`, `10px ${FONT}`) : 0)
  const width = Math.min(text + 12, inner.width - (name.icon ? 62 : 36))
  // The icon stands `top-1.5 left-1.5`, 24 px.
  const height = Math.max(4 + 15 + (name.type ? 12.5 : 0), name.icon ? 26 : 0)
  const x = inner.x + 6 - SLACK
  const y = inner.y + 4 - SLACK
  const right = inner.x + left + width + SLACK
  // Clear of the cards under it, which stand `GROUP_FRAME.top` below the frame's line.
  const bottom = Math.min(inner.y + 4 + height + SLACK, frame.y + GROUP_FRAME.top - SLACK)
  return { x, y, width: right - x, height: bottom - y }
}

/**
 * The name of the opened box on its frame: `px-5 pt-4` inside the 2 px line, its kind's chip
 * (24 px), the name semibold at 14 px and its kind in brackets at 12 px, 8 px apart; as wide as
 * that, never wider than the frame. Grown far out by `scale` about its top left, the padding
 * not (`boundaryNameAt`); without its kind where it has none.
 */
export function boundaryNameBox(frame: Box, name: { name: string; kind?: string; instances?: string }, measure: Measure, scale = 1): Box {
  const inner = { x: frame.x + 2, y: frame.y + 2, width: frame.width - 4 }
  const width = Math.min(20 + rowWidth(name, measure) * scale + 20 + SLACK, inner.width)
  const height = Math.min(16 + 24 * scale + SLACK, FRAME.top - 2 * SLACK)
  return { x: inner.x - SLACK, y: inner.y - SLACK, width: width + SLACK, height: height + SLACK }
}

/** The chip, the name, and its kind with a deployment node's instance count (J84) where it has a kind: px at their own size. */
function rowWidth(name: { name: string; kind?: string; instances?: string }, measure: Measure): number {
  const named = 24 + 8 + measure(name.name, `600 14px ${FONT}`)
  if (name.kind === undefined) return named
  const count = name.instances ? 8 + measure(`x${name.instances}`, `600 12px ${FONT}`) : 0
  return named + 8 + measure(name.kind, `12px ${FONT}`) + count
}

/** The least a name is on the screen far out, px: a card's (CanvasControls.vue `farName`). */
const LEGIBLE_NAME = 12
/** The opened box's name's own size, px of the diagram (`text-sm`). */
const BOUNDARY_FONT = 14

/**
 * The size the opened box's name is drawn at, px of the diagram: its own 14 near in, else 12 px
 * of the screen at the least, in steps of 2, as a card's name far out (#76). A size that changes
 * only in steps leaves it, and the labels kept off it, alone while the zoom glides.
 */
export function farBoundaryFont(zoom: number): number {
  return Math.max(BOUNDARY_FONT, Math.ceil(LEGIBLE_NAME / zoom / 2) * 2)
}

/**
 * How the opened box's name is drawn at `font` px of the diagram (`farBoundaryFont`): grown by
 * `scale` with its kind where the frame is wide enough, else the name alone; none where even
 * that is wider than the frame, or higher than the room above its cards: then it waits, and the
 * view's title says it (#76).
 */
export function boundaryNameAt(frame: Box, name: { name: string; kind: string; instances?: string }, font: number, measure: Measure): { scale: number; kind: boolean } | undefined {
  const scale = font / BOUNDARY_FONT
  if (scale <= 1) return { scale: 1, kind: true }
  if (16 + 24 * scale + SLACK > FRAME.top - 2 * SLACK - 2) return undefined
  const room = frame.width - 4 - 20 - 20 - SLACK
  if (rowWidth(name, measure) * scale <= room) return { scale, kind: true }
  if (rowWidth({ name: name.name }, measure) * scale <= room) return { scale, kind: false }
  return undefined
}

/** A group's name's own size, px of the diagram (`text-xs`). */
const GROUP_FONT = 12
/** Below this zoom a card says its name alone, larger (CanvasControls.vue `FAR`), and so does a group. */
const FAR = 0.9
/** Where a group's grown name ends, px under the frame's line: 2 px above its cards (`GROUP_FRAME.top`). */
const GROUP_NAME_FLOOR = GROUP_FRAME.top - 1 - 2

/**
 * The size a group's name is drawn at, px of the diagram: its own 12 near in; far out (below 0.9,
 * where a card says its name alone) 12 px of the screen at the least, in steps of 2, never larger
 * than a card's name far out (FAR_NAME_MOST). Steps leave it, and what keeps off it, alone while
 * the zoom glides.
 */
export function farGroupFont(zoom: number): number {
  if (zoom >= FAR) return GROUP_FONT
  return Math.min(FAR_NAME_MOST, Math.max(GROUP_FONT + 2, Math.ceil(LEGIBLE_NAME / zoom / 2) * 2))
}

/** A group's name grown far out: its size, where its top stands under the frame's line (px, less than 0 above it), and the box it takes. */
export type GrownGroupName = { font: number; top: number; box: Box }

/** A frame and how wide and high its name is at its own size, with what it is under it and a cloud's icon before it. */
export type NamedFrame = { frame: Box; wide: number; high: number }

export function namedFrame(frame: Box, name: { name: string; type?: string; icon?: boolean }, measure: Measure): NamedFrame {
  const text = Math.max(measure(name.name, `600 12px ${FONT}`), name.type ? measure(`[${name.type}]`, `10px ${FONT}`) : 0)
  // The button, `py-0.5` around a line of 15 px and one of 12.5 for what it is; the icon stands 2 px lower, 24 px.
  return { frame, wide: (name.icon ? 32 : 6) - 6 + (text + 12), high: Math.max(4 + 15 + (name.type ? 12.5 : 0), name.icon ? 26 : 0) }
}

/**
 * Where a group's name stands grown to `font` px of the diagram, with what it is under it: the
 * name, what it is and a cloud's icon grow together, as `groupNameBox` has them at their own size,
 * about the frame's top left while they fit above the cards, else up from 2 px above the cards,
 * past the frame's line. The largest step down from `font` that stays inside the frame's width
 * (clear of its ×) and that `clear` takes; none where no step larger than its own size does: it
 * is drawn as ever then.
 */
export function groupNameAt(frame: Box, name: { name: string; type?: string; icon?: boolean }, font: number, clear: (box: Box) => boolean, measure: Measure): GrownGroupName | undefined {
  return grown(namedFrame(frame, name, measure), font, clear)
}

/** The most room the name of a frame takes at a zoom, where nothing is in its way; none where it is at its own size. */
export const grownIn = (named: NamedFrame, zoom: number): Box | undefined => grown(named, farGroupFont(zoom), () => true)?.box

function grown({ frame, wide, high }: NamedFrame, font: number, clear: (box: Box) => boolean): GrownGroupName | undefined {
  const inner = { x: frame.x + 1, y: frame.y + 1, width: frame.width - 2 }
  for (let size = font; size > GROUP_FONT; size -= 2) {
    const scale = size / GROUP_FONT
    const width = wide * scale
    // Inside the frame less 30 px, as at its own size: clear of the × at its top right.
    if (6 + width > inner.width - 30) continue
    const height = high * scale
    const top = Math.min(4, GROUP_NAME_FLOOR - height)
    const y = inner.y + top - SLACK
    const bottom = Math.min(inner.y + top + height + SLACK, frame.y + GROUP_FRAME.top)
    const box = { x: inner.x + 6 - SLACK, y, width: width + 2 * SLACK, height: bottom - y }
    if (clear(box)) return { font: size, top, box }
  }
  return undefined
}

/**
 * Whether nothing lies on `box`: none of `boxes` (a frame's line is one without a width or a
 * height) and no piece of the lines `routes`. A box that only touches it lies beside it.
 */
export function clearOf(box: Box, boxes: readonly Box[], routes: readonly (readonly Point[])[]): boolean {
  const on = (other: Box) => other.x < box.x + box.width && box.x < other.x + other.width && other.y < box.y + box.height && box.y < other.y + other.height
  const across = (a: Point, b: Point) => {
    // The piece cut to the box's columns, then whether what is left of it reaches its rows.
    const [from, to] = a.x <= b.x ? [a, b] : [b, a]
    const x0 = Math.max(from.x, box.x)
    const x1 = Math.min(to.x, box.x + box.width)
    if (x0 > x1) return false
    const at = (x: number) => (to.x === from.x ? from.y : from.y + ((to.y - from.y) * (x - from.x)) / (to.x - from.x))
    const [y0, y1] = to.x === from.x ? [Math.min(from.y, to.y), Math.max(from.y, to.y)] : [Math.min(at(x0), at(x1)), Math.max(at(x0), at(x1))]
    if (y0 >= box.y + box.height || y1 <= box.y) return false
    // A piece along the box's edge only touches it.
    return !(x0 === x1 && (x0 === box.x || x0 === box.x + box.width))
  }
  return boxes.every((other) => !on(other)) && routes.every((route) => route.every((point, i) => i === 0 || !across(route[i - 1]!, point)))
}

const apart = (a: Box, b: Box, gap: number) =>
  a.x + a.width + gap <= b.x || b.x + b.width + gap <= a.x || a.y + a.height + gap <= b.y || b.y + b.height + gap <= a.y

/**
 * The names that can stand in the way of lines as cards do: those at least `gap` away from every
 * card and from every name before them. The layout engine takes no cards that touch; a name that
 * a card reaches (a card of another frame dragged close) is left out instead.
 */
export function namesInTheWay(names: readonly Box[], cards: readonly Box[], gap = 1): Box[] {
  const kept: Box[] = []
  for (const name of names) {
    if (cards.every((card) => apart(name, card, gap)) && kept.every((other) => apart(name, other, gap))) kept.push(name)
  }
  return kept
}
