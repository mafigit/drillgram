import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { applyEvent, describeEvent, kindChangedEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import {
  ROOT_VIEW_ID,
  addObject,
  addView,
  changeKind,
  connect,
  emptyWorkspace,
  ensureViewInside,
  kindChangeProblem,
  openView,
  parseWorkspace,
  placeObject,
  serializeWorkspace,
  validateWorkspace,
} from '../workspace'
import type { BoxKind, Connection, ModelObject, Workspace } from '../workspace'

// Changing a box's kind (#58, J122): a plain box of a sketch becomes a C4 element, a container a
// software system, and so on. The box keeps its id, name, description, tags, decisions, parts and
// lines; what the new kind cannot carry goes, and the history says so. Only what the model forbids
// is refused, in words.

const object = (ws: Workspace, id: string) => ws.model.objects.find((o) => o.id === id)!
const view = (ws: Workspace, id: string) => ws.views.find((v) => v.id === id)!
const placed = (ws: Workspace, viewId: string, id: string) => Object.hasOwn(view(ws, viewId).positions, id)

/** A sketch: the plain boxes "Staff" and "Admin", a line between them, a tag on Staff and a decision about Admin. */
function sketch(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Staff', { description: 'Fleet technicians and support agents.' })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Admin')
  ws = connect(ws, ROOT_VIEW_ID, 'Staff', 'Admin', 'Repairs bikes using')
  ws = applyEvent(ws, { type: 'objectTagged', object: 'Staff', group: 'Ownership', tag: 'Fleet team' })
  ws = applyEvent(ws, { type: 'decisionAdded', title: 'One console for all staff', date: '2026-12-05', boxes: ['Admin'] })
  return ws
}

/** A software system "Ride Platform" holding the container "Ride API" (Go), which holds the component "Trips". */
function platform(): Workspace {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Ride Platform')
  ws = openView(ensureViewInside(ws, 'RidePlatform'), 'inside-RidePlatform')
  ws = addObject(ws, 'inside-RidePlatform', 'container', 'Ride API', { technology: 'Go' })
  ws = addObject(ws, 'inside-RidePlatform', 'container', 'Ride Store', { technology: 'PostgreSQL', shape: 'cylinder' })
  ws = connect(ws, 'inside-RidePlatform', 'RideAPI', 'RideStore', 'Stores rides in')
  ws = openView(ensureViewInside(ws, 'RideAPI'), 'inside-RideAPI')
  ws = addObject(ws, 'inside-RideAPI', 'component', 'Trips')
  for (const id of [ROOT_VIEW_ID, 'inside-RidePlatform', 'inside-RideAPI']) ws = openView(ws, id)
  return ws
}

