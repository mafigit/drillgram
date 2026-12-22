import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { BAR_NEAR, barTakesRow, placeBar, placeBeside, placeDocked, placeInRow, toolbarLeft } from '../barPlace'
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

  it('lies over no label of the card\'s own lines: it stands further off rather than there', () => {
    const own: Box = { x: 560, y: 230, width: 180, height: 60 }
    const at = place({ labels: [own], own: [own] })!
    expect(overlap(boxOf(at), own)).toBe(false)
    expect(gap(boxOf(at), CARD)).toBeLessThanOrEqual(BAR_NEAR)
    // Where only the top is open and the card's own label is there: no place beside it.
    expect(place({ labels: [own], own: [own], cards: OPEN_ABOVE })).toBeUndefined()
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

  it('has its place beside a card far wider and higher than the canvas at once', () => {
    // Its places were tried every 4 px of the card: three seconds here, and no end on a card larger still.
    const wide = (x: number): Box => ({ x, y: 300, width: 2e9, height: 60 })
    const above = 300 - 12 - 30
    expect(place({ card: wide(-1e9) })).toEqual({ x: 224, y: above })
    expect(place({ card: wide(-100) })).toEqual({ x: 1056, y: above })
    // Its right side is on the canvas: there, in its middle, rather than above it a million screens from it.
    expect(place({ card: wide(-2e9 + 700) })).toEqual({ x: 700 + 12 + 215, y: 330 })
    expect(place({ card: { x: 600, y: -1e9, width: 100, height: 2e9 } })).toEqual({ x: 700 + 12 + 215, y: 40 })
    // On a card as large as a number can say no step of 4 px is told from the next: no place.
    expect(place({ card: { x: -1e300, y: 300, width: 2e300, height: 60 } })).toEqual({ x: 224, y: above })
    expect(place({ card: { x: -1e200, y: 300, width: 3e200, height: 60 } })).toBeUndefined()
  })
})

