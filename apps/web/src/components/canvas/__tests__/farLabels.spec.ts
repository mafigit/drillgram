import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { Point } from '@drillgram/model'
import { FAR_NAME_MOST, LEGIBLE_LABEL, LIT_LABEL, airOf, farLabelFont, farLabels, litLabelFont, litLabels, shortLabel } from '../farLabels'
import type { FarLabelInput } from '../farLabels'
import { labelSize } from '../labelSize'
import type { Box } from '../geometry'

// Zoomed out, a line's label is drawn larger, at least LEGIBLE_LABEL px of the screen and never
// larger than a card's name, where the view has room for all of its labels at that size: each
// beside its own line, on no card, on no other label, within what a fit shows. A view without
// that room keeps today's labels, which wait.

const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
/** The box a placed label takes, drawn at `font` px of the diagram. */
const boxOf = (text: string, at: Point, font: number): Box => {
  const size = labelSize(text)
  const [width, height] = [(size.width * font) / 12, (size.height * font) / 12]
  return { x: at.x - width / 2, y: at.y - height / 2, width, height }
}
/** How far a box lies from a level or upright piece of line. */
function distanceTo(box: Box, route: readonly Point[]): number {
  let best = Infinity
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [route[i - 1]!, route[i]!]
    const piece = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
    const dx = Math.max(0, piece.x - (box.x + box.width), box.x - (piece.x + piece.width))
    const dy = Math.max(0, piece.y - (box.y + box.height), box.y - (piece.y + piece.height))
    best = Math.min(best, Math.hypot(dx, dy))
  }
  return best
}

// Two cards far apart, a level line between them, its label in its middle.
const A = { x: 0, y: 0, width: 220, height: 120 }
const B = { x: 1000, y: 0, width: 220, height: 120 }
const LINE = [{ x: 220, y: 60 }, { x: 1000, y: 60 }]
const ROOM = { x: -40, y: -200, width: 1300, height: 520 }

describe('farLabelFont', () => {
  it('is the 12 px of a label near in, and at least LEGIBLE_LABEL px of the screen further out, in steps of 2', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 2, noNaN: true }), (zoom) => {
        const font = farLabelFont(zoom)
        expect(font).toBeGreaterThanOrEqual(12)
        expect(font % 2).toBe(0)
        if (font === 12) return
        expect(font * zoom).toBeGreaterThanOrEqual(LEGIBLE_LABEL - 1e-9)
        // Never larger than it needs: one step less would be under it.
        expect((font - 2) * zoom).toBeLessThan(LEGIBLE_LABEL)
      }),
    )
    expect(farLabelFont(1)).toBe(12)
    expect(farLabelFont(0.5)).toBe(20)
  })

  it('is never larger than the name of a card far out: where that would be under LEGIBLE_LABEL px, the label keeps its own size', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 2, noNaN: true }), (zoom) => {
        const font = farLabelFont(zoom)
        expect(font).toBeLessThanOrEqual(FAR_NAME_MOST)
        if (FAR_NAME_MOST * zoom < LEGIBLE_LABEL) expect(font).toBe(12)
      }),
    )
  })

  it('lets a label reach at most 16 px of the screen into the air a fit leaves round the diagram', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 2, noNaN: true }), (zoom) => {
        const font = farLabelFont(zoom)
        if (font > 12) expect(airOf(font) * zoom).toBeLessThanOrEqual(16 + 1e-9)
      }),
    )
  })

  it('grows as the zoom goes out, as far as a name lets it', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 2, noNaN: true }), fc.double({ min: 0.1, max: 2, noNaN: true }), (a, b) => {
        if (a <= b && FAR_NAME_MOST * a >= LEGIBLE_LABEL) expect(farLabelFont(a)).toBeGreaterThanOrEqual(farLabelFont(b))
      }),
    )
  })
})

