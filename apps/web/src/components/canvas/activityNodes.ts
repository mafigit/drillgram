import type { UmlActivityNode, UmlControlNode } from '@drillgram/model'

// The nodes of a UML activity as the canvas and the export draw them (J106). An action is a card
// with round corners and its name, as UML draws it; a call behavior action has UML's rake in its
// corner (it calls an activity of its own, which it opens into); an object node is square. A
// control node is its sign alone, in the small card it has (CONTROL_NODE_SIZE): an initial node a
// filled dot, an activity final a dot in a ring, a flow final a ring with a cross, a decision or a
// merge a diamond, a fork or a join a bar. The geometry is UML's, drawn here from scratch.

/** The names the library, the form and the key give each node. */
export const ACTIVITY_NODE_LABEL: Record<UmlActivityNode, string> = {
  Action: 'Action',
  CallBehaviorAction: 'Call Behavior Action',
  ObjectNode: 'Object Node',
  InitialNode: 'Initial Node',
  ActivityFinalNode: 'Activity Final Node',
  FlowFinalNode: 'Flow Final Node',
  DecisionNode: 'Decision Node',
  MergeNode: 'Merge Node',
  ForkNode: 'Fork Node',
  JoinNode: 'Join Node',
}

/** What each node is for, in one line, for the shape picker. */
export const ACTIVITY_NODE_ABOUT: Record<UmlActivityNode, string> = {
  Action: 'A step of the activity: a rounded box',
  CallBehaviorAction: 'A step that calls an activity of its own; opens into it',
  ObjectNode: 'An object that flows between steps: a square box',
  InitialNode: 'Where the activity starts: a filled dot',
  ActivityFinalNode: 'Where the whole activity ends: a dot in a ring',
  FlowFinalNode: 'Where one flow ends, the others go on: a ring with a cross',
  DecisionNode: 'One way of several, by their guards: a diamond',
  MergeNode: 'Where ways of a decision meet again: a diamond',
  ForkNode: 'Where flows start to run at once: a bar',
  JoinNode: 'Where flows that ran at once wait for each other: a bar',
}

/** One part of a sign: filled with the line's colour, with the canvas, or not at all. */
export interface SignPart {
  d: string
  fill: 'line' | 'canvas' | 'none'
}

const n = (value: number) => Math.round(value * 10) / 10
const circle = (cx: number, cy: number, r: number) => `M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 1 ${n(cx + r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 1 ${n(cx - r)} ${n(cy)}Z`

/** The sign of a control node in a card `w` wide and `h` high, its top left corner at 0, 0. */
export function activitySign(node: UmlControlNode, w: number, h: number): SignPart[] {
  const [cx, cy, r] = [w / 2, h / 2, Math.min(w, h) / 2 - 1]
  switch (node) {
    case 'InitialNode':
      return [{ d: circle(cx, cy, r), fill: 'line' }]
    case 'ActivityFinalNode':
      return [
        { d: circle(cx, cy, r), fill: 'canvas' },
        { d: circle(cx, cy, r * 0.6), fill: 'line' },
      ]
    case 'FlowFinalNode': {
      const d = r * Math.SQRT1_2
      return [
        { d: circle(cx, cy, r), fill: 'canvas' },
        { d: `M${n(cx - d)} ${n(cy - d)}L${n(cx + d)} ${n(cy + d)}M${n(cx + d)} ${n(cy - d)}L${n(cx - d)} ${n(cy + d)}`, fill: 'none' },
      ]
    }
    case 'DecisionNode':
    case 'MergeNode':
      return [{ d: `M${n(w / 2)} 1L${n(w - 1)} ${n(h / 2)}L${n(w / 2)} ${n(h - 1)}L1 ${n(h / 2)}Z`, fill: 'canvas' }]
    case 'ForkNode':
    case 'JoinNode':
      // A bar across the card, as thick as UML draws it, in the middle of its height.
      return [{ d: `M0 ${n(h / 2 - 6)}H${n(w)}V${n(h / 2 + 6)}H0Z`, fill: 'line' }]
  }
}

/** UML's rake (⋔) in a box 12 wide and 12 high: a call behavior action calls an activity. */
export const RAKE = 'M6 1V11M1 11V6H11V11'

/** A node of an activity as the key draws it (J106), in a box 20 wide and 14 high. */
export function activityKeyParts(node: UmlActivityNode): SignPart[] {
  switch (node) {
    case 'Action':
      return [{ d: 'M5 1H15A4 4 0 0 1 19 5V9A4 4 0 0 1 15 13H5A4 4 0 0 1 1 9V5A4 4 0 0 1 5 1Z', fill: 'none' }]
    case 'CallBehaviorAction':
      return [...activityKeyParts('Action'), { d: 'M13 6V11M10.5 11V8.5H15.5V11', fill: 'none' }]
    case 'ObjectNode':
      return [{ d: 'M1 1H19V13H1Z', fill: 'none' }]
    case 'ForkNode':
    case 'JoinNode':
      return [{ d: 'M1 5H19V9H1Z', fill: 'line' }]
    default:
      return activitySign(node, 20, 14)
  }
}
