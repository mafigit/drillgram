import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { ROOT_VIEW_ID, addObject, connect, editObject, emptyWorkspace, ensureViewInside, renameObject, validateWorkspace } from '../workspace'
import type { Workspace } from '../workspace'
import { applyEvent, describeEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { gatherSources, landscapeOf, linkedFrom, workspaceSources } from '../gather'
import type { GatheredSource } from '../gather'

// A landscape gathered from the workspaces of its teams (J99): each team's people and software
// systems, and the relationships between them, come in as linked boxes; the same box of two
// teams is one; "Update from sources" brings renames, new and removed systems in.

const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id

/** Team A: "Customer" uses "Internet Banking" (whose "API" container calls the external "Core Banking System"). */
function teamA(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Customer', { description: 'A customer of the bank' })
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Internet Banking')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Core Banking System', { external: true })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'A note on the side')
  ws = connect(ws, ROOT_VIEW_ID, idOf(ws, 'Customer'), idOf(ws, 'Internet Banking'), 'Uses')
  ws = ensureViewInside(ws, idOf(ws, 'Internet Banking'))
  ws = addObject(ws, `inside-${idOf(ws, 'Internet Banking')}`, 'container', 'API', { technology: 'Go' })
  // Made inside "Internet Banking": the Overview draws it one level up.
  const call = { id: 'c9', from: idOf(ws, 'API'), to: idOf(ws, 'Core Banking System'), label: 'Gets accounts from', technology: 'HTTPS' }
  return { ...ws, model: { ...ws.model, connections: [...ws.model.connections, call] } }
}

/** Team B owns "Core Banking System", used by "Back-office staff". */
function teamB(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Core Banking System', { description: 'Keeps the accounts' })
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Back-office staff')
  ws = connect(ws, ROOT_VIEW_ID, idOf(ws, 'Back-office staff'), idOf(ws, 'Core Banking System'), 'Investigates problems in')
  return ws
}

const A = () => landscapeOf(teamA(), 'ws-a', 'Payments team')
const B = () => landscapeOf(teamB(), 'ws-b', 'Core team')

describe('landscapeOf', () => {
  it('takes the people and software systems of the Overview, and lifts what connects them', () => {
    const source = A()
    expect(source.boxes.map((box) => box.name)).toEqual(['Customer', 'Internet Banking', 'Core Banking System'])
    expect(source.boxes.find((box) => box.name === 'Core Banking System')).toMatchObject({ external: true })
    expect(source.relationships).toEqual([
      { from: 'Customer', to: 'InternetBanking', label: 'Uses' },
      { from: 'InternetBanking', to: 'CoreBankingSystem', label: 'Gets accounts from', technology: 'HTTPS' },
    ])
  })
})

describe('gatherSources', () => {
  it('brings each source in as linked boxes on the Overview, and the same box of two sources is one', () => {
    const ws = gatherSources(emptyWorkspace(), [A(), B()])
    expect(() => validateWorkspace(ws)).not.toThrow()
    const names = ws.model.objects.map((o) => o.name)
    expect(names.sort()).toEqual(['Back-office staff', 'Core Banking System', 'Customer', 'Internet Banking'])
    const core = ws.model.objects.find((o) => o.name === 'Core Banking System')!
    // Team B owns it: not external, with B's description; both teams are its sources.
    expect(core.external).toBeUndefined()
    expect(core.description).toBe('Keeps the accounts')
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
    const own = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'internet  banking')
    const ws = gatherSources(own, [A()])
    expect(ws.model.objects.filter((o) => o.kind === 'softwareSystem' && /banking/i.test(o.name) && !/core/i.test(o.name))).toHaveLength(1)
    expect(ws.model.objects.find((o) => o.name === 'Internet Banking')?.sources).toHaveLength(1)
  })

  it('brings renames, new and removed systems in on an update', () => {
    let ws = gatherSources(emptyWorkspace(), [A(), B()])
    const customer = idOf(ws, 'Customer')
    let a = teamA()
    a = renameObject(a, idOf(a, 'Internet Banking'), 'Online Banking')
    a = addObject(a, ROOT_VIEW_ID, 'softwareSystem', 'ATM')
    const b = teamB()
    // Team B no longer has "Back-office staff".
    const bLater = { ...b, model: { objects: b.model.objects.filter((o) => o.name !== 'Back-office staff'), connections: [] } }
    ws = gatherSources(ws, [landscapeOf(a, 'ws-a', 'Payments team'), landscapeOf(bLater, 'ws-b', 'Core team')])
    expect(ws.model.objects.map((o) => o.name).sort()).toEqual(['ATM', 'Core Banking System', 'Customer', 'Online Banking'])
    // The same box, renamed: its id stays.
    expect(idOf(ws, 'Customer')).toBe(customer)
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('keeps a box another source still has, and drops a source when its owner removes the box', () => {
    let ws = gatherSources(emptyWorkspace(), [A(), B()])
    const b = teamB()
    const empty = { ...b, model: { objects: [], connections: [] } }
    ws = gatherSources(ws, [landscapeOf(empty, 'ws-b', 'Core team')])
    const core = ws.model.objects.find((o) => o.name === 'Core Banking System')!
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

  it('is one change of the log, said in words, undone in one step', () => {
    const event: WorkspaceEvent = { type: 'workspacesGathered', view: ROOT_VIEW_ID, sources: [A(), B()] }
    const before = emptyWorkspace()
    expect(describeEvent(before, event)).toBe('Gathered from "Payments team" and "Core team": 4 added')
    const after = applyEvent(before, event)
    expect(describeEvent(after, { type: 'workspacesGathered', view: ROOT_VIEW_ID, sources: [A(), B()], update: true })).toBe('Updated from 2 workspaces')
  })

  it('gives a workspace validateWorkspace accepts, whatever the sources say', () => {
    const name = fc.constantFrom('Customer', 'Core', 'core', 'ATM', 'Staff')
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
