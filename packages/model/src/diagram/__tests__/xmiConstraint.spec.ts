import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ROOT_VIEW_ID, addConnectionConstraint, addConstraint, addObject, applyEvent, connect, constraintName, diagramOfView, emptyWorkspace, xmiFormat } from '../../index'
import type { Workspace } from '../../index'
import { readXmiDiagram } from '../../xmiReadEntry'
import { ACCOUNTS } from '../../uml/testing/xmiDiagrams'
import { readXmi, xmiProblems } from '../../uml/testing/xmiSchema'
import type { XmlElement } from '../../uml/testing/xmiSchema'

// OCL constraints in XMI 2.5.1 (UML 10/15 on #36, #42): each clause of a constraint is a
// `uml:Constraint`, its OCL a `uml:OpaqueExpression` in the language OCL whose body is the
// expression alone, without `inv name:` or `pre:`, as other tools read it. An invariant is the
// `ownedRule` of the box it is stuck on (or the classifier its context names) and constrains it;
// a pre- or postcondition and a body are rules of their operation, its `precondition`,
// `postcondition`, `bodyCondition`; one on a connection constrains that relationship, the rule of
// an association. The whole text, as written, is in Drillgram's extension.

const L = ROOT_VIEW_ID
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const write = (ws: Workspace, view = L) => xmiFormat.serialize(diagramOfView(ws, view))
const parts = (element: XmlElement, property: string) => element.children.filter((child) => child.local === property)
const bodyOf = (rule: XmlElement) => parts(parts(rule, 'specification')[0]!, 'body')[0]!.text
const languageOf = (rule: XmlElement) => parts(parts(rule, 'specification')[0]!, 'language')[0]!.text
const roundTrip = (text: string) => xmiFormat.parse(text)

function person(specification = 'inv: self.age >= 0'): Workspace {
  const ws = addObject(emptyWorkspace(), L, 'box', 'Person', { uml: { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }] } })
  return addConstraint(ws, L, idOf(ws, 'Person'), specification)
}

function account(specification: string): Workspace {
  const ws = addObject(emptyWorkspace(), L, 'box', 'Account', {
    uml: { metaclass: 'Class', attributes: [{ name: 'balance', type: 'Integer' }], operations: [{ name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }], returnType: 'Integer' }] },
  })
  return addConstraint(ws, L, idOf(ws, 'Account'), specification)
}

