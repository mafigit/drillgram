import { parseSysml } from './document'
import { parseSysmlFilter } from './filters'
import { exposingSubviews, filtered, filtersOfTexts, inheritedFilters, isPlainAlias, isSysmlViewElement, shownBy } from './importViews'
import { changedSysmlView, sysmlContextOf } from '../views'
import { withContext } from './filterContext'
import type { SysmlTextDocument, SysmlTextElement } from './document'
import type { SysmlViewFilter } from './importViews'
import type { SysmlViewChange, SysmlViewFiltered } from '../views'
import type { SysmlSource } from '../model'
import type { SysmlUndecided } from '../viewData'
import type { ModelObject, Workspace } from '../../diagram/workspace'

// What a SysML view's filters, edited, say of its boxes (SysML 8/10): the parser's side of the
// event `viewSysmlSet`, run where the parser is (the worker of SysML text, an agent's tool), so that
// the edit itself needs none. Each box is judged by the element of the text it was read from (its
// metadata, its metaclass), a box drawn by its metaclass alone. The boxes on the view now are
// judged, and those the view's `expose`s in its text bring that the filters before left out (a box
// taken off by hand stays off); the filters it takes from the view def it is typed by are applied
// too, to the boxes of its own text. What an unnamed view inside it exposes stays: no filter of the
// view applies to it (`isExposingSubview`).

const PARSED = new WeakMap<object, SysmlTextDocument | null>()

/** A text of the workspace, read once; null for one that does not read. */
function documentOf(source: { text: string }): SysmlTextDocument | null {
  if (!PARSED.has(source)) {
    let document: SysmlTextDocument | null
    try {
      document = parseSysml(source.text)
    } catch {
      document = null
    }
    PARSED.set(source, document)
  }
  return PARSED.get(source)!
}

/** The element of a text at a path of member indexes. */
function elementAt(document: SysmlTextDocument, path: readonly number[]): SysmlTextElement | undefined {
  let members = document.elements
  let found: SysmlTextElement | undefined
  for (const index of path) {
    found = members[index]
    if (found === undefined) return undefined
    members = found.members
  }
  return found
}

/** Where an element of a SysML text of the workspace is: its text and the element. */
interface Place {
  document: SysmlTextDocument
  element: SysmlTextElement
}

/**
 * The SysML texts of a workspace, each read once with the others, where the filters find names too
 * (#103), and held as long as this is: which text a box is of is told by its document, and the
 * parser keeps only the last few it read (`withContext`). The function it gives says where an element
 * is, undefined for one not read from a text that is there.
 */
function textsOf(ws: Workspace): (origin: { source: string; path: number[] } | undefined) => Place | undefined {
  const sources = ws.sysmlSources ?? []
  const read = new Map<string, SysmlTextDocument | null>()
  const together = (source: SysmlSource): SysmlTextDocument | null => {
    const alone = documentOf(source)
    const context = sysmlContextOf(ws, source.id)
    if (alone === null || context.every((text) => text === source.text)) return alone
    // Two sources of one text are one document, with the same others.
    const alike = sources.find((one) => one.text === source.text && read.has(one.id))
    return alike === undefined ? withContext(alone, context) : read.get(alike.id)!
  }
  return (origin) => {
    const source = origin === undefined ? undefined : sources.find((one) => one.id === origin.source)
    if (source === undefined) return undefined
    if (!read.has(source.id)) read.set(source.id, together(source))
    const document = read.get(source.id)!
    // The text's elements are at the same paths with the others after it.
    const element = document === null ? undefined : elementAt(document, origin!.path)
    return document === null || element === undefined ? undefined : { document, element }
  }
}

const EMPTY = { text: '' }

/** A box drawn, not read from a text, as a filter sees it: its metaclass, no metadata. */
function drawnElement(object: ModelObject): SysmlTextElement {
  return { metaclass: object.sysml?.metaclass ?? 'Element', members: [], references: [], owner: undefined } as unknown as SysmlTextElement
}

/** What filters, written as text, say of a box: by the element it was read from, else by its metaclass alone. */
function verdictOf(read: Place | undefined, object: ModelObject, texts: readonly string[], inherited: readonly SysmlViewFilter[], viewDocument: SysmlTextDocument | undefined) {
  const document = read?.document ?? documentOf(EMPTY)!
  const element = read?.element ?? drawnElement(object)
  // The filters a view takes from its type are found in the view's text: only for boxes of that text.
  const fromType = read !== undefined && read.document === viewDocument ? inherited : []
  return filtered(document, element, [...filtersOfTexts(document, texts), ...fromType])
}

