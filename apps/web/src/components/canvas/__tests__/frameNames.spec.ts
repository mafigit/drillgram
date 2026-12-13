import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { FRAME, GROUP_FRAME } from '@drillgram/model'
import { boundaryNameAt, boundaryNameBox, clearOf, farBoundaryFont, frameTag, farGroupFont, groupNameAt, groupNameBox, namesInTheWay } from '../frameNames'
import type { Box } from '../geometry'

/** Every letter 7 px wide, whatever the font. */
const measure = (text: string) => text.length * 7
const frame = { x: 100, y: 200, width: 248, height: 174 }

describe('groupNameBox', () => {
  it('is the name at the frame\'s top left, as wide as it is written, above the frame\'s cards', () => {
    const box = groupNameBox(frame, { name: 'prod' }, measure)
    expect(box.x).toBeLessThanOrEqual(frame.x + 7)
    expect(box.y).toBeLessThanOrEqual(frame.y + 5)
    expect(box.x + box.width).toBeGreaterThanOrEqual(frame.x + 7 + 4 * 7 + 12)
    expect(box.x + box.width).toBeLessThan(frame.x + 80)
    expect(box.y + box.height).toBeLessThan(frame.y + GROUP_FRAME.top)
  })

  it('takes the longer of the name and what it is, and is never wider than the frame less its ×', () => {
    const typed = groupNameBox(frame, { name: 'web', type: 'Deployment Node: Azure' }, measure)
    expect(typed.width).toBeGreaterThan(groupNameBox(frame, { name: 'web' }, measure).width)
    expect(typed.height).toBeGreaterThan(groupNameBox(frame, { name: 'web' }, measure).height)
    const long = groupNameBox(frame, { name: 'Public subnet of the web tier in zone a' }, measure)
    expect(long.x + long.width).toBeLessThanOrEqual(frame.x + frame.width - 22)
  })

  it('counts a cloud\'s icon before the name', () => {
    const plain = groupNameBox(frame, { name: 'VPC' }, measure)
    const icon = groupNameBox(frame, { name: 'VPC', icon: true }, measure)
    expect(icon.width).toBeGreaterThan(plain.width)
    expect(icon.x).toBe(plain.x)
  })
})

describe('frameTag', () => {
  it('is the box\'s kind in brackets, as C4 writes it', () => {
    expect(frameTag({ kind: 'container' })).toBe('[Container]')
  })

  it('is SysML\'s keyword for a box that is SysML (J153), not "[Box]"', () => {
    expect(frameTag({ kind: 'box', sysml: { metaclass: 'Package' } })).toBe('«package»')
    expect(frameTag({ kind: 'box', sysml: { metaclass: 'PartDefinition' } })).toBe('«part def»')
  })

  it('is the kind for a box that is UML too: UML draws it', () => {
    expect(frameTag({ kind: 'box', sysml: { metaclass: 'PartDefinition' }, uml: { metaclass: 'Class' } })).toBe('[Box]')
  })
})

describe('boundaryNameBox', () => {
  it('is the chip, the name and its kind at the top left of the frame, above its cards', () => {
    const box = boundaryNameBox({ x: 0, y: 0, width: 600, height: 300 }, { name: 'Online Shop', kind: '[Software System]' }, measure)
    expect(box).toMatchObject({ x: 0, y: 0 })
    expect(box.width).toBeGreaterThanOrEqual(20 + 24 + 8 + 11 * 7 + 8 + 17 * 7 + 20)
    expect(box.height).toBeGreaterThanOrEqual(40)
    expect(box.height).toBeLessThan(FRAME.top)
  })

  it('is never wider than the frame', () => {
    const box = boundaryNameBox({ x: 0, y: 0, width: 200, height: 300 }, { name: 'A name longer than the frame is wide', kind: '[Container]' }, measure)
    expect(box.width).toBeLessThanOrEqual(200)
  })
})

describe('farBoundaryFont', () => {
  it('is the name\'s own 14 px near in, else 12 px of the screen at the least, in steps of 2 (#76)', () => {
    expect(farBoundaryFont(1)).toBe(14)
    expect(farBoundaryFont(0.86)).toBe(14)
    expect(farBoundaryFont(0.7)).toBe(18)
    expect(farBoundaryFont(0.44)).toBe(28)
    for (let zoom = 0.1; zoom <= 1; zoom += 0.01) {
      expect(farBoundaryFont(zoom) * zoom).toBeGreaterThanOrEqual(12 - 1e-9)
      expect(farBoundaryFont(zoom) % 2).toBe(0)
    }
  })
})

