import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addConstraint,
  addObject,
  applyEvent,
  checkWorkspace,
  connect,
  constraintName,
  constraintText,
  emptyWorkspace,
  parseWorkspace,
  ruleSetsOf,
  serializeWorkspace,
  sticksOn,
  switchRuleSet,
  tidyUmlElement,
  umlElementProblem,
  validateWorkspace,
} from '../../index'
import type { UmlElement, Workspace, WorkspaceEvent } from '../../index'
// OCL's parser and evaluator are an entry of their own (J72): importing it puts them in place for the hints.
import { checkConstraints } from '../../oclEntry'

// OCL constraints (UML 10/15). A constraint is a sticky note with the metaclass Constraint: its OCL
// is `uml.specification`, its context the box it stands in (`parent`), on whose card it is stuck.
// Checked as hints of the rule set "OCL": against the objects of a class (instance invariants, M1),
// against the boxes of a metaclass (model rules, M2). Never refused.

const L = ROOT_VIEW_ID
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const box = (ws: Workspace, name: string, uml: UmlElement) => addObject(ws, L, 'box', name, { uml })
const object = (ws: Workspace, name: string, classifier: string, slots: Record<string, string>) =>
  box(ws, name, { metaclass: 'InstanceSpecification', classifier, slots: Object.entries(slots).map(([feature, value]) => ({ feature, value })) })
const constrain = (ws: Workspace, on: string, specification: string) => addConstraint(ws, L, idOf(ws, on), specification)
/** What the rule set OCL said, about which box. */
const said = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.ruleSet === 'ocl').map((hint) => `${hint.rule} ${ws.model.objects.find((o) => o.id === hint.element.id)?.name}: ${hint.message}`)

/** A class Person with an age and a name, and Adult, a Person. */
function people(): Workspace {
  let ws = box(emptyWorkspace(), 'Person', { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }, { name: 'name', type: 'String' }] })
  ws = box(ws, 'Adult', { metaclass: 'Class' })
  ws = connect(ws, L, idOf(ws, 'Adult'), idOf(ws, 'Person'), undefined, { metaclass: 'Generalization' })
  return ws
}

