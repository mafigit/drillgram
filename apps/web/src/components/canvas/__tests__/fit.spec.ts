import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { FRAME } from '@drillgram/model'
import { READABLE_ZOOM, placeFit } from '../fit'
import type { Fit, FitRoom } from '../fit'
import type { Box } from '../geometry'

const CANVAS = { width: 1280, height: 752 }
const MINIMAP = { width: 210, height: 150 }
const card = (x: number, y: number): Box => ({ x, y, width: 220, height: 110 })

/** Where the cards are on the screen in this view. */
function shown(cards: readonly Box[], view: Fit): Box[] {
  return cards.map((c) => ({ x: c.x * view.zoom + view.x, y: c.y * view.zoom + view.y, width: c.width * view.zoom, height: c.height * view.zoom }))
}
const bottomOf = (box: Box) => box.y + box.height
const rightOf = (box: Box) => box.x + box.width
/** Whether it lies in the room a fit has: air at the sides, the title above, the toolbar below. */
const inRoom = (box: Box, canvas = CANVAS, below = 80) => box.x >= 24 - 1e-6 && rightOf(box) <= canvas.width - 24 + 1e-6 && box.y >= 56 - 1e-6 && bottomOf(box) <= canvas.height - below + 1e-6
const underKey = (box: Box, key: { width: number; height: number }, canvas = CANVAS) => box.x < key.width && bottomOf(box) > canvas.height - key.height
/** Whether the canvas's edge cuts it: partly on the canvas, partly beyond. */
const cut = (box: Box, canvas = CANVAS) => {
  const on = rightOf(box) > 0 && box.x < canvas.width && bottomOf(box) > 0 && box.y < canvas.height
  const whole = box.x >= -0.5 && rightOf(box) <= canvas.width + 0.5 && box.y >= -0.5 && bottomOf(box) <= canvas.height + 0.5
  return on && !whole
}

describe('placeFit', () => {
  it('shows a small diagram at full size in the middle of the room the title, the toolbar and the air leave', () => {
    const view = placeFit([card(0, 0)], CANVAS, {})
    expect(view.zoom).toBe(1)
    expect(view.whole).toBe(true)
    const [box] = shown([card(0, 0)], view)
    expect(box!.x - 24).toBeCloseTo(CANVAS.width - 24 - rightOf(box!), 6)
    expect(box!.y - 56).toBeCloseTo(CANVAS.height - 80 - bottomOf(box!), 6)
  })

  it('keeps room on a phone for the zoom buttons and the key, which stand above the toolbar there', () => {
    const phone = { width: 393, height: 560 }
    const cards = [card(0, 0), card(0, 500)]
    for (const box of shown(cards, placeFit(cards, phone, {}))) expect(inRoom(box, phone, 130)).toBe(true)
  })

  it('keeps room for the frame of an opened box, which is no card', () => {
    const cards = [card(0, 0), card(1800, 900)]
    const view = placeFit(cards, CANVAS, { framed: true })
    const frame = { x: -FRAME.side, y: -FRAME.top, width: 2020 + 2 * FRAME.side, height: 1010 + FRAME.top + FRAME.bottom }
    expect(inRoom(shown([frame], view)[0]!)).toBe(true)
    expect(view.zoom).toBeLessThan(placeFit(cards, CANVAS, {}).zoom)
  })

  it('leaves a diagram as it is when no card would lie under the minimap', () => {
    const cards = [card(0, 0), card(300, 0)]
    expect(placeFit(cards, CANVAS, { corner: MINIMAP })).toEqual(placeFit(cards, CANVAS, {}))
  })

  it('keeps the cards clear of the minimap where one would lie under it', () => {
    const cards = [card(0, 0), card(2400, 0), card(1200, 900)]
    const view = placeFit(cards, CANVAS, { corner: MINIMAP })
    expect(view.zoom).toBeGreaterThanOrEqual(READABLE_ZOOM)
    for (const box of shown(cards, view)) {
      expect(inRoom(box)).toBe(true)
      expect(rightOf(box) > CANVAS.width - MINIMAP.width && box.y < MINIMAP.height).toBe(false)
    }
  })

  it('keeps the cards clear of a corner taller than wide, the steps of a flow (J13)', () => {
    const STEPS = { width: 344, height: 540 }
    const cards = [card(0, 0), card(320, 0), card(640, 0)]
    const view = placeFit(cards, CANVAS, { corner: STEPS })
    for (const box of shown(cards, view)) expect(rightOf(box) > CANVAS.width - STEPS.width && box.y < STEPS.height).toBe(false)
    // The frame of an opened box reaches past its cards: it stays clear of the list too.
    const framed = placeFit(cards, CANVAS, { corner: STEPS, framed: true })
    expect(rightOf(shown([{ x: 640 + 220, y: 0, width: FRAME.side, height: 1 }], framed)[0]!)).toBeLessThanOrEqual(CANVAS.width - STEPS.width + 1e-6)
  })

  it('keeps no room for a minimap that goes once the whole diagram is in sight (J45)', () => {
    const cards = [card(0, 0), card(2400, 0), card(1200, 900)]
    expect(placeFit(cards, CANVAS, { minimap: MINIMAP })).toEqual(placeFit(cards, CANVAS, {}))
    // Too wide to show whole at a zoom that reads: the minimap stays, and the part shown keeps clear of it.
    const wide = [card(0, 0), card(9000, 0), card(4500, 2600)]
    const view = placeFit(wide, CANVAS, { minimap: MINIMAP })
    expect(view.whole).toBe(false)
    for (const box of shown(wide, view)) expect(rightOf(box) > CANVAS.width - MINIMAP.width && box.y < MINIMAP.height && box.x < CANVAS.width && bottomOf(box) > 0).toBe(false)
  })
})

