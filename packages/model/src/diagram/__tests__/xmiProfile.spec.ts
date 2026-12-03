import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, UML_METACLASS_GENERALS, addObject, applyEvent, diagramOfView, emptyWorkspace, xmiFormat } from '../../index'
import type { Workspace } from '../../index'
import { readXmi, xmiProblems } from '../../uml/testing/xmiSchema'
import type { XmiFile, XmlElement } from '../../uml/testing/xmiSchema'

// A profile in XMI 2.5.1 (UML 15/15 on #36): a profile the workspace defines is written as a
// `uml:Profile` with its stereotypes, the metaclasses they extend and their tags; a box that applies
// a stereotype of it gets an instance of that stereotype with its tagged values. Stereotypes given
// as free text stay those of the file's profile "Stereotypes".

const L = ROOT_VIEW_ID
const UML = 'http://www.omg.org/spec/UML/20161101'

/** «Entity» extends Class with `table: String` and `rows: Integer = 0`; Order is an entity of the table orders. */
function shop(): Workspace {
  let ws = applyEvent(emptyWorkspace(), {
    type: 'stereotypeDefined',
    profile: 'Persistence',
    stereotype: 'Entity',
    extends: ['Class'],
    tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer', defaultValue: '0' }],
  })
  ws = addObject(ws, L, 'box', 'Order', { uml: { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders' } } } })
  return addObject(ws, L, 'box', 'Api', { uml: { metaclass: 'Interface', stereotypes: ['remote'] } })
}

const profileOf = (ws: Workspace) => ws.model.objects.find((o) => o.uml?.metaclass === 'Profile')!
const write = (ws: Workspace, view = L) => xmiFormat.serialize(diagramOfView(ws, view))
const parts = (element: XmlElement, property: string) => element.children.filter((child) => child.local === property)
const node = (file: XmiFile, id: string): XmlElement => {
  const found = file.byId.get(id)
  if (!found) throw new Error(`no element ${id}`)
  return found
}
/** The stereotypes applied at the root to an element, by any `base_`: `Persistence:Entity` with their tags. */
const applied = (file: XmiFile, id: string) =>
  file.root.children
    .filter((child) => Object.entries(child.attributes).some(([name, value]) => name.startsWith('base_') && value === id))
    .map((child) => {
      const prefix = Object.entries(file.root.attributes).find(([name, value]) => name.startsWith('xmlns:') && value === child.ns)?.[0].slice(6)
      const tags = Object.fromEntries(Object.entries(child.attributes).filter(([name]) => name !== 'xmi:id'))
      return { stereotype: `${prefix}:${child.local}`, ...tags }
    })
const kept = (element: XmlElement) =>
  element.children.find((child) => child.local === 'Extension')?.children.find((child) => child.local === 'drillgram')

describe('a profile in XMI', () => {
  it('is written valid, on a view that shows the profile and a class with its stereotype', () => {
    expect(xmiProblems(write(shop()))).toEqual([])
  })

  it('is a uml:Profile with its stereotypes, each extending its metaclasses, with its tags', () => {
    const ws = shop()
    const file = readXmi(write(ws))
    const profile = node(file, profileOf(ws).id)
    expect(profile.parent).toBe(file.root)
    expect(profile.attributes).toMatchObject({ name: 'Persistence', URI: `https://github.com/mafigit/drillgram/xmi/profile/${profileOf(ws).id}` })
    const reference = parts(profile, 'metaclassReference')
    expect(reference.map((one) => parts(one, 'importedElement')[0]?.attributes.href)).toEqual([`${UML}/UML.xmi#Class`])

    const entity = node(file, 'Entity')
    expect(entity.parent).toBe(profile)
    expect(entity.attributes).toMatchObject({ 'xmi:type': 'uml:Stereotype', name: 'Entity' })
    const attributes = parts(entity, 'ownedAttribute')
    expect(attributes.map((one) => one.attributes.name)).toEqual(['base_Class', 'table', 'rows'])
    expect(parts(attributes[0]!, 'type')[0]?.attributes.href).toBe(`${UML}/UML.xmi#Class`)
    expect(parts(attributes[1]!, 'type')[0]?.attributes.href).toBe(`${UML}/PrimitiveTypes.xmi#String`)
    expect(parts(attributes[2]!, 'defaultValue')[0]?.children[0]?.text).toBe('0')

    const extension = node(file, attributes[0]!.attributes.association!)
    expect(extension.attributes['xmi:type']).toBe('uml:Extension')
    expect(extension.parent).toBe(profile)
    expect(parts(extension, 'ownedEnd')[0]?.attributes).toMatchObject({ 'xmi:type': 'uml:ExtensionEnd', type: 'Entity', aggregation: 'composite' })
  })

  it('is applied to the model, and a class that has its stereotype is an instance of it with its tagged values', () => {
    const ws = shop()
    const file = readXmi(write(ws))
    const model = node(file, 'drillgram-model')
    expect(parts(model, 'profileApplication').map((one) => one.attributes.appliedProfile)).toContain(profileOf(ws).id)
    expect(applied(file, 'Order')).toEqual([{ stereotype: 'Persistence:Entity', base_Class: 'Order', table: 'orders' }])
  })

  it('keeps a stereotype given as free text in the profile of the file, as before profiles', () => {
    const file = readXmi(write(shop()))
    expect(applied(file, 'Api')).toEqual([{ stereotype: 'stereotypes:remote', base_Element: 'Api' }])
  })

  it('writes the profile\'s own diagram valid: its boxes are the profile, the stereotype and the reference to the metaclass, its line the extension', () => {
    const ws = shop()
    const inside = ws.views.find((view) => view.scope === profileOf(ws).id)!.id
    const text = write(ws, inside)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    // The profile is the frame of its diagram.
    expect(kept(node(file, profileOf(ws).id))?.attributes.role).toBe('boundary')
    expect(node(file, 'Class').attributes['xmi:type']).toBe('uml:ElementImport')
    expect(node(file, 'Class').parent).toBe(node(file, profileOf(ws).id))
    expect(node(file, 'Entity.to.Class').attributes['xmi:type']).toBe('uml:Extension')
  })

  it('keeps a value of a tag the stereotype does not have in Drillgram\'s extension, and stays valid', () => {
    const ws = applyEvent(shop(), { type: 'objectEdited', object: 'Order', name: 'Order', details: { uml: { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders', colour: 'red' } } } } })
    const text = write(ws)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const [instance] = file.root.children.filter((child) => child.attributes.base_Class === 'Order')
    expect(instance?.attributes.colour).toBeUndefined()
    expect(kept(instance!)?.children.map((tag) => tag.attributes)).toEqual([{ name: 'colour', value: 'red' }])
  })

  it('stays valid when a stereotype is applied to a box of a metaclass it does not extend: a hint says so, the file keeps it as given', () => {
    const ws = addObject(shop(), L, 'box', 'Payable', { uml: { metaclass: 'Interface', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'payments' } } } })
    const text = write(ws)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    expect(applied(file, 'Payable')).toEqual([{ stereotype: 'stereotypes:Entity', base_Element: 'Payable' }])
  })

  it('writes an «apply» from a box that is no package as a dependency, its metaclass kept', () => {
    let ws = shop()
    ws = applyEvent(ws, { type: 'connected', view: L, from: 'Order', to: profileOf(ws).id, uml: { metaclass: 'ProfileApplication' } })
    const text = write(ws)
    expect(xmiProblems(text)).toEqual([])
    const dependency = node(readXmi(text), `Order.to.${profileOf(ws).id}`)
    expect(dependency.attributes['xmi:type']).toBe('uml:Dependency')
    expect(kept(dependency)?.attributes.metaclass).toBe('ProfileApplication')
  })
})

describe('a profile applied to a package, in XMI (UML 9/15 with 15/15)', () => {
  /** shop() with the package Sales, which applies Persistence by an «apply». */
  function sales(): Workspace {
    let ws = addObject(shop(), L, 'box', 'Sales', { uml: { metaclass: 'Package' } })
    ws = applyEvent(ws, { type: 'connected', view: L, from: 'Sales', to: profileOf(ws).id, uml: { metaclass: 'ProfileApplication' } })
    return ws
  }

  it('writes the package as a uml:Package that keeps the profile application of its «apply», as UML does', () => {
    const ws = sales()
    const text = write(ws)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const pkg = node(file, 'Sales')
    expect(pkg.attributes).toMatchObject({ 'xmi:type': 'uml:Package', name: 'Sales' })
    expect(parts(pkg, 'profileApplication').map((one) => one.attributes)).toEqual([
      { 'xmi:type': 'uml:ProfileApplication', 'xmi:id': `Sales.to.${profileOf(ws).id}`, appliedProfile: profileOf(ws).id },
    ])
  })

  it('applies a stereotype that extends Package to a package by its base_Package', () => {
    let ws = applyEvent(sales(), { type: 'stereotypeDefined', profile: 'Persistence', stereotype: 'Layer', extends: ['Package'], tags: [{ name: 'tier', type: 'Integer' }] })
    ws = applyEvent(ws, { type: 'objectEdited', object: 'Sales', name: 'Sales', details: { uml: { metaclass: 'Package', stereotypes: ['Layer'], taggedValues: { Layer: { tier: '2' } } } } })
    const text = write(ws)
    expect(xmiProblems(text)).toEqual([])
    expect(applied(readXmi(text), 'Sales')).toEqual([{ stereotype: 'Persistence:Layer', base_Package: 'Sales', tier: '2' }])
  })

  it('keeps an «apply» from what is no package a dependency, and a package with features a class', () => {
    let ws = sales()
    ws = applyEvent(ws, { type: 'objectEdited', object: 'Sales', name: 'Sales', details: { uml: { metaclass: 'Package', attributes: [{ name: 'region' }] } } })
    const text = write(ws)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    expect(node(file, 'Sales').attributes['xmi:type']).toBe('uml:Class')
    expect(node(file, `Sales.to.${profileOf(ws).id}`).attributes['xmi:type']).toBe('uml:Dependency')
  })
})

describe('a stereotype on a box of the later diagrams, in XMI', () => {
  it('stays valid on a component, a port, a part, a node, an artifact and an object, and keeps their tagged values', () => {
    let ws = applyEvent(emptyWorkspace(), {
      type: 'stereotypeDefined',
      profile: 'Ops',
      stereotype: 'Owned',
      extends: ['Component', 'Port', 'Property', 'Node', 'Artifact', 'InstanceSpecification'],
      tags: [{ name: 'team', type: 'String' }],
    })
    const owned = (team: string) => ({ stereotypes: ['Owned'], taggedValues: { Owned: { team } } })
    ws = addObject(ws, L, 'box', 'Orders', { uml: { metaclass: 'Component', ...owned('checkout') } })
    ws = addObject(ws, L, 'box', 'api', { uml: { metaclass: 'Port', ...owned('edge') } })
    ws = addObject(ws, L, 'box', 'engine', { uml: { metaclass: 'Property', ...owned('core') } })
    ws = addObject(ws, L, 'deploymentNode', 'Server', { uml: { metaclass: 'Node', ...owned('platform') } })
    ws = addObject(ws, L, 'box', 'shop.jar', { uml: { metaclass: 'Artifact', ...owned('build') } })
    ws = addObject(ws, L, 'box', 'order1', { uml: { metaclass: 'InstanceSpecification', classifier: 'Order', ...owned('sales') } })
    const text = write(ws)
    expect(xmiProblems(text)).toEqual([])
    for (const team of ['checkout', 'edge', 'core', 'platform', 'build', 'sales']) expect(text).toContain(`"${team}"`)
  })
})

describe('the metaclasses a stereotype extends, in XMI', () => {
  it('writes an extension of each metaclass of UML the profile knows valid, and one UML lacks as an import of Element under its name', () => {
    const metaclasses = [...Object.keys(UML_METACLASS_GENERALS), 'Klass']
    const ws = applyEvent(emptyWorkspace(), { type: 'stereotypeDefined', profile: 'All', stereotype: 'Any', extends: metaclasses })
    const profile = profileOf(ws)
    const inside = ws.views.find((view) => view.scope === profile.id)!.id
    expect(xmiProblems(write(ws, inside))).toEqual([])
    const file = readXmi(write(ws, inside))
    const klass = ws.model.objects.find((o) => o.name === 'Klass')!
    expect(node(file, klass.id).attributes).toMatchObject({ 'xmi:type': 'uml:ElementImport', alias: 'Klass' })
    expect(parts(node(file, klass.id), 'importedElement')[0]?.attributes.href).toBe(`${UML}/UML.xmi#Element`)
  })
})
