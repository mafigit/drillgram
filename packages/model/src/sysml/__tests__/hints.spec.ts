import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  SYSML_LIBRARY_PACKAGES,
  SYSML_RULES,
  addObject,
  bookshopExample,
  checkWorkspace,
  connect,
  editObject,
  emptyWorkspace,
  ensureViewInside,
  importDiagram,
  ruleSetsOf,
  sysmlEndRule,
  validateWorkspace,
} from '../../index'
import type { RuleSet, SysmlConnection, SysmlElement, Workspace } from '../../index'
import { readSysmlDiagram } from '../text/index'

// SysML's rule set (SysML 9/10): SysML v2's rules as hints, on the engine of #24. It checks only
// the boxes that carry `sysml` data and the lines between two of them, and refuses nothing.

const L = ROOT_VIEW_ID
const sysml = (ws: Workspace, name: string, element: SysmlElement, view = L) => addObject(ws, view, 'box', name, { sysml: element })
const line = (ws: Workspace, from: string, to: string, metaclass: SysmlConnection['metaclass'], view = L) => connect(ws, view, from, to, undefined, undefined, { metaclass })
const PART_DEF: SysmlElement = { metaclass: 'PartDefinition' }
/** What SysML's hints say, one line each. */
const said = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.ruleSet === 'sysml').map((hint) => hint.message)
/** Which of SysML's rules spoke about what: `sysml.redefinition c3`. */
const spoken = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.ruleSet === 'sysml').map((hint) => `${hint.rule} ${hint.element.id}`)

/** Part defs Vehicle (attribute mass : Real) and Engine; inside Vehicle, the part engine : Engine. */
function vehicles(): Workspace {
  let ws = sysml(emptyWorkspace(), 'Vehicle', { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }] })
  ws = sysml(ws, 'Engine', PART_DEF)
  ws = ensureViewInside(ws, 'Vehicle')
  return sysml(ws, 'engine', { metaclass: 'PartUsage', type: 'Engine' }, 'inside-Vehicle')
}

describe('the rule set of SysML', () => {
  it('is on while a box carries SysML data, and off for a workspace without any', () => {
    expect(SYSML_RULES).toMatchObject({ id: 'sysml', name: 'SysML' })
    expect(ruleSetsOf(vehicles())).toEqual([{ id: 'sysml', name: 'SysML', on: true }])
    expect(ruleSetsOf(bookshopExample()).map((set) => set.id)).toEqual(['c4'])
  })

  it('has nothing but a quiet word about a well-formed model, whatever plain boxes and lines stand beside it', () => {
    const boxes = fc.array(fc.string({ minLength: 1, maxLength: 8 }), { minLength: 1, maxLength: 6 })
    const ends = fc.array(fc.tuple(fc.nat(), fc.nat(), fc.constantFrom('Specialization', 'Redefinition', 'FeatureTyping') as fc.Arbitrary<SysmlConnection['metaclass']>), { maxLength: 10 })
    fc.assert(
      fc.property(boxes, ends, (names, lines) => {
        let ws = vehicles()
        for (const name of names) ws = addObject(ws, L, 'box', `Box ${name}`)
        const modelled = ['Vehicle', 'Engine']
        const plain = ws.model.objects.map((o) => o.id).filter((id) => id.startsWith('Box'))
        // Lines between a plain box and anything, of any SysML metaclass: no hint about them.
        for (const [a, b, metaclass] of lines) ws = line(ws, plain[a % plain.length]!, [...modelled, ...plain][b % (modelled.length + plain.length)]!, metaclass)
        expect(said(ws)).toEqual(["Attribute 'mass' of Part def 'Vehicle' is typed by 'Real', from the standard library (ScalarValues), not checked"])
      }),
    )
  })

  it('never refuses: a model full of hints is a valid workspace', () => {
    let ws = vehicles()
    ws = sysml(ws, 'wheels', { metaclass: 'PartUsage', type: 'Wheel', multiplicity: '5..2' })
    ws = line(line(ws, 'Vehicle', 'Engine', 'Specialization'), 'Engine', 'Vehicle', 'Specialization')
    expect(said(ws).length).toBeGreaterThan(2)
    expect(() => validateWorkspace(ws)).not.toThrow()
  })
})

