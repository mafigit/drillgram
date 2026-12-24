import { describe, expect, it } from 'vitest'
import { placeBar } from '../barPlace'
import { BoxIndex, FEW } from '../boxIndex'
import type { Box } from '../geometry'

/** Numbers from 0 to 1, the same for a seed. */
function drawsOf(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe('boxes by where they are', () => {
  it('are found as by going through all of them, in their order, each once: in the room, across its edge and outside it', () => {
    let [found, none] = [0, 0]
    for (let seed = 0; seed < 300; seed++) {
      const draw = drawsOf(seed)
      const room = { width: [900, 40, 1e6][seed % 3]! * (0.5 + draw()), height: [700, 30, 1e6][seed % 3]! * (0.5 + draw()) }
      const some = (most: number): Box => ({ x: (draw() * 1.6 - 0.3) * room.width, y: (draw() * 1.6 - 0.3) * room.height, width: draw() * most * room.width, height: draw() * most * room.height })
      const boxes = Array.from({ length: Math.floor(draw() * 4 * FEW) }, () => some(seed % 5 === 0 ? 1.5 : 0.1))
      const index = new BoxIndex(boxes, room)
      for (let turn = 0; turn < 20; turn++) {
        // Edge to edge is no overlap.
        const asked = turn % 4 === 0 && boxes.length > 0 ? { ...boxes[0]!, x: boxes[0]!.x + boxes[0]!.width } : some(0.4)
        const all = boxes.filter((box) => overlaps(asked, box))
        expect(index.over(asked)).toEqual(all)
        expect(index.any(asked)).toBe(all.length > 0)
        if (all.length > 0) found++
        else none++
      }
    }
    expect(found).toBeGreaterThan(1500)
    expect(none).toBeGreaterThan(1000)
  })

  it('are looked at a few times each to place a bar among two thousand of them, not once for each place', () => {
    let reads = 0
    const counted = (box: Box): Box => Object.defineProperty({ ...box }, 'x', { get: () => (reads++, box.x), enumerable: true })
    // Cards far out, so close that no bar goes between them, and room above them only; some more out of sight.
    const cards = Array.from({ length: 2000 }, (_, at) => counted({ x: (at % 50) * 64 - 900, y: Math.floor(at / 50) * 48 + 130, width: 44, height: 26 }))
    const labels = Array.from({ length: 200 }, (_, at) => counted({ x: (at % 20) * 64 + 45, y: Math.floor(at / 20) * 48 + 138, width: 18, height: 10 }))
    const placed = placeBar({ card: { x: 700, y: 466, width: 44, height: 26 }, size: { width: 433, height: 58 }, plain: 40, words: 217, saying: true, fine: true, cards, labels, own: [], panels: [{ x: 1200, y: 20, width: 180, height: 120 }], room: { width: 1400, height: 850 }, names: () => [] })
    expect(placed.beside).toBe(false)
    expect(placed.middle.y).toBeLessThan(110)
    expect(reads / 2200).toBeLessThan(40)
  })
})
