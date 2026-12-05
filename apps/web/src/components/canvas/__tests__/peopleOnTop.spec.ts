import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { peopleOnTop } from '../peopleOnTop'

const card = (id: string, x: number, y: number) => ({ id, x, y, width: 220, height: 120 })
const GAP = { row: 100, between: 40 }

describe('peopleOnTop', () => {
  it('puts a person above the card it uses, centred over it', () => {
    const [person] = peopleOnTop([card('shop', 300, 200)], [card('customer', 0, 900)], [{ from: 'customer', to: 'shop' }], GAP)
    expect(person).toEqual(card('customer', 300, 200 - 100 - 120))
  })

  it('puts a person over the middle of what it uses, either way round', () => {
    const others = [card('a', 0, 0), card('b', 400, 300)]
    const [person] = peopleOnTop(others, [card('p', 0, 0)], [{ from: 'p', to: 'a' }, { from: 'b', to: 'p' }], GAP)
    expect(person!.x).toBe(200)
  })

  it('keeps people apart in one row, in the order of what they use', () => {
    const others = [card('left', 0, 0), card('right', 800, 0)]
    const people = [card('r1', 0, 0), card('l1', 0, 0), card('r2', 0, 0)]
    const placed = peopleOnTop(others, people, [{ from: 'r1', to: 'right' }, { from: 'l1', to: 'left' }, { from: 'r2', to: 'right' }], GAP)
    const byId = Object.fromEntries(placed.map((p) => [p.id, p]))
    expect(new Set(placed.map((p) => p.y))).toEqual(new Set([-220]))
    expect(byId.l1!.x).toBeLessThan(byId.r1!.x)
    expect(byId.r2!.x - byId.r1!.x).toBeGreaterThanOrEqual(220 + GAP.between)
  })

  it('puts a person who uses nothing at the end of the row', () => {
    const placed = peopleOnTop([card('shop', 0, 0)], [card('alone', 0, 0), card('customer', 0, 0)], [{ from: 'customer', to: 'shop' }], GAP)
    expect(placed.find((p) => p.id === 'alone')!.x).toBeGreaterThan(placed.find((p) => p.id === 'customer')!.x)
  })

  it('always gives a row above the rest, no two people closer than the gap', () => {
    const box = fc.record({ x: fc.integer({ min: -2000, max: 2000 }), y: fc.integer({ min: -2000, max: 2000 }), width: fc.integer({ min: 40, max: 400 }), height: fc.integer({ min: 40, max: 300 }) })
    fc.assert(
      fc.property(fc.array(box, { minLength: 1, maxLength: 8 }), fc.array(box, { minLength: 1, maxLength: 6 }), fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 12 }), (rest, folk, pairs) => {
        const others = rest.map((b, i) => ({ ...b, id: `o${i}` }))
        const people = folk.map((b, i) => ({ ...b, id: `p${i}` }))
        const links = pairs.map(([a, b]) => ({ from: people[a % people.length]!.id, to: others[b % others.length]!.id }))
        const placed = peopleOnTop(others, people, links, GAP)
        const top = Math.min(...others.map((o) => o.y))
        expect(placed.map((p) => p.id).sort()).toEqual(people.map((p) => p.id).sort())
        for (const p of placed) expect(p.y + p.height).toBeLessThanOrEqual(top - GAP.row)
        const row = [...placed].sort((a, b) => a.x - b.x)
        for (let i = 1; i < row.length; i++) expect(row[i]!.x - (row[i - 1]!.x + row[i - 1]!.width)).toBeGreaterThanOrEqual(GAP.between)
      }),
    )
  })
})
