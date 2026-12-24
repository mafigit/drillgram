import { describe, expect, it } from 'vitest'
import { graphSvg } from '../graphSvg'
import type { GraphPicture } from '../graphSvg'

// The model as a force-directed graph (J98), as a picture of its own: the nodes where the
// simulation put them, the connections with arrows and labels, the parts linked to their box.

const measure = (text: string) => text.length * 7

function parse(svg: string): Document {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
  return doc
}

const PICTURE: GraphPicture = {
  title: 'My workspace: model graph',
  nodes: [
    { id: 'shop', x: 0, y: 0, name: 'Online Shop', type: 'Software system', kind: 'softwareSystem', external: false },
    { id: 'api', x: 200, y: 100, name: 'API & <more>', type: 'Container: Go', kind: 'container', external: false },
    { id: 'pay', x: -200, y: 100, name: 'Payments', type: 'External system', kind: 'softwareSystem', external: true },
  ],
  edges: [
    { type: 'connection', from: 'api', to: 'pay', label: 'Charges through [HTTPS]' },
    { type: 'partOf', from: 'api', to: 'shop' },
  ],
}

describe('graphSvg', () => {
  it('draws every node with its name and type, the connections with their labels, and a key', () => {
    const doc = parse(graphSvg(PICTURE, { measure }))
    const texts = [...doc.getElementsByTagName('text')].map((t) => t.textContent)
    expect(texts).toEqual(expect.arrayContaining(['My workspace: model graph', 'Online Shop', 'API & <more>', 'Container: Go', 'Charges through [HTTPS]', 'Connection', 'Part of']))
    expect(doc.querySelectorAll('[data-edge="connection"]')).toHaveLength(1)
    expect(doc.querySelectorAll('[data-edge="partOf"]')).toHaveLength(1)
    expect(doc.querySelectorAll('[data-node]')).toHaveLength(3)
    // Its letters as wide as they were measured, not fitted to whole pixels.
    expect(doc.documentElement.getAttribute('text-rendering')).toBe('geometricPrecision')
    const width = Number(doc.documentElement.getAttribute('width'))
    expect(Number.isInteger(width) && width > 400).toBe(true)
  })

  it('draws an empty model as its title', () => {
    const doc = parse(graphSvg({ title: 'Empty', nodes: [], edges: [] }, { measure }))
    expect([...doc.getElementsByTagName('text')].map((t) => t.textContent)).toEqual(['Empty'])
  })
})
