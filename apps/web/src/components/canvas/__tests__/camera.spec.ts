import { describe, expect, it, vi } from 'vitest'
import { FAR_LABELS, apart, farNameSize, inSight, labelsWait, litFontAt, minimapOf, near, onCanvas, panelsOver, partShown, sameView, underKey, viewShowing } from '../camera'

const CANVAS = { width: 1280, height: 752 }
const AT = { x: 0, y: 0, zoom: 1 }
const card = (x: number, y: number) => ({ x, y, width: 220, height: 110 })

describe('what of the diagram is in sight', () => {
  it('is a card wholly on the canvas, clear of the toolbar', () => {
    expect(inSight(card(0, 0), AT, CANVAS, null)).toBe(true)
    expect(inSight(card(-1, 0), AT, CANVAS, null)).toBe(false)
    expect(inSight(card(1061, 0), AT, CANVAS, null)).toBe(false)
    expect(inSight(card(0, 562), AT, CANVAS, null)).toBe(true)
    expect(inSight(card(0, 563), AT, CANVAS, null)).toBe(false)
  })

  it('is no card under what stands in the corner, beside or under it is', () => {
    const corner = { width: 210, height: 150 }
    expect(inSight(card(851, 0), AT, CANVAS, corner)).toBe(false)
    expect(inSight(card(850, 0), AT, CANVAS, corner)).toBe(true)
    expect(inSight(card(1000, 150), AT, CANVAS, corner)).toBe(true)
  })

  it('is a card with the room of the frame around it, where there is one', () => {
    expect(inSight(card(10, 100), AT, CANVAS, null, true)).toBe(false)
    expect(inSight(card(100, 100), AT, CANVAS, null, true)).toBe(true)
  })

  it('is no card under the key', () => {
    expect(underKey(card(100, 600), AT, CANVAS, { width: 200, height: 100 })).toBe(true)
    expect(underKey(card(200, 600), AT, CANVAS, { width: 200, height: 100 })).toBe(false)
    expect(underKey(card(100, 542), AT, CANVAS, { width: 200, height: 100 })).toBe(false)
  })
})

describe('the view', () => {
  it('puts a box of the diagram on the canvas and a panel on the diagram', () => {
    expect(onCanvas(card(10, 20), { x: 5, y: 7, zoom: 0.5 })).toEqual({ x: 10, y: 17, width: 110, height: 55 })
    expect(panelsOver([{ x: 104, y: 54, width: 92, height: 42 }], { x: 0, y: 0, zoom: 0.5 })).toEqual([{ x: 200, y: 100, width: 200, height: 100 }])
    expect(apart(card(0, 0), card(220, 0))).toBe(true)
    expect(apart(card(0, 0), card(219, 109))).toBe(false)
  })

  it('says the part on the canvas in steps of 40 px of the screen', () => {
    expect(partShown({ x: 19, y: -19, zoom: 1 }, CANVAS)).toEqual({ x: 24, y: 56, width: 1232, height: 616 })
    expect(partShown({ x: 21, y: 0, zoom: 1 }, CANVAS).x).toBe(-16)
  })

  it('is the same within a pixel', () => {
    expect(sameView(AT, { x: 0.9, y: -0.9, zoom: 1.0009 })).toBe(true)
    expect(sameView(AT, { x: 1, y: 0, zoom: 1 })).toBe(false)
  })

  it('draws a card\'s name at 12 px of the screen, up to 34 px of the diagram', () => {
    expect([1, 0.5, 0.4, 0.2].map(farNameSize)).toEqual([22, 24, 30, 34])
    expect([0.7, 0.5].map(litFontAt)).toEqual([12, 22])
  })
})

