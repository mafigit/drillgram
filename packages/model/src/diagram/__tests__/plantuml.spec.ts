import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { DiagramFormatError, diagramFormats, diagramWriters, getDiagramFormat, getDiagramWriter, plantumlFormat, plantumlWrites } from '../../index'
import type { Diagram, DiagramElement, Relationship } from '../../index'

// PlantUML (issue #41), written only: a view drawn in a UML notation is written in that
// notation's dialect; the class diagram first.

/** The class diagram of J89, as the Mermaid tests have it. */
const SHOP: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'umlClass',
  elements: [
    { id: 'Party', kind: 'box', name: 'Party', uml: { metaclass: 'Class', isAbstract: true, attributes: [{ name: 'name', type: 'String', visibility: 'public' }] } },
    { id: 'Customer', kind: 'box', name: 'Customer', description: 'Buys things', uml: { metaclass: 'Class', attributes: [{ name: 'email', type: 'String', visibility: 'private' }] } },
    {
      id: 'Order',
      kind: 'box',
      name: 'Order',
      uml: {
        metaclass: 'Class',
        attributes: [{ name: 'id', type: 'UUID', visibility: 'private' }, { name: 'total', type: 'Money', visibility: 'public', multiplicity: '0..1' }],
        operations: [{ name: 'place', returnType: 'Boolean', visibility: 'public' }, { name: 'count', returnType: 'int', isStatic: true }],
      },
    },
    { id: 'Status', kind: 'box', name: 'Order Status', uml: { metaclass: 'Enumeration', literals: ['OPEN', 'PAID'] } },
    { id: 'Payable', kind: 'box', name: 'Payable', uml: { metaclass: 'Interface', stereotypes: ['remote'], operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'Money' }], isAbstract: true }] } },
  ],
  relationships: [
    { from: 'Customer', to: 'Party', uml: { metaclass: 'Generalization' } },
    { from: 'Customer', to: 'Order', label: 'places', uml: { metaclass: 'Association', source: { multiplicity: '1' }, target: { multiplicity: '1..*' } } },
    { from: 'Order', to: 'Status', uml: { metaclass: 'Association', source: { aggregation: 'composite' }, target: { navigable: true } } },
    { from: 'Order', to: 'Payable', uml: { metaclass: 'Realization' } },
    { from: 'Customer', to: 'Payable', label: 'pays with', technology: 'HTTPS', uml: { metaclass: 'Dependency' } },
  ],
}

const SHOP_TEXT = `@startuml
title Overview
hide circle
skinparam classAttributeIconSize 0
abstract class Party {
  +name: String
}
class Customer {
  -email: String
}
note bottom of Customer : Buys things
class Order {
  -id: UUID
  +total: Money [0..1]
  +place(): Boolean
  {static} count(): int
}
enum "Order Status" as Status <<enumeration>> {
  OPEN
  PAID
}
interface Payable <<interface>> <<remote>> {
  {abstract} pay(amount: Money)
}
Customer --|> Party
Customer "1" -- "1..*" Order : places
Order *--> Status
Order ..|> Payable
Customer ..> Payable : pays with [HTTPS]
@enduml
`

const write = (diagram: Diagram) => plantumlFormat.serialize(diagram)
const classes = (elements: DiagramElement[], relationships: Relationship[] = []): Diagram => ({ level: 'context', notation: 'umlClass', elements, relationships })

