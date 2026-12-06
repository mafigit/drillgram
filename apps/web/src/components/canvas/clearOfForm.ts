import type { Box } from './geometry'

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * How far the view moves up (px of the screen, 0 or less) so that the cards a form covers
 * (`cover`, the toolbar with a new box's form in it, J127) stand `gap` above it: no further than
 * leaves the highest of them at `top` (under the title), or where it is if it is higher already.
 * All boxes in px of the canvas.
 */
export function liftClearOf(o: { cards: readonly Box[]; cover: Box; top: number; gap: number }): number {
  const covered = o.cards.filter((card) => overlaps(card, o.cover))
  if (covered.length === 0) return 0
  const needed = Math.min(...covered.map((card) => o.cover.y - o.gap - (card.y + card.height)))
  const highest = Math.min(...covered.map((card) => card.y))
  return Math.min(0, Math.max(needed, o.top - highest))
}
