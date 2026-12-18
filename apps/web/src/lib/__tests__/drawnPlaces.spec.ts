import { describe, expect, it } from 'vitest'
import type { Diagram } from '@drillgram/model'
import { drawnPlaces, placesInside } from '../drawnPlaces'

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

describe('placesInside', () => {
  // XMI's places of what stands in a package (J114): as the file has them, each package's from the start of the view inside it.
  const elements: Diagram['elements'] = [
    { id: 'beds', kind: 'box', name: 'Beds' },
    { id: 'rose', kind: 'box', name: 'Rose', inside: 'beds' },
    { id: 'tulip', kind: 'box', name: 'Tulip', inside: 'beds' },
    { id: 'weed', kind: 'box', name: 'Weed', inside: 'beds' },
    { id: 'sheds', kind: 'box', name: 'Sheds' },
    { id: 'rake', kind: 'box', name: 'Rake', inside: 'sheds' },
  ]

  it('gives each box inside another its place from the start of the view inside that box, keeping its size', () => {
    const file = { rose: { x: 100, y: 100, width: 110, height: 70 }, tulip: { x: 400, y: 160, width: 110, height: 70 }, rake: { x: -50, y: 900 } }
    expect(placesInside(elements, file)).toEqual({ rose: { x: 40, y: 40, width: 110, height: 70 }, tulip: { x: 340, y: 100, width: 110, height: 70 }, rake: { x: 40, y: 40 } })
  })

  it('gives no place to a box on the diagram, nor to one the file does not place', () => {
    expect(placesInside(elements, { beds: { x: 10, y: 10 }, gone: { x: 5, y: 5 } })).toEqual({})
  })
})
