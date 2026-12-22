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

import { CARD, cardSize, isStickyNote, ownSize, takeCardsOff } from '../diagram/workspace'
import { isPort } from '../uml/component'
import { sysmlViewNotation, tidySysmlView } from './viewData'
import type { DrawnBox } from '../diagram/model'
import type { ModelObject, View, Workspace } from '../diagram/workspace'
import type { SysmlSource } from './model'
import type { SysmlDiagramView, SysmlUndecided, SysmlView, SysmlViewMetaclass } from './viewData'
import { ownOf, put } from '../own'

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
  /** The box that owns an imported view in its text: the box read from the element around it, past the views it stands in. */
  const ownerInText = (view: View): string | undefined => {
    const path = view.sysml!.origin!.path
    for (let length = path.length - 1; length > 0; length--) {
      const at = path.slice(0, length).join('.')
      const found = ws.model.objects.find((object) => object.sysml?.origin?.source === source!.id && object.sysml.origin.path.join('.') === at)
      if (found !== undefined) return wanted.has(found.id) ? found.id : undefined
    }
    return undefined
  }
  /** The box a view is of in the export: the box of its scope, where it writes that box. */
  const ofScope = (view: View) => (view.scope !== undefined && wanted.has(view.scope) ? view.scope : undefined)
  const written: { view: View; one: SysmlDiagramView }[] = []
  for (const view of ws.views) {
    if (view.id === of.id || !isWrittenView(view)) continue
    const inScope = view.scope === of.scope || (view.scope !== undefined && wanted.has(view.scope))
    if (!fromSource(view) && (!inScope || (view.sysml?.origin !== undefined && source === undefined))) continue
    // An imported view stands where its text has it, unless it was moved to another box since.
    const owner = fromSource(view) && view.sysml?.moved !== true ? ownerInText(view) : ofScope(view)
    const exposes = Object.keys(view.positions).filter((id) => wanted.has(id))
    const places: Record<string, DrawnBox> = {}
    for (const id of exposes) put(places, id, { ...view.positions[id]!, ...(ownSize(objects.get(id)) ?? cardSize(view, id)) })
    written.push({
      view,
      one: {
        name: view.name ?? 'view',
        ...(owner !== undefined && { owner }),
        ...(view.notation !== undefined && { notation: view.notation }),
        exposes,
        sysml: textual(view.sysml),
        ...(exposes.length > 0 && { places }),
      },
    })
  }
  // A view inside another, by its index in the list: while that one is written too, and it was not moved out of it.
  return written.map(({ view, one }) => {
    const within = view.sysml?.within === undefined || view.sysml.moved === true ? -1 : written.findIndex((other) => other.view.id === view.sysml!.within)
    return within >= 0 && within < written.indexOf(written.find((other) => other.view === view)!) ? { ...one, within } : one
  })
}

/** The other SysML texts of the workspace than one, in order: where its views' filters find names too (#103). */
export function sysmlContextOf(ws: Workspace, sourceId: string): string[] {
  return (ws.sysmlSources ?? []).filter((source) => source.id !== sourceId).map((source) => source.text)
}

/** A text of the workspace with the others as its context, for the export; as it is where there are none. */
export function withSysmlContext(ws: Workspace, source: SysmlSource): SysmlSource {
  const context = sysmlContextOf(ws, source.id)
  return context.length === 0 ? source : { ...source, context }
}

