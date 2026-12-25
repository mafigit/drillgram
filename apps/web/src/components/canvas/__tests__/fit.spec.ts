import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { FRAME } from '@drillgram/model'
import { READABLE_ZOOM, SAID, placeFit } from '../fit'
import type { Fit, FitRoom } from '../fit'
import { grownIn } from '../frameNames'
import type { NamedFrame } from '../frameNames'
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
            // Clear of a panel to the float's last bits, as inRoom: a fit placed against its edge is clear of it.
            expect(box.x < key.width + 24 - 1e-6 && bottomOf(box) > height - key.height - 24 + 1e-6).toBe(false)
            expect(rightOf(box) > width - controls.width - 24 + 1e-6 && bottomOf(box) > height - controls.height - 24 + 1e-6).toBe(false)
          }
        }
      }),
      { numRuns: 120 },
    )
  })
})

// The example's overview on a phone (393×578 of canvas), each card as the phone showed it at
// 0.4589 before #82: name, top, bottom, left, right in px of the screen. The part that reads
// starts under the title where cards lie below it, not low with an empty band above the people;
// a card wholly in the room of the toolbar and the row over it (the bottom 130 px) is covered
// there, not cut by the canvas's edge (#82).
describe('placeFit on a phone uses the free height (#82)', () => {
  const PHONE = { width: 393, height: 578 }
  const AT = 0.4589
  const example = [
    ['Customer', 214, 269, 29, 130], ['Support Agent', 214, 269, 263, 364], ['Finance Analyst', 214, 269, 419, 520], ['Marketing Manager', 214, 269, 653, 754],
    ['Warehouse Worker', 214, 269, 887, 988], ['Recommendations', 347, 402, -205, -104], ['Web Shop', 347, 402, 29, 130], ['Support Desk', 347, 402, 263, 364],
    ['Analytics', 347, 402, 575, 676], ['Warehouse', 347, 402, 887, 988], ['Customer Accounts', 480, 535, -127, -26], ['Order Management', 480, 535, 185, 286],
    ['Payments', 498, 554, 497, 598], ['Inventory', 613, 668, 29, 130], ['Notifications', 613, 668, 185, 286], ['Ad Network', 480, 535, 653, 754],
    ['Sign-in Provider', 613, 668, -205, -104], ['Tax Service', 613, 668, 341, 442], ['Card Processor', 632, 687, 497, 598], ['Shipping Carrier', 613, 668, 731, 832],
    ['E-mail Provider', 746, 801, 107, 208], ['SMS Gateway', 746, 801, 263, 364],
  ] as const
  const cards = example.map(([, top, bottom, left, right]) => ({ x: left / AT, y: top / AT, width: (right - left) / AT, height: (bottom - top) / AT }))
  const named = (name: string) => cards[example.findIndex(([n]) => n === name)]!
  const focus = ['Customer', 'Support Agent', 'Finance Analyst', 'Marketing Manager', 'Warehouse Worker', 'Web Shop', 'Order Management'].map(named)
  // The controls on a phone, above the toolbar ("Model views" over the zoom), and the status that says the rest is a drag away.
  const room: FitRoom = { above: { width: 125, height: 169 }, said: SAID, focus }
  const STRIP = 130

  it('shows the people and the box with parts they use, the first of them right under the title', () => {
    const view = placeFit(cards, PHONE, room)
    expect(view.whole).toBe(false)
    expect(view.zoom).toBeCloseTo(READABLE_ZOOM * 1.3, 3)
    const after = shown(cards, view)
    const inView = example.filter((_, at) => inRoom(after[at]!, PHONE, STRIP)).map(([name]) => name)
    expect(inView).toEqual(expect.arrayContaining(['Customer', 'Support Agent', 'Web Shop']))
    const onCanvas = after.filter((box) => rightOf(box) > 0 && box.x < PHONE.width && bottomOf(box) > 0 && box.y < PHONE.height)
    // Cards lie below the room, and the first card stands within 40 px under the title.
    expect(onCanvas.some((box) => bottomOf(box) > PHONE.height - STRIP)).toBe(true)
    expect(Math.min(...onCanvas.map((box) => box.y)) - 56).toBeLessThanOrEqual(40)
  })

  it('cuts no card at the canvas\'s edge but in the room of the toolbar, where it is covered', () => {
    const after = shown(cards, placeFit(cards, PHONE, room))
    for (const box of after) if (box.y < PHONE.height - STRIP) expect(cut(box, PHONE)).toBe(false)
  })

  it('on a wider canvas, cuts no card in that room either', () => {
    const wide = { width: 700, height: 578 }
    for (const box of shown(cards, placeFit(cards, wide, room))) expect(cut(box, wide)).toBe(false)
  })

  // The same example on a taller phone (390 x 844, the canvas 763 px high), as the editor lays it
  // out: kept from cutting a card at the sides, the people's row went below the title's band and
  // the view opened on its top half empty (the critique of 2026-12-14, J171).
  it('on a taller phone, opens on the people under the title, a card cut at a side rather than half the canvas empty', () => {
    const TALL = { width: 390, height: 763 }
    const at = [[550, 40], [1060, 40], [1400, 40], [1910, 40], [2420, 40], [40, 330], [550, 330], [1060, 330], [1740, 330], [2420, 330], [210, 620], [890, 620], [1570, 660], [550, 910], [890, 910], [1910, 620], [40, 910], [1230, 910], [1570, 950], [2080, 910], [720, 1200], [1060, 1200]] as const
    const laid = at.map(([x, y]) => ({ x, y, width: 220, height: 120 }))
    const people = laid.slice(0, 5)
    const view = placeFit(laid, TALL, { above: { width: 125, height: 170 }, said: SAID, focus: [...people, laid[6]!, laid[11]!] })
    const after = shown(laid, view)
    const onCanvas = after.filter((box) => rightOf(box) > 0 && box.x < TALL.width && bottomOf(box) > 0 && box.y < TALL.height)
    // Some room under the title, as the view stands in the middle of where it is as good: an eighth
    // of the canvas at the most, where it was half of it.
    expect(Math.min(...onCanvas.map((box) => box.y)) - 56).toBeLessThan(TALL.height / 8)
    const peopleInSight = shown(people, view).filter((box) => inRoom(box, TALL, 130))
    expect(peopleInSight.length).toBeGreaterThanOrEqual(2)
  })

  // The example's "Web Shop" opened on a phone (393 x 554), its controls in one row over the
  // toolbar: a card fewer under that row, and the frame the tour lights was cut at the right (J65).
  it('on a phone, keeps an opened box whole across where it fits, as the canvas keeps a card whole', () => {
    const PHONE = { width: 393, height: 554 }
    const at = [[550, 40], [210, 1130], [-110, 620], [1220, 620], [1400, 910], [530, 1130], [210, 330], [890, 330], [550, 620], [210, 910], [550, 910], [890, 910]] as const
    const laid = at.map(([x, y]) => ({ x, y, width: 220, height: 120 }))
    const frame = { x: 170, y: 258, width: 980, height: 812 }
    const view = placeFit(laid, PHONE, { above: { width: 260, height: 134 }, said: SAID, focus: [laid[0]!, laid[3]!, laid[8]!], frames: [frame] }, [frame])
    const [shownFrame] = shown([frame], view)
    expect(shownFrame!.width).toBeLessThanOrEqual(PHONE.width)
    expect(shownFrame!.x).toBeGreaterThanOrEqual(0)
    expect(rightOf(shownFrame!)).toBeLessThanOrEqual(PHONE.width)
  })
})

