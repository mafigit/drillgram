import { describe, expect, it } from 'vitest'
import type { UmlConnection, UmlElement } from '@drillgram/model'
import { SHAPE_LIBRARIES } from '../kinds'
import { emptyUmlForm, endsFormOf, relationshipKindOf, umlFormOf, umlKeywords, umlOfForm, umlOfKind } from '../umlForm'
import { endMark, umlEnds } from '../umlEnds'

const ORDER: UmlElement = {
  metaclass: 'Class',
  isAbstract: true,
  stereotypes: ['entity'],
  attributes: [{ name: 'id', type: 'UUID', visibility: 'private', isStatic: true }],
  operations: [{ name: 'place', returnType: 'Boolean', visibility: 'public', isAbstract: true }],
}

describe('the UML rows of a box\'s form (J89)', () => {
  it('shows each feature as UML writes it, and reads it back as it was', () => {
    const form = umlFormOf(ORDER)
    expect(form).toEqual({
      metaclass: 'Class',
      kind: '',
      isAbstract: true,
      stereotypes: 'entity',
      attributes: ['{static} -id: UUID'],
      operations: ['{abstract} +place(): Boolean'],
      literals: [],
      // An object's class and slots (J110): none for a class.
      classifier: '',
      slots: [],
    })
    expect(umlOfForm(form, ORDER)).toEqual({ ...ORDER, literals: [] })
  })

  it('keeps a feature whose row was not changed as it was, even one its text does not say', () => {
    const odd: UmlElement = { metaclass: 'Class', attributes: [{ name: 'two words', type: 'T' }] }
    expect(umlOfForm(umlFormOf(odd), odd)?.attributes).toEqual([{ name: 'two words', type: 'T' }])
  })

  it('reads new rows, leaves out empty ones, keeps what reads as no feature as its name', () => {
    const form = { ...emptyUmlForm('Enumeration'), stereotypes: ' a , ,b ', attributes: ['+total: Money [0..1]', '  ', 'two words'], operations: ['place', '+pay(amount: Money): Boolean'], literals: ['RED', ''] }
    expect(umlOfForm(form)).toEqual({
      metaclass: 'Enumeration',
      stereotypes: ['a', 'b'],
      attributes: [{ name: 'total', type: 'Money', visibility: 'public', multiplicity: '0..1' }, { name: 'two words' }],
      operations: [{ name: 'place' }, { name: 'pay', parameters: [{ name: 'amount', type: 'Money' }], returnType: 'Boolean', visibility: 'public' }],
      literals: ['RED'],
    })
    expect(umlOfForm(emptyUmlForm())).toBeNull()
  })

  it('writes the keywords over a classifier\'s name', () => {
    expect(umlKeywords({ metaclass: 'Interface', stereotypes: ['remote'] })).toEqual(['interface', 'remote'])
    expect(umlKeywords({ metaclass: 'Class' })).toEqual([])
  })

  it('offers the classifiers in a library of their own', () => {
    expect(SHAPE_LIBRARIES.find((library) => library.name === 'UML')?.shapes.map((shape) => [shape.label, shape.kind, shape.uml])).toEqual([
      ['Class', 'box', 'Class'],
      ['Interface', 'box', 'Interface'],
      ['Enumeration', 'box', 'Enumeration'],
      ['Data Type', 'box', 'DataType'],
      // A use case diagram's (UML 3/15).
      ['Actor', 'person', 'Actor'],
      ['Use Case', 'box', 'UseCase'],
      // The package and the object of the package and object diagrams (J110).
      ['Package', 'box', 'Package'],
      ['Object', 'box', 'InstanceSpecification'],
    ])
  })
})

describe('the UML kind of a connection in its form (J89)', () => {
  it('says aggregation and composition for an association with a diamond', () => {
    expect(relationshipKindOf(undefined)).toBe('')
    expect(relationshipKindOf({ metaclass: 'Association', source: { aggregation: 'shared' } })).toBe('Aggregation')
    expect(relationshipKindOf({ metaclass: 'Association', target: { aggregation: 'composite' } })).toBe('Composition')
    expect(relationshipKindOf({ metaclass: 'Realization' })).toBe('Realization')
  })

  it('makes a new aggregation with its diamond at the source, keeps one where it is, and keeps the ends', () => {
    const ends = { sourceMultiplicity: '1', sourceRole: '', targetMultiplicity: ' 1..* ', targetRole: 'lines' }
    expect(umlOfKind('Composition', ends)).toEqual({ metaclass: 'Association', source: { multiplicity: '1', aggregation: 'composite' }, target: { multiplicity: '1..*', role: 'lines' } })
    const atTarget: UmlConnection = { metaclass: 'Association', target: { aggregation: 'shared', navigable: true } }
    expect(umlOfKind('Aggregation', endsFormOf(atTarget), atTarget)).toEqual({ metaclass: 'Association', source: {}, target: { aggregation: 'shared', navigable: true } })
    expect(umlOfKind('Association', endsFormOf(atTarget), atTarget)).toEqual({ metaclass: 'Association', source: {}, target: { navigable: true } })
    expect(umlOfKind('Generalization', ends)?.metaclass).toBe('Generalization')
    expect(umlOfKind('', ends)).toBeUndefined()
  })

  it('holds whether each end is navigable, and saves it with the ends (issue #41)', () => {
    const before: UmlConnection = { metaclass: 'Association', source: { multiplicity: '1', navigable: true }, target: { role: 'orders' } }
    const form = endsFormOf(before)
    expect([form.sourceNavigable, form.targetNavigable]).toEqual(['yes', ''])
    form.sourceNavigable = 'no'
    form.targetNavigable = 'yes'
    expect(umlOfKind('Association', form, before)).toEqual({ metaclass: 'Association', source: { multiplicity: '1', navigable: false }, target: { role: 'orders', navigable: true } })
    form.sourceNavigable = ''
    expect(umlOfKind('Association', form, before)?.source).toEqual({ multiplicity: '1' })
  })
})

describe('the ends of a UML relationship on the canvas (J89)', () => {
  it('has the mark UML draws at each end', () => {
    expect([endMark({ metaclass: 'Generalization' }, 'source'), endMark({ metaclass: 'Generalization' }, 'target')]).toEqual(['none', 'triangle'])
    expect(endMark({ metaclass: 'Dependency' }, 'target')).toBe('arrow')
    expect(endMark({ metaclass: 'Association', source: { aggregation: 'composite' } }, 'source')).toBe('filled-diamond')
    expect(endMark({ metaclass: 'Association', source: { aggregation: 'shared' } }, 'source')).toBe('hollow-diamond')
    expect(endMark({ metaclass: 'Association', target: { navigable: true } }, 'target')).toBe('arrow')
    expect(endMark({ metaclass: 'Association', target: { navigable: false } }, 'target')).toBe('cross')
  })

  it('draws the triangle at the tip, pointing into the card, and the texts beside the end', () => {
    // A line running right, into a card at x = 100.
    const [source, target] = umlEnds({ metaclass: 'Generalization', source: { multiplicity: '1', role: 'child' } }, [{ x: 0, y: 50 }, { x: 100, y: 50 }])
    expect(target).toMatchObject({ mark: 'triangle', fill: 'hollow', path: 'M 100 50 L 86 58 L 86 42 Z', texts: [] })
    expect(source!.mark).toBe('none')
    // The multiplicity on one side of the line, the role on the other, clear of the end.
    expect(source!.texts).toEqual([
      { text: '1', x: 12, y: 37, anchor: 'middle' },
      { text: 'child', x: 12, y: 63, anchor: 'middle' },
    ])
  })
})
