import type { HintElement } from '../diagram/hints'
import type { Connection, ModelObject, Workspace } from '../diagram/workspace'

// What UML's hints (hints.ts and the rules of each slice beside it) say alike: how a box and a
// line are named, and which boxes and lines are UML's.

/** A box with UML data, a connection with UML data. */
export type UmlObject = ModelObject & { uml: NonNullable<ModelObject['uml']> }
export type UmlLine = Connection & { uml: NonNullable<Connection['uml']> }

/** What the palette calls a metaclass that it names otherwise than UML does. */
const PALETTE_NAME: Readonly<Record<string, string>> = { InstanceSpecification: 'Object', Property: 'Part', Interaction: 'Inline Interaction' }

/** A metaclass as the palette names it, its words apart: `Data Type`, `Use Case`, `Call Behavior Action`, `Object`. */
export const metaclassName = (metaclass: string) => PALETTE_NAME[metaclass] ?? metaclass.replace(/([a-z])([A-Z])/g, '$1 $2')

export const isUml = (object: ModelObject | undefined): object is UmlObject => object?.uml !== undefined
export const called = (object: UmlObject) => `${metaclassName(object.uml.metaclass)} '${object.name}'`
export const box = (id: string): HintElement => ({ kind: 'object', id })
export const line = (id: string): HintElement => ({ kind: 'connection', id })

/** `'A'`, `'A' and 'B'`, `'A', 'B' and 'C'`. */
export const names = (list: readonly string[]) => listed(list.map((name) => `'${name}'`))

/** `A`, `A and B`, `A, B and C`. */
export const listed = (list: readonly string[]) => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)

/** The boxes with UML data, and the UML connections between two of them, with their ends. */
export function umlOf(ws: Workspace): { objects: UmlObject[]; lines: { line: UmlLine; from: UmlObject; to: UmlObject }[] } {
  const objects = ws.model.objects.filter(isUml)
  const byId = new Map(objects.map((o) => [o.id, o]))
  const lines = ws.model.connections.flatMap((c) => {
    const [from, to] = [byId.get(c.from), byId.get(c.to)]
    return c.uml !== undefined && from && to ? [{ line: c as UmlLine, from, to }] : []
  })
  return { objects, lines }
}

/** A connection as the hints name it: `Association 'Order' to 'Line'`. */
export const lineCalled = (l: UmlLine, from: UmlObject, to: UmlObject) => `${l.uml.metaclass} '${from.name}' to '${to.name}'`

/** The general boxes of each box along its UML generalizations. */
export function generalsOf(lines: ReturnType<typeof umlOf>['lines']): Map<string, string[]> {
  const general = new Map<string, string[]>()
  for (const { line: l } of lines) if (l.uml.metaclass === 'Generalization') general.set(l.from, [...(general.get(l.from) ?? []), l.to])
  return general
}

/** A box and every box it specializes, however far up, each once (a cycle is a hint, not a loop). */
export function ancestry(general: ReadonlyMap<string, readonly string[]>, id: string): Set<string> {
  const seen = new Set<string>()
  for (let level = [id]; level.length > 0; ) {
    const next: string[] = []
    for (const at of level) {
      if (seen.has(at)) continue
      seen.add(at)
      next.push(...(general.get(at) ?? []))
    }
    level = next
  }
  return seen
}
