import type { DiagramFrame } from '../diagram/model'
import { isActivityEdge, isActivityNode } from './activity'
import type { UmlActivityNode } from './activity'
import { connectionHasOnly, hasOnly, NAMED_PARTS, xmiBody } from './xmiParts'
import { xmlName } from './xmiWrite'
import type { XmiContext, XmiMapper, XmiNode } from './xmiWrite'

// The activity diagram in XMI 2.5.1 (UML 5/15, J106; its mapping #37, part A):
//
// - The nodes of a view are those of one `uml:Activity`, named as the diagram: an action a
//   `uml:OpaqueAction` (UML's Action is abstract), a call behavior action itself, an object node a
//   `uml:CentralBufferNode` (ObjectNode is abstract), each control node itself.
// - A flow is an `edge` of the activity, `source` and `target`, its label its name, its guard an
//   opaque expression. One that interrupts leaves an interruptible region of the view: it is that
//   region's `interruptingEdge`; one that leaves none says so in Drillgram's extension.
// - The frames of the view that are partitions and interruptible regions are groups of the activity
//   (`group`), holding the nodes they hold themselves (`node`). Every frame is kept whole in the
//   model's extension besides (diagram/xmi.ts), as the frames of any view are.
// - A node with what UML has no place for on it, and a flow from or to what is no node, are left to
//   the mapping of what no slice maps.

export const ACTIVITY_ID = 'drillgram-activity'

/** What each node of an activity is written as: a concrete metaclass of UML. */
export const ACTIVITY_NODE_WRITTEN: Readonly<Record<UmlActivityNode, string>> = {
  Action: 'OpaqueAction',
  CallBehaviorAction: 'CallBehaviorAction',
  ObjectNode: 'CentralBufferNode',
  InitialNode: 'InitialNode',
  ActivityFinalNode: 'ActivityFinalNode',
  FlowFinalNode: 'FlowFinalNode',
  DecisionNode: 'DecisionNode',
  MergeNode: 'MergeNode',
  ForkNode: 'ForkNode',
  JoinNode: 'JoinNode',
}

const WRITTEN = new Set(Object.values(ACTIVITY_NODE_WRITTEN))

/** The style of a frame UML has a group for, and that group's metaclass. */
const GROUPS: Record<string, string> = { umlPartition: 'ActivityPartition', umlInterruptibleRegion: 'InterruptibleActivityRegion' }

/** The id of a frame of the view in the file: its own made an XML name, one of the file's. */
export const frameXmiId = (frame: DiagramFrame) => `drillgram-frame-${xmlName(frame.id)}`

/** The groups of the activity: the frames of the view that are partitions or interruptible regions. */
function groups(context: XmiContext, nodes: ReadonlySet<string>, interrupting: readonly { id: string; from: string }[]): { groups: XmiNode[]; interrupts: Set<string> } {
  const interrupts = new Set<string>()
  const taken = new Set<string>()
  const made = (context.diagram.frames ?? []).flatMap((frame): XmiNode[] => {
    const metaclass = frame.style === undefined ? undefined : GROUPS[frame.style]
    if (metaclass === undefined) return []
    let id = frameXmiId(frame)
    for (let n = 2; taken.has(id); n++) id = `${frameXmiId(frame)}-${n}`
    taken.add(id)
    const held = frame.members.filter((member) => nodes.has(member))
    const leaving = metaclass === 'InterruptibleActivityRegion' ? interrupting.filter((edge) => held.includes(edge.from)).map((edge) => edge.id) : []
    for (const edge of leaving) interrupts.add(edge)
    return [
      {
        tag: 'group',
        attributes: { 'xmi:type': `uml:${metaclass}`, 'xmi:id': id, name: frame.name, node: held.join(' ') || undefined, interruptingEdge: leaving.join(' ') || undefined },
      },
    ]
  })
  return { groups: made, interrupts }
}

/** The nodes and flows of an activity, its partitions and interruptible regions. */
export const xmiActivityMapper: XmiMapper = {
  name: 'activities: their nodes, flows and groups',
  takesElement: (element) => isActivityNode(element.uml?.metaclass) && hasOnly(element.uml, NAMED_PARTS),
  metaclass: (element) => ACTIVITY_NODE_WRITTEN[element.uml!.metaclass as UmlActivityNode],
  takesRelationship: (link, context) =>
    isActivityEdge(link.uml?.metaclass) && connectionHasOnly(link) && WRITTEN.has(context?.metaclassOf(link.from) ?? '') && WRITTEN.has(context?.metaclassOf(link.to) ?? ''),
  write: ({ elements, relationships }, context) => {
    if (elements.length === 0) return []
    const nodes = elements.map((element): XmiNode => ({
      tag: 'node',
      attributes: { 'xmi:type': `uml:${ACTIVITY_NODE_WRITTEN[element.uml!.metaclass as UmlActivityNode]}`, 'xmi:id': element.id, name: element.name, visibility: element.uml!.visibility },
    }))
    const ids = relationships.map((link) => context.relationshipId(link))
    const interrupting = relationships.flatMap((link, at) => (link.uml!.interrupting ? [{ id: ids[at]!, from: link.from }] : []))
    const grouped = groups(context, new Set(elements.map((element) => element.id)), interrupting)
    const edges = relationships.map((link, at): XmiNode => {
      const id = ids[at]!
      const uml = link.uml!
      return {
        tag: 'edge',
        attributes: { 'xmi:type': `uml:${uml.metaclass}`, 'xmi:id': id, name: link.label, source: link.from, target: link.to },
        children: uml.guard === undefined ? [] : [{ tag: 'guard', attributes: { 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${id}.guard` }, children: [xmiBody(uml.guard)] }],
        drillgram: { interrupting: uml.interrupting && !grouped.interrupts.has(id) ? 'true' : undefined },
      }
    })
    return [
      {
        tag: 'packagedElement',
        attributes: { 'xmi:type': 'uml:Activity', 'xmi:id': ACTIVITY_ID, name: context.diagram.title },
        children: [...nodes, ...edges, ...grouped.groups],
      },
    ]
  },
}