describe('boundaryNameAt', () => {
  const wide = { x: 0, y: 0, width: 1200, height: 600 }
  const name = { name: 'Web Shop', kind: '[Software System]' }

  it('is the name and its kind as they are, near in', () => {
    expect(boundaryNameAt(wide, name, 14, measure)).toEqual({ scale: 1, kind: true })
  })

  it('grows the name and its kind far out, where the frame is wide enough for both', () => {
    expect(boundaryNameAt(wide, name, 28, measure)).toEqual({ scale: 2, kind: true })
  })

  it('leaves the kind out where the frame holds the grown name alone, and waits where it does not', () => {
    // The chip, the name and the kind grown twice: 2 × (24 + 8 + 56 + 8 + 119) = 430, and 40 of room.
    expect(boundaryNameAt({ ...wide, width: 500 }, name, 28, measure)).toEqual({ scale: 2, kind: true })
    expect(boundaryNameAt({ ...wide, width: 400 }, name, 28, measure)).toEqual({ scale: 2, kind: false })
    expect(boundaryNameAt({ ...wide, width: 200 }, name, 28, measure)).toBeUndefined()
  })

  it('waits where the grown name is higher than the room above the frame\'s cards', () => {
    expect(boundaryNameAt(wide, name, 34, measure)).toBeUndefined()
  })

  it('whatever it draws stays inside the frame and above its cards', () => {
    for (const width of [150, 300, 450, 600, 900]) {
      for (const font of [14, 16, 20, 24, 28, 30, 34]) {
        const frame = { ...wide, width }
        const at = boundaryNameAt(frame, name, font, measure)
        if (!at) continue
        const box = boundaryNameBox(frame, { ...name, ...(!at.kind && { kind: undefined }) }, measure, at.scale)
        if (font > 14) expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width)
        expect(box.y + box.height).toBeLessThanOrEqual(frame.y + FRAME.top)
      }
    }
  })
})

describe('namesInTheWay', () => {
  it('leaves out a name that a card or a name before it touches: the layout engine takes no such cards', () => {
    const name = { x: 0, y: 0, width: 100, height: 30 }
    const card = { x: 0, y: 40, width: 100, height: 50 }
    expect(namesInTheWay([name], [card])).toEqual([name])
    expect(namesInTheWay([name], [{ ...card, y: 30 }])).toEqual([])
    expect(namesInTheWay([name, { ...name, x: 50 }], [])).toEqual([name])
  })
})

describe('farGroupFont', () => {
  it('is a group\'s own 12 px near in, else 12 px of the screen in steps of 2, up to a card\'s name far out (34)', () => {
    expect(farGroupFont(1)).toBe(12)
    expect(farGroupFont(0.9)).toBe(12)
    expect(farGroupFont(0.89)).toBe(14)
    expect(farGroupFont(0.5)).toBe(24)
    expect(farGroupFont(0.353)).toBe(34)
    expect(farGroupFont(0.2)).toBe(34)
    for (let zoom = 0.1; zoom <= 1.5; zoom += 0.01) {
      const font = farGroupFont(zoom)
      if (zoom < 0.9) expect(font * zoom).toBeGreaterThanOrEqual(Math.min(12, 34 * zoom) - 1e-9)
      expect(font % 2).toBe(0)
      expect(font).toBeLessThanOrEqual(34)
    }
  })
})

