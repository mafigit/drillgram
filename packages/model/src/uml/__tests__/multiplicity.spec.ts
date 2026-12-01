import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseMultiplicity, printMultiplicity, sensibleMultiplicity, tidyMultiplicity } from '../index'
import type { Multiplicity } from '../index'

describe('multiplicities', () => {
  it.each([
    ['1', { lower: 1, upper: 1 }],
    ['*', { lower: 0, upper: '*' }],
    ['0..1', { lower: 0, upper: 1 }],
    ['1..*', { lower: 1, upper: '*' }],
    ['0..*', { lower: 0, upper: '*' }],
    [' 2 .. 5 ', { lower: 2, upper: 5 }],
    ['[1..*]', { lower: 1, upper: '*' }],
    // Parses, and makes no sense: for a hint to say.
    ['5..2', { lower: 5, upper: 2 }],
  ])('reads %j', (text, bounds) => {
    expect(parseMultiplicity(text)).toEqual(bounds)
  })

  it.each(['', 'many', '*..1', '1..2..3', '-1', '1..', '..1', '1.5'])('reads no bounds in %j', (text) => {
    expect(parseMultiplicity(text)).toBeUndefined()
  })

  it('writes the shortest form', () => {
    expect(printMultiplicity({ lower: 0, upper: '*' })).toBe('*')
    expect(printMultiplicity({ lower: 1, upper: '*' })).toBe('1..*')
    expect(printMultiplicity({ lower: 3, upper: 3 })).toBe('3')
    expect(printMultiplicity({ lower: 0, upper: 1 })).toBe('0..1')
  })

  it('says which make sense', () => {
    expect(sensibleMultiplicity({ lower: 1, upper: '*' })).toBe(true)
    expect(sensibleMultiplicity({ lower: 2, upper: 2 })).toBe(true)
    expect(sensibleMultiplicity({ lower: 5, upper: 2 })).toBe(false)
    expect(sensibleMultiplicity({ lower: 0, upper: 0 })).toBe(false)
  })

  it('keeps one as written, without brackets or spaces around the dots; one that does not parse too', () => {
    expect(tidyMultiplicity(' [ 1 .. * ] ')).toBe('1..*')
    expect(tidyMultiplicity('0..*')).toBe('0..*')
    expect(tidyMultiplicity('many')).toBe('many')
    expect(tidyMultiplicity('  ')).toBeUndefined()
    expect(tidyMultiplicity('[]')).toBeUndefined()
    expect(tidyMultiplicity(3)).toBeUndefined()
  })

  const bounds: fc.Arbitrary<Multiplicity> = fc.oneof(
    fc.record({ lower: fc.nat(1000), upper: fc.constant('*' as const) }),
    fc.tuple(fc.nat(1000), fc.nat(1000)).map(([a, b]) => ({ lower: Math.min(a, b), upper: Math.max(a, b) })),
  )

  it('reads back what it writes (property)', () => {
    fc.assert(
      fc.property(bounds, (m) => {
        const text = printMultiplicity(m)
        expect(parseMultiplicity(text)).toEqual(m)
        expect(parseMultiplicity(tidyMultiplicity(text)!)).toEqual(parseMultiplicity(text))
      }),
    )
  })
})
