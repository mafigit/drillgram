import { describe, expect, it } from 'vitest'
import { moved, touched, wheeled } from '../gesture'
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
