import type { Point, Size } from '@drillgram/model'
import { BoxIndex } from './boxIndex'
import { coveredStrip } from './fit'
import { placeForm } from './formPlace'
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
  const hard = new BoxIndex([...o.cards, ...o.panels, ...(o.tools ? [o.tools] : []), ...(o.own ?? [])], room)
  const labels = new BoxIndex(o.labels, room)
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
    if (hard.any(box)) continue
    if (!labels.any(box)) return at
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
  const hard = new BoxIndex([card, ...o.names, ...(o.tools ? [o.tools] : [])], room)
  const covers = new BoxIndex(o.covers, room)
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
      if (hard.any(box)) continue
      const cost = covers.over(box).reduce((sum, other) => sum + area(box, other), 0) + Math.hypot(x - middle.x, y - middle.y)
      if (!best || cost < best.cost) best = { at: { x, y }, cost }
    }
  }
  return best?.at
}

/** What the bar over a selected card is placed by, in px of the canvas. */
export interface BarAsked {
  card: Box
  /** The bar as it is drawn now, and how high it is without the line that only names the card. */
  size: Size
  plain: number
  /** How wide the words of its buttons are together, each with the gap before it, and whether it says them now. */
  words: number
  saying: boolean
  /** The pointer is a mouse's: the bar says its words where it has room for them. */
  fine: boolean
  /** What a finger presses or drags on the canvas besides the card: the other cards, controls. */
  cards: readonly Box[]
  /** The labels of lines there, and those of the card's own lines. */
  labels: readonly Box[]
  own: readonly Box[]
  /** The card's own tools, while they show. */
  tools?: Box
  panels: readonly Box[]
  room: Size
  /** Where the names of the other cards are drawn: asked for only where the bar has to dock. */
  names: () => readonly Box[]
}

/** Where the bar goes: its middle and its size there; `beside` its card, or further off, where it names the card; whether it says its words. */
export interface BarPlaced {
  middle: Point
  width: number
  height: number
  beside: boolean
  words: boolean
}

/**
 * Where the bar over a selected card stands: beside the card (`placeBeside`), with the words of its
 * buttons where it has room for them, else with their signs alone; else further off, clear of the
 * cards (`placeForm`); else docked (`placeDocked`).
 */
export function placeBar(o: BarAsked): BarPlaced {
  const { card, size, cards, labels, tools, panels, room } = o
  const [withWords, withSigns] = o.saying ? [size.width, size.width - o.words] : [size.width + o.words, size.width]
  const widths = o.fine ? [withWords, ...(o.words > 0 ? [withSigns] : [])] : [size.width]
  const placed = (middle: Point, width: number, height: number, beside: boolean) => ({ middle, width, height, beside, words: !o.fine || width === withWords })
  for (const width of widths) {
    const middle = placeBeside({ card, size: { width, height: o.plain }, cards, labels, own: o.own, tools, panels, room })
    if (middle) return placed(middle, width, o.plain, true)
  }
  // No place beside it: further off, clear of every label too, as near as there is room. Where
  // that bar with words finds no free place at all (a low screen), the narrower one may. Where
  // neither has one (the whole of a box on a phone), it may stand over a panel (the toolbar,
  // the key, the zoom buttons) rather than over a card: never over another card's name (#73).
  const { height } = size
  let first: BarPlaced | undefined
  const among = new BoxIndex([...cards, ...labels], room)
  for (const over of [panels, []]) {
    for (const width of widths) {
      const covers = (middle: Point, others: readonly Box[]) => others.some((other) => overlaps({ x: middle.x - width / 2, y: middle.y - height / 2, width, height }, other))
      const from = (ends: Box[]) =>
        placeForm({ at: { x: card.x + card.width / 2, y: card.y + card.height / 2 }, across: true, above: true, size: { width, height }, ends, among, room, panels: over })
      // Clear of the card's own tools where there is room; where there is none (a low screen) it
      // may lie over them rather than over the next card: it holds what they do (J98).
      let middle = from([card, ...(tools ? [tools] : [])])
      if (tools && covers(middle, cards)) {
        const without = from([card])
        if (!covers(without, cards)) middle = without
      }
      if (!covers(middle, [...cards, ...over])) return placed(middle, width, height, false)
      first ??= placed(middle, width, height, false)
    }
  }
  // Clear of the cards nowhere (a dense part of a diagram): it docks where it lies on no other
  // card's name, nor on the card or its tools, over as little of the rest as it can (#82).
  const names = o.names()
  for (const width of widths) {
    const docked = placeDocked({ card, size: { width, height }, names, tools, covers: [...cards, ...labels, ...panels], room })
    if (docked) return placed(docked, width, height, false)
  }
  return first!
}

/** Between the toolbar, or the bar in its row, and the canvas's sides, in px: the toolbar's `max-w-[calc(100%-2rem)]`. */
const ROW_EDGE = 16

/**
 * Whether the bar takes the toolbar's row (#83): on a phone, where beside the card the part a fit
 * shows left it no room, and docked it lay over the key and the status. Not while the toolbar holds
 * a new box's form, nor on a canvas as narrow beside a lesson on a wider screen, whose steps ask
 * for "Add shape" with a card still selected (J120).
 */
export const barTakesRow = (o: { narrow: boolean; width: number; forming: boolean }): boolean => o.narrow && coveredStrip(o.width) > 0 && !o.forming

/**
 * The bar in the toolbar's row: where the toolbar (`tools`) stands, as wide and high, so that it
 * covers nothing the toolbar left in sight; wider only where the toolbar is narrower than what the
 * bar needs (`need`: the card's whole name and the buttons). To the half px the toolbar stands at
 * (it is centred): rounded, the bar stood half a px past it. `tools` and `room` in px of one origin.
 */
export function placeInRow(o: { need: number; tools: Box; room: Box }): { left: number; width: number; bottom: number; minHeight: number } {
  const { need, tools, room } = o
  const width = Math.min(room.width - 2 * ROW_EDGE, Math.max(tools.width, Math.ceil(need)))
  const left = Math.max(ROW_EDGE, Math.min(tools.x - room.x + (tools.width - width) / 2, room.width - ROW_EDGE - width))
  const half = (value: number) => Math.round(value * 2) / 2
  return { left: half(left), width: half(width), bottom: half(room.y + room.height - (tools.y + tools.height)), minHeight: half(tools.height) }
}

/**
 * The left edge of the toolbar of the diagram's tools, `width` wide on a canvas `room` wide: in the
 * middle; on a wider screen the zoom buttons stand bottom right (`zoom`, their left edge), and it
 * keeps clear of them, left of the middle where it needs to (a desktop at 1024 px with its words
 * beside the signs).
 */
export function toolbarLeft(o: { width: number; room: number; zoom?: number }): number {
  const { width, room, zoom } = o
  const right = room >= 640 && zoom !== undefined ? zoom - 8 : room - ROW_EDGE
  return Math.max(ROW_EDGE, Math.min(room / 2 - width / 2, right - width))
}
