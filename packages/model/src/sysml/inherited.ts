import { ownOf } from '../own'
import { cardSize, effectiveNotation, removeConnections, removeObjects } from '../diagram/workspace'
import type { Connection, ModelObject, Size, View, Workspace } from '../diagram/workspace'
import type { WorkspaceEvent } from '../diagram/events'
import { samePart } from '../diagram/sameWorkspace'
import { segmentsOf } from './hintParts'
import { isPort } from '../uml/component'
import { INTERCONNECTION_CONNECTIONS, isInterconnectionJunction } from './interconnection'
import type { SysmlConnection, SysmlElement } from './model'
import { stepsOf } from './text/importInterconnection'

// What a part usage has because its definition has it (J152, SysML 4/10's gaps): `part sensing :
// Sensing` has the parts and ports `Sensing` says, and the connections between them, as boxes and
// lines of the model kept by the model. A text says a part's parts on its definition only; the
// interconnection view draws them in the part's card, and a connection whose chain reaches into a
// part's type (`sensing.controller.pwrIn`) ends on the port it names.
//
// Run after every change (`keptInheritedFeatures`, events.ts), before the parts are nested and the
// ports stuck on their boxes' borders:
// - each part usage typed by a part def of the model gets a copy of each part, port and junction
//   the def owns, with all of those inside it, the def's own name taking none it has itself; a copy
//   typed by a def gets that def's members in turn, as deep as the defs go, none twice in one line;
// - a copy is `${usage}__${member}`, marked `sysml.inherited` with the member's id: so a copy of a
//   copy has the id the copy's own inheritance gives it, and a line of the def lands on the copies
//   of its ends by their ids;
// - each interconnection line of the def between two of its members is copied the same way;
// - a line whose chain reaches further than its end goes to the deepest box the chain names, and
//   back up when that box goes;
// - copies and lines no def says any more go; one that is new, or whose owner is new on a view, is
//   put on the interconnection views its owner stands on (the nesting then puts it in its card).
// What is copied is the model's, not the text's: the export, the layout and the hints leave it out
// (`ownEnd`, `isInherited`).

/** What joins a usage's id and its member's into the id of the copy: ids are names (`ELEMENT_ID`). */
const JOIN = '__'

/** How deep copies of copies go: a def whose parts are typed by defs whose parts are … */
const DEPTH = 8

/** The metaclasses of a def's members a usage gets a copy of. */
const COPIED = new Set(['PartUsage', 'PortUsage'])
const copied = (sysml: SysmlElement | undefined) => sysml !== undefined && (COPIED.has(sysml.metaclass) || isInterconnectionJunction(sysml.metaclass))
const LINES: ReadonlySet<string> = new Set(INTERCONNECTION_CONNECTIONS)

/** Whether a box or a line is one a usage has from its definition, kept by the model and never written. */
export function isInherited(item: { sysml?: { inherited?: string } } | undefined): boolean {
  return item?.sysml?.inherited !== undefined
}

/** The box a line ends on as the text has it: the nearest box of its own up from an inherited one. */
export function ownEnd(ws: Workspace, id: string, objects: ReadonlyMap<string, ModelObject> = new Map(ws.model.objects.map((o) => [o.id, o]))): string {
  let at = objects.get(id)
  for (let steps = 0; at !== undefined && isInherited(at) && at.parent !== undefined && steps <= objects.size; steps++) at = objects.get(at.parent)
  return at?.id ?? id
}

const written = new WeakMap<Workspace, Workspace>()

/**
 * The workspace as its texts say it: without what parts inherit, each line that ends on an
 * inherited box from the box of its own it starts from (`ownEnd`). The same workspace when it
 * has nothing inherited.
 */
