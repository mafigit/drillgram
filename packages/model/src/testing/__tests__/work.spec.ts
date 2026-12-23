import { FOUR_TIMES, growth, workOf } from '../work'
import { describe, expect, it } from 'vitest'
import { placeEach, placeWanted, ROOT_VIEW_ID } from '../../diagram/workspace'
import type { View } from '../../diagram/workspace'

const empty: View = { id: ROOT_VIEW_ID, positions: {}, connections: [] }
const cards = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `c${i}`, at: { x: (i % 20) * 260, y: Math.floor(i / 20) * 180 } }))
const inTurn = (some: ReturnType<typeof cards>) => void some.reduce((view, { id, at }) => placeWanted(view, id, at), empty)
const atOnce = (some: ReturnType<typeof cards>) => void placeEach(empty, some)

describe('the work of code', () => {
  it('is the same each time, whatever the engine has made of the code meanwhile', () => {
    const some = cards(100)
    const first = workOf(() => atOnce(some))
    expect(first).toBeGreaterThan(100)
    for (let i = 0; i < 300; i++) atOnce(some)
    expect(workOf(() => atOnce(some))).toBe(first)
  })

  it('is none where nothing of ours runs', () => {
    expect(workOf(() => void cards(100).sort((a, b) => b.at.x - a.at.x))).toBe(0)
    expect(() => growth(10, cards, () => undefined)).toThrow('only 0 blocks of ours ran')
  })

  it('tells what looks at all cards for each of them from what looks at each once', () => {
    expect(growth(50, cards, atOnce)).toBeLessThan(FOUR_TIMES)
    expect(growth(50, cards, inTurn)).toBeGreaterThan(2 * FOUR_TIMES)
  })
})
