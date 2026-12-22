import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { placeInSight } from '../cardPlace'
import type { Box } from '../geometry'

// Where a card added from "Add shape" goes (DiagramEditor.vue `commitAdding`): where the diagram
// would put it, if that is in sight; else the free place in sight nearest to it, clear of the
// panels that float over the canvas (F1: at fit, the example's next card lay under the key).

const ROOM = { width: 1440, height: 852 }
const KEY: Box = { x: 16, y: 600, width: 224, height: 228 }
const TOOLBAR: Box = { x: 480, y: 788, width: 480, height: 48 }
const ZOOM: Box = { x: 1380, y: 700, width: 44, height: 136 }
const TITLE: Box = { x: 16, y: 16, width: 300, height: 32 }
const PANELS = [KEY, TOOLBAR, ZOOM, TITLE]
const SIZE = { width: 240, height: 120 }
const GAP = 20

const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const onScreen = (at: { x: number; y: number }, camera: { x: number; y: number; zoom: number }): Box => ({
  x: at.x * camera.zoom + camera.x,
  y: at.y * camera.zoom + camera.y,
  width: SIZE.width * camera.zoom,
  height: SIZE.height * camera.zoom,
})
const apart = (at: { x: number; y: number }, card: Box) =>
  !overlap({ x: at.x - GAP, y: at.y - GAP, width: SIZE.width + 2 * GAP, height: SIZE.height + 2 * GAP }, card)

describe('placeInSight', () => {
  const camera = { x: 0, y: 0, zoom: 0.5 }

  it('keeps the place the diagram would take when it is in sight and free', () => {
    expect(placeInSight({ usual: { x: 1000, y: 400 }, size: SIZE, cards: [], gap: GAP, camera, room: ROOM, panels: PANELS, grid: 20 })).toEqual({ x: 1000, y: 400 })
  })

  it('moves a card from under the key to the free place in sight nearest to it', () => {
    // Under the key: x 25 y 703 on the screen.
    const usual = { x: 50, y: 1406 }
    const at = placeInSight({ usual, size: SIZE, cards: [], gap: GAP, camera, room: ROOM, panels: PANELS, grid: 20 })!
    const box = onScreen(at, camera)
    expect(PANELS.some((panel) => overlap(box, panel))).toBe(false)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(ROOM.height)
    // Beside the key, not across the screen.
    expect(Math.hypot(at.x - usual.x, at.y - usual.y)).toBeLessThan(600)
  })

  it('brings a card out of sight into sight, on the grid', () => {
    const at = placeInSight({ usual: { x: 5000, y: 5000 }, size: SIZE, cards: [], gap: GAP, camera, room: ROOM, panels: PANELS, grid: 20 })!
    expect(at.x % 20).toBe(0)
    expect(at.y % 20).toBe(0)
    const box = onScreen(at, camera)
    expect(box.x + box.width).toBeLessThanOrEqual(ROOM.width)
    expect(box.y + box.height).toBeLessThanOrEqual(ROOM.height)
  })

  it('keeps room round the card in sight too: the frame of an opened box (J124)', () => {
    const around = { top: 72, side: 40, bottom: 40 }
    // The card itself is clear of the title, its frame's name above it would not be.
    const usual = { x: 200, y: 100 }
    const at = placeInSight({ usual, size: SIZE, cards: [], gap: GAP, camera: { x: 0, y: 0, zoom: 1 }, room: ROOM, panels: PANELS, grid: 20, around })!
    const framed = { x: at.x - around.side, y: at.y - around.top, width: SIZE.width + 2 * around.side, height: SIZE.height + around.top + around.bottom }
    expect(PANELS.some((panel) => overlap(framed, panel))).toBe(false)
    expect(framed.x).toBeGreaterThanOrEqual(0)
    expect(framed.y).toBeGreaterThanOrEqual(0)
  })

  it('takes only a place the caller allows (a frame that keeps clear of its neighbours)', () => {
    const usual = { x: 1000, y: 400 }
    const allowed = (p: { x: number; y: number }) => p.x >= 1600
    const at = placeInSight({ usual, size: SIZE, cards: [], gap: GAP, camera, room: ROOM, panels: PANELS, grid: 20, allowed })!
    expect(at.x).toBeGreaterThanOrEqual(1600)
  })

  it('keeps a free place past the edge of the canvas where asked (`beyond`): the view goes there, the row stays', () => {
    const usual = { x: 3000, y: 400 }
    expect(placeInSight({ usual, size: SIZE, cards: [], gap: GAP, camera, room: ROOM, panels: PANELS, grid: 20, beyond: true })).toEqual(usual)
    // On the canvas under a panel it still moves into sight.
    const under = { x: 50, y: 1406 }
    expect(placeInSight({ usual: under, size: SIZE, cards: [], gap: GAP, camera, room: ROOM, panels: PANELS, grid: 20, beyond: true })).not.toEqual(under)
  })

  it('finds nothing where the cards in sight leave no room', () => {
    const wall: Box = { x: -100, y: -100, width: 4000, height: 2000 }
    expect(placeInSight({ usual: { x: 50, y: 1406 }, size: SIZE, cards: [wall], gap: GAP, camera, room: ROOM, panels: PANELS, grid: 20 })).toBeUndefined()
  })

  it('never puts a card under a panel, off the canvas or on another card', () => {
    const box = fc.record({ x: fc.integer({ min: -200, max: 3000 }), y: fc.integer({ min: -200, max: 1800 }), width: fc.integer({ min: 40, max: 600 }), height: fc.integer({ min: 40, max: 400 }) })
    fc.assert(
      fc.property(
        fc.array(box, { maxLength: 12 }),
        fc.record({ x: fc.integer({ min: -400, max: 400 }), y: fc.integer({ min: -400, max: 400 }), zoom: fc.double({ min: 0.2, max: 2, noNaN: true }) }),
        fc.record({ x: fc.integer({ min: -2000, max: 6000 }), y: fc.integer({ min: -2000, max: 4000 }) }),
        (cards, cam, usual) => {
          const at = placeInSight({ usual, size: SIZE, cards, gap: GAP, camera: cam, room: ROOM, panels: PANELS, grid: 20 })
          if (!at) return
          const seen = onScreen(at, cam)
          expect(seen.x).toBeGreaterThanOrEqual(0)
          expect(seen.y).toBeGreaterThanOrEqual(0)
          expect(seen.x + seen.width).toBeLessThanOrEqual(ROOM.width)
          expect(seen.y + seen.height).toBeLessThanOrEqual(ROOM.height)
          for (const panel of PANELS) expect(overlap(seen, panel)).toBe(false)
          for (const card of cards) expect(apart(at, card)).toBe(true)
        },
      ),
    )
  })

  it('comes to an end on a canvas as large as a number can say, and where a camera stands as far away', () => {
    const wall = { x: -1e9, y: -1e9, width: 1.5e9, height: 3e9 }
    const place = (camera: { x: number; y: number; zoom: number }, room: { width: number; height: number }) => placeInSight({ usual: { x: 0, y: 0 }, size: SIZE, cards: [wall], gap: GAP, camera, room, panels: [], grid: 20 })
    const at = place({ x: 0, y: 0, zoom: 1 }, { width: 1e9, height: 1e9 })!
    expect(at.x).toBeGreaterThanOrEqual(5e8)
    // A step of the grid is no step there: none of its places is in sight, and it looks once.
    expect(place({ x: 1e300, y: 0, zoom: 1 }, ROOM)).toBeUndefined()
  })
})
