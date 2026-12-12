import type { RuleHint } from '../diagram/hints'
import type { ModelObject, Workspace } from '../diagram/workspace'
import { isInterconnectionLine, lineWords } from './interconnection'
import { isSysmlUsage } from './model'
import { along, ancestry, called, isSysml, line, nameResolver, ownersOf, segmentsOf, sysmlOf } from './hintParts'
import type { SysmlLink, SysmlObject } from './hintParts'

// The interconnection view's rule (SysML 4/10, the hint SysML 9/10 left for it): a connection, an
// interface, a binding or a flow connects features of its context. Its context is the box nearest
// above both of its ends (or the top), and each end is reached from there through usages alone:
// `powertrain.engine.fuelIn`. An end that is a definition or a package, or that stands in one below
// the context (a port of the part def `Engine`, connected from outside it), is no feature of the
// context: SysML's pilot implementation calls it "not an accessible feature". Said, never refused.

const sayOf = (object: ModelObject) => (isSysml(object) ? called(object) : `'${object.name}'`)

/** A line of the interconnection view as the hint names it: `Flow 'fuelOut' to 'fuelIn'`. */
const lineCalled = ({ line: l, from, to }: SysmlLink) => {
  const words = isInterconnectionLine(l.sysml.metaclass) ? lineWords(l.sysml.metaclass) : l.sysml.metaclass
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} '${from.name}' to '${to.name}'`
}

/** `sysml.connection-end`: an end of a connection or a flow that is no feature of its context. */
export function connectionEnd(ws: Workspace): RuleHint[] {
  const { links } = sysmlOf(ws)
  const owners = ownersOf(ws, links)
  /** A box and its owners, going out. */
  const outward = (object: ModelObject): ModelObject[] => {
    const list = [object]
    for (let at = owners.get(object.id); at !== undefined && !list.includes(at); at = owners.get(at.id)) list.push(at)
    return list
  }
  return links.flatMap((link): RuleHint[] => {
    if (!isInterconnectionLine(link.line.sysml.metaclass)) return []
    const [fromUp, toUp] = [outward(link.from).slice(1), new Set(outward(link.to).slice(1))]
    const context = fromUp.find((owner) => toUp.has(owner))
    const ends: ['starts' | 'ends', SysmlObject][] = [['starts', link.from], ['ends', link.to]]
    return ends.flatMap(([verb, end]): RuleHint[] => {
      // From the end up to the context, not counting the context: each a usage.
      const way = outward(end)
      const below = context === undefined ? way : way.slice(0, way.indexOf(context))
      const stray = below.find((object) => !isSysmlUsage(object.sysml?.metaclass))
      if (stray === undefined) return []
      const why = stray === end ? `${sayOf(end)} is no usage` : `it stands in ${sayOf(stray)}, which is no usage`
      return [{
        rule: 'sysml.connection-end',
        severity: 'warning',
        element: line(link.line.id),
        message: `${lineCalled(link)} ${verb} at ${called(end)}, which is no feature of its context: ${why}; SysML connects the features of one context, reached through usages`,
      }]
    })
  })
}

/** The lines along which a box has the features of another: its type's, its supertypes'. */
const HAVING = ['Specialization', 'Subsetting', 'Redefinition', 'FeatureTyping'] as const

/**
 * `sysml.connection-chain`: an end of a connection or a flow written as a chain (`car.engine.fuelIn`)
 * whose step after the box the line is drawn to names a box that no longer stands in what the step
 * before is (its type, a supertype, or the type of a feature on the way, at most three deep, as the
 * export goes on through them), but stands elsewhere: it moved. The SysML v2 text then cuts the end
 * to the steps before it (exportNames.ts), or, where the box stands in a package or at the top,
 * starts it anew at the box. A step the workspace cannot follow (a type of the standard library, a
 * name no box has, which a rename leaves until the text follows it) is not judged.
 */
export function connectionChain(ws: Workspace): RuleHint[] {
  const { objects, links } = sysmlOf(ws)
  const owners = ownersOf(ws, links)
  const resolve = nameResolver(ws, objects, links)
  const up = along(links, HAVING)
  const byId = new Map(ws.model.objects.map((object) => [object.id, object]))
  const inside = new Map<string, ModelObject[]>()
  for (const object of ws.model.objects) {
    const owner = owners.get(object.id)
    if (owner !== undefined) inside.set(owner.id, [...(inside.get(owner.id) ?? []), object])
  }
  const isCalled = (object: ModelObject, name: string) => object.name === name || object.sysml?.shortName === name
  /** What a box's features stand in: itself, its type's box and what those specialize; undefined where its type is no box of the workspace. */
  const holders = (box: ModelObject): ModelObject[] | undefined => {
    const start = [box.id]
    const type = box.sysml?.type
    if (type !== undefined) {
      const found = resolve(type.replace(/^~/, ''))
      if (!('boxes' in found)) return undefined
      start.push(...found.boxes.map((one) => one.id))
    }
    const ids = new Set(start.flatMap((id) => [...ancestry(up, id)]))
    return [...ids].flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))
  }
  const childNamed = (hold: readonly ModelObject[], name: string) => hold.flatMap((one) => inside.get(one.id) ?? []).find((one) => isCalled(one, name))
  /** Whether a box of that name is found through the features of these, at most three deep. */
  const reached = (hold: readonly ModelObject[], name: string): boolean => {
    let level = [...hold]
    const seen = new Set(level)
    for (let depth = 0; depth < 3 && level.length > 0; depth++) {
      const next: ModelObject[] = []
      for (const feature of level.flatMap((one) => inside.get(one.id) ?? []).filter((one) => isSysmlUsage(one.sysml?.metaclass))) {
        const around = holders(feature) ?? [feature]
        if (childNamed(around, name) !== undefined) return true
        for (const one of around) if (!seen.has(one)) (seen.add(one), next.push(one))
      }
      level = next
    }
    return false
  }
  return links.flatMap((link): RuleHint[] => {
    const sysml = link.line.sysml as { metaclass: string; sourceChain?: string; targetChain?: string }
    if (!isInterconnectionLine(sysml.metaclass)) return []
    const ends: [string | undefined, ModelObject][] = [[sysml.sourceChain, link.from], [sysml.targetChain, link.to]]
    return ends.flatMap(([chain, end]): RuleHint[] => {
      if (chain === undefined) return []
      const steps = chain.split('.').map((step) => segmentsOf(step).at(-1) ?? '')
      const at = steps.map((step, index) => (isCalled(end, step) ? index : -1)).reduce((a, b) => Math.max(a, b), -1)
      if (at < 0) return []
      let current: ModelObject = end
      for (let i = at + 1; i < steps.length; i++) {
        const name = steps[i]!
        const hold = holders(current)
        if (hold === undefined) return []
        const next = childNamed(hold, name)
        if (next !== undefined) {
          current = next
          continue
        }
        // A row of a compartment, or a box of no name the workspace has: nothing to judge.
        if (hold.some((one) => [...(one.sysml?.attributes ?? []), ...(one.sysml?.ports ?? [])].some((row) => row.name === name))) return []
        const moved = objects.find((one) => isCalled(one, name))
        if (moved === undefined || reached(hold, name)) return []
        const owner = owners.get(moved.id)
        const kept = chain.split('.').slice(0, i).join('.')
        const free = owner === undefined || owner.sysml?.metaclass === 'Package'
        return [{
          rule: 'sysml.connection-chain',
          severity: 'warning',
          element: line(link.line.id),
          message: `${lineCalled(link)} ${end === link.from ? 'starts' : 'ends'} at ${chain}, but ${called(moved)} no longer stands in what ${sayOf(current)} is: it moved ${owner === undefined ? 'to the top' : `to ${sayOf(owner)}`}. SysML v2 text ${free ? `starts the end anew at ${called(moved)}` : `cuts the end to ${kept}`}`,
        }]
      }
      return []
    })
  })
}
