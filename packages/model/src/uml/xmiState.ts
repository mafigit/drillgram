import type { DiagramElement } from '../diagram/model'
import { isStateVertex } from './state'
import { connectionHasOnly, hasOnly, NAMED_PARTS, xmiBody } from './xmiParts'
import type { XmiMapper, XmiNode } from './xmiWrite'

// The state machine diagram in XMI 2.5.1 (UML 4/15, J105; its mapping #37, part A):
//
// - The vertices of a view are those of one `uml:StateMachine` (named as the diagram), in its region.
//   A state, a final state and a pseudostate of its kind (`kind`) are `subvertex`es of a region.
// - A vertex that stands in a state (the frame of the view opened inside it, or `inside`) is in a
//   region of that state, one per region name (`DiagramElement.region`), unnamed without. An entry
//   or an exit point in no region is a `connectionPoint` of its state, or of the machine.
// - A transition is kept by the region of its source: `source`, `target`, its label its name, its
//   trigger a `uml:Trigger` of a `uml:AnyReceiveEvent` of that name (one each), its guard a
//   `uml:Constraint` it owns (`ownedRule`) and names as its `guard`, its effect a `uml:OpaqueBehavior`.
// - A vertex with what UML has no place for on it (features, abstract), and a transition from or to
//   what is no vertex, are left to the mapping of what no slice maps.

export const STATE_MACHINE_ID = 'drillgram-statemachine'

const partsOf = (metaclass: string) => (metaclass === 'Pseudostate' ? [...NAMED_PARTS, 'kind'] : NAMED_PARTS)

/** The vertices of a state machine, and the transitions between them. */
export const xmiStateMapper: XmiMapper = {
  name: 'state machines: their vertices and transitions',
  takesElement: (element) => isStateVertex(element.uml?.metaclass) && hasOnly(element.uml, partsOf(element.uml!.metaclass)),
  metaclass: (element) => element.uml!.metaclass,
  takesRelationship: (link, context) =>
    link.uml?.metaclass === 'Transition' && connectionHasOnly(link) && isStateVertex(context?.metaclassOf(link.from)) && isStateVertex(context?.metaclassOf(link.to)),
  write: ({ elements, relationships }, context) => {
    if (elements.length === 0) return []
    const vertices = new Map<string, XmiNode>()
    for (const element of elements) {
      vertices.set(element.id, {
        tag: 'subvertex',
        attributes: { 'xmi:type': `uml:${element.uml!.metaclass}`, 'xmi:id': element.id, name: element.name, visibility: element.uml!.visibility, kind: element.uml!.kind },
        children: [],
      })
    }
    const top: XmiNode = { tag: 'region', attributes: { 'xmi:type': 'uml:Region', 'xmi:id': `${STATE_MACHINE_ID}-region` }, children: [] }
    const machinePoints: XmiNode[] = []
    /** The regions of each state that has vertices in it, by name ('' for none). */
    const regions = new Map<string, Map<string, XmiNode>>()
    const regionOf = (state: string, name: string | undefined) => {
      const own = regions.get(state) ?? new Map<string, XmiNode>()
      regions.set(state, own)
      const found = own.get(name ?? '')
      if (found) return found
      const made: XmiNode = { tag: 'region', attributes: { 'xmi:type': 'uml:Region', 'xmi:id': `${state}.region.${own.size + 1}`, name }, children: [] }
      own.set(name ?? '', made)
      vertices.get(state)!.children!.push(made)
      return made
    }
    /** The state a vertex stands in, written here; none for one at the top. */
    const stateOf = (element: DiagramElement) => {
      const owner = context.ownerOf(element.id)
      return owner !== undefined && vertices.has(owner) && context.metaclassOf(owner) === 'State' ? owner : undefined
    }
    /** The region each vertex is in, for its transitions: a connection point's is the one its state is in. */
    const placedIn = new Map<string, XmiNode>()
    const pending: { element: DiagramElement; state: string | undefined }[] = elements.map((element) => ({ element, state: stateOf(element) }))
    for (const { element, state } of pending) {
      const node = vertices.get(element.id)!
      const point = element.region === undefined && (element.uml!.kind === 'entryPoint' || element.uml!.kind === 'exitPoint')
      if (point) {
        node.tag = 'connectionPoint'
        if (state === undefined) machinePoints.push(node)
        else vertices.get(state)!.children!.push(node)
        continue
      }
      const region = state === undefined ? top : regionOf(state, element.region)
      region.children!.push(node)
      placedIn.set(element.id, region)
    }
    // A connection point's transitions are kept where its state is, or at the top.
    const regionFor = (id: string): XmiNode => {
      const found = placedIn.get(id)
      if (found) return found
      const state = pending.find((one) => one.element.id === id)?.state
      return state === undefined ? top : regionFor(state)
    }

    const events: XmiNode[] = []
    for (const link of relationships) {
      const uml = link.uml!
      const id = context.relationshipId(link)
      const children: XmiNode[] = []
      let guard: string | undefined
      if (uml.guard !== undefined) {
        guard = `${id}.guard`
        children.push({
          tag: 'ownedRule',
          attributes: { 'xmi:type': 'uml:Constraint', 'xmi:id': guard },
          children: [{ tag: 'specification', attributes: { 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${guard}.specification` }, children: [xmiBody(uml.guard)] }],
        })
      }
      if (uml.effect !== undefined) children.push({ tag: 'effect', attributes: { 'xmi:type': 'uml:OpaqueBehavior', 'xmi:id': `${id}.effect` }, children: [xmiBody(uml.effect)] })
      if (uml.trigger !== undefined) {
        const event = `${id}.event`
        events.push({ tag: 'packagedElement', attributes: { 'xmi:type': 'uml:AnyReceiveEvent', 'xmi:id': event, name: uml.trigger } })
        children.push({ tag: 'trigger', attributes: { 'xmi:type': 'uml:Trigger', 'xmi:id': `${id}.trigger`, name: uml.trigger, event } })
      }
      regionFor(link.from).children!.push({
        tag: 'transition',
        attributes: { 'xmi:type': 'uml:Transition', 'xmi:id': id, name: link.label, source: link.from, target: link.to, guard },
        children,
      })
    }
    const machine: XmiNode = {
      tag: 'packagedElement',
      attributes: { 'xmi:type': 'uml:StateMachine', 'xmi:id': STATE_MACHINE_ID, name: context.diagram.title },
      children: [...machinePoints, top],
    }
    return [machine, ...events]
  },
}
