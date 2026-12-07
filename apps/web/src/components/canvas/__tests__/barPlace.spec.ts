import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { BAR_NEAR, placeBeside } from '../barPlace'
import type { Box } from '../geometry'

// The bar over a selected card far out (DiagramEditor.vue): beside the card, at most 24 px off,
// over no other card, control or panel; over the card's own tools never, over lines' labels only
// where nothing clear of them is that near (#73).

const ROOM = { width: 1280, height: 672 }
const SIZE = { width: 430, height: 60 }
const CARD: Box = { x: 600, y: 300, width: 100, height: 60 }

// Cards close around the card, but over it: under it, beside it, and above it further out.
const OPEN_ABOVE: Box[] = [
  { x: 100, y: 362, width: 1100, height: 300 },
  { x: 100, y: 300, width: 498, height: 62 },
  { x: 702, y: 300, width: 500, height: 62 },
  { x: 100, y: 150, width: 330, height: 150 },
  { x: 870, y: 150, width: 330, height: 150 },
]

const boxOf = (at: { x: number; y: number }, size = SIZE): Box => ({ x: at.x - size.width / 2, y: at.y - size.height / 2, ...size })
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const gap = (a: Box, b: Box) => Math.hypot(Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)), Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)))
const place = (o: Partial<Parameters<typeof placeBeside>[0]> = {}) => placeBeside({ card: CARD, size: SIZE, cards: [], labels: [], panels: [], room: ROOM, ...o })

describe('placeBeside', () => {
  it('stands above the card, in its middle, 12 px off', () => {
    expect(place()).toEqual({ x: 650, y: 300 - 12 - 30 })
  })

  it('stands under the card where another card is above it', () => {
    const above: Box = { x: 550, y: 180, width: 200, height: 100 }
    expect(place({ cards: [above] })).toEqual({ x: 650, y: 360 + 12 + 30 })
  })

  it('steps aside along a side where the middle of each is taken', () => {
    // A card over the left half above, one over the whole place below, and both sides taken.
    const cards: Box[] = [{ x: 300, y: 200, width: 300, height: 60 }, { x: 300, y: 370, width: 700, height: 200 }, { x: 702, y: 300, width: 400, height: 60 }, { x: 100, y: 300, width: 498, height: 60 }]
    const at = place({ cards })!
    expect(at.x).not.toBe(650)
    expect(gap(boxOf(at), CARD)).toBeLessThanOrEqual(BAR_NEAR)
    for (const card of cards) expect(overlap(boxOf(at), card)).toBe(false)
  })

  it('lies over a line\'s label only where nothing clear of the labels is that near', () => {
    const label: Box = { x: 640, y: 250, width: 40, height: 16 }
    expect(overlap(boxOf(place({ labels: [label] })!), label)).toBe(false)
    // Cards close in on every side but the top: the top has the label.
    const at = place({ labels: [{ x: 300, y: 240, width: 700, height: 58 }], cards: OPEN_ABOVE })
    expect(at).toEqual({ x: 650, y: 300 - 12 - 30 })
  })

  it('stays clear of the card\'s own tools: they are pressed too', () => {
    const tools: Box = { x: 600, y: 270, width: 100, height: 28 }
    expect(place({ tools })).toEqual({ x: 650, y: 360 + 12 + 30 })
    expect(place({ tools, cards: OPEN_ABOVE })).toBeUndefined()
  })

  it('has no place where cards stand all around the card', () => {
    expect(place({ cards: [...OPEN_ABOVE, { x: 300, y: 100, width: 700, height: 198 }] })).toBeUndefined()
  })

  it('keeps to the canvas and off the panels', () => {
    // The card at the top edge, the toolbar under it.
    const card: Box = { x: 600, y: 10, width: 100, height: 60 }
    const toolbar: Box = { x: 400, y: 80, width: 500, height: 48 }
    const at = place({ card, panels: [toolbar] })!
    const bar = boxOf(at)
    expect(overlap(bar, toolbar)).toBe(false)
    expect(bar.y).toBeGreaterThanOrEqual(8)
    expect(gap(bar, card)).toBeLessThanOrEqual(BAR_NEAR)
  })

  it('stands, where it stands, beside the card and over nothing it must keep clear of', () => {
    const box = fc.record({ x: fc.integer({ min: 0, max: 1200 }), y: fc.integer({ min: 0, max: 640 }), width: fc.integer({ min: 20, max: 300 }), height: fc.integer({ min: 20, max: 200 }) })
    fc.assert(
      fc.property(box, fc.array(box, { maxLength: 8 }), fc.array(box, { maxLength: 4 }), fc.array(box, { maxLength: 6 }), (card, cards, panels, labels) => {
        const others = cards.filter((other) => !overlap(other, card))
        const at = placeBeside({ card, size: SIZE, cards: others, labels, panels, room: ROOM })
        if (!at) return
        const bar = boxOf(at)
        expect(gap(bar, card)).toBeLessThanOrEqual(BAR_NEAR + 1e-9)
        expect(overlap(bar, card)).toBe(false)
        for (const other of [...others, ...panels]) expect(overlap(bar, other)).toBe(false)
        expect(bar.x).toBeGreaterThanOrEqual(8)
        expect(bar.y).toBeGreaterThanOrEqual(8)
        expect(bar.x + bar.width).toBeLessThanOrEqual(ROOM.width - 8)
        expect(bar.y + bar.height).toBeLessThanOrEqual(ROOM.height - 8)
      }),
      { numRuns: 200 },
    )
  })
})
