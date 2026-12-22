import type { Point } from '@drillgram/model'
import { stepThrough } from './geometry'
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

/** The most steps tried along a side of a card: of 400,000 px, a hundred screens. */
const MOST_STEPS = 100_000

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * The steps from the middle of a card's side that put the middle of the bar on the canvas (from
 * `low` to `high`), to either side, at most `most` px from it: a card far larger than the canvas has
 * millions of others. One to spare at either end; the place says itself whether it is on the canvas.
 */
function stepsOnCanvas(middle: number, low: number, high: number, most: number): [from: number, to: number][] {
  const last = Math.floor(most / STEP)
  const either: [number, number][] = [[low - middle, high - middle], [middle - high, middle - low]]
  return either.flatMap(([near, far]): [number, number][] => {
    const [from, to] = [Math.max(0, Math.floor(near / STEP) - 1), Math.min(last, Math.ceil(far / STEP) + 1)]
    // Past what a number counts exactly there are no steps of 4 px.
    return from <= to && to <= Number.MAX_SAFE_INTEGER ? [[from, Math.min(to, from + MOST_STEPS)]] : []
  })
}

/** The steps of these ranges, each once, the smallest first. */
function* stepsOf(ranges: [from: number, to: number][]): Generator<number> {
  let next = 0
  for (const [from, to] of ranges.sort((a, b) => a[0] - b[0])) {
    for (next = Math.max(from, next); next <= to; next++) yield next * STEP
  }
}

/**
 * Where the middle of the bar over a selected card goes beside it, at most `BAR_NEAR` px off, in
 * px of the canvas; undefined where no such place is (then it stands further off and names the
 * card). Above the card first, then below, right and left; on a side, as near its middle as it
 * can. It never lies over the card, its own tools (`tools`), another card (`cards`, and the
 * controls a finger presses on the canvas), a panel or the canvas's edge. It lies over no line's
 * label (`labels`) where it has a place clear of them; over a label of the card's own lines
 * (`own`) never beside it: those are what the card's selection brought out to be read (the
 * critique of 2026-12-14). Over a line it may lie: a line is no control.
 */
export function placeBeside(o: {
  card: Box
  size: { width: number; height: number }
  cards: readonly Box[]
  labels: readonly Box[]
  /** The labels of the card's own lines, of `labels` or not. */
  own?: readonly Box[]
  tools?: Box
  panels: readonly Box[]
  room: { width: number; height: number }
}): Point | undefined {
  const { card, size, room } = o
  const [halfW, halfH] = [size.width / 2, size.height / 2]
  const hard = [...o.cards, ...o.panels, ...(o.tools ? [o.tools] : []), ...(o.own ?? [])]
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
    const ranges = [
      ...stepsOnCanvas(middle.x, EDGE + halfW, room.width - EDGE - halfW, across.most),
      ...stepsOnCanvas(middle.y, EDGE + halfH, room.height - EDGE - halfH, down.most),
    ]
    for (const step of stepsOf(ranges)) {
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

/** The steps in which a place to dock is tried across the canvas (px): larger on a large canvas, to try some DOCK_PLACES at most. */
const DOCK_STEP = 4
const DOCK_PLACES = 4000

/**
 * Where the bar docks where no place beside the card or further off is clear of the cards around
 * it (a dense part of a diagram, #82; on a phone it takes the toolbar's row, #83), in px of the canvas: on the canvas, over no other card's name
 * (`names`, the lines of their words), nor over the card or its own tools. Of those places the one
 * over the least of the rest (`covers`: the other cards, the controls on the canvas, the labels,
 * the panels), where a px² there weighs as a px further from the card; undefined where each lies
 * over a name.
 */
export function placeDocked(o: {
  card: Box
  size: { width: number; height: number }
  names: readonly Box[]
  tools?: Box
  covers: readonly Box[]
  room: { width: number; height: number }
}): Point | undefined {
  const { card, size, room } = o
  const [halfW, halfH] = [size.width / 2, size.height / 2]
  const hard = [card, ...o.names, ...(o.tools ? [o.tools] : [])]
  const middle = { x: card.x + card.width / 2, y: card.y + card.height / 2 }
  const span = (length: number, half: number) => Math.max(0, length - 2 * (half + EDGE))
  const step = stepThrough({ width: span(room.width, halfW), height: span(room.height, halfH) }, DOCK_STEP, DOCK_PLACES)
  const along = (length: number, half: number) => {
    const [low, high] = [half + EDGE, length - half - EDGE]
    if (high < low) return []
    const steps = Array.from({ length: Math.floor((high - low) / step) + 1 }, (_, at) => low + at * step)
    return steps.at(-1)! < high ? [...steps, high] : steps
  }
  const area = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  let best: { at: Point; cost: number } | undefined
  for (const y of along(room.height, halfH)) {
    for (const x of along(room.width, halfW)) {
      const box: Box = { x: x - halfW, y: y - halfH, ...size }
      if (hard.some((other) => overlaps(box, other))) continue
      const cost = o.covers.reduce((sum, other) => sum + area(box, other), 0) + Math.hypot(x - middle.x, y - middle.y)
      if (!best || cost < best.cost) best = { at: { x, y }, cost }
    }
  }
  return best?.at
}