describe('a name that resolves to nothing in the workspace', () => {
  it('is not found, on a usage and on a feature of a compartment', () => {
    let ws = vehicles()
    ws = sysml(ws, 'motor', { metaclass: 'PartUsage', type: 'Moter' })
    ws = sysml(ws, 'Car', { metaclass: 'PartDefinition', attributes: [{ name: 'colour', type: 'Colr' }], ports: [{ name: 'fuel', type: 'FuelPort' }] })
    expect(said(ws)).toEqual([
      "Attribute 'mass' of Part def 'Vehicle' is typed by 'Real', from the standard library (ScalarValues), not checked",
      "Part 'motor' is typed by 'Moter', which is not found: nothing in the workspace has that name",
      "Attribute 'colour' of Part def 'Car' is typed by 'Colr', which is not found: nothing in the workspace has that name",
      "Port 'fuel' of Part def 'Car' is typed by 'FuelPort', which is not found: nothing in the workspace has that name",
    ])
    expect(checkWorkspace(ws).find((hint) => hint.element.id === 'motor')).toMatchObject({ rule: 'sysml.name-not-found', severity: 'warning', element: { kind: 'object', id: 'motor' } })
    // Fixing the name in the form clears it.
    const fixed = editObject(ws, 'motor', 'motor', { sysml: { metaclass: 'PartUsage', type: 'Engine' } })
    expect(spoken(fixed)).not.toContain('sysml.name-not-found motor')
  })

  it('resolves by a box\'s name or short name, and a qualified name along its owners', () => {
    let ws = sysml(emptyWorkspace(), 'Vehicles', { metaclass: 'Package' })
    ws = ensureViewInside(ws, 'Vehicles')
    ws = sysml(ws, 'Engine', { metaclass: 'PartDefinition', shortName: 'E' }, 'inside-Vehicles')
    ws = sysml(ws, 'a', { metaclass: 'PartUsage', type: 'Engine' })
    ws = sysml(ws, 'b', { metaclass: 'PartUsage', type: 'E' })
    ws = sysml(ws, 'c', { metaclass: 'PartUsage', type: 'Vehicles::Engine' })
    ws = sysml(ws, 'd', { metaclass: 'PartUsage', type: "'Vehicles'::'Engine'" })
    // A qualified name whose owners are not those: not found.
    ws = sysml(ws, 'e', { metaclass: 'PartUsage', type: 'Trucks::Engine' })
    expect(said(ws)).toEqual(["Part 'e' is typed by 'Trucks::Engine', which is not found: nothing in the workspace has that name"])
  })

  it('is quiet about a name of the standard library: a package of it, or a scalar value type', () => {
    let ws = sysml(emptyWorkspace(), 'Vehicle', {
      metaclass: 'PartDefinition',
      attributes: [{ name: 'mass', type: 'ISQ::MassValue' }, { name: 'length', type: 'SI::m' }, { name: 'count', type: 'Integer' }, { name: 'ok', type: 'ScalarValues::Boolean' }],
    })
    ws = sysml(ws, 'speed', { metaclass: 'AttributeUsage', type: 'ISQBase::SpeedValue' })
    expect(said(ws)).toEqual([
      "Attribute 'mass' of Part def 'Vehicle' is typed by 'ISQ::MassValue', from the standard library (ISQ), not checked",
      "Attribute 'length' of Part def 'Vehicle' is typed by 'SI::m', from the standard library (SI), not checked",
      "Attribute 'count' of Part def 'Vehicle' is typed by 'Integer', from the standard library (ScalarValues), not checked",
      "Attribute 'ok' of Part def 'Vehicle' is typed by 'ScalarValues::Boolean', from the standard library (ScalarValues), not checked",
      "Attribute 'speed' is typed by 'ISQBase::SpeedValue', from the standard library (ISQBase), not checked",
    ])
    expect(checkWorkspace(ws).every((hint) => hint.rule === 'sysml.library-name' && hint.severity === 'info')).toBe(true)
    // A box of the workspace of that name wins over the library.
    expect(said(sysml(ws, 'Integer', { metaclass: 'AttributeDefinition' }))).not.toContain("Attribute 'count' of Part def 'Vehicle' is typed by 'Integer', from the standard library (ScalarValues), not checked")
  })

  it('takes a name its owners import from the standard library as the library\'s: a member by its name, any name of a package imported whole', () => {
    // As a model kept in files names the library's quantities: `private import ISQBase::MassValue;` in its package, kept as text.
    let ws = sysml(emptyWorkspace(), 'Vehicles', { metaclass: 'Package', unmapped: ['private import ISQBase::MassValue;', 'public import ISQ::*;', "import 'SI'::**;"] })
    ws = ensureViewInside(ws, 'Vehicles')
    ws = sysml(ws, 'Vehicle', { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'MassValue' }, { name: 'length', type: 'LengthValue' }, { name: 'unit', type: 'm' }] }, 'inside-Vehicles')
    // Deeper in: the owners' imports go along, however far out.
    ws = ensureViewInside(ws, 'Vehicle')
    ws = sysml(ws, 'speed', { metaclass: 'AttributeUsage', type: 'SpeedValue' }, 'inside-Vehicle')
    // A member imported by its name is that package's; any other name, of every package imported whole.
    expect(said(ws)).toEqual([
      "Attribute 'mass' of Part def 'Vehicle' is typed by 'MassValue', from the standard library (ISQBase), not checked",
      "Attribute 'length' of Part def 'Vehicle' is typed by 'LengthValue', from the standard library (ISQ or SI), not checked",
      "Attribute 'unit' of Part def 'Vehicle' is typed by 'm', from the standard library (ISQ or SI), not checked",
      "Attribute 'speed' is typed by 'SpeedValue', from the standard library (ISQ or SI), not checked",
    ])
  })

  it('still finds nothing for a name no import gives: another member, a package not of the library, a box outside the importing package', () => {
    let ws = sysml(emptyWorkspace(), 'Vehicles', { metaclass: 'Package', unmapped: ['private import ISQBase::MassValue;', 'private import Spares::*;', 'doc /* imports ISQ::* in words only */'] })
    ws = ensureViewInside(ws, 'Vehicles')
    ws = sysml(ws, 'Vehicle', { metaclass: 'PartDefinition', attributes: [{ name: 'length', type: 'LengthValue' }] }, 'inside-Vehicles')
    ws = sysml(ws, 'Truck', { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'MassValue' }] })
    expect(said(ws)).toEqual([
      "Attribute 'length' of Part def 'Vehicle' is typed by 'LengthValue', which is not found: nothing in the workspace has that name",
      "Attribute 'mass' of Part def 'Truck' is typed by 'MassValue', which is not found: nothing in the workspace has that name",
    ])
  })

  it('looks among the imports of owners that run round, each once: a part inside Car whose line says that it owns Car', () => {
    const inCar = (unmapped: string[]) => {
      let ws = sysml(emptyWorkspace(), 'Car', { metaclass: 'PartDefinition', unmapped })
      ws = ensureViewInside(ws, 'Car')
      ws = sysml(ws, 'engine', { metaclass: 'PartUsage', type: 'MassValue' }, 'inside-Car')
      return { ...ws, model: { ...ws.model, connections: [{ id: 'round', from: 'engine', to: 'Car', sysml: { metaclass: 'FeatureMembership' as const } }] } }
    }
    expect(said(inCar(['private import ISQ::*;']))).toContain("Part 'engine' is typed by 'MassValue', from the standard library (ISQ), not checked")
    expect(said(inCar([]))).toContain("Part 'engine' is typed by 'MassValue', which is not found: nothing in the workspace has that name")
  })

  it('takes the imports at the top of an imported text as every box\'s of that text', () => {
    const text = 'private import ISQ::*;\npart def Vehicle {\n    attribute mass : MassValue;\n}\n'
    const ws = importDiagram(emptyWorkspace(), L, readSysmlDiagram(text).diagram)
    expect(said(ws)).toEqual(["Attribute 'mass' of Part def 'Vehicle' is typed by 'MassValue', from the standard library (ISQ), not checked"])
  })

  it('knows the packages of the standard library by name only', () => {
    for (const name of ['ScalarValues', 'ISQ', 'SI', 'ScalarFunctions', 'Base', 'Links', 'Occurrences', 'Objects', 'Items', 'Parts', 'Ports', 'Actions', 'States', 'Requirements', 'Quantities', 'MeasurementReferences', 'USCustomaryUnits']) {
      expect(SYSML_LIBRARY_PACKAGES).toContain(name)
    }
    expect(said(sysml(emptyWorkspace(), 'x', { metaclass: 'PartUsage', type: 'Vehicles::Engine' }))).toEqual(["Part 'x' is typed by 'Vehicles::Engine', which is not found: nothing in the workspace has that name"])
  })
})

