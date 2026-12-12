// SysML v2's views as drillgram's views (issue "SysML 8/10"), based on OMG SysML 2.0. A `view` usage
// (or a `view def`) is a view of the box that owns it in the text (of the view the text was
// imported onto, at the top of the file): the elements it exposes are the cards on it, its
// rendering or the standard view definition it is typed by gives its notation, and its filters,
// the viewpoints it satisfies and the rest of its body are kept as written (`View.sysml`). A view
// of a SysML workspace added in a SysML notation, or by an agent with what it exposes, is written as
// a `view` with an `expose` for each box on it. The views the file does not define (the view inside
// each package, SysML 2/10) are no SysML views: they live in the layout annotation only.
//
// Our own code, written from the specification's grammar and notation clauses (docs/agents/sysml.md).

import { CARD, cardSize, ownSize } from '../diagram/workspace'
import { sysmlViewNotation, tidySysmlView } from './viewData'
import type { DrawnBox } from '../diagram/model'
import type { ModelObject, View, Workspace } from '../diagram/workspace'
import type { SysmlSource } from './model'
import type { SysmlDiagramView } from './viewData'

export * from './viewData'

// --- the workspace: a view's SysML data, its views written and read.

/** Whether a notation is SysML's. */
const isSysmlNotation = (notation: string | undefined) => notation?.startsWith('sysml') === true

/** Whether a view is written as a SysML `view`: one with SysML data, or one added in a SysML notation; never a flow, an interaction or a System Context view. */
function isWrittenView(view: View): boolean {
  if (view.flow !== undefined || view.interaction !== undefined || view.context !== undefined) return false
  return view.sysml !== undefined || (view.name !== undefined && isSysmlNotation(view.notation))
}

/**
 * The SysML views a view's export writes (`sysmlDiagramOfView`): the views of the text imported
 * onto it, and those written as SysML views (`isWrittenView`) of its scope or of a box it writes,
 * each with the boxes on it that it writes and where it draws them.
 */
export function sysmlViewsOf(ws: Workspace, of: View, wanted: ReadonlySet<string>, source: SysmlSource | undefined): SysmlDiagramView[] {
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const fromSource = (view: View) => source !== undefined && view.sysml?.origin?.source === source.id
  /** The box that owns an imported view in its text: the box read from the element around it. */
  const ownerInText = (view: View): string | undefined => {
    const path = view.sysml!.origin!.path.slice(0, -1).join('.')
    if (path === '') return undefined
    return ws.model.objects.find((object) => object.sysml?.origin?.source === source!.id && object.sysml.origin.path.join('.') === path && wanted.has(object.id))?.id
  }
  return ws.views.flatMap((view): SysmlDiagramView[] => {
    if (view.id === of.id || !isWrittenView(view)) return []
    const inScope = view.scope === of.scope || (view.scope !== undefined && wanted.has(view.scope))
    if (!fromSource(view) && (!inScope || (view.sysml?.origin !== undefined && source === undefined))) return []
    const owner = fromSource(view) ? ownerInText(view) : view.scope !== undefined && wanted.has(view.scope) ? view.scope : undefined
    const exposes = Object.keys(view.positions).filter((id) => wanted.has(id))
    const places: Record<string, DrawnBox> = {}
    for (const id of exposes) places[id] = { ...view.positions[id]!, ...(ownSize(objects.get(id)) ?? cardSize(view, id)) }
    return [
      {
        name: view.name ?? 'view',
        ...(owner !== undefined && { owner }),
        ...(view.notation !== undefined && { notation: view.notation }),
        exposes,
        sysml: view.sysml ?? { metaclass: 'ViewUsage' },
        ...(exposes.length > 0 && { places }),
      },
    ]
  })
}

/** The id of a view to add, past every number a view has: `view-3`. */
function nextViewId(views: readonly View[]): string {
  const numbers = views.map((v) => Number(/^view-(\d+)$/.exec(v.id)?.[1] ?? 0))
  return `view-${Math.max(0, ...numbers) + 1}`
}

