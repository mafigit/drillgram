import type { HintRule, RuleHint, RuleSet } from '../diagram/hints'
import type { Workspace } from '../diagram/workspace'
import { isSysmlUsage } from './model'
import type { SysmlConnectionMetaclass, SysmlMetaclass } from './model'
import { along, ancestry, box, called, featureCalled, libraryImportsOf, line, lineCalled, names, nameResolver, ownersOf, segmentsOf, sysmlOf } from './hintParts'
import type { SysmlLink, SysmlObject } from './hintParts'
import { connectionChain, connectionEnd, flowItem } from './interconnectionHints'
import { asWritten } from './inherited'
import { REQUIREMENT_RULES } from './requirementHints'
import { CASE_RULES } from './caseHints'
import { BEHAVIOUR_RULES } from './behaviourHints'
import { VIEW_RULES } from './viewHints'

// SysML v2's rules as hints (SysML 9/10, on the engine of #24): what a model breaks, said and never
// refused (docs/agents/sysml.md: "Nothing is refused for SysML's rules"). They look at the boxes
// that carry `sysml` data only, and at the connections between two of them that carry it too.
// Based on OMG SysML 2.0; our own code. A later slice adds its rules in a file of its own beside
// this one, naming boxes and lines with `hintParts.ts`, and lists them in `SYSML_RULES.rules`; a
// relationship whose ends must be of a kind (a satisfy, a verify) is one call of `sysmlEndRule`.

/** Something written in SysML data that names a definition: a usage's type, a feature's. */
interface Typed {
  /** Who says it, as the hints name it: `Part 'engine'`, `Attribute 'mass' of Part def 'Vehicle'`. */
  who: string
  /** What it is: a box's metaclass, or a feature of a compartment. */
  what: SysmlMetaclass | 'attribute' | 'port'
  type: string
  owner: SysmlObject
}

/** Every type written on the SysML boxes: a usage's own, then its attributes', then its ports'. */
function typesWritten(objects: readonly SysmlObject[]): Typed[] {
  return objects.flatMap((o) => [
    ...(o.sysml.type !== undefined ? [{ who: called(o), what: o.sysml.metaclass, type: o.sysml.type, owner: o }] : []),
    ...(o.sysml.attributes ?? []).flatMap((a) => (a.type !== undefined ? [{ who: featureCalled('attribute', a, o), what: 'attribute' as const, type: a.type, owner: o }] : [])),
    ...(o.sysml.ports ?? []).flatMap((p) => (p.type !== undefined ? [{ who: featureCalled('port', p, o), what: 'port' as const, type: p.type, owner: o }] : [])),
  ])
}

/**
 * 1. A name that resolves to nothing in the workspace (a usage's type, a feature's): "not found";
 * a name of the standard library (a package of it, a scalar value type, or a plain name an owner
 * imports from it) gets a quiet word that it is not checked, since the library is not in the workspace.
 */
function unresolvedName(ws: Workspace): RuleHint[] {
  const { objects, links } = sysmlOf(ws)
  const resolve = nameResolver(ws, objects, links)
  const imported = libraryImportsOf(ws, links)
  return typesWritten(objects).flatMap(({ who, type, owner }): RuleHint[] => {
    const resolved = resolve(type)
    // A plain name the workspace does not have may be one an owner imports from the library.
    const libraries = 'library' in resolved ? [resolved.library] : 'missing' in resolved && segmentsOf(type).length === 1 ? imported(owner, type) : []
    if (libraries.length > 0) {
      return [{ rule: 'sysml.library-name', severity: 'info', element: box(owner.id), message: `${who} is typed by '${type}', from the standard library (${libraries.join(' or ')}), not checked` }]
    }
    if ('missing' in resolved) {
      return [{ rule: 'sysml.name-not-found', severity: 'warning', element: box(owner.id), message: `${who} is typed by '${type}', which is not found: nothing in the workspace has that name` }]
    }
    return []
  })
}

/** What each usage (or feature) is typed by in SysML, and how a hint says it. */
const TYPED_BY: Readonly<Partial<Record<Typed['what'], { by: readonly SysmlMetaclass[]; says: string }>>> = {
  PartUsage: { by: ['PartDefinition'], says: 'a part by a part definition' },
  // A part is an item: an item is typed by an item def or a part def.
  ItemUsage: { by: ['ItemDefinition', 'PartDefinition'], says: 'an item by an item or part definition' },
  PortUsage: { by: ['PortDefinition'], says: 'a port by a port definition' },
  port: { by: ['PortDefinition'], says: 'a port by a port definition' },
  AttributeUsage: { by: ['AttributeDefinition'], says: 'an attribute by an attribute definition' },
  attribute: { by: ['AttributeDefinition'], says: 'an attribute by an attribute definition' },
}

