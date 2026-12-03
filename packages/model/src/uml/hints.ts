import type { HintElement, RuleHint, RuleSet } from '../diagram/hints'
import { viewTitle } from '../diagram/workspace'
import type { Workspace } from '../diagram/workspace'
import type { UmlEnd, UmlOperation } from './model'
import { parseMultiplicity } from './multiplicity'
import { PROFILE_RULES } from './profileHints'
import { specializes } from './profile'
import { box, called, generalsOf, line, lineCalled, listed, names, umlOf } from './hintParts'
import type { UmlObject } from './hintParts'
import { STRUCTURE_RULES } from './structureHints'
import { INSTANCE_RULES } from './instanceHints'
import { OVERVIEW_RULES } from './overviewHints'

// UML's rules as hints (UML 2/15, on the engine of #24): the well-formedness rules of UML 2.5.1
// that a class diagram breaks most, said and never refused (docs/agents/uml.md: "Nothing is
// refused for UML's rules"). They look at the boxes that carry `uml` data only, and at the
// connections between two of them that carry it too.

/**
 * 1. A cycle of generalizations (UML 2.5.1, Classifier `no_cycles_in_generalization`): no
 * classifier is its own ancestor. Said on every classifier in a cycle, with the shortest way round.
 */
function generalizationCycle(ws: Workspace): RuleHint[] {
  const { objects, lines } = umlOf(ws)
  const general = generalsOf(lines)
  const byId = new Map(objects.map((o) => [o.id, o]))
  return objects.flatMap((start): RuleHint[] => {
    // Breadth first along the generalizations, back to where it started: the shortest way round.
    const came = new Map<string, string>()
    let ring: string[] | undefined
    for (let at = [start.id]; at.length > 0 && ring === undefined; ) {
      const next: string[] = []
      for (const id of at) {
        for (const up of general.get(id) ?? []) {
          if (up === start.id) {
            ring = []
            for (let back: string | undefined = id; back !== start.id && back !== undefined; back = came.get(back)) ring.unshift(back)
            break
          }
          if (!came.has(up)) {
            came.set(up, id)
            next.push(up)
          }
        }
        if (ring !== undefined) break
      }
      at = next
    }
    if (ring === undefined) return []
    const through = ring.length === 0 ? '' : `, through ${names(ring.map((id) => byId.get(id)!.name))}`
    return [{
      rule: 'uml.generalization-cycle',
      severity: 'warning',
      element: box(start.id),
      message: `${called(start)} is its own ancestor${through}: UML allows no cycle of generalizations`,
    }]
  })
}

/** What is wrong with a multiplicity as written, and why; nothing when it makes sense. */
function multiplicityProblem(text: string): string | undefined {
  const parsed = parseMultiplicity(text)
  if (parsed === undefined) return `which UML cannot read: it writes one as 1, *, 0..1 or 1..*`
  const { lower, upper } = parsed
  if (upper !== '*' && upper < lower) return 'which makes no sense: UML wants a lower bound no greater than the upper one'
  if (upper === 0) return 'which makes no sense: UML wants an upper bound above 0'
  return undefined
}

/**
 * 2. A multiplicity that does not parse, or makes no sense (UML 2.5.1, MultiplicityElement
 * `upper_ge_lower`), on an attribute, a parameter, or an end of a connection. One hint each.
 */
function multiplicity(ws: Workspace): RuleHint[] {
  const { objects, lines } = umlOf(ws)
  const hint = (element: HintElement, what: string, text: string | undefined): RuleHint[] => {
    const problem = text === undefined ? undefined : multiplicityProblem(text)
    return problem === undefined ? [] : [{ rule: 'uml.multiplicity', severity: 'warning', element, message: `${what} has the multiplicity '${text}', ${problem}` }]
  }
  return [
    ...objects.flatMap((o) => [
      ...(o.uml.attributes ?? []).flatMap((a) => hint(box(o.id), `Attribute '${a.name}' of ${called(o)}`, a.multiplicity)),
      ...(o.uml.operations ?? []).flatMap((op) =>
        (op.parameters ?? []).flatMap((p) => hint(box(o.id), `Parameter '${p.name}' of operation '${op.name}' of ${called(o)}`, p.multiplicity)),
      ),
    ]),
    ...lines.flatMap(({ line: l, from, to }) => [
      ...hint(line(l.id), `The end at '${from.name}' of ${lineCalled(l, from, to)}`, l.uml.source?.multiplicity),
      ...hint(line(l.id), `The end at '${to.name}' of ${lineCalled(l, from, to)}`, l.uml.target?.multiplicity),
    ]),
  ]
}

/** 3. An abstract operation in a class that is not abstract (UML 2.5.1, Class): it would have an instance without a body. */
function abstractOperation(ws: Workspace): RuleHint[] {
  return umlOf(ws).objects.flatMap((o): RuleHint[] => {
    if (o.uml.metaclass !== 'Class' || o.uml.isAbstract) return []
    return (o.uml.operations ?? []).filter((op) => op.isAbstract).map((op) => ({
      rule: 'uml.abstract-operation',
      severity: 'warning',
      element: box(o.id),
      message: `${called(o)} is not abstract, yet has the abstract operation '${op.name}': UML gives abstract operations to abstract classes only`,
    }))
  })
}