describe('a usage typed by what it cannot be typed by', () => {
  it('says a usage typed by a usage, or by a definition of the wrong kind, by name or by a line', () => {
    let ws = vehicles()
    ws = sysml(ws, 'FuelPort', { metaclass: 'PortDefinition' })
    ws = sysml(ws, 'Payload', { metaclass: 'ItemDefinition' })
    ws = sysml(ws, 'tank', { metaclass: 'PartUsage', type: 'FuelPort' })
    ws = sysml(ws, 'spare', { metaclass: 'PartUsage', type: 'engine' })
    // An item may be typed by a part def (a part is an item), an attribute only by an attribute def.
    ws = sysml(ws, 'cargo', { metaclass: 'ItemUsage', type: 'Engine' })
    ws = sysml(ws, 'load', { metaclass: 'ItemUsage', type: 'Payload' })
    ws = sysml(ws, 'Vehicles', { metaclass: 'Package' })
    ws = sysml(ws, 'weight', { metaclass: 'AttributeUsage', type: 'Vehicles' })
    ws = sysml(ws, 'Car', { metaclass: 'PartDefinition', ports: [{ name: 'fuel', type: 'Payload' }], attributes: [{ name: 'size', type: 'Engine' }] })
    ws = sysml(ws, 'gauge', { metaclass: 'PortUsage' })
    ws = line(ws, 'gauge', 'Payload', 'FeatureTyping')
    expect(said(ws).filter((message) => !message.includes('standard library'))).toEqual([
      "Part 'tank' is typed by Port def 'FuelPort': SysML types a part by a part definition",
      "Part 'spare' is typed by Part 'engine', a usage: SysML types a usage by a definition",
      "Attribute 'weight' is typed by Package 'Vehicles': SysML types an attribute by an attribute definition",
      "Attribute 'size' of Part def 'Car' is typed by Part def 'Engine': SysML types an attribute by an attribute definition",
      "Port 'fuel' of Part def 'Car' is typed by Item def 'Payload': SysML types a port by a port definition",
      "Port 'gauge' is typed by Item def 'Payload': SysML types a port by a port definition",
    ])
    expect(checkWorkspace(ws).find((hint) => hint.element.kind === 'connection')).toMatchObject({ rule: 'sysml.typing-kind', element: { kind: 'connection', id: 'c1' } })
  })

  it('takes a name that two boxes have as the one that fits', () => {
    let ws = sysml(emptyWorkspace(), 'Engine', PART_DEF)
    ws = sysml(ws, 'Engine', { metaclass: 'PortDefinition' })
    ws = sysml(ws, 'e', { metaclass: 'PartUsage', type: 'Engine' })
    ws = sysml(ws, 'p', { metaclass: 'PortUsage', type: 'Engine' })
    expect(said(ws)).toEqual([])
  })
})

