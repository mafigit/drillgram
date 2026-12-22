import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { d2Format } from '../d2'
import { mermaidFormat, writableAsMermaid } from '../mermaid'
import {
  ROOT_VIEW_ID,
  addObject,
  addView,
  connect,
  deploymentDiagramOfView,
  deploymentsOf,
  diagramOfView,
  drillDown,
  emptyWorkspace,
  ensureViewInside,
  findViewInside,
  importDiagram,
  liftedConnections,
  openView,
  placeObject,
  removeCards,
  validateWorkspace,
} from '../workspace'
import type { View, Workspace } from '../workspace'
import { findUsages } from '../usages'

// One deployment diagram per environment (C4, chapter 8): the same containers are deployed in
// the nodes of "Development" and of "Live", each placement an instance. A diagram of one
// environment draws the lines between the instances of that environment, never of another.

const viewOf = (ws: Workspace, id: string): View => ws.views.find((v) => v.id === id)!
const cards = (ws: Workspace, id: string) => Object.keys(viewOf(ws, id).positions).sort()
const lines = (ws: Workspace, id: string) => liftedConnections(ws, id).map(({ from, to, connections }) => [from, to, connections.map((c) => c.id).join(',')])

/**
 * A made-up "Ride Platform": "Backend" reads from "Database" (c1) and calls the external
 * "Fleet Registry" (c2). The Overview's view "Development" (`view-1`) holds "Developer
 * Laptop" (Backend, and "Docker" with the Database) and "registry-dev" (Fleet Registry); its
 * view "Live" (`view-2`) "Amazon Web Services" ("Fargate" with Backend, "RDS" with
 * the Database) and "registry-live" (Fleet Registry).
 */
function platform(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Ride Platform')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Fleet Registry', { external: true })
  ws = ensureViewInside(ws, 'RidePlatform')
  const ibs = 'inside-RidePlatform'
  ws = addObject(ws, ibs, 'container', 'Backend', { technology: 'Java' })
  ws = addObject(ws, ibs, 'container', 'Database', { technology: 'MySQL' })
  ws = placeObject(ws, ibs, 'FleetRegistry')
  ws = connect(ws, ibs, 'Backend', 'Database', 'Reads from and writes to')
  ws = connect(ws, ibs, 'Backend', 'FleetRegistry', 'Makes API requests to')

  ws = addView(ws, ROOT_VIEW_ID, 'Development', false)
  ws = addObject(ws, 'view-1', 'deploymentNode', 'Developer Laptop', { technology: 'macOS' })
  ws = addObject(ws, 'view-1', 'deploymentNode', 'registry-dev', { technology: 'Ubuntu' })
  ws = drillDown(ws, 'view-1', 'DeveloperLaptop')!.workspace
  ws = addObject(ws, 'inside-DeveloperLaptop', 'deploymentNode', 'Docker')
  ws = placeObject(ws, 'inside-DeveloperLaptop', 'Backend')
  ws = drillDown(ws, 'inside-DeveloperLaptop', 'Docker')!.workspace
  ws = placeObject(ws, 'inside-Docker', 'Database')
  ws = drillDown(ws, 'view-1', 'registrydev')!.workspace
  ws = placeObject(ws, 'inside-registrydev', 'FleetRegistry')

  ws = addView(ws, ROOT_VIEW_ID, 'Live', false)
  ws = addObject(ws, 'view-2', 'deploymentNode', 'Amazon Web Services', { technology: 'AWS' })
  ws = addObject(ws, 'view-2', 'deploymentNode', 'registry-live', { technology: 'Ubuntu' })
  ws = drillDown(ws, 'view-2', 'AmazonWebServices')!.workspace
  ws = addObject(ws, 'inside-AmazonWebServices', 'deploymentNode', 'Fargate', { technology: 'AWS Fargate' })
  ws = addObject(ws, 'inside-AmazonWebServices', 'deploymentNode', 'RDS', { technology: 'Amazon RDS' })
  ws = drillDown(ws, 'inside-AmazonWebServices', 'Fargate')!.workspace
  ws = placeObject(ws, 'inside-Fargate', 'Backend')
  ws = drillDown(ws, 'inside-AmazonWebServices', 'RDS')!.workspace
  ws = placeObject(ws, 'inside-RDS', 'Database')
  ws = drillDown(ws, 'view-2', 'registrylive')!.workspace
  ws = placeObject(ws, 'inside-registrylive', 'FleetRegistry')
  return ws
}