describe("changing a box's kind", () => {
  it('turns plain boxes into C4 elements, keeping id, name, description, tags, decisions and the line', () => {
    const ws = sketch()
    const after = changeKind(changeKind(ws, 'Admin', { kind: 'softwareSystem' }), 'Staff', { kind: 'person' })
    expect(object(after, 'Admin').kind).toBe('softwareSystem')
    expect(object(after, 'Staff').kind).toBe('person')
    expect(after.model.objects.map((o) => [o.id, o.name, o.description, o.tags])).toEqual(ws.model.objects.map((o) => [o.id, o.name, o.description, o.tags]))
    expect(after.model.connections).toEqual(ws.model.connections)
    expect(after.decisions).toEqual(ws.decisions)
    expect(after.tags).toEqual(ws.tags)
    // The cards stay where they were, and so does the line.
    expect(view(after, ROOT_VIEW_ID).positions).toEqual(view(ws, ROOT_VIEW_ID).positions)
    expect(view(after, ROOT_VIEW_ID).connections).toEqual(view(ws, ROOT_VIEW_ID).connections)
    validateWorkspace(after)
  })

  it('keeps a technology the new kind can carry, and drops it where it cannot', () => {
    const ws = platform()
    expect(object(changeKind(ws, 'RideAPI', { kind: 'component' }), 'RideAPI').technology).toBe('Go')
    expect(object(changeKind(ws, 'RideAPI', { kind: 'softwareSystem' }), 'RideAPI').technology).toBeUndefined()
    // A box had none to give: a container made of it has none either.
    const box = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Backend')
    expect(object(changeKind(box, 'Backend', { kind: 'container' }), 'Backend').technology).toBeUndefined()
    // A shape of the Code library says its language: it is what the code is in now.
    expect(object(changeKind(ws, 'RideAPI', { kind: 'code', technology: 'Rust struct' }), 'RideAPI').technology).toBe('Rust struct')
  })

  it('takes the outline of the shape picked, and drops what only the old one had', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Rides', { shape: 'table', columns: [{ name: 'id', key: 'primary' }] })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'DB')
    const store = changeKind(ws, 'DB', { kind: 'container', shape: 'cylinder' })
    expect(object(store, 'DB')).toMatchObject({ kind: 'container', shape: 'cylinder' })
    const table = changeKind(ws, 'Rides', { kind: 'container' })
    expect(object(table, 'Rides').shape).toBeUndefined()
    expect(object(table, 'Rides').columns).toBeUndefined()
    // A person has no outline of its own to keep.
    const person = changeKind(store, 'DB', { kind: 'person' })
    expect(object(person, 'DB').shape).toBeUndefined()
    validateWorkspace(person)
  })

  it('drops external, instances and UML data the new kind cannot carry, and keeps UML parts another metaclass has too', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Payments', { external: true })
    ws = addObject(ws, ROOT_VIEW_ID, 'deploymentNode', 'Server', { technology: 'Ubuntu', instances: '1..3' })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Order', { uml: { metaclass: 'Class', attributes: [{ name: 'total' }], provided: ['Payable'] } })
    expect(object(changeKind(ws, 'Payments', { kind: 'person' }), 'Payments').external).toBe(true)
    expect(object(changeKind(ws, 'Payments', { kind: 'container' }), 'Payments').external).toBeUndefined()
    const node = object(changeKind(ws, 'Server', { kind: 'infrastructureNode' }), 'Server')
    expect(node.instances).toBeUndefined()
    expect(node.technology).toBe('Ubuntu')
    expect(object(changeKind(ws, 'Order', { kind: 'component' }), 'Order').uml).toBeUndefined()
    // An interface has attributes as a class has, but provides nothing: that part goes.
    expect(object(changeKind(ws, 'Order', { kind: 'box', uml: 'Interface' }), 'Order').uml).toEqual({ metaclass: 'Interface', attributes: [{ name: 'total' }] })
    // A pseudostate of a state machine comes with its kind.
    expect(object(changeKind(ws, 'Order', { kind: 'box', uml: 'Pseudostate', pseudostate: 'initial', shape: 'circle' }), 'Order').uml).toEqual({ metaclass: 'Pseudostate', kind: 'initial', attributes: [{ name: 'total' }] })
  })

  it('makes a box a SysML metaclass, keeping the SysML parts the new one has too, and drops SysML data where the new kind has none', () => {
    const VEHICLE = { metaclass: 'PartDefinition' as const, isAbstract: true as const, doc: 'A thing that moves', attributes: [{ name: 'mass', type: 'Real' }], ports: [{ name: 'fuel', type: 'FuelPort' }] }
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Vehicle', { sysml: VEHICLE })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Order', { uml: { metaclass: 'Class', attributes: [{ name: 'total' }] } })
    // A part usage has all a part def has: everything stays.
    expect(object(changeKind(ws, 'Vehicle', { kind: 'box', sysml: 'PartUsage' }), 'Vehicle').sysml).toEqual({ ...VEHICLE, metaclass: 'PartUsage' })
    // An item def has attributes as a part def has, but no ports: they go.
    const item = changeKind(ws, 'Vehicle', { kind: 'box', sysml: 'ItemDefinition' })
    expect(object(item, 'Vehicle').sysml).toEqual({ metaclass: 'ItemDefinition', isAbstract: true, doc: 'A thing that moves', attributes: [{ name: 'mass', type: 'Real' }] })
    validateWorkspace(item)
    // A package is a folder and keeps its doc only.
    expect(object(changeKind(ws, 'Vehicle', { kind: 'box', sysml: 'Package', shape: 'folder' }), 'Vehicle')).toMatchObject({ shape: 'folder', sysml: { metaclass: 'Package', doc: 'A thing that moves' } })
    // A kind with no SysML metaclass leaves the box nothing in SysML, as one with no UML metaclass leaves it nothing in UML.
    expect(object(changeKind(ws, 'Vehicle', { kind: 'container' }), 'Vehicle').sysml).toBeUndefined()
    expect(object(changeKind(ws, 'Vehicle', { kind: 'box', uml: 'Class' }), 'Vehicle')).toMatchObject({ uml: { metaclass: 'Class' } })
    expect(object(changeKind(ws, 'Vehicle', { kind: 'box', uml: 'Class' }), 'Vehicle').sysml).toBeUndefined()
    // A UML class becomes a part def: its UML goes, its SysML starts with the metaclass alone.
    const order = object(changeKind(ws, 'Order', { kind: 'box', sysml: 'PartDefinition' }), 'Order')
    expect(order.uml).toBeUndefined()
    expect(order.sysml).toEqual({ metaclass: 'PartDefinition' })
    // The history says what it was and what went.
    expect(describeEvent(ws, { type: 'objectKindChanged', object: 'Vehicle', kind: 'box', sysml: 'ItemDefinition' })).toBe(
      'Changed "Vehicle" from a SysML part definition to a SysML item definition, without some of its SysML data',
    )
    expect(describeEvent(ws, { type: 'objectKindChanged', object: 'Vehicle', kind: 'container' })).toBe('Changed "Vehicle" from a SysML part definition to a container, without its SysML data')
    expect(describeEvent(ws, { type: 'objectKindChanged', object: 'Order', kind: 'box', sysml: 'AttributeDefinition' })).toBe(
      'Changed "Order" from a UML class to a SysML attribute definition, without its UML data',
    )
    expect(kindChangedEvent(ws, 'Vehicle', { kind: 'box', sysml: 'ItemDefinition' })).toEqual({ type: 'objectKindChanged', object: 'Vehicle', kind: 'box', sysml: 'ItemDefinition' })
    expect(applyEvent(ws, { type: 'objectKindChanged', object: 'Vehicle', kind: 'box', sysml: 'ItemDefinition' })).toEqual(item)
    // Refused where the model forbids it, as for UML: what it is already, no metaclass of SysML's, a port usage that stands in no box.
    expect(kindChangeProblem(ws, 'Vehicle', { kind: 'box', sysml: 'PartDefinition' })).toMatch(/is a SysML part definition already/)
    expect(kindChangeProblem(ws, 'Vehicle', { kind: 'box', sysml: 'Block' as never })).toMatch(/There is no SysML metaclass Block/)
    expect(kindChangeProblem(ws, 'Vehicle', { kind: 'box', sysml: 'PortUsage' })).toMatch(/port stands on the border of a box.*stands in none/)
    expect(kindChangeProblem(platform(), 'RideAPI', { kind: 'box', sysml: 'PortUsage' })).toMatch(/holds 1 box.*a port holds none/)
    expect(kindChangeProblem(platform(), 'Trips', { kind: 'box', sysml: 'PortUsage' })).toBeUndefined()
  })

  it('keeps its parts and their view, and a deployment node that is one no more deploys nothing', () => {
    const ws = platform()
    const system = changeKind(ws, 'RideAPI', { kind: 'softwareSystem' })
    expect(object(system, 'Trips').parent).toBe('RideAPI')
    expect(object(system, 'RideAPI').parent).toBe('RidePlatform')
    expect(placed(system, 'inside-RideAPI', 'Trips')).toBe(true)
    expect(placed(system, 'inside-RidePlatform', 'RideAPI')).toBe(true)
    validateWorkspace(system)

    let deployed = addObject(ws, ROOT_VIEW_ID, 'deploymentNode', 'Server')
    deployed = openView(ensureViewInside(deployed, 'Server'), 'inside-Server')
    deployed = placeObject(deployed, 'inside-Server', 'RideAPI')
    expect(view(deployed, 'inside-Server').deployed).toEqual(['RideAPI'])
    const plain = changeKind(deployed, 'Server', { kind: 'box' })
    expect(view(plain, 'inside-Server').deployed).toBeUndefined()
    validateWorkspace(plain)
    // A container that becomes a box is deployed no more either.
    const notDeployable = changeKind(deployed, 'RideAPI', { kind: 'box' })
    expect(view(notDeployable, 'inside-Server').deployed).toBeUndefined()
    validateWorkspace(notDeployable)
  })

  it('brings a box onto the Overview by itself once it is no infrastructure node', () => {
    // Added on a deployment view of the Overview: a box of the top, which the Overview does not show.
    let ws = addView(addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Ride Platform'), ROOT_VIEW_ID, 'Live', false)
    ws = addObject(ws, ws.views.at(-1)!.id, 'infrastructureNode', 'Firewall')
    expect(object(ws, 'Firewall').parent).toBeUndefined()
    expect(placed(ws, ROOT_VIEW_ID, 'Firewall')).toBe(false)
    const box = changeKind(ws, 'Firewall', { kind: 'box', shape: 'firewall' })
    expect(placed(box, ROOT_VIEW_ID, 'Firewall')).toBe(true)
    validateWorkspace(box)
  })

  it('refuses only what the model forbids, in words, and then changes nothing', () => {
    const ws = platform()
    const gathered: Workspace = {
      ...ws,
      model: { ...ws.model, objects: ws.model.objects.map((o) => (o.id === 'RidePlatform' ? { ...o, sources: [{ workspace: 'w1', workspaceName: 'Payments team', id: 'RidePlatform' }] } : o)) },
    }
    const refusals: [Workspace, string, BoxKind, RegExp][] = [
      [ws, 'Nobody', { kind: 'person' }, /no box/],
      [ws, 'RideAPI', { kind: 'container' }, /is a container already/],
      [gathered, 'RidePlatform', { kind: 'container' }, /gathered from "Payments team"/],
      [ws, 'RideAPI', { kind: 'box', shape: 'stickyNote' }, /holds 1 box.*a sticky note holds none/],
      [ws, 'RideAPI', { kind: 'box', uml: 'Port' }, /holds 1 box.*a port holds none/],
      [ws, 'RidePlatform', { kind: 'box', uml: 'Port' }, /port stands on the border of a box.*stands in none/],
      [ws, 'RideAPI', { kind: 'person', shape: 'cylinder' }, /a person has no outline of its own/i],
      [ws, 'RideAPI', { kind: 'softwareSystem', technology: 'Go' }, /a software system has no technology/i],
      [ws, 'RideAPI', { kind: 'box', uml: 'Pseudostate' }, /pseudostate needs its kind/i],
      [ws, 'RideAPI', { kind: 'box', pseudostate: 'initial' }, /only a pseudostate has a kind/i],
    ]
    for (const [before, id, to, said] of refusals) {
      expect(kindChangeProblem(before, id, to)).toMatch(said)
      expect(changeKind(before, id, to)).toBe(before)
      expect(applyEvent(before, { type: 'objectKindChanged', object: id, ...to })).toBe(before)
    }
    // Hints may warn about what it is now; they never refuse it. A box with parts may become anything that holds.
    expect(kindChangeProblem(ws, 'RideAPI', { kind: 'person' })).toBeUndefined()
    expect(kindChangeProblem(ws, 'Trips', { kind: 'box', uml: 'Port' })).toBeUndefined()
    expect(kindChangeProblem(ws, 'Trips', { kind: 'deploymentNode' })).toBeUndefined()
  })

  it('is an event, which says what it changed and what went, and which one undo takes back', () => {
    const ws = platform()
    const system: WorkspaceEvent = { type: 'objectKindChanged', object: 'RideAPI', kind: 'softwareSystem' }
    expect(describeEvent(ws, system)).toBe('Changed "Ride API" from a container to a software system, without its technology "Go"')
    expect(applyEvent(ws, system)).toEqual(changeKind(ws, 'RideAPI', { kind: 'softwareSystem' }))
    expect(describeEvent(ws, { type: 'objectKindChanged', object: 'RideAPI', kind: 'component' })).toBe('Changed "Ride API" from a container to a component')
    expect(describeEvent(ws, { type: 'objectKindChanged', object: 'RideStore', kind: 'box' })).toBe('Changed "Ride Store" from a container drawn as a cylinder to a box, without its technology "PostgreSQL"')
    expect(describeEvent(ws, { type: 'objectKindChanged', object: 'Trips', kind: 'box', uml: 'Class' })).toBe('Changed "Trips" from a component to a UML class')
    const node = addObject(ws, ROOT_VIEW_ID, 'deploymentNode', 'Server', { technology: 'Ubuntu', instances: '2' })
    expect(describeEvent(node, { type: 'objectKindChanged', object: 'Server', kind: 'box', shape: 'cylinder' })).toBe('Changed "Server" from a deployment node to a cylinder, without its technology "Ubuntu" and its instances "2"')
  })

  it('gives the event a solution sends, or nothing where there is nothing to change', () => {
    const ws = platform()
    expect(kindChangedEvent(ws, 'RideAPI', { kind: 'softwareSystem' })).toEqual({ type: 'objectKindChanged', object: 'RideAPI', kind: 'softwareSystem' })
    expect(kindChangedEvent(ws, 'RideStore', { kind: 'container', shape: 'cylinder' })).toBeUndefined()
    expect(kindChangedEvent(ws, 'Nobody', { kind: 'person' })).toBeUndefined()
  })

  it('keeps every id, name and line, and gives a valid workspace, whatever kinds a box takes and gives back', () => {
    const KINDS: BoxKind[] = [
      { kind: 'box' },
      { kind: 'person' },
      { kind: 'softwareSystem' },
      { kind: 'container' },
      { kind: 'container', shape: 'device' },
      { kind: 'component' },
      { kind: 'code', technology: 'Go struct' },
      { kind: 'infrastructureNode' },
      { kind: 'deploymentNode' },
      { kind: 'box', shape: 'cylinder' },
      { kind: 'box', uml: 'Class' },
      { kind: 'box', uml: 'Pseudostate', pseudostate: 'choice', shape: 'diamond' },
      { kind: 'box', sysml: 'PartDefinition' },
      { kind: 'box', sysml: 'AttributeUsage' },
      { kind: 'box', sysml: 'Package', shape: 'folder' },
    ]
    const model = fc.record({
      parents: fc.array(fc.nat(), { minLength: 2, maxLength: 6 }),
      kinds: fc.array(fc.nat(KINDS.length - 1), { minLength: 6, maxLength: 6 }),
      links: fc.array(fc.tuple(fc.nat(5), fc.nat(5)), { maxLength: 8 }),
      steps: fc.array(fc.tuple(fc.constantFrom('kind', 'place', 'move'), fc.nat(5), fc.nat(KINDS.length - 1), fc.nat(9)), { maxLength: 10 }),
    })
    fc.assert(
      fc.property(model, ({ parents, kinds, links, steps }) => {
        let ws = emptyWorkspace()
        const ids: string[] = []
        parents.forEach((p, i) => {
          const parent = p % (i + 1) === i ? undefined : ids[p % (i + 1)]
          if (parent !== undefined) ws = ensureViewInside(ws, parent)
          const { kind, shape, technology } = KINDS[kinds[i]!]!
          ws = addObject(ws, parent === undefined ? ROOT_VIEW_ID : `inside-${parent}`, kind, `Box ${i}`, { ...(shape && { shape }), ...(technology && { technology }) })
          ids.push(ws.model.objects.at(-1)!.id)
        })
        const connections: Connection[] = links
          .filter(([a, b]) => a < ids.length && b < ids.length && a !== b)
          .map(([a, b], i) => ({ id: `c${i + 1}`, from: ids[a]!, to: ids[b]! }))
        ws = { ...ws, model: { ...ws.model, connections } }
        for (const id of ids) ws = openView(ws, `inside-${id}`)
        ws = openView(ws, ROOT_VIEW_ID)
        const original = new Map(ws.model.objects.map((o): [string, ModelObject] => [o.id, o]))
        const viewIds = ws.views.map((v) => v.id)
        for (const [what, a, k, v] of steps) {
          const id = ids[a % ids.length]!
          const event: WorkspaceEvent =
            what === 'kind' ? { type: 'objectKindChanged', object: id, ...KINDS[k]! }
            : what === 'place' ? { type: 'objectPlaced', view: viewIds[v % viewIds.length]!, object: id }
            : { type: 'objectMovedInto', object: id, into: ids[k % ids.length] }
          ws = applyEvent(ws, event)
          validateWorkspace(ws)
          for (const each of ws.views.map((x) => x.id)) ws = openView(ws, each)
        }
        // Each box given its first kind back: its kind again, its id, its name and every line kept.
        for (const id of ids) {
          const was = original.get(id)!
          ws = applyEvent(ws, { type: 'objectKindChanged', object: id, kind: was.kind, ...(was.shape && { shape: was.shape }), ...(was.technology && was.kind === 'code' && { technology: was.technology }) })
          validateWorkspace(ws)
        }
        expect(ws.model.objects.map((o) => [o.id, o.name, o.kind, o.shape])).toEqual(ids.map((id) => [id, original.get(id)!.name, original.get(id)!.kind, original.get(id)!.shape]))
        expect(ws.model.connections).toEqual(connections)
        expect(parseWorkspace(serializeWorkspace(ws)).model).toEqual(ws.model)
      }),
    )
  })
})
