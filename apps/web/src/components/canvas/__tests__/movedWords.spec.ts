import { describe, expect, it } from 'vitest'
import { movedWords } from '../movedWords'
import type { Standing } from '../movedWords'

// What a screen reader is told of cards that were moved (movedWords.ts).
const at = (id: string, x: number, y: number, name = id): Standing => ({ id, name, x, y, width: 220, height: 120 })
const before = (...cards: Standing[]) => new Map(cards.map(({ id, x, y }) => [id, { x, y }]))
/** One card from here to there, among others. */
const moved = (from: [number, number], to: [number, number], ...others: Standing[]) => movedWords(before(at('Shop', ...from)), [at('Shop', ...to), ...others])

describe('what is said of cards that were moved', () => {
  it('says which way one went, both where it went as much aside', () => {
    expect(moved([0, 0], [48, 0])).toBe('"Shop" moved right.')
    expect(moved([48, 0], [0, 0])).toBe('"Shop" moved left.')
    expect(moved([0, 0], [0, 48])).toBe('"Shop" moved down.')
    expect(moved([0, 48], [12, 0])).toBe('"Shop" moved up.')
    expect(moved([0, 0], [48, 24])).toBe('"Shop" moved right and down.')
    expect(moved([48, 48], [24, 0])).toBe('"Shop" moved up and left.')
    expect(moved([48, 48], [0, 0])).toBe('"Shop" moved left and up.')
  })

  it('says beside which card it stands now: the nearest, and on which side of that', () => {
    const [customer, bank] = [at('Customer', 0, 0), at('Bank', 600, 0)]
    expect(moved([0, 400], [0, 160], customer, bank)).toBe('"Shop" moved up, below "Customer".')
    expect(moved([0, 400], [340, 0], customer, bank)).toBe('"Shop" moved up and right, left of "Bank".')
    expect(moved([0, 400], [600, -160], customer, bank)).toBe('"Shop" moved right and up, above "Bank".')
    expect(moved([0, 400], [260, 0], customer, bank)).toBe('"Shop" moved up and right, right of "Customer".')
    // One lies on the other: a note on a card, a port on its box.
    expect(moved([0, 400], [100, 60], customer, bank)).toBe('"Shop" moved up, on "Customer".')
  })

  it('leaves that away where none is near, or its name is long', () => {
    expect(moved([0, 0], [48, 0], at('Bank', 48 + 220 + 220, 0))).toBe('"Shop" moved right, left of "Bank".')
    expect(moved([0, 0], [48, 0], at('Bank', 48 + 220 + 221, 0))).toBe('"Shop" moved right.')
    expect(moved([0, 0], [48, 0], at('b', 300, 0, 'n'.repeat(40)))).toBe(`"Shop" moved right, left of "${'n'.repeat(40)}".`)
    expect(moved([0, 0], [48, 0], at('b', 300, 0, 'n'.repeat(41)))).toBe('"Shop" moved right.')
    expect(moved([0, 0], [48, 0], at('b', 300, 0, ''))).toBe('"Shop" moved right.')
  })

  it('names the one that went, where another in the hand stayed', () => {
    expect(movedWords(before(at('a', 0, 0), at('b', 900, 0)), [at('a', 0, 0), at('b', 900, 48)])).toBe('"b" moved down.')
  })

  it('counts several, and names no neighbour of theirs', () => {
    const cards = [at('a', 48, 0), at('b', 348, 0), at('c', 600, 0)]
    expect(movedWords(before(at('a', 0, 0), at('b', 300, 0)), cards)).toBe('2 cards moved right.')
    // One of them had no room to go.
    expect(movedWords(before(at('a', 0, 0), at('b', 348, 0)), cards)).toBe('"a" moved right, left of "b".')
  })

  it('says it too where none went anywhere, and nothing of cards that are gone', () => {
    expect(moved([0, 0], [0, 0], at('Bank', 300, 0))).toBe('"Shop" stayed where it was.')
    expect(movedWords(before(at('a', 0, 0), at('b', 300, 0)), [at('a', 0, 0), at('b', 300, 0)])).toBe('2 cards stayed where they were.')
    // Something else said why: only where one went is left to say.
    expect(movedWords(before(at('a', 0, 0)), [at('a', 0, 0)], true)).toBeUndefined()
    expect(movedWords(before(at('a', 0, 0)), [at('a', 48, 0)], true)).toBe('"a" moved right.')
    expect(movedWords(before(at('a', 0, 0)), [at('b', 0, 0)])).toBeUndefined()
    expect(movedWords(before(), [at('b', 0, 0)])).toBeUndefined()
  })

  it('cuts a long name of its own short: a note is called by what is written on it', () => {
    expect(movedWords(before(at('n', 0, 0)), [at('n', 48, 0, `${'word '.repeat(12)}`)])).toBe(`"${'word '.repeat(8).trim()}…" moved right.`)
  })
})