describe('a constraint in XMI', () => {
  it('is written valid', () => {
    expect(xmiProblems(write(person()))).toEqual([])
  })

  it('is the ownedRule of the box it is stuck on, which it constrains, its body the expression alone in OCL', () => {
    const ws = person()
    const note = ws.model.objects.at(-1)!
    const file = readXmi(write(ws))
    const rule = file.byId.get(note.id)!
    expect(rule.local).toBe('ownedRule')
    expect(rule.parent).toBe(file.byId.get(idOf(ws, 'Person')))
    expect(rule.attributes).toMatchObject({ 'xmi:type': 'uml:Constraint', name: 'inv: self.age >= 0', constrainedElement: idOf(ws, 'Person') })
    const [specification] = parts(rule, 'specification')
    expect(specification!.attributes).toMatchObject({ 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${note.id}.specification` })
    expect(specification!.children.map((child) => [child.local, child.text])).toEqual([['body', 'self.age >= 0'], ['language', 'OCL']])
  })

  it('is named by its invariant, and keeps the lines of its expression', () => {
    const ws = person('inv adult:\n  self.age >= 18\n  and self.age < 200')
    const rule = readXmi(write(ws)).byId.get(ws.model.objects.at(-1)!.id)!
    expect(rule.attributes.name).toBe('adult')
    expect(bodyOf(rule)).toBe('self.age >= 18\n  and self.age < 200')
  })

  it('is a packaged element of the model when it is stuck on nothing, constraining the classifier its context names', () => {
    let ws = person('context Person\n  inv: self.age >= 0')
    ws = applyEvent(ws, { type: 'noteDetached', view: L, note: ws.model.objects.at(-1)!.id })
    const note = ws.model.objects.at(-1)!
    const file = readXmi(write(ws))
    const rule = file.byId.get(note.id)!
    expect(rule.local).toBe('packagedElement')
    expect(rule.parent?.local).toBe('Model')
    expect(rule.attributes.constrainedElement).toBe(idOf(ws, 'Person'))
    expect(bodyOf(rule)).toBe('self.age >= 0')
    expect(xmiProblems(write(ws))).toEqual([])
  })

  it('writes a precondition and a postcondition as rules of their operation, its precondition and postcondition', () => {
    const ws = account('context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: result = balance@pre - amount')
    const note = ws.model.objects.at(-1)!
    const text = write(ws)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const withdraw = file.byId.get(`${idOf(ws, 'Account')}.operation.1`)!
    expect(withdraw.attributes).toMatchObject({ name: 'withdraw', precondition: note.id, postcondition: `${note.id}.2` })
    const [pre, post] = parts(withdraw, 'ownedRule')
    expect(pre!.attributes).toMatchObject({ 'xmi:type': 'uml:Constraint', 'xmi:id': note.id, name: 'enough', constrainedElement: withdraw.attributes['xmi:id'] })
    expect([bodyOf(pre!), languageOf(pre!)]).toEqual(['amount <= balance', 'OCL'])
    expect(post!.attributes).toMatchObject({ 'xmi:type': 'uml:Constraint', 'xmi:id': `${note.id}.2`, constrainedElement: withdraw.attributes['xmi:id'] })
    expect(bodyOf(post!)).toBe('result = balance@pre - amount')
  })

  it('writes a body as the bodyCondition of its operation', () => {
    const ws = account('context Account::withdraw(amount : Integer) : Integer\nbody: balance - amount')
    const file = readXmi(write(ws))
    const withdraw = file.byId.get(`${idOf(ws, 'Account')}.operation.1`)!
    expect(withdraw.attributes.bodyCondition).toBe(ws.model.objects.at(-1)!.id)
    expect(bodyOf(parts(withdraw, 'ownedRule')[0]!)).toBe('balance - amount')
  })

  it('writes the rule of an association on the association, constraining it', () => {
    let ws = addObject(emptyWorkspace(), L, 'box', 'Person', { uml: { metaclass: 'Class' } })
    ws = addObject(ws, L, 'box', 'Order', { uml: { metaclass: 'Class' } })
    ws = connect(ws, L, idOf(ws, 'Person'), idOf(ws, 'Order'), 'places', { metaclass: 'Association', target: { multiplicity: '*' } })
    ws = addConnectionConstraint(ws, L, 'c1', 'inv: self.memberEnd->exists(upper > 1)')
    const text = write(ws)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const association = [...file.byId.values()].find((one) => one.attributes['xmi:type'] === 'uml:Association')!
    const [rule] = parts(association, 'ownedRule')
    expect(rule!.attributes).toMatchObject({ 'xmi:type': 'uml:Constraint', constrainedElement: association.attributes['xmi:id'] })
    expect(bodyOf(rule!)).toBe('self.memberEnd->exists(upper > 1)')
  })

  it('reads its own file back as it was: the whole text, the operation, the relationship it constrains', () => {
    expect(roundTrip(xmiFormat.serialize(structuredClone(ACCOUNTS)))).toEqual(ACCOUNTS)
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

const POST = 'context Account::withdraw(amount : Integer) : Integer\npost: result = balance@pre - amount'

/** Another tool's file: a class with an operation whose pre- and postcondition are its rules, an association with one. */
const OTHER = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101">
  <uml:Model xmi:id="m" name="Bank">
    <packagedElement xmi:type="uml:Class" xmi:id="A" name="Account">
      <ownedAttribute xmi:type="uml:Property" xmi:id="A.balance" name="balance"/>
      <ownedOperation xmi:type="uml:Operation" xmi:id="A.withdraw" name="withdraw" precondition="A.withdraw.pre" postcondition="A.withdraw.post">
        <ownedRule xmi:type="uml:Constraint" xmi:id="A.withdraw.pre" name="enough" constrainedElement="A.withdraw">
          <specification xmi:type="uml:OpaqueExpression" xmi:id="A.withdraw.pre.s"><body>amount &lt;= balance</body><language>OCL</language></specification>
        </ownedRule>
        <ownedRule xmi:type="uml:Constraint" xmi:id="A.withdraw.post" constrainedElement="A.withdraw">
          <specification xmi:type="uml:OpaqueExpression" xmi:id="A.withdraw.post.s"><body>result = balance@pre - amount</body><language>OCL</language></specification>
        </ownedRule>
        <ownedParameter xmi:type="uml:Parameter" xmi:id="A.withdraw.amount" name="amount"><type href="http://www.omg.org/spec/UML/20161101/PrimitiveTypes.xmi#Integer"/></ownedParameter>
        <ownedParameter xmi:type="uml:Parameter" xmi:id="A.withdraw.return" direction="return"><type href="http://www.omg.org/spec/UML/20161101/PrimitiveTypes.xmi#Integer"/></ownedParameter>
      </ownedOperation>
    </packagedElement>
    <packagedElement xmi:type="uml:Class" xmi:id="P" name="Person"/>
    <packagedElement xmi:type="uml:Association" xmi:id="holds" name="holds" memberEnd="holds.p holds.a">
      <ownedEnd xmi:type="uml:Property" xmi:id="holds.p" type="P" association="holds"/>
      <ownedEnd xmi:type="uml:Property" xmi:id="holds.a" type="A" association="holds"/>
      <ownedRule xmi:type="uml:Constraint" xmi:id="holds.rule" name="many" constrainedElement="holds">
        <specification xmi:type="uml:OpaqueExpression" xmi:id="holds.rule.s"><body>self.memberEnd-&gt;exists(upper &gt; 1)</body><language>OCL</language></specification>
      </ownedRule>
    </packagedElement>
  </uml:Model>
</xmi:XMI>
`

describe("another tool's constraints in XMI", () => {
  it('reads a pre- and a postcondition of an operation as constraints of that operation, stuck on its class', () => {
    expect(xmiProblems(OTHER)).toEqual([])
    const { diagram } = readXmiDiagram(OTHER)
    const constraints = diagram.elements.filter((one) => one.uml?.metaclass === 'Constraint')
    expect(constraints.map((one) => [one.name, one.attachedTo, one.uml?.specification])).toEqual([
      ['enough', 'A', 'context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance'],
      [constraintName(POST), 'A', POST],
      ['many', undefined, 'inv many: self.memberEnd->exists(upper > 1)'],
    ])
  })

  it('reads the rule of an association as a constraint on that relationship', () => {
    const { diagram } = readXmiDiagram(OTHER)
    const holds = diagram.relationships.find((one) => one.label === 'holds')!
    expect(holds.constraints).toEqual(['holds_rule'])
  })
})
