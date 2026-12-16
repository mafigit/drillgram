import { describe, expect, it } from 'vitest'
import type { Diagram } from '@drillgram/model'
import { drawnPlaces } from '../drawnPlaces'

describe('drawnPlaces', () => {
  const diagram: Diagram = {
    level: 'context',
    elements: [
      { id: 'frame', kind: 'box', name: 'Checkout' },
      { id: 'cart', kind: 'box', name: 'Cart', inside: 'frame' },
      { id: 'pay', kind: 'box', name: 'Pay', inside: 'frame' },
      { id: 'bank', kind: 'box', name: 'Bank' },
    ],
    relationships: [],
    layout: {
      boxes: {
        frame: { x: 1000, y: 500, width: 800, height: 400 },
        cart: { x: 1100, y: 600, width: 160, height: 80 },
        pay: { x: 1400, y: 700, width: 160, height: 80 },
        bank: { x: 2000, y: 500, width: 160, height: 80 },
      },
      lines: [],
    },
  }

  it('gives the boxes on the open diagram where the file draws them', () => {
    expect(drawnPlaces(diagram).given).toEqual({ frame: { x: 1000, y: 500, width: 800, height: 400 }, bank: { x: 2000, y: 500, width: 160, height: 80 } })
  })

  it('gives what stands inside a box as it stands there, from the start of the view inside it', () => {
    expect(drawnPlaces(diagram).inside).toEqual({ cart: { x: 40, y: 40, width: 160, height: 80 }, pay: { x: 340, y: 140, width: 160, height: 80 } })
  })

  it('gives nothing for a file without a layout', () => {
    expect(drawnPlaces({ ...diagram, layout: undefined })).toEqual({ given: {}, inside: {} })
  })
})
