import type { Point, Size } from '@drillgram/model'

// Where the panels that float over the page go by the point they were asked for at (a card's
// corner, the pointer), in px of the window: never outside it. Those that keep clear of the cards
// are placed by formPlace.ts and barPlace.ts.

/**
 * The room each takes, and where its corner goes from the point. `edge`: what it keeps to the
 * window's edges. A form taller than its room scrolls in itself.
 */
export const FLOATS = {
  /** The tags of a card. */
  tags: { width: 300, height: 260, right: 8, down: -40, edge: 8 },
  /** The icons of a card. */
  icons: { width: 360, height: 430, right: 8, down: -40, edge: 8 },
  /** The form or the list of what the quick menu started: about the point the ring was opened at. */
  adding: { width: 340, height: 300, right: -170, down: -28, edge: 8 },
  /** A frame's form: below the point, with all it has, from its title to its buttons. */
  group: { width: 290, height: 370, right: 0, down: 12, edge: 8 },
  /** A comment, beside its pin. */
  comment: { width: 336, height: 344, right: 12, down: -8, edge: 16 },
} as const
export type Floating = keyof typeof FLOATS

/** The top left corner of a panel asked for at `at`: beside the point, moved in from the window's edges where it must be. */
export function placeFloating(what: Floating, at: Point, window: Size): { left: number; top: number } {
  const { width, height, right, down, edge } = FLOATS[what]
  const within = (value: number, room: number) => Math.max(edge, Math.min(value, room - edge))
  return { left: within(at.x + right, window.width - width), top: within(at.y + down, window.height - height) }
}

/**
 * The quick menu's ring of `count` round buttons about the pointer: its middle, moved in from the
 * window's edges where it must be, and each button's middle from there, evenly around, the first at
 * the top. Wider with more buttons, so their names stay apart.
 */
export function placeRing(count: number, at: Point, window: Size): { centre: Point; buttons: Point[] } {
  const radius = Math.max(76, count * 17)
  /** Room the ring needs around its middle, so it never leaves the window. */
  const reach = radius + 56
  const within = (value: number, size: number) => Math.min(Math.max(value, reach), Math.max(size - reach, reach))
  return {
    centre: { x: within(at.x, window.width), y: within(at.y, window.height) },
    buttons: Array.from({ length: count }, (_, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / count
      return { x: Math.round(radius * Math.cos(angle)), y: Math.round(radius * Math.sin(angle)) }
    }),
  }
}
