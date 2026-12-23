import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { cardFormRoom, placeForm, placeLineForm, runsAcross, seenAt, toolsBelow } from '../formPlace'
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

  it('tries as many places on a canvas as large as a number can say as on any', () => {
    const at = { x: 600, y: 600 }
    // A panel under all that is beside the point.
    const panel: Box = { x: -1e9, y: 0, width: 2e9, height: 5e8 }
    const place = placeForm({ at, across: true, size: SIZE, ends: [], room: { width: 1e9, height: 1e9 }, panels: [panel] })
    expect(overlap(boxOf(place), panel)).toBe(false)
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

// The form of a card (#80), in px of the screen: by the card's corner, inside the canvas, over no
// toolbar; its fields scroll in the room it has, under Save and Cancel.
describe('cardFormRoom', () => {
  const canvas: Box = { x: 0, y: 48, width: 1280, height: 602 }
  const toolbar: Box = { x: 268, y: 584, width: 744, height: 50 }
  const WIDTH = 340

  it('starts by the card\'s corner and reaches down to the toolbar under it, no further', () => {
    const room = cardFormRoom({ at: { x: 646, y: 327 }, width: WIDTH, canvas, toolbar })
    expect(room.left).toBe(654)
    expect(room.top).toBe(56)
    expect(room.top + room.height).toBe(584 - 8)
    expect(room.top + room.offset).toBe(327 - 60)
  })

  it('reaches down to the canvas\'s bottom beside the toolbar', () => {
    const room = cardFormRoom({ at: { x: 1100, y: 300 }, width: 160, canvas, toolbar })
    expect(room.left + 160).toBeLessThanOrEqual(1280 - 8)
    expect(room.top + room.height).toBe(650 - 8)
  })

  it('keeps to the canvas by a card at its right edge or above it', () => {
    const room = cardFormRoom({ at: { x: 1270, y: 20 }, width: WIDTH, canvas, toolbar })
    expect(room.left).toBe(1280 - 8 - WIDTH)
    expect(room.offset).toBe(0)
  })

  it('lies over the toolbar only where the room above it is too low for a form', () => {
    const low: Box = { x: 0, y: 48, width: 1280, height: 250 }
    const room = cardFormRoom({ at: { x: 600, y: 100 }, width: WIDTH, canvas: low, toolbar: { x: 268, y: 240, width: 744, height: 50 } })
    expect(room.top + room.height).toBe(48 + 250 - 8)
  })

  it('stays inside the canvas, and clear of the toolbar where the canvas has room above it', () => {
    fc.assert(
      fc.property(
        fc.record({ x: fc.integer({ min: 0, max: 400 }), y: fc.integer({ min: 0, max: 200 }), width: fc.integer({ min: 360, max: 1800 }), height: fc.integer({ min: 200, max: 1200 }) }),
        fc.record({ x: fc.integer({ min: -200, max: 2000 }), y: fc.integer({ min: -200, max: 1400 }) }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 100, max: 900 }),
        (canvas, at, toolbarLeft, toolbarWidth) => {
          const toolbar: Box = { x: canvas.x + Math.min(toolbarLeft, canvas.width - 16), y: canvas.y + canvas.height - 66, width: Math.min(toolbarWidth, canvas.width - 32), height: 50 }
          const room = cardFormRoom({ at, width: WIDTH, canvas, toolbar })
          const region: Box = { x: room.left, y: room.top, width: WIDTH, height: room.height }
          expect(region.x).toBeGreaterThanOrEqual(canvas.x)
          expect(region.x + region.width).toBeLessThanOrEqual(canvas.x + canvas.width)
          expect(region.y).toBeGreaterThanOrEqual(canvas.y)
          expect(region.y + region.height).toBeLessThanOrEqual(canvas.y + canvas.height)
          expect(room.offset).toBeGreaterThanOrEqual(0)
          expect(room.offset).toBeLessThanOrEqual(room.height)
          if (toolbar.y - canvas.y - 16 >= 240) expect(overlap(region, toolbar)).toBe(false)
        },
      ),
    )
  })
})

describe('the form of a line’s label, drawn on the diagram', () => {
  const form = { width: 300, height: 60 }
  const line = { label: { x: 1000, y: 500 }, route: [{ x: 600, y: 500 }, { x: 1400, y: 500 }], form, ends: [], room: ROOM, panels: [] }

  it('stands under a line that runs across, right of one that runs down where its label is', () => {
    const camera = { x: 0, y: 0, zoom: 1 }
    expect(placeLineForm({ ...line, label: { x: 600, y: 300 }, route: [], camera })).toEqual({ at: { x: 600, y: 300 + 12 + 30 }, scale: 1 })
    const down = [{ x: 0, y: 300 }, { x: 600, y: 300 }, { x: 600, y: 300 }, { x: 600, y: 360 }]
    expect(placeLineForm({ ...line, label: { x: 600, y: 330 }, route: down, camera })).toEqual({ at: { x: 600 + 12 + 150, y: 330 }, scale: 1 })
  })

  it('keeps its own size where the diagram is shown small, and grows with it near in', () => {
    // 1000, 500 of the diagram is 600, 250 of the canvas; under it, 12 and half the form's 60 px down.
    expect(placeLineForm({ ...line, camera: { x: 100, y: 0, zoom: 0.5 } })).toEqual({ at: { x: 1000, y: (250 + 12 + 30) / 0.5 }, scale: 2 })
    expect(placeLineForm({ ...line, camera: { x: -1400, y: -700, zoom: 2 } })).toEqual({ at: { x: 1000, y: (300 + 12 + 60 + 700) / 2 }, scale: 1 })
  })

  it('goes past the cards at its ends', () => {
    const end = { x: 950, y: 450, width: 100, height: 100 }
    expect(placeLineForm({ ...line, ends: [end], camera: { x: -400, y: -200, zoom: 1 } }).at).toEqual({ x: 1000, y: 550 + 12 + 30 })
  })

  it('takes the piece of the route nearest the label, a piece of no length for none', () => {
    expect(runsAcross([], { x: 0, y: 0 })).toBe(true)
    expect(runsAcross([{ x: 0, y: 0 }, { x: 0, y: 0 }], { x: 0, y: 0 })).toBe(true)
    expect(runsAcross([{ x: 0, y: 0 }, { x: 0, y: 90 }, { x: 200, y: 90 }], { x: 10, y: 40 })).toBe(false)
    expect(runsAcross([{ x: 0, y: 0 }, { x: 0, y: 90 }, { x: 200, y: 90 }], { x: 100, y: 80 })).toBe(true)
  })
})

describe('the tools of a card', () => {
  it('float over its top edge, under it by the edge of the canvas or a panel', () => {
    const card = { x: 400, y: 200, width: 220, height: 100 }
    expect(toolsBelow(card, () => PANELS)).toBe(false)
    expect(toolsBelow({ ...card, y: 39.5 }, () => [])).toBe(true)
    expect(toolsBelow({ ...card, x: 100, y: 60 }, () => PANELS)).toBe(true)
    expect(toolsBelow({ ...card, x: 316, y: 60 }, () => PANELS)).toBe(false)
  })
})

describe('a card as the camera has it', () => {
  it('stands on the canvas where the camera moves it, as large as it draws it', () => {
    expect(seenAt({ x: 100, y: -40, width: 220, height: 100 }, { x: 30, y: 50, zoom: 0.5 })).toEqual({ x: 80, y: 30, width: 110, height: 50 })
    const card = { x: 7, y: 9, width: 220, height: 100 }
    expect(seenAt(card, { x: 0, y: 0, zoom: 1 })).toEqual(card)
  })

  it('has its tools under it where their place over it is off the canvas, at any zoom', () => {
    const [at, zoom] = [fc.integer({ min: -2000, max: 2000 }), fc.integer({ min: 35, max: 200 }).map((percent) => percent / 100)]
    let below = 0
    const runs = 400
    fc.assert(
      fc.property(at, at, zoom, (y, pan, zoom) => {
        const under = toolsBelow(seenAt({ x: 0, y, width: 220, height: 100 }, { x: 0, y: pan, zoom }), () => [])
        if (under) below += 1
        expect(under).toBe(y * zoom + pan < 40)
      }),
      { numRuns: runs },
    )
    expect(below).toBeGreaterThan(runs / 4)
    expect(below).toBeLessThan((3 * runs) / 4)
  })
})
