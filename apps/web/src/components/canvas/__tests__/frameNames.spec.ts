import { describe, expect, it } from 'vitest'
import { FRAME, GROUP_FRAME } from '@drillgram/model'
import { boundaryNameBox, groupNameBox, namesInTheWay } from '../frameNames'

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

describe('namesInTheWay', () => {
  it('leaves out a name that a card or a name before it touches: the layout engine takes no such cards', () => {
    const name = { x: 0, y: 0, width: 100, height: 30 }
    const card = { x: 0, y: 40, width: 100, height: 50 }
    expect(namesInTheWay([name], [card])).toEqual([name])
    expect(namesInTheWay([name], [{ ...card, y: 30 }])).toEqual([])
    expect(namesInTheWay([name, { ...name, x: 50 }], [])).toEqual([name])
  })
})