describe('a multiplicity', () => {
  it('that does not parse or makes no sense, on a usage and on a feature', () => {
    let ws = sysml(emptyWorkspace(), 'Wheel', PART_DEF)
    ws = sysml(ws, 'wheels', { metaclass: 'PartUsage', type: 'Wheel', multiplicity: '5..2' })
    ws = sysml(ws, 'spares', { metaclass: 'PartUsage', type: 'Wheel', multiplicity: '1..' })
    ws = sysml(ws, 'Car', { metaclass: 'PartDefinition', attributes: [{ name: 'seats', multiplicity: '*..4' }, { name: 'doors', multiplicity: '-1' }] })
    expect(said(ws)).toEqual([
      "Part 'wheels' has the multiplicity '5..2', which makes no sense: SysML wants a lower bound no greater than the upper one",
      "Part 'spares' has the multiplicity '1..', which SysML cannot read: it writes one as 4, *, 0..1 or 1..*",
      "Attribute 'seats' of Part def 'Car' has the multiplicity '*..4', which SysML cannot read: it writes one as 4, *, 0..1 or 1..*",
      "Attribute 'doors' of Part def 'Car' has the multiplicity '-1', which SysML cannot read: it writes one as 4, *, 0..1 or 1..*",
    ])
    expect(checkWorkspace(ws)[0]).toMatchObject({ rule: 'sysml.multiplicity', severity: 'warning' })
  })

  it('that makes sense, or whose bound is an expression, is no hint', () => {
    let ws = sysml(emptyWorkspace(), 'Wheel', PART_DEF)
    for (const [at, multiplicity] of ['1', '4', '*', '0..1', '1..*', '0..*', '2..2', 'n', '0..wheelCount'].entries()) {
      ws = sysml(ws, `w${at}`, { metaclass: 'PartUsage', type: 'Wheel', multiplicity })
    }
    expect(said(ws)).toEqual([])
  })
})

