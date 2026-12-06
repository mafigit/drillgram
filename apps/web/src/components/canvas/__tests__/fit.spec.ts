import { describe, expect, it } from 'vitest'
import { getViewportForBounds } from '@xyflow/vue'
import { fitPadding } from '../fit'
import type { Box } from '../geometry'

const CANVAS = { width: 1280, height: 752 }
const MINIMAP = { width: 210, height: 150 }
const card = (x: number, y: number): Box => ({ x, y, width: 220, height: 110 })

/** Where the cards are on the screen after a fit with this padding. */
function fitted(cards: Box[], padding: ReturnType<typeof fitPadding>, canvas = CANVAS): Box[] {
  const right = Math.max(...cards.map((c) => c.x + c.width))
  const bottom = Math.max(...cards.map((c) => c.y + c.height))
  const [x, y] = [Math.min(...cards.map((c) => c.x)), Math.min(...cards.map((c) => c.y))]
  const view = getViewportForBounds({ x, y, width: right - x, height: bottom - y }, canvas.width, canvas.height, 0.2, 1, padding)
  return cards.map((c) => ({ x: c.x * view.zoom + view.x, y: c.y * view.zoom + view.y, width: c.width * view.zoom, height: c.height * view.zoom }))
}

describe('fitPadding', () => {
  it('keeps room for the title above, the toolbar below and air at the sides', () => {
    expect(fitPadding([card(0, 0)], CANVAS, {})).toEqual({ top: 56, bottom: 80, left: 24, right: 24 })
  })

  it('keeps room on a phone for the zoom buttons and the key, which stand above the toolbar there', () => {
    expect(fitPadding([card(0, 0)], { width: 393, height: 560 }, {})).toEqual({ top: 56, bottom: 130, left: 24, right: 24 })
  })

  it('keeps room for the frame of an opened box, which is no card', () => {
    expect(fitPadding([card(0, 0)], CANVAS, { framed: true })).toEqual({ top: 128, bottom: 120, left: 64, right: 64 })
  })

  it('leaves a diagram as it is when no card would lie under the minimap', () => {
    // Two cards in the middle of the screen at full size.
    expect(fitPadding([card(0, 0), card(300, 0)], CANVAS, { corner: MINIMAP }).top).toBe(56)
  })

  it('goes below the minimap when a card would lie under it', () => {
    // As wide as the screen and more: the card top right would reach into the corner.
    const cards = [card(0, 0), card(2400, 0), card(1200, 900)]
    const padding = fitPadding(cards, CANVAS, { corner: MINIMAP })
    expect(padding.top).toBe(150)
    for (const box of fitted(cards, padding)) {
      expect(box.x).toBeGreaterThanOrEqual(24)
      expect(box.x + box.width).toBeLessThanOrEqual(CANVAS.width - 24)
      expect(box.y).toBeGreaterThanOrEqual(150)
      expect(box.y + box.height).toBeLessThanOrEqual(CANVAS.height - 80)
    }
  })

  it('goes beside a corner taller than wide, the steps of a flow (J13), when a card would lie under it', () => {
    const STEPS = { width: 344, height: 540 }
    const cards = [card(0, 0), card(320, 0), card(640, 0)]
    const padding = fitPadding(cards, CANVAS, { corner: STEPS })
    expect(padding).toEqual({ top: 56, bottom: 80, left: 24, right: 344 })
    for (const box of fitted(cards, padding)) {
      expect(box.x).toBeGreaterThanOrEqual(24)
      expect(box.x + box.width).toBeLessThanOrEqual(CANVAS.width - STEPS.width)
    }
    // The frame of an opened box reaches past its cards: it stays clear of the list too.
    expect(fitPadding(cards, CANVAS, { corner: STEPS, framed: true }).right).toBe(344 + 40)
    // Nothing under it: the diagram stays in the middle.
    expect(fitPadding([card(0, 0)], CANVAS, { corner: STEPS }).right).toBe(24)
  })

  it('keeps no room for a minimap that goes once the whole diagram is in sight (J45)', () => {
    // The diagram that went below the minimap above fits whole without it: the minimap hides, so no room is kept.
    const cards = [card(0, 0), card(2400, 0), card(1200, 900)]
    expect(fitPadding(cards, CANVAS, { minimap: MINIMAP }).top).toBe(56)
    // Too wide to show whole even at the smallest zoom: the minimap stays, and the fit keeps clear of it.
    const wide = [card(0, 0), card(9000, 0), card(4500, 2600)]
    expect(fitPadding(wide, CANVAS, { minimap: MINIMAP }).top).toBe(150)
    expect(fitPadding(wide, CANVAS, {})).toEqual(fitPadding(wide, CANVAS, { minimap: undefined }))
    // A panel that is there anyway (the steps of a flow) is the corner: the minimap is none of it.
    const STEPS = { width: 344, height: 540 }
    expect(fitPadding([card(0, 0), card(320, 0), card(640, 0)], CANVAS, { corner: STEPS, minimap: MINIMAP }).right).toBe(344)
  })

  it('fits nothing without cards', () => {
    expect(fitPadding([], CANVAS, { corner: MINIMAP }).top).toBe(56)
  })
})

