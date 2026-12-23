import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { DiagramFormatError, ELEMENT_KINDS, UML_CONNECTION_METACLASSES, UML_METACLASSES, diagramFormats, diagramWriters, getDiagramFormat, getDiagramWriter, elementHas, xmiFormat } from '../../index'
import type { Diagram, DiagramElement, ElementKind, Relationship, UmlElement, UmlElementPart } from '../../index'
import { CONTRACT_DIAGRAMS } from '../contract'
import { readXmi, xmiProblems } from '../../uml/testing/xmiSchema'
import type { XmiFile, XmlElement } from '../../uml/testing/xmiSchema'

// XMI 2.5.1 (issue #36), written only: a diagram as a UML 2.5.1 model, valid as the structural check
// of uml/testing/xmiSchema.ts says, with what UML has no place for kept so that the import (#37)
// gets the same diagram back: the C4 kinds as stereotypes, the rest in Drillgram's xmi:Extension.

/** The class diagram of J89, as the PlantUML tests have it. */
const SHOP: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'umlClass',
  elements: [
    { id: 'Party', kind: 'box', name: 'Party', uml: { metaclass: 'Class', isAbstract: true, attributes: [{ name: 'name', type: 'String', visibility: 'public' }] } },
    { id: 'Customer', kind: 'box', name: 'Customer', description: 'Buys things', uml: { metaclass: 'Class', attributes: [{ name: 'email', type: 'String', visibility: 'private' }] } },
    {
      id: 'Order',
      kind: 'box',
      name: 'Order',
      uml: {
        metaclass: 'Class',
        attributes: [{ name: 'id', type: 'UUID', visibility: 'private' }, { name: 'total', type: 'Money', visibility: 'public', multiplicity: '0..1', defaultValue: '0' }],
        operations: [{ name: 'place', returnType: 'Boolean', visibility: 'public', isQuery: true }, { name: 'count', returnType: 'int', isStatic: true }],
      },
    },
    { id: 'Status', kind: 'box', name: 'Order Status', uml: { metaclass: 'Enumeration', literals: ['OPEN', 'PAID'] } },
    { id: 'Payable', kind: 'box', name: 'Payable', uml: { metaclass: 'Interface', stereotypes: ['remote'], operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'Money', direction: 'in' }, { name: 'by', type: 'Customer' }], isAbstract: true }] } },
  ],
  relationships: [
    { from: 'Customer', to: 'Party', uml: { metaclass: 'Generalization' } },
    { from: 'Customer', to: 'Order', label: 'places', uml: { metaclass: 'Association', source: { multiplicity: '1' }, target: { multiplicity: '1..*', role: 'orders' } } },
    { from: 'Order', to: 'Status', uml: { metaclass: 'Association', source: { aggregation: 'composite' }, target: { navigable: true } } },
    { from: 'Order', to: 'Payable', uml: { metaclass: 'Realization' } },
    { from: 'Customer', to: 'Payable', label: 'pays with', technology: 'HTTPS', uml: { metaclass: 'Dependency' } },
  ],
}

/** A container diagram in C4's shapes, with a frame, a table, a sticky note and a UML class among them. */
const SHOP_C4: Diagram = {
  level: 'container',
  title: 'Online Shop',
  elements: [
    { id: 'customer', kind: 'person', name: 'Customer', description: 'Buys\nthings & more' },
    { id: 'api', kind: 'container', name: 'API', technology: 'Go', uml: { metaclass: 'Class', stereotypes: ['service', 'my entity'] } },
    { id: 'db', kind: 'container', name: 'Database', technology: 'PostgreSQL', shape: 'table', fill: 'blue', columns: [{ name: 'id', type: 'uuid', key: 'primary' }, { name: 'total' }] },
    { id: 'pay', kind: 'softwareSystem', name: 'Payments', external: true },
    { id: 'note', kind: 'box', name: 'Check <this> "first"', shape: 'stickyNote', attachedTo: 'api' },
  ],
  relationships: [
    { from: 'customer', to: 'api', label: 'Uses', technology: 'HTTPS', colour: 'red', line: 'dashed' },
    { from: 'api', to: 'db', label: 'Reads', technology: 'SQL' },
    { from: 'api', to: 'pay' },
    { from: 'api', to: 'pay', label: 'Refunds' },
  ],
  boundary: { id: 'shop', kind: 'softwareSystem', name: 'Online Shop', members: ['api', 'db'] },
}

