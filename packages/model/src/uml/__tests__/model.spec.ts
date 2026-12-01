import { describe, expect, it } from 'vitest'
import { tidyUmlConnection, tidyUmlElement, umlConnectionProblem, umlElementProblem } from '../index'

describe('the UML data of a box', () => {
  it('is well formed with a metaclass and well formed features; UML rules are no matter of form', () => {
    expect(umlElementProblem({ metaclass: 'Class' })).toBeUndefined()
    expect(
      umlElementProblem({
        metaclass: 'Interface',
        isAbstract: true,
        stereotypes: ['entity'],
        // An interface with an attribute, an operation abstract in a concrete class: rules, for the hints.
        attributes: [{ name: 'id', type: 'UUID', visibility: 'private', multiplicity: '5..2', isStatic: true }],
        operations: [{ name: 'place', parameters: [{ name: 'x', direction: 'inout' }], returnType: 'Boolean', isAbstract: true }],
        literals: ['RED'],
      }),
    ).toBeUndefined()
  })

  it.each([
    [null, 'no object'],
    [{}, 'unknown UML metaclass'],
    [{ metaclass: 'Klass' }, 'unknown UML metaclass: Klass'],
    [{ metaclass: 'Class', visibility: 'secret' }, 'unknown visibility'],
    [{ metaclass: 'Class', isAbstract: false }, 'isAbstract'],
    [{ metaclass: 'Class', stereotypes: [''] }, 'stereotype has no name'],
    [{ metaclass: 'Class', attributes: 'id' }, 'attributes are no list'],
    [{ metaclass: 'Class', attributes: [{ name: ' ' }] }, 'an attribute has no name'],
    [{ metaclass: 'Class', attributes: [{ name: 'id', type: '' }] }, 'the attribute id has an empty type'],
    [{ metaclass: 'Class', attributes: [{ name: 'id', multiplicity: '' }] }, 'empty multiplicity'],
    [{ metaclass: 'Class', attributes: [{ name: 'a\nb' }] }, 'an attribute has no name'],
    [{ metaclass: 'Class', attributes: [{ name: 'id', isStatic: 'yes' }] }, 'flag'],
    [{ metaclass: 'Class', operations: [{ name: 'f', returnType: '' }] }, 'the operation f has an empty type'],
    [{ metaclass: 'Class', operations: [{ name: 'f', parameters: [{ name: 'x', direction: 'up' }] }] }, 'unknown direction: up'],
    [{ metaclass: 'Enumeration', literals: [3] }, 'a literal has no name'],
  ])('is refused when it is not: %j', (uml, problem) => {
    expect(umlElementProblem(uml)).toContain(problem)
  })

  it('is tidied from what a form or an agent gives', () => {
    expect(tidyUmlElement({ metaclass: 'Thing' })).toBeUndefined()
    expect(tidyUmlElement(null)).toBeUndefined()
    expect(
      tidyUmlElement({
        metaclass: 'Class',
        isAbstract: false,
        visibility: 'nobody',
        stereotypes: [' «entity» ', 'entity', '', '<<table>>'],
        attributes: [{ name: ' id ', type: ' ', multiplicity: '[ 1 .. * ]', isStatic: false }, { name: '' }],
        operations: [{ name: 'place', parameters: [], returnType: 'Boolean\n' }],
        literals: [],
      }),
    ).toEqual({
      metaclass: 'Class',
      stereotypes: ['entity', 'table'],
      attributes: [{ name: 'id', multiplicity: '1..*' }],
      operations: [{ name: 'place', returnType: 'Boolean' }],
    })
  })
})

describe('the UML data of a connection', () => {
  it('is well formed with a metaclass and well formed ends', () => {
    expect(umlConnectionProblem({ metaclass: 'Generalization' })).toBeUndefined()
    expect(
      umlConnectionProblem({ metaclass: 'Association', source: { multiplicity: '1', aggregation: 'composite', navigable: false }, target: { multiplicity: 'many', role: 'lines', navigable: true } }),
    ).toBeUndefined()
  })

  it.each([
    [{ metaclass: 'Uses' }, 'unknown UML metaclass'],
    [{ metaclass: 'Association', source: 1 }, 'source end is no end'],
    [{ metaclass: 'Association', target: { multiplicity: ' ' } }, 'empty multiplicity'],
    [{ metaclass: 'Association', target: { navigable: 'yes' } }, 'navigable'],
    [{ metaclass: 'Association', source: { aggregation: 'none' } }, 'unknown aggregation: none'],
  ])('is refused when it is not: %j', (uml, problem) => {
    expect(umlConnectionProblem(uml)).toContain(problem)
  })

  it('is tidied: an end that says nothing is none', () => {
    expect(tidyUmlConnection({ metaclass: 'Association', source: { multiplicity: '' }, target: { multiplicity: ' 1..* ', role: 'lines', aggregation: 'nope' } })).toEqual({
      metaclass: 'Association',
      target: { multiplicity: '1..*', role: 'lines' },
    })
    expect(tidyUmlConnection({ metaclass: 'Depends' })).toBeUndefined()
  })
})
