import { sysmlEndRule } from './hints'
import { box, called, nameResolver, sysmlOf } from './hintParts'
import { isSysmlAction, isSysmlControlNode, isSysmlState } from './behaviour'
import type { HintRule, RuleHint } from '../diagram/hints'
import type { SysmlObject } from './hintParts'

// SysML's hints about behaviour (SysML 6/10), beside `hints.ts`: a transition runs between states
// and a succession between actions (the hook `sysmlEndRule`), a perform names an action. Said,
// never refused.

const metaclass = (object: SysmlObject) => object.sysml.metaclass

/** A transition that starts or ends at no state (a state machine's start and done are its own): "Transition 'ignite' to 'On' starts at Action 'ignite', which is no state: …". */
const transitionEnd: HintRule = sysmlEndRule({
  rule: 'sysml.transition-end',
  metaclasses: ['Transition'],
  end: 'both',
  accepts: (object) => isSysmlState(metaclass(object)) || metaclass(object) === 'StartNode' || metaclass(object) === 'DoneNode',
  wanted: 'state',
  why: "SysML's transition runs from a state to a state",
})

/** A succession that starts or ends at no action, state or node of a flow (a start, a done, a fork …). */
const successionEnd: HintRule = sysmlEndRule({
  rule: 'sysml.succession-end',
  metaclasses: ['Succession'],
  end: 'both',
  accepts: (object) => isSysmlAction(metaclass(object)) || isSysmlState(metaclass(object)) || isSysmlControlNode(metaclass(object)),
  wanted: 'action',
  why: "SysML's succession orders actions, states and the nodes of their flow",
})

/**
 * A perform that names no action: neither what it performs (`perform steer;`) nor a type, or a
 * name that is a box of another kind, or nothing in the workspace. A feature chain
 * (`providePower.generate`) is looked up by its last name; a name of the standard library is not
 * checked.
 */
const performAction: HintRule = (ws) => {
  const { objects, links } = sysmlOf(ws)
  const resolve = nameResolver(ws, objects, links)
  return objects.flatMap((object): RuleHint[] => {
    if (metaclass(object) !== 'PerformActionUsage') return []
    const said = (message: string): RuleHint[] => [{ rule: 'sysml.perform-action', severity: 'warning', element: box(object.id), message: `${called(object)} ${message}` }]
    const performs = object.sysml.performs
    if (performs === undefined) return object.sysml.type === undefined ? said(`names no action: SysML's perform performs an action, named after "perform" or by its type`) : []
    const resolved = resolve(performs.split('.').at(-1)!.trim())
    if ('missing' in resolved) return said(`performs '${performs}', which is not found: nothing in the workspace has that name`)
    if ('library' in resolved || resolved.boxes.some((found) => isSysmlAction(metaclass(found)))) return []
    return said(`performs '${performs}', which is ${called(resolved.boxes[0]!)}, no action: SysML's perform performs an action`)
  })
}

/** The rules of behaviour, listed in `SYSML_RULES.rules`. */
export const BEHAVIOUR_RULES: readonly HintRule[] = [transitionEnd, successionEnd, performAction]
