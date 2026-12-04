import type { DiagramFrame } from '../diagram/model'
import { isActivityEdge, isActivityNode } from './activity'
import type { UmlActivityNode } from './activity'
import { isInteractionNode } from './interactionOverview'
import type { UmlElement } from './model'
import { referredByRefs, referredXmiId } from './xmiInteraction'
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
// - An interaction overview (J116) is an activity too: its interaction use and inline interaction
//   are what UML makes of them, a `uml:CallBehaviorAction` whose `behavior` is the interaction it
//   names (`referredXmiId`, written once, whole when the diagram carries it, #42); which of the
//   two, and the interaction's id, are in Drillgram's extension.
// - UML asks a call behavior action for its behavior: one that names none (a node of an overview
//   naming no interaction, a call behavior action of an activity) calls one of its own of its name,
//   `<id>-behavior`, packaged in the model (#43).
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

/** The metaclass a node of an activity or of an interaction overview is written as. */
const writtenAs = (metaclass: string) => (isInteractionNode(metaclass) ? 'CallBehaviorAction' : ACTIVITY_NODE_WRITTEN[metaclass as UmlActivityNode])

/** A node of either that this mapping writes whole: its metaclass, what any named element has, an interaction overview's node its interaction. */
const takesNode = (uml: UmlElement | undefined) =>
  (isActivityNode(uml?.metaclass) && hasOnly(uml, NAMED_PARTS)) || (isInteractionNode(uml?.metaclass) && hasOnly(uml, [...NAMED_PARTS, 'interaction']))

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
  takesElement: (element) => takesNode(element.uml),
  metaclass: (element) => writtenAs(element.uml!.metaclass),
  takesRelationship: (link, context) =>
    isActivityEdge(link.uml?.metaclass) && connectionHasOnly(link) && WRITTEN.has(context?.metaclassOf(link.from) ?? '') && WRITTEN.has(context?.metaclassOf(link.to) ?? ''),
  write: ({ elements, relationships }, context) => {
    if (elements.length === 0) return []
    // UML asks every call behavior action to call a behavior (16.3.4): one that names none calls one of
    // its own, of its name only, an activity (an interaction for a node of an overview), whose id says
    // it is no behaviour of the workspace (#43, found by Eclipse UML2).
    const ownBehaviours: XmiNode[] = []
    const behaviourOf = (element: (typeof elements)[number]): string | undefined => {
      const uml = element.uml!
      const overview = isInteractionNode(uml.metaclass)
      if (overview && uml.interaction !== undefined) return referredXmiId(uml.interaction)
      if (!overview && uml.metaclass !== 'CallBehaviorAction') return undefined
      const id = `${element.id}-behavior`
      ownBehaviours.push({ tag: 'packagedElement', attributes: { 'xmi:type': overview ? 'uml:Interaction' : 'uml:Activity', 'xmi:id': id, name: element.name } })
      return id
    }
    const nodes = elements.map((element): XmiNode => {
      const uml = element.uml!
      const overview = isInteractionNode(uml.metaclass)
      return {
        tag: 'node',
        attributes: {
          'xmi:type': `uml:${writtenAs(uml.metaclass)}`,
          'xmi:id': element.id,
          name: element.name,
          visibility: uml.visibility,
          behavior: behaviourOf(element),
        },
        ...(overview && { drillgram: { metaclass: uml.metaclass, interaction: uml.interaction } }),
      }
    })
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
    // The interactions the nodes of an overview call, once each, named as the first node that names
    // it, when the diagram does not carry it whole (#42); those it carries and those a ref names are
    // xmiInteraction.ts's.
    const byRefs = referredByRefs(context.diagram)
    const called = new Map<string, XmiNode>()
    for (const element of elements) {
      const interaction = isInteractionNode(element.uml!.metaclass) ? element.uml!.interaction : undefined
      if (interaction === undefined || byRefs.has(interaction) || called.has(interaction)) continue
      called.set(interaction, { tag: 'packagedElement', attributes: { 'xmi:type': 'uml:Interaction', 'xmi:id': referredXmiId(interaction), name: element.name } })
    }
    return [
      {
        tag: 'packagedElement',
        attributes: { 'xmi:type': 'uml:Activity', 'xmi:id': ACTIVITY_ID, name: context.diagram.title },
        children: [...nodes, ...edges, ...grouped.groups],
      },
      ...called.values(),
      ...ownBehaviours,
    ]
  },
}