export function asWritten(ws: Workspace): Workspace {
  const known = written.get(ws)
  if (known !== undefined) return known
  let result = ws
  if (ws.model.objects.some(isInherited) || ws.model.connections.some(isInherited)) {
    const byId = new Map(ws.model.objects.map((o) => [o.id, o]))
    const connections = ws.model.connections.flatMap((c) => {
      if (isInherited(c)) return []
      const [from, to] = [ownEnd(ws, c.from, byId), ownEnd(ws, c.to, byId)]
      return [from === c.from && to === c.to ? c : { ...c, from, to }]
    })
    result = { ...ws, model: { objects: ws.model.objects.filter((o) => !isInherited(o)), connections } }
  }
  written.set(ws, result)
  return result
}

/** The workspace with what its part usages inherit from their definitions, kept in step. The same workspace when nothing changes. */
export function keptInheritedFeatures(before: Workspace, after: Workspace): Workspace {
  if (before === after) return after
  const all = after.model.objects
  if (!all.some((o) => isInherited(o) || (o.sysml?.metaclass === 'PartUsage' && o.sysml.type !== undefined))) return after
  // A change of the views alone (a card moved, put on a view) changes no copy: only where they stand.
  if (before.model === after.model || (before.model.objects === all && before.model.connections === after.model.connections)) return shownOn(before, after)
  const own = all.filter((o) => !isInherited(o))
  const byId = new Map(all.map((o) => [o.id, o]))
  const ownChildren = new Map<string, ModelObject[]>()
  for (const object of own) if (object.parent !== undefined) ownChildren.set(object.parent, [...(ownChildren.get(object.parent) ?? []), object])
  const definitions = own.filter((o) => o.sysml?.metaclass === 'PartDefinition')

  // The boxes, breadth first: a usage's copies, then what the copies typed by defs have.
  const wanted = new Map<string, ModelObject>()
  const ownOrWanted = (id: string) => wanted.get(id) ?? byId.get(id)
  const ownOnly = (id: string) => byId.get(id)
  /** The boxes a box stands in, the nearest first, by a lookup of boxes. */
  const ancestry = (id: string, get: (id: string) => ModelObject | undefined): ModelObject[] => {
    const up: ModelObject[] = []
    for (let at = get(get(id)?.parent ?? ''); at !== undefined && up.length <= all.length + wanted.size; at = get(at.parent ?? '')) up.push(at)
    return up
  }
  /** The part def a usage is typed by, as its type names it: the one nearest the usage where several have the name. */
  const definitionOf = (usage: ModelObject): ModelObject | undefined => {
    const type = usage.sysml?.type
    if (type === undefined) return undefined
    const segments = segmentsOf(type)
    const last = segments.at(-1)
    const named = definitions.filter((d) => (d.name === last || d.sysml?.shortName === last) && segments.slice(0, -1).every((segment, at, path) => ancestry(d.id, ownOnly).at(path.length - 1 - at)?.name === segment))
    if (named.length < 2) return named[0]
    const around = new Set(ancestry(usage.id, ownOrWanted).map((o) => o.id))
    const near = (d: ModelObject) => ancestry(d.id, ownOnly).findIndex((o) => around.has(o.id))
    return [...named].sort((a, b) => (near(a) < 0 ? Infinity : near(a)) - (near(b) < 0 ? Infinity : near(b)))[0]
  }
  /** Each usage that got copies, with the def it got them from. */
  const typed: { usage: ModelObject; definition: ModelObject }[] = []
  const todo: { usage: ModelObject; seen: ReadonlySet<string>; depth: number }[] = own
    .filter((o) => o.sysml?.metaclass === 'PartUsage' && o.sysml.type !== undefined)
    // A part in a def typed by that def, or one around it, would hold itself: the defs it stands in count as seen.
    .map((usage) => ({ usage, seen: new Set(ancestry(usage.id, ownOnly).filter((o) => o.sysml?.metaclass === 'PartDefinition').map((o) => o.id)), depth: 0 }))
  while (todo.length > 0) {
    const { usage, seen, depth } = todo.shift()!
    const definition = definitionOf(usage)
    if (definition === undefined || seen.has(definition.id) || depth >= DEPTH) continue
    typed.push({ usage, definition })
    const taken = new Set((ownChildren.get(usage.id) ?? []).map((o) => o.name))
    const deeper = new Set([...seen, definition.id])
    const copy = (member: ModelObject, parent: string) => {
      const { origin: _origin, unmapped: _unmapped, ...sysml } = member.sysml!
      const made: ModelObject = { id: `${usage.id}${JOIN}${member.id}`, kind: member.kind, name: member.name, parent, sysml: { ...sysml, inherited: member.id } }
      // One of its own that has the id already keeps it: no copy then.
      if (wanted.has(made.id) || (byId.has(made.id) && !isInherited(byId.get(made.id)))) return
      wanted.set(made.id, made)
      if (made.sysml!.metaclass === 'PartUsage' && made.sysml!.type !== undefined) todo.push({ usage: made, seen: deeper, depth: depth + 1 })
      for (const inner of ownChildren.get(member.id) ?? []) if (copied(inner.sysml)) copy(inner, made.id)
    }
    for (const member of ownChildren.get(definition.id) ?? []) if (copied(member.sysml) && !taken.has(member.name)) copy(member, usage.id)
  }

  // The boxes: those of its own as they are, each copy as its member says it, where it was.
  let changed = false
  const kept: ModelObject[] = []
  for (const object of all) {
    if (!isInherited(object)) kept.push(object)
    else if (wanted.has(object.id)) {
      const made = wanted.get(object.id)!
      const same = samePart(made, object)
      kept.push(same ? object : made)
      changed ||= !same
    }
  }
  const had = new Set(all.map((o) => o.id))
  for (const made of wanted.values()) if (!had.has(made.id)) kept.push(made)
  changed ||= kept.length !== all.length
  const gone = all.filter((o) => isInherited(o) && !wanted.has(o.id)).map((o) => o.id)
  const finalById = new Map(kept.map((o) => [o.id, o]))
  const children = new Map<string, ModelObject[]>()
  for (const object of kept) if (object.parent !== undefined) children.set(object.parent, [...(children.get(object.parent) ?? []), object])

  // The lines: each end as deep as its chain names, from where it is, or from what is left of a copy that went.
  const deepest = (end: string, chain: string | undefined): string => {
    let at = end
    for (let steps = 0; !finalById.has(at) && byId.get(at)?.parent !== undefined && steps <= all.length; steps++) at = byId.get(at)!.parent!
    if (chain === undefined || !finalById.has(at)) return at
    const steps = stepsOf(chain).map((step) => step.replace(/^'(.*)'$/, '$1'))
    const called = (object: ModelObject | undefined, name: string) => object !== undefined && (object.name === name || object.sysml?.shortName === name)
    // The step the end stands for: the last one its name and its owners' names say.
    let found = -1
    for (let k = steps.length - 1; k >= 0 && found < 0; k--) {
      let object = finalById.get(at)
      let matches = true
      for (let i = k; i >= 0 && matches; i--) {
        matches = called(object, steps[i]!)
        object = finalById.get(object?.parent ?? '')
      }
      if (matches) found = k
    }
    if (found < 0) return at
    for (let j = found + 1; j < steps.length; j++) {
      const next = (children.get(at) ?? []).find((child) => called(child, steps[j]!))
      if (next === undefined) break
      at = next.id
    }
    return at
  }
  /** The chain down to an inherited box from the box of its own it stands in: `sensing.sensor.dataOut`. */
  const chainTo = (id: string): string | undefined => {
    const steps: string[] = []
    let at = finalById.get(id)
    for (let count = 0; at !== undefined && count <= finalById.size; at = finalById.get(at.parent ?? ''), count++) {
      steps.unshift(/^[A-Za-z_][A-Za-z0-9_]*$/.test(at.name) ? at.name : `'${at.name.replace(/['\\]/g, '\\$&')}'`)
      if (!isInherited(at)) return steps.join('.')
    }
    return undefined
  }
  const retargeted = (connection: Connection): Connection => {
    let sysml = connection.sysml as SysmlConnection | undefined
    if (sysml === undefined || !LINES.has(sysml.metaclass)) return connection
    // A line of its own drawn to an inherited box keeps the chain down to it, which the export writes.
    if (!isInherited(connection)) {
      const source = sysml.sourceChain === undefined && isInherited(finalById.get(connection.from)) ? chainTo(connection.from) : undefined
      const target = sysml.targetChain === undefined && isInherited(finalById.get(connection.to)) ? chainTo(connection.to) : undefined
      if (source !== undefined || target !== undefined) sysml = { ...sysml, ...(source !== undefined && { sourceChain: source }), ...(target !== undefined && { targetChain: target }) }
    }
    const [from, to] = [deepest(connection.from, sysml.sourceChain), deepest(connection.to, sysml.targetChain)]
    return from === connection.from && to === connection.to && sysml === connection.sysml ? connection : { ...connection, from, to, sysml }
  }
  const ownLines = after.model.connections.filter((c) => !isInherited(c)).map(retargeted)
  // A def's lines between its members, on each usage typed by it, by the ids of the copies of their ends.
  const wantedLines = new Map<string, Connection>()
  const within = (id: string, definition: string) => {
    for (let at = finalById.get(id), steps = 0; at !== undefined && steps <= finalById.size; at = finalById.get(at.parent ?? ''), steps++) if (at.parent === definition) return true
    return false
  }
  for (const { usage, definition } of typed) {
    for (const line of ownLines) {
      const sysml = line.sysml as SysmlConnection | undefined
      if (sysml === undefined || !LINES.has(sysml.metaclass) || !within(line.from, definition.id) || !within(line.to, definition.id)) continue
      const [from, to] = [`${usage.id}${JOIN}${line.from}`, `${usage.id}${JOIN}${line.to}`]
      if (!finalById.has(from) || !finalById.has(to)) continue
      const made: Connection = { ...line, id: `${usage.id}${JOIN}${line.id}`, from, to, sysml: { ...sysml, inherited: line.id } }
      wantedLines.set(made.id, retargeted(made))
    }
  }
  const lines: Connection[] = []
  let nextOwn = 0
  for (const line of after.model.connections) {
    if (!isInherited(line)) lines.push(ownLines[nextOwn++]!)
    else if (wantedLines.has(line.id)) {
      const made = wantedLines.get(line.id)!
      lines.push(samePart(made, line) ? line : made)
    }
  }
  const drawn = new Set(after.model.connections.map((c) => c.id))
  for (const made of wantedLines.values()) if (!drawn.has(made.id)) lines.push(made)
  changed ||= lines.length !== after.model.connections.length || lines.some((line, at) => line !== after.model.connections[at])
  const goneLines = after.model.connections.filter((c) => isInherited(c) && !wantedLines.has(c.id)).map((c) => c.id)
  if (!changed) return after

  let result: Workspace = { ...after, model: { objects: kept, connections: lines } }
  // What went goes from every view, and with it the views inside it.
  if (gone.length > 0) {
    const keptIds = new Set(kept.map((o) => o.id))
    const withGone: Workspace = { ...result, model: { ...result.model, objects: [...kept, ...all.filter((o) => gone.includes(o.id) && !keptIds.has(o.id))] } }
    // `removeObjects` gives the model and the views: the rest of the workspace stays as it is.
    result = { ...result, ...removeObjects(withGone, gone) }
  }
  if (goneLines.length > 0) result = { ...result, ...removeConnections(result, goneLines) }
  return shownOn(before, result)
}

