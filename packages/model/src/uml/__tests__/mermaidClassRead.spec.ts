import { describe, expect, it } from 'vitest'
import { mermaidClassFormat, readMermaidClass } from '../mermaidClass'
import { validateDiagram } from '../../diagram/model'

// A Mermaid class diagram comes in true to what it says (as a drawing does, J180): a namespace a
// frame round its classes, a note on its own a sticky note, a class's fill as its style or class
// gives it; what has no place in Drillgram is said, counted.

const SHOP = [
  'classDiagram',
  '  direction LR',
  '  namespace Ordering {',
  '    class Order',
  '    class Line',
  '  }',
  '  namespace Paying {',
  '    class Payment:::money',
  '  }',
  '  class Customer',
  '  Customer --> Order',
  '  Order *-- Line',
  '  Order ..> Payment',
  '  note "Prices include VAT"',
  '  note for Customer "Signed in"',
  '  classDef money fill:#bbf7d0,stroke:#15803d',
  '  style Customer fill:#fde68a',
  '  cssClass "Line" money',
  '  click Order href "https://example.org/order"',
  '  link Customer "https://example.org/customer"',
  '  callback Payment "pay"',
].join('\n')

describe('a Mermaid class diagram read as it is written', () => {
  const read = readMermaidClass(SHOP)
  const box = (name: string) => read.diagram.elements.find((e) => e.name === name)

  it('makes a frame of each namespace round its classes', () => {
    validateDiagram(read.diagram)
    expect(read.diagram.frames?.map((frame) => [frame.name, frame.members.map((id) => read.diagram.elements.find((e) => e.id === id)?.name)])).toEqual([
      ['Ordering', ['Order', 'Line']],
      ['Paying', ['Payment']],
    ])
  })

  it('fills a class as its style, its class or cssClass says', () => {
    expect([box('Customer')?.fill, box('Payment')?.fill, box('Line')?.fill, box('Order')?.fill]).toEqual(['yellow', 'green', 'green', undefined])
  })

  it('makes a note on its own a sticky note, and keeps a note for a class as its description', () => {
    expect(box('Prices include VAT')).toMatchObject({ kind: 'box', shape: 'stickyNote' })
    expect(box('Customer')?.description).toBe('Signed in')
  })

  it('says, counted, what it leaves out', () => {
    expect(read.left).toEqual(['the direction "LR"', '1 style of outlines or text', '3 click actions and links'])
  })

  it('reads as the format reads, the format giving only the diagram', () => {
    expect(mermaidClassFormat.parse(SHOP)).toEqual(read.diagram)
  })

  it('leaves nothing to say for what the export writes', () => {
    const written = mermaidClassFormat.serialize({
      level: 'context',
      notation: 'umlClass',
      elements: [
        { id: 'A', kind: 'box', name: 'A', description: 'Said', uml: { metaclass: 'Class' } },
        { id: 'B', kind: 'box', name: 'B', uml: { metaclass: 'Interface' } },
      ],
      relationships: [{ from: 'A', to: 'B', uml: { metaclass: 'Realization' } }],
    })
    expect(readMermaidClass(written).left).toEqual([])
  })
})
