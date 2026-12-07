import type { Point } from '@drillgram/model'
import type { Box } from './geometry'

/** How far the bar over a selected card may stand from the card, in px of the screen (#73). */
export const BAR_NEAR = 24
/** Between the bar and the edge of the canvas, in px of the screen. */
const EDGE = 8
/** The steps in which a place along a side of the card is tried (px). */
const STEP = 4
/** The gaps to the card tried, the first the one it likes best (px). */
const GAPS = [12, 8, 16, 20, 24, 4]
/** What standing on a later side costs, against a step aside along the first (px). */
const SIDE_COST = 40

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * Where the middle of the bar over a selected card goes beside it, at most `BAR_NEAR` px off, in
 * px of the canvas; undefined where no such place is (then it stands further off and names the
 * card). Above the card first, then below, right and left; on a side, as near its middle as it
 * can. It never lies over the card, its own tools (`tools`), another card (`cards`, and the
 * controls a finger presses on the canvas), a panel or the canvas's edge. It lies over no line's
 * label (`labels`) where it has a place clear of them. Over a line it may lie: a line is no control.
 */
export function placeBeside(o: {
  card: Box
  size: { width: number; height: number }
  cards: readonly Box[]
  labels: readonly Box[]
  tools?: Box
  panels: readonly Box[]
  room: { width: number; height: number }
}): Point | undefined {
  const { card, size, room } = o
  const [halfW, halfH] = [size.width / 2, size.height / 2]
  const hard = [...o.cards, ...o.panels, ...(o.tools ? [o.tools] : [])]
  const middle = { x: card.x + card.width / 2, y: card.y + card.height / 2 }
  const places: { at: Point; cost: number }[] = []
  const add = (at: Point, cost: number) => {
    if (at.x - halfW < EDGE || at.x + halfW > room.width - EDGE || at.y - halfH < EDGE || at.y + halfH > room.height - EDGE) return
    places.push({ at, cost })
  }
  for (const gap of GAPS) {
    // How far it may step aside along the side and still be that near at a corner.
    const aside = Math.sqrt(BAR_NEAR * BAR_NEAR - gap * gap)
    const across = { most: card.width / 2 + halfW + aside, y: [card.y - gap - halfH, card.y + card.height + gap + halfH] }
    const down = { most: card.height / 2 + halfH + aside, x: [card.x + card.width + gap + halfW, card.x - gap - halfW] }
    const gapCost = 2 * Math.abs(gap - GAPS[0]!)
    for (let step = 0; step <= Math.max(across.most, down.most); step += STEP) {
      for (const sign of step === 0 ? [1] : [1, -1]) {
        const off = sign * step
        if (step <= across.most) across.y.forEach((y, side) => add({ x: middle.x + off, y }, side * SIDE_COST + step + gapCost))
        if (step <= down.most) down.x.forEach((x, side) => add({ x, y: middle.y + off }, (2 + side) * SIDE_COST + step + gapCost))
      }
    }
  }
  places.sort((a, b) => a.cost - b.cost)
  const boxAt = (p: Point): Box => ({ x: p.x - halfW, y: p.y - halfH, ...size })
  let overLabels: Point | undefined
  for (const { at } of places) {
    const box = boxAt(at)
    if (hard.some((other) => overlaps(box, other))) continue
    if (!o.labels.some((label) => overlaps(box, label))) return at
    overLabels ??= at
  }
  return overLabels
}