// Where no place beside the card or further off is clear of the cards around it (inside a box on a
// phone), the bar docks where it lies on no other card's name, nor on the card or its tools: over
// as little as it can of the rest, then as near the card as it can (#82).
describe('placeDocked', () => {
  const PHONE = { width: 393, height: 578 }
  const BAR = { width: 254, height: 112 }
  const card: Box = { x: 48, y: 171, width: 84, height: 46 }
  // The cards around it on the phone, each with its name across its middle.
  const others: Box[] = [
    { x: 178, y: 60, width: 84, height: 46 },
    { x: 303, y: 171, width: 84, height: 46 },
    { x: 48, y: 282, width: 84, height: 46 },
    { x: 178, y: 282, width: 84, height: 46 },
    { x: 40, y: 365, width: 84, height: 46 },
  ]
  const nameOf = (box: Box): Box => ({ x: box.x + 8, y: box.y + 14, width: box.width - 16, height: 18 })
  const names = others.map(nameOf)
  const toolbar: Box = { x: 12, y: 512, width: 357, height: 49 }
  const dock = (o: Partial<Parameters<typeof placeDocked>[0]> = {}) => placeDocked({ card, size: BAR, names, covers: [...others, toolbar], room: PHONE, ...o })

  it('lies on no other card\'s name, nor on the card, and stays on the canvas', () => {
    const bar = boxOf(dock()!, BAR)
    for (const name of names) expect(overlap(bar, name)).toBe(false)
    expect(overlap(bar, card)).toBe(false)
    expect(bar.x).toBeGreaterThanOrEqual(8)
    expect(bar.y + bar.height).toBeLessThanOrEqual(PHONE.height - 8)
  })

  it('docks over nothing where the canvas has such a place, the nearest to the card', () => {
    // An empty band at the bottom of the canvas, under the cards, and a nearer place right of the
    // column under the card, between the cards.
    const at = dock({ covers: others })!
    for (const other of others) expect(overlap(boxOf(at, BAR), other)).toBe(false)
    expect(boxOf(at, BAR).y).toBeLessThan(411)
    // With the cards there taller, and the last one across the canvas, only the band is clear of them.
    const tall = others.map((other) => (other.y === 282 ? { ...other, height: 80 } : other.y === 365 ? { ...other, x: 8, width: 377 } : other))
    const low = boxOf(dock({ covers: tall })!, BAR)
    for (const other of tall) expect(overlap(low, other)).toBe(false)
    expect(low.y).toBeGreaterThanOrEqual(411)
    expect(low.y).toBeLessThan(411 + 8)
  })

  it('keeps off the card\'s own tools', () => {
    const tools: Box = { x: 40, y: 140, width: 100, height: 28 }
    expect(overlap(boxOf(dock({ tools })!, BAR), tools)).toBe(false)
  })

  it('has no place where names lie all over the canvas', () => {
    const rows = Array.from({ length: 12 }, (_, row) => ({ x: 0, y: row * 50, width: 393, height: 20 }))
    expect(dock({ names: rows })).toBeUndefined()
  })

  it('docks, where it docks, on no name, nor on the card or its tools, and on the canvas', () => {
    const box = fc.record({ x: fc.integer({ min: 0, max: 380 }), y: fc.integer({ min: 0, max: 560 }), width: fc.integer({ min: 10, max: 200 }), height: fc.integer({ min: 10, max: 120 }) })
    fc.assert(
      fc.property(box, fc.option(box, { nil: undefined }), fc.array(box, { maxLength: 8 }), fc.array(box, { maxLength: 8 }), (card, tools, names, covers) => {
        const at = placeDocked({ card, size: BAR, names, tools, covers, room: PHONE })
        if (!at) return
        const bar = boxOf(at, BAR)
        for (const other of [card, ...(tools ? [tools] : []), ...names]) expect(overlap(bar, other)).toBe(false)
        expect(bar.x).toBeGreaterThanOrEqual(8)
        expect(bar.y).toBeGreaterThanOrEqual(8)
        expect(bar.x + bar.width).toBeLessThanOrEqual(PHONE.width - 8)
        expect(bar.y + bar.height).toBeLessThanOrEqual(PHONE.height - 8)
      }),
      { numRuns: 200 },
    )
  })

  it('tries as many places on a canvas as long as a number can say as on any', () => {
    const at = dock({ room: { width: 1e9, height: BAR.height + 16 } })!
    expect(at.y).toBe(8 + BAR.height / 2)
    expect(overlap(boxOf(at, BAR), CARD)).toBe(false)
  })
})