describe('a constraint in the model', () => {
  it('is a sticky note with the metaclass Constraint, its OCL kept as written, its context the box it is added to, on whose card it is stuck', () => {
    const ws = constrain(people(), 'Person', '  inv: self.age >= 0  ')
    const note = ws.model.objects.at(-1)!
    expect(note).toMatchObject({ kind: 'box', shape: 'stickyNote', name: 'inv: self.age >= 0', parent: idOf(ws, 'Person'), uml: { metaclass: 'Constraint', specification: 'inv: self.age >= 0' } })
    expect(ws.views[0]!.attached).toEqual({ [note.id]: idOf(ws, 'Person') })
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('is named by the name of its first clause, else by its text; refused on a box that is not on the view, and with no OCL', () => {
    expect(constraintName('context Person inv adult: self.age >= 18')).toBe('adult')
    expect(constraintName('inv:\n  self.age >= 0')).toBe('inv: self.age >= 0')
    expect(constraintName('inv: self.age >=')).toBe('inv: self.age >=')
    const ws = people()
    expect(addConstraint(ws, L, 'nobody', 'inv: true')).toBe(ws)
    expect(addConstraint(ws, L, idOf(ws, 'Person'), '   ')).toBe(ws)
  })

  it('keeps its specification over lines, and only a constraint has one', () => {
    expect(tidyUmlElement({ metaclass: 'Constraint', specification: 'context Person\n  inv: self.age >= 0  ' })).toEqual({ metaclass: 'Constraint', specification: 'context Person\n  inv: self.age >= 0' })
    expect(tidyUmlElement({ metaclass: 'Class', specification: 'inv: true' })).toEqual({ metaclass: 'Class' })
    expect(umlElementProblem({ metaclass: 'Class', specification: 'inv: true' })).toBe('only a constraint has a specification')
    expect(umlElementProblem({ metaclass: 'Constraint', specification: '' })).toBe('its specification is empty')
    expect(umlElementProblem({ metaclass: 'Constraint', specification: 'inv: self.age >=' })).toBeUndefined()
  })

  it('says its OCL in braces on its note', () => {
    expect(constraintText({ metaclass: 'Constraint', specification: 'inv: self.age >= 0' })).toBe('{inv: self.age >= 0}')
    expect(constraintText({ metaclass: 'Class' })).toBeUndefined()
  })

  it('is stuck on any card but a sticky note, as a note is, and goes with the box it constrains', () => {
    const ws = constrain(people(), 'Person', 'inv: self.age >= 0')
    const note = ws.model.objects.at(-1)!
    expect(sticksOn(note, ws.model.objects.find((o) => o.name === 'Adult'))).toBe(true)
    const gone = applyEvent(ws, { type: 'objectsRemoved', objects: [idOf(ws, 'Person')] })
    expect(gone.model.objects.some((o) => o.uml?.metaclass === 'Constraint')).toBe(false)
  })

  it('is added by one event, constraintAdded, which says so in the history', () => {
    const ws = people()
    const event: WorkspaceEvent = { type: 'constraintAdded', view: L, object: idOf(ws, 'Person'), specification: 'inv: self.age >= 0' }
    expect(applyEvent(ws, event)).toEqual(constrain(ws, 'Person', 'inv: self.age >= 0'))
  })
})

describe('instance invariants (M1)', () => {
  it('give a hint on an object that breaks one, none on one that holds it, and none once the slot is fixed', () => {
    let ws = constrain(people(), 'Person', 'inv: self.age >= 0')
    ws = object(ws, 'p1', 'Person', { age: '-1' })
    ws = object(ws, 'p2', 'Person', { age: '5' })
    expect(said(ws)).toEqual(["ocl.invariant p1: Object 'p1' breaks an invariant of Class 'Person': self.age >= 0"])
    const p1 = ws.model.objects.find((o) => o.name === 'p1')!
    ws = applyEvent(ws, { type: 'objectEdited', object: p1.id, name: 'p1', details: { uml: { ...p1.uml!, slots: [{ feature: 'age', value: '30' }] } } })
    expect(said(ws)).toEqual([])
  })

  it('hold for the objects of a class that specializes the context, and name the invariant when it has a name', () => {
    let ws = constrain(people(), 'Person', 'inv adult: self.age >= 18')
    ws = object(ws, 'kid', 'Adult', { age: '9' })
    expect(said(ws)).toEqual(["ocl.invariant kid: Object 'kid' breaks the invariant adult of Class 'Person': self.age >= 18"])
  })

  it('say, as information, when one cannot be decided for an object: a slot with no value, a property the class has not', () => {
    let ws = constrain(people(), 'Person', 'inv: self.age >= 0')
    ws = constrain(ws, 'Person', 'inv: self.size > 0')
    ws = object(ws, 'p1', 'Person', { name: "'Ann'" })
    const hints = checkWorkspace(ws).filter((hint) => hint.ruleSet === 'ocl')
    expect(hints.map((hint) => [hint.rule, hint.severity, hint.message])).toEqual([
      ['ocl.undecided', 'info', "Object 'p1' cannot be checked against an invariant of Class 'Person', self.age >= 0: self.age has no value"],
      ['ocl.undecided', 'info', "Object 'p1' cannot be checked against an invariant of Class 'Person', self.size > 0: Person has no property 'size'"],
    ])
  })

  it('read slots as their types, follow links by their roles, and count with allInstances', () => {
    let ws = box(people(), 'Order', { metaclass: 'Class', attributes: [{ name: 'total', type: 'Real' }] })
    ws = connect(ws, L, idOf(ws, 'Person'), idOf(ws, 'Order'), 'places', { metaclass: 'Association', target: { role: 'orders', multiplicity: '*' } })
    ws = constrain(ws, 'Person', 'inv: self.orders->forAll(o | o.total > 0) and Person.allInstances()->isUnique(name)')
    ws = object(ws, 'ann', 'Person', { name: "'Ann'" })
    ws = object(ws, 'o1', 'Order', { total: '9.5' })
    ws = object(ws, 'o2', 'Order', { total: '0' })
    ws = connect(ws, L, idOf(ws, 'ann'), idOf(ws, 'o1'), undefined, { metaclass: 'Link', association: 'places', target: { role: 'orders' } })
    expect(said(ws)).toEqual([])
    ws = connect(ws, L, idOf(ws, 'ann'), idOf(ws, 'o2'), undefined, { metaclass: 'Link', association: 'places', target: { role: 'orders' } })
    expect(said(ws)).toEqual(["ocl.invariant ann: Object 'ann' breaks an invariant of Class 'Person': self.orders->forAll(o | o.total > 0) and Person.allInstances()->isUnique(name)"])
  })

  it('check a derived attribute against the slot an object gives it', () => {
    let ws = box(people(), 'Grown', { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }, { name: 'isAdult', type: 'Boolean', isDerived: true }] })
    ws = constrain(ws, 'Grown', 'context Grown::isAdult : Boolean derive: self.age >= 18')
    ws = object(ws, 'g1', 'Grown', { age: '20', isAdult: 'true' })
    ws = object(ws, 'g2', 'Grown', { age: '12', isAdult: 'true' })
    expect(said(ws)).toEqual(["ocl.derive g2: Object 'g2' says isAdult = true, but Class 'Grown' derives false: self.age >= 18"])
  })

  it('check no pre- or postcondition against the objects alone: they run at a call (constraintRun.spec.ts), and the note says none calls it', () => {
    let ws = constrain(people(), 'Person', 'context Person::grow(years : Integer) pre: years > 0 post: self.age = self.age@pre + years')
    ws = object(ws, 'p1', 'Person', { age: '-1' })
    const note = ws.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!
    expect(said(ws)).toEqual([`ocl.unchecked ${note.name}: Constraint '${note.name}' is not checked: no sequence diagram calls Person::grow`])
  })
})

