import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  SYSML_CONNECTION_METACLASSES,
  SYSML_CONNECTION_PARTS,
  SYSML_ELEMENT_PARTS,
  SYSML_KEYWORD,
  SYSML_METACLASSES,
  isSysmlDefinition,
  isSysmlControlNode,
  isSysmlUsage,
  sysmlConnectionProblem,
  sysmlElementHas,
  sysmlElementProblem,
  sysmlShape,
  tidySysmlConnection,
  tidySysmlElement,
} from '../../index'

describe('the SysML data of a box', () => {
  it('has one list of metaclasses: definitions and usages, told apart by their metaclass, and a package', () => {
    // The general view's; each later slice adds its own (SysML 4/10: the interconnection view's; SysML 5/10: requirements, constraints; SysML 6/10: behaviour.spec.ts).
    expect(SYSML_METACLASSES).toEqual(expect.arrayContaining(['PartDefinition', 'PortDefinition', 'AttributeDefinition', 'ItemDefinition', 'PartUsage', 'PortUsage', 'AttributeUsage', 'ItemUsage', 'Package']))
    expect(SYSML_METACLASSES.filter(isSysmlDefinition).slice(0, 4)).toEqual(['PartDefinition', 'PortDefinition', 'AttributeDefinition', 'ItemDefinition'])
    expect(SYSML_METACLASSES.filter(isSysmlUsage).slice(0, 4)).toEqual(['PartUsage', 'PortUsage', 'AttributeUsage', 'ItemUsage'])
    // SysML 4/10: the interconnection view's definitions, right after the general view's.
    expect(SYSML_METACLASSES.filter(isSysmlDefinition).slice(4, 7)).toEqual(['ConnectionDefinition', 'InterfaceDefinition', 'FlowDefinition'])
    // Each is a definition, a usage, a package or a control node (SysML 6/10), and none twice.
    expect(SYSML_METACLASSES.every((metaclass) => isSysmlDefinition(metaclass) || isSysmlUsage(metaclass) || metaclass === 'Package' || isSysmlControlNode(metaclass))).toBe(true)
    expect(new Set(SYSML_METACLASSES).size).toBe(SYSML_METACLASSES.length)
    expect(SYSML_KEYWORD.PartDefinition).toBe('part def')
    expect(SYSML_KEYWORD.PortUsage).toBe('port')
    // Every metaclass has its row of parts, and a package is a folder.
    expect(Object.keys(SYSML_ELEMENT_PARTS).sort()).toEqual([...SYSML_METACLASSES].sort())
    expect(sysmlShape({ metaclass: 'Package' })).toBe('folder')
    expect(sysmlShape({ metaclass: 'PartDefinition' })).toBeUndefined()
    expect(sysmlElementHas('PortUsage', 'isConjugated')).toBe(true)
    expect(sysmlElementHas('PartUsage', 'isConjugated')).toBe(false)
    expect(sysmlElementHas('PartDefinition', 'type')).toBe(false)
  })

  it('is well formed with a metaclass and the parts its metaclass has; SysML rules are no matter of form', () => {
    expect(sysmlElementProblem({ metaclass: 'PartDefinition' })).toBeUndefined()
    expect(
      sysmlElementProblem({
        metaclass: 'PartDefinition',
        isAbstract: true,
        shortName: 'V',
        doc: 'A vehicle.\nOn wheels.',
        attributes: [{ name: 'mass', type: 'Real', multiplicity: '5..2' }],
        ports: [{ name: 'fuel', type: 'FuelPort', direction: 'in', isConjugated: true }],
      }),
    ).toBeUndefined()
    // A part typed by a part, a multiplicity that makes no sense: rules, for the hints.
    expect(sysmlElementProblem({ metaclass: 'PortUsage', type: 'engine', multiplicity: 'x', direction: 'inout', isConjugated: true })).toBeUndefined()
  })

  it.each([
    [null, 'no object'],
    [{}, 'unknown SysML metaclass'],
    [{ metaclass: 'Class' }, 'unknown SysML metaclass: Class'],
    [{ metaclass: 'PartDefinition', type: 'Engine' }, 'has a type'],
    [{ metaclass: 'PartUsage', isConjugated: true }, 'only a port usage is conjugated'],
    [{ metaclass: 'Package', attributes: [] }, 'has attributes'],
    [{ metaclass: 'PartDefinition', isAbstract: false }, 'isAbstract'],
    [{ metaclass: 'PartUsage', type: '' }, 'empty type'],
    [{ metaclass: 'PartUsage', multiplicity: ' ' }, 'empty multiplicity'],
    [{ metaclass: 'PartUsage', direction: 'up' }, 'unknown direction: up'],
    [{ metaclass: 'PartUsage', shortName: 'a\nb' }, 'empty short name'],
    [{ metaclass: 'PartUsage', doc: ' ' }, 'doc is empty'],
    [{ metaclass: 'PartDefinition', attributes: 'mass' }, 'attributes are no list'],
    [{ metaclass: 'PartDefinition', attributes: [{ name: '' }] }, 'an attribute has no name'],
    [{ metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: '' }] }, 'the attribute mass has an empty type'],
    [{ metaclass: 'PartDefinition', ports: [{ name: 'p', direction: 'sideways' }] }, 'the port p has an unknown direction'],
    [{ metaclass: 'PartDefinition', ports: [{ name: 'p', isConjugated: 'yes' }] }, 'isConjugated'],
  ])('is refused when it is not: %j', (sysml, problem) => {
    expect(sysmlElementProblem(sysml)).toContain(problem)
  })

  it('is tidied from what a form or an agent gives: each metaclass keeps its own parts', () => {
    expect(tidySysmlElement({ metaclass: 'Class' })).toBeUndefined()
    expect(tidySysmlElement(null)).toBeUndefined()
    expect(
      tidySysmlElement({
        metaclass: 'PartUsage',
        isAbstract: false,
        shortName: " <'e'> ",
        type: ' Engine ',
        multiplicity: '[ 1 .. * ]',
        direction: 'sideways',
        isConjugated: true,
        doc: '  The engine.\n  ',
        attributes: [{ name: ' power ', type: ' ', multiplicity: '[1]' }, { name: '' }],
        ports: [{ name: 'fuel', type: '~FuelPort' }],
      }),
    ).toEqual({
      metaclass: 'PartUsage',
      shortName: 'e',
      type: 'Engine',
      multiplicity: '1..*',
      doc: 'The engine.',
      attributes: [{ name: 'power', multiplicity: '1' }],
      ports: [{ name: 'fuel', type: 'FuelPort', isConjugated: true }],
    })
    // A definition has no type; a port's `~` is its conjugation.
    expect(tidySysmlElement({ metaclass: 'PartDefinition', type: 'Engine', attributes: [] })).toEqual({ metaclass: 'PartDefinition' })
    expect(tidySysmlElement({ metaclass: 'PortUsage', type: '~ FuelPort' })).toEqual({ metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true })
    expect(tidySysmlElement({ metaclass: 'PortUsage', isConjugated: true })).toEqual({ metaclass: 'PortUsage' })
    // Every tilde before the name is the conjugation's, none of the name (the property below found "~~").
    expect(tidySysmlElement({ metaclass: 'ItemUsage', type: '~~' })).toEqual({ metaclass: 'ItemUsage' })
    expect(tidySysmlElement({ metaclass: 'PortUsage', type: '~~FuelPort' })).toEqual({ metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true })
    expect(tidySysmlElement({ metaclass: 'PortUsage', type: '~ ~ FuelPort' })).toEqual({ metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true })
  })

  it('tidies anything into data that is well formed, and tidy data stays as it is', () => {
    const anything = fc.oneof(fc.string({ maxLength: 4 }), fc.constantFrom('', '  ', '~', '[1]', '<a>', 'in'), fc.constant(null), fc.integer(), fc.boolean())
    const feature = fc.record({ name: anything, shortName: anything, type: anything, multiplicity: anything, direction: anything, isConjugated: anything })
    const sysml = fc.record({
      metaclass: fc.constantFrom(...SYSML_METACLASSES, 'Class'),
      isAbstract: anything,
      shortName: anything,
      type: anything,
      multiplicity: anything,
      direction: fc.oneof(anything, fc.constantFrom('in', 'out', 'inout')),
      isConjugated: anything,
      doc: anything,
      attributes: fc.array(feature, { maxLength: 2 }),
      ports: fc.array(feature, { maxLength: 2 }),
    })
    fc.assert(
      fc.property(sysml, (given) => {
        const tidy = tidySysmlElement(given)
        if (tidy === undefined) return given.metaclass === 'Class'
        expect(sysmlElementProblem(tidy)).toBeUndefined()
        expect(tidySysmlElement(tidy)).toEqual(tidy)
        return true
      }),
    )
  })
})