describe('the PlantUML format', () => {
  it('is a writer of the registry, and no format that reads', () => {
    expect(getDiagramWriter('plantuml')).toBe(plantumlFormat)
    expect(diagramWriters).toEqual(expect.arrayContaining([...diagramFormats, plantumlFormat]))
    expect(diagramFormats).not.toContain(plantumlFormat)
    expect(() => getDiagramFormat('plantuml')).toThrow('Unknown diagram format: plantuml')
    expect(() => getDiagramWriter('visio')).toThrow('Unknown diagram format: visio')
    expect(plantumlFormat).toMatchObject({ id: 'plantuml', name: 'PlantUML', fileExtension: 'puml' })
  })

  it('writes the views of a notation that has a writer, and says so', () => {
    expect(plantumlWrites('umlClass')).toBe(true)
    expect(plantumlWrites(undefined)).toBe(false)
  })

  it('refuses a view drawn in no UML notation, in words', () => {
    const plain: Diagram = { level: 'context', elements: [{ id: 'a', kind: 'box', name: 'A' }], relationships: [] }
    expect(() => write(plain)).toThrow(DiagramFormatError)
    expect(() => write(plain)).toThrow(/UML/)
  })
})

describe('a UML class diagram in PlantUML (issue #41)', () => {
  it('writes classes, interfaces and enumerations with their compartments, and the four kinds of relationship', () => {
    expect(write(SHOP)).toBe(SHOP_TEXT)
  })

  it('writes the multiplicity and the role at each end, the navigability, the diamonds', () => {
    const text = write(
      classes(
        [
          { id: 'Customer', kind: 'box', name: 'Customer', uml: { metaclass: 'Class' } },
          { id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } },
          { id: 'Line', kind: 'box', name: 'Line', uml: { metaclass: 'Class' } },
        ],
        [
          { from: 'Customer', to: 'Order', uml: { metaclass: 'Association', source: { multiplicity: '1', navigable: false }, target: { multiplicity: '1..*', role: 'orders', navigable: true } } },
          { from: 'Order', to: 'Line', uml: { metaclass: 'Association', source: { aggregation: 'shared', role: 'order' }, target: { role: 'lines' } } },
          { from: 'Line', to: 'Order', uml: { metaclass: 'Association', source: { navigable: true }, target: { aggregation: 'composite' } } },
        ],
      ),
    )
    expect(text).toContain('Customer "1" x--> "orders\\n1..*" Order\n')
    expect(text).toContain('Order "order" o-- "lines" Line\n')
    expect(text).toContain('Line <--* Order\n')
  })

  it('writes a data type with its keyword, an abstract one as abstract, a box that is no classifier as a plain class', () => {
    const text = write(
      classes([
        { id: 'Money', kind: 'box', name: 'Money', uml: { metaclass: 'DataType', attributes: [{ name: 'amount', type: 'Decimal', isReadOnly: true }] } },
        { id: 'Quantity', kind: 'box', name: 'Quantity', uml: { metaclass: 'DataType', isAbstract: true } },
        { id: 'Pay', kind: 'container', name: 'Payment Service', technology: 'Go' },
      ]),
    )
    expect(text).toContain('class Money <<dataType>> {\n  amount: Decimal {readOnly}\n}\n')
    expect(text).toContain('abstract class Quantity <<dataType>>\n')
    expect(text).toContain('class "Payment Service" as Pay\n')
  })

  it('writes the literals of an enumeration in a compartment of their own, over its attributes and operations', () => {
    const text = write(
      classes([{ id: 'Size', kind: 'box', name: 'Size', uml: { metaclass: 'Enumeration', literals: ['S', 'M'], attributes: [{ name: 'cm', type: 'int' }], operations: [{ name: 'next', returnType: 'Size' }] } }]),
    )
    expect(text).toContain('enum Size <<enumeration>> {\n  S\n  M\n  --\n  cm: int\n  --\n  next(): Size\n}\n')
  })

  it('leaves out the box the view is inside and what runs to it, as Mermaid does', () => {
    const text = write({
      ...classes([{ id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } }], [{ from: 'Order', to: 'Shop', label: 'in' }]),
      boundary: { id: 'Shop', kind: 'softwareSystem', name: 'Shop', members: ['Order'] },
    })
    expect(text).not.toContain('Shop')
  })

  it('makes any name, title and note fit on one line in quotes', () => {
    const text = write({
      ...classes([{ id: 'a', kind: 'box', name: 'The "best"\nclass', description: 'two\nlines', uml: { metaclass: 'Class' } }]),
      title: 'A\ntitle',
    })
    expect(text).toContain('title A title\n')
    expect(text).toContain(`class "The 'best' class" as a\n`)
    expect(text).toContain('note bottom of a : two\\nlines\n')
  })

  it('writes one declaration for each box and one line for each relationship, whatever they say', () => {
    const name = fc.string({ maxLength: 12 }).filter((s) => s.trim() !== '')
    const element = fc.record({
      name,
      metaclass: fc.constantFrom('Class', 'Interface', 'Enumeration', 'DataType', undefined),
      isAbstract: fc.boolean(),
      description: fc.option(fc.string({ maxLength: 20 }), { nil: undefined }),
    })
    fc.assert(
      fc.property(fc.array(element, { minLength: 1, maxLength: 6 }), fc.array(fc.tuple(fc.nat(), fc.nat(), fc.option(name, { nil: undefined })), { maxLength: 6 }), (made, lines) => {
        const elements: DiagramElement[] = made.map((m, i) => ({
          id: `e${i}`,
          kind: 'box',
          name: m.name,
          ...(m.description?.trim() && { description: m.description }),
          ...(m.metaclass && { uml: { metaclass: m.metaclass, ...(m.isAbstract && { isAbstract: true as const }) } }),
        }))
        const relationships: Relationship[] = lines.map(([a, b, label]) => ({
          from: `e${a % elements.length}`,
          to: `e${b % elements.length}`,
          ...(label !== undefined && { label }),
          uml: { metaclass: 'Association' as const, target: { multiplicity: '1..*', role: label ?? 'r' } },
        }))
        const text = write(classes(elements, relationships))
        const rows = text.trimEnd().split('\n')
        expect(rows[0]).toBe('@startuml')
        expect(rows.at(-1)).toBe('@enduml')
        const declarations = rows.filter((row) => /^(abstract class|class|interface|enum) /.test(row))
        expect(declarations).toHaveLength(elements.length)
        for (const row of declarations) expect(row.split('"').length % 2).toBe(1)
        expect(rows.filter((row) => /^e\d+ /.test(row))).toHaveLength(relationships.length)
        expect(declarations.filter((row) => row.endsWith(' {')).length).toBe(rows.filter((row) => row === '}').length)
      }),
    )
  })
})

