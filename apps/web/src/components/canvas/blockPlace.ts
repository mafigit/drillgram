import { allClear, clearAcross, clearDown } from '@drillgram/model'
import type { KeptClear, Point } from '@drillgram/model'
import type { Box } from './geometry'

/** Whether two boxes neither overlap nor come closer than `gap`. */
function apart(a: Box, b: Box, gap: number): boolean {
  return a.x >= b.x + b.width + gap || a.x + a.width + gap <= b.x || a.y >= b.y + b.height + gap || a.y + a.height + gap <= b.y
}

/** The steps to one ring of the grid around a place, the nearest first. */
function ringOf(ring: number): Point[] {
  const steps: Point[] = []
  for (let i = -ring; i <= ring; i++) {
    steps.push({ x: i, y: -ring }, { x: i, y: ring })
    if (Math.abs(i) < ring) steps.push({ x: -ring, y: i }, { x: ring, y: i })
  }
  // Stable: the same diagram always gets the same place.
  return steps.sort((a, b) => a.x * a.x + a.y * a.y - (b.x * b.x + b.y * b.y) || a.y - b.y || a.x - b.x)
}

/**
 * How far to move a group of cards, all by the same amount, so that each keeps `gap` to every
 * other card: nothing where the group is free already, else a near free place in steps of
 * `grid`. The search goes outwards ring by ring and takes the nearest place of the first ring
 * that has one; `undefined` when `reach` rings have none.
 */
export function placeBlock(block: readonly Box[], others: readonly Box[], gap: number, grid: number, reach = 200): Point | undefined {
  const free = (by: Point) =>
    block.every((card) => others.every((other) => apart({ ...card, x: card.x + by.x, y: card.y + by.y }, other, gap)))
  for (let ring = 0; ring <= reach; ring++) {
    const found = ringOf(ring)
      // `|| 0`: never a negative zero.
      .map((step) => ({ x: step.x * grid || 0, y: step.y * grid || 0 }))
      .find(free)
    if (found) return found
  }
  return undefined
}

/**
 * The place nearest to a wanted one, on a grid, that `fits`; the wanted place itself (rounded to
 * the grid) when it does. The search goes outwards ring by ring, as `placeBlock` does;
 * `undefined` when `reach` rings have none.
 */
export function nearestPlace(wanted: Point, grid: number, fits: (place: Point) => boolean, reach = 60): Point | undefined {
  const origin = { x: Math.round(wanted.x / grid) * grid, y: Math.round(wanted.y / grid) * grid }
  for (let ring = 0; ring <= reach; ring++) {
    const found = ringOf(ring)
      .map((step) => ({ x: origin.x + step.x * grid || 0, y: origin.y + step.y * grid || 0 }))
      .find(fits)
    if (found) return found
  }
  return undefined
}

/**
 * `nearestPlace` where all of `kept` keeps its gap (`allClear`). A place is out where one of the
 * others is met both in its column of the grid and in its row, so each of them is asked for the
 * columns and the rows, not for all places: a drag asks at each step of the pointer (#119). One that
 * no place comes near is asked once.
 */
export function nearestClear(wanted: Point, grid: number, kept: readonly KeptClear[], reach = 60): Point | undefined {
  const origin = { x: Math.round(wanted.x / grid) * grid, y: Math.round(wanted.y / grid) * grid }
  if (allClear(kept, origin)) return { x: origin.x || 0, y: origin.y || 0 }
  const line = (from: number) => Array.from({ length: 2 * reach + 1 }, (_, at) => from + (at - reach) * grid || 0)
  const [columns, rows] = [line(origin.x), line(origin.y)]
  // The places of each row that are out, and how many of it are left.
  const out = rows.map(() => new Uint8Array(columns.length))
  const left = rows.map(() => columns.length)
  for (const { sides, others } of kept) {
    const across = columns.map((x) => sides({ x, y: origin.y }))
    const down = rows.map((y) => sides({ x: origin.x, y }))
    // All the places the card is tried at, as one box: what that keeps its gap to is near none.
    const [first, last] = [across[0]!, across.at(-1)!]
    const all = { left: first.left, right: last.right, top: down[0]!.top, bottom: down.at(-1)!.bottom }
    for (const other of others) {
      if (clearAcross(all, other) || clearDown(all, other)) continue
      const met = across.flatMap((there, column) => (clearAcross(there, other) ? [] : [column]))
      down.forEach((there, row) => {
        if (left[row] === 0 || clearDown(there, other)) return
        for (const column of met) {
          if (out[row]![column]) continue
          out[row]![column] = 1
          left[row]!--
        }
      })
    }
  }
  if (left.every((places) => places === 0)) return undefined
  for (let ring = 0; ring <= reach; ring++) {
    const step = ringOf(ring).find(({ x, y }) => !out[y + reach]![x + reach])
    if (step) return { x: columns[step.x + reach]!, y: rows[step.y + reach]! }
  }
  return undefined
}
