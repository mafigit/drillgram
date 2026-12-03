import type { HintRule, RuleHint } from '../diagram/hints'
import type { Workspace } from '../diagram/workspace'
import { isActivityEdge } from './activity'
import { isInteractionNode } from './interactionOverview'
import { box, called, umlOf } from './hintParts'

// The hints of an interaction overview (UML 14/15, J116; issue #42), in UML's rule set (hints.ts,
// `UML_RULES`): what its nodes stand for, and how its flows go through its control nodes, which
// are an activity's (J106): so an activity diagram gets the latter too. Said, never refused.

/**
 * A node of an interaction overview that names no interaction (info: the editor makes one when it
 * is opened), or one the workspace does not have (UML 2.5.1, 17, the interaction overview: each node is an interaction or
 * an interaction use; InteractionUse `refersTo` is 1).
 */
function interactionNode(ws: Workspace): RuleHint[] {
  const there = ws.interactions ?? {}
  return umlOf(ws).objects.flatMap((o): RuleHint[] => {
    if (!isInteractionNode(o.uml.metaclass)) return []
    const id = o.uml.interaction
    if (id !== undefined && Object.hasOwn(there, id)) return []
    return [{
      rule: 'uml.interaction-node',
      severity: id === undefined ? 'info' : 'warning',
      element: box(o.id),
      message: id === undefined
        ? `${called(o)} names no interaction yet: UML's node of an interaction overview stands for an interaction; opening it makes one`
        : `${called(o)} names an interaction the workspace does not have: UML's node of an interaction overview stands for an interaction; opening it makes a new one`,
    }]
  })
}

const flows = (n: number, way: string) => `${n === 1 ? 'a flow' : `${n} flows`} ${way}`

/**
 * Flows where a control node takes none, or more than one (UML 2.5.1, 15: InitialNode
 * `no_incoming_edges`, FinalNode `no_outgoing_edges`, ForkNode `one_incoming_edge`, JoinNode and
 * MergeNode `one_outgoing_edge`). A control flow or an object flow, between two boxes with UML data.
 */
function controlNodeFlows(ws: Workspace): RuleHint[] {
  const { objects, lines } = umlOf(ws)
  const edges = lines.filter(({ line: l }) => isActivityEdge(l.uml.metaclass))
  const into = (id: string) => edges.filter(({ line: l }) => l.to === id).length
  const outOf = (id: string) => edges.filter(({ line: l }) => l.from === id).length
  return objects.flatMap((o): RuleHint[] => {
    const say = (what: string, why: string): RuleHint[] => [{ rule: 'uml.control-node-flows', severity: 'warning', element: box(o.id), message: `${called(o)} has ${what}: ${why}` }]
    switch (o.uml.metaclass) {
      case 'InitialNode':
        return into(o.id) > 0 ? say(flows(into(o.id), 'coming in'), "UML's initial node starts flows and takes none") : []
      case 'ActivityFinalNode':
      case 'FlowFinalNode':
        return outOf(o.id) > 0 ? say(flows(outOf(o.id), 'going out'), "UML's final node ends flows and starts none") : []
      case 'ForkNode':
        return into(o.id) > 1 ? say(flows(into(o.id), 'coming in'), "UML's fork takes one flow in and splits it; a join or a merge takes several") : []
      case 'JoinNode':
        return outOf(o.id) > 1 ? say(flows(outOf(o.id), 'going out'), "UML's join gives one flow out; a fork splits it") : []
      case 'MergeNode':
        return outOf(o.id) > 1 ? say(flows(outOf(o.id), 'going out'), "UML's merge gives one flow out; a decision chooses between several") : []
      default:
        return []
    }
  })
}

/**
 * A decision with more than one flow out without a guard (UML 2.5.1, 15, DecisionNode: a token goes along
 * an edge whose guard holds; of several, any one): which way it goes is left to chance. One
 * without a guard beside guarded ones is the way taken when none holds (info, something missing).
 */
function decisionGuards(ws: Workspace): RuleHint[] {
  const { objects, lines } = umlOf(ws)
  return objects.flatMap((o): RuleHint[] => {
    if (o.uml.metaclass !== 'DecisionNode') return []
    const unguarded = lines.filter(({ line: l }) => l.from === o.id && isActivityEdge(l.uml.metaclass) && !l.uml.guard).length
    if (unguarded < 2) return []
    return [{
      rule: 'uml.decision-guards',
      severity: 'info',
      element: box(o.id),
      message: `${called(o)} has ${unguarded} flows going out without a guard: UML then takes any of them; give each a guard, one of them else`,
    }]
  })
}

/** The rules of an interaction overview's nodes and an activity's control nodes, in UML's rule set. */
export const OVERVIEW_RULES: readonly HintRule[] = [interactionNode, controlNodeFlows, decisionGuards]
