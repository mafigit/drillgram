import { exampleWorkspace } from './catalogue'
import { CARD_GAP, ROOT_VIEW_ID, cardSize, syncView, validateWorkspace } from './workspace'
import type { Connection, ModelObject, View, ViewGroup, Workspace } from './workspace'

// An example of the catalogue (J90) added to the view that is open, in a workspace that has
// something already: its boxes, connections and diagrams join the workspace's, and the cards of
// its Overview come onto the open view, to the right of the cards there. What was there stays as
// it was. Opened inside a box, the example's boxes become that box's parts and its views of the
// Overview views of that box.

/** How far the example's cards stand to the right of the cards that are on the view. */
const APART = 8 * CARD_GAP

/** An id like `wanted`, with a number when it is taken; then taken. */
function freeId(wanted: string, taken: Set<string>): string {
  let id = wanted
  for (let n = 2; taken.has(id); n++) id = `${wanted}${n}`
  taken.add(id)
  return id
}

/** A name like `wanted`, with a number when another has it: "Page request 2". */
function freeName(wanted: string, taken: Set<string>): string {
  let name = wanted
  for (let n = 2; taken.has(name); n++) name = `${wanted} ${n}`
  taken.add(name)
  return name
}

/** The record with its keys renamed; those `rename` knows nothing of are left out. */
function renamedKeys<T>(record: Record<string, T> | undefined, rename: (id: string) => string | undefined, value: (v: T) => T = (v) => v): Record<string, T> | undefined {
  if (record === undefined) return undefined
  const out: Record<string, T> = {}
  for (const [key, v] of Object.entries(record)) {
    const to = rename(key)
    if (to !== undefined) out[to] = value(v)
  }
  return out
}

/** The edges of the cards of a view: where they start and end. None for a view without cards. */
function bounds(view: View): { left: number; top: number; right: number } | undefined {
  const ids = Object.keys(view.positions)
  if (ids.length === 0) return undefined
  const left = Math.min(...ids.map((id) => view.positions[id]!.x))
  const top = Math.min(...ids.map((id) => view.positions[id]!.y))
  const right = Math.max(...ids.map((id) => view.positions[id]!.x + cardSize(view, id).width))
  return { left, top, right }
}

/**
 * The workspace with an example of the catalogue added to one of its views (J90), in the
 * example's edition. Unchanged for an example or a view it does not know, on a flow (it shows
 * steps), a System Context view (it fills itself) or a drawing of an interaction (its cards are
 * lifelines: J107, J112, J115), and when the result would be no workspace.
 */