const write = (diagram: Diagram) => xmiFormat.serialize(diagram)
const read = (diagram: Diagram): XmiFile => readXmi(write(diagram))
const node = (file: XmiFile, id: string): XmlElement => {
  const found = file.byId.get(id)
  if (!found) throw new Error(`no element ${id}`)
  return found
}
/** What Drillgram keeps for itself on an element: the attributes of the `drillgram` in its extension. */
const kept = (element: XmlElement) =>
  element.children.find((child) => child.local === 'Extension')?.children.find((child) => child.local === 'drillgram')?.attributes
const parts = (element: XmlElement, property: string) => element.children.filter((child) => child.local === property)
/** The stereotypes applied to an element: `C4:Container` with their tags. */
const applied = (file: XmiFile, id: string) =>
  file.root.children
    .filter((child) => child.attributes.base_Element === id)
    .map((child) => {
      const { 'xmi:id': _id, base_Element: _base, ...tags } = child.attributes
      const prefix = Object.entries(file.root.attributes).find(([name, value]) => name.startsWith('xmlns:') && value === child.ns)?.[0].slice(6)
      return { stereotype: `${prefix}:${child.local}`, ...tags }
    })
/** The name of the type of a feature: a classifier of the file, or a primitive type of UML. */
const typeOf = (file: XmiFile, feature: XmlElement) => {
  const href = parts(feature, 'type')[0]?.attributes.href
  if (href) return `UML ${href.split('#')[1]}`
  return node(file, feature.attributes.type!).attributes.name
}
const bounds = (feature: XmlElement) => [parts(feature, 'lowerValue')[0]?.attributes.value, parts(feature, 'upperValue')[0]?.attributes.value]