/** Every node of an environment's view and the nodes inside them, by id. */
function nodesUnder(ws: Workspace, viewId: string): Set<string> {
  const found = new Set<string>()
  const visit = (id: string) => {
    found.add(id)
    for (const o of ws.model.objects) if (o.parent === id && o.kind === 'deploymentNode') visit(o.id)
  }
  for (const id of Object.keys(viewOf(ws, viewId).positions)) visit(id)
  return found
}

describe('deployment environments', () => {
  it('deploys one container in nodes of several environments, each an instance', () => {
    const ws = platform()
    expect(deploymentsOf(ws, 'Backend')).toEqual(['DeveloperLaptop', 'Fargate'])
    expect(deploymentsOf(ws, 'Database')).toEqual(['Docker', 'RDS'])
    expect(deploymentsOf(ws, 'FleetRegistry')).toEqual(['registrydev', 'registrylive'])
    expect(deploymentsOf(ws, 'RidePlatform')).toEqual([])
    // One container in the model, not a copy per environment.
    expect(ws.model.objects.filter((o) => o.name === 'Backend')).toHaveLength(1)
    validateWorkspace(ws)
  })

  it('draws each environment with the instances of that environment', () => {
    const ws = openView(openView(platform(), 'view-1'), 'view-2')
    expect(lines(ws, 'view-1')).toEqual([['DeveloperLaptop', 'registrydev', 'c2']])
    expect(lines(ws, 'view-2')).toEqual([['AmazonWebServices', 'registrylive', 'c2']])
  })

  it('brings around a node the neighbours of its own environment only', () => {
    let ws = platform()
    ws = openView(ws, 'inside-DeveloperLaptop')
    expect(cards(ws, 'inside-DeveloperLaptop')).toEqual(['Backend', 'Docker', 'registrydev'])
    expect(lines(ws, 'inside-DeveloperLaptop')).toEqual([
      ['Backend', 'Docker', 'c1'],
      ['Backend', 'registrydev', 'c2'],
    ])
    ws = openView(ws, 'inside-AmazonWebServices')
    expect(cards(ws, 'inside-AmazonWebServices')).toEqual(['Fargate', 'RDS', 'registrylive'])
    expect(lines(ws, 'inside-AmazonWebServices')).toEqual([
      ['Fargate', 'RDS', 'c1'],
      ['Fargate', 'registrylive', 'c2'],
    ])
    ws = openView(ws, 'inside-Fargate')
    expect(cards(ws, 'inside-Fargate')).toEqual(['Backend', 'RDS', 'registrylive'])
    validateWorkspace(ws)
  })

  it('draws a line for each pair of instances one environment holds, two regions alike', () => {
    let ws = platform()
    ws = addObject(ws, 'inside-AmazonWebServices', 'deploymentNode', 'Fargate eu-central-1')
    ws = drillDown(ws, 'inside-AmazonWebServices', 'Fargateeucentral1')!.workspace
    ws = placeObject(ws, 'inside-Fargateeucentral1', 'Backend')
    ws = openView(ws, 'inside-AmazonWebServices')
    expect(lines(ws, 'inside-AmazonWebServices')).toEqual([
      ['Fargate', 'RDS', 'c1'],
      ['Fargateeucentral1', 'RDS', 'c1'],
      ['Fargate', 'registrylive', 'c2'],
      ['Fargateeucentral1', 'registrylive', 'c2'],
    ])
    // One level up the two regions are inside one card, and its line says the one connection.
    expect(lines(openView(ws, 'view-2'), 'view-2')).toEqual([['AmazonWebServices', 'registrylive', 'c2']])
    expect(deploymentsOf(ws, 'Backend')).toEqual(['DeveloperLaptop', 'Fargate', 'Fargateeucentral1'])
  })

  it('draws no line between two environments on one view', () => {
    let ws = platform()
    ws = addView(ws, ROOT_VIEW_ID, 'Both', false)
    ws = placeObject(ws, 'view-3', 'DeveloperLaptop')
    ws = placeObject(ws, 'view-3', 'AmazonWebServices')
    ws = placeObject(ws, 'view-3', 'registrylive')
    expect(lines(ws, 'view-3')).toEqual([['AmazonWebServices', 'registrylive', 'c2']])
  })

  it('brings nothing for a container deployed in no node of that environment', () => {
    let ws = removeCards(platform(), 'inside-registrylive', ['FleetRegistry'])
    ws = openView(ws, 'inside-AmazonWebServices')
    // Not registry-dev of the other environment, nor the system as itself.
    expect(cards(ws, 'inside-AmazonWebServices')).toEqual(['Fargate', 'RDS'])
    expect(lines(ws, 'inside-AmazonWebServices')).toEqual([['Fargate', 'RDS', 'c1']])
    validateWorkspace(ws)
  })

  it('keeps a node of the first view it stands on when it is put on a later view too', () => {
    let ws = platform()
    ws = placeObject(ws, 'view-2', 'registrydev')
    // On "Live" the backend of that environment calls registry-live, not registry-dev.
    expect(lines(ws, 'view-2')).toEqual([['AmazonWebServices', 'registrylive', 'c2']])
    expect(lines(ws, 'view-1')).toEqual([['DeveloperLaptop', 'registrydev', 'c2']])
    expect(cards(openView(ws, 'inside-AmazonWebServices'), 'inside-AmazonWebServices')).toEqual(['Fargate', 'RDS', 'registrylive'])
  })

  it('takes one instance off and leaves the container and its other instances', () => {
    let ws = removeCards(platform(), 'inside-Fargate', ['Backend'])
    expect(ws.model.objects.some((o) => o.id === 'Backend')).toBe(true)
    expect(deploymentsOf(ws, 'Backend')).toEqual(['DeveloperLaptop'])
    ws = openView(openView(ws, 'inside-AmazonWebServices'), 'inside-DeveloperLaptop')
    expect(lines(ws, 'inside-AmazonWebServices')).toEqual([])
    expect(lines(ws, 'inside-DeveloperLaptop')).toEqual([
      ['Backend', 'Docker', 'c1'],
      ['Backend', 'registrydev', 'c2'],
    ])
    validateWorkspace(ws)
  })

  it('says where a box is deployed: every node', () => {
    expect(findUsages(platform(), 'Backend')!.deployment).toEqual(['DeveloperLaptop', 'Fargate'])
    expect(findUsages(platform(), 'FleetRegistry')!.deployment).toEqual(['registrydev', 'registrylive'])
  })

  it('keeps the lines of any placing and taking off of instances within their environment', () => {
    const dev = ['DeveloperLaptop', 'Docker', 'registrydev'] as const
    const live = ['Fargate', 'RDS', 'registrylive'] as const
    const boxes = ['Backend', 'Database', 'FleetRegistry'] as const
    fc.assert(
      fc.property(
        fc.array(fc.record({ node: fc.constantFrom(...dev, ...live), box: fc.constantFrom(...boxes), off: fc.boolean() }), { maxLength: 10 }),
        (steps) => {
          let ws = platform()
          for (const { node, box, off } of steps) {
            ws = off ? removeCards(ws, `inside-${node}`, [box]) : placeObject(ws, `inside-${node}`, box)
          }
          for (const id of [...dev, ...live, 'AmazonWebServices']) ws = openView(ws, `inside-${id}`)
          validateWorkspace(ws)
          const devNodes = nodesUnder(ws, 'view-1')
          const liveNodes = nodesUnder(ws, 'view-2')
          for (const [mine, theirs] of [[devNodes, liveNodes], [liveNodes, devNodes]] as const) {
            for (const node of mine) {
              const inside = findViewInside(ws, node)
              if (!inside) continue
              expect(Object.keys(inside.positions).filter((id) => theirs.has(id))).toEqual([])
              for (const line of liftedConnections(ws, inside.id)) {
                expect(theirs.has(line.from) || theirs.has(line.to)).toBe(false)
              }
            }
          }
        },
      ),
    )
  })
})

