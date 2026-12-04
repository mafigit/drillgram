import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { placeForm } from '../formPlace'
import type { Box } from '../geometry'

// The form for a line's label (ConnectionEdge.vue): beside the line, past the cards at its ends,
// on the canvas, and under none of the panels that float over it (F10).

const ROOM = { width: 1280, height: 672 }
const SIZE = { width: 420, height: 80 }
const KEY: Box = { x: 16, y: 520, width: 200, height: 128 }
const TOOLBAR: Box = { x: 420, y: 608, width: 440, height: 48 }
const ZOOM: Box = { x: 1220, y: 520, width: 44, height: 136 }
const MINIMAP: Box = { x: 1054, y: 16, width: 210, height: 150 }
const TITLE: Box = { x: 16, y: 16, width: 300, height: 32 }
const PANELS = [KEY, TOOLBAR, ZOOM, MINIMAP, TITLE]

const boxOf = (at: { x: number; y: number }, size = SIZE): Box => ({ x: at.x - size.width / 2, y: at.y - size.height / 2, ...size })
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe('placeForm', () => {
  it('stands under a line that runs across, past the cards at its ends', () => {
    const ends: Box[] = [{ x: 300, y: 200, width: 200, height: 100 }, { x: 700, y: 200, width: 200, height: 100 }]
    const at = placeForm({ at: { x: 600, y: 250 }, across: true, size: SIZE, ends, room: ROOM, panels: PANELS })
    expect(at).toEqual({ x: 600, y: 250 + 50 + 12 + 40 })
  })

  it('stands right of a line that runs down', () => {
    const ends: Box[] = [{ x: 500, y: 100, width: 200, height: 100 }, { x: 500, y: 400, width: 200, height: 100 }]
    const at = placeForm({ at: { x: 600, y: 300 }, across: false, size: SIZE, ends, room: ROOM, panels: PANELS })
    expect(at).toEqual({ x: 600 + 12 + 210, y: 300 })
  })

  it('goes over the line where under it are the key and the toolbar', () => {
    // Both cards low on the canvas, one just right of the key.
    const ends: Box[] = [{ x: 240, y: 540, width: 200, height: 100 }, { x: 640, y: 540, width: 200, height: 100 }]
    const at = placeForm({ at: { x: 540, y: 590 }, across: true, size: SIZE, ends, room: ROOM, panels: PANELS })
    const form = boxOf(at)
    for (const panel of PANELS) expect(overlap(form, panel)).toBe(false)
    expect(form.y + form.height).toBeLessThanOrEqual(540)
  })

  it('keeps clear of the other cards too, where it can: cards lie over it and take its presses', () => {
    // A line between two ports (small cards) on the borders of components, the key under them.
    const ports: Box[] = [{ x: 258, y: 372, width: 24, height: 24 }, { x: 578, y: 372, width: 24, height: 24 }]
    const components: Box[] = [{ x: 50, y: 324, width: 220, height: 120 }, { x: 370, y: 324, width: 220, height: 120 }, { x: 690, y: 324, width: 220, height: 120 }]
    const key: Box = { x: 16, y: 412, width: 222, height: 284 }
    const at = placeForm({ at: { x: 430, y: 384 }, across: true, size: { width: 466, height: 44 }, ends: ports, cards: [...ports, ...components], room: { width: 1280, height: 720 }, panels: [key, TOOLBAR, TITLE, MINIMAP] })
    const form = boxOf(at, { width: 466, height: 44 })
    for (const card of [...ports, ...components, key]) expect(overlap(form, card)).toBe(false)
  })

  it('is never under a panel, and always on the canvas, where there is room for it', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1080 }),
        fc.integer({ min: 60, max: 560 }),
        fc.integer({ min: 0, max: 1080 }),
        fc.integer({ min: 60, max: 560 }),
        fc.boolean(),
        (x1, y1, x2, y2, across) => {
          const ends: Box[] = [{ x: x1, y: y1, width: 200, height: 100 }, { x: x2, y: y2, width: 200, height: 100 }]
          const at = placeForm({ at: { x: (x1 + x2) / 2 + 100, y: (y1 + y2) / 2 + 50 }, across, size: SIZE, ends, room: ROOM, panels: PANELS })
          const form = boxOf(at)
          expect(form.x).toBeGreaterThanOrEqual(8)
          expect(form.y).toBeGreaterThanOrEqual(8)
          expect(form.x + form.width).toBeLessThanOrEqual(ROOM.width - 8)
          expect(form.y + form.height).toBeLessThanOrEqual(ROOM.height - 8)
          for (const panel of PANELS) expect(overlap(form, panel)).toBe(false)
        },
      ),
    )
  })

  it('keeps to the middle of a canvas too small for it', () => {
    const at = placeForm({ at: { x: 100, y: 100 }, across: true, size: { width: 400, height: 80 }, ends: [], room: { width: 300, height: 600 }, panels: [] })
    expect(at.x).toBe(150)
  })
})

describe('placeForm above a card (the bar of a selected card)', () => {
  const card: Box = { x: 600, y: 300, width: 80, height: 40 }
  const bar = { width: 300, height: 60 }
  const middle = { x: 640, y: 320 }

  it('stands over the card where there is room', () => {
    const at = placeForm({ at: middle, across: true, above: true, size: bar, ends: [card], room: ROOM, panels: PANELS })
    expect(at.y + bar.height / 2).toBeLessThanOrEqual(card.y)
  })

  it('goes beside the card where the key is under it and there is no room over it', () => {
    const low: Box = { x: 260, y: 20, width: 80, height: 40 }
    const key: Box = { x: 16, y: 80, width: 400, height: 560 }
    const at = placeForm({ at: { x: 300, y: 40 }, across: true, above: true, size: bar, ends: [low], room: ROOM, panels: [key] })
    expect(overlap(boxOf(at, bar), key)).toBe(false)
    expect(overlap(boxOf(at, bar), low)).toBe(false)
  })
})