describe('a redefinition', () => {
  /** Vehicle owns engine; Car owns motor, which redefines engine. */
  function redefined(): Workspace {
    let ws = vehicles()
    ws = sysml(ws, 'Car', PART_DEF)
    ws = ensureViewInside(ws, 'Car')
    ws = sysml(ws, 'motor', { metaclass: 'PartUsage', type: 'Engine' }, 'inside-Car')
    // Both drawn on the Overview to be joined.
    const placed = { ...ws, views: ws.views.map((view) => (view.id === L ? { ...view, positions: { ...view.positions, engine: { x: 0, y: 400 }, motor: { x: 300, y: 400 } } } : view)) }
    return line(placed, 'motor', 'engine', 'Redefinition')
  }

  it('of a feature the owner does not inherit', () => {
    const ws = redefined()
    expect(said(ws).slice(1)).toEqual([
      "Part 'motor' of Part def 'Car' redefines Part 'engine' of Part def 'Vehicle', which Part def 'Car' does not inherit: SysML redefines a feature of what the owner specializes",
    ])
    expect(spoken(ws).slice(1)).toEqual(['sysml.redefinition c1'])
  })

  it('is fine once the owner specializes, however far up, or is typed by, the feature\'s owner', () => {
    const ws = redefined()
    expect(spoken(line(ws, 'Car', 'Vehicle', 'Specialization')).slice(1)).toEqual([])
    let far = sysml(ws, 'Road', PART_DEF)
    far = line(line(far, 'Car', 'Road', 'Specialization'), 'Road', 'Vehicle', 'Specialization')
    expect(spoken(far).slice(1)).toEqual([])
    // A usage owns it: a part car : Vehicle inherits Vehicle's features.
    let usage = sysml(vehicles(), 'car', { metaclass: 'PartUsage', type: 'Vehicle' })
    usage = ensureViewInside(usage, 'car')
    usage = sysml(usage, 'motor', { metaclass: 'PartUsage' }, 'inside-car')
    usage = { ...usage, views: usage.views.map((view) => (view.id === L ? { ...view, positions: { ...view.positions, engine: { x: 0, y: 400 }, motor: { x: 300, y: 400 } } } : view)) }
    expect(spoken(line(usage, 'motor', 'engine', 'Redefinition')).slice(1)).toEqual([])
  })

  it('takes an owner drawn by a line of feature membership, and says one with no owner', () => {
    let ws = sysml(emptyWorkspace(), 'Vehicle', PART_DEF)
    ws = sysml(ws, 'Car', PART_DEF)
    ws = sysml(ws, 'engine', { metaclass: 'PartUsage' })
    ws = sysml(ws, 'motor', { metaclass: 'PartUsage' })
    ws = line(ws, 'Vehicle', 'engine', 'FeatureMembership')
    ws = line(ws, 'motor', 'engine', 'Redefinition')
    expect(said(ws)).toEqual(["Part 'motor' redefines Part 'engine' of Part def 'Vehicle', but has no owner to inherit it: SysML redefines a feature of what the owner specializes"])
    ws = line(ws, 'Car', 'motor', 'FeatureMembership')
    expect(said(ws)).toEqual(["Part 'motor' of Part def 'Car' redefines Part 'engine' of Part def 'Vehicle', which Part def 'Car' does not inherit: SysML redefines a feature of what the owner specializes"])
    expect(said(line(ws, 'Car', 'Vehicle', 'Specialization'))).toEqual([])
  })
})

