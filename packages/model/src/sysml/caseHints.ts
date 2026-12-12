import { sysmlEndRule } from './hints'
import { box, called, nameResolver, sysmlOf } from './hintParts'
import type { SysmlObject } from './hintParts'
import { isSysmlCase, isUseCase } from './cases'
import { isSysmlRequirement } from './requirements'
import { isSysmlUsage } from './model'
import type { RuleHint, HintRule } from '../diagram/hints'

// SysML's hints about cases (SysML 7/10), beside `hints.ts`: an include joins two use cases (the
// hook `sysmlEndRule`), an actor is one of a case or a requirement, where SysML's grammar takes
// it, and what cases, actors and performs are typed by. Said, never refused.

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

/** What a typed thing of cases may be typed by, and how the hint says it, after "SysML …". */
interface Typing {
  by: readonly string[]
  says: string
}

const PART_OR_ITEM = ['PartDefinition', 'ItemDefinition']
const ACTION_OR_CASE = ['ActionDefinition', 'UseCaseDefinition', 'AnalysisCaseDefinition', 'VerificationCaseDefinition']

/** By metaclass: an actor is a part (a part or item def), a case usage one of its kind's definition, a perform an action or a case. */
const TYPED_BY: Readonly<Record<string, Typing>> = {
  ActorUsage: { by: PART_OR_ITEM, says: 'types an actor by a part or item definition' },
  UseCaseUsage: { by: ['UseCaseDefinition'], says: 'types a use case by a use case definition' },
  AnalysisCaseUsage: { by: ['AnalysisCaseDefinition'], says: 'types an analysis case by an analysis case definition' },
  VerificationCaseUsage: { by: ['VerificationCaseDefinition'], says: 'types a verification case by a verification case definition' },
  PerformActionUsage: { by: ACTION_OR_CASE, says: 'performs an action or a case, typed by its definition' },
}

/** A case's subject, as the requirements' is: a part or an item. */
const SUBJECT: Typing = { by: PART_OR_ITEM, says: 'types a subject by a part or item definition' }

/**
 * `sysml.case-typing`: an actor or a case's subject typed by what is no part or item definition, a
 * use case, analysis or verification case typed by no definition of its kind, a perform (an include
 * is one, drawn as a line: `sysml.include-end`) by no action or case. Only names that are boxes of
 * the workspace; a name two boxes have is taken as the one that fits, as `sysml.typing-kind` does.
 */
const caseTyping: HintRule = (ws) => {
  const { objects, links } = sysmlOf(ws)
  const resolve = nameResolver(ws, objects, links)
  const hint = (owner: SysmlObject, who: string, type: string | undefined, typing: Typing | undefined): RuleHint[] => {
    if (type === undefined || typing === undefined) return []
    const resolved = resolve(type)
    if (!('boxes' in resolved) || resolved.boxes.some((target) => typing.by.includes(target.sysml.metaclass))) return []
    const target = resolved.boxes[0]!
    const usage = isSysmlUsage(target.sysml.metaclass) ? ', a usage' : ''
    return [{ rule: 'sysml.case-typing', severity: 'warning', element: box(owner.id), message: `${who} is typed by ${called(target)}${usage}: SysML ${typing.says}` }]
  }
  return objects.flatMap((object) => [
    ...hint(object, called(object), object.sysml.type, TYPED_BY[object.sysml.metaclass]),
    ...(isSysmlCase(object.sysml.metaclass) ? hint(object, `Subject '${object.sysml.subject?.name}' of ${called(object)}`, object.sysml.subject?.type, SUBJECT) : []),
  ])
}

/** The rules of cases, listed in `SYSML_RULES.rules`. */
export const CASE_RULES: readonly HintRule[] = [includeEnd, actorOwner, caseTyping]