describe('the hints of a constraint itself', () => {
  it('say where one does not parse, on its note', () => {
    const ws = constrain(people(), 'Person', 'inv: self.age >=')
    expect(said(ws)).toEqual([expect.stringMatching(/^ocl\.syntax inv: self\.age >=: Constraint 'inv: self\.age >=' does not parse at line 1, column 17: /)])
  })

  it('say when one has no context, or names one that is neither a classifier of the workspace nor a metaclass of UML', () => {
    let ws = addObject(people(), L, 'box', 'loose', { shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'inv: self.age >= 0' } })
    ws = addObject(ws, L, 'box', 'elsewhere', { shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'context Martian inv: true' } })
    ws = addObject(ws, L, 'box', 'named', { shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'context Person inv: self.age >= 0' } })
    ws = object(ws, 'p1', 'Person', { age: '-1' })
    expect(said(ws)).toEqual([
      "ocl.context loose: Constraint 'loose' has no context: stick it on its element with \"Add constraint\", or say context and the classifier",
      "ocl.context elsewhere: Constraint 'elsewhere' says context Martian, which is neither a classifier of the workspace nor a metaclass of UML",
      "ocl.invariant p1: Object 'p1' breaks an invariant of Class 'Person': self.age >= 0",
    ])
  })
})

