import { FOUR_TIMES, growth } from '../../testing/work'
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { placeEach, placeWanted, ROOT_VIEW_ID, CARD } from '../workspace'
import type { View } from '../workspace'

// Placing the cards of an import one after another, each where it is wanted when that is free,
// else on the first free slot of the grid: `placeEach` does it in one pass (J180), and must give
// what `placeWanted` card by card gives.

const view = (positions: Record<string, { x: number; y: number }>, sizes?: Record<string, { width: number; height: number }>): View => ({
  id: ROOT_VIEW_ID,
  positions,
  connections: [],
  ...(sizes && { sizes }),
})

const point = fc.record({ x: fc.integer({ min: -600, max: 1200 }), y: fc.integer({ min: -600, max: 1200 }) })
const size = fc.oneof(fc.constant(undefined), fc.constant({ ...CARD }), fc.record({ width: fc.integer({ min: 40, max: 400 }), height: fc.integer({ min: 40, max: 300 }) }))
const card = fc.record({ id: fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'), at: fc.option(point, { nil: undefined }), size })

describe('placeEach', () => {
  it('gives what placing each card in turn gives', () => {
    fc.assert(
      fc.property(fc.dictionary(fc.constantFrom('p', 'q', 'r'), point), fc.array(card, { maxLength: 12 }), (before, cards) => {
        const placed = view(before, Object.keys(before).length > 0 ? { [Object.keys(before)[0]!]: { width: 300, height: 200 } } : undefined)
        // A note stuck on a card is in nobody's way.
        const start = before.q && before.p ? { ...placed, attached: { q: 'p' } } : placed
        const oneByOne = cards.reduce((shown, one) => placeWanted(shown, one.id, one.at, one.size), start)
        expect(placeEach(start, cards)).toEqual(oneByOne)
      }),
      { numRuns: 300 },
    )
  })

  it('looks at the cards near each new one, not at all of them', () => {
    const cards = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `c${i}`, at: { x: (i % 20) * 260, y: Math.floor(i / 20) * 180 }, size: { width: 180, height: 90 } }))
    const placed = placeEach(view({}), cards(600))
    expect(Object.keys(placed.positions)).toHaveLength(600)
    expect(placed.positions.c21).toEqual({ x: 260, y: 180 })
    expect(growth(150, cards, (some) => placeEach(view({}), some))).toBeLessThan(FOUR_TIMES)
  })
})