// The status that says the rest is a drag away stands over the zoom buttons once a fit has shown a
// part, and is wider than they are: the controls take another room then. The next fit by itself (the
// lines are laid) knew that room only, and the view jumped a card's width a moment after it opened.
describe('a fit of a part, before and after its status shows', () => {
  const size = (width: number, height: number) => ({ width, height })
  it.each([
    ['a wide canvas', CANVAS, { controls: size(190, 60), minimap: MINIMAP, key: size(165, 100) }],
    ['a phone', { width: 390, height: 760 }, { above: size(125, 169) }],
  ])('shows the same part on %s', (_, canvas, room) => {
    // Every other row begins a little further right: cards in columns stand as well in either room.
    const cards = Array.from({ length: 400 }, (_, i) => card((i % 20) * 320 + (Math.floor(i / 20) % 2) * 60, Math.floor(i / 20) * 220))
    const before = placeFit(cards, canvas, { ...room, said: SAID })
    expect(before.whole).toBe(false)
    // As they stand once it shows: as wide as the status, and that much higher.
    const [name, controls] = Object.entries(room).find(([key]) => key === 'controls' || key === 'above')!
    const grown = size(Math.max(controls.width, SAID.width), controls.height + SAID.height)
    expect(placeFit(cards, canvas, { ...room, [name]: grown })).toEqual(before)
    // The narrower room they have without it is another view: or this would say nothing.
    expect(placeFit(cards, canvas, { ...room, said: size(0, SAID.height) })).not.toEqual(before)
  })
})

