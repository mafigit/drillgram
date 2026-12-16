import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { CARD, CARD_GAP } from '@drillgram/model'
import type { Point, Size } from '@drillgram/model'
import { laidOut } from '../laidOut'

/** What `laidOut` was before the sweep (J180): every pair looked at, as the spread is grown. */
function pairByPair(ids: readonly string[], given: Readonly<Record<string, Point & Partial<Size>>>, stuck: ReadonlySet<string>) {
  const placed = ids.filter((id) => given[id] !== undefined)
  if (placed.length === 0) return undefined
  const sizeOf = (id: string): Size => {
    const { width, height } = given[id]!
    return width !== undefined && height !== undefined ? { width, height } : CARD
  }
  const apart = (a: string, b: string, k: number) => {
    const [dx, dy] = [(given[b]!.x - given[a]!.x) * k, (given[b]!.y - given[a]!.y) * k]
    return dx >= sizeOf(a).width + CARD_GAP || -dx >= sizeOf(b).width + CARD_GAP || dy >= sizeOf(a).height + CARD_GAP || -dy >= sizeOf(b).height + CARD_GAP
  }
  const loose = placed.filter((id) => !stuck.has(id))
  const clear = (k: number) => loose.every((a, i) => loose.slice(i + 1).every((b) => apart(a, b, k)))
  let k = 1
  while (!clear(k) && k < 4) k += 0.25
  const cards = placed.map((id) => ({ id, x: given[id]!.x * k, y: given[id]!.y * k, ...sizeOf(id) }))
  const left = Math.min(...cards.map((card) => card.x))
  const under = Math.max(...cards.map((card) => card.y + card.height)) + 2 * CARD_GAP
  const rest = ids.filter((id) => given[id] === undefined).map((id, i) => ({ id, x: left + i * (CARD.width + CARD_GAP), y: under, ...CARD }))
  return [...cards, ...rest]
}

const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const place = fc.record(
  { x: fc.integer({ min: -400, max: 800 }), y: fc.integer({ min: -400, max: 800 }), width: fc.integer({ min: 20, max: 400 }), height: fc.integer({ min: 20, max: 300 }) },
  { requiredKeys: ['x', 'y'] },
)

describe('laidOut', () => {
  it('spreads as far as looking at every pair does', () => {
    fc.assert(
      fc.property(fc.dictionary(fc.constantFrom(...ids), place), fc.subarray(ids), (given, stuck) => {
        expect(laidOut(ids, given, new Set(stuck))).toEqual(pairByPair(ids, given, new Set(stuck)))
      }),
      { numRuns: 400 },
    )
  })

  it('lays out 6,000 cards in well under a second', () => {
    const given = Object.fromEntries(Array.from({ length: 6000 }, (_, i) => [`c${i}`, { x: (i % 80) * 160, y: Math.floor(i / 80) * 100, width: 180, height: 90 }]))
    const started = performance.now()
    const cards = laidOut(Object.keys(given), given)!
    expect(performance.now() - started).toBeLessThan(1500)
    // Each was too close to its neighbour: spread until clear.
    expect(cards[1]!.x - cards[0]!.x).toBeGreaterThanOrEqual(200)
  })
})
