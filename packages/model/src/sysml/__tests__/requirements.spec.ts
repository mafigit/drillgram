import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  SYSML_CONNECTION_METACLASSES,
  SYSML_KEYWORD,
  SYSML_METACLASSES,
  addObject,
  checkWorkspace,
  connect,
  emptyWorkspace,
  ensureViewInside,
  isSysmlDefinition,
  isSysmlUsage,
  parseSysmlConstraint,
  printSysmlConstraint,
  sysmlCompartmentsOf,
  sysmlConnectionProblem,
  sysmlElementProblem,
  sysmlLineKeyword,
  sysmlRequirements,
  sysmlTitle,
  tidySysmlConnection,
  tidySysmlElement,
  validateWorkspace,
} from '../../index'
import type { SysmlConnection, SysmlElement, Workspace } from '../../index'

// Requirements and constraints of SysML v2 (SysML 5/10), based on OMG SysML 2.0: their metaclasses
// and parts in the one list and table, their lines, their compartments on the card, the grid and
// the hint about a satisfy or a verify that ends at no requirement.

const L = ROOT_VIEW_ID
const box = (ws: Workspace, name: string, element: SysmlElement, view = L) => addObject(ws, view, 'box', name, { sysml: element })
const line = (ws: Workspace, from: string, to: string, metaclass: SysmlConnection['metaclass'], view = L) => connect(ws, view, from, to, undefined, undefined, { metaclass })
const said = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.ruleSet === 'sysml').map((hint) => hint.message)

