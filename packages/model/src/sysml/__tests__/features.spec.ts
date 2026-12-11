import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { SYSML_DIRECTIONS, parseSysmlFeature, printSysmlFeature, sysmlTitle } from '../../index'
import type { SysmlFeature } from '../../index'

describe('a feature of a compartment, as SysML v2 writes it', () => {
  it.each<[string, SysmlFeature | undefined]>([
    ['mass : Real', { name: 'mass', type: 'Real' }],
    ['mass:Real', { name: 'mass', type: 'Real' }],
    ['mass', { name: 'mass' }],
    ['in <m> mass : ISQ::MassValue[1]', { name: 'mass', shortName: 'm', type: 'ISQ::MassValue', multiplicity: '1', direction: 'in' }],
    ['wheels[4] : Wheel', { name: 'wheels', type: 'Wheel', multiplicity: '4' }],
    ['wheels : Wheel [ 2 .. * ];', { name: 'wheels', type: 'Wheel', multiplicity: '2..*' }],
    ['fuel : ~FuelPort', { name: 'fuel', type: 'FuelPort', isConjugated: true }],
    ["inout 'top speed' : Real", { name: 'top speed', type: 'Real', direction: 'inout' }],
    ['in', { name: 'in' }],
    ['', undefined],
    ['  ', undefined],
    [': Real', undefined],
  ])('reads %j', (line, feature) => {
    expect(parseSysmlFeature(line)).toEqual(feature)
  })

  it('writes each piece only when it is said', () => {
    expect(printSysmlFeature({ name: 'mass', type: 'Real' })).toBe('mass : Real')
    expect(printSysmlFeature({ name: 'mass', shortName: 'm', type: 'Real', multiplicity: '1', direction: 'out' })).toBe('out <m> mass : Real[1]')
    expect(printSysmlFeature({ name: 'fuel', type: 'FuelPort', isConjugated: true })).toBe('fuel : ~FuelPort')
    expect(printSysmlFeature({ name: 'top speed' })).toBe("'top speed'")
  })

  it("writes a usage's title on its card: its name as the box has it, its type and multiplicity", () => {
    expect(sysmlTitle('engine', { metaclass: 'PartUsage', type: 'Engine' })).toBe('engine : Engine')
    expect(sysmlTitle('top speed', { metaclass: 'AttributeUsage', type: 'Real', multiplicity: '1' })).toBe('top speed : Real[1]')
    expect(sysmlTitle('fuel', { metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true })).toBe('fuel : ~FuelPort')
    expect(sysmlTitle('Vehicle', { metaclass: 'PartDefinition' })).toBe('Vehicle')
    expect(sysmlTitle('Vehicle', undefined)).toBe('Vehicle')
  })

  it('reads back what it writes', () => {
    const word = fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_ ]{0,6}$/).map((text) => text.trim()).filter((text) => text !== '')
    const feature = fc.record(
      {
        name: word,
        shortName: word,
        type: fc.stringMatching(/^[A-Z][A-Za-z0-9]{0,5}(::[A-Z][a-z]{0,3})?$/),
        multiplicity: fc.constantFrom('1', '0..1', '*', '2..*'),
        direction: fc.constantFrom(...SYSML_DIRECTIONS),
        isConjugated: fc.constant(true as const),
      },
      { requiredKeys: ['name'] },
    ).map((given) => (given.type === undefined ? (({ isConjugated: _c, ...rest }) => rest)(given) : given) as SysmlFeature)
    fc.assert(fc.property(feature, (given) => {
      expect(parseSysmlFeature(printSysmlFeature(given))).toEqual(given)
    }))
  })
})