describe('placeFit with the key', () => {
  const KEY = { width: 240, height: 210 }

  it('leaves a diagram as it is when no card would lie under the key', () => {
    const cards = [card(0, 0), card(300, 0)]
    expect(placeFit(cards, CANVAS, { key: KEY })).toEqual(placeFit(cards, CANVAS, {}))
  })

  it('keeps the cards clear of the key', () => {
    const cards = [card(0, 0), card(2400, 0), card(0, 900), card(2400, 900)]
    for (const box of shown(cards, placeFit(cards, CANVAS, { key: KEY }))) expect(underKey(box, KEY)).toBe(false)
  })

  it('keeps clear of it only where a card would land under it: an empty corner of the diagram may lie over the key (#78)', () => {
    // Wider than the room is high, a card low on its left: in the middle of the room that card
    // would lie under the key, a little higher it does not. Beside the key or above all of it
    // (the room its whole box needs, #62) it was smaller.
    const cards = [card(0, 0), card(2400, 0), card(0, 800), card(1200, 900)]
    const view = placeFit(cards, CANVAS, { key: KEY })
    const plain = placeFit(cards, CANVAS, {})
    expect(view.zoom).toBeCloseTo(plain.zoom, 6)
    for (const box of shown(cards, view)) expect(underKey(box, KEY)).toBe(false)
  })

  it('on a canvas as narrow as a tablet beside a lesson, keeps them clear of it in its corner', () => {
    const narrow = { width: 470, height: 1400 }
    const key = { width: 240, height: 500 }
    const cards = [card(0, 0), card(700, 0), card(0, 600), card(700, 600)]
    const view = placeFit(cards, narrow, { key })
    expect(view.whole).toBe(true)
    for (const box of shown(cards, view)) expect(underKey(box, key, narrow)).toBe(false)
  })
})

describe('placeFit with the controls bottom right', () => {
  const CONTROLS = { width: 160, height: 110 }

  it('leaves a diagram as it is when no card would lie under them', () => {
    const cards = [card(0, 0), card(300, 0)]
    expect(placeFit(cards, CANVAS, { controls: CONTROLS })).toEqual(placeFit(cards, CANVAS, {}))
  })

  it('keeps the cards clear of them, and of the key too (#62)', () => {
    const cards = [card(0, 0), card(2400, 0), card(0, 1300), card(2400, 1300)]
    const KEY = { width: 240, height: 210 }
    for (const room of [{ controls: CONTROLS }, { controls: CONTROLS, key: KEY }]) {
      for (const box of shown(cards, placeFit(cards, CANVAS, room))) {
        expect(rightOf(box) > CANVAS.width - CONTROLS.width && bottomOf(box) > CANVAS.height - CONTROLS.height).toBe(false)
        if (room.key) expect(underKey(box, KEY)).toBe(false)
      }
    }
  })
})

