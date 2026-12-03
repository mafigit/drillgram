import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ROOT_VIEW_ID, addConstraint, addObject, applyEvent, diagramOfView, emptyWorkspace, xmiFormat } from '../../index'
import type { Workspace } from '../../index'
import { readXmi, xmiProblems } from '../../uml/testing/xmiSchema'
import type { XmlElement } from '../../uml/testing/xmiSchema'

// OCL constraints in XMI 2.5.1 (UML 10/15 on #36): a constraint is a `uml:Constraint`, its OCL a
// `uml:OpaqueExpression` in the language OCL. One stuck on a box that is a namespace is that box's
// `ownedRule` and constrains it; any other is a packaged element of the model.

const L = ROOT_VIEW_ID
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const write = (ws: Workspace, view = L) => xmiFormat.serialize(diagramOfView(ws, view))
const parts = (element: XmlElement, property: string) => element.children.filter((child) => child.local === property)

function person(specification = 'inv: self.age >= 0'): Workspace {
  const ws = addObject(emptyWorkspace(), L, 'box', 'Person', { uml: { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }] } })
  return addConstraint(ws, L, idOf(ws, 'Person'), specification)
}

describe('a constraint in XMI', () => {
  it('is written valid', () => {
    expect(xmiProblems(write(person()))).toEqual([])
  })

  it('is the ownedRule of the box it is stuck on, which it constrains, its OCL an opaque expression', () => {
    const ws = person()
    const note = ws.model.objects.at(-1)!
    const file = readXmi(write(ws))
    const rule = file.byId.get(note.id)!
    expect(rule.local).toBe('ownedRule')
    expect(rule.parent).toBe(file.byId.get(idOf(ws, 'Person')))
    expect(rule.attributes).toMatchObject({ 'xmi:type': 'uml:Constraint', name: 'inv: self.age >= 0', constrainedElement: idOf(ws, 'Person') })
    const [specification] = parts(rule, 'specification')
    expect(specification!.attributes).toMatchObject({ 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${note.id}.specification` })
    expect(specification!.children.map((child) => [child.local, child.text])).toEqual([['body', 'inv: self.age >= 0'], ['language', 'OCL']])
  })

  it('keeps its lines, and is a packaged element of the model when it is stuck on nothing', () => {
    let ws = person('context Person\n  inv: self.age >= 0')
    ws = applyEvent(ws, { type: 'noteDetached', view: L, note: ws.model.objects.at(-1)!.id })
    const note = ws.model.objects.at(-1)!
    const file = readXmi(write(ws))
    const rule = file.byId.get(note.id)!
    expect(rule.local).toBe('packagedElement')
    expect(rule.parent?.local).toBe('Model')
    expect(rule.attributes.constrainedElement).toBeUndefined()
    expect(parts(parts(rule, 'specification')[0]!, 'body')[0]!.text).toBe('context Person\n  inv: self.age >= 0')
    expect(xmiProblems(write(ws))).toEqual([])
  })

  it('is valid on any box it is stuck on, whatever that box is (property)', () => {
    const metaclasses = ['Class', 'Interface', 'Package', 'Component', 'InstanceSpecification', 'State', 'Actor', 'Node'] as const
    fc.assert(
      fc.property(fc.constantFrom(...metaclasses, undefined), fc.string({ minLength: 1, maxLength: 30 }), (metaclass, specification) => {
        let ws = addObject(emptyWorkspace(), L, metaclass === 'Node' ? 'deploymentNode' : 'box', 'Thing', metaclass ? { uml: { metaclass } } : {})
        ws = addConstraint(ws, L, idOf(ws, 'Thing'), specification.trim() === '' ? 'inv: true' : specification)
        expect(xmiProblems(write(ws))).toEqual([])
      }),
      { numRuns: 40 },
    )
  })
})
