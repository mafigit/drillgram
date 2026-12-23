import type { Point } from '@drillgram/model'
import type { Box } from './geometry'

// What a screen reader is told once cards were moved, by keys or by a hand, on either canvas (J174,
// J193): which way, and beside which card it stands now, or that it stayed. Who moves a card by eye sees
// it; nobody else was told.

/** A card where it is drawn. */
export interface Standing extends Box {
  id: string
  name: string
}

/** A card is near another up to a card's width from it, px of the diagram. */
const NEAR = 220
/** A longer name takes too long to hear: a note's is all that is written on it. */
const LONG = 40

const short = (name: string) => (name.length > LONG ? `${name.slice(0, LONG).trim()}…` : name)

/** Which way it went: further along the first than along the second, which is said where it is half of that at least. */
function wayOf({ x, y }: Point): string {
  const [across, down] = [{ far: Math.abs(x), way: x < 0 ? 'left' : 'right' }, { far: Math.abs(y), way: y < 0 ? 'up' : 'down' }]
  const [most, least] = across.far >= down.far ? [across, down] : [down, across]
  return least.far > 0 && 2 * least.far >= most.far ? `${most.way} and ${least.way}` : most.way
}

/** How far apart two cards are across and down; less than nothing where they lie over each other that way. */
const between = (a: Box, b: Box) => ({ across: Math.max(b.x - a.x - a.width, a.x - b.x - b.width), down: Math.max(b.y - a.y - a.height, a.y - b.y - b.height) })

/** On which side of the nearest card near it one stands. */
function beside(card: Standing, others: readonly Standing[]): string | undefined {
  let nearest: { other: Standing; far: number } | undefined
  for (const other of others) {
    const { across, down } = between(card, other)
    const far = Math.hypot(Math.max(across, 0), Math.max(down, 0))
    if (far <= NEAR && (!nearest || far < nearest.far)) nearest = { other, far }
  }
  if (!nearest) return undefined
  const { other } = nearest
  if (other.name === '' || other.name.length > LONG) return undefined
  const { across, down } = between(card, other)
  const side = across < 0 && down < 0 ? 'on' : across >= down ? (card.x < other.x ? 'left of' : 'right of') : card.y < other.y ? 'above' : 'below'
  return `${side} "${other.name}"`
}

/** What is said of cards that stood at `before`, with all cards as they stand now; nothing where they are gone, nor that they stayed where an error card says why (`told`). */
export function movedWords(before: ReadonlyMap<string, Point>, now: readonly Standing[], told = false): string | undefined {
  const held = now.filter(({ id }) => before.has(id))
  const by = ({ id, x, y }: Standing) => ({ x: x - before.get(id)!.x, y: y - before.get(id)!.y })
  const went = held.filter((card) => by(card).x !== 0 || by(card).y !== 0)
  const [first] = went.length > 0 ? went : held
  if (!first) return undefined
  if (went.length === 0) {
    if (told) return undefined
    return held.length === 1 ? `"${short(first.name)}" stayed where it was.` : `${held.length} cards stayed where they were.`
  }
  if (went.length > 1) return `${went.length} cards moved ${wayOf(by(first))}.`
  const where = beside(first, now.filter((card) => card !== first))
  return `"${short(first.name)}" moved ${wayOf(by(first))}${where ? `, ${where}` : ''}.`
}