// Where a view is too large to be shown whole, the part that reads is looked for among up to 240
// places across and as many down, at seven zooms. Every card was judged at each of them: a view of
// 1,000 cards held the page for over half a second at every fit, one of 5,000 for 2.5 (#105). Counted, not
// timed: how often a card is asked where it stands, and how many views are measured to the end.
describe('a fit of a large diagram', () => {
  const PHONE = { width: 390, height: 760 }
  const room: FitRoom = { minimap: MINIMAP, key: { width: 205, height: 200 }, controls: { width: 190, height: 220 }, said: SAID }
  /** Cards in rows, no two in line, that count how often they are asked where they stand. */
  const counting = (count: number) => {
    const asked = { times: 0 }
    const across = Math.round(Math.sqrt(count))
    const cards = Array.from({ length: count }, (_, i): Box => {
      const { x, y, ...size } = card((i % across) * 320 + ((i * 7) % 60), Math.floor(i / across) * 240 + ((i * 11) % 60))
      return {
        ...size,
        get x() {
          asked.times++
          return x
        },
        get y() {
          asked.times++
          return y
        },
      }
    })
    return { cards, asked }
  }

  it.each([
    ['a wide canvas', CANVAS],
    ['a phone', PHONE],
  ])('asks no card where it stands for every view it tries on %s', (_, canvas) => {
    const { cards, asked } = counting(1000)
    expect(placeFit(cards, canvas, room).whole).toBe(false)
    expect(asked.times / cards.length).toBeLessThan(200)
  })

  it.each([
    ['a wide canvas', CANVAS],
    ['a phone', PHONE],
  ])('measures only the views that can be the best on %s', (_, canvas) => {
    const { cards } = counting(1000)
    const measured = vi.spyOn(Math, 'hypot')
    try {
      placeFit(cards, canvas, room)
      // Of some 400,000 it tries.
      expect(measured.mock.calls.length).toBeLessThan(20_000)
    } finally {
      measured.mockRestore()
    }
  })
})