describe('a deployment diagram written as Mermaid', () => {
  it('nests the nodes of the view with the instances in them, and draws the relationships between those', () => {
    const ws = platform()
    const diagram = deploymentDiagramOfView(ws, 'view-2')!
    expect(diagram).toEqual({
      level: 'deployment',
      // The C4 title, as every other diagram writes it (J93).
      title: 'Overview: Live',
      elements: [
        { id: 'AmazonWebServices', kind: 'deploymentNode', name: 'Amazon Web Services', technology: 'AWS' },
        { id: 'Fargate', kind: 'deploymentNode', name: 'Fargate', technology: 'AWS Fargate', inside: 'AmazonWebServices' },
        { id: 'Backend', kind: 'container', name: 'Backend', technology: 'Java', inside: 'Fargate' },
        { id: 'RDS', kind: 'deploymentNode', name: 'RDS', technology: 'Amazon RDS', inside: 'AmazonWebServices' },
        { id: 'Database', kind: 'container', name: 'Database', technology: 'MySQL', inside: 'RDS' },
        { id: 'registrylive', kind: 'deploymentNode', name: 'registry-live', technology: 'Ubuntu' },
        { id: 'FleetRegistry', kind: 'softwareSystem', name: 'Fleet Registry', external: true, inside: 'registrylive' },
      ],
      relationships: [
        { from: 'Backend', to: 'Database', label: 'Reads from and writes to' },
        { from: 'Backend', to: 'FleetRegistry', label: 'Makes API requests to' },
      ],
    })
    const text = mermaidFormat.serialize(writableAsMermaid(diagram))
    expect(text).toBe(
      [
        'C4Deployment',
        '  title Overview: Live',
        '  Deployment_Node(AmazonWebServices, "Amazon Web Services", "AWS") {',
        '    Deployment_Node(Fargate, "Fargate", "AWS Fargate") {',
        '      Container(Backend, "Backend", "Java")',
        '    }',
        '    Deployment_Node(RDS, "RDS", "Amazon RDS") {',
        '      Container(Database, "Database", "MySQL")',
        '    }',
        '  }',
        '  Deployment_Node(registrylive, "registry-live", "Ubuntu") {',
        '    System_Ext(FleetRegistry, "Fleet Registry")',
        '  }',
        '  Rel(Backend, Database, "Reads from and writes to")',
        '  Rel(Backend, FleetRegistry, "Makes API requests to")',
        '',
      ].join('\n'),
    )
    expect(mermaidFormat.parse(text)).toEqual(diagram)
  })

  it('writes the view inside a node with that node around what is deployed in it, two instances of one container apart', () => {
    let ws = platform()
    ws = addObject(ws, 'inside-AmazonWebServices', 'deploymentNode', 'Fargate eu-central-1', { instances: '1..10' })
    ws = drillDown(ws, 'inside-AmazonWebServices', 'Fargateeucentral1')!.workspace
    ws = placeObject(ws, 'inside-Fargateeucentral1', 'Backend')
    ws = openView(ws, 'inside-AmazonWebServices')
    const diagram = deploymentDiagramOfView(ws, 'inside-AmazonWebServices')!
    expect(diagram.elements.map(({ id, inside }) => [id, inside])).toEqual([
      ['AmazonWebServices', undefined],
      ['Fargate', 'AmazonWebServices'],
      ['Backend', 'Fargate'],
      ['RDS', 'AmazonWebServices'],
      ['Database', 'RDS'],
      ['Fargateeucentral1', 'AmazonWebServices'],
      ['Backend2', 'Fargateeucentral1'],
      ['registrylive', undefined],
      ['FleetRegistry', 'registrylive'],
    ])
    expect(diagram.elements.find((e) => e.id === 'Fargateeucentral1')).toMatchObject({ instances: '1..10' })
    expect(diagram.relationships.map(({ from, to }) => [from, to])).toEqual([
      ['Backend', 'Database'],
      ['Backend2', 'Database'],
      ['Backend', 'FleetRegistry'],
      ['Backend2', 'FleetRegistry'],
    ])
    const text = mermaidFormat.serialize(writableAsMermaid(diagram))
    expect(text).toContain('Deployment_Node(Fargateeucentral1, "Fargate eu-central-1", "", "[x1..10]") {')
    expect(mermaidFormat.parse(text)).toEqual(writableAsMermaid(diagram))
  })

  it('is no deployment diagram on a view without deployment nodes', () => {
    expect(deploymentDiagramOfView(platform(), ROOT_VIEW_ID)).toBeUndefined()
    expect(deploymentDiagramOfView(platform(), 'inside-RidePlatform')).toBeUndefined()
  })

  it('reads back into nodes, with the containers of the workspace deployed in them as instances', () => {
    let ws = platform()
    const text = mermaidFormat.serialize(writableAsMermaid(deploymentDiagramOfView(ws, 'view-2')!))
    ws = addView(ws, ROOT_VIEW_ID, 'Read back', false)
    ws = importDiagram(ws, 'view-3', mermaidFormat.parse(text))
    validateWorkspace(ws)
    // Two new top nodes on the view, the nodes in them as their parts.
    expect(cards(ws, 'view-3')).toEqual(['AmazonWebServices2', 'registrylive2'])
    expect(ws.model.objects.filter((o) => o.parent === 'AmazonWebServices2').map((o) => o.name)).toEqual(['Fargate', 'RDS'])
    // The same Backend, Database and Fleet Registry, deployed once more: no copies.
    expect(ws.model.objects.filter((o) => o.name === 'Backend')).toHaveLength(1)
    expect(deploymentsOf(ws, 'Backend')).toEqual(['DeveloperLaptop', 'Fargate', 'Fargate2'])
    expect(deploymentsOf(ws, 'FleetRegistry')).toEqual(['registrydev', 'registrylive', 'registrylive2'])
    // No second connection for what the model has already.
    expect(ws.model.connections).toHaveLength(2)
    expect(lines(openView(ws, 'view-3'), 'view-3')).toEqual([['AmazonWebServices2', 'registrylive2', 'c2']])
    expect(lines(openView(ws, 'inside-AmazonWebServices2'), 'inside-AmazonWebServices2')).toEqual([
      ['Fargate2', 'RDS2', 'c1'],
      ['Fargate2', 'registrylive2', 'c2'],
    ])
  })

  it('makes what the workspace does not have a box of the node it stands in', () => {
    const text = [
      'C4Deployment',
      '  Deployment_Node(lb, "Edge", "nginx") {',
      '    Container(proxy, "Proxy", "nginx")',
      '  }',
    ].join('\n')
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, mermaidFormat.parse(text))
    validateWorkspace(ws)
    expect(ws.model.objects).toEqual([
      { id: 'Edge', kind: 'deploymentNode', name: 'Edge', technology: 'nginx' },
      { id: 'Proxy', kind: 'container', name: 'Proxy', technology: 'nginx', parent: 'Edge' },
    ])
  })

  it('gives an outermost node the size its place says, and keeps no more of the place than where it is', () => {
    const text = ['C4Deployment', '  Deployment_Node(edge, "Edge") {', '    Container(proxy, "Proxy")', '  }', '  Deployment_Node(core, "Core") {', '  }', '  Deployment_Node(store, "Store") {', '  }'].join('\n')
    // As a text of SysML says where its boxes are drawn: with a size, one of them none.
    const places = { edge: { x: 100, y: 60, width: 400, height: 220 }, core: { x: 100, y: 400, width: 0, height: 100 }, store: { x: 420, y: 200, width: 300, height: 160 } }
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, mermaidFormat.parse(text), places)
    validateWorkspace(ws)
    const view = ws.views.find((one) => one.id === ROOT_VIEW_ID)!
    expect(view.positions).toMatchObject({ Edge: { x: 100, y: 60 }, Core: { x: 100, y: 400 } })
    // `store` would lie on the edge as large as that is drawn: it goes where there is room.
    expect(view.positions['Store']).not.toMatchObject({ x: 420, y: 200 })
    for (const at of Object.values(view.positions)) expect(Object.keys(at)).toEqual(['x', 'y'])
    expect(view.sizes).toEqual({ Edge: { width: 400, height: 220 }, Store: { width: 300, height: 160 } })
  })

  it('leaves D2 writing the cards of the view, with several instances', () => {
    let ws = platform()
    ws = openView(ws, 'inside-AmazonWebServices')
    const d2 = d2Format.serialize(diagramOfView(ws, 'inside-AmazonWebServices'))
    expect(d2Format.parse(d2).elements.map((e) => e.id).sort()).toEqual(['Fargate', 'RDS', 'registrylive'])
    expect(() => d2Format.serialize(deploymentDiagramOfView(ws, 'view-2')!)).toThrow()
  })
})