describe('requirements and constraints in the layer of SysML', () => {
  it('are in the one list of metaclasses, definitions and usages, with their keywords', () => {
    for (const metaclass of ['RequirementDefinition', 'RequirementUsage', 'ConstraintDefinition', 'ConstraintUsage']) expect(SYSML_METACLASSES).toContain(metaclass)
    expect(isSysmlDefinition('RequirementDefinition')).toBe(true)
    expect(isSysmlDefinition('ConstraintDefinition')).toBe(true)
    expect(isSysmlUsage('RequirementUsage')).toBe(true)
    expect(isSysmlUsage('ConstraintUsage')).toBe(true)
    expect(SYSML_KEYWORD.RequirementDefinition).toBe('requirement def')
    expect(SYSML_KEYWORD.ConstraintUsage).toBe('constraint')
  })

  it('keep a short name, a doc, a subject, attributes and require and assume constraints; a constraint its expression', () => {
    const requirement = tidySysmlElement({
      metaclass: 'RequirementDefinition',
      shortName: " <'R1'> ",
      doc: ' The mass shall be low. ',
      subject: { name: 'v', type: 'Vehicle' },
      attributes: [{ name: 'limit', type: 'Real' }],
      require: [{ expression: '{ v.mass <= limit }' }, { name: '' }],
      assume: [{ name: 'fuelled', type: 'Fuelled' }],
      expression: 'x',
    })
    expect(requirement).toEqual({
      metaclass: 'RequirementDefinition',
      shortName: 'R1',
      doc: 'The mass shall be low.',
      subject: { name: 'v', type: 'Vehicle' },
      attributes: [{ name: 'limit', type: 'Real' }],
      require: [{ expression: 'v.mass <= limit' }],
      assume: [{ name: 'fuelled', type: 'Fuelled' }],
    })
    expect(tidySysmlElement({ metaclass: 'RequirementUsage', type: 'MassLimit', subject: { name: '' } })).toEqual({ metaclass: 'RequirementUsage', type: 'MassLimit' })
    expect(tidySysmlElement({ metaclass: 'ConstraintDefinition', expression: ' { x > 0 } ', subject: { name: 'v' } })).toEqual({ metaclass: 'ConstraintDefinition', expression: 'x > 0' })
    expect(tidySysmlElement({ metaclass: 'ConstraintUsage', type: 'C', expression: 'x\n  > 0' })).toEqual({ metaclass: 'ConstraintUsage', type: 'C', expression: 'x\n  > 0' })
    // A part has none of them.
    expect(tidySysmlElement({ metaclass: 'PartDefinition', subject: { name: 'v' }, require: [{ expression: 'x' }], expression: 'y' })).toEqual({ metaclass: 'PartDefinition' })
  })

  it('check only the form of these parts, saying which metaclasses have them', () => {
    expect(sysmlElementProblem({ metaclass: 'RequirementUsage', subject: { name: 'v' }, require: [{ expression: 'x > 0' }] })).toBeUndefined()
    // Requirements first; the cases of a later slice (SysML 7/10) have a subject too.
    expect(sysmlElementProblem({ metaclass: 'PartDefinition', subject: { name: 'v' } })).toMatch(/^only a requirement definition or (.* or )?a requirement usage( or .*)? has a subject$/)
    expect(sysmlElementProblem({ metaclass: 'PartUsage', expression: 'x' })).toBe('only a constraint definition or a constraint usage has an expression')
    expect(sysmlElementProblem({ metaclass: 'RequirementUsage', subject: { type: 'Vehicle' } })).toBe('its subject has no name')
    expect(sysmlElementProblem({ metaclass: 'RequirementUsage', require: [{}] })).toBe('a require constraint says nothing')
    expect(sysmlElementProblem({ metaclass: 'RequirementUsage', assume: 'x' })).toBe('its assume constraints are no list')
    expect(sysmlElementProblem({ metaclass: 'ConstraintUsage', expression: ' ' })).toBe('its expression is empty')
  })

  it('write a constraint of a requirement as a row, and read it back', () => {
    expect(printSysmlConstraint({ expression: 'mass <= 2000' })).toBe('{ mass <= 2000 }')
    expect(printSysmlConstraint({ name: 'fuelled', type: 'Fuelled' })).toBe('fuelled : Fuelled')
    expect(printSysmlConstraint({ name: 'c', type: 'C', expression: 'x > 0' })).toBe('c : C { x > 0 }')
    expect(parseSysmlConstraint('{ mass <= 2000 }')).toEqual({ expression: 'mass <= 2000' })
    expect(parseSysmlConstraint('c : C { x > 0 }')).toEqual({ name: 'c', type: 'C', expression: 'x > 0' })
    expect(parseSysmlConstraint('mass <= 2000')).toEqual({ expression: 'mass <= 2000' })
    expect(parseSysmlConstraint('  ')).toBeUndefined()
    const row = fc.record({ name: fc.constantFrom('c', 'fuelled'), type: fc.constantFrom('C', 'ISQ::Mass'), expression: fc.constantFrom('x > 0', 'a.b == c', 'f(x) <= 2 [kg]') }, { requiredKeys: [] })
    fc.assert(fc.property(row, (constraint) => {
      const printed = printSysmlConstraint(constraint)
      if (printed === '') return
      expect(parseSysmlConstraint(printed)).toEqual(constraint)
    }))
  })

  it('show the id before the name, and the compartments a requirement and a constraint have', () => {
    const requirement: SysmlElement = {
      metaclass: 'RequirementUsage',
      shortName: 'R1.1',
      type: 'MassLimit',
      doc: 'Light.',
      subject: { name: 'v', type: 'Vehicle' },
      attributes: [{ name: 'limit', type: 'Real' }],
      require: [{ expression: 'v.mass <= limit' }],
      assume: [{ name: 'fuelled' }],
    }
    expect(sysmlTitle('massLimit', requirement)).toBe('<R1.1> massLimit : MassLimit')
    expect(sysmlTitle('Vehicle', { metaclass: 'PartDefinition', shortName: 'V' })).toBe('Vehicle')
    expect(sysmlCompartmentsOf(requirement)).toEqual([
      { name: 'doc', rows: ['Light.'] },
      { name: 'subject', rows: ['v : Vehicle'] },
      { name: 'attributes', rows: ['limit : Real'] },
      { name: 'require constraints', rows: ['{ v.mass <= limit }'] },
      { name: 'assume constraints', rows: ['fuelled'] },
    ])
    expect(sysmlCompartmentsOf({ metaclass: 'ConstraintDefinition', doc: 'Positive.', expression: 'x > 0' })).toEqual([
      { name: 'doc', rows: ['Positive.'] },
      { name: 'expression', rows: ['{ x > 0 }'] },
    ])
    // A part's doc is no compartment: the general view of SysML 1/10 stays as it is.
    expect(sysmlCompartmentsOf({ metaclass: 'PartDefinition', doc: 'A car.', attributes: [{ name: 'mass' }] })).toEqual([{ name: 'attributes', rows: ['mass'] }])
  })

  it('keep the stakeholders, the concerns and what they frame as rows of compartments, checked for their form only', () => {
    const safety = tidySysmlElement({
      metaclass: 'RequirementDefinition',
      subject: { name: 'v', type: 'Vehicle' },
      stakeholders: [{ name: 'se', type: "'Systems Engineer'" }, { name: ' ' }],
      concerns: [{ name: 'noise', type: 'Noise', multiplicity: '0..1' }],
      frames: [" 'system breakdown' ", '', 'Concerns::modularity'],
    })
    expect(safety).toEqual({
      metaclass: 'RequirementDefinition',
      subject: { name: 'v', type: 'Vehicle' },
      stakeholders: [{ name: 'se', type: "'Systems Engineer'" }],
      concerns: [{ name: 'noise', type: 'Noise', multiplicity: '0..1' }],
      frames: ["'system breakdown'", 'Concerns::modularity'],
    })
    expect(sysmlCompartmentsOf(safety!)).toEqual([
      { name: 'subject', rows: ['v : Vehicle'] },
      { name: 'stakeholders', rows: ["se : 'Systems Engineer'"] },
      { name: 'concerns', rows: ['noise : Noise[0..1]'] },
      { name: 'frames', rows: ["'system breakdown'", 'Concerns::modularity'] },
    ])
    expect(sysmlElementProblem(safety)).toBeUndefined()
    expect(sysmlElementProblem({ metaclass: 'RequirementUsage', stakeholders: [{ type: 'S' }] })).toBe('a stakeholder has no name')
    expect(sysmlElementProblem({ metaclass: 'RequirementUsage', frames: ['a', ' '] })).toBe('a frame is empty')
    expect(sysmlElementProblem({ metaclass: 'ConstraintUsage', frames: ['a'] })).toMatch(/^only a requirement definition or (.* or )?a requirement usage( or .*)? frames concerns$/)
    // A constraint has none of these.
    expect(tidySysmlElement({ metaclass: 'ConstraintUsage', stakeholders: [{ name: 's' }], frames: ['c'] })).toEqual({ metaclass: 'ConstraintUsage' })
  })
})