describe('shortLabel', () => {
  it('is the label without its technology', () => {
    expect(shortLabel('Reads rides from [SQL/TCP]')).toBe('Reads rides from')
    expect(shortLabel('«extend» (Discount)')).toBeUndefined()
    expect(shortLabel('Sends orders to')).toBeUndefined()
    // A technology alone is all the label says.
    expect(shortLabel('[HTTPS]')).toBeUndefined()
  })
})

describe('farLabels', () => {
  it('puts a label where the engine put it, larger, where it lies on nothing there', () => {
    // Above its line: twice as large, it still lies clear of it.
    const placed = farLabels({ labels: [{ id: 'l', text: 'Sends orders to', route: LINE, at: { x: 610, y: 28 } }], obstacles: [A, B], room: ROOM, font: 24 })
    expect(placed?.get('l')).toEqual({ text: 'Sends orders to', at: { x: 610, y: 28 } })
  })

  it('moves a label that would lie on its own line at its size to beside it (J42)', () => {
    // Just above its line: twice as large, it would reach over it.
    const placed = farLabels({ labels: [{ id: 'l', text: 'Sends orders to', route: LINE, at: { x: 610, y: 45 } }], obstacles: [A, B], room: ROOM, font: 24 })
    const box = boxOf(placed!.get('l')!.text, placed!.get('l')!.at, 24)
    expect(box.y + box.height < 60 || box.y > 60).toBe(true)
    expect(distanceTo(box, LINE)).toBeLessThanOrEqual(box.height)
  })

  it('moves a label that would lie on a card at its size to beside its own line', () => {
    // Close to B: twice as large, the label reaches onto it.
    const at = { x: 900, y: 60 }
    expect(overlap(boxOf('Sends orders to', at, 24), B)).toBe(true)
    const placed = farLabels({ labels: [{ id: 'l', text: 'Sends orders to', route: LINE, at }], obstacles: [A, B], room: ROOM, font: 24 })
    const label = placed?.get('l')
    expect(label?.text).toBe('Sends orders to')
    const box = boxOf(label!.text, label!.at, 24)
    expect(overlap(box, A) || overlap(box, B)).toBe(false)
    expect(distanceTo(box, LINE)).toBeLessThanOrEqual(box.height)
  })

  it('says a label without its technology where the whole of it has no room', () => {
    // A gap of 300 between two cards, and no room above them nor under the line: room for the
    // label's words at its size above the line, not for its technology too.
    const left = { x: 0, y: 0, width: 220, height: 120 }
    const right = { x: 520, y: 0, width: 220, height: 120 }
    const line = [{ x: 220, y: 60 }, { x: 520, y: 60 }]
    const text = 'Sends orders [HTTPS/JSON]'
    expect(boxOf(text, { x: 370, y: 60 }, 24).width).toBeGreaterThan(300)
    expect(boxOf('Sends orders', { x: 370, y: 60 }, 24).width).toBeLessThan(290)
    const placed = farLabels({ labels: [{ id: 'l', text, route: line, at: { x: 370, y: 49 } }], obstacles: [left, right], room: { x: 0, y: -10, width: 740, height: 80 }, font: 24 })
    expect(placed?.get('l')).toEqual({ text: 'Sends orders', at: { x: 370, y: 30 } })
  })

  it('keeps every label as it is where one of them has no room at its size: a busy view', () => {
    // Two cards 120 apart: a label twice as large has no room between them, nor beside its line.
    const left = { x: 0, y: 0, width: 220, height: 120 }
    const right = { x: 340, y: 0, width: 220, height: 120 }
    const labels: FarLabelInput[] = [
      { id: 'free', text: 'Sends orders to', route: [{ x: 560, y: 60 }, { x: 1000, y: 60 }], at: { x: 780, y: 60 } },
      { id: 'tight', text: 'Reads and changes bikes through', route: [{ x: 220, y: 60 }, { x: 340, y: 60 }], at: { x: 280, y: 60 } },
    ]
    expect(farLabels({ labels, obstacles: [left, right, B], room: { x: 0, y: 0, width: 1220, height: 120 }, font: 24 })).toBeUndefined()
  })

  it('keeps a label off the line of a frame it is asked to keep off', () => {
    const frameLine = { x: 610, y: -100, width: 0, height: 400 }
    const placed = farLabels({ labels: [{ id: 'l', text: 'Sends orders to', route: LINE, at: { x: 610, y: 60 }, keepOff: [frameLine] }], obstacles: [A, B], room: ROOM, font: 24 })
    const label = placed?.get('l')
    const box = boxOf(label!.text, label!.at, 24)
    expect(overlap(box, frameLine)).toBe(false)
    expect(distanceTo(box, LINE)).toBeLessThanOrEqual(box.height)
  })

  it('stands where it crosses no other line, where there is such a place near its own', () => {
    // An upright line from a card above to one below crosses the level one where its label is.
    const [above, below] = [{ x: 500, y: -420, width: 220, height: 120 }, { x: 500, y: 400, width: 220, height: 120 }]
    const upright = [{ x: 610, y: -300 }, { x: 610, y: 400 }]
    const labels: FarLabelInput[] = [
      { id: 'level', text: 'Sends orders to', route: LINE, at: { x: 610, y: 60 } },
      { id: 'upright', text: 'Asks', route: upright, at: { x: 610, y: 250 } },
    ]
    const placed = farLabels({ labels, obstacles: [A, B, above, below], room: { x: -40, y: -440, width: 1300, height: 980 }, font: 24 })
    const box = boxOf(placed!.get('level')!.text, placed!.get('level')!.at, 24)
    expect(box.x + box.width <= 610 || box.x >= 610).toBe(true)
    expect(distanceTo(box, LINE)).toBeLessThanOrEqual(box.height)
  })

  it('leaves both ends of its own line in sight, its arrowhead too', () => {
    // A gap of 260 between two cards: the label, 234 wide, would hide the whole line between them.
    const [left, right] = [{ x: 0, y: 0, width: 220, height: 120 }, { x: 480, y: 0, width: 220, height: 120 }]
    const line = [{ x: 220, y: 60 }, { x: 480, y: 60 }]
    const placed = farLabels({ labels: [{ id: 'l', text: 'Sends orders to', route: line, at: { x: 350, y: 60 } }], obstacles: [left, right], room: { x: 0, y: -100, width: 700, height: 320 }, font: 24 })
    const box = boxOf(placed!.get('l')!.text, placed!.get('l')!.at, 24)
    for (const end of line) expect(end.x < box.x - 12 || end.x > box.x + box.width + 12 || end.y < box.y || end.y > box.y + box.height).toBe(true)
    expect(overlap(box, left) || overlap(box, right)).toBe(false)
  })

  it('keeps a label inside what a fit shows, and the air it leaves', () => {
    // The line runs along the room's top: a label above it would reach out past the air above it.
    const room = { x: 0, y: 80, width: 1220, height: 80 }
    const placed = farLabels({ labels: [{ id: 'l', text: 'Sends orders to', route: [{ x: 220, y: 90 }, { x: 1000, y: 90 }], at: { x: 610, y: 74 } }], obstacles: [A, B], room, font: 24 })
    const box = boxOf(placed!.get('l')!.text, placed!.get('l')!.at, 24)
    expect(box.y).toBeGreaterThan(90)
    expect(box.y + box.height).toBeLessThanOrEqual(room.y + room.height + airOf(24))
  })

  it('places each label clear of the cards, of the other labels, of its own line and of the air round the room, beside its line, or none', () => {
    // Cards on a grid, with lines between neighbours, as a view of a few to many lines has them.
    const view = fc
      .record({
        columns: fc.integer({ min: 2, max: 4 }),
        rows: fc.integer({ min: 1, max: 3 }),
        gap: fc.integer({ min: 80, max: 500 }),
        font: fc.integer({ min: 6, max: 24 }).map((half) => half * 2),
        words: fc.array(fc.integer({ min: 1, max: 6 }), { minLength: 12, maxLength: 12 }),
      })
      .map(({ columns, rows, gap, font, words }) => {
        const cards = Array.from({ length: columns * rows }, (_, i) => ({ x: (i % columns) * (220 + gap), y: Math.floor(i / columns) * (120 + gap), width: 220, height: 120 }))
        const labels: FarLabelInput[] = []
        cards.forEach((card, i) => {
          const right = cards[i + 1]
          if (right && (i + 1) % columns !== 0) {
            const route = [{ x: card.x + 220, y: card.y + 60 }, { x: right.x, y: right.y + 60 }]
            const text = `${'Sends '.repeat(words[labels.length % 12]!).trim()} [HTTPS]`
            labels.push({ id: `l${labels.length}`, text, route, at: { x: (route[0]!.x + route[1]!.x) / 2, y: card.y + 60 } })
          }
        })
        const room = { x: -40, y: -60, width: columns * (220 + gap) - gap + 80, height: rows * (120 + gap) - gap + 120 }
        return { cards, labels, room, font }
      })
    fc.assert(
      fc.property(view, ({ cards, labels, room, font }) => {
        const placed = farLabels({ labels, obstacles: cards, room, font })
        if (!placed) return
        expect(placed.size).toBe(labels.length)
        const boxes = labels.map((label) => {
          const { text, at } = placed.get(label.id)!
          expect([label.text, shortLabel(label.text)]).toContain(text)
          const box = boxOf(text, at, font)
          expect(distanceTo(box, label.route)).toBeLessThanOrEqual(2 * box.height)
          // Beside its line, never on it (J42).
          expect(distanceTo(box, label.route)).toBeGreaterThan(0)
          const air = airOf(font) + 1e-6
          expect(box.x).toBeGreaterThanOrEqual(room.x - air)
          expect(box.y).toBeGreaterThanOrEqual(room.y - air)
          expect(box.x + box.width).toBeLessThanOrEqual(room.x + room.width + air)
          expect(box.y + box.height).toBeLessThanOrEqual(room.y + room.height + air)
          for (const card of cards) expect(overlap(box, card)).toBe(false)
          return box
        })
        boxes.forEach((box, i) => boxes.slice(i + 1).forEach((other) => expect(overlap(box, other)).toBe(false)))
      }),
      { numRuns: 200 },
    )
  })

  it('leaves labels as they are near in, where they are drawn at their own size', () => {
    expect(farLabels({ labels: [{ id: 'l', text: 'Sends orders to', route: LINE, at: { x: 610, y: 60 } }], obstacles: [A, B], room: ROOM, font: 12 })).toBeUndefined()
  })
})