/** What is wrong with typing a usage of this kind by that box; nothing when it fits. */
function typingProblem(who: string, what: Typed['what'], type: SysmlObject): string | undefined {
  const wanted = TYPED_BY[what]
  if (wanted === undefined || wanted.by.includes(type.sysml.metaclass)) return undefined
  if (isSysmlUsage(type.sysml.metaclass)) return `${who} is typed by ${called(type)}, a usage: SysML types a usage by a definition`
  return `${who} is typed by ${called(type)}: SysML types ${wanted.says}`
}

/**
 * 2. A usage typed by a usage, or by a definition of the wrong kind (a part typed by a port def),
 * by name or by a line of feature typing. A name two boxes have is taken as the one that fits.
 */
function typingKind(ws: Workspace): RuleHint[] {
  const { objects, links } = sysmlOf(ws)
  const resolve = nameResolver(ws, objects, links)
  const byName = typesWritten(objects).flatMap(({ who, what, type, owner }): RuleHint[] => {
    const resolved = resolve(type)
    if (!('boxes' in resolved)) return []
    const problems = resolved.boxes.map((target) => typingProblem(who, what, target))
    const problem = problems.includes(undefined) ? undefined : problems[0]
    return problem === undefined ? [] : [{ rule: 'sysml.typing-kind', severity: 'warning', element: box(owner.id), message: problem }]
  })
  const byLine = links.flatMap(({ line: l, from, to }): RuleHint[] => {
    const problem = l.sysml.metaclass === 'FeatureTyping' ? typingProblem(called(from), from.sysml.metaclass, to) : undefined
    return problem === undefined ? [] : [{ rule: 'sysml.typing-kind', severity: 'warning', element: line(l.id), message: problem }]
  })
  return [...byName, ...byLine]
}

/** A multiplicity as SysML writes its literal bounds: `4`, `*`, `0..1`, `1..*`. */
const MULTIPLICITY = /^(?:(\d+)\.\.)?(\d+|\*)$/

/**
 * What is wrong with a multiplicity as written, and why; nothing when it makes sense. A bound that
 * is a name or an expression (`[n]`, `0..wheelCount`) is SysML too, and not checked.
 */
export function sysmlMultiplicityProblem(text: string): string | undefined {
  if (/[A-Za-z_(]/.test(text)) return undefined
  const parsed = MULTIPLICITY.exec(text.replace(/\s+/g, ''))
  if (!parsed) return 'which SysML cannot read: it writes one as 4, *, 0..1 or 1..*'
  const [, lower, upper] = parsed
  if (lower !== undefined && upper !== '*' && Number(upper) < Number(lower)) return 'which makes no sense: SysML wants a lower bound no greater than the upper one'
  return undefined
}

/** 3. A multiplicity that does not parse, or makes no sense (`5..2`), on a usage or a feature of a compartment. */
function multiplicity(ws: Workspace): RuleHint[] {
  const hint = (owner: SysmlObject, who: string, text: string | undefined): RuleHint[] => {
    const problem = text === undefined ? undefined : sysmlMultiplicityProblem(text)
    return problem === undefined ? [] : [{ rule: 'sysml.multiplicity', severity: 'warning', element: box(owner.id), message: `${who} has the multiplicity '${text}', ${problem}` }]
  }
  return sysmlOf(ws).objects.flatMap((o) => [
    ...hint(o, called(o), o.sysml.multiplicity),
    ...(o.sysml.attributes ?? []).flatMap((a) => hint(o, featureCalled('attribute', a, o), a.multiplicity)),
    ...(o.sysml.ports ?? []).flatMap((p) => hint(o, featureCalled('port', p, o), p.multiplicity)),
  ])
}

/** The relationships along which a box gets the features of another: it specializes it, subsets or redefines it, or is typed by it. */
const INHERITING: readonly SysmlConnectionMetaclass[] = ['Specialization', 'Subsetting', 'Redefinition', 'FeatureTyping']

/**
 * 4. A redefinition (`:>>`) of a feature the owner does not inherit: the redefined usage's owner
 * must be a definition (or usage) the redefining usage's owner specializes or is typed by, however
 * far up. Said on the redefinition.
 */
function redefinition(ws: Workspace): RuleHint[] {
  const { objects, links } = sysmlOf(ws)
  const owners = ownersOf(ws, links)
  const resolve = nameResolver(ws, objects, links)
  const up = along(links, INHERITING)
  // A usage typed by name inherits from its type as from a line of feature typing.
  for (const o of objects) {
    const resolved = o.sysml.type === undefined ? undefined : resolve(o.sysml.type)
    if (resolved && 'boxes' in resolved) up.set(o.id, [...(up.get(o.id) ?? []), ...resolved.boxes.map((b) => b.id)])
  }
  const ofOwner = (id: string) => {
    const owner = owners.get(id)
    return owner === undefined ? '' : ` of ${owner.sysml ? called(owner as SysmlObject) : `'${owner.name}'`}`
  }
  return links.flatMap(({ line: l, from, to }): RuleHint[] => {
    if (l.sysml.metaclass !== 'Redefinition' || !isSysmlUsage(from.sysml.metaclass) || !isSysmlUsage(to.sysml.metaclass)) return []
    const [owner, redefinedOwner] = [owners.get(from.id), owners.get(to.id)]
    const why = 'SysML redefines a feature of what the owner specializes'
    const said = `${called(from)}${ofOwner(from.id)} redefines ${called(to)}${ofOwner(to.id)}`
    if (owner === undefined) return [{ rule: 'sysml.redefinition', severity: 'warning', element: line(l.id), message: `${said}, but has no owner to inherit it: ${why}` }]
    const inherited = ancestry(up, owner.id)
    inherited.delete(owner.id)
    if (redefinedOwner !== undefined && inherited.has(redefinedOwner.id)) return []
    const ownerCalled = owner.sysml ? called(owner as SysmlObject) : `'${owner.name}'`
    return [{ rule: 'sysml.redefinition', severity: 'warning', element: line(l.id), message: `${said}, which ${ownerCalled} does not inherit: ${why}` }]
  })
}

/** The relationships that make one element a specialization of another in SysML: `:>` and `:>>`. */
const SPECIALIZING: readonly SysmlConnectionMetaclass[] = ['Specialization', 'Subsetting', 'Redefinition']

/**
 * 5. A cycle of specializations (subsettings and redefinitions among them): nothing specializes
 * itself. Said on every element in a cycle, with the shortest way round.
 */
function specializationCycle(ws: Workspace): RuleHint[] {
  const { objects, links } = sysmlOf(ws)
  const general = along(links, SPECIALIZING)
  const byId = new Map(objects.map((o) => [o.id, o]))
  return objects.flatMap((start): RuleHint[] => {
    // Breadth first along the specializations, back to where it started: the shortest way round.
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
      rule: 'sysml.specialization-cycle',
      severity: 'warning',
      element: box(start.id),
      message: `${called(start)} specializes itself${through}: SysML allows no cycle of specializations`,
    }]
  })
}

