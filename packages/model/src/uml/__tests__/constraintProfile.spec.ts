import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addConstraint, addObject, applyEvent, checkWorkspace, emptyWorkspace, findViewInside, profilesOf } from '../../index'
import type { UmlElement, Workspace } from '../../index'
// OCL's parser and evaluator, an entry of their own (J72), in place for the profile's hints.
import { checkConstraints } from '../../oclEntry'

// The constraints of a stereotype (UML 10/15 on UML 15/15's hook): a constraint on a stereotype's
// box is its constraint (`UmlStereotype.constraints`), checked on each box the stereotype is applied
// to, as one of a profile's hints. `self` is the stereotype's instance: its tags, and the box as
// `base_<Metaclass>`.

const L = ROOT_VIEW_ID

/** «Entity» extends Class with `table: String` and `rows: Integer`, its constraint on its box. */
function persistence(specification: string): Workspace {
  let ws = applyEvent(emptyWorkspace(), {
    type: 'stereotypeDefined',
    profile: 'Persistence',
    stereotype: 'Entity',
    extends: ['Class'],
    tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer' }],
  })
  const profile = ws.model.objects.find((o) => o.uml?.metaclass === 'Profile')!
  const entity = ws.model.objects.find((o) => o.uml?.metaclass === 'Stereotype')!
  return addConstraint(ws, findViewInside(ws, profile.id)!.id, entity.id, specification)
}
const withBox = (ws: Workspace, name: string, uml: UmlElement) => addObject(ws, L, 'box', name, { uml })
const said = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.rule === 'uml.stereotype-constraint').map((hint) => `${hint.severity} ${ws.model.objects.find((o) => o.id === hint.element.id)?.name}: ${hint.message}`)

describe('the constraints of a stereotype', () => {
  it('are the specifications of the constraints on its box', () => {
    const ws = persistence("inv: self.rows >= 0 and self.base_Class.name <> ''")
    expect(profilesOf(ws)[0]!.stereotypes[0]!.constraints).toEqual(["inv: self.rows >= 0 and self.base_Class.name <> ''"])
  })

  it('are checked on each box with the stereotype: its tags typed, the box as base_Class, a hint where it breaks and information where it cannot be decided', () => {
    let ws = persistence("inv: self.rows >= 0 and self.base_Class.name <> ''")
    ws = withBox(ws, 'Order', { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders', rows: '12' } } })
    ws = withBox(ws, 'Line', { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { rows: '-3' } } })
    ws = withBox(ws, 'Draft', { metaclass: 'Class', stereotypes: ['Entity'] })
    ws = withBox(ws, 'Plain', { metaclass: 'Class' })
    expect(said(ws)).toEqual([
      "warning Line: Class 'Line' breaks an invariant of «Entity»: self.rows >= 0 and self.base_Class.name <> ''",
      "info Draft: Class 'Draft' cannot be checked against an invariant of «Entity», self.rows >= 0 and self.base_Class.name <> '': self.rows has no value",
    ])
  })

  it('read a box\'s own properties through the stereotype too: self.name is the box\'s name', () => {
    let ws = persistence('inv: self.name.size() > 2')
    ws = withBox(ws, 'Ox', { metaclass: 'Class', stereotypes: ['Entity'] })
    expect(said(ws)).toEqual(["warning Ox: Class 'Ox' breaks an invariant of «Entity»: self.name.size() > 2"])
  })

  it('say nothing when the constraint does not parse: its note has that hint', () => {
    let ws = persistence('inv: self.rows >=')
    ws = withBox(ws, 'Order', { metaclass: 'Class', stereotypes: ['Entity'] })
    expect(said(ws)).toEqual([])
    expect(checkWorkspace(ws).some((hint) => hint.rule === 'ocl.syntax')).toBe(true)
  })
})

// #44: a definition with a stereotype as its context (OCL 2.4, 7.4.4) is a feature of the
// stereotype's instance, read by every constraint of the stereotype on each box it is applied to,
// with that instance as self: its tags, the box as base_<Metaclass>.
describe('the definitions of a stereotype', () => {
  /** «Entity» with a constraint on its box, then more on it. */
  const entity = (ws: Workspace) => ws.model.objects.find((o) => o.uml?.metaclass === 'Stereotype')!
  const more = (ws: Workspace, specification: string) => addConstraint(ws, findViewInside(ws, ws.model.objects.find((o) => o.uml?.metaclass === 'Profile')!.id)!.id, entity(ws).id, specification)
  const order = (ws: Workspace) => withBox(withBox(ws, 'Order', { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders', rows: '12' } } }), 'Draft', { metaclass: 'Class', stereotypes: ['Entity'] })

  it('are read by the constraints of the stereotype, on each box it is applied to, from its tags', () => {
    const ws = order(persistence('def: named : Boolean = table <> null\ninv stored: named'))
    expect(said(ws)).toEqual(["warning Draft: Class 'Draft' breaks the invariant stored of «Entity»: named"])
    // check_constraints says the same, per box.
    expect(checkConstraints(ws)[0]!.results.map((result) => [ws.model.objects.find((o) => o.id === result.element)!.name, result.outcome])).toEqual([
      ['Order', 'holds'],
      ['Draft', 'breaks'],
    ])
  })

  it('are read by another constraint of the stereotype too, an operation with its arguments', () => {
    let ws = persistence('def: wide(n : Integer) : Boolean = rows > n')
    ws = order(more(ws, 'inv narrow: not wide(10)'))
    expect(said(ws)).toEqual([
      "warning Order: Class 'Order' breaks the invariant narrow of «Entity»: not wide(10)",
      "info Draft: Class 'Draft' cannot be checked against the invariant narrow of «Entity», not wide(10): rows has no value",
    ])
  })

  it('may not take the name of a tag: the tag is read, and its note says so', () => {
    let ws = persistence("def: table : String = 'other'")
    ws = order(more(ws, "inv: table = 'orders'"))
    const note = ws.model.objects.find((o) => o.uml?.specification === "def: table : String = 'other'")!
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'ocl.definition').map((hint) => [hint.element.id, hint.message])).toEqual([
      [note.id, "Constraint 'table' defines table, which Stereotype 'Entity' has: a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)"],
    ])
    // Order's table is 'orders', as the tag says, not 'other': it holds there.
    expect(said(ws)).toEqual(["warning Draft: Class 'Draft' breaks an invariant of «Entity»: table = 'orders'"])
  })
})
