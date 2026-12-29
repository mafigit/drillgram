import { describe, expect, it } from 'vitest'
import type { Diagram, DiagramElement, Relationship } from '../model'
import { readPlantUml } from '../plantumlRead'
import { ROOT_VIEW_ID, addFlow, addObject, addView, emptyWorkspace, findViewInside, importDiagram, parseWorkspace, serializeWorkspace } from '../workspace'
import type { Workspace } from '../workspace'

// A deployment diagram brought onto a view keeps what any other diagram keeps (J91, J187): its
// boundary with its members inside, the UML of its boxes and lines, its notation, the ports on
// their borders, the notes on their cards. Only what it shares with the workspace is its own: a
// container or software system in a node is an instance of the box of that kind and name.

const node = (id: string, more: Partial<DiagramElement> = {}): DiagramElement => ({ id, kind: 'deploymentNode', name: id, ...more })
const container = (id: string, more: Partial<DiagramElement> = {}): DiagramElement => ({ id, kind: 'container', name: id, ...more })
const deployment = (elements: DiagramElement[], relationships: Relationship[] = [], more: Partial<Diagram> = {}): Diagram => ({ level: 'deployment', elements, relationships, ...more })
const onto = (ws: Workspace, diagram: Diagram, view = ROOT_VIEW_ID) => importDiagram(ws, view, diagram)
const box = (ws: Workspace, name: string) => {
  const found = ws.model.objects.filter((o) => o.name === name)
  expect(found, name).toHaveLength(1)
  return found[0]!
}
const cards = (ws: Workspace, view: string) => Object.keys(ws.views.find((v) => v.id === view)!.positions)
const inside = (ws: Workspace, id: string) => findViewInside(ws, id)!
/** Each line as "from -> to", with its label and what it is in UML; every end is a box of the workspace. */
const lines = (ws: Workspace) => {
  expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  return ws.model.connections.map((c) => [`${c.from} -> ${c.to}`, c.label, c.uml?.metaclass].filter(Boolean).join(' '))
}

describe('the boundary of a deployment diagram', () => {
  const cloud = deployment([node('Cluster'), container('API', { inside: 'Cluster' }), node('Edge')], [{ from: 'Edge', to: 'B', label: 'enters' }, { from: 'API', to: 'B' }], {
    boundary: { id: 'B', kind: 'softwareSystem', name: 'Cloud', members: ['Cluster'] },
  })

  it('comes in as a box with its members inside, and the lines to it', () => {
    const ws = onto(emptyWorkspace(), cloud)
    expect(ws.model.objects.map((o) => [o.id, o.kind, o.parent])).toEqual([
      ['Cloud', 'softwareSystem', undefined],
      ['Cluster', 'deploymentNode', 'Cloud'],
      ['API', 'container', 'Cluster'],
      ['Edge', 'deploymentNode', undefined],
    ])
    expect(cards(ws, ROOT_VIEW_ID).sort()).toEqual(['Cloud', 'Edge'])
    expect(cards(ws, inside(ws, 'Cloud').id)).toContain('Cluster')
    expect(cards(ws, inside(ws, 'Cluster').id)).toContain('API')
    expect(lines(ws)).toEqual(['Edge -> Cloud enters', 'API -> Cloud'])
    expect(ws.views[0]!.connections).toEqual(['c1'])
  })

  it('is the box the open view is inside, when that is one of its kind: no second one, what stands outside it beside it', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Cloud')
    ws = { ...ws, views: [...ws.views, { id: 'inside-Cloud', scope: 'Cloud', positions: {}, connections: [] }] }
    const after = onto(ws, cloud, 'inside-Cloud')
    expect(box(after, 'Cloud').id).toBe('Cloud')
    expect(box(after, 'Cluster').parent).toBe('Cloud')
    expect(box(after, 'Edge').parent).toBeUndefined()
    expect(lines(after)).toEqual(['Edge -> Cloud enters', 'API -> Cloud'])
  })
})

