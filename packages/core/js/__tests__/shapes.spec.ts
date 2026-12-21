// The outlines of boxes in the core against the reference (#116): `boxShape` (apps/web
// `components/canvas/shapes.ts`) for every shape at many sizes. The core moves a line's end onto
// a card's outline and draws the outlines in its display list, so its paths must be the
// reference's character for character, and its insets the same numbers.
import { readFile } from 'node:fs/promises'
import type { BoxShape } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { SHAPE_ABOUT, boxShape } from '../../../../apps/web/src/components/canvas/shapes'
import { loadCore } from '../index'
import type { Core } from '../index'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** mulberry32: a seeded stream of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SHAPES = Object.keys(SHAPE_ABOUT) as BoxShape[]

/** Sizes chosen by hand: a card, the smallest, odd fractions, very wide and very tall, square. */
const SIZES: [number, number][] = [
  [220, 120],
  [1, 1],
  [2, 3],
  [219.5, 77.25],
  [100.333, 33.667],
  [0.1, 0.07],
  [5000, 40],
  [40, 5000],
  [1e5, 3],
  [3, 1e5],
  [48, 48],
  [24, 8],
  [8, 24],
  [56.125, 170.875],
  [1 / 3, 2 / 3],
]

/** Sizes at random: most as cards are, some tiny, some with many decimals. */
function randomSizes(count: number): [number, number][] {
  const random = seeded(116)
  const size = () => {
    const kind = random()
    if (kind < 0.6) return Math.round(random() * 600 * 4) / 4
    if (kind < 0.8) return random() * 30
    return random() * 2000
  }
  return Array.from({ length: count }, () => [size(), size()])
}

/** The reference's drawing as JSON has it: fields it leaves undefined are absent. */
const reference = (shape: BoxShape, w: number, h: number) => JSON.parse(JSON.stringify(boxShape(shape, w, h))) as unknown

describe('boxShape in the core', () => {
  it('has every shape the reference has', () => {
    expect(SHAPES.length).toBeGreaterThan(80)
  })

  it.each(SIZES)('draws every shape as the reference does at %s × %s', (w, h) => {
    for (const shape of SHAPES) expect({ shape, drawing: core.boxShape(shape, w, h) }).toEqual({ shape, drawing: reference(shape, w, h) })
  })

  it('draws every shape as the reference does at 400 sizes at random', () => {
    let compared = 0
    for (const [w, h] of randomSizes(400)) {
      for (const shape of SHAPES) {
        expect({ shape, w, h, drawing: core.boxShape(shape, w, h) }).toEqual({ shape, w, h, drawing: reference(shape, w, h) })
        compared++
      }
    }
    expect(compared).toBe(400 * SHAPES.length)
  })

  it('draws nothing for a shape the reference does not know', () => {
    expect(boxShape('nonsense' as BoxShape, 220, 120)).toBeUndefined()
    expect(core.boxShape('nonsense', 220, 120)).toBeUndefined()
  })
})