describe('the name of a frame at the top (J136)', () => {
  const PHONE = { width: 393, height: 669 }
  const TITLE = 56
  /** A column of cards, the first `framed` of them in a frame with a name that is high far out: with what it is, 31.5 px at its own size. */
  const column = (many: number, at = 0) => {
    const cards = Array.from({ length: many }, (_, i) => card(0, i * 240))
    const frame = { x: -14, y: at * 240 - 40, width: 248, height: 164 }
    return { cards, frame, name: { frame, wide: 80, high: 31.5 } }
  }
  const topOf = (name: NamedFrame, view: Fit) => grownIn(name, view.zoom)!.y * view.zoom + view.y

  it('is clear of the title where the whole is shown, as large as that leaves it', () => {
    const { cards, frame, name } = column(5)
    const bare = placeFit(cards, PHONE, {}, [frame])
    const view = placeFit(cards, PHONE, { names: [name] }, [frame])
    // Drawn larger far out it goes up past its frame's line, which stood at the title's room.
    expect([bare.whole, topOf(name, bare) < TITLE - 10]).toEqual([true, true])
    expect(view.whole).toBe(true)
    expect(topOf(name, view)).toBeGreaterThanOrEqual(TITLE - 1e-6)
    expect(view.zoom).toBeGreaterThan(bare.zoom * 0.95)
    for (const box of shown(cards, view)) expect(inRoom(box, PHONE, 130)).toBe(true)
  })

  it('is clear of the title where a part is shown: a row at the bottom may go for it, but no card is cut and none of a given focus goes', () => {
    const { cards, frame, name } = column(9)
    const [bare, view] = [{}, { names: [name] }].map((room) => placeFit(cards, PHONE, { ...room, frames: [frame] }, [frame]))
    expect([bare!.whole, topOf(name, bare!) < TITLE]).toEqual([false, true])
    expect(topOf(name, view!)).toBeGreaterThanOrEqual(TITLE - 1e-6)
    expect([view!.x, view!.zoom]).toEqual([bare!.x, bare!.zoom])
    const seen = (view: Fit) => shown(cards, view).filter((box) => inRoom(box, PHONE, 130)).length
    expect(seen(view!)).toBeGreaterThanOrEqual(seen(bare!) - 1)
    // The canvas's edge under the toolbar cuts none (#82).
    expect(shown(cards, view!).filter((box) => box.y < PHONE.height - 130 && cut(box, PHONE))).toEqual([])
    const focus = [cards[seen(bare!) - 1]!]
    expect(shown(focus, placeFit(cards, PHONE, { names: [name], focus, frames: [frame] }, [frame])).every((box) => inRoom(box, PHONE, 130))).toBe(true)
  })

  it('moves no picture whose frame is not at its top, nor one where the name is clear of the title already', () => {
    for (const { cards, frame, name } of [column(5, 1), column(9, 2), column(1)]) {
      expect(placeFit(cards, PHONE, { names: [name], frames: [frame] }, [frame])).toEqual(placeFit(cards, PHONE, { frames: [frame] }, [frame]))
    }
  })

  it('moves no picture that shows another part of a large diagram: what opens about its middle stays there, on a tablet that lies and on a wide screen', () => {
    const cards = Array.from({ length: 18 * 18 }, (_, i) => card((i % 18) * 330, Math.floor(i / 18) * 240))
    const frame = { x: -14, y: -40, width: 908, height: 164 }
    const name = { frame, wide: 80, high: 31.5 }
    for (const canvas of [{ width: 1180, height: 749 }, { width: 1180, height: 820 }, { width: 1920, height: 1000 }]) {
      const bare = placeFit(cards, canvas, { frames: [frame] }, [frame])
      expect([bare.whole, topOf(name, bare) < 0]).toEqual([false, true])
      expect(placeFit(cards, canvas, { names: [name], frames: [frame] }, [frame])).toEqual(bare)
    }
  })

  it('is no reason to show a part where all cards fit', () => {
    const cards = [card(0, 0), card(0, 1215)]
    const frame = { x: -14, y: -40, width: 248, height: 164 }
    const bare = placeFit(cards, PHONE, {}, [frame])
    expect([bare.whole, bare.zoom < READABLE_ZOOM * 1.02]).toEqual([true, true])
    expect(placeFit(cards, PHONE, { names: [{ frame, wide: 80, high: 31.5 }] }, [frame])).toEqual(bare)
  })
})
