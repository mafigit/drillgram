import type { RuleHint } from '../diagram/hints'
import type { ModelObject, Workspace } from '../diagram/workspace'
import { isInterconnectionLine, lineWords } from './interconnection'
import { isSysmlUsage } from './model'
import { called, isSysml, line, ownersOf, sysmlOf } from './hintParts'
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