describe('model rules (M2)', () => {
  it('check each box of a metaclass: every component provides an interface', () => {
    let ws = box(emptyWorkspace(), 'Component', { metaclass: 'Metaclass' })
    ws = constrain(ws, 'Component', 'inv realises: self.provided->notEmpty()')
    ws = box(ws, 'IOrders', { metaclass: 'Interface' })
    ws = box(ws, 'Orders', { metaclass: 'Component', provided: ['IOrders'] })
    ws = box(ws, 'Billing', { metaclass: 'Component' })
    ws = box(ws, 'Shipping', { metaclass: 'Component' })
    ws = connect(ws, L, idOf(ws, 'Shipping'), idOf(ws, 'IOrders'), undefined, { metaclass: 'Realization' })
    expect(said(ws)).toEqual(["ocl.invariant Billing: Component 'Billing' breaks the invariant realises of Metaclass 'Component': self.provided->notEmpty()"])
  })

  it('take context and a metaclass of UML on a loose constraint, with its kinds: a stereotype of Class is a class', () => {
    let ws = addObject(emptyWorkspace(), L, 'box', 'rule', { shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'context Class inv: not self.isAbstract implies self.ownedOperation->forAll(o | not o.isAbstract)' } })
    ws = box(ws, 'Shape', { metaclass: 'Class', operations: [{ name: 'area', isAbstract: true }] })
    ws = box(ws, 'Square', { metaclass: 'Class', isAbstract: true, operations: [{ name: 'area', isAbstract: true }] })
    ws = box(ws, 'Engine', { metaclass: 'Component', operations: [{ name: 'run', isAbstract: true }] })
    expect(said(ws)).toEqual([
      "ocl.invariant Shape: Class 'Shape' breaks an invariant of Class: not self.isAbstract implies self.ownedOperation->forAll(o | not o.isAbstract)",
      "ocl.invariant Engine: Component 'Engine' breaks an invariant of Class: not self.isAbstract implies self.ownedOperation->forAll(o | not o.isAbstract)",
    ])
  })

  it('read the boxes of the model by UML names: name, ownedAttribute, general, oclIsKindOf, allInstances', () => {
    let ws = people()
    ws = addObject(ws, L, 'box', 'rule', {
      shape: 'stickyNote',
      uml: { metaclass: 'Constraint', specification: "context Class inv: self.name.size() > 1 and self.ownedAttribute->forAll(a | a.type <> 'Date') and (self.general->notEmpty() implies self.general->forAll(g | g.oclIsKindOf(Class))) and Class.allInstances()->size() = 3" },
    })
    ws = box(ws, 'X', { metaclass: 'Class', attributes: [{ name: 'born', type: 'Date' }] })
    expect(said(ws).map((line) => line.split(':')[0])).toEqual(['ocl.invariant X'])
  })
})

describe('the rule set OCL', () => {
  it('is in use while the workspace has a constraint, and is switched off as any rule set', () => {
    let ws = object(people(), 'p1', 'Person', { age: '-1' })
    expect(ruleSetsOf(ws).map((set) => set.id)).toEqual(['uml'])
    ws = constrain(ws, 'Person', 'inv: self.age >= 0')
    expect(ruleSetsOf(ws)).toContainEqual({ id: 'ocl', name: 'OCL', on: true })
    expect(said(switchRuleSet(ws, 'ocl', false))).toEqual([])
  })

  it('never refuses: any constraint text on any workspace gives a workspace validateWorkspace accepts, and hints that are about its boxes (property)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.string({ maxLength: 6 }), (specification, slot) => {
        let ws = constrain(people(), 'Person', specification.trim() === '' ? 'inv: true' : specification)
        ws = object(ws, 'p1', 'Person', { age: slot.trim() === '' ? '1' : slot })
        expect(() => validateWorkspace(ws)).not.toThrow()
        for (const hint of checkWorkspace(ws)) expect(ws.model.objects.some((o) => o.id === hint.element.id)).toBe(true)
      }),
      { numRuns: 60 },
    )
  })
})

describe('checkConstraints', () => {
  it('answers per constraint with its context, its level and what each element says, as the agents read it', () => {
    let ws = constrain(people(), 'Person', 'inv: self.age >= 0')
    ws = object(ws, 'p1', 'Person', { age: '-1' })
    ws = object(ws, 'p2', 'Person', {})
    const note = ws.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!
    expect(checkConstraints(ws)).toEqual([
      {
        id: note.id,
        name: 'inv: self.age >= 0',
        specification: 'inv: self.age >= 0',
        context: { id: idOf(ws, 'Person'), name: 'Person', level: 'instances' },
        results: [
          { element: idOf(ws, 'p1'), clause: 'self.age >= 0', outcome: 'breaks' },
          { element: idOf(ws, 'p2'), clause: 'self.age >= 0', outcome: 'undecided', reason: 'self.age has no value' },
        ],
      },
    ])
  })

  it('works a model out once: the same model gives the same answer, the very same', () => {
    const ws = object(constrain(people(), 'Person', 'inv: self.age >= 0'), 'p1', 'Person', { age: '3' })
    expect(checkConstraints(ws)).toBe(checkConstraints({ ...ws, views: [...ws.views] }))
    expect(checkConstraints(ws)).toBe(checkConstraints(structuredClone(ws)))
  })
})