describe('concern defs, concerns and viewpoints in the layer of SysML', () => {
  it('are boxes, definitions and usages, with their keywords, keeping the rows a requirement keeps', () => {
    for (const metaclass of ['ConcernDefinition', 'ConcernUsage', 'ViewpointDefinition', 'ViewpointUsage']) expect(SYSML_METACLASSES).toContain(metaclass)
    expect(isSysmlDefinition('ConcernDefinition')).toBe(true)
    expect(isSysmlDefinition('ViewpointDefinition')).toBe(true)
    expect(isSysmlUsage('ConcernUsage')).toBe(true)
    expect(isSysmlUsage('ViewpointUsage')).toBe(true)
    expect(SYSML_KEYWORD.ConcernDefinition).toBe('concern def')
    expect(SYSML_KEYWORD.ViewpointUsage).toBe('viewpoint')
    const viewpoint = tidySysmlElement({
      metaclass: 'ViewpointUsage',
      shortName: 'VP1',
      type: 'StructureViewpoint',
      stakeholders: [{ name: 'se', type: "'Systems Engineer'" }],
      concerns: [{ name: 'noise', type: 'Noise' }],
      frames: ['modularity'],
      expression: 'x',
    })
    expect(viewpoint).toEqual({ metaclass: 'ViewpointUsage', shortName: 'VP1', type: 'StructureViewpoint', stakeholders: [{ name: 'se', type: "'Systems Engineer'" }], concerns: [{ name: 'noise', type: 'Noise' }], frames: ['modularity'] })
    expect(sysmlTitle('structure', viewpoint!)).toBe('<VP1> structure : StructureViewpoint')
    expect(sysmlCompartmentsOf(viewpoint!)).toEqual([
      { name: 'stakeholders', rows: ["se : 'Systems Engineer'"] },
      { name: 'concerns', rows: ['noise : Noise'] },
      { name: 'frames', rows: ['modularity'] },
    ])
    expect(sysmlCompartmentsOf({ metaclass: 'ConcernDefinition', doc: 'Modular.', stakeholders: [{ name: 'se' }] })).toEqual([
      { name: 'doc', rows: ['Modular.'] },
      { name: 'stakeholders', rows: ['se'] },
    ])
    expect(sysmlElementProblem({ metaclass: 'ConcernUsage', frames: ['a', ' '] })).toBe('a frame is empty')
  })

  it('may be what a satisfy ends at: SysML\'s concern and viewpoint are requirements', () => {
    let ws = box(emptyWorkspace(), 'view', { metaclass: 'PartUsage' })
    ws = box(ws, 'structure', { metaclass: 'ViewpointUsage' })
    ws = box(ws, 'modularity', { metaclass: 'ConcernDefinition' })
    ws = line(ws, 'view', 'structure', 'Satisfy')
    ws = line(ws, 'view', 'modularity', 'Verify')
    expect(said(ws)).toEqual([])
  })
})