describe('the UML of a PlantUML deployment diagram', () => {
  it('is that of its boxes, its lines and the view, with a port on its border and a note on its card', () => {
    const { diagram } = readPlantUml(`@startuml
node "App server" as app <<Ubuntu>> {
  artifact "shop.war" as war
  component Orders {
    port api
  }
}
node "DB server" as db
war ..> app : <<deploy>>
app "1" -- "*" db : JDBC
app -- db : backup
db --> db : vacuums
note right of db : Nightly
@enduml
`)
    const ws = onto(emptyWorkspace(), diagram)
    expect(ws.views[0]!.notation).toBe('umlDeployment')
    expect(box(ws, 'App server')).toMatchObject({ kind: 'deploymentNode', shape: 'cube', uml: { metaclass: 'Node', stereotypes: ['Ubuntu'] } })
    expect(box(ws, 'shop.war')).toMatchObject({ parent: 'Appserver', uml: { metaclass: 'Artifact' } })
    // A port is a part of its component, on its border.
    const port = box(ws, 'api')
    expect(port).toMatchObject({ parent: 'Orders', uml: { metaclass: 'Port' } })
    expect(inside(ws, 'Appserver').attached).toEqual({ [port.id]: 'Orders' })
    // The note on the card it is about.
    const note = ws.model.objects.find((o) => o.shape === 'stickyNote')!
    expect(ws.views[0]!.attached).toEqual({ [note.id]: 'DBserver' })
    expect(lines(ws)).toEqual([
      'shopwar -> Appserver Deployment',
      'Appserver -> DBserver JDBC CommunicationPath',
      'Appserver -> DBserver backup CommunicationPath',
      'DBserver -> DBserver vacuums CommunicationPath',
    ])
    expect(ws.model.connections.find((c) => c.label === 'JDBC')!.uml).toEqual({ metaclass: 'CommunicationPath', source: { multiplicity: '1' }, target: { multiplicity: '*' } })
  })

  it('leaves the notation of a view that has one', () => {
    const ws: Workspace = { ...emptyWorkspace(), views: [{ ...emptyWorkspace().views[0]!, notation: 'umlComponent' }] }
    expect(onto(ws, deployment([node('N')], [], { notation: 'umlDeployment' })).views[0]!.notation).toBe('umlComponent')
  })
})

describe('the lines of a deployment diagram', () => {
  const two = [node('A'), node('B')]
  const path = { metaclass: 'CommunicationPath' } as const
  const depends = { metaclass: 'Dependency' } as const

  it('are not made twice where they say the same, and are where their UML differs', () => {
    const ws = onto(emptyWorkspace(), deployment(two, [{ from: 'A', to: 'B' }, { from: 'A', to: 'B' }, { from: 'A', to: 'B', uml: path }, { from: 'A', to: 'B', uml: depends }, { from: 'A', to: 'B', uml: path }]))
    expect(lines(ws)).toEqual(['A -> B', 'A -> B CommunicationPath', 'A -> B Dependency'])
  })

  it('keep the ids an import gave them before a card joined with itself came in too: a log names them', () => {
    const ws = onto(emptyWorkspace(), deployment(two, [{ from: 'A', to: 'A', label: 'itself' }, { from: 'A', to: 'B' }, { from: 'B', to: 'A' }]))
    expect(ws.model.connections.map((c) => [c.id, c.from, c.to])).toEqual([['c1', 'A', 'B'], ['c2', 'B', 'A'], ['c3', 'A', 'A']])
  })

  it('run to the instances of the boxes there are, and none is made of one the model has', () => {
    let ws = addObject(addObject(emptyWorkspace(), ROOT_VIEW_ID, 'container', 'API'), ROOT_VIEW_ID, 'container', 'DB')
    ws = { ...ws, model: { ...ws.model, connections: [{ id: 'c1', from: 'API', to: 'DB', label: 'reads' }] } }
    ws = addView(ws, ROOT_VIEW_ID, 'Live', false)
    const view = ws.views.at(-1)!.id
    const after = onto(ws, deployment([node('N'), container('API', { inside: 'N' }), container('DB', { inside: 'N' })], [{ from: 'API', to: 'DB', label: 'reads' }, { from: 'API', to: 'DB', label: 'writes' }]), view)
    expect(after.model.objects.filter((o) => o.kind === 'container').map((o) => o.id)).toEqual(['API', 'DB'])
    expect(lines(after)).toEqual(['API -> DB reads', 'API -> DB writes'])
  })
})

