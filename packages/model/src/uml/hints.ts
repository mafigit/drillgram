import type { HintElement, RuleHint, RuleSet } from '../diagram/hints'
import type { Connection, ModelObject, Workspace } from '../diagram/workspace'
import type { UmlEnd, UmlOperation } from './model'
import { parseMultiplicity } from './multiplicity'

// UML's rules as hints (UML 2/15, on the engine of #24): the well-formedness rules of UML 2.5.1
// that a class diagram breaks most, said and never refused (docs/agents/uml.md: "Nothing is
// refused for UML's rules"). They look at the boxes that carry `uml` data only, and at the
// connections between two of them that carry it too.

/** A metaclass as the palette names it, its words apart: `Data Type`, `Use Case`, `Call Behavior Action`. */
const metaclassName = (metaclass: string) => metaclass.replace(/([a-z])([A-Z])/g, '$1 $2')

type UmlObject = ModelObject & { uml: NonNullable<ModelObject['uml']> }
type UmlLine = Connection & { uml: NonNullable<Connection['uml']> }

const isUml = (object: ModelObject | undefined): object is UmlObject => object?.uml !== undefined
const called = (object: UmlObject) => `${metaclassName(object.uml.metaclass)} '${object.name}'`
const box = (id: string): HintElement => ({ kind: 'object', id })
const line = (id: string): HintElement => ({ kind: 'connection', id })
/** `'A'`, `'A' and 'B'`, `'A', 'B' and 'C'`. */
const names = (list: readonly string[]) => {
  const quoted = list.map((name) => `'${name}'`)
  return quoted.length < 2 ? (quoted[0] ?? '') : `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}`
}

/** The boxes with UML data, and the UML connections between two of them, with their ends. */
function umlOf(ws: Workspace): { objects: UmlObject[]; lines: { line: UmlLine; from: UmlObject; to: UmlObject }[] } {
  const objects = ws.model.objects.filter(isUml)
  const byId = new Map(objects.map((o) => [o.id, o]))
  const lines = ws.model.connections.flatMap((c) => {
    const [from, to] = [byId.get(c.from), byId.get(c.to)]
    return c.uml !== undefined && from && to ? [{ line: c as UmlLine, from, to }] : []
  })
  return { objects, lines }
}

/** A connection as the hints name it: `Association 'Order' to 'Line'`. */
const lineCalled = (l: UmlLine, from: UmlObject, to: UmlObject) => `${l.uml.metaclass} '${from.name}' to '${to.name}'`

/**
 * 1. A cycle of generalizations (UML 2.5.1, Classifier `no_cycles_in_generalization`): no
 * classifier is its own ancestor. Said on every classifier in a cycle, with the shortest way round.
 */
function generalizationCycle(ws: Workspace): RuleHint[] {
  const { objects, lines } = umlOf(ws)
  const general = new Map<string, string[]>()
  for (const { line: l } of lines) if (l.uml.metaclass === 'Generalization') general.set(l.from, [...(general.get(l.from) ?? []), l.to])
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

/** UML's rule set: on while a box of the workspace carries UML data. */
export const UML_RULES: RuleSet = {
  id: 'uml',
  name: 'UML',
  owns: (object) => object.uml !== undefined,
  rules: [generalizationCycle, multiplicity, abstractOperation, interfaceAttribute, duplicateFeature, compositeMultiplicity],
}