describe('the lines of requirements', () => {
  it('are satisfy, verify, derivation and refinement, a trace being a dependency', () => {
    for (const metaclass of ['Satisfy', 'Verify', 'Derivation', 'Refinement']) {
      expect(SYSML_CONNECTION_METACLASSES).toContain(metaclass)
      expect(tidySysmlConnection({ metaclass })).toEqual({ metaclass })
    }
    expect(SYSML_CONNECTION_METACLASSES).not.toContain('Trace')
  })

  it('are a require and an assume with a multiplicity of their own, checked for its form only (#103)', () => {
    expect(SYSML_CONNECTION_METACLASSES).toContain('Assume')
    expect(tidySysmlConnection({ metaclass: 'Require', multiplicity: ' [0..*] ' })).toEqual({ metaclass: 'Require', multiplicity: '0..*' })
    expect(tidySysmlConnection({ metaclass: 'Assume', multiplicity: '' })).toEqual({ metaclass: 'Assume' })
    expect(tidySysmlConnection({ metaclass: 'Satisfy', multiplicity: '1' })).toEqual({ metaclass: 'Satisfy' })
    expect(sysmlConnectionProblem({ metaclass: 'Assume', multiplicity: '0..*' })).toBeUndefined()
    // A connection end keeps one too (#103's junctions): neither check refuses the other's.
    expect(sysmlConnectionProblem({ metaclass: 'Require', multiplicity: '1' })).toBeUndefined()
    expect(sysmlConnectionProblem({ metaclass: 'EndFeatureMembership', targetChain: 'a.x', multiplicity: '1' })).toBeUndefined()
    expect(sysmlConnectionProblem({ metaclass: 'Satisfy', multiplicity: '1' })).toBe('only a connection end, a require or an assume has a multiplicity')
    expect(sysmlConnectionProblem({ metaclass: 'Require', multiplicity: ' ' })).toBe('its multiplicity is empty')
    expect(sysmlLineKeyword({ metaclass: 'Assume', multiplicity: '1' })).toBe('«assume» [1]')
  })

  it('keep a require or assume constraint that says more as written, its row what follows the keyword (#103)', () => {
    expect(printSysmlConstraint({ name: 'g', written: 'require #goal g;' })).toBe('#goal g')
    expect(printSysmlConstraint({ name: 'c5', written: 'require constraint c5 :>> c {\n    doc /* C. */\n}' })).toBe('c5 :>> c { … }')
    expect(tidySysmlElement({ metaclass: 'RequirementUsage', assume: [{ name: 'g', written: ' assume #goal g; ' }] })).toEqual({ metaclass: 'RequirementUsage', assume: [{ name: 'g', written: 'assume #goal g;' }] })
    expect(sysmlElementProblem({ metaclass: 'RequirementUsage', require: [{ written: 'require #goal g;' }] })).toBeUndefined()
    expect(sysmlElementProblem({ metaclass: 'RequirementUsage', require: [{ name: 'g', written: ' ' }] })).toBe('a require constraint is written as nothing')
  })

  it('say their keyword on the line', () => {
    expect(sysmlLineKeyword({ metaclass: 'Satisfy' })).toBe('«satisfy»')
    expect(sysmlLineKeyword({ metaclass: 'Verify' })).toBe('«verify»')
    expect(sysmlLineKeyword({ metaclass: 'Derivation' })).toBe('«derivation»')
    expect(sysmlLineKeyword({ metaclass: 'Refinement' })).toBe('«refinement»')
    expect(sysmlLineKeyword({ metaclass: 'Specialization' })).toBeUndefined()
    expect(sysmlLineKeyword(undefined)).toBeUndefined()
  })
})