/** The workspace with the copies new to its views on them (`shownView`); the same workspace when none is. */
function shownOn(before: Workspace, after: Workspace): Workspace {
  const views = after.views.map((view) => shownView(before, after, view))
  return views.every((view, at) => view === after.views[at]) ? after : { ...after, views }
}

/**
 * A view with the copies new to it on it: on an interconnection view, each copy of a part or a
 * junction whose owner stands on it, where the copy is new, or its owner new on the view, or the
 * view new to the notation; and each line whose ends it shows where the line is new or one of them
 * is new on it. The nesting (`keptNestedParts`) then puts each in its owner's card.
 */
function shownView(before: Workspace, after: Workspace, view: View): View {
  if (view.flow || view.interaction) return view
  const was = before.views.find((one) => one.id === view.id)
  const placed = (on: View | undefined, id: string) => on !== undefined && Object.hasOwn(on.positions, id)
  const had = new Set(before.model.objects.map((o) => o.id))
  let positions = view.positions
  let sizes = view.sizes
  if (effectiveNotation(after, view.id) === 'sysmlInterconnection') {
    const newNotation = was === undefined || effectiveNotation(before, view.id) !== 'sysmlInterconnection'
    const right = () => Math.max(0, ...Object.entries(positions).map(([id, at]) => at.x + (ownOf(sizes, id)?.width ?? 0))) + 200
    const byId = new Map(after.model.objects.map((o) => [o.id, o]))
    /** A copy new here: it, its owner on the view or the view to the notation. */
    const arriving = (object: ModelObject) =>
      isInherited(object) && object.parent !== undefined && !placed({ ...view, positions }, object.id) && !view.leftOff?.includes(object.id) &&
      Object.hasOwn(positions, object.parent) && !(had.has(object.id) && placed(was, object.parent) && !newNotation)
    const grown = (id: string, size: Size) => {
      const now = sizes !== undefined && Object.hasOwn(sizes, id) ? sizes[id]! : undefined
      if (now !== undefined && now.width >= size.width && now.height >= size.height) return
      sizes = { ...sizes, [id]: { width: Math.max(now?.width ?? 0, size.width), height: Math.max(now?.height ?? 0, size.height) } }
    }
    for (const object of after.model.objects) {
      if (object.sysml?.metaclass === 'PortUsage' || !arriving(object)) continue
      // Off to the right of all, where the nesting finds it outside its owner's card and takes it in;
      // as large as its member's card on a view of the definition.
      positions = { ...positions, [object.id]: { x: right(), y: positions[object.parent!]!.y } }
      const shownAt = after.views.find((one) => !one.flow && !one.interaction && placed(one, object.sysml!.inherited!))
      if (shownAt !== undefined) grown(object.id, cardSize(shownAt, object.sysml!.inherited!))
    }
    // A port where its member stands on its own box's card, on a view of that box's definition,
    // its box as large as that card: a copy's member, or the member's member, as far as one is shown.
    for (const port of after.model.objects) {
      if (port.sysml?.metaclass !== 'PortUsage' || !arriving(port)) continue
      for (let member = byId.get(port.sysml.inherited!), steps = 0; member?.parent !== undefined && steps <= DEPTH; member = byId.get(member.sysml?.inherited ?? ''), steps++) {
        const shownAt = after.views.find((one) => !one.flow && !one.interaction && placed(one, member!.id) && placed(one, member!.parent!) && ownOf(one.attached, member!.id) === member!.parent)
        if (shownAt === undefined) continue
        const [from, at] = [shownAt.positions[member.parent]!, shownAt.positions[member.id]!]
        const owner = positions[port.parent!]!
        positions = { ...positions, [port.id]: { x: owner.x + at.x - from.x, y: owner.y + at.y - from.y } }
        sizes = { ...sizes, [port.id]: cardSize(shownAt, member.id) }
        grown(port.parent!, cardSize(shownAt, member.parent))
        break
      }
    }
  }
  const shown = { ...view, positions, ...(sizes !== undefined && { sizes }) }
  // A port is on every view its box is on, or will be once the ports are stuck on their boxes (`keptPorts`).
  const objects = new Map(after.model.objects.map((o) => [o.id, o]))
  const shows = (on: View | undefined, id: string) => {
    const object = objects.get(id)
    return placed(on, id) || (isPort(object) && object!.parent !== undefined && placed(on, object!.parent) && !on!.leftOff?.includes(id))
  }
  const drawn = new Set(view.connections)
  const lines = after.model.connections.filter((c) => isInherited(c) && !drawn.has(c.id) && shows(shown, c.from) && shows(shown, c.to))
  const fresh = lines.filter((c) => !before.model.connections.some((one) => one.id === c.id) || !shows(was, c.from) || !shows(was, c.to))
  if (positions === view.positions && sizes === view.sizes && fresh.length === 0) return view
  return { ...shown, connections: [...view.connections, ...fresh.map((c) => c.id)] }
}

