import type { RuleHint, RuleSet } from '../diagram/hints'
import type { Workspace } from '../diagram/workspace'
import type { UmlStereotype } from './profile'

// OCL's checks (UML 10/15) where the model only needs to know that there are some: its rule set
// in the engine of hints, and a stereotype's constraints among UML's hints. The parser
// (Chevrotain) and the evaluator are heavy and needed only when a constraint is checked, so they
// are not imported here: importing `@drillgram/model/ocl` (oclEntry.ts) puts them in place. The
// hints' worker does so at its start; on the page, what checks a constraint loads it first
// (apps/web `lib/lazyModel.ts`). Until then OCL's rule set says nothing, as a rule set that is off.

/** What the parser and the evaluator give the model's hints. */
export interface OclRuntime {
  /** Every hint of the workspace's constraints (oclHints.ts). */
  constraintHints(ws: Workspace): RuleHint[]
  /** The hints of a stereotype's constraint on a box it is applied to (profileHints.ts). */
  stereotypeHints(ws: Workspace, objectId: string, stereotype: UmlStereotype, specification: string): RuleHint[]
}

let runtime: OclRuntime | undefined

/** Put the parser and the evaluator in place: oclEntry.ts does, when it is imported. */
export function installOclRuntime(given: OclRuntime): void {
  runtime = given
}

/** The parser and the evaluator, once they are in place. */
export function oclRuntime(): OclRuntime | undefined {
  return runtime
}

/**
 * OCL's rule set: on while the workspace has a constraint; any box can be what a constraint is
 * about, so it owns every box. Its rules are the runtime's.
 */
export const OCL_RULES: RuleSet = {
  id: 'ocl',
  name: 'OCL',
  owns: () => true,
  inUse: (ws) => ws.model.objects.some((o) => o.uml?.metaclass === 'Constraint'),
  rules: [(ws) => runtime?.constraintHints(ws) ?? []],
}