/** 4. An attribute of an interface that is neither static nor read-only: an interface has no instance to keep it. */
function interfaceAttribute(ws: Workspace): RuleHint[] {
  return umlOf(ws).objects.flatMap((o): RuleHint[] => {
    if (o.uml.metaclass !== 'Interface') return []
    return (o.uml.attributes ?? []).filter((a) => !a.isStatic && !a.isReadOnly).map((a) => ({
      rule: 'uml.interface-attribute',
      severity: 'warning',
      element: box(o.id),
      message: `${called(o)} has the attribute '${a.name}', neither static nor read-only: an interface keeps no state of its own, only constants`,
    }))
  })
}

/** What tells an operation from another of its name: its parameters' directions and types (UML 2.5.1, BehavioralFeature `isDistinguishableFrom`). */
const signature = (op: UmlOperation) => JSON.stringify([op.name, (op.parameters ?? []).map((p) => [p.direction ?? 'in', p.type ?? ''])])

/** The names said more than once in a list, with how often, in the order they first come. */
function repeated(keys: readonly string[]): [string, number][] {
  const counts = new Map<string, number>()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  return [...counts].filter(([, count]) => count > 1)
}

/**
 * 5. Two features of one classifier that cannot be told apart (UML 2.5.1, Namespace
 * `members_distinguishable`): two attributes of one name, or two operations of one name and the
 * same parameters. An overload (other parameters) is no hint, nor an attribute and an operation of
 * one name, which UML tells apart by what they are. One hint per name.
 */
function duplicateFeature(ws: Workspace): RuleHint[] {
  return umlOf(ws).objects.flatMap((o): RuleHint[] => {
    const attributes = repeated((o.uml.attributes ?? []).map((a) => a.name)).map(([name, count]): RuleHint => ({
      rule: 'uml.duplicate-feature',
      severity: 'warning',
      element: box(o.id),
      message: `${called(o)} has ${count} attributes named '${name}': UML tells the attributes of a classifier apart by their names`,
    }))
    const operations = repeated((o.uml.operations ?? []).map(signature)).map(([key, count]): RuleHint => ({
      rule: 'uml.duplicate-feature',
      severity: 'warning',
      element: box(o.id),
      message: `${called(o)} has ${count} operations '${(JSON.parse(key) as [string])[0]}' with the same parameters: UML tells the operations of a classifier apart by their names and parameters`,
    }))
    return [...attributes, ...operations]
  })
}

/**
 * 6. A composite end with an upper bound above 1 (UML 2.5.1, Property `multiplicity_of_composite`):
 * a part belongs to one whole at a time. The diamond and the whole's multiplicity are on the same end.
 */
function compositeMultiplicity(ws: Workspace): RuleHint[] {
  return umlOf(ws).lines.flatMap(({ line: l, from, to }) =>
    ([[l.uml.source, from], [l.uml.target, to]] as [UmlEnd | undefined, UmlObject][]).flatMap(([end, whole]): RuleHint[] => {
      if (end?.aggregation !== 'composite' || end.multiplicity === undefined) return []
      const upper = parseMultiplicity(end.multiplicity)?.upper
      if (upper === undefined || (upper !== '*' && upper <= 1)) return []
      return [{
        rule: 'uml.composite-multiplicity',
        severity: 'warning',
        element: line(l.id),
        message: `The composite end at '${whole.name}' of ${lineCalled(l, from, to)} has the multiplicity '${end.multiplicity}': a part belongs to one whole at a time, so UML wants at most 1 there`,
      }]
    }),
  )
}

/**
 * 7. A use case outside its subject (UML 2.5.1, UseCase `subject`; UML 3/15): the subject is the
 * box a use case stands in. One that stands in no box has none; one drawn on a use case diagram of
 * another box stands outside the subject it belongs to, which is said on that view.
 */
function useCaseSubject(ws: Workspace): RuleHint[] {
  const byId = new Map(ws.model.objects.map((o) => [o.id, o]))
  return umlOf(ws).objects.flatMap((o): RuleHint[] => {
    if (o.uml.metaclass !== 'UseCase') return []
    if (o.parent === undefined) {
      return [{
        rule: 'uml.use-case-subject',
        severity: 'info',
        element: box(o.id),
        message: `${called(o)} stands in no box: UML draws a use case inside its subject, the system it is a goal of`,
      }]
    }
    const subject = byId.get(o.parent)?.name ?? o.parent
    return ws.views
      .filter((view) => view.notation === 'umlUseCase' && view.scope !== o.parent && Object.hasOwn(view.positions, o.id))
      .map((view): RuleHint => ({
        rule: 'uml.use-case-subject',
        severity: 'warning',
        element: box(o.id),
        view: view.id,
        message: `${called(o)} stands on '${viewTitle(ws, view.id)}' outside its subject '${subject}': UML draws a use case inside the subject it is a goal of`,
      }))
  })
}

