import { sysmlEndRule } from './hints'
import { box, called, sysmlOf } from './hintParts'
import { isSysmlCase, isUseCase } from './cases'
import { isSysmlRequirement } from './requirements'
import type { HintRule } from '../diagram/hints'

// SysML's hints about cases (SysML 7/10), beside `hints.ts`: an include joins two use cases (the
// hook `sysmlEndRule`), and an actor is one of a case or a requirement, where SysML's grammar takes
// it. Said, never refused.

/** An include that starts or ends at no use case: "Include 'Drive' to 'engine' ends at Part 'engine', which is no use case: …". */
const includeEnd: HintRule = sysmlEndRule({
  rule: 'sysml.include-end',
  metaclasses: ['Include'],
  end: 'both',
  accepts: (object) => isUseCase(object.sysml.metaclass),
  wanted: 'use case',
  why: "SysML's include joins two use cases",
})

/** An actor whose owner is no case and no requirement, or which has none: "Actor 'driver' stands in no case or requirement: …". */
const actorOwner: HintRule = (ws) => {
  const { objects } = sysmlOf(ws)
  const byId = new Map(objects.map((object) => [object.id, object]))
  return objects.flatMap((object) => {
    if (object.sysml.metaclass !== 'ActorUsage') return []
    const owner = object.parent === undefined ? undefined : byId.get(object.parent)
    if (owner !== undefined && (isSysmlCase(owner.sysml.metaclass) || isSysmlRequirement(owner.sysml.metaclass))) return []
    return [{ rule: 'sysml.actor-owner', severity: 'warning' as const, element: box(object.id), message: `${called(object)} stands in no case or requirement: SysML's actor is one of a case or a requirement` }]
  })
}

/** The rules of cases, listed in `SYSML_RULES.rules`. */
export const CASE_RULES: readonly HintRule[] = [includeEnd, actorOwner]