describe('what a deployment diagram has like any other', () => {
  it('its columns, its icons, its frames and a note on an instance deployed in a node', () => {
    const start = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'container', 'API')
    const ws = onto(
      start,
      deployment(
        [
          node('N'),
          container('Orders', { inside: 'N', shape: 'table', columns: [{ name: 'id', type: 'int' }] }),
          { id: 'n1', kind: 'box', name: 'Two of them', shape: 'stickyNote', inside: 'N', attachedTo: 'API' },
          container('API', { inside: 'N' }),
          container('Cache', { icons: ['postgresql'] }),
        ],
        [],
        { frames: [{ id: 'g1', name: 'Zone', members: ['N', 'Cache'] }] },
      ),
    )
    expect(box(ws, 'Orders').columns).toEqual([{ name: 'id', type: 'int' }])
    expect(box(ws, 'Cache').icons).toEqual(['postgresql'])
    expect(ws.views[0]!.groups).toMatchObject([{ id: 'g1', name: 'Zone', members: ['N', 'Cache'] }])
    const within = inside(ws, 'N')
    expect(within.deployed).toEqual(['API'])
    expect(within.attached).toEqual({ [box(ws, 'Two of them').id]: 'API' })
  })

  it('what stands in a box that is no node, on the view inside that box', () => {
    const ws = onto(emptyWorkspace(), deployment([node('N'), { id: 'S', kind: 'softwareSystem', name: 'S', inside: 'N' }, container('C', { inside: 'S' })]))
    expect(cards(ws, inside(ws, 'S').id)).toEqual(['C'])
  })

  it('and in a box deployed in two nodes, each part once, with its place', () => {
    const start = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'container', 'API')
    const diagram = deployment([node('N'), node('M'), container('a', { name: 'API', inside: 'N' }), container('b', { name: 'API', inside: 'M' }), container('C', { inside: 'a' }), container('D', { inside: 'b' })])
    const ws = importDiagram(start, ROOT_VIEW_ID, diagram, {}, { C: { x: 440, y: 40 } })
    expect(box(ws, 'C').parent).toBe('API')
    expect(inside(ws, 'API').positions).toEqual({ C: { x: 440, y: 40 }, D: { x: 680, y: 40 } })
  })

  it('its boxes on a flow, which shows no line of the model', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'container', 'API')
    ws = addFlow(ws, ROOT_VIEW_ID, 'Checkout')
    const flow = ws.views.at(-1)!.id
    const after = onto(ws, deployment([node('N'), node('M'), container('API', { inside: 'N' })], [{ from: 'N', to: 'M', label: 'asks' }]), flow)
    expect(cards(after, flow)).toEqual(['N', 'M'])
    expect(after.views.find((v) => v.id === flow)!.connections).toEqual([])
    expect(lines(after)).toEqual(['N -> M asks'])
    expect(inside(after, 'N').deployed).toEqual(['API'])
  })

  it('and the instance count of a node any diagram has', () => {
    for (const level of ['deployment', 'context'] as const) expect(box(onto(emptyWorkspace(), { level, elements: [node('N', { instances: '3' })], relationships: [] }), 'N').instances, level).toBe('3')
  })
})