describe('a cycle of specializations', () => {
  it('is said on every element in it, with the shortest way round', () => {
    let ws = sysml(sysml(sysml(emptyWorkspace(), 'A', PART_DEF), 'B', PART_DEF), 'C', PART_DEF)
    ws = line(line(line(ws, 'A', 'B', 'Specialization'), 'B', 'C', 'Specialization'), 'C', 'A', 'Specialization')
    expect(said(ws)).toEqual([
      "Part def 'A' specializes itself, through 'B' and 'C': SysML allows no cycle of specializations",
      "Part def 'B' specializes itself, through 'C' and 'A': SysML allows no cycle of specializations",
      "Part def 'C' specializes itself, through 'A' and 'B': SysML allows no cycle of specializations",
    ])
    expect(spoken(ws)).toEqual(['sysml.specialization-cycle A', 'sysml.specialization-cycle B', 'sysml.specialization-cycle C'])
    // A subsetting of usages counts too; one of itself is a cycle without a way round.
    let usages = sysml(emptyWorkspace(), 'x', { metaclass: 'PartUsage' })
    usages = { ...usages, model: { ...usages.model, connections: [{ id: 'self', from: 'x', to: 'x', sysml: { metaclass: 'Subsetting' } }] } }
    expect(said(usages)).toEqual(["Part 'x' specializes itself: SysML allows no cycle of specializations"])
  })
})

describe('the hook for a relationship whose ends must be of a kind (a later slice: satisfy, verify)', () => {
  it('says an end that is not what the relationship wants', () => {
    const rule = sysmlEndRule({ rule: 'sysml.test-end', metaclasses: ['Dependency'], end: 'to', accepts: (o) => o.sysml.metaclass === 'PartDefinition', wanted: 'part definition', why: 'a test wants one there' })
    let ws = sysml(sysml(sysml(emptyWorkspace(), 'a', { metaclass: 'PartUsage' }), 'B', PART_DEF), 'c', { metaclass: 'PartUsage' })
    ws = line(line(ws, 'a', 'B', 'Dependency'), 'a', 'c', 'Dependency')
    const set: RuleSet = { ...SYSML_RULES, id: 'sysml-test', rules: [rule] }
    expect(checkWorkspace(ws, [set]).map((hint) => [hint.rule, hint.element.id, hint.message])).toEqual([
      ['sysml.test-end', 'c2', "Dependency 'a' to 'c' ends at Part 'c', which is no part definition: a test wants one there"],
    ])
  })
})