// Far out, the labels of a selected card's lines (#69): each at LIT_LABEL px of the screen or
// more, where it finds room, whole or without its technology; one that finds none waits, and
// the others stay where they are.
describe('litLabelFont', () => {
  it('is at least LIT_LABEL px of the screen, in steps of 2, never under a label\'s own 12', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.05, max: 2, noNaN: true }), (zoom) => {
        const font = litLabelFont(zoom)
        expect(font).toBeGreaterThanOrEqual(12)
        expect(font % 2).toBe(0)
        if (font === 12) return
        expect(font * zoom).toBeGreaterThanOrEqual(LIT_LABEL - 1e-9)
        expect((font - 2) * zoom).toBeLessThan(LIT_LABEL)
        // The air a label takes round what a fit shows: 16 px of the screen at the most.
        expect(airOf(font, LIT_LABEL) * zoom).toBeLessThanOrEqual(16 + 1e-9)
      }),
    )
    expect(litLabelFont(0.384)).toBe(30)
  })
})

describe('litLabels', () => {
  it('places a label with room as the labels of the whole view are placed', () => {
    const { places, waiting } = litLabels({ labels: [{ id: 'l', text: 'Sends orders to', route: LINE, at: { x: 610, y: 28 } }], obstacles: [A, B], room: ROOM, font: 24 })
    expect(places.get('l')).toEqual({ text: 'Sends orders to', at: { x: 610, y: 28 } })
    expect(waiting.size).toBe(0)
  })

  it('lets a label without room wait, and leaves the others where they are', () => {
    // As in a busy view: one label has room, the other none, whole or short.
    const left = { x: 0, y: 0, width: 220, height: 120 }
    const right = { x: 340, y: 0, width: 220, height: 120 }
    const labels: FarLabelInput[] = [
      { id: 'free', text: 'Sends orders to', route: [{ x: 560, y: 60 }, { x: 1000, y: 60 }], at: { x: 780, y: 60 } },
      { id: 'tight', text: 'Reads and changes bikes through', route: [{ x: 220, y: 60 }, { x: 340, y: 60 }], at: { x: 280, y: 60 } },
    ]
    const { places, waiting } = litLabels({ labels, obstacles: [left, right, B], room: { x: 0, y: 0, width: 1220, height: 120 }, font: 24 })
    expect([...waiting]).toEqual(['tight'])
    expect(places.get('free')?.text).toBe('Sends orders to')
    expect(places.has('tight')).toBe(false)
  })

  it('places each label clear of the cards and of the others, beside its line, or lets it wait', () => {
    // Cards on a grid, lines between neighbours, one card's labels far out: some find room.
    const view = fc
      .record({
        columns: fc.integer({ min: 2, max: 4 }),
        rows: fc.integer({ min: 1, max: 3 }),
        gap: fc.integer({ min: 40, max: 400 }),
        font: fc.integer({ min: 8, max: 42 }).map((half) => half * 2),
        words: fc.array(fc.integer({ min: 1, max: 6 }), { minLength: 12, maxLength: 12 }),
      })
      .map(({ columns, rows, gap, font, words }) => {
        const cards = Array.from({ length: columns * rows }, (_, i) => ({ x: (i % columns) * (220 + gap), y: Math.floor(i / columns) * (120 + gap), width: 220, height: 120 }))
        const labels: FarLabelInput[] = []
        cards.forEach((card, i) => {
          const right = cards[i + 1]
          if (right && (i + 1) % columns !== 0) {
            const route = [{ x: card.x + 220, y: card.y + 60 }, { x: right.x, y: right.y + 60 }]
            const text = `${'Sends '.repeat(words[labels.length % 12]!).trim()} [HTTPS]`
            labels.push({ id: `l${labels.length}`, text, route, at: { x: (route[0]!.x + route[1]!.x) / 2, y: card.y + 60 } })
          }
        })
        const room = { x: -40, y: -60, width: columns * (220 + gap) - gap + 80, height: rows * (120 + gap) - gap + 120 }
        return { cards, labels, room, font }
      })
    fc.assert(
      fc.property(view, ({ cards, labels, room, font }) => {
        const { places, waiting } = litLabels({ labels, obstacles: cards, room, font })
        expect(places.size + waiting.size).toBe(labels.length)
        const boxes = labels.flatMap((label) => {
          const place = places.get(label.id)
          if (!place) return []
          expect(waiting.has(label.id)).toBe(false)
          expect([label.text, shortLabel(label.text)]).toContain(place.text)
          const box = boxOf(place.text, place.at, font)
          expect(distanceTo(box, label.route)).toBeLessThanOrEqual(2 * box.height)
          expect(distanceTo(box, label.route)).toBeGreaterThan(0)
          const air = airOf(font, LIT_LABEL) + 1e-6
          expect(box.x).toBeGreaterThanOrEqual(room.x - air)
          expect(box.y).toBeGreaterThanOrEqual(room.y - air)
          expect(box.x + box.width).toBeLessThanOrEqual(room.x + room.width + air)
          expect(box.y + box.height).toBeLessThanOrEqual(room.y + room.height + air)
          for (const card of cards) expect(overlap(box, card)).toBe(false)
          return [box]
        })
        boxes.forEach((box, i) => boxes.slice(i + 1).forEach((other) => expect(overlap(box, other)).toBe(false)))
      }),
      { numRuns: 200 },
    )
  })
})