/** A relationship whose ends must be of a kind, for `sysmlEndRule`. */
export interface SysmlEndRule {
  /** The rule's id, unique among all rule sets: `sysml.satisfy-end`. */
  rule: string
  /** The metaclasses of the relationships it looks at. */
  metaclasses: readonly string[]
  /** Which end must be of the kind: where the line starts, where it ends, or both. */
  end: 'from' | 'to' | 'both'
  /** Whether a box at that end is of the kind. */
  accepts: (object: SysmlObject) => boolean
  /** The kind in words, after "which is no": `requirement`. */
  wanted: string
  /** Why, after the colon: `SysML's satisfy ends at a requirement`. */
  why: string
}

/**
 * The hook for a later slice whose relationship must end at boxes of a kind (SysML 5/10: a satisfy
 * or a verify ends at a requirement; a connection's ends): one rule, said on the line for each end
 * that is not, `Satisfy 'Car' to 'mass' ends at Part 'mass', which is no requirement: …`. The slice
 * lists the rule in `SYSML_RULES.rules`.
 */
export function sysmlEndRule(spec: SysmlEndRule): HintRule {
  return (ws) =>
    sysmlOf(ws).links.flatMap((link: SysmlLink): RuleHint[] => {
      if (!spec.metaclasses.includes(link.line.sysml.metaclass)) return []
      const ends: ['starts' | 'ends', SysmlObject][] = [
        ...(spec.end !== 'to' ? [['starts', link.from] as ['starts', SysmlObject]] : []),
        ...(spec.end !== 'from' ? [['ends', link.to] as ['ends', SysmlObject]] : []),
      ]
      return ends
        .filter(([, object]) => !spec.accepts(object))
        .map(([verb, object]) => ({
          rule: spec.rule,
          severity: 'warning',
          element: line(link.line.id),
          message: `${lineCalled(link)} ${verb} at ${called(object)}, which is no ${spec.wanted}: ${spec.why}`,
        }))
    })
}

/**
 * SysML's rule set: on while a box of the workspace carries SysML data. A later slice adds its
 * rules here: a connection's or a flow's ends (a feature of its context), a satisfy's or a verify's
 * (a requirement, SysML 5/10, with `sysmlEndRule`).
 */
export const SYSML_RULES: RuleSet = {
  id: 'sysml',
  name: 'SysML',
  owns: (object) => object.sysml !== undefined,
  // Each about the model as the text says it: without what parts inherit (J152), which the text
  // never says and which would be said twice.
  rules: [unresolvedName, typingKind, multiplicity, redefinition, specializationCycle, connectionEnd, connectionChain, flowItem, ...REQUIREMENT_RULES, ...CASE_RULES, ...BEHAVIOUR_RULES, ...VIEW_RULES].map(
    (rule): HintRule => (ws) => rule(asWritten(ws)),
  ),
}
