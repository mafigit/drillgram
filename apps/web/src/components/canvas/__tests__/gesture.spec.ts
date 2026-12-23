import { describe, expect, it } from 'vitest'
import { minimapDragged, minimapScale, moved, onMinimap, touched, wheeled } from '../gesture'
import type { Hand } from '../gesture'

// The wheel and the fingers on a canvas that is not Vue Flow's. That these rules are Vue Flow's own
// zoom to the last bit is checked on seeded turns and hands beside it and beside the core
// (packages/core js/__tests__/canvasInput.spec.ts); here, what a person sees of them.
const canvas = { width: 1000, height: 800 }
const limits = { min: 0.2, max: 2 }
const camera = { x: 100, y: 50, zoom: 1 }
const under = (at: { x: number; y: number }, view: { x: number; y: number; zoom: number }) => [(at.x - view.x) / view.zoom, (at.y - view.y) / view.zoom]

describe('the wheel', () => {
  const at = { x: 300, y: 200 }
  it('moves the view, and with Shift aside', () => {
    expect(wheeled(camera, { at, x: 0, y: 100 }, canvas, limits)).toEqual({ x: 100, y: 0, zoom: 1 })
    expect(wheeled(camera, { at, x: 0, y: 100, shift: true }, canvas, limits)).toEqual({ x: 50, y: 50, zoom: 1 })
    expect(wheeled(camera, { at, x: 0, y: 5, mode: 1 }, canvas, limits)).toEqual({ x: 100, y: 0, zoom: 1 })
  })

  it('zooms about the pointer with Ctrl, within the limits', () => {
    const near = wheeled(camera, { at, x: 0, y: -100, ctrl: true }, canvas, limits)
    expect(near.zoom).toBeGreaterThan(1.1)
    expect(under(at, near)[0]).toBeCloseTo(under(at, camera)[0]!)
    expect(under(at, near)[1]).toBeCloseTo(under(at, camera)[1]!)
    expect(wheeled(camera, { at, x: 0, y: -9000, ctrl: true }, canvas, limits).zoom).toBe(2)
    expect(wheeled(camera, { at, x: 0, y: 9000, ctrl: true }, canvas, limits).zoom).toBe(0.2)
  })
})

describe('fingers', () => {
  const play = (steps: [Parameters<typeof touched>[2], { id: number; x: number; y: number }[]][]) => {
    let view = camera
    let hand: Hand | undefined
    for (const [what, fingers] of steps) ({ camera: view, hand } = touched(view, hand, what, fingers, limits))
    return { view, hand }
  }

  it('take the diagram along, one that hardly moves nothing', () => {
    expect(play([['down', [{ id: 1, x: 10, y: 10 }]], ['move', [{ id: 1, x: 11, y: 10 }]]]).view).toEqual(camera)
    expect(play([['down', [{ id: 1, x: 10, y: 10 }]], ['move', [{ id: 1, x: 40, y: 30 }]]]).view).toEqual({ x: 130, y: 70, zoom: 1 })
    expect(play([['down', [{ id: 1, x: 10, y: 10 }]], ['up', []]]).hand).toBeUndefined()
  })

  it('zoom between two of them, and stay a number in one point', () => {
    const two = (apart: number) => [{ id: 1, x: 500 - apart, y: 400 }, { id: 2, x: 500 + apart, y: 400 }]
    const { view } = play([['down', two(50)], ['move', two(75)]])
    expect(view.zoom).toBeCloseTo(1.5)
    expect(under({ x: 500, y: 400 }, view)[0]).toBeCloseTo(400)
    expect(play([['down', two(0)], ['move', two(0)]]).view.zoom).toBe(1)
  })
})

describe('what a hand did', () => {
  it('was a press unless it moved the view', () => {
    expect(moved({ x: 1, y: 1 }, { x: 1, y: 2 })).toBe(false)
    expect(moved({ x: 1, y: 1 }, { x: 1, y: 2.5 })).toBe(true)
  })
})

describe('the minimap', () => {
  const map = { width: 200, height: 100 }
  it('shows the cards and the part on the canvas, whichever reaches further', () => {
    const seen = { x: -100, y: -50, width: 1000, height: 800 }
    expect(onMinimap([], camera, canvas)).toEqual(seen)
    expect(onMinimap([{ x: 0, y: 0, width: 100, height: 100 }], camera, canvas)).toEqual(seen)
    const cards = [{ x: -300, y: 0, width: 100, height: 100 }, { x: 0, y: 900, width: 2000, height: 100 }]
    expect(onMinimap(cards, camera, canvas)).toEqual({ x: -300, y: -50, width: 2300, height: 1050 })
    // As the longer of the two sides goes in.
    expect(minimapScale(cards, camera, canvas, map)).toBe(11.5)
    expect(minimapScale(cards, camera, canvas, { width: 200, height: 50 })).toBe(21)
  })

  it('takes the part on the canvas along with the hand', () => {
    for (const zoom of [0.5, 1, 2]) {
      const from = { ...camera, zoom }
      const to = minimapDragged(from, { x: 3, y: -2 }, 11.5)
      expect(to.zoom).toBe(zoom)
      const corner = under({ x: 0, y: 0 }, from)
      expect(under({ x: 0, y: 0 }, to)[0]).toBeCloseTo(corner[0]! + 3 * 11.5)
      expect(under({ x: 0, y: 0 }, to)[1]).toBeCloseTo(corner[1]! - 2 * 11.5)
    }
  })
})
