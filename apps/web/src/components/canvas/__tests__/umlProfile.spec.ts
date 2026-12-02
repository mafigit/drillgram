import { describe, expect, it } from 'vitest'
import { umlLineKeyword } from '@drillgram/model'
import type { UmlElement } from '@drillgram/model'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES } from '../kinds'
import { METACLASS_OUTLINE, RELATIONSHIP_KINDS, RELATIONSHIP_LABEL, relationshipKindOf, taggedValueRows, umlFormOf, umlOfForm, umlOfKind, endsFormOf } from '../umlForm'
import { endMark, umlDashed, umlEnds } from '../umlEnds'

// A profile (UML 15/15) in the editor: its library, its lines, the tagged values of a box in its
// form and on its card.

const ORDER: UmlElement = { metaclass: 'Class', stereotypes: ['Entity', 'audited'], taggedValues: { Entity: { table: 'orders' } } }

describe('the form of a box that applies a stereotype (UML 15/15)', () => {
  it('holds its tagged values by stereotype, and saves those of the stereotypes it still has', () => {
    const form = umlFormOf(ORDER)
    expect(form.taggedValues).toEqual({ Entity: { table: 'orders' } })
    expect(umlOfForm(form, ORDER)).toEqual({ ...ORDER, attributes: [], operations: [], literals: [] })
    form.taggedValues = { Entity: { table: 'orders', schema: ' sales ', rows: '' }, audited: { by: 'Ops' } }
    expect(umlOfForm(form, ORDER)?.taggedValues).toEqual({ Entity: { table: 'orders', schema: 'sales' }, audited: { by: 'Ops' } })
    // Without the stereotype, its values are not saved.
    form.stereotypes = 'audited'
    expect(umlOfForm(form, ORDER)?.taggedValues).toEqual({ audited: { by: 'Ops' } })
  })

  it('holds whether a profile is applied to the workspace', () => {
    const form = umlFormOf({ metaclass: 'Profile', applied: true })
    expect(form.applied).toBe(true)
    expect(umlOfForm(form)).toMatchObject({ metaclass: 'Profile', applied: true })
    form.applied = false
    expect(umlOfForm(form)).not.toHaveProperty('applied')
  })

  it('writes the tagged values on the card, a row each, by stereotype when there are several', () => {
    expect(taggedValueRows(ORDER)).toEqual(['table = orders'])
    expect(taggedValueRows({ ...ORDER, taggedValues: { Entity: { table: 'orders' }, audited: { by: 'Ops' } } })).toEqual(['«Entity» table = orders', '«audited» by = Ops'])
    expect(taggedValueRows({ metaclass: 'Class' })).toEqual([])
  })
})

describe('the library and the lines of a profile (UML 15/15)', () => {
  it('has a library of its own, which a profile diagram opens on: a profile drawn as a folder, a stereotype, a metaclass', () => {
    const library = SHAPE_LIBRARIES.find((one) => one.name === 'UML profile')!
    expect(library.shapes.map((shape) => [shape.label, shape.uml, shape.shape])).toEqual([
      ['Profile', 'Profile', 'folder'],
      ['Stereotype', 'Stereotype', undefined],
      ['Metaclass', 'Metaclass', undefined],
    ])
    expect(NOTATION_LIBRARY.umlProfile).toBe('UML profile')
    expect(METACLASS_OUTLINE.Profile).toBe('folder')
    // The class diagram's library keeps to its classifiers.
    expect(SHAPE_LIBRARIES.find((one) => one.name === 'UML')!.shapes.map((shape) => shape.uml)).not.toContain('Stereotype')
  })

  it('offers an extension and a profile application in the form of a connection', () => {
    expect(RELATIONSHIP_KINDS).toEqual(expect.arrayContaining(['Extension', 'ProfileApplication']))
    expect([RELATIONSHIP_LABEL.Extension, RELATIONSHIP_LABEL.ProfileApplication]).toEqual(['Extension', 'Profile application'])
    expect(umlOfKind('Extension', endsFormOf(undefined))).toEqual({ metaclass: 'Extension' })
    expect(relationshipKindOf({ metaclass: 'ProfileApplication' })).toBe('ProfileApplication')
  })

  it('draws an extension solid with a filled triangle at the metaclass, an application dashed with an open arrow and «apply»', () => {
    expect([endMark({ metaclass: 'Extension' }, 'source'), endMark({ metaclass: 'Extension' }, 'target')]).toEqual(['none', 'filled-triangle'])
    expect(umlDashed({ metaclass: 'Extension' })).toBe(false)
    const [, target] = umlEnds({ metaclass: 'Extension' }, [{ x: 0, y: 0 }, { x: 100, y: 0 }])
    expect(target).toMatchObject({ mark: 'filled-triangle', fill: 'filled', path: 'M 100 0 L 86 8 L 86 -8 Z' })
    expect(endMark({ metaclass: 'ProfileApplication' }, 'target')).toBe('arrow')
    expect(umlDashed({ metaclass: 'ProfileApplication' })).toBe(true)
    expect(umlLineKeyword({ metaclass: 'ProfileApplication' })).toBe('«apply»')
  })
})