describe('the XMI format', () => {
  // Read too since #37 (xmiImport.spec.ts): a format of the registry, no longer a writer only.
  it('is a format of the registry, written and read', () => {
    expect(getDiagramWriter('xmi')).toBe(xmiFormat)
    expect(xmiFormat).toMatchObject({ id: 'xmi', name: 'XMI', fileExtension: 'xmi' })
    expect(diagramWriters).toContain(xmiFormat)
    expect(diagramFormats).toContain(xmiFormat)
    expect(getDiagramFormat('xmi')).toBe(xmiFormat)
  })

  it('writes a small class diagram exactly so', () => {
    const parties: Diagram = {
      level: 'context',
      title: 'Parties',
      notation: 'umlClass',
      elements: [
        { id: 'Customer', kind: 'box', name: 'Customer', uml: { metaclass: 'Class', attributes: [{ name: 'email', type: 'String', visibility: 'private', multiplicity: '0..1' }] } },
        { id: 'Party', kind: 'box', name: 'Party', uml: { metaclass: 'Class', isAbstract: true } },
      ],
      relationships: [{ from: 'Customer', to: 'Party', uml: { metaclass: 'Generalization' } }],
    }
    expect(write(parties)).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101">
  <uml:Model xmi:id="drillgram-model" name="Parties">
    <xmi:Extension extender="Drillgram" extenderID="https://github.com/mafigit/drillgram">
      <drillgram version="1" level="context" notation="umlClass" elements="Customer Party" relationships="Customer.to.Party"/>
    </xmi:Extension>
    <packagedElement xmi:type="uml:Class" xmi:id="Customer" name="Customer">
      <generalization xmi:type="uml:Generalization" xmi:id="Customer.to.Party" general="Party"/>
      <ownedAttribute xmi:type="uml:Property" xmi:id="Customer.attribute.1" name="email" visibility="private">
        <type href="http://www.omg.org/spec/UML/20161101/PrimitiveTypes.xmi#String"/>
        <lowerValue xmi:type="uml:LiteralInteger" xmi:id="Customer.attribute.1.lower" value="0"/>
        <upperValue xmi:type="uml:LiteralUnlimitedNatural" xmi:id="Customer.attribute.1.upper" value="1"/>
      </ownedAttribute>
    </packagedElement>
    <packagedElement xmi:type="uml:Class" xmi:id="Party" name="Party" isAbstract="true"/>
  </uml:Model>
</xmi:XMI>
`)
    expect(xmiProblems(write(parties))).toEqual([])
  })

  it('writes the class diagram of J89 valid', () => {
    expect(xmiProblems(write(SHOP))).toEqual([])
  })

  it('writes each classifier as its metaclass, with its features', () => {
    const file = read(SHOP)
    expect(node(file, 'drillgram-model').attributes.name).toBe('Overview')
    const order = node(file, 'Order')
    expect(order.attributes).toMatchObject({ 'xmi:type': 'uml:Class', name: 'Order' })
    expect(node(file, 'Party').attributes).toMatchObject({ 'xmi:type': 'uml:Class', isAbstract: 'true' })
    expect(node(file, 'Status').attributes).toMatchObject({ 'xmi:type': 'uml:Enumeration', name: 'Order Status' })
    expect(parts(node(file, 'Status'), 'ownedLiteral').map((literal) => [literal.attributes['xmi:type'], literal.attributes.name])).toEqual([
      ['uml:EnumerationLiteral', 'OPEN'],
      ['uml:EnumerationLiteral', 'PAID'],
    ])
    expect(node(file, 'Payable').attributes['xmi:type']).toBe('uml:Interface')

    const [id, total] = parts(order, 'ownedAttribute') as [XmlElement, XmlElement]
    expect(id.attributes).toMatchObject({ 'xmi:type': 'uml:Property', name: 'id', visibility: 'private' })
    expect(total.attributes).toMatchObject({ name: 'total', visibility: 'public' })
    expect(bounds(total)).toEqual(['0', '1'])
    expect(bounds(id)).toEqual([undefined, undefined])
    expect(parts(total, 'defaultValue')[0]?.attributes['xmi:type']).toBe('uml:OpaqueExpression')
    expect(parts(parts(total, 'defaultValue')[0]!, 'body')[0]?.text).toBe('0')

    const [place, count] = parts(order, 'ownedOperation') as [XmlElement, XmlElement]
    expect(place.attributes).toMatchObject({ 'xmi:type': 'uml:Operation', name: 'place', visibility: 'public', isQuery: 'true' })
    expect(count.attributes).toMatchObject({ name: 'count', isStatic: 'true' })
    const returned = parts(place, 'ownedParameter')[0]!
    expect(returned.attributes.direction).toBe('return')
    expect(typeOf(file, returned)).toBe('UML Boolean')

    const pay = parts(node(file, 'Payable'), 'ownedOperation')[0]!
    expect(pay.attributes.isAbstract).toBe('true')
    const [amount, by] = parts(pay, 'ownedParameter') as [XmlElement, XmlElement]
    expect(amount.attributes).toMatchObject({ name: 'amount', direction: 'in' })
    expect(by.attributes.direction).toBeUndefined()
    // A type that is a classifier of the diagram is that classifier.
    expect(by.attributes.type).toBe('Customer')
  })

  it('writes a type that is neither a classifier nor UML primitive once, in a package of types', () => {
    const file = read(SHOP)
    const [id, total] = parts(node(file, 'Order'), 'ownedAttribute') as [XmlElement, XmlElement]
    expect(typeOf(file, id)).toBe('UUID')
    expect(typeOf(file, total)).toBe('Money')
    const amount = parts(parts(node(file, 'Payable'), 'ownedOperation')[0]!, 'ownedParameter')[0]!
    expect(amount.attributes.type).toBe(total.attributes.type)
    const types = node(file, 'drillgram-types')
    expect(types.attributes).toMatchObject({ 'xmi:type': 'uml:Package', name: 'Types' })
    expect(kept(types)).toEqual({ role: 'types' })
    expect(parts(types, 'packagedElement').map((type) => [type.attributes['xmi:type'], type.attributes.name])).toEqual([
      ['uml:PrimitiveType', 'UUID'],
      ['uml:PrimitiveType', 'Money'],
      ['uml:PrimitiveType', 'int'],
    ])
  })

  it('writes an association with its ends: roles, multiplicities, the diamond on the end of the part, the navigable ones', () => {
    const file = read(SHOP)
    const places = node(file, 'Customer.to.Order')
    expect(places.attributes).toMatchObject({ 'xmi:type': 'uml:Association', name: 'places', memberEnd: 'Customer.to.Order.source Customer.to.Order.target' })
    expect(places.attributes.navigableOwnedEnd).toBeUndefined()
    const [source, target] = parts(places, 'ownedEnd') as [XmlElement, XmlElement]
    expect(source.attributes).toMatchObject({ 'xmi:id': 'Customer.to.Order.source', type: 'Customer', association: 'Customer.to.Order' })
    expect(bounds(source)).toEqual(['1', '1'])
    expect(target.attributes).toMatchObject({ 'xmi:id': 'Customer.to.Order.target', type: 'Order', name: 'orders' })
    expect(bounds(target)).toEqual(['1', '*'])

    // The diamond is drawn at the whole (Order, the source); UML keeps it on the end of the part.
    const composed = node(file, 'Order.to.Status')
    expect(composed.attributes.navigableOwnedEnd).toBe('Order.to.Status.target')
    expect(node(file, 'Order.to.Status.target').attributes).toMatchObject({ type: 'Status', aggregation: 'composite' })
    expect(node(file, 'Order.to.Status.source').attributes.aggregation).toBeUndefined()
  })

  it('writes a generalization in the specific classifier, a realization of an interface in the class, a dependency in the model', () => {
    const file = read(SHOP)
    const generalization = node(file, 'Customer.to.Party')
    expect(generalization.local).toBe('generalization')
    expect(generalization.parent?.attributes['xmi:id']).toBe('Customer')
    expect(generalization.attributes).toMatchObject({ 'xmi:type': 'uml:Generalization', general: 'Party' })

    const realization = node(file, 'Order.to.Payable')
    expect(realization.local).toBe('interfaceRealization')
    expect(realization.parent?.attributes['xmi:id']).toBe('Order')
    expect(realization.attributes).toMatchObject({ 'xmi:type': 'uml:InterfaceRealization', client: 'Order', supplier: 'Payable', contract: 'Payable', implementingClassifier: 'Order' })

    const dependency = node(file, 'Customer.to.Payable')
    expect(dependency.local).toBe('packagedElement')
    expect(dependency.attributes).toMatchObject({ 'xmi:type': 'uml:Dependency', name: 'pays with', client: 'Customer', supplier: 'Payable' })
    // Its technology is C4's: a tag of the stereotype «Relationship».
    expect(applied(file, 'Customer.to.Payable')).toEqual([{ stereotype: 'C4:Relationship', technology: 'HTTPS' }])
  })

  it('writes a realization of what is no interface as a Realization in the model', () => {
    const diagram: Diagram = {
      level: 'context',
      elements: [
        { id: 'Spec', kind: 'box', name: 'Spec', uml: { metaclass: 'Class' } },
        { id: 'Impl', kind: 'box', name: 'Impl', uml: { metaclass: 'Class' } },
      ],
      relationships: [{ from: 'Impl', to: 'Spec', label: 'builds', uml: { metaclass: 'Realization' } }],
    }
    const file = read(diagram)
    expect(node(file, 'Impl.to.Spec').attributes).toMatchObject({ 'xmi:type': 'uml:Realization', name: 'builds', client: 'Impl', supplier: 'Spec' })
    expect(xmiProblems(write(diagram))).toEqual([])
  })

  it('applies the stereotypes of a classifier, from a profile of the file', () => {
    const file = read(SHOP)
    expect(applied(file, 'Payable')).toEqual([{ stereotype: 'stereotypes:remote' }])
    const profile = file.root.children.find((child) => child.attributes['xmi:id'] === 'drillgram-stereotypes')!
    expect(profile.attributes).toMatchObject({ name: 'Stereotypes', URI: 'https://github.com/mafigit/drillgram/xmi/stereotypes' })
  })
})

describe('XMI of C4 and what UML has no place for', () => {
  it('writes a C4 diagram valid, and every diagram of the contract', () => {
    expect(xmiProblems(write(SHOP_C4))).toEqual([])
    for (const diagram of CONTRACT_DIAGRAMS) expect(xmiProblems(write(diagram)), diagram.level).toEqual([])
  })

  it('keeps each C4 kind as a stereotype of the profile C4, with its technology, external and instances as tags', () => {
    const file = read(SHOP_C4)
    expect(applied(file, 'customer')).toEqual([{ stereotype: 'C4:Person' }])
    expect(applied(file, 'api')).toEqual([{ stereotype: 'C4:Container', technology: 'Go' }, { stereotype: 'stereotypes:service' }, { stereotype: 'stereotypes:my_entity' }])
    expect(applied(file, 'pay')).toEqual([{ stereotype: 'C4:SoftwareSystem', external: 'true' }])
    // A plain box is a plain class.
    expect(applied(file, 'note')).toEqual([])
    const instances: Diagram = { level: 'deployment', elements: [{ id: 'node', kind: 'deploymentNode', name: 'Server', technology: 'Ubuntu', instances: '1..3' }], relationships: [] }
    expect(applied(read(instances), 'node')).toEqual([{ stereotype: 'C4:DeploymentNode', technology: 'Ubuntu', instances: '1..3' }])
    const profile = file.root.children.find((child) => child.attributes['xmi:id'] === 'drillgram-C4')!
    expect(profile.attributes).toMatchObject({ name: 'C4', URI: 'https://github.com/mafigit/drillgram/xmi/C4' })
    expect(parts(profile, 'packagedElement').filter((part) => part.attributes['xmi:type'] === 'uml:Stereotype').map((part) => part.attributes.name)).toEqual([
      'Person',
      'SoftwareSystem',
      'Container',
      'Component',
      'Code',
      'InfrastructureNode',
      'DeploymentNode',
      'Relationship',
    ])
  })

  it('writes a box that is no UML element as a class, and says so', () => {
    const file = read(SHOP_C4)
    expect(node(file, 'customer').attributes).toMatchObject({ 'xmi:type': 'uml:Class', name: 'Customer' })
    expect(kept(node(file, 'customer'))).toEqual({ uml: 'none' })
    expect(kept(node(file, 'api'))).toBeUndefined()
    const comment = parts(node(file, 'customer'), 'ownedComment')[0]!
    expect(comment.attributes).toMatchObject({ 'xmi:type': 'uml:Comment', annotatedElement: 'customer' })
    expect(parts(comment, 'body')[0]?.text).toBe('Buys\nthings & more')
    expect(node(file, 'note').attributes.name).toBe('Check <this> "first"')
  })

  // Each slice has its mapping now (#37, part A: xmiMappings.spec.ts). A box or a line with what its
  // metaclass has no place for in UML (a use case with operations, a state with attributes, a
  // pseudostate said abstract) is written as a class or a dependency, valid, with what it is kept for
  // the import: nothing is lost. So is a line between boxes written so.
  it('writes what a mapping has no place for as a class or a dependency, and keeps its metaclass and parts', () => {
    const diagram: Diagram = {
      level: 'context',
      elements: [
        { id: 'Clerk', kind: 'person', name: 'Clerk', uml: { metaclass: 'Actor' } },
        { id: 'Pay', kind: 'box', name: 'Pay', shape: 'circle', uml: { metaclass: 'UseCase', stereotypes: ['core'], operations: [{ name: 'charge' }] } },
        { id: 'Voucher', kind: 'box', name: 'Apply voucher', shape: 'circle', uml: { metaclass: 'UseCase' } },
        { id: 'Start', kind: 'box', name: 'Start', shape: 'filledCircle', uml: { metaclass: 'Pseudostate', kind: 'initial', isAbstract: true } },
        { id: 'Idle', kind: 'box', name: 'Idle', uml: { metaclass: 'State', attributes: [{ name: 'count', type: 'Integer' }] } },
        { id: 'Ship', kind: 'box', name: 'Ship', uml: { metaclass: 'CallBehaviorAction' } },
      ],
      relationships: [
        { from: 'Clerk', to: 'Pay', uml: { metaclass: 'Association' } },
        { from: 'Voucher', to: 'Pay', uml: { metaclass: 'Extend', extensionPoint: 'Discount' } },
        { from: 'Start', to: 'Idle', label: 'tick [ready] / count()', uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready', effect: 'count()' } },
        { from: 'Idle', to: 'Ship', uml: { metaclass: 'ControlFlow', guard: 'paid', interrupting: true } },
      ],
    }
    expect(xmiProblems(write(diagram))).toEqual([])
    const file = read(diagram)
    expect(node(file, 'Start').attributes).toMatchObject({ 'xmi:type': 'uml:Class', name: 'Start', isAbstract: 'true' })
    expect(kept(node(file, 'Start'))).toEqual({ metaclass: 'Pseudostate', kind: 'initial', shape: 'filledCircle' })
    // An actor is a uml:Actor now.
    expect(node(file, 'Clerk').attributes['xmi:type']).toBe('uml:Actor')
    expect(parts(node(file, 'Idle'), 'ownedAttribute').map((one) => one.attributes.name)).toEqual(['count'])
    expect(kept(node(file, 'Idle'))).toEqual({ metaclass: 'State' })
    expect(parts(node(file, 'Pay'), 'ownedOperation').map((one) => one.attributes.name)).toEqual(['charge'])
    expect(applied(file, 'Pay')).toEqual([{ stereotype: 'stereotypes:core' }])
    // An association between them is the class diagram's, as ever.
    expect(node(file, 'Clerk.to.Pay').attributes).toMatchObject({ 'xmi:type': 'uml:Association' })
    // An extend of what is written as a class, a transition and a flow between what are no vertices or nodes.
    expect(node(file, 'Voucher.to.Pay').attributes).toMatchObject({ 'xmi:type': 'uml:Dependency', client: 'Voucher', supplier: 'Pay' })
    expect(kept(node(file, 'Voucher.to.Pay'))).toEqual({ metaclass: 'Extend', extensionPoint: 'Discount' })
    expect(node(file, 'Start.to.Idle').attributes).toMatchObject({ 'xmi:type': 'uml:Dependency', name: 'tick [ready] / count()' })
    expect(kept(node(file, 'Start.to.Idle'))).toEqual({ metaclass: 'Transition', trigger: 'tick', guard: 'ready', effect: 'count()' })
    expect(kept(node(file, 'Idle.to.Ship'))).toEqual({ metaclass: 'ControlFlow', guard: 'paid', interrupting: 'true' })
  })

  it('writes a relationship that is no UML one as a Usage, and says so', () => {
    const file = read(SHOP_C4)
    expect(node(file, 'customer.to.api').attributes).toMatchObject({ 'xmi:type': 'uml:Usage', name: 'Uses', client: 'customer', supplier: 'api' })
    expect(kept(node(file, 'customer.to.api'))).toEqual({ uml: 'none', colour: 'red', line: 'dashed' })
    expect(applied(file, 'customer.to.api')).toEqual([{ stereotype: 'C4:Relationship', technology: 'HTTPS' }])
    expect(applied(file, 'api.to.pay')).toEqual([{ stereotype: 'C4:Relationship' }])
    expect(node(file, 'api.to.pay.2').attributes.name).toBe('Refunds')
    // The boxes in their order, and the relationships in theirs, so that the import (#37) reads the diagram back.
    expect(kept(node(file, 'drillgram-model'))).toEqual({
      version: '1',
      level: 'container',
      elements: 'customer api db pay note',
      relationships: 'customer.to.api api.to.db api.to.pay api.to.pay.2',
    })
  })

  it('keeps the drawing: shapes, fills, columns, notes stuck on boxes', () => {
    const file = read(SHOP_C4)
    expect(kept(node(file, 'db'))).toEqual({ uml: 'none', shape: 'table', fill: 'blue' })
    const columns = node(file, 'db').children.find((child) => child.local === 'Extension')!.children[0]!.children
    expect(columns.map((column) => [column.local, column.attributes])).toEqual([
      ['column', { name: 'id', type: 'uuid', key: 'primary' }],
      ['column', { name: 'total' }],
    ])
    expect(kept(node(file, 'note'))).toEqual({ uml: 'none', shape: 'stickyNote', attachedTo: 'api' })
  })

  it('writes the frame as a class of its kind, with its members', () => {
    const file = read(SHOP_C4)
    expect(node(file, 'shop').attributes).toMatchObject({ 'xmi:type': 'uml:Class', name: 'Online Shop' })
    // A frame may be a UML element as its box is (a package, a component); this one is none, and says so.
    expect(kept(node(file, 'shop'))).toEqual({ role: 'boundary', members: 'api db', uml: 'none' })
    expect(applied(file, 'shop')).toEqual([{ stereotype: 'C4:SoftwareSystem' }])
  })

  it('keeps what UML says otherwise or not at all: a multiplicity as written, an end said not navigable, the label of a generalization', () => {
    const diagram: Diagram = {
      level: 'context',
      elements: [
        { id: 'A', kind: 'box', name: 'A', uml: { metaclass: 'Class', attributes: [{ name: 'x', multiplicity: '1..1' }, { name: 'y', multiplicity: 'many' }] } },
        { id: 'B', kind: 'box', name: 'B', uml: { metaclass: 'Class' } },
      ],
      relationships: [
        { from: 'A', to: 'B', uml: { metaclass: 'Association', source: { navigable: false, multiplicity: '0..*' }, target: { navigable: true } } },
        { from: 'A', to: 'B', label: 'is a', uml: { metaclass: 'Generalization', target: { role: 'parent' } } },
      ],
    }
    const file = read(diagram)
    expect(xmiProblems(write(diagram))).toEqual([])
    const [x, y] = parts(node(file, 'A'), 'ownedAttribute') as [XmlElement, XmlElement]
    expect(bounds(x)).toEqual(['1', '1'])
    expect(kept(x)).toEqual({ multiplicity: '1..1' })
    expect(bounds(y)).toEqual([undefined, undefined])
    expect(kept(y)).toEqual({ multiplicity: 'many' })
    expect(bounds(node(file, 'A.to.B.source'))).toEqual(['0', '*'])
    expect(kept(node(file, 'A.to.B.source'))).toEqual({ navigable: 'false', multiplicity: '0..*' })
    expect(kept(node(file, 'A.to.B.target'))).toBeUndefined()
    const generalization = node(file, 'A.to.B.2')
    expect(kept(generalization)).toEqual({ label: 'is a' })
    expect(generalization.children.find((child) => child.local === 'Extension')!.children[0]!.children.map((end) => end.attributes)).toEqual([
      { at: 'target', role: 'parent' },
    ])
  })

  it('writes a model without a title without a name', () => {
    const file = read({ level: 'context', elements: [{ id: 'a', kind: 'box', name: '' }], relationships: [] })
    expect(node(file, 'drillgram-model').attributes.name).toBeUndefined()
    expect(node(file, 'a').attributes.name).toBe('')
  })

  it('gives every part an id of its own that stays when the diagram grows', () => {
    const before = read(SHOP)
    const grown: Diagram = {
      ...SHOP,
      elements: [{ id: 'Admin', kind: 'person', name: 'Admin' }, ...SHOP.elements],
      relationships: [{ from: 'Admin', to: 'Order', label: 'checks' }, ...SHOP.relationships, { from: 'Customer', to: 'Order', label: 'returns' }],
    }
    const after = read(grown)
    for (const id of before.byId.keys()) expect(after.byId.has(id), id).toBe(true)
    expect(node(after, 'Customer.to.Order').attributes.name).toBe('places')
    expect(node(after, 'Customer.to.Order.2').attributes.name).toBe('returns')
    expect(write(SHOP)).toBe(write(structuredClone(SHOP)))
  })

  it('refuses a diagram that is not valid', () => {
    expect(() => write({ level: 'context', elements: [{ id: 'a', kind: 'box', name: 'A' }, { id: 'a', kind: 'box', name: 'B' }], relationships: [] })).toThrow(DiagramFormatError)
  })
})

describe('XMI of any diagram', () => {
  const word = fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_]{0,6}$/)
  const text = fc.string({ maxLength: 12 }).filter((s) => s.trim() !== '' && !/[\r\n]/.test(s))
  const multiplicity = fc.constantFrom('1', '*', '0..1', '1..*', '2..5', '1..1', 'many', '5..2')
  const visibility = fc.constantFrom('public', 'private', 'protected', 'package' as const)
  const flag = fc.option(fc.constant(true as const), { nil: undefined })
  const optional = <T>(arbitrary: fc.Arbitrary<T>) => fc.option(arbitrary, { nil: undefined })

  const diagram: fc.Arbitrary<Diagram> = fc.integer({ min: 1, max: 5 }).chain((size) => {
    const ids = Array.from({ length: size }, (_, i) => `e${i}`)
    const type = fc.oneof(text, fc.constantFrom(...ids), fc.constantFrom('String', 'Integer', 'Boolean'))
    const attribute = fc.record({ name: text, type: optional(type), visibility: optional(visibility), multiplicity: optional(multiplicity), defaultValue: optional(text), isStatic: flag, isReadOnly: flag, isDerived: flag }, { requiredKeys: ['name'] })
    const parameter = fc.record({ name: text, type: optional(type), direction: optional(fc.constantFrom('in', 'out', 'inout' as const)), multiplicity: optional(multiplicity), defaultValue: optional(text) }, { requiredKeys: ['name'] })
    const operation = fc.record({ name: text, parameters: optional(fc.array(parameter, { maxLength: 2 })), returnType: optional(type), visibility: optional(visibility), isStatic: flag, isAbstract: flag, isQuery: flag }, { requiredKeys: ['name'] })
    // Every metaclass of a box, those of the later slices too (a pseudostate has its kind), with the
    // parts each slice gives it where its metaclass has them (`ELEMENT_PARTS`): a port's type and
    // multiplicity, interfaces, an object's class and slots, a profile's application, tagged values.
    const parts: Partial<Record<UmlElementPart, fc.Arbitrary<unknown>>> = {
      classifier: text,
      slots: fc.array(fc.record({ feature: text, value: optional(text) }, { requiredKeys: ['feature'] }), { maxLength: 2 }),
      type: optional(type),
      multiplicity,
      provided: fc.uniqueArray(text, { maxLength: 2 }),
      required: fc.uniqueArray(text, { maxLength: 2 }),
      applied: fc.constant(true),
    }
    const uml: fc.Arbitrary<UmlElement> = fc.record({
      metaclass: fc.constantFrom(...UML_METACLASSES),
      visibility: optional(visibility),
      isAbstract: flag,
      stereotypes: optional(fc.uniqueArray(text, { maxLength: 2 })),
      attributes: optional(fc.array(attribute, { maxLength: 2 })),
      operations: optional(fc.array(operation, { maxLength: 2 })),
      literals: optional(fc.array(text, { maxLength: 2 })),
      ...Object.fromEntries(Object.entries(parts).map(([part, arbitrary]) => [part, optional(arbitrary!)])),
    }, { requiredKeys: ['metaclass'] }).map((one) => {
      const kept = Object.fromEntries(Object.entries(one).filter(([part, value]) => value !== undefined && (!(part in parts) || elementHas(one.metaclass, part as UmlElementPart)))) as unknown as UmlElement
      // The values of the tags of its first stereotype, as a profile gives them.
      const first = kept.stereotypes?.[0]
      const tagged = first === undefined ? kept : { ...kept, taggedValues: { [first]: { tag: 'value' } } }
      return tagged.metaclass === 'Pseudostate' ? { ...tagged, kind: 'choice' as const } : tagged
    })
    const kind = fc.constantFrom(...ELEMENT_KINDS)
    const element = (id: string): fc.Arbitrary<DiagramElement> =>
      fc.record({ kind, name: fc.string({ maxLength: 8 }), description: optional(fc.string({ minLength: 1, maxLength: 20 })), uml: optional(uml), technology: optional(word), external: optional(fc.constant(true)) }).map(({ kind, technology, ...rest }) => {
        const tech = (['person', 'softwareSystem', 'box'] as ElementKind[]).includes(kind) ? undefined : technology
        return Object.fromEntries(Object.entries({ id, kind, technology: tech, ...rest }).filter(([, value]) => value !== undefined)) as unknown as DiagramElement
      })
    const end = fc.record({ multiplicity: optional(multiplicity), role: optional(text), navigable: optional(fc.boolean()), aggregation: optional(fc.constantFrom('shared', 'composite' as const)) })
    const relationship: fc.Arbitrary<Relationship> = fc.record({
      from: fc.constantFrom(...ids),
      to: fc.constantFrom(...ids),
      label: optional(text),
      technology: optional(text),
      // Every metaclass of a connection, with any of the parts a connection can have.
      uml: optional(fc.record({
        metaclass: fc.constantFrom(...UML_CONNECTION_METACLASSES), source: optional(end), target: optional(end),
        extensionPoint: optional(text), trigger: optional(text), guard: optional(text), effect: optional(text), interrupting: flag,
        visibility: optional(fc.constantFrom('public', 'private' as const)), association: optional(text), kind: optional(fc.constantFrom('assembly', 'delegation' as const)),
      }, { requiredKeys: ['metaclass'] })),
    }).map((r) => Object.fromEntries(Object.entries(r).filter(([, value]) => value !== undefined)) as unknown as Relationship)
    return fc.record({
      elements: fc.tuple(...ids.map(element)),
      relationships: fc.array(relationship, { maxLength: 6 }),
      title: optional(text),
    }).map(({ elements, relationships, title }) => ({ level: 'context' as const, ...(title !== undefined && { title }), elements, relationships }))
  })

  it('is valid XMI of UML 2.5.1, whatever the diagram holds', () => {
    fc.assert(fc.property(diagram, (d) => {
      expect(xmiProblems(write(d))).toEqual([])
    }), { numRuns: 200 })
    // A second of work alone, up to 4.3 s on a machine with twice as many processes as it has cores (#119).
  }, 30_000)
})
