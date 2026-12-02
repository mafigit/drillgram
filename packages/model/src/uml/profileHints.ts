import type { RuleHint } from '../diagram/hints'
import type { ModelObject, Workspace } from '../diagram/workspace'
import { extendsMetaclass, isUmlMetaclassName, profileAppliedAt, profilesOf, stereotypeFor, tagValueProblem } from './profile'
import { checkStereotypeConstraint } from './oclCheck'
import { resultMessage } from './oclHints'

// The hints of a profile (UML 15/15), in UML's rule set (hints.ts, `UML_RULES`): a stereotype
// applied where UML does not apply it, a tagged value that does not fit its tag, a profile not
// applied where its stereotype is used, a metaclass UML does not have. Said, never refused.
//
// The constraints of a stereotype (OCL, UML 10/15) are checked here too: `UmlStereotype.constraints`
// (profile.ts) of each stereotype a box has, on that box (`stereotypeConstraint`).

type UmlObject = ModelObject & { uml: NonNullable<ModelObject['uml']> }

const metaclassName = (metaclass: string) => metaclass.replace(/([a-z])([A-Z])/g, '$1 $2')
const called = (object: UmlObject) => `${metaclassName(object.uml.metaclass)} '${object.name}'`
const listed = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
const umlObjects = (ws: Workspace) => ws.model.objects.filter((o): o is UmlObject => o.uml !== undefined)

/** Each stereotype a box has that a profile defines, with that definition. */
function applications(ws: Workspace) {
  const profiles = profilesOf(ws)
  return {
    profiles,
    applied: umlObjects(ws).flatMap((object) =>
      (object.uml.stereotypes ?? []).flatMap((name) => {
        const stereotype = stereotypeFor(ws, object.id, name, profiles)
        return stereotype ? [{ object, name, stereotype }] : []
      }),
    ),
  }
}

/**
 * A stereotype applied to a box of a metaclass it does not extend (UML 2.5.1, 12.3.3: a stereotype
 * is applied to an instance of a metaclass it extends, or of one of its specializations).
 */
export function stereotypeMetaclass(ws: Workspace): RuleHint[] {
  return applications(ws).applied.flatMap(({ object, stereotype }): RuleHint[] => {
    if (extendsMetaclass(stereotype, object.uml.metaclass)) return []
    const which = stereotype.extends.length === 0 ? 'which extends no metaclass' : `which extends ${listed(stereotype.extends.map((one) => one.metaclass))} only`
    return [{
      rule: 'uml.stereotype-metaclass',
      severity: 'warning',
      element: { kind: 'object', id: object.id },
      message: `${called(object)} has the stereotype «${stereotype.name}», ${which}: UML applies a stereotype to an instance of a metaclass it extends`,
    }]
  })
}

/** A tagged value that does not fit the type of its tag, or that names no tag of its stereotype (UML 2.5.1, 12.3.3). */
export function taggedValue(ws: Workspace): RuleHint[] {
  return applications(ws).applied.flatMap(({ object, name, stereotype }) =>
    Object.entries(object.uml.taggedValues?.[name] ?? {}).flatMap(([tagName, value]): RuleHint[] => {
      const tag = stereotype.tags.find((one) => one.name === tagName)
      const problem = tag ? tagValueProblem(tag, value) : `which has no tag ${tagName}`
      if (problem === undefined) return []
      const said = tag ? `which is no ${tag.type}` : problem
      return [{
        rule: 'uml.tagged-value',
        severity: 'warning',
        element: { kind: 'object', id: object.id },
        message: `${called(object)} says ${tagName} = ${value} for «${stereotype.name}», ${said}`,
      }]
    }),
  )
}

/** A stereotype of a profile that is applied neither to the workspace nor to a box around the box (UML 2.5.1, 12.3.3: ProfileApplication). */
export function profileApplied(ws: Workspace): RuleHint[] {
  const { profiles, applied } = applications(ws)
  return applied.flatMap(({ object, stereotype }): RuleHint[] => {
    const profile = profiles.find((one) => one.id === stereotype.profile)
    if (!profile || profileAppliedAt(ws, profile, object.id)) return []
    return [{
      rule: 'uml.profile-applied',
      severity: 'info',
      element: { kind: 'object', id: object.id },
      message: `${called(object)} has the stereotype «${stereotype.name}» of the profile '${profile.name}', which is applied neither to the workspace nor to a box it stands in`,
    }]
  })
}

/** A metaclass box whose name is no metaclass of UML 2.5.1 (12.3.3: a stereotype extends a metaclass of the reference metamodel). */
export function profileMetaclass(ws: Workspace): RuleHint[] {
  return umlObjects(ws).flatMap((object): RuleHint[] =>
    object.uml.metaclass !== 'Metaclass' || isUmlMetaclassName(object.name.trim())
      ? []
      : [{
          rule: 'uml.profile-metaclass',
          severity: 'warning',
          element: { kind: 'object', id: object.id },
          message: `${called(object)} names no metaclass of UML 2.5.1: a stereotype extends one of UML's metaclasses`,
        }],
  )
}

/**
 * A constraint of a stereotype (UML 10/15) that a box with the stereotype breaks, or for which it
 * cannot be decided (information): `self` is the stereotype's instance on the box, its tags and
 * `base_<Metaclass>` (UML 2.5.1, 12.3.3).
 */
export function stereotypeConstraint(ws: Workspace): RuleHint[] {
  return applications(ws).applied.flatMap(({ object, stereotype }) =>
    stereotype.constraints.flatMap((specification) =>
      checkStereotypeConstraint(ws, object.id, stereotype, specification).flatMap((result): RuleHint[] => {
        const message = resultMessage(ws, `«${stereotype.name}»`, result)
        return message === undefined
          ? []
          : [{ rule: 'uml.stereotype-constraint', severity: result.outcome === 'undecided' ? 'info' : 'warning', element: { kind: 'object', id: object.id }, message }]
      }),
    ),
  )
}

/** The rules of a profile, in UML's rule set. */
export const PROFILE_RULES = [stereotypeMetaclass, taggedValue, profileApplied, profileMetaclass, stereotypeConstraint] as const