/** The boxes an object stands in, and itself: what a view inside it cannot show. */
function selfAndAround(ws: Workspace, id: string | undefined): Set<string> {
  const found = new Set<string>()
  for (let at = id; at !== undefined && !found.has(at); at = ws.model.objects.find((object) => object.id === at)?.parent) found.add(at)
  return found
}

/** A view's cards at these places, in this order, a card of no place on a grid after them; the connections between them. */
function withCards(ws: Workspace, view: View, exposes: readonly string[], places: Readonly<Record<string, Partial<DrawnBox>>> = {}): View {
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const positions: View['positions'] = { ...view.positions }
  const sizes: NonNullable<View['sizes']> = { ...view.sizes }
  let free = 0
  const bottom = Math.max(0, ...Object.values(places).map((place) => (place.y ?? 0) + (place.height ?? CARD.height)))
  for (const id of exposes) {
    if (Object.hasOwn(positions, id) || !objects.has(id)) continue
    const place = places[id]
    if (place?.x !== undefined && place.y !== undefined) positions[id] = { x: place.x, y: place.y }
    else {
      positions[id] = { x: 40 + (free % 4) * (CARD.width + 100), y: (bottom > 0 ? bottom + 80 : 40) + Math.floor(free / 4) * (CARD.height + 60) }
      free++
    }
    const own = ownSize(objects.get(id))
    if (own === undefined && place?.width !== undefined && place.height !== undefined && (place.width !== CARD.width || place.height !== CARD.height)) sizes[id] = { width: place.width, height: place.height }
  }
  const shown = new Set(view.connections)
  const connections = [...view.connections, ...ws.model.connections.filter((c) => !shown.has(c.id) && Object.hasOwn(positions, c.from) && Object.hasOwn(positions, c.to)).map((c) => c.id)]
  return { ...view, positions, connections, ...(Object.keys(sizes).length > 0 && { sizes }) }
}

/**
 * The SysML views of an imported text as views of the workspace (SysML 8/10): each a view of the box
 * that owns it in the text (of `scope` at the top of the text), or of the Overview where it exposes
 * that box or one around it, which a view inside it cannot show; the boxes it exposes on it, where
 * the file or the app places them.
 * @param ids The workspace's id of each element of the diagram.
 */
export function withSysmlViews(ws: Workspace, views: readonly SysmlDiagramView[] | undefined, ids: ReadonlyMap<string, string>, scope: string | undefined): Workspace {
  if (views === undefined || views.length === 0) return ws
  let result = ws
  for (const one of views) {
    const owner = one.owner === undefined ? scope : ids.get(one.owner)
    const exposes = one.exposes.flatMap((id) => (ids.has(id) ? [ids.get(id)!] : []))
    const around = selfAndAround(result, owner)
    const at = exposes.some((id) => around.has(id)) ? undefined : owner
    const places = Object.fromEntries(Object.entries(one.places ?? {}).flatMap(([id, place]) => (ids.has(id) ? [[ids.get(id)!, place]] : [])))
    const sysml = tidySysmlView(one.sysml)!
    const view: View = { id: nextViewId(result.views), name: one.name, ...(at !== undefined && { scope: at }), positions: {}, connections: [], notation: one.notation ?? sysmlViewNotation(sysml), sysml }
    result = { ...result, views: [...result.views, withCards(result, view, exposes, places)] }
  }
  return result
}

/**
 * A view just added given SysML data and the boxes it exposes (an agent's `create_view` with `sysml`):
 * its notation as its rendering or type says, the boxes on it. Unchanged for data that is no SysML
 * view.
 */
export function withSysmlViewData(ws: Workspace, viewId: string, sysml: unknown, exposes: readonly string[] = []): Workspace {
  const view = ws.views.find((one) => one.id === viewId)
  const data = tidySysmlView(sysml ?? { metaclass: 'ViewUsage' })
  if (view === undefined || data === undefined) return ws
  const shown = exposes.filter((id) => ws.model.objects.some((object: ModelObject) => object.id === id) && !selfAndAround(ws, view.scope).has(id))
  const next = withCards(ws, { ...view, sysml: data, notation: sysmlViewNotation(data) }, shown)
  return { ...ws, views: ws.views.map((one) => (one.id === viewId ? next : one)) }
}