/** The boxes a change edits in the model, by the kind of change: what it is about, not where it stands. */
const EDITED: Partial<Record<WorkspaceEvent['type'], (event: never) => readonly string[]>> = {
  objectEdited: (event: { object: string }) => [event.object],
  objectRenamed: (event: { object: string }) => [event.object],
  objectKindChanged: (event: { object: string }) => [event.object],
  objectFilled: (event: { object: string }) => [event.object],
  objectIconsSet: (event: { object: string }) => [event.object],
  objectTagged: (event: { object: string }) => [event.object],
  objectUntagged: (event: { object: string }) => [event.object],
  objectMovedInto: (event: { object: string; into?: string }) => [event.object, ...(event.into === undefined ? [] : [event.into])],
  objectsRemoved: (event: { objects: string[] }) => event.objects,
  objectsCopied: (event: { copies: { object: string }[] }) => event.copies.map((copy) => copy.object),
  portAdded: (event: { object: string }) => [event.object],
}

/**
 * Why a change is not made, where it edits what a part has from its definition (J152): that is
 * the definition's, changed there, and a copy edited would be the member's again at once. In
 * words for an error card, naming the definition; `undefined` for a change it does not touch. A
 * card of a copy moved, resized, taken off a view or connected is no edit of it.
 */
export function inheritedChangeProblem(ws: Workspace, event: WorkspaceEvent): string | undefined {
  if (event.type === 'changesApplied') {
    for (const one of event.events) {
      const problem = inheritedChangeProblem(ws, one)
      if (problem !== undefined) return problem
    }
    return undefined
  }
  const byId = new Map(ws.model.objects.map((o) => [o.id, o]))
  // A box added on the view inside a copy would stand in it, where the definition says what stands.
  const inside = event.type === 'objectAdded' ? ws.views.find((view) => view.id === event.view)?.scope : undefined
  const ids = [...(EDITED[event.type]?.(event as never) ?? []), ...(inside === undefined ? [] : [inside])]
  const copy = ids.map((id) => byId.get(id)).find(isInherited)
  if (copy === undefined) return undefined
  const { usage, definition } = inheritedFrom(ws, copy.id, byId)!
  const where = definition === undefined ? 'its definition' : `its definition "${definition.name}"`
  return `"${copy.name}" is what "${usage?.name ?? copy.name}" has from ${where}: change it there.`
}

/**
 * Where a box a part has from its definition comes from (J152): the part that has it (`usage`, the
 * box it stands in) and the part def that says it (`definition`), where they are. `undefined` for
 * a box of its own. Its form shows it read-only and opens the definition (J172).
 */
export function inheritedFrom(
  ws: Workspace,
  id: string,
  byId: ReadonlyMap<string, ModelObject> = new Map(ws.model.objects.map((o) => [o.id, o])),
): { copy: ModelObject; usage?: ModelObject; definition?: ModelObject } | undefined {
  const copy = byId.get(id)
  if (copy === undefined || !isInherited(copy)) return undefined
  const usage = byId.get(copy.parent ?? '')
  const member = byId.get(copy.sysml!.inherited!)
  let definition = member === undefined ? undefined : byId.get(member.parent ?? '')
  for (let steps = 0; definition !== undefined && definition.sysml?.metaclass !== 'PartDefinition' && steps <= byId.size; steps++) definition = byId.get(definition.parent ?? '')
  return { copy, ...(usage !== undefined && { usage }), ...(definition !== undefined && { definition }) }
}
