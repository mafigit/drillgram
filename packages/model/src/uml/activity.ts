import type { Size } from '../diagram/workspace'
import type { ViewNotation } from './model'

// UML's activity diagram (UML 2.5.1, chapters 15 and 16; issue "UML 5/15") as boxes and
// connections with `uml` data, as the class diagram is: an action or a control node is a box, a
// flow is a connection. What a partition (swimlane) or an interruptible region is, is a frame
// around cards with its style (`umlPartition`, `umlInterruptibleRegion` in `GROUP_STYLES`):
// frames belong to a view, as the lanes belong to a drawing of the activity.

/**
 * The nodes of an activity: an action, one that calls a behaviour of its own (it opens into its
 * activity), an object node, and the control nodes.
 */
export const UML_ACTIVITY_NODES = [
  'Action',
  'CallBehaviorAction',
  'ObjectNode',
  'InitialNode',
  'ActivityFinalNode',
  'FlowFinalNode',
  'DecisionNode',
  'MergeNode',
  'ForkNode',
  'JoinNode',
] as const
export type UmlActivityNode = (typeof UML_ACTIVITY_NODES)[number]

/** The control nodes: drawn as their sign alone, small, their name not shown. */
export const UML_CONTROL_NODES = ['InitialNode', 'ActivityFinalNode', 'FlowFinalNode', 'DecisionNode', 'MergeNode', 'ForkNode', 'JoinNode'] as const
export type UmlControlNode = (typeof UML_CONTROL_NODES)[number]

/** The edges of an activity: a control flow, and an object flow, dashed, which carries an object. */
export const UML_ACTIVITY_EDGES = ['ControlFlow', 'ObjectFlow'] as const
export type UmlActivityEdge = (typeof UML_ACTIVITY_EDGES)[number]

export function isActivityNode(metaclass: unknown): metaclass is UmlActivityNode {
  return typeof metaclass === 'string' && (UML_ACTIVITY_NODES as readonly string[]).includes(metaclass)
}

export function isControlNode(metaclass: unknown): metaclass is UmlControlNode {
  return typeof metaclass === 'string' && (UML_CONTROL_NODES as readonly string[]).includes(metaclass)
}

export function isActivityEdge(metaclass: unknown): metaclass is UmlActivityEdge {
  return typeof metaclass === 'string' && (UML_ACTIVITY_EDGES as readonly string[]).includes(metaclass)
}

/**
 * The size of a control node's card on any view: its sign and nothing else. A fork and a join are
 * a bar across the flow, which runs from top to bottom.
 */
export const CONTROL_NODE_SIZE: Record<UmlControlNode, Size> = {
  InitialNode: { width: 40, height: 40 },
  ActivityFinalNode: { width: 40, height: 40 },
  FlowFinalNode: { width: 40, height: 40 },
  DecisionNode: { width: 60, height: 60 },
  MergeNode: { width: 60, height: 60 },
  ForkNode: { width: 160, height: 20 },
  JoinNode: { width: 160, height: 20 },
}

/** The size the card of a box has by what it is in UML: a control node's; `undefined` for any other. */
export function controlNodeSize(uml: { metaclass: string } | undefined): Size | undefined {
  return uml && isControlNode(uml.metaclass) ? CONTROL_NODE_SIZE[uml.metaclass] : undefined
}

/**
 * The notation of the view a node opens into, by its metaclass: a call behavior action opens
 * into the activity it calls, drawn inside it as the parts of any box are. A box is opened as any
 * other (drill-down); a node that stands for a behaviour drawn elsewhere (an interaction use opens
 * into its sequence diagram, UML 14/15) adds its metaclass here.
 */
export const OPENS_AS: Readonly<Partial<Record<string, ViewNotation>>> = {
  CallBehaviorAction: 'umlActivity',
}

/** The notation the view inside a box starts with, by what the box is in UML; none for most. */
export function notationInside(uml: { metaclass: string } | undefined): ViewNotation | undefined {
  return uml ? OPENS_AS[uml.metaclass] : undefined
}
