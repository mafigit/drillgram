import { describe, it, expect } from 'vitest'
import { DiagramFormatError, validateDiagram } from '../model'
import type { Diagram } from '../model'

function diagram(overrides: Partial<Diagram> = {}): Diagram {
  return {
    level: 'context',
    elements: [
      { id: 'customer', kind: 'person', name: 'Customer' },
      { id: 'shop', kind: 'softwareSystem', name: 'Online Shop' },
    ],
    relationships: [{ from: 'customer', to: 'shop', label: 'Places orders in' }],
    ...overrides,
  }
}

function errorOf(fn: () => void): unknown {
  try {
    fn()
  } catch (error) {
    return error
  }
  throw new Error('expected a throw')
}

describe('DiagramFormatError', () => {
  it('carries a name and an optional line', () => {
    const error = new DiagramFormatError('bad', 3)
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('DiagramFormatError')
    expect(error.message).toBe('bad')
    expect(error.line).toBe(3)
    expect(new DiagramFormatError('bad').line).toBeUndefined()
  })
})

describe('validateDiagram', () => {
  it('rejects a port on a box that stands in or on that port, however far out, and names it', () => {
    const port = (id: string, on: string, inside?: string) => ({ id, kind: 'box' as const, name: id, uml: { metaclass: 'Port' as const }, attachedTo: on, ...(inside !== undefined && { inside }) })
    const box = (id: string, inside?: string) => ({ id, kind: 'box' as const, name: id, ...(inside !== undefined && { inside }) })
    const checked = (...elements: Diagram['elements']) => () => validateDiagram({ level: 'context', elements, relationships: [] })
    expect(checked(port('door', 'shop'), box('shop', 'door'))).toThrow('Port door is stuck on an element that stands in or on it: shop')
    expect(checked(port('door', 'till', 'street'), box('street'), box('shop', 'door'), box('till', 'shop'))).toThrow('Port door is stuck on an element that stands in or on it: till')
    // Two ports on each other; one in the circle of others is refused for theirs.
    expect(checked(port('door', 'hatch'), port('hatch', 'door'))).toThrow('Port door is stuck on an element that stands in or on it: hatch')
    expect(checked(port('bell', 'door'), port('door', 'hatch'), port('hatch', 'door'))).toThrow('Port door is stuck on an element that stands in or on it: hatch')
    const part = { id: 'pin', kind: 'box' as const, name: 'pin', sysml: { metaclass: 'PortUsage' as const }, attachedTo: 'plug' }
    expect(checked(part, box('plug', 'pin'))).toThrow('Port pin is stuck on an element that stands in or on it: plug')
    // A box in a port, and a port on that box or on the port, are no circle.
    expect(checked(port('door', 'shop'), box('shop'), box('till', 'door'), port('slot', 'till'), port('bell', 'door'))).not.toThrow()
  })

  it('accepts a valid diagram', () => {
    expect(() => validateDiagram(diagram())).not.toThrow()
  })

  it('rejects a duplicate id', () => {
    const d = diagram({
      elements: [
        { id: 'shop', kind: 'person', name: 'Customer' },
        { id: 'shop', kind: 'softwareSystem', name: 'Online Shop' },
      ],
      relationships: [],
    })
    expect(errorOf(() => validateDiagram(d))).toBeInstanceOf(DiagramFormatError)
  })

  it.each(['', '1shop', 'online-shop', 'a b', 'shop"'])('rejects the invalid id %j', (id) => {
    const d = diagram({ elements: [{ id, kind: 'person', name: 'Customer' }], relationships: [] })
    expect(errorOf(() => validateDiagram(d))).toBeInstanceOf(DiagramFormatError)
  })

  it('accepts ids with underscores and digits', () => {
    const d = diagram({
      elements: [{ id: '_shop_2', kind: 'person', name: 'Customer' }],
      relationships: [],
    })
    expect(() => validateDiagram(d)).not.toThrow()
  })

  it('rejects a relationship from an unknown id', () => {
    const d = diagram({ relationships: [{ from: 'ghost', to: 'shop' }] })
    expect(errorOf(() => validateDiagram(d))).toBeInstanceOf(DiagramFormatError)
  })

  it('rejects a relationship to an unknown id', () => {
    const d = diagram({ relationships: [{ from: 'customer', to: 'ghost' }] })
    expect(errorOf(() => validateDiagram(d))).toBeInstanceOf(DiagramFormatError)
  })

  it.each(['person', 'softwareSystem'] as const)('rejects technology on a %s', (kind) => {
    const d = diagram({
      elements: [{ id: 'x', kind, name: 'X', technology: 'Java' }],
      relationships: [],
    })
    expect(errorOf(() => validateDiagram(d))).toBeInstanceOf(DiagramFormatError)
  })

  it.each(['container', 'component'] as const)('accepts technology on a %s', (kind) => {
    const d = diagram({
      level: 'container',
      elements: [{ id: 'x', kind, name: 'X', technology: 'Java' }],
      relationships: [],
    })
    expect(() => validateDiagram(d)).not.toThrow()
  })
})
