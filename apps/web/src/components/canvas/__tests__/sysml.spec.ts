import { describe, expect, it } from 'vitest'
import type { SysmlElement } from '@drillgram/model'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES, isModellingLibrary } from '../kinds'
import { SYSML_FORM_GROUPS, SYSML_FORM_METACLASSES, drawnAsSysml, emptySysmlForm, sysmlFormOf, sysmlOfForm } from '../sysmlForm'
import { sysmlDashed, sysmlEndMark, sysmlEnds } from '../sysmlEnds'
import { sysmlKeyParts } from '../../../export/key'
import { isSysmlNotation } from '@/lib/sysmlInUse'

const VEHICLE: SysmlElement = {
  metaclass: 'PartDefinition',
  isAbstract: true,
  shortName: 'V',
  doc: 'A vehicle.',
  attributes: [{ name: 'mass', type: 'Real' }],
  ports: [{ name: 'fuel', type: 'FuelPort', direction: 'in', isConjugated: true }],
}

describe('the library "SysML" (J140)', () => {
  it('offers the shapes of the general view, in their order, and is the library of its notation', () => {
    const library = SHAPE_LIBRARIES.find((one) => one.name === 'SysML')
    // The general view's first, in their order; each later slice adds its own after them.
    expect(library?.shapes.map((shape) => [shape.label, shape.sysml]).slice(0, 19)).toEqual([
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
      // SysML 5/10: requirements and constraints after the general view's.
      ['Requirement def', 'RequirementDefinition'],
      ['Requirement', 'RequirementUsage'],
      ['Constraint def', 'ConstraintDefinition'],
      ['Constraint', 'ConstraintUsage'],
      // #103: a concern def, a concern, a viewpoint def and a viewpoint, requirements with their rows.
      ['Concern def', 'ConcernDefinition'],
      ['Concern', 'ConcernUsage'],
      ['Viewpoint def', 'ViewpointDefinition'],
      ['Viewpoint', 'ViewpointUsage'],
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

describe('the SysML rows of a box\'s form (J140)', () => {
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
      subject: '',
      require: [],
      assume: [],
      expression: '',
      stakeholders: [],
      concerns: [],
      frames: [],
      // Behaviour's parts (SysML 6/10), none here.
      parameters: [],
      isParameter: false,
      isParallel: false,
      entry: '',
      do: '',
      exit: '',
      payload: '',
      via: '',
      receiver: '',
      performs: '',
      objective: '',
    })
    expect(sysmlOfForm(form, VEHICLE)).toEqual(VEHICLE)
  })

  it('shows a requirement\'s subject and constraints and a constraint\'s expression as rows, and reads them back (SysML 5/10)', () => {
    const requirement: SysmlElement = { metaclass: 'RequirementUsage', shortName: 'R1', doc: 'Light.', subject: { name: 'v', type: 'Vehicle' }, require: [{ expression: 'v.mass <= 2000' }], assume: [{ name: 'full', type: 'Full' }] }
    const form = sysmlFormOf(requirement)
    expect(form).toMatchObject({ subject: 'v : Vehicle', require: ['{ v.mass <= 2000 }'], assume: ['full : Full'], expression: '' })
    expect(sysmlOfForm(form, requirement)).toEqual(requirement)
    expect(sysmlOfForm({ ...emptySysmlForm('ConstraintDefinition'), expression: ' fuel > 0 ', require: ['x'] })).toEqual({ metaclass: 'ConstraintDefinition', expression: 'fuel > 0' })
    expect(sysmlOfForm({ ...emptySysmlForm('RequirementDefinition'), require: ['', 'mass <= 2000'], subject: 'car' })).toEqual({ metaclass: 'RequirementDefinition', subject: { name: 'car' }, require: [{ expression: 'mass <= 2000' }] })
    // Its stakeholders and concerns a row each as SysML writes them, what it frames by name (SysML 5/10).
    const safety: SysmlElement = { metaclass: 'RequirementDefinition', stakeholders: [{ name: 'systems engineer', type: 'Engineer' }], concerns: [{ name: 'noise', type: 'Noise', multiplicity: '0..1' }], frames: ["'system breakdown'"] }
    const rows = sysmlFormOf(safety)
    expect(rows).toMatchObject({ stakeholders: ["'systems engineer' : Engineer"], concerns: ['noise : Noise[0..1]'], frames: ["'system breakdown'"] })
    expect(sysmlOfForm(rows, safety)).toEqual(safety)
    // A row that says more (SysML 7/10) is shown as its card says it, and kept as written while it is as it was.
    const more: SysmlElement = { metaclass: 'RequirementDefinition', stakeholders: [{ name: 'owner', written: 'stakeholder :>> owner;' }], frames: [{ name: 'c', written: 'frame concern c {\n    doc /* C. */\n}' }] }
    const moreForm = sysmlFormOf(more)
    expect(moreForm).toMatchObject({ stakeholders: [':>> owner'], frames: ['concern c { … }'] })
    expect(sysmlOfForm(moreForm, more)).toEqual(more)
    expect(sysmlOfForm({ ...moreForm, stakeholders: [':>> owner', 'rider : Person'] }, more)).toMatchObject({ stakeholders: [more.stakeholders![0], { name: 'rider', type: 'Person' }] })
    expect(sysmlOfForm({ ...emptySysmlForm('RequirementUsage'), stakeholders: ['', 'driver : Driver'], concerns: ['in comfort'], frames: [' Concerns::calm ', ''] })).toEqual({
      metaclass: 'RequirementUsage',
      stakeholders: [{ name: 'driver', type: 'Driver' }],
      concerns: [{ name: 'comfort' }],
      frames: ['Concerns::calm'],
    })
    // A viewpoint's and a concern def's the same (#103), a row that says more kept while it is as it was.
    const viewpoint: SysmlElement = { metaclass: 'ViewpointUsage', type: 'StructureViewpoint', stakeholders: [{ name: 'se', type: 'Engineer' }], frames: ['modularity', { name: 'cost', written: 'frame concern cost;' }] }
    const viewpointForm = sysmlFormOf(viewpoint)
    expect(viewpointForm).toMatchObject({ type: 'StructureViewpoint', stakeholders: ['se : Engineer'], frames: ['modularity', 'concern cost'] })
    expect(sysmlOfForm(viewpointForm, viewpoint)).toEqual(viewpoint)
    expect(sysmlOfForm({ ...emptySysmlForm('ConcernDefinition'), stakeholders: ['buyer : Buyer'], concerns: ['price : Price'] })).toEqual({ metaclass: 'ConcernDefinition', stakeholders: [{ name: 'buyer', type: 'Buyer' }], concerns: [{ name: 'price', type: 'Price' }] })
    // A require or an assume constraint that says more (#103: metadata) is shown as its card says it, kept while it is as it was.
    const goal: SysmlElement = { metaclass: 'RequirementUsage', require: [{ name: 'g', written: 'require #goal g;' }], assume: [{ expression: 'x > 0' }] }
    const goalForm = sysmlFormOf(goal)
    expect(goalForm).toMatchObject({ require: ['#goal g'], assume: ['{ x > 0 }'] })
    expect(sysmlOfForm(goalForm, goal)).toEqual(goal)
    expect(sysmlOfForm({ ...goalForm, require: ['#goal g', 'y < 1'] }, goal)).toMatchObject({ require: [goal.require![0], { expression: 'y < 1' }] })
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

describe('the ends of a SysML relationship (J140)', () => {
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
    // A require and an assume (#103): dashed, an open arrow at what it names.
    for (const metaclass of ['Require', 'Assume'] as const) {
      expect(sysmlEndMark({ metaclass }, 'target')).toBe('arrow')
      expect(sysmlDashed({ metaclass })).toBe(true)
      expect(sysmlKeyParts(metaclass)).toEqual(sysmlKeyParts('Satisfy'))
    }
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

describe('the lines of requirements (SysML 5/10)', () => {
  it('are dashed with an open arrow at the requirement', () => {
    for (const metaclass of ['Satisfy', 'Verify', 'Derivation', 'Refinement'] as const) {
      expect(sysmlDashed({ metaclass })).toBe(true)
      expect(sysmlEndMark({ metaclass }, 'target')).toBe('arrow')
      expect(sysmlEndMark({ metaclass }, 'source')).toBe('none')
    }
  })
})

describe('cases and the sequence view (SysML 7/10)', () => {
  it('offers use cases, actors, analysis and verification cases after the requirements; the sequence view opens the library', () => {
    const library = SHAPE_LIBRARIES.find((one) => one.name === 'SysML')
    const shapes = library!.shapes.map((shape) => [shape.label, shape.sysml])
    expect(shapes).toEqual(expect.arrayContaining([
      ['Use case def', 'UseCaseDefinition'],
      ['Use case', 'UseCaseUsage'],
      ['Actor', 'ActorUsage'],
      ['Analysis def', 'AnalysisCaseDefinition'],
      ['Analysis', 'AnalysisCaseUsage'],
      ['Verification def', 'VerificationCaseDefinition'],
      ['Verification', 'VerificationCaseUsage'],
      ['Occurrence def', 'OccurrenceDefinition'],
      ['Occurrence', 'OccurrenceUsage'],
    ]))
    expect(new Set(shapes.map(([label]) => label)).size).toBe(shapes.length)
    expect(NOTATION_LIBRARY.sysmlSequence).toBe('SysML')
    expect(isSysmlNotation('sysmlSequence')).toBe(true)
  })

  it('draws a case the SysML way; an include dashed with an open arrow', () => {
    expect(drawnAsSysml({ kind: 'box', sysml: { metaclass: 'UseCaseDefinition' } })).toBe(true)
    expect(drawnAsSysml({ kind: 'box', sysml: { metaclass: 'ActorUsage' } })).toBe(true)
    expect(sysmlDashed({ metaclass: 'Include' })).toBe(true)
    expect(sysmlEndMark({ metaclass: 'Include' }, 'target')).toBe('arrow')
    expect(sysmlEndMark({ metaclass: 'Include' }, 'source')).toBe('none')
  })

  it('shows an objective in the form and reads it back', () => {
    const drive: SysmlElement = { metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'Get there.\nSafely.' }
    const form = sysmlFormOf(drive)
    expect(form).toMatchObject({ subject: 'vehicle : Vehicle', objective: 'Get there.\nSafely.' })
    expect(sysmlOfForm(form, drive)).toEqual(drive)
    expect(sysmlOfForm({ ...emptySysmlForm('PartDefinition'), objective: 'x' })).toEqual({ metaclass: 'PartDefinition' })
  })
})

describe('SYSML_FORM_GROUPS', () => {
  it('offers every kind the form offers, each once, in groups (J176)', () => {
    const grouped = SYSML_FORM_GROUPS.flatMap((group) => group.metaclasses)
    expect(new Set(grouped).size).toBe(grouped.length)
    expect([...grouped].sort()).toEqual([...SYSML_FORM_METACLASSES].sort())
  })
})