/** What a view's filters, after a change, say of its boxes; undefined for a view that is no SysML view, or one whose filters do not change. */
export function sysmlViewFiltered(ws: Workspace, viewId: string, change: SysmlViewChange): SysmlViewFiltered | undefined {
  const view = ws.views.find((one) => one.id === viewId)
  const sysml = changedSysmlView(view, change)
  if (view === undefined || sysml === undefined || JSON.stringify(sysml.filters ?? []) === JSON.stringify(view.sysml!.filters ?? [])) return undefined
  const old = view.sysml!.filters ?? []
  const objects = new Map(ws.model.objects.map((object) => [object.id, object]))
  const placeOf = textsOf(ws)
  const own = placeOf(sysml.origin)
  const viewText = own !== undefined && isSysmlViewElement(own.element) ? own : undefined
  const inherited = viewText === undefined ? [] : inheritedFilters(viewText.document, viewText.element)
  // The boxes of the text by their elements, for what the view's `expose`s bring.
  const boxOf = new Map<SysmlTextElement, string>()
  if (viewText !== undefined) {
    for (const object of ws.model.objects) {
      const read = placeOf(object.sysml?.origin)
      if (read?.document === viewText.document) boxOf.set(read.element, object.id)
    }
  }
  const candidates = Object.keys(view.positions).filter((id) => objects.has(id))
  // Exposed by an unnamed view inside it: past every filter of the view.
  const past = new Set<string>()
  if (viewText !== undefined) {
    for (const expose of exposingSubviews(viewText.element).flatMap((subview) => subview.members)) {
      for (const shown of shownBy(viewText.document, expose, [])) {
        const id = boxOf.get(shown.element)
        if (id !== undefined && candidates.includes(id)) past.add(id)
      }
    }
  }
  if (viewText !== undefined) {
    const before = [...filtersOfTexts(viewText.document, old), ...inherited]
    for (const expose of viewText.element.members.filter((member) => member.metaclass === 'Expose')) {
      for (const shown of shownBy(viewText.document, expose, [])) {
        const id = boxOf.get(shown.element)
        // Brought by the text, and left out by the filters before: it comes back where the new ones keep it.
        if (id === undefined || candidates.includes(id) || filtered(viewText.document, shown.element, before) !== undefined) continue
        candidates.push(id)
      }
    }
  }
  const texts = sysml.filters ?? []
  const shown: string[] = []
  const undecided: SysmlUndecided[] = []
  for (const id of candidates) {
    if (past.has(id)) {
      shown.push(id)
      continue
    }
    const object = objects.get(id)!
    const verdict = verdictOf(placeOf(object.sysml?.origin), object, texts, inherited, viewText?.document)
    if (verdict !== undefined) {
      shown.push(id)
      if (verdict.undecided !== undefined) undecided.push({ box: id, ...verdict.undecided })
    }
  }
  return { shown, ...(undecided.length > 0 && { undecided }) }
}

/** Whether a viewpoint reads as SysML writes one in a view: a `satisfy …;` or a `viewpoint …`, one statement. */
function readsAsViewpoint(text: string): boolean {
  try {
    const members = parseSysml(`view v {\n    ${text}\n}\n`).elements[0]?.members ?? []
    return members.length === 1 && (members[0]!.metaclass === 'SatisfyRequirementUsage' || members[0]!.metaclass === 'ViewpointUsage') && members[0]!.text === text.trim()
  } catch {
    return false
  }
}

/** Whether an alias reads as SysML writes one in a view, after `alias`: `Eng for Car::engine`, one statement. */
function readsAsAlias(text: string): boolean {
  try {
    const members = parseSysml(`view v {\n    alias ${text};\n}\n`).elements[0]?.members ?? []
    return members.length === 1 && isPlainAlias(members[0]!) && members[0]!.text === `alias ${text.trim()};`
  } catch {
    return false
  }
}

/** What is wrong with a change of a view's filters and viewpoints, in words, for the field it was typed in; nothing when each reads. */
export function sysmlViewChangeProblem(change: SysmlViewChange): { field: 'filters' | 'viewpoints' | 'aliases'; problem: string } | undefined {
  for (const filter of change.filters ?? []) {
    if (parseSysmlFilter(filter) === undefined) return { field: 'filters', problem: `The filter '${filter}' does not read as a SysML expression, as written after filter: @Safety and (as Safety).isMandatory` }
  }
  for (const viewpoint of change.viewpoints ?? []) {
    if (!readsAsViewpoint(viewpoint)) return { field: 'viewpoints', problem: `The viewpoint '${viewpoint}' does not read as one statement: satisfy requirement s : Structure;` }
  }
  for (const alias of change.aliases ?? []) {
    if (!readsAsAlias(alias)) return { field: 'aliases', problem: `The alias '${alias}' does not read as SysML writes one after alias: Eng for Car::engine` }
  }
  return undefined
}