/** A view's SysML data as the text formats carry it: without what only the workspace keeps. */
function textual(sysml: SysmlView | undefined): SysmlView {
  if (sysml === undefined) return { metaclass: 'ViewUsage' }
  const { undecided: _undecided, within: _within, moved: _moved, ...rest } = sysml
  return rest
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
    const place = ownOf(places, id)
    if (place?.x !== undefined && place.y !== undefined) put(positions, id, { x: place.x, y: place.y })
    else {
      put(positions, id, { x: 40 + (free % 4) * (CARD.width + 100), y: (bottom > 0 ? bottom + 80 : 40) + Math.floor(free / 4) * (CARD.height + 60) })
      free++
    }
    const own = ownSize(objects.get(id))
    if (own === undefined && place?.width !== undefined && place.height !== undefined && (place.width !== CARD.width || place.height !== CARD.height)) put(sizes, id, { width: place.width, height: place.height })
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
  const made: string[] = []
  for (const one of views) {
    const owner = one.owner === undefined ? scope : ids.get(one.owner)
    const exposes = one.exposes.flatMap((id) => (ids.has(id) ? [ids.get(id)!] : []))
    const around = selfAndAround(result, owner)
    const at = exposes.some((id) => around.has(id)) ? undefined : owner
    const places = Object.fromEntries(Object.entries(one.places ?? {}).flatMap(([id, place]) => (ids.has(id) ? [[ids.get(id)!, place]] : [])))
    const read = tidySysmlView(one.sysml)!
    // The boxes a filter could not be evaluated for, by their ids in the workspace.
    const undecided = (read.undecided ?? []).flatMap((entry) => (ids.has(entry.box) ? [{ ...entry, box: ids.get(entry.box)! }] : []))
    const { undecided: _read, ...rest } = read
    const within = one.within === undefined ? undefined : made[one.within]
    const sysml: SysmlView = { ...rest, ...(undecided.length > 0 && { undecided }), ...(within !== undefined && { within }) }
    made.push(nextViewId(result.views))
    const view: View = { id: made.at(-1)!, name: one.name, ...(at !== undefined && { scope: at }), positions: {}, connections: [], notation: one.notation ?? sysmlViewNotation(sysml), sysml }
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

// --- a view's SysML data edited after it is made: its filters, viewpoints, type and rendering.

/** What an edit of a view's SysML data changes: a list given replaces the one there, `null` takes a type or a rendering off. */
export interface SysmlViewChange {
  filters?: string[]
  viewpoints?: string[]
  type?: string | null
  render?: string | null
  /** Its first doc (#103); `null` takes it off. */
  doc?: string | null
  /** The aliases in its body, each as written after `alias` (#103). */
  aliases?: string[]
  /** A view or a view def (#103): its type stays, written as what the one is typed by or the other specializes. */
  metaclass?: SysmlViewMetaclass
}

/**
 * What a view's filters, changed, say of its boxes (`sysmlViewFiltered` of the parser's entry, which
 * reads the texts the boxes came from): the boxes on the view after, in order, and those of them a
 * filter could not be evaluated for. It travels with the edit, so that applying it needs no parser.
 */
export interface SysmlViewFiltered {
  shown: string[]
  undecided?: SysmlUndecided[]
}

const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])

/**
 * Why a view cannot become a view def or a view (#103), in words; nothing where it can. SysML 2.0
 * has no `expose` in a view def's body (the pilot refuses one), so a view that exposes boxes stays
 * a view; a view def becomes a view whenever.
 */
export function sysmlViewMetaclassProblem(view: View, metaclass: SysmlViewMetaclass): string | undefined {
  if (metaclass !== 'ViewDefinition' || view.sysml?.metaclass === 'ViewDefinition' || Object.keys(view.positions).length === 0) return undefined
  return `A view def exposes nothing in SysML 2.0: take the boxes off the view "${view.name ?? view.id}" first, or keep it a view`
}

/** A view's SysML data after a change, tidied; undefined for a view that is no SysML view. */
export function changedSysmlView(view: View | undefined, change: SysmlViewChange): SysmlView | undefined {
  const before = view?.sysml
  if (before === undefined) return undefined
  const pick = (part: 'type' | 'render' | 'doc') => (change[part] === undefined ? before[part] : (change[part] ?? undefined))
  // A view that exposes boxes stays a view (`sysmlViewMetaclassProblem`).
  const metaclass = change.metaclass === undefined || sysmlViewMetaclassProblem(view!, change.metaclass) !== undefined ? before.metaclass : change.metaclass
  return tidySysmlView({
    ...before,
    metaclass,
    filters: change.filters ?? before.filters,
    viewpoints: change.viewpoints ?? before.viewpoints,
    aliases: change.aliases ?? before.aliases,
    type: pick('type'),
    render: pick('render'),
    doc: pick('doc'),
  })!
}