describe('fitPadding with the key', () => {
  const KEY = { width: 240, height: 210 }

  it('leaves a diagram as it is when no card would lie under the key', () => {
    expect(fitPadding([card(0, 0), card(300, 0)], CANVAS, { key: KEY })).toEqual({ top: 56, bottom: 80, left: 24, right: 24 })
  })

  it('keeps the cards clear of the key, beside or above it, whichever shows them larger', () => {
    // Wider than the screen, a card in the bottom left corner.
    const cards = [card(0, 0), card(2400, 0), card(0, 900), card(2400, 900)]
    const padding = fitPadding(cards, CANVAS, { key: KEY })
    for (const box of fitted(cards, padding)) {
      const underKey = box.x < KEY.width && box.y + box.height > CANVAS.height - KEY.height
      expect(underKey).toBe(false)
    }
  })

  it('goes above it, not beside it, where both would need a zoom smaller than the smallest and above needs less', () => {
    const narrow = { width: 470, height: 1000 }
    const key = { width: 222, height: 500 }
    const cards = [card(0, 0), card(4000, 0), card(0, 3000), card(4000, 3000)]
    const padding = fitPadding(cards, narrow, { key })
    expect(padding.bottom).toBeGreaterThanOrEqual(key.height)
    expect(padding.left).toBeLessThan(key.width)
  })

  it('keeps them clear of it on a canvas as narrow as a tablet beside a lesson, where the key stands in its corner', () => {
    const narrow = { width: 470, height: 900 }
    const key = { width: 240, height: 500 }
    const cards = [card(0, 0), card(700, 0), card(0, 600), card(700, 600)]
    const padding = fitPadding(cards, narrow, { key })
    for (const box of fitted(cards, padding, narrow)) {
      expect(box.x < key.width && box.y + box.height > narrow.height - key.height).toBe(false)
    }
  })
})

describe('fitPadding with the controls bottom right', () => {
  const CONTROLS = { width: 160, height: 110 }

  it('leaves a diagram as it is when no card would lie under them', () => {
    expect(fitPadding([card(0, 0), card(300, 0)], CANVAS, { controls: CONTROLS })).toEqual({ top: 56, bottom: 80, left: 24, right: 24 })
  })

  it('keeps the cards clear of them, beside or above them, and of the key too (#62)', () => {
    // Larger than the screen, as high as it may be, a card in each bottom corner.
    const cards = [card(0, 0), card(2400, 0), card(0, 1300), card(2400, 1300)]
    const KEY = { width: 240, height: 210 }
    const under = fitted(cards, fitPadding(cards, CANVAS, {})).filter((box) => box.x + box.width > CANVAS.width - CONTROLS.width && box.y + box.height > CANVAS.height - CONTROLS.height)
    expect(under).toHaveLength(1)
    for (const room of [{ controls: CONTROLS }, { controls: CONTROLS, key: KEY }]) {
      for (const box of fitted(cards, fitPadding(cards, CANVAS, room))) {
        expect(box.x + box.width > CANVAS.width - CONTROLS.width && box.y + box.height > CANVAS.height - CONTROLS.height).toBe(false)
        if (room.key) expect(box.x < KEY.width && box.y + box.height > CANVAS.height - KEY.height).toBe(false)
      }
    }
  })
})

describe('fitPadding for a diagram wider than the canvas is high', () => {
  // A tablet upright beside a lesson: a row of cards, the key folded in its corner.
  const TALL = { width: 700, height: 1500 }
  const KEY = { width: 300, height: 280 }
  const CONTROLS = { width: 220, height: 170 }
  const row = [card(0, 0), card(500, 0), card(1000, 0), card(1500, 0), card(750, 300)]

  it('stands in the middle of the room the title above and the key and the controls below leave, at the zoom it had', () => {
    const plain = fitPadding(row, TALL, {})
    const padding = fitPadding(row, TALL, { key: KEY, controls: CONTROLS })
    const [before, after] = [fitted(row, plain, TALL), fitted(row, padding, TALL)]
    expect(after[0]!.width).toBeCloseTo(before[0]!.width, 5)
    const top = Math.min(...after.map((box) => box.y))
    const bottom = Math.max(...after.map((box) => box.y + box.height))
    const free = TALL.height - Math.max(KEY.height, CONTROLS.height) - 24
    expect(top - 56).toBeCloseTo(free - bottom, 0)
  })

  it('kept above a key unfolded high, stands in the middle of the room above it, not pressed down onto it', () => {
    const tall = { width: 300, height: 800 }
    const padding = fitPadding(row, TALL, { key: tall })
    const after = fitted(row, padding, TALL)
    const [top, bottom] = [Math.min(...after.map((box) => box.y)), Math.max(...after.map((box) => box.y + box.height))]
    expect(bottom).toBeLessThanOrEqual(TALL.height - tall.height)
    expect(top - 56).toBeCloseTo(TALL.height - tall.height - 24 - bottom, 0)
  })

  it('stays in the middle where nothing stands under it, and a diagram shown at full size stays where it is', () => {
    expect(fitPadding(row, TALL, {})).toEqual({ top: 56, bottom: 80, left: 24, right: 24 })
    expect(fitPadding([card(0, 0)], TALL, { key: KEY, controls: CONTROLS })).toEqual({ top: 56, bottom: 80, left: 24, right: 24 })
  })
})
