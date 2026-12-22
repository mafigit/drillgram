import { CARD, CARD_GAP, ownOf } from '@drillgram/model'
import type { Point, Size } from '@drillgram/model'

type Box = Point & Size

/**
 * The cards at the places a file gives them, spread until none lies on another (the file's boxes may
 * be smaller than cards), and those it gives none in a row under them; none when it gives no place.
 * A card is as large as the file says where it says (Drillgram's own file, #42), else a card's
 * usual size; one stuck on another (a port on its box's border, a note on a card) lies on it, and
 * is no reason to spread. The spread grows a quarter at a time, four times at most.
 *
 * Whether the cards are clear is found by a sweep from left to right: only a card that starts less
 * than its left neighbour's width (and the gap) further right can lie on it (J180: a drawing of
 * 6,000 boxes, looked at pair by pair up to 13 times, held the page for seconds).
 */
export function laidOut(ids: readonly string[], given: Readonly<Record<string, Point & Partial<Size>>>, stuck: ReadonlySet<string> = new Set()): (Box & { id: string })[] | undefined {
  const placed = ids.filter((id) => ownOf(given, id) !== undefined)
  if (placed.length === 0) return undefined
  const sizeOf = (id: string): Size => {
    const { width, height } = given[id]!
    return width !== undefined && height !== undefined ? { width, height } : CARD
  }
  const loose = placed.filter((id) => !stuck.has(id)).map((id) => ({ ...given[id]!, ...sizeOf(id) }))
  loose.sort((a, b) => a.x - b.x)
  const clear = (k: number) => {
    for (const [i, a] of loose.entries()) {
      for (let j = i + 1; j < loose.length && (loose[j]!.x - a.x) * k < a.width + CARD_GAP; j++) {
        const b = loose[j]!
        const dy = (b.y - a.y) * k
        if (dy < a.height + CARD_GAP && -dy < b.height + CARD_GAP) return false
      }
    }
    return true
  }
  let k = 1
  while (!clear(k) && k < 4) k += 0.25
  const cards = placed.map((id) => ({ id, x: given[id]!.x * k, y: given[id]!.y * k, ...sizeOf(id) }))
  let left = Infinity
  let bottom = -Infinity
  for (const card of cards) {
    left = Math.min(left, card.x)
    bottom = Math.max(bottom, card.y + card.height)
  }
  const under = bottom + 2 * CARD_GAP
  const rest = ids.filter((id) => ownOf(given, id) === undefined).map((id, i) => ({ id, x: left + i * (CARD.width + CARD_GAP), y: under, ...CARD }))
  return [...cards, ...rest]
}
