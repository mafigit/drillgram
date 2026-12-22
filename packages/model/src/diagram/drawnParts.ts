import { SVG_TEXT_COLOUR, isSvgColour } from './svgDrawing'
import * as turning from './turning'

// What the imports that keep figures as drawn (J181: Excalidraw, draw.io) draw them with: the
// room round them, numbers as SVG writes them, paths through points and the heads of arrows.

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }

/** Room kept round figures kept as drawn, for their lines, and the least they take, to be seen and pressed. */
export const DRAWN_ROOM = 4
export const DRAWN_LEAST = 8

/** What a drawing draws black: the theme's text, which is light on a dark ground. */
const BLACK = new Set(['#000', '#000000', '#1e1e1e', '#1e1e1eff', 'black'])

/** A number of a drawing, as SVG writes it: two places at most. */
export const num = (n: number) => Math.round(n * 100) / 100

/** A colour of a drawing, as a drawing kept as drawn may have it: black as the theme's text; none for one that is none. */
export function drawnColour(colour: string | undefined): string | undefined {
  if (colour === undefined || colour === 'transparent' || !isSvgColour(colour)) return undefined
  return BLACK.has(colour.toLowerCase()) ? SVG_TEXT_COLOUR : colour
}

/** Several rectangles as one round them all. */
export function around(rects: readonly Rect[]): Rect {
  const [x, y] = [Math.min(...rects.map((r) => r.x)), Math.min(...rects.map((r) => r.y))]
  return { x, y, width: Math.max(...rects.map((r) => r.x + r.width)) - x, height: Math.max(...rects.map((r) => r.y + r.height)) - y }
}

/** The least rectangle round points. */
export function boundsOfPoints(points: readonly Point[]): Rect {
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

/** A rectangle grown to the least that can be seen and pressed, round its middle. */
export function leastRect(r: Rect): Rect {
  const [wider, taller] = [Math.max(0, DRAWN_LEAST - r.width), Math.max(0, DRAWN_LEAST - r.height)]
  return { x: r.x - wider / 2, y: r.y - taller / 2, width: r.width + wider, height: r.height + taller }
}

/** Where figures kept as drawn lie: round them with room for their lines, and never less than can be pressed. */
export function drawnRect(figures: Rect): Rect {
  return leastRect({ x: figures.x - DRAWN_ROOM, y: figures.y - DRAWN_ROOM, width: figures.width + 2 * DRAWN_ROOM, height: figures.height + 2 * DRAWN_ROOM })
}

/** The path through points, from `origin`. */
export const pathThrough = (points: readonly Point[], origin: Point, closed = false) =>
  points.map((p, at) => `${at === 0 ? 'M' : 'L'}${num(p.x - origin.x)} ${num(p.y - origin.y)}`).join(' ') + (closed ? ' Z' : '')

/** The path round a rectangle, from `origin`. */
export const pathRound = (r: Rect, origin: Point) =>
  pathThrough(
    [
      { x: r.x, y: r.y },
      { x: r.x + r.width, y: r.y },
      { x: r.x + r.width, y: r.y + r.height },
      { x: r.x, y: r.y + r.height },
    ],
    origin,
    true,
  )

/** An arrow's head at `tip`, come from `from`: two strokes back from its tip. */
export function headAt(tip: Point, from: Point, origin: Point): string | undefined {
  const [dx, dy] = [tip.x - from.x, tip.y - from.y]
  const length = Math.hypot(dx, dy)
  if (length === 0) return undefined
  const [ux, uy] = [dx / length, dy / length]
  const size = Math.min(16, length / 2)
  const side = (turn: number) => ({ x: tip.x - size * (ux * turning.cos(turn) - uy * turning.sin(turn)), y: tip.y - size * (uy * turning.cos(turn) + ux * turning.sin(turn)) })
  return pathThrough([side(Math.PI / 7), tip, side(-Math.PI / 7)], origin)
}