describe('the SysML data of a connection', () => {
  it('has one list of metaclasses and one table of their parts', () => {
    // The general view's first; each later slice adds its own (SysML 4/10: connections and flows; SysML 5/10: satisfy, verify, derivation, refinement).
    expect(SYSML_CONNECTION_METACLASSES.slice(0, 6)).toEqual(['Specialization', 'FeatureTyping', 'Subsetting', 'Redefinition', 'Dependency', 'FeatureMembership'])
    expect(SYSML_CONNECTION_METACLASSES.slice(6, 11)).toEqual(['ConnectionUsage', 'InterfaceUsage', 'BindingConnectorAsUsage', 'FlowUsage', 'SuccessionFlowUsage'])
    expect(new Set(SYSML_CONNECTION_METACLASSES).size).toBe(SYSML_CONNECTION_METACLASSES.length)
    expect(Object.keys(SYSML_CONNECTION_PARTS).sort()).toEqual([...SYSML_CONNECTION_METACLASSES].sort())
  })

  it('is well formed with a metaclass of the list, tidied to what it keeps', () => {
    expect(sysmlConnectionProblem({ metaclass: 'Specialization' })).toBeUndefined()
    expect(sysmlConnectionProblem({ metaclass: 'Generalization' })).toContain('unknown SysML metaclass: Generalization')
    expect(sysmlConnectionProblem('Specialization')).toContain('no object')
    expect(tidySysmlConnection({ metaclass: 'Redefinition', source: { multiplicity: '1' } })).toEqual({ metaclass: 'Redefinition' })
    expect(tidySysmlConnection({ metaclass: 'Association' })).toBeUndefined()
  })
})
