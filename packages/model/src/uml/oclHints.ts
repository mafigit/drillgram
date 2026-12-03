import type { RuleHint } from '../diagram/hints'
import type { ModelObject, Workspace } from '../diagram/workspace'
import { checkConstraints, checkStereotypeConstraint } from './oclCheck'
import type { ConstraintCheck, ConstraintContext, ConstraintResult } from './oclCheck'
import type { UmlStereotype } from './profile'

// The hints of OCL's rule set (UML 10/15) in the engine of hints (#24, diagram/hints.ts): a
// constraint that an element breaks is a hint on that element, one that cannot be decided for it a
// piece of information, one that does not parse or has no context a hint on its note. Never
// refused. The rule set itself (`OCL_RULES`, on while the workspace has a constraint) is
// oclRuntime.ts's, light; these are what it runs once oclEntry.ts put them in place. A
// stereotype's constraints are the profile's hints (profileHints.ts), checked here too.

/** A box as the hints name it: `Object 'p1'`, `Component 'Billing'`, `Box 'Shop'`. */
export function oclCalled(box: ModelObject | undefined, id: string): string {
  const metaclass = box?.uml?.metaclass
  const what = metaclass === 'InstanceSpecification' ? 'Object' : metaclass === undefined ? 'Box' : metaclass.replace(/([a-z])([A-Z])/g, '$1 $2')
  return `${what} '${box?.name ?? id}'`
}

/** The context as the hints name it: `Class 'Person'`, `Metaclass 'Component'`, `Class` (a metaclass of UML), `«Entity»`. */
export function contextCalled(ws: Workspace, context: ConstraintContext): string {
  if (context.level === 'stereotype') return `«${context.name}»`
  if (context.id === undefined) return context.name
  return oclCalled(ws.model.objects.find((o) => o.id === context.id), context.id)
}

/** What a result says, in a sentence; nothing for one that holds. */
export function resultMessage(ws: Workspace, context: string, result: ConstraintResult): string | undefined {
  if (result.outcome === 'holds') return undefined
  const element = oclCalled(ws.model.objects.find((o) => o.id === result.element), result.element)
  const clause = result.derivation ? `the derivation of ${result.derivation.property}` : result.name !== undefined ? `the invariant ${result.name}` : 'an invariant'
  if (result.outcome === 'undecided') return `${element} cannot be checked against ${clause} of ${context}, ${result.clause}: ${result.reason}`
  if (result.derivation) return `${element} says ${result.derivation.property} = ${result.derivation.said}, but ${context} derives ${result.derivation.value}: ${result.clause}`
  return `${element} breaks ${clause} of ${context}: ${result.clause}`
}

/** The hints of one constraint: on its note when it is not checked, else on each element that breaks it or cannot be checked. */
function hintsOf(ws: Workspace, check: ConstraintCheck): RuleHint[] {
  if (check.problem) {
    const syntax = check.problem.line !== undefined
    return [{
      rule: syntax ? 'ocl.syntax' : 'ocl.context',
      severity: 'warning',
      element: { kind: 'object', id: check.id },
      message: syntax ? `Constraint '${check.name}' does not parse at line ${check.problem.line}, column ${check.problem.column}: ${check.problem.message}` : check.problem.message,
    }]
  }
  if (!check.context || check.context.level === 'stereotype') return []
  const context = contextCalled(ws, check.context)
  return check.results.flatMap((result): RuleHint[] => {
    const message = resultMessage(ws, context, result)
    if (message === undefined) return []
    const rule = result.outcome === 'undecided' ? 'ocl.undecided' : result.derivation ? 'ocl.derive' : 'ocl.invariant'
    return [{ rule, severity: result.outcome === 'undecided' ? 'info' : 'warning', element: { kind: 'object', id: result.element }, message }]
  })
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