export function addExample(ws: Workspace, viewId: string, exampleId: string, edition?: number): Workspace {
  const target = ws.views.find((v) => v.id === viewId)
  const example = exampleWorkspace(exampleId, edition)
  if (!target || !example || target.flow || target.context !== undefined || target.interaction !== undefined) return ws
  const scope = target.scope

  const objectIds = new Set(ws.model.objects.map((o) => o.id))
  const objectMap = new Map(example.model.objects.map((o) => [o.id, freeId(o.id, objectIds)]))
  const obj = (id: string) => objectMap.get(id)
  const connectionIds = new Set(ws.model.connections.map((c) => c.id))
  const connectionMap = new Map(example.model.connections.map((c) => [c.id, freeId(c.id, connectionIds)]))
  const con = (id: string) => connectionMap.get(id)

  const objects: ModelObject[] = example.model.objects.map((o) => {
    const { parent, ...rest } = o
    const into = parent === undefined ? scope : obj(parent)
    return { ...structuredClone(rest), id: obj(o.id)!, ...(into !== undefined && { parent: into }) }
  })
  const connections: Connection[] = example.model.connections.map((c) => ({ ...structuredClone(c), id: con(c.id)!, from: obj(c.from)!, to: obj(c.to)! }))

  /** A view of the example with the ids of this workspace, moved by `shift`. */
  const renamed = (view: View, shift = { x: 0, y: 0 }, groupIds?: Set<string>): View => {
    const groupMap = new Map((view.groups ?? []).map((g) => [g.id, groupIds ? freeId(g.id, groupIds) : g.id]))
    const groups = view.groups?.map(
      (g): ViewGroup => ({
        ...structuredClone(g),
        id: groupMap.get(g.id)!,
        ...(g.parent !== undefined && { parent: groupMap.get(g.parent)! }),
        members: g.members.map((id) => obj(id)!),
      }),
    )
    const ids = (list: string[] | undefined) => list?.map((id) => obj(id)!)
    return {
      ...structuredClone(view),
      positions: renamedKeys(view.positions, obj, (p) => ({ x: p.x + shift.x, y: p.y + shift.y }))!,
      connections: view.connections.map((id) => con(id)!),
      ...(view.sizes && { sizes: renamedKeys(view.sizes, obj, (s) => ({ ...s })) }),
      ...(groups && { groups }),
      ...(view.attached && { attached: Object.fromEntries(Object.entries(view.attached).map(([note, card]) => [obj(note)!, obj(card)!])) }),
      ...(view.deployed && { deployed: ids(view.deployed) }),
      ...(view.around && { around: ids(view.around) }),
      ...(view.leftOff && { leftOff: ids(view.leftOff) }),
      ...(view.flow && { flow: { ...structuredClone(view.flow), steps: view.flow.steps.map((s) => ({ ...s, connection: con(s.connection)! })) } }),
    }
  }

  // The Overview of the example onto the open view, to the right of what is there.
  const overview = example.views.find((v) => v.id === ROOT_VIEW_ID)!
  const here = bounds(target)
  const there = bounds(overview)
  const shift = here && there ? { x: here.right + APART - there.left, y: here.top - there.top } : { x: 0, y: 0 }
  // Frames are found by their names on a view: one of the example's takes a number when the view has its name.
  const groupNames = new Set((target.groups ?? []).map((g) => g.name))
  const brought = renamed(overview, shift, new Set((target.groups ?? []).map((g) => g.id)))
  const merged: View = {
    ...target,
    positions: { ...target.positions, ...brought.positions },
    connections: [...target.connections, ...brought.connections],
    ...((target.sizes || brought.sizes) && { sizes: { ...target.sizes, ...brought.sizes } }),
    ...((target.groups || brought.groups) && {
      groups: [...(target.groups ?? []), ...(brought.groups ?? []).map((g) => ({ ...g, name: freeName(g.name, groupNames) }))],
    }),
    ...((target.attached || brought.attached) && { attached: { ...target.attached, ...brought.attached } }),
  }

  // Its other views come along: those inside its boxes as they are, those of its Overview as views
  // of the box the open view is inside (the Overview's, when it is inside none).
  const viewNumbers = ws.views.map((v) => Number(/^view-(\d+)$/.exec(v.id)?.[1] ?? 0))
  let next = Math.max(0, ...viewNumbers)
  const viewMap = new Map<string, string>()
  for (const view of example.views) if (view.id !== ROOT_VIEW_ID) viewMap.set(view.id, `view-${++next}`)
  const viewNames = new Map<string | undefined, Set<string>>()
  const namesIn = (s: string | undefined) => {
    if (!viewNames.has(s)) viewNames.set(s, new Set(ws.views.filter((v) => v.scope === s && v.name !== undefined).map((v) => v.name!)))
    return viewNames.get(s)!
  }
  const others: View[] = example.views.flatMap((view) => {
    if (view.id === ROOT_VIEW_ID) return []
    // A System Context view is one of the Overview's: inside a box there is none.
    if (view.context !== undefined && scope !== undefined) return []
    const { scope: _scope, context, name, ...rest } = renamed(view)
    const into = view.scope === undefined ? scope : obj(view.scope)
    return [
      {
        ...rest,
        id: viewMap.get(view.id)!,
        ...(name !== undefined && { name: freeName(name, namesIn(into)) }),
        ...(into !== undefined && { scope: into }),
        ...(context !== undefined && { context: obj(context)! }),
      },
    ]
  })

  let added: Workspace = {
    ...ws,
    model: { objects: [...ws.model.objects, ...objects], connections: [...ws.model.connections, ...connections] },
    views: [...ws.views.map((v) => (v.id === viewId ? merged : v)), ...others],
  }
  added = syncView(syncView(added, viewId), ROOT_VIEW_ID)
  try {
    validateWorkspace(added)
  } catch {
    return ws
  }
  return added
}
