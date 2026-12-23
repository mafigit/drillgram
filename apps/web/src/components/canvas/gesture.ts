import type { Point } from '@drillgram/model'
import { zoomed } from './camera'
import type { Limits } from './camera'
import type { View } from './fit'

// What the wheel, a trackpad and fingers do to the camera on the canvas that paints the display
// list (DisplayCanvas.vue): Vue Flow's zoom (d3-zoom) with the props DiagramEditor.vue gives it,
// as a rule of its own. The core has the same (packages/core src/canvas/gesture.rs, #119); both are
// checked beside Vue Flow's own on seeded turns and hands (js/__tests__/canvasInput.spec.ts).

type Room = { width: number; height: number }
type Box = Point & Room

/** How far the view moves for a px of the wheel (`pan-on-scroll-speed`). */
const PAN_SPEED = 0.5
/** The px a finger or the mouse may move and still press (`pane-drag-threshold`). */
const PRESS = 1

/** A turn of the wheel as the browser says it. */
export interface Turn {
  at: Point
  x: number
  y: number
  /** `deltaMode`: px, lines or pages. */
  mode?: number
  ctrl?: boolean
  shift?: boolean
  /** The key that makes the wheel zoom is down. */
  zoomKey?: boolean
  mac?: boolean
  /** Over the minimap: it always zooms, about the middle of the canvas. */
  minimap?: boolean
}

/** The camera after a turn of the wheel. */
export function wheeled(camera: View, turn: Turn, canvas: Room, limits: Limits): View {
  if (turn.minimap || turn.ctrl || turn.zoomKey) {
    const each = turn.mode === 1 ? 0.05 : turn.mode ? 1 : 0.002
    // A pinch on a Mac's trackpad comes in steps a tenth as large.
    const zoom = camera.zoom * 2 ** (-turn.y * each * (turn.ctrl && turn.mac ? 10 : 1))
    // A turn that zooms no further leaves the view to the last bit.
    const stays = Math.max(limits.min, Math.min(limits.max, zoom)) === camera.zoom
    if (turn.minimap ? turn.y === 0 : turn.zoomKey && stays) return camera
    return zoomed(camera, zoom, turn.minimap ? { x: canvas.width / 2, y: canvas.height / 2 } : turn.at, limits)
  }
  const lines = turn.mode === 1 ? 20 : 1
  // With Shift a wheel moves the view aside; on a Mac the browser itself turns it so.
  const [x, y] = turn.shift && !turn.mac ? [turn.y * lines, 0] : [turn.x * lines, turn.y * lines]
  const { zoom } = camera
  return { x: camera.x + zoom * (-(x / zoom) * PAN_SPEED), y: camera.y + zoom * (-(y / zoom) * PAN_SPEED), zoom }
}

/** A finger on the canvas, or the mouse, px of the canvas. */
export interface Finger extends Point {
  id: number
}

interface Hold {
  id: number
  at: Point
  on: Point
}

/** The fingers that move the view: the first two on the canvas, one at the least, each with the point of the diagram it holds. */
export interface Hand {
  fingers: readonly [Hold, ...Hold[]]
  /** Where they left the view: moved by anything else since, they take hold anew. */
  camera: View
  /** The first of them where it went down, while it moved no further than a press does. */
  from?: { id: number; at: Point }
}

const under = (camera: View, at: Point): Point => ({ x: (at.x - camera.x) / camera.zoom, y: (at.y - camera.y) / camera.zoom })
const square = (p: Point, q: Point) => (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y)
const middle = (p: Point, q: Point): Point => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })

/** Whether what went down at `from` moved the view: further than a press does. */
export const moved = (from: Point, to: Point) => square(from, to) > PRESS * PRESS

/** The camera that has what the fingers hold under them. */
function held(camera: View, [a, b]: Hand['fingers'], limits: Limits): View {
  const [at, on] = b ? [middle(a.at, b.at), middle(a.on, b.on)] : [a.at, a.on]
  const grown = b ? Math.sqrt(square(a.at, b.at) / square(a.on, b.on)) : NaN
  // Two fingers in one point have no stretch between them to grow by: the zoom stays.
  const zoom = Number.isNaN(grown) ? camera.zoom : Math.max(limits.min, Math.min(limits.max, grown))
  return { x: at.x - on.x * zoom, y: at.y - on.y * zoom, zoom }
}

/** The camera, and what is held, as fingers go down, move and lift: `fingers` are all that are on the canvas now. */
export function touched(camera: View, before: Hand | undefined, what: 'down' | 'move' | 'up', fingers: readonly Finger[], limits: Limits): { camera: View; hand?: Hand } {
  const same = before?.camera.x === camera.x && before.camera.y === camera.y && before.camera.zoom === camera.zoom
  const holding: readonly Hold[] = !before || same ? (before?.fingers ?? []) : before.fingers.map((one) => ({ ...one, on: under(camera, one.at) }))
  const there = (id: number) => fingers.find((finger) => finger.id === id)
  const kept = ([first, ...rest]: readonly Hold[], from: Hand['from']) => (first ? { camera, hand: { fingers: [first, ...rest] as const, camera, ...(from && { from }) } } : { camera })
  if (what === 'down') {
    const anew = !holding.some(({ id }) => there(id))
    const all = anew ? [] : [...holding]
    for (const { id, x, y } of fingers) if (all.length < 2 && !all.some((one) => one.id === id)) all.push({ id, at: { x, y }, on: under(camera, { x, y }) })
    return kept(all, anew ? all[0] && { id: all[0].id, at: all[0].at } : before?.from)
  }
  if (what === 'up') {
    const [first, ...rest] = holding.filter(({ id }) => there(id))
    return kept(first ? [{ ...first, on: under(camera, first.at) }, ...rest] : [], before?.from)
  }
  const [first, ...rest] = holding.map((one) => {
    const { x, y } = there(one.id) ?? one.at
    return { ...one, at: { x, y } }
  })
  if (!first) return { camera }
  const now = [first, ...rest] as const
  const from = before?.from
  const alone = from && fingers.length === 1 ? there(from.id) : undefined
  if (alone && !moved(from!.at, alone)) return kept(now, from)
  const to = held(camera, now, limits)
  return { camera: to, hand: { fingers: now, camera: to } }
}

/**
 * How many px of the diagram a px of the minimap is, as Vue Flow's has it: it shows the cards and the
 * part of the diagram on the canvas, whichever reaches further.
 */
export function minimapScale(cards: readonly Box[], camera: View, canvas: Room, map: Room): number {
  const shown = onMinimap(cards, camera, canvas)
  return Math.max(shown.width / map.width, shown.height / map.height)
}

/** What the minimap shows of the diagram: the cards, and the part on the canvas. */
export function onMinimap(cards: readonly Box[], camera: View, canvas: Room): Box {
  const seen = { x: -camera.x / camera.zoom, y: -camera.y / camera.zoom, width: canvas.width / camera.zoom, height: canvas.height / camera.zoom }
  if (cards.length === 0) return seen
  let [left, top, right, bottom] = [seen.x, seen.y, seen.x + seen.width, seen.y + seen.height]
  for (const { x, y, width, height } of cards) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + width)
    bottom = Math.max(bottom, y + height)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** The camera after a drag of `by` px of the minimap, one step of the pointer: the part on the canvas goes with it. */
export function minimapDragged(camera: View, by: Point, scale: number): View {
  const far = scale * camera.zoom
  return { x: camera.x - by.x * far, y: camera.y - by.y * far, zoom: camera.zoom }
}
