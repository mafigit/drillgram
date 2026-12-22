import { describe, expect, it } from 'vitest'
import { labelBoxesOf } from '../labelBoxes'

const labelSize = (text: string) => ({ width: 7 * text.length, height: 22 })

describe('labelBoxesOf', () => {
  it('is the box of each label where the engine put it, and of those to the frame around their middle', () => {
    const boxes = labelBoxesOf({
      lines: [{ id: 'ab', label: 'reads' }, { id: 'bc', label: 'writes' }, { id: 'cd' }],
      routes: new Map([['ab', { labelAt: { x: 10, y: 20 } }], ['bc', {}], ['cd', { labelAt: { x: 1, y: 1 } }]]),
      frameLines: [{ label: 'uses', labelX: 100, labelY: 50 }, { labelX: 0, labelY: 0 }],
      labelSize,
    })
    expect(boxes).toEqual([{ x: 10, y: 20, width: 35, height: 22 }, { x: 86, y: 39, width: 28, height: 22 }])
  })

  it('takes the lifelines of a sequence, which reach below its cards, and its frame', () => {
    const boxes = labelBoxesOf({ sequence: { messages: [], lifelines: [{ id: 'a', x: 5, top: 10, bottom: 90 }], boundary: { x: 0, y: 0, width: 50, height: 100 } }, lines: [], routes: new Map(), frameLines: [], labelSize })
    expect(boxes).toEqual([{ x: 5, y: 10, width: 1, height: 80 }, { x: 0, y: 0, width: 50, height: 100 }])
  })
})
