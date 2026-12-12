import type { HintElement } from '../diagram/hints'
import type { Connection, ModelObject, Workspace } from '../diagram/workspace'
import { libraryPackageOf } from './library'
import { SYSML_KEYWORD } from './model'
import type { SysmlConnectionMetaclass, SysmlFeature } from './model'

// What SysML's hints (hints.ts, and the rules of each later slice beside it) say alike: how a box,
// a feature and a line are named, which boxes and lines are SysML's, who owns a box, what a name
// resolves to and what a box specializes. Nothing of UML's hint parts: SysML is a layer of its own.

/** A box with SysML data, a connection with SysML data. */
export type SysmlObject = ModelObject & { sysml: NonNullable<ModelObject['sysml']> }
export type SysmlLine = Connection & { sysml: NonNullable<Connection['sysml']> }
/** A SysML connection between two SysML boxes, with its ends. */
export interface SysmlLink {
  line: SysmlLine
  from: SysmlObject
  to: SysmlObject
}

export const isSysml = (object: ModelObject | undefined): object is SysmlObject => object?.sysml !== undefined
export const box = (id: string): HintElement => ({ kind: 'object', id })
export const line = (id: string): HintElement => ({ kind: 'connection', id })

/** A metaclass as the library "SysML" names it: `Part def`, `Port`, `Package`. */
export const sysmlMetaclassName = (metaclass: string) => {
  const keyword = (SYSML_KEYWORD as Readonly<Record<string, string>>)[metaclass] ?? metaclass.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return keyword.charAt(0).toUpperCase() + keyword.slice(1)
}

/** A box as the hints name it: `Part def 'Vehicle'`. */
export const called = (object: SysmlObject) => `${sysmlMetaclassName(object.sysml.metaclass)} '${object.name}'`

/** A feature of a compartment as the hints name it: `Attribute 'mass' of Part def 'Vehicle'`. */
export const featureCalled = (what: 'attribute' | 'port', feature: SysmlFeature, owner: SysmlObject) =>
  `${what === 'attribute' ? 'Attribute' : 'Port'} '${feature.name}' of ${called(owner)}`

/** A connection as the hints name it: `Redefinition 'motor' to 'engine'`. */
export const lineCalled = ({ line: l, from, to }: SysmlLink) => `${l.sysml.metaclass} '${from.name}' to '${to.name}'`

/** `'A'`, `'A' and 'B'`, `'A', 'B' and 'C'`. */
export const names = (list: readonly string[]) => listed(list.map((name) => `'${name}'`))

/** `A`, `A and B`, `A, B and C`. */
export const listed = (list: readonly string[]) => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)

/** The boxes with SysML data, and the SysML connections between two of them, with their ends. */
export function sysmlOf(ws: Workspace): { objects: SysmlObject[]; links: SysmlLink[] } {
  const objects = ws.model.objects.filter(isSysml)
  const byId = new Map(objects.map((o) => [o.id, o]))
  const links = ws.model.connections.flatMap((c) => {
    const [from, to] = [byId.get(c.from), byId.get(c.to)]
    return c.sysml !== undefined && from && to ? [{ line: c as SysmlLine, from, to }] : []
  })
  return { objects, links }
}

/** The links of these metaclasses, each from its specific end to its general one, as a map of ids. */
export function along(links: readonly SysmlLink[], metaclasses: readonly SysmlConnectionMetaclass[]): Map<string, string[]> {
  const up = new Map<string, string[]>()
  for (const { line: l } of links) if (metaclasses.includes(l.sysml.metaclass)) up.set(l.from, [...(up.get(l.from) ?? []), l.to])
  return up
}

/**
 * The owner of each box that has one: the box it stands in, or, where the owner is not drawn
 * around it, the box at the owner's end of its line of feature membership.
 */
export function ownersOf(ws: Workspace, links: readonly SysmlLink[]): Map<string, ModelObject> {
  const byId = new Map(ws.model.objects.map((o) => [o.id, o]))
  const owners = new Map<string, ModelObject>()
  for (const { line: l, from } of links) if (l.sysml.metaclass === 'FeatureMembership' && !owners.has(l.to)) owners.set(l.to, from)
  for (const object of ws.model.objects) {
    const parent = object.parent === undefined ? undefined : byId.get(object.parent)
    if (parent) owners.set(object.id, parent)
  }
  return owners
}

/** A name as written, cut at its `::` into segments, each without the quotes around it: `'Vehicles'::Engine`. */
export function segmentsOf(name: string): string[] {
  const segments: string[] = []
  for (const piece of name.match(/'(?:[^'\\]|\\.)*'|[^:']+|:(?!:)/g) ?? []) {
    if (piece === ':') continue
    segments.push(/^'.*'$/.test(piece) ? piece.slice(1, -1).replace(/\\(.)/g, '$1') : piece.trim())
  }
  return segments.filter((segment) => segment !== '')
}

/** What a name resolves to: boxes of the workspace, a package of the standard library, or nothing. */
export type Resolved = { boxes: SysmlObject[] } | { library: string } | { missing: true }

/**
 * Resolves the names written in SysML data (a usage's type, a feature's): by a SysML box's name or
 * short name, anywhere in the workspace (a box has no `import` to narrow it down); a qualified name
 * `A::B::C` by a box C whose owners, going out, are B and then A. A name no box has is of the
 * standard library when its first segment is a package of it (`libraryPackageOf`).
 */
export function nameResolver(ws: Workspace, objects: readonly SysmlObject[], links: readonly SysmlLink[]): (name: string) => Resolved {
  const owners = ownersOf(ws, links)
  const isCalled = (object: ModelObject, name: string) => object.name === name || object.sysml?.shortName === name
  const within = (object: ModelObject, path: readonly string[]): boolean => {
    let at: ModelObject | undefined = object
    for (let index = path.length - 1; index >= 0; index--) {
      at = owners.get(at!.id)
      if (at === undefined || !isCalled(at, path[index]!)) return false
    }
    return true
  }
  return (name) => {
    const segments = segmentsOf(name)
    const last = segments.at(-1)
    if (last === undefined) return { missing: true }
    const found = objects.filter((o) => isCalled(o, last) && within(o, segments.slice(0, -1)))
    if (found.length > 0) return { boxes: found }
    const library = libraryPackageOf(segments)
    return library === undefined ? { missing: true } : { library }
  }
}

/** A box and every box it specializes, however far up, each once (a cycle is a hint, not a loop). */
export function ancestry(up: ReadonlyMap<string, readonly string[]>, id: string): Set<string> {
  const seen = new Set<string>()
  for (let level = [id]; level.length > 0; ) {
    const next: string[] = []
    for (const at of level) {
      if (seen.has(at)) continue
      seen.add(at)
      next.push(...(up.get(at) ?? []))
    }
    level = next
  }
  return seen
}
