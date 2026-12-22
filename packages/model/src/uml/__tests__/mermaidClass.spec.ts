import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { DiagramFormatError, isClassDiagram, mermaidClassFormat, tidyUmlConnection, tidyUmlElement } from '../../index'
import type { Diagram, DiagramElement, Relationship } from '../../index'

/** The class diagram of J89: an abstract party, a customer that is one, and the orders a customer places. */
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

const SHOP_TEXT = `---
title: Overview
---
classDiagram
  class Party {
    <<abstract>>
    +name : String
  }
  class Customer {
    -email : String
  }
  note for Customer "Buys things"
  class Order {
    -id : UUID
    +total : Money[0..1]
    +place() Boolean
    count() int$
  }
  class Status["Order Status"] {
    <<enumeration>>
    OPEN
    PAID
  }
  class Payable {
    <<interface>>
    <<remote>>
    pay(amount : Money)*
  }
  Customer --|> Party
  Customer "1" -- "1..*" Order : places
  Order *--> Status
  Order ..|> Payable
  Customer ..> Payable : pays with [HTTPS]
`

describe('Mermaid class diagrams', () => {
  it('writes a class diagram: classes with their compartments, the relationships with their ends', () => {
    expect(mermaidClassFormat.serialize(structuredClone(SHOP))).toBe(SHOP_TEXT)
  })

  it('reads it back as it was', () => {
    expect(mermaidClassFormat.parse(SHOP_TEXT)).toEqual(SHOP)
  })

  it('knows one by its first line, after a front matter, and nothing else', () => {
    expect(isClassDiagram(SHOP_TEXT)).toBe(true)
    expect(isClassDiagram('%% a comment\nclassDiagram-v2\n  A <|-- B')).toBe(true)
    expect(isClassDiagram('```mermaid\nclassDiagram\n```')).toBe(true)
    expect(isClassDiagram('flowchart LR\n  A --> B')).toBe(false)
    expect(isClassDiagram('C4Context\n  Person(a, "A")')).toBe(false)
  })

  it('reads what Mermaid\'s own pages write: the general class on the left, members outside the class, labels and notes', () => {
    const diagram = mermaidClassFormat.parse(`classDiagram
    direction RL
    note "From Duck till Zebra"
    Animal <|-- Duck
    note for Duck "can fly\\ncan swim"
    Animal <|-- Zebra
    Animal : +int age
    Animal : +isMammal() bool
    Animal : +mate()
    <<interface>> Swimmer
    class Duck{
        +String beakColor
        +swim()
    }
    class Zebra{
        +bool is_wild
        +run()$
    }
    Zebra ..> Animal
    Duck "1" o-- "many" Egg : lays
    Zebra <.. Herd
    classA --* classB
    namespace Shapes {
      class Square~Shape~
    }
    style Duck fill:#f9f
`)
    expect(diagram.notation).toBe('umlClass')
    expect(diagram.elements.map((element) => [element.id, element.name])).toEqual([
      ['Animal', 'Animal'], ['Duck', 'Duck'], ['Zebra', 'Zebra'], ['Swimmer', 'Swimmer'], ['Egg', 'Egg'], ['Herd', 'Herd'], ['classA', 'classA'], ['classB', 'classB'], ['Square', 'Square<Shape>'],
      // The note on its own: a sticky note, as Mermaid draws it.
      ['note1', 'From Duck till Zebra'],
    ])
    const element = (id: string) => diagram.elements.find((e) => e.id === id)!
    expect(element('Animal').uml).toEqual({
      metaclass: 'Class',
      attributes: [{ name: 'age', type: 'int', visibility: 'public' }],
      operations: [{ name: 'isMammal', returnType: 'bool', visibility: 'public' }, { name: 'mate', visibility: 'public' }],
    })
    expect(element('Duck').description).toBe('can fly\ncan swim')
    // Its fill, the nearest of ours; the namespace a frame round its class.
    expect(element('Duck').fill).toBe('pink')
    expect(element('note1').shape).toBe('stickyNote')
    expect(diagram.frames).toEqual([{ id: 'namespace1', name: 'Shapes', members: ['Square'] }])
    expect(element('Zebra').uml?.operations).toEqual([{ name: 'run', visibility: 'public', isStatic: true }])
    expect(element('Swimmer').uml?.metaclass).toBe('Interface')
    expect(diagram.relationships).toEqual([
      { from: 'Duck', to: 'Animal', uml: { metaclass: 'Generalization' } },
      { from: 'Zebra', to: 'Animal', uml: { metaclass: 'Generalization' } },
      { from: 'Zebra', to: 'Animal', uml: { metaclass: 'Dependency' } },
      { from: 'Duck', to: 'Egg', label: 'lays', uml: { metaclass: 'Association', source: { multiplicity: '1', aggregation: 'shared' }, target: { multiplicity: 'many' } } },
      // What depends on the other is on the right when the arrow points left.
      { from: 'Herd', to: 'Zebra', uml: { metaclass: 'Dependency' } },
      { from: 'classA', to: 'classB', uml: { metaclass: 'Association', target: { aggregation: 'composite' } } },
    ])
  })

  it('writes a box that is no UML element as a class, and a relationship that is none with its arrow', () => {
    const text = mermaidClassFormat.serialize({
      level: 'context',
      elements: [{ id: 'Shop', kind: 'softwareSystem', name: 'Shop' }, { id: 'Mail', kind: 'container', name: 'Mail "Out"', technology: 'SMTP' }],
      relationships: [{ from: 'Shop', to: 'Mail', label: 'Sends\nmail' }],
    })
    expect(text).toBe('classDiagram\n  class Shop\n  class Mail["Mail \'Out\'"]\n  Shop --> Mail : Sends mail\n')
  })

  it('leaves out the frame of the box the view is inside, and what runs to it', () => {
    const text = mermaidClassFormat.serialize({
      level: 'component',
      elements: [{ id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } }],
      relationships: [{ from: 'Order', to: 'domain' }],
      boundary: { id: 'domain', kind: 'container', name: 'Domain', members: ['Order'] },
    })
    expect(text).toBe('classDiagram\n  class Order\n')
  })

  it('refuses what is not a class diagram, with the line', () => {
    expect(() => mermaidClassFormat.parse('')).toThrow(DiagramFormatError)
    expect(() => mermaidClassFormat.parse('flowchart LR')).toThrow(DiagramFormatError)
    try {
      mermaidClassFormat.parse('classDiagram\n  A <|-- B\n  bar ?? foo')
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(DiagramFormatError)
      expect((error as DiagramFormatError).line).toBe(3)
    }
    expect(() => mermaidClassFormat.parse('classDiagram\n  class A {\n  +x')).toThrow(/not closed/)
    expect(() => mermaidClassFormat.serialize({ ...SHOP, relationships: [{ from: 'Order', to: 'Ghost' }] })).toThrow(DiagramFormatError)
  })

  // What Mermaid can hold, generated: parsed back from what is written, it is the same diagram.
  const word = fc.stringMatching(/^[A-Za-z][A-Za-z0-9_]{0,6}$/)
  const type = fc.oneof(word, fc.tuple(word, word).map(([a, b]) => `${a}<${b}>`))
  const visibility = fc.constantFrom('public', 'private', 'protected', 'package' as const)
  const flag = fc.option(fc.constant(true as const), { nil: undefined })
  const multiplicity = fc.constantFrom('1', '*', '0..1', '1..*', '2..5')
  // A feature's name can be any text but a brace, which ends a class in Mermaid: one that would not
  // read back plain is written in double quotes.
  const name = fc.oneof(
    word,
    fc
      .string({ minLength: 1, maxLength: 10, unit: fc.constantFrom('a', 'Z', '_', '1', ' ', '(', ')', '[', ']', ':', '=', ',', '"', '\\', '+', '-', '#', '$', '*', 'ä') })
      .map((text) => text.trim())
      .filter((text) => text !== ''),
  )
  const attribute = fc.record({ name, type, visibility, multiplicity, defaultValue: word, isStatic: flag, isDerived: flag }, { requiredKeys: ['name', 'type'] })
  const operation = fc.record(
    { name, parameters: fc.array(fc.record({ name: fc.oneof(name, fc.constantFrom('in', 'out', 'inout')), type, direction: fc.constantFrom('in', 'out', 'inout' as const), multiplicity, defaultValue: word }, { requiredKeys: ['name'] }), { maxLength: 2 }), returnType: type, visibility, isStatic: flag, isAbstract: flag },
    { requiredKeys: ['name'] },
  )
  const uml = fc
    .record({
      metaclass: fc.constantFrom('Class', 'Interface', 'Enumeration', 'DataType' as const),
      isAbstract: flag,
      stereotypes: fc.array(fc.constantFrom('entity', 'remote', 'service'), { maxLength: 2 }),
      attributes: fc.array(attribute, { maxLength: 3 }),
      operations: fc.array(operation, { maxLength: 3 }),
      literals: fc.array(word.map((w) => w.toUpperCase()), { maxLength: 3 }),
    })
    .map((value) => tidyUmlElement({ ...value, literals: value.metaclass === 'Enumeration' ? value.literals : [] })!)
  const end = fc
    .record({ multiplicity, mark: fc.constantFrom('none', 'navigable', 'shared', 'composite') }, { requiredKeys: ['mark'] })
    .map(({ multiplicity, mark }) => ({
      ...(multiplicity !== undefined && { multiplicity }),
      ...(mark === 'navigable' && { navigable: true }),
      ...(mark === 'shared' || mark === 'composite' ? { aggregation: mark } : {}),
    }))
  const connection = fc
    .record({ metaclass: fc.constantFrom('Association', 'Generalization', 'Realization', 'Dependency' as const), source: end, target: end })
    .map((value) => {
      const association = value.metaclass === 'Association'
      // Only an association has marks at its ends; the others say their own.
      const plain = (e: Record<string, unknown>) => (association ? e : e.multiplicity !== undefined ? { multiplicity: e.multiplicity } : {})
      return tidyUmlConnection({ ...value, source: plain(value.source), target: plain(value.target) })!
    })
  const diagram = fc
    .uniqueArray(word, { minLength: 1, maxLength: 5, comparator: (a, b) => a.toLowerCase() === b.toLowerCase() })
    .chain((ids) =>
      fc.record({
        elements: fc.tuple(...ids.map((id) => fc.record({ name: fc.oneof(fc.constant(id), word), uml, description: fc.option(fc.constantFrom('A box', 'Two\nlines'), { nil: undefined }) }).map(
          ({ name, uml, description }): DiagramElement => ({ id, kind: 'box', name, ...(description !== undefined && { description }), uml }),
        ))),
        relationships: fc.array(
          fc.record({ from: fc.constantFrom(...ids), to: fc.constantFrom(...ids), label: fc.option(fc.constantFrom('places', 'is paid by'), { nil: undefined }), technology: fc.option(fc.constantFrom('HTTPS', 'SQL'), { nil: undefined }), uml: connection }).map(
            ({ label, technology, ...rest }): Relationship => ({ ...rest, ...(label !== undefined && { label }), ...(technology !== undefined && { technology }) }),
          ),
          { maxLength: 6 },
        ),
      }),
    )
    .map(({ elements, relationships }): Diagram => ({ level: 'context', elements, relationships, notation: 'umlClass' }))

  it('reads back what it writes (property)', () => {
    fc.assert(
      fc.property(diagram, (d) => {
        const text = mermaidClassFormat.serialize(structuredClone(d))
        expect(mermaidClassFormat.parse(text)).toEqual(d)
        expect(mermaidClassFormat.serialize(mermaidClassFormat.parse(text))).toBe(text)
      }),
    )
  })
})
