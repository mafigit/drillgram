import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { plantumlFormat, plantumlWrites } from '../../index'
import type { Diagram, DiagramElement, Relationship } from '../../index'

// A UML use case diagram in PlantUML (UML 3/15), written only: the actors outside the subject,
// the use cases in its frame, the relationships with their keywords.

/** The use cases of an online shop, inside the shop's frame (the box the view is inside). */
const SHOP: Diagram = {
  level: 'container',
  title: 'Container View: Online Shop',
  notation: 'umlUseCase',
  elements: [
    { id: 'Customer', kind: 'person', name: 'Customer', uml: { metaclass: 'Actor' } },
    { id: 'Member', kind: 'person', name: 'Member', description: 'Signed in', uml: { metaclass: 'Actor' } },
    { id: 'Placeorder', kind: 'box', shape: 'circle', name: 'Place order', uml: { metaclass: 'UseCase' } },
    { id: 'Pay', kind: 'box', shape: 'circle', name: 'Pay', uml: { metaclass: 'UseCase' } },
    { id: 'Voucher', kind: 'box', shape: 'circle', name: 'Apply voucher', uml: { metaclass: 'UseCase' } },
    { id: 'Bank', kind: 'softwareSystem', name: 'Bank', external: true },
  ],
  relationships: [
    { from: 'Customer', to: 'Placeorder', uml: { metaclass: 'Association' } },
    { from: 'Member', to: 'Customer', uml: { metaclass: 'Generalization' } },
    { from: 'Placeorder', to: 'Pay', uml: { metaclass: 'Include' } },
    { from: 'Voucher', to: 'Pay', label: 'when given', uml: { metaclass: 'Extend', extensionPoint: 'Discount' } },
    { from: 'Pay', to: 'Bank', uml: { metaclass: 'Association', source: { multiplicity: '*' }, target: { multiplicity: '1' } } },
    { from: 'Customer', to: 'Shop', label: 'buys in' },
  ],
  boundary: { id: 'Shop', kind: 'softwareSystem', name: 'Online Shop', members: ['Placeorder', 'Pay', 'Voucher'] },
}

const SHOP_TEXT = `@startuml
title Container View: Online Shop
left to right direction
actor Customer
actor Member
rectangle Bank
rectangle "Online Shop" as Shop {
  usecase "Place order" as Placeorder
  usecase Pay
  usecase "Apply voucher" as Voucher
}
note bottom of Member : Signed in
Customer -- Placeorder
Member --|> Customer
Placeorder ..> Pay : <<include>>
Voucher ..> Pay : <<extend>> (Discount) when given
Pay "*" -- "1" Bank
Customer --> Shop : buys in
@enduml
`

const write = (diagram: Diagram) => plantumlFormat.serialize(diagram)
const useCases = (elements: DiagramElement[], relationships: Relationship[] = []): Diagram => ({ level: 'context', notation: 'umlUseCase', elements, relationships })

describe('a UML use case diagram in PlantUML (UML 3/15)', () => {
  it('is written for a view drawn as a use case diagram', () => {
    expect(plantumlWrites('umlUseCase')).toBe(true)
  })

  it('writes the actors, the subject with its use cases, and each relationship with its keyword', () => {
    expect(write(SHOP)).toBe(SHOP_TEXT)
  })

  it('writes a C4 person as an actor, a use case outside any subject on its own, and any other box as a rectangle', () => {
    const text = write(
      useCases(
        [
          { id: 'Clerk', kind: 'person', name: 'Clerk' },
          { id: 'Admin', kind: 'box', name: 'Admin', uml: { metaclass: 'Actor' } },
          { id: 'Login', kind: 'box', shape: 'circle', name: 'Log in', uml: { metaclass: 'UseCase' } },
          { id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } },
        ],
        [{ from: 'Admin', to: 'Clerk', uml: { metaclass: 'Generalization' } }],
      ),
    )
    expect(text).toContain('\nactor Clerk\nactor Admin\nusecase "Log in" as Login\nrectangle Order\n')
    expect(text).toContain('\nAdmin --|> Clerk\n')
    expect(text).not.toContain('rectangle "')
  })

  it('writes an include and an extend in a class diagram too, with their keywords', () => {
    const text = plantumlFormat.serialize({
      ...useCases([
        { id: 'A', kind: 'box', name: 'A', uml: { metaclass: 'UseCase' } },
        { id: 'B', kind: 'box', name: 'B', uml: { metaclass: 'UseCase' } },
      ], [{ from: 'A', to: 'B', uml: { metaclass: 'Include' } }, { from: 'B', to: 'A', uml: { metaclass: 'Extend' } }]),
      notation: 'umlClass',
    })
    expect(text).toContain('\nA ..> B : <<include>>\n')
    expect(text).toContain('\nB ..> A : <<extend>>\n')
  })

  it('writes one declaration for each box and one line for each relationship, whatever they say', () => {
    const name = fc.string({ maxLength: 12 }).filter((s) => s.trim() !== '')
    const element = fc.record({ name, metaclass: fc.constantFrom('Actor', 'UseCase', undefined), inside: fc.boolean(), description: fc.option(fc.string({ maxLength: 20 }), { nil: undefined }) })
    const relationship = fc.tuple(fc.nat(), fc.nat(), fc.constantFrom('Association', 'Generalization', 'Include', 'Extend') , fc.option(name, { nil: undefined }))
    fc.assert(
      fc.property(fc.array(element, { minLength: 1, maxLength: 6 }), fc.array(relationship, { maxLength: 6 }), (made, lines) => {
        const elements: DiagramElement[] = made.map((m, i) => ({
          id: `e${i}`,
          kind: 'box',
          name: m.name,
          ...(m.description?.trim() && { description: m.description }),
          ...(m.metaclass && { uml: { metaclass: m.metaclass } }),
        }))
        const members = elements.filter((_, i) => made[i]!.inside).map((e) => e.id)
        const relationships: Relationship[] = lines.map(([a, b, metaclass, label]) => ({
          from: `e${a % elements.length}`,
          to: `e${b % elements.length}`,
          ...(label !== undefined && { label }),
          uml: { metaclass, ...(metaclass === 'Extend' && label !== undefined && { extensionPoint: label.trim() || 'x' }) },
        }))
        const text = write({ ...useCases(elements, relationships), ...(members.length > 0 && { boundary: { id: 'S', kind: 'softwareSystem', name: 'The "subject"', members } }) })
        const rows = text.trimEnd().split('\n')
        expect(rows[0]).toBe('@startuml')
        expect(rows.at(-1)).toBe('@enduml')
        const declarations = rows.filter((row) => /^\s*(actor|usecase|rectangle) /.test(row))
        expect(declarations).toHaveLength(elements.length + (members.length > 0 ? 1 : 0))
        for (const row of declarations) expect(row.split('"').length % 2).toBe(1)
        expect(rows.filter((row) => /^e\d+ /.test(row))).toHaveLength(relationships.length)
        // The subject's block is opened by its declaration and closed once: a label that ends in "{" opens none.
        expect(declarations.filter((row) => row.endsWith(' {')).length).toBe(rows.filter((row) => row === '}').length)
      }),
    )
  })
})