describe('viewShowing', () => {
  const cards = [card(0, 0), card(1500, 0)]
  const labels = [{ x: 2400, y: 0, width: 100, height: 22 }]
  it('shows the labels where they are drawn, and leaves them out where they wait', () => {
    const drawn = viewShowing({ cards, canvas: CANVAS, room: {}, frames: [], labels })
    const waiting = viewShowing({ cards, canvas: CANVAS, room: {}, frames: [], labels, drawnAt: () => false })
    expect(drawn.zoom).toBeCloseTo(1232 / 2500)
    // As large as the cards fit, while the labels still wait.
    expect(waiting.zoom).toBe(FAR_LABELS - 0.005)
  })
  // A diagram too large to be shown whole looks the same with its labels and without: the part of it
  // that reads was looked for twice at every fit, seconds on a large view (#105).
  it('looks once for the part that reads, whether labels wait or not', () => {
    const many = Array.from({ length: 400 }, (_, i) => card((i % 20) * 320, Math.floor(i / 20) * 240))
    const measured = vi.spyOn(Math, 'hypot')
    try {
      const fitting = (labels: readonly { x: number; y: number; width: number; height: number }[]) => {
        measured.mockClear()
        const view = viewShowing({ cards: many, canvas: CANVAS, room: {}, frames: [], labels, drawnAt: () => false })
        return { view, tried: measured.mock.calls.length }
      }
      const bare = fitting([])
      expect(bare.view.whole).toBe(false)
      expect(fitting([{ x: 7000, y: 0, width: 100, height: 22 }])).toEqual(bare)
    } finally {
      measured.mockRestore()
    }
  })
  it('shows all of it still where only a label that waits reaches too far out', () => {
    const far = [{ x: 6000, y: 0, width: 100, height: 22 }]
    expect(viewShowing({ cards, canvas: CANVAS, room: {}, frames: [], labels: far }).whole).toBe(false)
    const waiting = viewShowing({ cards, canvas: CANVAS, room: {}, frames: [], labels: far, drawnAt: () => false })
    expect(waiting).toMatchObject({ whole: true, zoom: FAR_LABELS - 0.005 })
  })
  it('says when labels wait: below 0.7, not drawn at the size there', () => {
    expect(labelsWait(0.69, () => false)).toBe(true)
    expect(labelsWait(0.7, () => false)).toBe(false)
    expect(labelsWait(0.5, (font) => font === 20)).toBe(false)
    expect(labelsWait(0.5)).toBe(false)
  })
})

describe('minimapOf (J45)', () => {
  const free = { cards: 3, cornerTaken: false, ownList: false, marks: 0, fits: true }
  it('shows while the diagram does not fit, or always with camera marks', () => {
    expect(minimapOf(free)).toEqual({ room: true, kept: false, shown: false })
    expect(minimapOf({ ...free, fits: false })).toEqual({ room: true, kept: false, shown: true })
    expect(minimapOf({ ...free, marks: 1 })).toEqual({ room: true, kept: true, shown: true })
  })
  it('has no room without cards, beside a panel, nor on a flow', () => {
    for (const taken of [{ cards: 0 }, { cornerTaken: true }, { ownList: true }]) expect(minimapOf({ ...free, marks: 1, fits: false, ...taken })).toEqual({ room: false, kept: false, shown: false })
  })
})

describe('some cards brought near', () => {
  const PADDING = { top: 56, bottom: 300, left: 24, right: 24 }
  const PHONE = { width: 393, height: 660 }
  /** What is left at each side of the canvas, and the zoom. */
  const shown = (boxes: ReturnType<typeof card>[], canvas = PHONE, most = 1, padding = PADDING) => {
    const view = near(boxes, canvas, padding, { min: 0.1, max: most })
    const at = boxes.map((box) => onCanvas(box, view))
    const [left, top] = [Math.min(...at.map(({ x }) => x)), Math.min(...at.map(({ y }) => y))]
    return { zoom: view.zoom, left, top, right: canvas.width - Math.max(...at.map(({ x, width }) => x + width)), bottom: canvas.height - Math.max(...at.map(({ y, height }) => y + height)) }
  }
  /** To the pixel: what is lacked of a padding is counted in whole ones. */
  const about = (is: number, asked: number) => expect(Math.abs(is - asked), `${is} px, not ${asked}`).toBeLessThan(1.01)

  it('are as large as the padding lets them be, wherever they are', () => {
    const wide = shown([card(2000, 500), card(2600, 500)])
    about(wide.left, 24)
    about(wide.right, 24)
    const high = shown([card(-900, 0), card(-900, 700)])
    about(high.top, 56)
    about(high.bottom, 300)
    about(high.left, high.right)
  })

  it('are no larger than asked, in the middle of the canvas, or moved out of the padding', () => {
    const middle = shown([card(40, 80)], { width: 1280, height: 752 }, 0.75)
    expect(middle).toEqual({ zoom: 0.75, left: 557.5, right: 557.5, top: 334.75, bottom: 334.75 })
    // In the middle of the phone it would reach into the room kept below.
    expect(shown([card(40, 80)])).toEqual({ zoom: 1, left: 86.5, right: 86.5, top: 250, bottom: 300 })
    expect(shown([card(40, 80)], PHONE, 1, { ...PADDING, top: 300, bottom: 56 })).toMatchObject({ top: 300, bottom: 250 })
  })

  it('are no smaller than the canvas goes', () => {
    expect(shown([card(0, 0), card(90_000, 0)]).zoom).toBe(0.1)
  })
})
