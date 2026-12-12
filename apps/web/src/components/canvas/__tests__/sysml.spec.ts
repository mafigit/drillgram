import { describe, expect, it } from 'vitest'
import type { SysmlElement } from '@drillgram/model'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES, isModellingLibrary } from '../kinds'
import { drawnAsSysml, emptySysmlForm, sysmlFormOf, sysmlOfForm } from '../sysmlForm'
import { sysmlDashed, sysmlEndMark, sysmlEnds } from '../sysmlEnds'

const VEHICLE: SysmlElement = {
  metaclass: 'PartDefinition',
  isAbstract: true,
  shortName: 'V',
  doc: 'A vehicle.',
  attributes: [{ name: 'mass', type: 'Real' }],
  ports: [{ name: 'fuel', type: 'FuelPort', direction: 'in', isConjugated: true }],
}

describe('the library "SysML" (J139)', () => {
  it('offers the shapes of the general view, in their order, and is the library of its notation', () => {
    const library = SHAPE_LIBRARIES.find((one) => one.name === 'SysML')
    expect(library?.shapes.map((shape) => [shape.label, shape.sysml])).toEqual([
      ['Part def', 'PartDefinition'],
      ['Part', 'PartUsage'],
      ['Port def', 'PortDefinition'],
      ['Port', 'PortUsage'],
      ['Attribute def', 'AttributeDefinition'],
      ['Item def', 'ItemDefinition'],
      ['Item', 'ItemUsage'],
      ['Package', 'Package'],
      // SysML 4/10: the interconnection view's definitions.
      ['Connection def', 'ConnectionDefinition'],
      ['Interface def', 'InterfaceDefinition'],
      ['Flow def', 'FlowDefinition'],
    ])
    expect(library?.shapes.find((shape) => shape.sysml === 'Package')?.shape).toBe('folder')
    expect(NOTATION_LIBRARY.sysmlGeneral).toBe('SysML')
    expect(NOTATION_LIBRARY.sysmlInterconnection).toBe('SysML')
    // Offered after the others, as UML's are (J117).
    expect(isModellingLibrary('SysML')).toBe(true)
    expect(isModellingLibrary('UML state')).toBe(true)
    expect(isModellingLibrary('C4')).toBe(false)
  })
})

describe('the SysML rows of a box\'s form (J139)', () => {
  it('shows each feature as SysML writes it, and reads it back as it was', () => {
    const form = sysmlFormOf(VEHICLE)
    expect(form).toEqual({
      metaclass: 'PartDefinition',
      isAbstract: true,
      shortName: 'V',
      type: '',
      multiplicity: '',
      direction: '',
      doc: 'A vehicle.',
      attributes: ['mass : Real'],
      ports: ['in fuel : ~FuelPort'],
    })
    expect(sysmlOfForm(form, VEHICLE)).toEqual(VEHICLE)
  })

  it('reads new rows, leaves out empty ones, keeps what reads as no feature as its name; a usage its type', () => {
    const form = { ...emptySysmlForm('PortUsage'), type: '~FuelPort', multiplicity: '[1]', attributes: ['  ', 'speed : Real [1]'], ports: ['two words here'] }
    expect(sysmlOfForm(form)).toEqual({
      metaclass: 'PortUsage',
      type: 'FuelPort',
      isConjugated: true,
      multiplicity: '1',
      attributes: [{ name: 'speed', type: 'Real', multiplicity: '1' }],
      ports: [{ name: 'two words here' }],
    })
    expect(sysmlFormOf({ metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true }).type).toBe('~FuelPort')
    expect(sysmlOfForm(emptySysmlForm())).toBeNull()
  })

  it('draws a box with SysML data the SysML way, unless it has an outline of its own or is a UML classifier', () => {
    expect(drawnAsSysml({ kind: 'box', sysml: VEHICLE })).toBe(true)
    // A package is drawn as its folder.
    expect(drawnAsSysml({ kind: 'box', sysml: { metaclass: 'Package' }, shape: 'folder' })).toBe(false)
    expect(drawnAsSysml({ kind: 'box', sysml: VEHICLE, shape: 'cylinder' })).toBe(false)
    expect(drawnAsSysml({ kind: 'box', sysml: VEHICLE, uml: { metaclass: 'Class' } })).toBe(false)
    expect(drawnAsSysml({ kind: 'box' })).toBe(false)
  })
})

describe('the ends of a SysML relationship (J139)', () => {
  it('has the marks of the graphical notation at its target, a membership a filled diamond at its owner', () => {
    expect(sysmlEndMark({ metaclass: 'Specialization' }, 'target')).toBe('triangle')
    expect(sysmlEndMark({ metaclass: 'Subsetting' }, 'target')).toBe('triangle')
    expect(sysmlEndMark({ metaclass: 'FeatureTyping' }, 'target')).toBe('typing')
    expect(sysmlEndMark({ metaclass: 'Redefinition' }, 'target')).toBe('redefinition')
    expect(sysmlEndMark({ metaclass: 'Dependency' }, 'target')).toBe('arrow')
    expect(sysmlEndMark({ metaclass: 'FeatureMembership' }, 'source')).toBe('filled-diamond')
    expect(sysmlEndMark({ metaclass: 'FeatureMembership' }, 'target')).toBe('none')
    expect(sysmlEndMark({ metaclass: 'Specialization' }, 'source')).toBe('none')
    expect(sysmlDashed({ metaclass: 'Dependency' })).toBe(true)
    expect(sysmlDashed({ metaclass: 'Specialization' })).toBe(false)
  })

  it('draws them at the ends of the line: a hollow triangle, its two dots or its bar besides', () => {
    const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }]
    const [source, target] = sysmlEnds({ metaclass: 'FeatureTyping' }, points)
    expect(source).toMatchObject({ side: 'source', mark: 'none' })
    expect(target).toMatchObject({ side: 'target', mark: 'typing', fill: 'hollow', path: 'M 100 0 L 86 8 L 86 -8 Z' })
    // Two dots, one each side of the line, past the triangle's base.
    expect(target!.extra).toMatch(/^M 79\.4 5 a 1\.6 1\.6 0 1 0 3\.2 0 a .* M 79\.4 -5 a /)
    expect(sysmlEnds({ metaclass: 'Redefinition' }, points)[1]!.extra).toBe('M 82 8 L 82 -8')
    expect(sysmlEnds({ metaclass: 'Specialization' }, points)[1]!.extra).toBeUndefined()
    expect(sysmlEnds({ metaclass: 'FeatureMembership' }, points)[0]).toMatchObject({ mark: 'filled-diamond', fill: 'filled' })
  })
})
