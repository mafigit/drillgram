import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { ROOT_VIEW_ID, addObject, connect, editObject, emptyWorkspace, ensureViewInside, parseWorkspace, renameObject, validateWorkspace } from '../workspace'
import type { Workspace } from '../workspace'
import { applyEvent, describeEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { gatherSources, landscapeOf, linkedFrom, workspaceSources } from '../gather'
import type { GatheredSource } from '../gather'

// A landscape gathered from the workspaces of its teams (J99): each team's people and software
// systems, and the relationships between them, come in as linked boxes; the same box of two
// teams is one; "Update from sources" brings renames, new and removed systems in.

const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id

/** Team A: "Customer" uses "Ride Platform" (whose "API" container calls the external "Fleet Registry"). */
function teamA(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Customer', { description: 'A rider' })
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Ride Platform')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Fleet Registry', { external: true })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'A note on the side')
  ws = connect(ws, ROOT_VIEW_ID, idOf(ws, 'Customer'), idOf(ws, 'Ride Platform'), 'Uses')
  ws = ensureViewInside(ws, idOf(ws, 'Ride Platform'))
  ws = addObject(ws, `inside-${idOf(ws, 'Ride Platform')}`, 'container', 'API', { technology: 'Go' })
  // Made inside "Ride Platform": the Overview draws it one level up.
  const call = { id: 'c9', from: idOf(ws, 'API'), to: idOf(ws, 'Fleet Registry'), label: 'Gets bikes from', technology: 'HTTPS' }
  return { ...ws, model: { ...ws.model, connections: [...ws.model.connections, call] } }
}

/** Team B owns "Fleet Registry", used by "Back-office staff". */
function teamB(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Fleet Registry', { description: 'Keeps the bikes' })
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Back-office staff')
  ws = connect(ws, ROOT_VIEW_ID, idOf(ws, 'Back-office staff'), idOf(ws, 'Fleet Registry'), 'Investigates problems in')
  return ws
}

const A = () => landscapeOf(teamA(), 'ws-a', 'Payments team')
const B = () => landscapeOf(teamB(), 'ws-b', 'Core team')

describe('landscapeOf', () => {
  it('takes the people and software systems of the Overview, and lifts what connects them', () => {
    const source = A()
    expect(source.boxes.map((box) => box.name)).toEqual(['Customer', 'Ride Platform', 'Fleet Registry'])
    expect(source.boxes.find((box) => box.name === 'Fleet Registry')).toMatchObject({ external: true })
    expect(source.relationships).toEqual([
      { from: 'Customer', to: 'RidePlatform', label: 'Uses' },
      { from: 'RidePlatform', to: 'FleetRegistry', label: 'Gets bikes from', technology: 'HTTPS' },
    ])
  })
})

