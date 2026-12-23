import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { ByPlace } from '../byPlace'

const box = (x: number, y: number, width = 220, height = 120) => ({ x, y, width, height })

describe('ByPlace', () => {
  it('finds whatever is within reach of a box, in the order given, each once, wherever it lies and however large it is', () => {
    const at = fc.oneof({ weight: 6, arbitrary: fc.integer({ min: -3000, max: 3000 }) }, { weight: 1, arbitrary: fc.double() }, { weight: 1, arbitrary: fc.constantFrom(NaN, Infinity, -Infinity, 1e15, -1e300) })
    const size = fc.oneof({ weight: 6, arbitrary: fc.integer({ min: 0, max: 900 }) }, { weight: 1, arbitrary: fc.constantFrom(20_000, 1e9, NaN, Infinity) })
    const any = fc.record({ x: at, y: at, width: size, height: size })
    fc.assert(
      fc.property(fc.array(any, { maxLength: 20 }), any, fc.integer({ min: 0, max: 600 }), (boxes, asked, by) => {
        const found = new ByPlace(boxes).near(asked, by)
        expect(found).toEqual([...new Set(found)].sort((a, b) => a - b))
        boxes.forEach((other, i) => {
          // Clear of it by more than that on one side: what is no number is clear of nothing.
          const clear = other.x - (asked.x + asked.width) > by || asked.x - (other.x + other.width) > by || other.y - (asked.y + asked.height) > by || asked.y - (other.y + other.height) > by
          if (!clear) expect(found).toContain(i)
        })
      }),
      { numRuns: 1000 },
    )
  })

  it('gives a few of many', () => {
    const boxes = Array.from({ length: 10_000 }, (_, i) => box((i % 100) * 320, Math.floor(i / 100) * 240))
    const found = new ByPlace(boxes).near(box(16_000, 12_000), 20)
    expect(found).toContain(5050)
    expect(found.length).toBeLessThan(20)
  })
})