/**
 * A view's SysML data edited (SysML 8/10): its filters, viewpoints, type and rendering (and #103's doc,
 * aliases and metaclass), its notation
 * as its rendering or type now says. With what its filters say (`filtered`), its cards become those
 * boxes: a card they leave out goes, a box they bring comes; the boxes they cannot be evaluated for
 * are noted (`undecided`). Unchanged for a view that is no SysML view, or when nothing changes.
 */
export function setSysmlView(ws: Workspace, viewId: string, change: SysmlViewChange, filtered?: SysmlViewFiltered): Workspace {
  const view = ws.views.find((one) => one.id === viewId)
  const before = view?.sysml
  const data = changedSysmlView(view, change)
  if (view === undefined || before === undefined || data === undefined) return ws
  const same =
    sameList(data.filters, before.filters) &&
    sameList(data.viewpoints, before.viewpoints) &&
    sameList(data.aliases, before.aliases) &&
    data.type === before.type &&
    data.render === before.render &&
    data.doc === before.doc &&
    data.metaclass === before.metaclass
  if (same && filtered === undefined) return ws
  const notation = data.type !== before.type || data.render !== before.render ? sysmlViewNotation(data) : view.notation
  const { undecided: _old, ...kept } = data
  const undecided = filtered === undefined ? before.undecided : filtered.undecided
  let next: Workspace = {
    ...ws,
    views: ws.views.map((one) => (one.id === viewId ? { ...one, sysml: { ...kept, ...(undecided !== undefined && undecided.length > 0 && { undecided }) }, ...(notation !== undefined && { notation }) } : one)),
  }
  if (filtered === undefined) return next
  const objects = new Set(ws.model.objects.map((object) => object.id))
  const shown = filtered.shown.filter((id) => objects.has(id) && !selfAndAround(ws, view.scope).has(id))
  next = takeCardsOff(next, viewId, Object.keys(view.positions).filter((id) => !shown.includes(id)))
  const now = next.views.find((one) => one.id === viewId)!
  return { ...next, views: next.views.map((one) => (one.id === viewId ? withCards(next, now, shown) : one)) }
}

// --- a view moved to another box.

/** Whether a SysML view can move into a box (undefined: the Overview): an added view of SysML data, to a box that is there and holds views, not the one it is of. */
export function canMoveSysmlView(ws: Workspace, viewId: string, into: string | undefined): boolean {
  const view = ws.views.find((one) => one.id === viewId)
  if (view?.sysml === undefined || view.name === undefined || view.flow !== undefined || view.interaction !== undefined || view.context !== undefined) return false
  if (view.scope === into) return false
  if (into === undefined) return true
  const box = ws.model.objects.find((object) => object.id === into)
  return box !== undefined && !isStickyNote(box) && !isPort(box)
}

/**
 * A SysML view moved to another box (undefined: the Overview), with the views inside it: a view of
 * that box now, without the cards it cannot show there (that box and those around it). The
 * export writes its text in that box (`moved`). Unchanged where `canMoveSysmlView` says no.
 */
export function moveSysmlView(ws: Workspace, viewId: string, into: string | undefined): Workspace {
  if (!canMoveSysmlView(ws, viewId, into)) return ws
  const moving = new Set([viewId])
  for (let grew = true; grew; ) {
    grew = false
    for (const view of ws.views) {
      if (view.sysml?.within !== undefined && moving.has(view.sysml.within) && !moving.has(view.id)) {
        moving.add(view.id)
        grew = true
      }
    }
  }
  const hidden = selfAndAround(ws, into)
  let next = ws
  for (const id of moving) next = takeCardsOff(next, id, Object.keys(next.views.find((one) => one.id === id)!.positions).filter((card) => hidden.has(card)))
  return {
    ...next,
    views: next.views.map((view) => {
      if (!moving.has(view.id)) return view
      const { scope: _scope, sysml, ...rest } = view
      // The view moved itself is out of the view it stood in; those inside it stay in it.
      const { within: _within, ...data } = sysml!
      const moved = view.id === viewId ? { ...data, moved: true as const } : sysml!
      return { ...rest, ...(into !== undefined && { scope: into }), sysml: moved }
    }),
  }
}