/** Two requirements, one nested in the other, a part that satisfies the first and one that verifies it. */
function requirements(): Workspace {
  let ws = box(emptyWorkspace(), 'vehicle', { metaclass: 'PartUsage' })
  ws = box(ws, 'massTest', { metaclass: 'PartUsage' })
  ws = box(ws, 'massLimit', { metaclass: 'RequirementUsage', shortName: 'R1', doc: 'Light.' })
  ws = box(ws, 'power', { metaclass: 'RequirementDefinition', shortName: 'R2' })
  ws = ensureViewInside(ws, 'massLimit')
  ws = box(ws, 'fuelLimit', { metaclass: 'RequirementUsage', shortName: 'R1.1', doc: 'Two\nlines.' }, 'inside-massLimit')
  ws = line(ws, 'vehicle', 'massLimit', 'Satisfy')
  ws = line(ws, 'massTest', 'massLimit', 'Verify')
  return ws
}

describe('the grid of requirements', () => {
  it('lists every requirement, an owner before what is nested in it, with what satisfies and verifies it', () => {
    const ws = requirements()
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(sysmlRequirements(ws)).toEqual([
      { id: 'massLimit', shortName: 'R1', name: 'massLimit', metaclass: 'RequirementUsage', text: 'Light.', depth: 0, satisfiedBy: [{ id: 'vehicle', name: 'vehicle' }], verifiedBy: [{ id: 'massTest', name: 'massTest' }] },
      { id: 'fuelLimit', shortName: 'R1.1', name: 'fuelLimit', metaclass: 'RequirementUsage', text: 'Two\nlines.', parent: 'massLimit', depth: 1, satisfiedBy: [], verifiedBy: [] },
      { id: 'power', shortName: 'R2', name: 'power', metaclass: 'RequirementDefinition', depth: 0, satisfiedBy: [], verifiedBy: [] },
    ])
  })

  it('is empty without requirements', () => {
    expect(sysmlRequirements(emptyWorkspace())).toEqual([])
  })
})

describe('the hint about the ends of a satisfy, a verify and a derivation', () => {
  it('says when a satisfy or a verify ends at no requirement, and nothing when it does', () => {
    let ws = requirements()
    expect(said(ws)).toEqual([])
    ws = line(ws, 'massTest', 'vehicle', 'Satisfy')
    ws = line(ws, 'vehicle', 'massTest', 'Verify')
    expect(said(ws)).toEqual([
      "Satisfy 'massTest' to 'vehicle' ends at Part 'vehicle', which is no requirement: SysML's satisfy ends at a requirement",
      "Verify 'vehicle' to 'massTest' ends at Part 'massTest', which is no requirement: SysML's verify ends at a requirement",
    ])
  })

  it('says when a derivation starts or ends at no requirement', () => {
    let ws = requirements()
    ws = line(ws, 'vehicle', 'massLimit', 'Derivation')
    ws = line(ws, 'fuelLimit', 'massLimit', 'Derivation', 'inside-massLimit')
    expect(said(ws)).toEqual(["Derivation 'vehicle' to 'massLimit' starts at Part 'vehicle', which is no requirement: SysML derives a requirement from a requirement"])
  })
})