describe('placeFit for a diagram wider than the canvas is high', () => {
  // A tablet upright: a row of cards, the key and the controls in their corners.
  const TALL = { width: 900, height: 1500 }
  const KEY = { width: 300, height: 280 }
  const CONTROLS = { width: 220, height: 170 }
  const row = [card(0, 0), card(500, 0), card(1000, 0), card(1500, 0), card(750, 300)]

  it('stands in the middle of the room the title above and the key and the controls below leave, at the zoom it had', () => {
    const plain = placeFit(row, TALL, {})
    const view = placeFit(row, TALL, { key: KEY, controls: CONTROLS })
    expect(view.zoom).toBeCloseTo(plain.zoom, 6)
    const after = shown(row, view)
    const top = Math.min(...after.map((box) => box.y))
    const bottom = Math.max(...after.map(bottomOf))
    const free = TALL.height - Math.max(KEY.height, CONTROLS.height) - 24
    expect(top - 56).toBeCloseTo(free - bottom, 0)
  })

  it('stays in the middle of the canvas where nothing stands under it', () => {
    const after = shown(row, placeFit(row, TALL, {}))
    const [top, bottom] = [Math.min(...after.map((box) => box.y)), Math.max(...after.map(bottomOf))]
    expect(top - 56).toBeCloseTo(TALL.height - 80 - bottom, 6)
  })

  it('a diagram that grows downwards stands at the top', () => {
    const after = shown(row, placeFit(row, TALL, { top: true, key: KEY }))
    expect(Math.min(...after.map((box) => box.y))).toBeCloseTo(56, 6)
  })
})

describe('placeFit never shows names too small to read (#78)', () => {
  // The example on a phone: five people over a landscape wider than four screens.
  const PHONE = { width: 393, height: 578 }
  const people = [0, 500, 1000, 1500, 2000].map((x) => card(x, 0))
  const boxes = [card(500, 300), card(1000, 600)]
  const others = [card(0, 300), card(1500, 300), card(2000, 300), card(0, 600), card(500, 900), card(1500, 900), card(2000, 900), card(1000, 1200)]
  const cards = [...people, ...boxes, ...others]

  it('stops at the zoom where a name is 12 px of the screen, or a little nearer, and says it is not all', () => {
    const view = placeFit(cards, PHONE, { focus: [...people, ...boxes] })
    expect(view.zoom).toBeGreaterThanOrEqual(READABLE_ZOOM)
    expect(view.zoom).toBeLessThanOrEqual(READABLE_ZOOM * 1.3 + 1e-9)
    expect(view.whole).toBe(false)
  })

  it('shows the part with the most of the people and the boxes with parts, whole, and cuts no card at the edge', () => {
    const focus = [...people, ...boxes]
    const view = placeFit(cards, PHONE, { focus })
    const after = shown(cards, view)
    const inView = cards.filter((_, at) => inRoom(after[at]!, PHONE, 130))
    // Two columns fit: the people over the two boxes with parts, with them.
    expect(inView).toEqual(expect.arrayContaining([people[1], people[2], boxes[0], boxes[1]]))
    for (const box of after) expect(cut(box, PHONE)).toBe(false)
  })

  it('never goes below that zoom, and shows all of it in the room clear of the panels where it does', () => {
    const key = { width: 240, height: 200 }
    const controls = { width: 170, height: 110 }
    const grid = fc.record({
      columns: fc.integer({ min: 1, max: 7 }),
      rows: fc.integer({ min: 1, max: 6 }),
      width: fc.integer({ min: 360, max: 1600 }),
      height: fc.integer({ min: 500, max: 1100 }),
      gap: fc.integer({ min: 40, max: 400 }),
      panels: fc.boolean(),
    })
    fc.assert(
      fc.property(grid, ({ columns, rows, width, height, gap, panels }) => {
        const canvas = { width, height }
        const all = Array.from({ length: columns * rows }, (_, at) => card((at % columns) * (220 + gap), Math.floor(at / columns) * (110 + gap)))
        const room: FitRoom = panels ? { key, controls } : {}
        const view = placeFit(all, canvas, room)
        expect(view.zoom).toBeGreaterThanOrEqual(READABLE_ZOOM - 1e-9)
        expect(view.zoom).toBeLessThanOrEqual(1 + 1e-9)
        if (!view.whole) return
        for (const box of shown(all, view)) {
          expect(inRoom(box, canvas, width < 640 ? 130 : 80)).toBe(true)
          if (panels) {
            expect(box.x < key.width + 24 && bottomOf(box) > height - key.height - 24).toBe(false)
            expect(rightOf(box) > width - controls.width - 24 && bottomOf(box) > height - controls.height - 24).toBe(false)
          }
        }
      }),
      { numRuns: 120 },
    )
  })
})