describe('the bar over a selected card', () => {
  const around: Box[] = [
    { x: 0, y: 0, width: 598, height: 672 },
    { x: 702, y: 0, width: 578, height: 672 },
  ]
  const bar = (o: Partial<Parameters<typeof placeBar>[0]> = {}) =>
    placeBar({ card: CARD, size: SIZE, plain: 44, words: 130, saying: true, fine: true, cards: [], labels: [], own: [], panels: [], room: ROOM, names: () => [], ...o })

  it('stands beside its card with its words and without the card’s name', () => {
    expect(bar()).toEqual({ middle: { x: 650, y: 300 - 12 - 22 }, width: 430, height: 44, beside: true, words: true })
    // Drawn with its signs alone now, it is as wide with its words as they are wider.
    expect(bar({ saying: false, size: { width: 300, height: 60 } })).toMatchObject({ width: 430, words: true })
  })

  it('says its signs alone where only so it has room beside the card', () => {
    const near: Box[] = [{ x: 0, y: 0, width: 480, height: 672 }, { x: 800, y: 0, width: 480, height: 672 }]
    expect(bar({ cards: near })).toMatchObject({ width: 300, beside: true, words: false })
    // A finger's bar is as wide as it is drawn.
    expect(bar({ cards: near, fine: false })).toMatchObject({ width: 430, beside: false, words: true })
  })

  it('stands further off, as high as with the card’s name, where nothing beside it is free', () => {
    const close: Box[] = [{ x: 380, y: 160, width: 540, height: 138 }, { x: 380, y: 362, width: 540, height: 138 }, { x: 380, y: 300, width: 218, height: 60 }, { x: 702, y: 300, width: 218, height: 60 }]
    const placed = bar({ cards: close })
    expect(placed).toMatchObject({ width: 430, height: 60, beside: false, words: true })
    for (const card of close) expect(overlap(boxOf(placed.middle), card)).toBe(false)
  })

  it('stands over a panel rather than over a card, and over its card’s tools rather than over the next', () => {
    const panel = { x: 0, y: 0, width: 1280, height: 290 }
    const cards = [{ x: 0, y: 290, width: 1280, height: 382 }]
    const placed = bar({ cards, panels: [panel] })
    expect(overlap(boxOf(placed.middle, placed), cards[0]!)).toBe(false)
    const tools = { x: 0, y: 100, width: 1280, height: 180 }
    expect(overlap(boxOf(bar({ cards: [{ x: 0, y: 290, width: 1280, height: 382 }, { x: 0, y: 0, width: 1280, height: 90 }], tools }).middle, placed), cards[0]!)).toBe(false)
  })

  it('docks over no name where the cards leave it no room, and asks for the names only then', () => {
    const names = [{ x: 0, y: 0, width: 1280, height: 400 }]
    const docked = bar({ cards: [...around, { x: 0, y: 0, width: 1280, height: 298 }, { x: 0, y: 362, width: 1280, height: 310 }], names: () => names })
    expect(docked).toMatchObject({ beside: false, words: true })
    expect(docked.middle.y - 30).toBeGreaterThanOrEqual(400)
    const asked = () => {
      throw new Error('not asked for')
    }
    expect(bar({ names: asked }).beside).toBe(true)
  })

  it('stands where it would at first where it cannot dock either', () => {
    const all = [{ x: 0, y: 0, width: 1280, height: 672 }]
    expect(bar({ cards: all, names: () => all })).toEqual({ middle: { x: 650, y: 300 - 12 - 30 }, width: 430, height: 60, beside: false, words: true })
  })
})

describe('the row of the toolbar', () => {
  it('is the bar’s on a phone, but while a form is in it', () => {
    expect(barTakesRow({ narrow: true, width: 390, forming: false })).toBe(true)
    expect(barTakesRow({ narrow: true, width: 390, forming: true })).toBe(false)
    expect(barTakesRow({ narrow: true, width: 700, forming: false })).toBe(false)
    expect(barTakesRow({ narrow: false, width: 390, forming: false })).toBe(false)
  })

  it('is as wide as the toolbar, or as the card’s name needs, and stays on the canvas', () => {
    const room = { x: 0, y: 60, width: 390, height: 700 }
    const tools = { x: 60.25, y: 690, width: 270, height: 48 }
    expect(placeInRow({ need: 200, tools, room })).toEqual({ left: 60.5, width: 270, bottom: 22, minHeight: 48 })
    expect(placeInRow({ need: 300.2, tools, room })).toEqual({ left: 45, width: 301, bottom: 22, minHeight: 48 })
    expect(placeInRow({ need: 900, tools, room })).toEqual({ left: 16, width: 358, bottom: 22, minHeight: 48 })
  })

  it('has the toolbar in the middle, left of the zoom buttons on a wider screen', () => {
    expect(toolbarLeft({ width: 400, room: 1280, zoom: 1220 })).toBe(440)
    expect(toolbarLeft({ width: 800, room: 1024, zoom: 900 })).toBe(92)
    expect(toolbarLeft({ width: 1000, room: 1024, zoom: 900 })).toBe(16)
    expect(toolbarLeft({ width: 300, room: 390, zoom: 200 })).toBe(45)
    expect(toolbarLeft({ width: 380, room: 390 })).toBe(16)
  })
})
