import type { RuleHint } from '../diagram/hints'
import type { ModelObject, Workspace } from '../diagram/workspace'
import { checkConstraints, checkStereotypeConstraint } from './oclCheck'
import type { ConstraintCheck, ConstraintContext, ConstraintResult } from './oclCheck'
import type { UmlStereotype } from './profile'
import { metaclassName } from './hintParts'

// The hints of OCL's rule set (UML 10/15) in the engine of hints (#24, diagram/hints.ts): a
// constraint that an element breaks is a hint on that element (a box, or a connection: #42), one
// that cannot be decided for it a piece of information, one that does not parse or has no context
// a hint on its note, and so is what of it is not checked (a precondition nothing calls, #42).
// A definition that is not read (it takes the name of a feature, #43) is a hint on its note too.
// Never refused. The rule set itself (`OCL_RULES`, on while the workspace has a constraint) is
// oclRuntime.ts's, light; these are what it runs once oclEntry.ts put them in place. A
// stereotype's constraints are the profile's hints (profileHints.ts), checked here too.

/** A box as the hints name it, its metaclass as UML's other hints name it (hintParts.ts): `Object 'p1'`, `Component 'Billing'`, `Box 'Shop'`. */
export function oclCalled(box: ModelObject | undefined, id: string): string {
  const metaclass = box?.uml?.metaclass
  const what = metaclass === undefined ? 'Box' : metaclassName(metaclass)
  return `${what} '${box?.name ?? id}'`
}

/** A box or a connection (#42) as the hints name it: `Object 'p1'`, `Association 'places'`. */
function calledById(ws: Workspace, id: string): string {
  const connection = ws.model.connections.find((c) => c.id === id)
  if (connection) return `${connection.uml ? metaclassName(connection.uml.metaclass) : 'Relationship'} '${connection.label ?? id}'`
  return oclCalled(ws.model.objects.find((o) => o.id === id), id)
}

/** The context as the hints name it: `Class 'Person'`, `Metaclass 'Component'`, `Class` (a metaclass of UML), `«Entity»`, `Association 'places'`. */
export function contextCalled(ws: Workspace, context: ConstraintContext): string {
  if (context.level === 'stereotype') return `«${context.name}»`
  if (context.id === undefined) return context.name
  return calledById(ws, context.id)
}

/** A clause in words: `the invariant adult`, `a postcondition`, `the derivation of isAdult`. */
function clauseCalled(result: ConstraintResult): string {
  if (result.derivation) return `the derivation of ${result.derivation.property}`
  if (result.initial) return `the initial value of ${result.initial.property}`
  if (result.kind === 'body') return 'the body'
  const kind = result.kind === 'pre' ? 'precondition' : result.kind === 'post' ? 'postcondition' : 'invariant'
  return result.name !== undefined ? `the ${kind} ${result.name}` : `${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind}`
}

/** What a result says, in a sentence; nothing for one that holds. */
export function resultMessage(ws: Workspace, context: string, result: ConstraintResult): string | undefined {
  if (result.outcome === 'holds') return undefined
  const element = calledById(ws, result.element)
  // A pre- or postcondition says of which operation and at which call (#42), an initial value at which create message (#43),
  // an invariant after which call (#44); a call inside an interaction use, through which ref (#44).
  const call = result.call && `${result.call.text}${[...(result.call.via ?? [])].reverse().map((use) => ` in ref ${use.text}`).join('')}`
  const of = call === undefined ? context : result.kind === undefined && !result.initial ? `${context} after the call ${call}` : `${result.operation ?? context} at the call ${call}`
  const clause = clauseCalled(result)
  if (result.outcome === 'undecided') return `${element} cannot be checked against ${clause} of ${of}, ${result.clause}: ${result.reason}`
  if (result.derivation) return `${element} says ${result.derivation.property} = ${result.derivation.said}, but ${context} derives ${result.derivation.value}: ${result.clause}`
  if (result.initial) {
    const { property, said, value } = result.initial
    return `${element} has ${property} = ${said} where ${call ?? 'its creation'} creates it, but ${context} gives ${property} the initial value ${value}: ${result.clause}`
  }
  return `${element} breaks ${clause} of ${of}: ${result.clause}`
}

/** The rule a result is a hint of. */
function ruleOf(result: ConstraintResult): string {
  if (result.outcome === 'undecided') return 'ocl.undecided'
  if (result.derivation) return 'ocl.derive'
  if (result.initial) return 'ocl.init'
  if (result.kind === 'pre') return 'ocl.precondition'
  if (result.kind === 'post' || result.kind === 'body') return 'ocl.postcondition'
  return 'ocl.invariant'
}

/**
 * The hints of one constraint: on its note when it is not checked (or a part of it is not), else
 * on each element that breaks it or cannot be checked.
 */
function hintsOf(ws: Workspace, check: ConstraintCheck): RuleHint[] {
  const note = { kind: 'object' as const, id: check.id }
  if (check.problem) {
    const syntax = check.problem.line !== undefined
    return [{
      rule: syntax ? 'ocl.syntax' : 'ocl.context',
      severity: 'warning',
      element: note,
      message: syntax ? `Constraint '${check.name}' does not parse at line ${check.problem.line}, column ${check.problem.column}: ${check.problem.message}` : check.problem.message,
    }]
  }
  const unchecked = (check.unchecked ?? []).map((reason): RuleHint => ({ rule: 'ocl.unchecked', severity: 'info', element: note, message: `Constraint '${check.name}' is not checked: ${reason}` }))
  const conflicts = (check.conflicts ?? []).map((reason): RuleHint => ({ rule: 'ocl.definition', severity: 'warning', element: note, message: `Constraint '${check.name}' ${reason}` }))
  if (!check.context || check.context.level === 'stereotype') return [...conflicts, ...unchecked]
  const context = contextCalled(ws, check.context)
  return [
    ...check.results.flatMap((result): RuleHint[] => {
      const message = resultMessage(ws, context, result)
      if (message === undefined) return []
      const on = ws.model.connections.some((c) => c.id === result.element) ? ('connection' as const) : ('object' as const)
      return [{ rule: ruleOf(result), severity: result.outcome === 'undecided' ? 'info' : 'warning', element: { kind: on, id: result.element }, message }]
    }),
    ...conflicts,
    ...unchecked,
  ]
}

/** Every hint of the workspace's constraints. */
export function constraintHints(ws: Workspace): RuleHint[] {
  return checkConstraints(ws).flatMap((check) => hintsOf(ws, check))
}

/** The hints of a stereotype's constraint on a box it is applied to: UML's `uml.stereotype-constraint` (profileHints.ts). */
export function stereotypeHints(ws: Workspace, objectId: string, stereotype: UmlStereotype, specification: string): RuleHint[] {
  return checkStereotypeConstraint(ws, objectId, stereotype, specification).flatMap((result): RuleHint[] => {
    const message = resultMessage(ws, `«${stereotype.name}»`, result)
    return message === undefined
      ? []
      : [{ rule: 'uml.stereotype-constraint', severity: result.outcome === 'undecided' ? 'info' : 'warning', element: { kind: 'object', id: objectId }, message }]
  })
}