/**
 * 8. An actor with no association with a use case (UML 2.5.1, Actor `associations`; UML 3/15): an
 * actor takes part in the use cases of its subject through associations, its own or those of the
 * actor it specializes. A person with no UML data is C4's, and none of this rule's.
 */
function actorAssociation(ws: Workspace): RuleHint[] {
  const { objects, lines } = umlOf(ws)
  const taking = new Set<string>()
  for (const { line: l, from, to } of lines) {
    if (l.uml.metaclass !== 'Association') continue
    if (from.uml.metaclass === 'UseCase') taking.add(to.id)
    if (to.uml.metaclass === 'UseCase') taking.add(from.id)
  }
  const general = generalsOf(lines)
  /** Whether an actor or one it specializes, however far up, has an association with a use case. */
  const takesPart = (id: string, seen = new Set<string>()): boolean =>
    taking.has(id) || (!seen.has(id) && (general.get(id) ?? []).some((up) => takesPart(up, seen.add(id))))
  return objects.flatMap((o): RuleHint[] =>
    o.uml.metaclass !== 'Actor' || takesPart(o.id)
      ? []
      : [{
          rule: 'uml.actor-association',
          severity: 'info',
          element: box(o.id),
          message: `${called(o)} has no association with a use case: UML's actor takes part in the use cases of its subject through associations`,
        }],
  )
}

/** Whether a box may be at the other end of an actor's association: a use case, a class or a kind of one (a component, a node). */
const actorPartner = (metaclass: string) => metaclass === 'UseCase' || specializes(metaclass, 'Class')

/**
 * 9. An association of an actor with what is no use case, component or class (UML 2.5.1, 18:
 * Actor `associations`, "An Actor can only have Associations to UseCases, Components, and
 * Classes"): another actor, an interface. Said on the association, once.
 */
function actorAssociationEnd(ws: Workspace): RuleHint[] {
  return umlOf(ws).lines.flatMap(({ line: l, from, to }): RuleHint[] => {
    if (l.uml.metaclass !== 'Association') return []
    const actorTo = (actor: UmlObject, other: UmlObject) => actor.uml.metaclass === 'Actor' && !actorPartner(other.uml.metaclass)
    if (!actorTo(from, to) && !actorTo(to, from)) return []
    return [{
      rule: 'uml.actor-association-end',
      severity: 'warning',
      element: line(l.id),
      message: `${lineCalled(l, from, to)} joins ${called(from)} to ${called(to)}: UML associates an actor with use cases, components and classes only`,
    }]
  })
}

/**
 * 10. An association between two use cases of one subject (UML 2.5.1, 18: UseCase
 * `no_association_to_use_case`, "Two UseCases specifying the same subject cannot be associated
 * with each other"): an include or an extend joins them. The subject is the box both stand in.
 */
function useCaseAssociation(ws: Workspace): RuleHint[] {
  const byId = new Map(ws.model.objects.map((o) => [o.id, o]))
  return umlOf(ws).lines.flatMap(({ line: l, from, to }): RuleHint[] => {
    if (l.uml.metaclass !== 'Association' || from.uml.metaclass !== 'UseCase' || to.uml.metaclass !== 'UseCase') return []
    if (from.parent === undefined || from.parent !== to.parent) return []
    return [{
      rule: 'uml.use-case-association',
      severity: 'warning',
      element: line(l.id),
      message: `${lineCalled(l, from, to)} joins two use cases of the subject '${byId.get(from.parent)?.name ?? from.parent}': UML associates no use cases of one subject; an include or an extend joins them`,
    }]
  })
}

/**
 * 11. An include or an extend that does not join two use cases (UML 2.5.1, 18: an
 * include's `addition` and `includingCase`, an extend's `extendedCase` and `extension` are use
 * cases). The ends that are none are named.
 */
function includeExtend(ws: Workspace): RuleHint[] {
  return umlOf(ws).lines.flatMap(({ line: l, from, to }): RuleHint[] => {
    if (l.uml.metaclass !== 'Include' && l.uml.metaclass !== 'Extend') return []
    const stray = [from, to].filter((end) => end.uml.metaclass !== 'UseCase')
    if (stray.length === 0) return []
    const which = stray.length === 1 ? 'which is no use case' : 'which are no use cases'
    return [{
      rule: 'uml.include-extend',
      severity: 'warning',
      element: line(l.id),
      message: `${lineCalled(l, from, to)} joins ${listed(stray.map(called))}, ${which}: UML's ${l.uml.metaclass.toLowerCase()} joins two use cases`,
    }]
  })
}

/** UML's rule set: on while a box of the workspace carries UML data. */
export const UML_RULES: RuleSet = {
  id: 'uml',
  name: 'UML',
  owns: (object) => object.uml !== undefined,
  rules: [
    generalizationCycle,
    multiplicity,
    abstractOperation,
    interfaceAttribute,
    duplicateFeature,
    compositeMultiplicity,
    useCaseSubject,
    actorAssociation,
    actorAssociationEnd,
    useCaseAssociation,
    includeExtend,
    ...STRUCTURE_RULES,
    ...INSTANCE_RULES,
    ...OVERVIEW_RULES,
    ...PROFILE_RULES,
  ],
}
