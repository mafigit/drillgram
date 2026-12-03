import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  CONNECTION_PARTS,
  ROOT_VIEW_ID,
  UML_DEPLOYMENT_ELEMENTS,
  UML_DEPLOYMENT_RELATIONSHIPS,
  addObject,
  applyEvent,
  connect,
  deploymentsOf,
  drillDown,
  emptyWorkspace,
  isClassifier,
  isDeploymentNode,
  parseWorkspace,
  placeObject,
  serializeWorkspace,
  setViewNotation,
  tidyUmlConnection,
  tidyUmlElement,
  umlConnectionProblem,
  umlElementProblem,
  umlLineKeyword,
  umlShape,
  validateWorkspace,
} from '../../index'
import type { Workspace, WorkspaceEvent } from '../../index'

// UML 9/15 (J110): the deployment diagram on the box model. A UML node and an execution
// environment are C4's deployment node (J83) with `uml` data, drawn as UML's 3D box; an artifact
// is a classifier with «artifact», deployed in a node as a container is. A manifestation and a
// deployment are dependencies with their keyword; a communication path a plain line.

/** A node "App server" with the artifact "shop.jar", which manifests the component "Orders"; a node "DB server" it talks to. */
function shop(): Workspace {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlDeployment')
  ws = addObject(ws, ROOT_VIEW_ID, 'deploymentNode', 'App server', { uml: { metaclass: 'Node' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'deploymentNode', 'DB server', { uml: { metaclass: 'Node' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'shop.jar', { uml: { metaclass: 'Artifact' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'component', 'Orders')
  ws = connect(ws, ROOT_VIEW_ID, 'shopjar', 'Orders', undefined, { metaclass: 'Manifestation' })
  ws = connect(ws, ROOT_VIEW_ID, 'shopjar', 'Appserver', undefined, { metaclass: 'Deployment' })
  ws = connect(ws, ROOT_VIEW_ID, 'Appserver', 'DBserver', 'JDBC', { metaclass: 'CommunicationPath', source: { multiplicity: '1' }, target: { multiplicity: '1..*' } })
  return ws
}

describe('the deployment diagram on the box model (J110)', () => {
  it('takes nodes, execution environments, artifacts and their relationships as well-formed UML', () => {
    expect(UML_DEPLOYMENT_ELEMENTS).toEqual(['Node', 'ExecutionEnvironment', 'Artifact'])
    expect(UML_DEPLOYMENT_RELATIONSHIPS).toEqual(['Manifestation', 'Deployment', 'CommunicationPath'])
    for (const metaclass of UML_DEPLOYMENT_ELEMENTS) expect(umlElementProblem({ metaclass })).toBeUndefined()
    for (const metaclass of UML_DEPLOYMENT_RELATIONSHIPS) expect(umlConnectionProblem({ metaclass })).toBeUndefined()
    // An artifact is a classifier: it has compartments; a node is drawn by its 3D box.
    expect(isClassifier('Artifact')).toBe(true)
    expect(isClassifier('Node')).toBe(false)
    expect(umlElementProblem({ metaclass: 'Artifact', attributes: [{ name: 'checksum', type: 'String' }] })).toBeUndefined()
  })

  it('keeps the ends of a communication path, and none of a manifestation or a deployment', () => {
    expect(CONNECTION_PARTS.CommunicationPath).toEqual(['source', 'target'])
    expect(CONNECTION_PARTS.Manifestation).toEqual([])
    expect(CONNECTION_PARTS.Deployment).toEqual([])
    expect(tidyUmlConnection({ metaclass: 'Manifestation', source: { multiplicity: '1' }, guard: 'x' })).toEqual({ metaclass: 'Manifestation' })
    expect(tidyUmlConnection({ metaclass: 'CommunicationPath', target: { multiplicity: ' 1..* ' } })).toEqual({ metaclass: 'CommunicationPath', target: { multiplicity: '1..*' } })
    expect(tidyUmlElement({ metaclass: 'ExecutionEnvironment', stereotypes: ['<<container>>'] })).toEqual({ metaclass: 'ExecutionEnvironment', stereotypes: ['container'] })
  })

  it('says the keyword of each relationship on its line', () => {
    expect(umlLineKeyword({ metaclass: 'Manifestation' })).toBe('«manifest»')
    expect(umlLineKeyword({ metaclass: 'Deployment' }, ['<<', '>>'])).toBe('<<deploy>>')
    expect(umlLineKeyword({ metaclass: 'CommunicationPath' })).toBeUndefined()
    // What came before stays as it was.
    expect(umlLineKeyword({ metaclass: 'Include' })).toBe('«include»')
    expect(umlLineKeyword({ metaclass: 'Extend', extensionPoint: 'Discount' })).toBe('«extend» (Discount)')
    expect(umlLineKeyword({ metaclass: 'Dependency' })).toBeUndefined()
  })

  it('draws a node and an execution environment as a 3D box, unless another outline was asked for', () => {
    expect(umlShape({ metaclass: 'Node' })).toBe('cube')
    expect(umlShape({ metaclass: 'ExecutionEnvironment' })).toBe('cube')
    expect(umlShape({ metaclass: 'Artifact' })).toBeUndefined()
    // A pseudostate keeps its own (J105).
    expect(umlShape({ metaclass: 'Pseudostate', kind: 'initial' })).toBe('filledCircle')
    const ws = shop()
    expect(ws.model.objects.find((o) => o.id === 'Appserver')).toMatchObject({ kind: 'deploymentNode', shape: 'cube', uml: { metaclass: 'Node' } })
    const asked = addObject(ws, ROOT_VIEW_ID, 'deploymentNode', 'Edge', { shape: 'server', uml: { metaclass: 'Node' } })
    expect(asked.model.objects.find((o) => o.id === 'Edge')?.shape).toBe('server')
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('builds a UML node on the C4 deployment node: an execution environment in it, an artifact deployed in it', () => {
    let ws = shop()
    expect(isDeploymentNode(ws.model.objects.find((o) => o.id === 'Appserver'))).toBe(true)
    const opened = drillDown(ws, ROOT_VIEW_ID, 'Appserver')!
    ws = addObject(opened.workspace, opened.viewId, 'deploymentNode', 'JVM', { uml: { metaclass: 'ExecutionEnvironment' } })
    expect(ws.model.objects.find((o) => o.id === 'JVM')).toMatchObject({ parent: 'Appserver', shape: 'cube' })
    // The artifact itself, not a copy: deployed there as a container is (J83), one instance per node (J91).
    ws = placeObject(ws, opened.viewId, 'shopjar')
    expect(deploymentsOf(ws, 'shopjar')).toEqual(['Appserver'])
    expect(ws.model.objects.find((o) => o.id === 'shopjar')?.parent).toBeUndefined()
    const jvm = drillDown(ws, opened.viewId, 'JVM')!
    ws = placeObject(jvm.workspace, jvm.viewId, 'shopjar')
    expect(deploymentsOf(ws, 'shopjar')).toEqual(['Appserver', 'JVM'])
    // A box that is no artifact is not deployed by being placed in a node.
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Readme')
    ws = placeObject(ws, opened.viewId, 'Readme')
    expect(deploymentsOf(ws, 'Readme')).toEqual([])
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('keeps a deployment diagram over a save and a load', () => {
    const ws = shop()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('stays valid after any sequence of edits to what boxes and lines are in a deployment', () => {
    const metaclass = fc.constantFrom(...UML_DEPLOYMENT_ELEMENTS)
    const edit: fc.Arbitrary<(ws: Workspace) => WorkspaceEvent> = fc.oneof(
      fc.tuple(fc.constantFrom('Appserver', 'DBserver', 'shopjar', 'Orders'), metaclass).map(([object, kind]) => (ws: Workspace) => {
        const box = ws.model.objects.find((o) => o.id === object)!
        return { type: 'objectEdited', object, name: box.name, details: { uml: { metaclass: kind } } } as WorkspaceEvent
      }),
      fc.tuple(fc.integer({ min: 0, max: 2 }), fc.constantFrom(...UML_DEPLOYMENT_RELATIONSHIPS), fc.option(fc.string({ maxLength: 6 }))).map(
        ([at, kind, multiplicity]) =>
          (ws: Workspace) => ({ type: 'connectionTyped', connection: ws.model.connections[at]!.id, uml: tidyUmlConnection({ metaclass: kind, source: { multiplicity } }) }) as WorkspaceEvent,
      ),
    )
    fc.assert(
      fc.property(fc.array(edit, { maxLength: 10 }), (edits) => {
        let ws = shop()
        for (const make of edits) ws = applyEvent(ws, make(ws))
        expect(() => validateWorkspace(ws)).not.toThrow()
      }),
    )
  })
})