describe('groupNameAt', () => {
  const wide = { x: 100, y: 200, width: 600, height: 300 }
  const anywhere = () => true

  it('is none at the name\'s own size: it is drawn as ever', () => {
    expect(groupNameAt(wide, { name: 'prod-web' }, 12, anywhere, measure)).toBeUndefined()
  })

  it('grows the name about the frame\'s top left while it fits above the cards', () => {
    const at = groupNameAt(wide, { name: 'prod-web' }, 16, anywhere, measure)!
    expect(at.font).toBe(16)
    expect(at.top).toBe(4)
    expect(at.box.x).toBeLessThanOrEqual(wide.x + 7)
    expect(at.box.width).toBeGreaterThanOrEqual((8 * 7 + 12) * (16 / 12))
    expect(at.box.y + at.box.height).toBeLessThanOrEqual(wide.y + GROUP_FRAME.top)
  })

  it('grows up past the frame\'s line where it is higher than the room above the cards, never onto them', () => {
    const at = groupNameAt(wide, { name: 'prod-web' }, 34, anywhere, measure)!
    expect(at.font).toBe(34)
    expect(at.top).toBeLessThan(0)
    expect(at.box.y).toBeLessThan(wide.y)
    expect(at.box.height).toBeGreaterThanOrEqual(34 * 1.25)
    expect(at.box.y + at.box.height).toBeLessThanOrEqual(wide.y + GROUP_FRAME.top)
  })

  it('grows what the frame is with its name: as tall as both, as wide as the longer', () => {
    const plain = groupNameAt(wide, { name: 'web' }, 24, anywhere, measure)!
    const typed = groupNameAt(wide, { name: 'web', type: 'Deployment Node: Azure' }, 24, anywhere, measure)!
    expect(typed.font).toBe(24)
    expect(typed.box.height).toBeGreaterThan(plain.box.height)
    expect(typed.box.width).toBeGreaterThanOrEqual((24 * 7 + 12) * 2)
    expect(typed.box.y + typed.box.height).toBeLessThanOrEqual(wide.y + GROUP_FRAME.top)
  })

  it('counts a cloud\'s icon, grown with the name', () => {
    const plain = groupNameAt(wide, { name: 'VPC' }, 24, anywhere, measure)!
    const icon = groupNameAt(wide, { name: 'VPC', icon: true }, 24, anywhere, measure)!
    expect(icon.box.width).toBeGreaterThanOrEqual(plain.box.width + 26 * 2)
    expect(icon.box.height).toBeGreaterThan(plain.box.height)
  })

  it('takes the largest step that is clear, where something stands above the frame', () => {
    // A card 12 px above the frame's line.
    const card = { x: wide.x, y: wide.y - 12 - 60, width: 200, height: 60 }
    const at = groupNameAt(wide, { name: 'prod-web' }, 34, (box) => clearOf(box, [card], []), measure)!
    expect(at.font).toBeLessThan(34)
    expect(at.font).toBeGreaterThan(12)
    expect(clearOf(at.box, [card], [])).toBe(true)
    expect(clearOf(groupNameAt(wide, { name: 'prod-web' }, at.font + 2, anywhere, measure)!.box, [card], [])).toBe(false)
  })

  it('takes a smaller step where the frame is too narrow for the name, and stays as it is where none fits', () => {
    const narrow = { ...wide, width: 160 }
    const at = groupNameAt(narrow, { name: 'prod-web' }, 34, anywhere, measure)!
    expect(at.font).toBeLessThan(34)
    expect(at.box.x + at.box.width).toBeLessThanOrEqual(narrow.x + narrow.width - 22)
    expect(groupNameAt({ ...wide, width: 80 }, { name: 'prod-web' }, 34, anywhere, measure)).toBeUndefined()
  })

  it('whatever it draws is clear of what is in its way, inside the frame\'s width and above its cards', () => {
    const boxArb = fc.record({ x: fc.integer({ min: 0, max: 800 }), y: fc.integer({ min: 0, max: 400 }), width: fc.integer({ min: 1, max: 300 }), height: fc.integer({ min: 0, max: 200 }) })
    fc.assert(
      fc.property(
        fc.record({ x: fc.integer({ min: 0, max: 400 }), y: fc.integer({ min: 100, max: 300 }), width: fc.integer({ min: 40, max: 700 }), height: fc.integer({ min: 60, max: 400 }) }),
        fc.string({ minLength: 1, maxLength: 30 }),
        fc.boolean(),
        fc.option(fc.string({ minLength: 1, maxLength: 40 }), { nil: undefined }),
        fc.integer({ min: 7, max: 17 }).map((half) => half * 2),
        fc.array(boxArb, { maxLength: 6 }),
        fc.array(fc.array(fc.record({ x: fc.integer({ min: 0, max: 1000 }), y: fc.integer({ min: 0, max: 600 }) }), { minLength: 2, maxLength: 4 }), { maxLength: 3 }),
        (frame, name, icon, type, font, boxes, routes) => {
          const at = groupNameAt(frame, { name, type, icon }, font, (box) => clearOf(box, boxes, routes), measure)
          if (!at) return
          expect(at.font).toBeLessThanOrEqual(font)
          expect(at.font).toBeGreaterThan(12)
          expect(clearOf(at.box, boxes, routes)).toBe(true)
          expect(at.box.x + at.box.width).toBeLessThanOrEqual(frame.x + frame.width - 22)
          expect(at.box.y + at.box.height).toBeLessThanOrEqual(frame.y + GROUP_FRAME.top)
        },
      ),
    )
  })
})

describe('clearOf', () => {
  const box: Box = { x: 0, y: 0, width: 100, height: 40 }

  it('is false where a box lies on it, or a line runs through it, and true beside them', () => {
    expect(clearOf(box, [{ x: 100, y: 0, width: 50, height: 40 }], [])).toBe(true)
    expect(clearOf(box, [{ x: 90, y: 0, width: 50, height: 40 }], [])).toBe(false)
    expect(clearOf(box, [], [[{ x: 50, y: -20 }, { x: 50, y: 80 }]])).toBe(false)
    expect(clearOf(box, [], [[{ x: 120, y: -20 }, { x: 120, y: 80 }, { x: 200, y: 80 }]])).toBe(true)
    // A frame's line, a box without a height, across it.
    expect(clearOf(box, [{ x: -50, y: 20, width: 300, height: 0 }], [])).toBe(false)
  })
})