describe('an OCL constraint in PlantUML (#42)', () => {
  const RULED: Diagram = {
    level: 'context',
    title: 'Rules',
    notation: 'umlClass',
    elements: [
      { id: 'Person', kind: 'box', name: 'Person', uml: { metaclass: 'Class' } },
      { id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } },
      { id: 'adult', kind: 'box', name: 'adult', shape: 'stickyNote', attachedTo: 'Person', uml: { metaclass: 'Constraint', specification: 'inv adult:\n  self.age >= 18' } },
      { id: 'many', kind: 'box', name: 'many', shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'inv many: self.memberEnd->exists(upper > 1)' } },
      { id: 'loose', kind: 'box', name: 'loose', shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'context Person inv: true' } },
    ],
    relationships: [{ from: 'Person', to: 'Order', label: 'places', uml: { metaclass: 'Association' }, constraints: ['many'] }],
  }

  it('writes a constraint as a note that says its OCL in braces, tied to the box it is stuck on, not as a class', () => {
    const text = write(RULED)
    expect(text).toContain('note "{inv adult: self.age >= 18}" as adult\nadult .. Person\n')
    expect(text).toContain('note "{context Person inv: true}" as loose\n')
    expect(text).not.toMatch(/class .*adult/)
  })

  it('writes a constraint on a relationship as a note on that link, right after it', () => {
    expect(write(RULED)).toContain('Person -- Order : places\nnote on link : {inv many: self.memberEnd->exists(upper > 1)}\n')
  })
})
