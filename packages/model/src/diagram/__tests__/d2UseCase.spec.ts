import { describe, expect, it } from 'vitest'
import { d2Format } from '../d2'
import type { Diagram } from '../model'

// D2 draws an include and an extend (UML 3/15) as UML does: dashed, an open arrow at the target,
// their keyword as their label (as the canvas says it, issue #42),
// and says what they are in their block's comment, so they are read back as what they were.

const USE_CASES: Diagram = {
  level: 'context',
  notation: 'umlUseCase',
  elements: [
    { id: 'Customer', kind: 'person', name: 'Customer', uml: { metaclass: 'Actor' } },
    { id: 'Placeorder', kind: 'box', shape: 'circle', name: 'Place order', uml: { metaclass: 'UseCase' } },
    { id: 'Pay', kind: 'box', shape: 'circle', name: 'Pay', uml: { metaclass: 'UseCase' } },
    { id: 'Voucher', kind: 'box', shape: 'circle', name: 'Apply voucher', uml: { metaclass: 'UseCase' } },
  ],
  relationships: [
    { from: 'Placeorder', to: 'Pay', uml: { metaclass: 'Include' } },
    { from: 'Voucher', to: 'Pay', uml: { metaclass: 'Extend', extensionPoint: 'Discount' } },
  ],
}

describe('a use case diagram in D2 (UML 3/15)', () => {
  it('draws an actor that is a person as a person, not as a class', () => {
    const text = d2Format.serialize(USE_CASES)
    expect(text).toMatch(/"Customer": "[^"]*" \{\n {2}shape: c4-person\n/)
    expect(text).not.toContain('shape: class')
  })

  it('writes an include and an extend dashed, with an open arrow at the target and their keyword, and reads them back', () => {
    const text = d2Format.serialize(USE_CASES)
    expect(text).toContain('"Placeorder" -> "Pay": "«include»" {\n  # UML Include\n  target-arrowhead: {shape: arrow}\n  style.stroke-dash: 5\n}\n')
    expect(text).toContain('"Voucher" -> "Pay": "«extend» (Discount)" {\n  # UML Extend, extension point Discount\n  target-arrowhead: {shape: arrow}\n  style.stroke-dash: 5\n}\n')
    expect(d2Format.parse(text).relationships.map((r) => r.uml)).toEqual([{ metaclass: 'Include' }, { metaclass: 'Extend', extensionPoint: 'Discount' }])
  })
})
