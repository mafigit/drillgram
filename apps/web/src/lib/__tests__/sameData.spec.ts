import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { sameData } from '../sameData'

// What a worker is asked, compared with what it was asked last.
describe('sameData', () => {
  it('tells the same data from other data, whatever it is', () => {
    const card = { id: 'a', x: 1, label: { width: 2 }, sides: ['left', 'top'] }
    expect(sameData(card, structuredClone(card))).toBe(true)
    for (const other of [{ ...card, x: 2 }, { ...card, label: { width: 3 } }, { ...card, label: undefined }, { ...card, sides: ['left'] }, { ...card, sides: { 0: 'left', 1: 'top' } }, { ...card, more: 1 }, null, undefined, 1, []]) {
      expect(sameData(card, other)).toBe(false)
      expect(sameData(other, card)).toBe(false)
    }
  })

  it('counts a field that is undefined as one that is not there, as no engine sees a difference', () => {
    expect(sameData({ a: 1, label: undefined }, { a: 1 })).toBe(true)
    expect(sameData({ a: 1 }, { a: 1, label: undefined })).toBe(true)
  })

  /** The data written down, the fields of an object in one order. */
  const written = (value: unknown): string =>
    Array.isArray(value)
      ? `[${value.map(written).join()}]`
      : typeof value === 'object' && value !== null
        ? `{${Object.entries(value).map(([key, field]) => `${key}:${written(field)}`).sort().join()}}`
        : JSON.stringify(value)
  const data = fc.letrec((tie) => ({
    value: fc.oneof({ maxDepth: 3 }, fc.integer({ min: 0, max: 2 }), fc.constantFrom('', 'a', null), fc.array(tie('value'), { maxLength: 2 }), fc.dictionary(fc.constantFrom('x', 'y'), tie('value'))),
  })).value

  it('agrees with the data written down', () => {
    fc.assert(
      fc.property(data, data, (a, b) => {
        expect(sameData(a, b)).toBe(written(a) === written(b))
        expect(sameData(a, structuredClone(a))).toBe(true)
      }),
      { numRuns: 1000 },
    )
  })
})