describe('gatherSources', () => {
  it('gives a system named __proto__ an id it can stand under', () => {
    // An id is a key of a view's positions, and `__proto__` is no key of a plain object.
    const team = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', '__proto__')
    const ws = gatherSources(emptyWorkspace(), [landscapeOf(team, 'ws-p', 'Odd team')])
    expect(idOf(ws, '__proto__')).not.toBe('__proto__')
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('brings each source in as linked boxes on the Overview, and the same box of two sources is one', () => {
    const ws = gatherSources(emptyWorkspace(), [A(), B()])
    expect(() => validateWorkspace(ws)).not.toThrow()
    const names = ws.model.objects.map((o) => o.name)
    expect(names.sort()).toEqual(['Back-office staff', 'Customer', 'Fleet Registry', 'Ride Platform'])
    const core = ws.model.objects.find((o) => o.name === 'Fleet Registry')!
    // Team B owns it: not external, with B's description; both teams are its sources.
    expect(core.external).toBeUndefined()
    expect(core.description).toBe('Keeps the bikes')
    expect(linkedFrom(core)).toBe('Payments team and Core team')
    expect(ws.model.connections).toHaveLength(3)
    const overview = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
    expect(Object.keys(overview.positions)).toHaveLength(4)
    expect(overview.connections).toHaveLength(3)
    expect(workspaceSources(ws)).toEqual([
      { workspace: 'ws-a', name: 'Payments team' },
      { workspace: 'ws-b', name: 'Core team' },
    ])
  })

  it('links a box this workspace drew itself by its kind and name', () => {
    const own = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'ride  platform')
    const ws = gatherSources(own, [A()])
    expect(ws.model.objects.filter((o) => o.kind === 'softwareSystem' && /platform/i.test(o.name))).toHaveLength(1)
    expect(ws.model.objects.find((o) => o.name === 'Ride Platform')?.sources).toHaveLength(1)
  })

  it('brings renames, new and removed systems in on an update', () => {
    let ws = gatherSources(emptyWorkspace(), [A(), B()])
    const customer = idOf(ws, 'Customer')
    let a = teamA()
    a = renameObject(a, idOf(a, 'Ride Platform'), 'Bike Rentals')
    a = addObject(a, ROOT_VIEW_ID, 'softwareSystem', 'Docking Station')
    const b = teamB()
    // Team B no longer has "Back-office staff".
    const bLater = { ...b, model: { objects: b.model.objects.filter((o) => o.name !== 'Back-office staff'), connections: [] } }
    ws = gatherSources(ws, [landscapeOf(a, 'ws-a', 'Payments team'), landscapeOf(bLater, 'ws-b', 'Core team')])
    expect(ws.model.objects.map((o) => o.name).sort()).toEqual(['Bike Rentals', 'Customer', 'Docking Station', 'Fleet Registry'])
    // The same box, renamed: its id stays.
    expect(idOf(ws, 'Customer')).toBe(customer)
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('keeps a box another source still has, and drops a source when its owner removes the box', () => {
    let ws = gatherSources(emptyWorkspace(), [A(), B()])
    const b = teamB()
    const empty = { ...b, model: { objects: [], connections: [] } }
    ws = gatherSources(ws, [landscapeOf(empty, 'ws-b', 'Core team')])
    const core = ws.model.objects.find((o) => o.name === 'Fleet Registry')!
    expect(linkedFrom(core)).toBe('Payments team')
    // Only team A names it now, as not its own.
    expect(core.external).toBe(true)
  })

  it('takes name and description from the sources: a local edit keeps them, a rename is refused', () => {
    const ws = gatherSources(emptyWorkspace(), [A()])
    const id = idOf(ws, 'Customer')
    expect(renameObject(ws, id, 'Client')).toBe(ws)
    const edited = editObject(ws, id, 'Client', { description: 'Someone else', shape: '' })
    expect(edited).toBe(ws)
  })

  it('changes nothing when the sources say what is there', () => {
    const ws = gatherSources(emptyWorkspace(), [A(), B()])
    expect(gatherSources(ws, [A(), B()])).toBe(ws)
  })

  it('changes nothing either where a file another tool wrote has the keys in another order', () => {
    const ws = gatherSources(emptyWorkspace(), [A(), B()])
    const turned = <T extends object>(one: T): T => Object.fromEntries(Object.entries(one).reverse()) as T
    const linked = <T extends { sources?: object[] }>(one: T): T => turned({ ...one, ...(one.sources && { sources: one.sources.map(turned) }) })
    const other = parseWorkspace(JSON.stringify({ ...ws, model: { connections: ws.model.connections.map(linked), objects: ws.model.objects.map(linked) } }))
    expect(JSON.stringify(other.model)).not.toBe(JSON.stringify(ws.model))
    const event: WorkspaceEvent = { type: 'workspacesGathered', view: ROOT_VIEW_ID, sources: [A(), B()], update: true }
    expect(applyEvent(other, event)).toBe(other)
    // What a source says anew is a change as ever.
    const renamed = { ...A(), boxes: A().boxes.map((box) => (box.name === 'Customer' ? { ...box, name: 'Rider' } : box)) }
    expect(applyEvent(other, { ...event, sources: [renamed, B()] } as WorkspaceEvent)).not.toBe(other)
  })

  it('is one change of the log, said in words, undone in one step', () => {
    const event: WorkspaceEvent = { type: 'workspacesGathered', view: ROOT_VIEW_ID, sources: [A(), B()] }
    const before = emptyWorkspace()
    expect(describeEvent(before, event)).toBe('Gathered from "Payments team" and "Core team": 4 added')
    const after = applyEvent(before, event)
    expect(describeEvent(after, { type: 'workspacesGathered', view: ROOT_VIEW_ID, sources: [A(), B()], update: true })).toBe('Updated from 2 workspaces')
  })

  it('gives a workspace validateWorkspace accepts, whatever the sources say', () => {
    const name = fc.constantFrom('Customer', 'Core', 'core', 'Docking Station', 'Staff')
    const box = fc.record({ id: fc.constantFrom('a', 'b', 'c', 'd'), kind: fc.constantFrom('person' as const, 'softwareSystem' as const), name, external: fc.option(fc.constant(true as const), { nil: undefined }) })
    const source = (workspace: string): fc.Arbitrary<GatheredSource> =>
      fc.record({
        workspace: fc.constant(workspace),
        name: fc.constantFrom('Team', 'Other team'),
        boxes: fc.uniqueArray(box, { selector: (b) => b.id, maxLength: 4 }).map((boxes) => boxes.map(({ external, ...rest }) => ({ ...rest, ...(external && { external }) }))),
        relationships: fc.array(fc.record({ from: fc.constantFrom('a', 'b', 'c', 'd'), to: fc.constantFrom('a', 'b', 'c', 'd'), label: fc.constantFrom('Uses', 'Calls') }), { maxLength: 4 }),
      })
    fc.assert(
      fc.property(fc.array(fc.array(fc.oneof(source('ws-1'), source('ws-2')), { maxLength: 2 }), { maxLength: 4 }), (rounds) => {
        let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Core')
        for (const sources of rounds) {
          ws = gatherSources(ws, sources)
          validateWorkspace(ws)
        }
      }),
    )
  })
})
