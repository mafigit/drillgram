import { describe, expect, it } from 'vitest'
import { FRAME, GROUP_FRAME } from '@drillgram/model'
import { boundaryNameAt, boundaryNameBox, farBoundaryFont, groupNameBox, namesInTheWay } from '../frameNames'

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

describe('boundaryNameBox', () => {
  it('is the chip, the name and its kind at the top left of the frame, above its cards', () => {
    const box = boundaryNameBox({ x: 0, y: 0, width: 600, height: 300 }, { name: 'Online Shop', kind: 'Software System' }, measure)
    expect(box).toMatchObject({ x: 0, y: 0 })
    expect(box.width).toBeGreaterThanOrEqual(20 + 24 + 8 + 11 * 7 + 8 + 17 * 7 + 20)
    expect(box.height).toBeGreaterThanOrEqual(40)
    expect(box.height).toBeLessThan(FRAME.top)
  })

  it('is never wider than the frame', () => {
    const box = boundaryNameBox({ x: 0, y: 0, width: 200, height: 300 }, { name: 'A name longer than the frame is wide', kind: 'Container' }, measure)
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
  const name = { name: 'Web Shop', kind: 'Software System' }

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
