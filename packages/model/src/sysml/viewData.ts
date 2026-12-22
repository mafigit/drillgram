// What a drillgram view is in SysML v2 (SysML 8/10): the data a view keeps and a diagram carries, its
// notation by its rendering or type, and the form of that data; no workspace here, so that the
// diagram's checks can use it (sysml/views.ts puts it on the workspace). See sysml/views.ts.

import { isViewNotation } from '../uml/model'
import type { DrawnBox } from '../diagram/model'
import type { ViewNotation } from '../uml/model'
import type { SysmlOrigin } from './model'
import { tableOf } from '../own'

/** What a SysML view is in the text: a usage, `view v`, or a definition, `view def V`. */
export const SYSML_VIEW_METACLASSES = ['ViewUsage', 'ViewDefinition'] as const
export type SysmlViewMetaclass = (typeof SYSML_VIEW_METACLASSES)[number]

/** What a drillgram view is in SysML v2 (`View.sysml`): what the text says of it beyond the boxes it exposes. */
export interface SysmlView {
  metaclass: SysmlViewMetaclass
  /**
   * The view definition it is typed by, as written: `PartsView`, `StandardViewDefinitions::GeneralView`;
   * of a view def, the one it specializes (`view def V :> PartsView`).
   */
  type?: string
  /** What follows `render`, as written: `asTreeDiagram`, `Views::asInterconnectionDiagram`. */
  render?: string
  /** Its filter conditions, each as written after `filter`: `@SysML::PartUsage`. */
  filters?: string[]
  /** The viewpoints it satisfies, each statement as written: `satisfy requirement s : Structure;`. */
  viewpoints?: string[]
  /** Its first `doc` comment, as a box's (#103). */
  doc?: string
  /** The aliases in its body, each as written after `alias`: `Eng for Car::engine` (#103). */
  aliases?: string[]
  /** Where it was read from (SysML 2/10's origin of a box). */
  origin?: SysmlOrigin
  /** The rest of its body (a second doc, a comment, …), each member as written; a view inside it is a view of its own. */
  unmapped?: string[]
  /** Of a view inside another view in the text: the id of that view in the workspace. */
  within?: string
  /** Moved to another box after the import: written in the box it is of now, not where the text had it. */
  moved?: true
  /**
   * The boxes on it that a filter could not be evaluated for, so kept (`text/filters.ts`): the box,
   * the filter as written and why, in words. For the hint `sysml.filter-undecided`; never written.
   */
  undecided?: SysmlUndecided[]
}

/** A box a view's filter could not be evaluated for. */
export interface SysmlUndecided {
  box: string
  filter: string
  why: string
}

/**
 * A SysML view as a diagram carries it (`Diagram.sysmlViews`), for the text formats: what the
 * export writes as a `view` and the import reads back.
 */
export interface SysmlDiagramView {
  name: string
  /** The element of the diagram that owns it in the text; absent: the top of the text. */
  owner?: string
  /** The view's notation; absent: as its rendering or type says (`sysmlViewNotation`). */
  notation?: ViewNotation
  /** The elements of the diagram on it, in order. */
  exposes: string[]
  /** Of a view inside another: that view, by its index in the same list (an earlier one). */
  within?: number
  sysml: SysmlView
  /** Where it draws them, by element id. */
  places?: Record<string, DrawnBox>
}

// --- the notation: a rendering, else a standard view definition; the general view where none fits.

/** The notations the standard renderings stand for (`Views::asTreeDiagram`). */
const RENDER_NOTATION: Readonly<Record<string, string>> = tableOf({
  asTreeDiagram: 'sysmlGeneral',
  asInterconnectionDiagram: 'sysmlInterconnection',
})

/** The notations the standard view definitions stand for, by their names and short names (`StandardViewDefinitions`). */
const VIEW_DEF_NOTATION: Readonly<Record<string, string>> = tableOf({
  GeneralView: 'sysmlGeneral',
  gv: 'sysmlGeneral',
  InterconnectionView: 'sysmlInterconnection',
  iv: 'sysmlInterconnection',
  ActionFlowView: 'sysmlActionFlow',
  afv: 'sysmlActionFlow',
  StateTransitionView: 'sysmlStateTransition',
  stv: 'sysmlStateTransition',
  SequenceView: 'sysmlSequence',
  sv: 'sysmlSequence',
})

/** How a fresh text says a notation: a rendering of the standard library, else a standard view definition as the type. */
const NOTATION_RENDER: Readonly<Record<string, string>> = { sysmlInterconnection: 'Views::asInterconnectionDiagram' }
const NOTATION_VIEW_DEF: Readonly<Record<string, string>> = {
  sysmlActionFlow: 'StandardViewDefinitions::ActionFlowView',
  sysmlStateTransition: 'StandardViewDefinitions::StateTransitionView',
  sysmlSequence: 'StandardViewDefinitions::SequenceView',
}

/** The last name of a qualified name as written, unquoted: `Views::asTreeDiagram` is `asTreeDiagram`. */
const lastName = (text: string | undefined): string | undefined => {
  if (text === undefined || !/^[\w$:' ]+$/.test(text)) return undefined
  const last = text.split('::').at(-1)!.trim()
  return /^'.*'$/.test(last) ? last.slice(1, -1) : last
}

/** A notation the app has, else the general view (for a table entry of a notation the app does not draw). */
const known = (notation: string | undefined): ViewNotation | undefined => (notation === undefined ? undefined : isViewNotation(notation) ? notation : 'sysmlGeneral')

/** The notation a SysML view is drawn in: by its rendering where one fits, else by the standard view definition it is typed by, else the general view. */
export function sysmlViewNotation(sysml: { render?: string; type?: string }): ViewNotation {
  const render = lastName(sysml.render)
  const type = lastName(sysml.type)
  return known(render === undefined ? undefined : RENDER_NOTATION[render]) ?? known(type === undefined ? undefined : VIEW_DEF_NOTATION[type]) ?? 'sysmlGeneral'
}

/**
 * The rendering and type a view is written with, for its notation: as it says them while they give
 * that notation; else the notation's rendering, or its standard view definition as the type (a
 * type that is one of them taken off, another kept).
 */
export function sysmlViewWritten(sysml: SysmlView, notation: ViewNotation | undefined): { render?: string; type?: string } {
  const wanted = notation ?? 'sysmlGeneral'
  if (sysmlViewNotation(sysml) === wanted || !wanted.startsWith('sysml')) return { ...(sysml.render !== undefined && { render: sysml.render }), ...(sysml.type !== undefined && { type: sysml.type }) }
  const type = lastName(sysml.type)
  const ownType = type !== undefined && VIEW_DEF_NOTATION[type] !== undefined ? undefined : sysml.type
  const render = NOTATION_RENDER[wanted]
  const written = render === undefined ? (NOTATION_VIEW_DEF[wanted] ?? ownType) : ownType
  return { ...(render !== undefined && { render }), ...(written !== undefined && { type: written }) }
}

// --- the form of the data: what `validateWorkspace` checks. Only its form.

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const said = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value)
const texts = (value: unknown) => Array.isArray(value) && value.every((text) => typeof text === 'string' && text.trim() !== '')
const LISTS = ['filters', 'viewpoints', 'aliases', 'unmapped'] as const

/** What is wrong with a view's SysML data, in words; nothing when it is well formed. */
export function sysmlViewProblem(sysml: unknown): string | undefined {
  if (!isObject(sysml)) return 'its SysML view is no object'
  if (!(SYSML_VIEW_METACLASSES as readonly unknown[]).includes(sysml.metaclass)) return `its SysML view has an unknown metaclass: ${String(sysml.metaclass)}`
  for (const part of ['type', 'render', 'within'] as const) if (sysml[part] !== undefined && !said(sysml[part])) return `its SysML view has an empty ${part}`
  if (sysml.moved !== undefined && sysml.moved !== true) return 'its SysML view’s moved is not true'
  if (sysml.doc !== undefined && (typeof sysml.doc !== 'string' || sysml.doc.trim() === '')) return 'its SysML view has an empty doc'
  for (const part of LISTS) if (sysml[part] !== undefined && !texts(sysml[part])) return `its SysML view’s ${part} are no list of texts`
  if (sysml.undecided !== undefined && (!Array.isArray(sysml.undecided) || !sysml.undecided.every((one) => isObject(one) && said(one.box) && said(one.filter) && said(one.why)))) {
    return 'its SysML view’s undecided boxes are no list of boxes, filters and reasons'
  }
  const origin = sysml.origin
  if (origin !== undefined) {
    if (!isObject(origin) || !said(origin.source) || !Array.isArray(origin.path) || origin.path.length === 0 || !origin.path.every((index) => Number.isInteger(index) && (index as number) >= 0)) {
      return 'its SysML view has an origin that names no element'
    }
    if (origin.qualifiedName !== undefined && !said(origin.qualifiedName)) return 'its SysML view has an origin with an empty qualified name'
  }
  return undefined
}

/** A view's SysML data as the model keeps it; undefined for what is no SysML view. */
export function tidySysmlView(value: unknown): SysmlView | undefined {
  if (!isObject(value) || !(SYSML_VIEW_METACLASSES as readonly unknown[]).includes(value.metaclass)) return undefined
  const one = (text: unknown) => (typeof text === 'string' && text.replace(/\s*[\r\n]+\s*/g, ' ').trim() !== '' ? text.replace(/\s*[\r\n]+\s*/g, ' ').trim() : undefined)
  const list = (items: unknown, trim: boolean) => (Array.isArray(items) ? items.flatMap((text) => (typeof text === 'string' && text.trim() !== '' ? [trim ? text.trim() : text] : [])) : [])
  const [filters, viewpoints, aliases, unmapped] = [list(value.filters, true), list(value.viewpoints, true), list(value.aliases, true), list(value.unmapped, false)]
  const doc = typeof value.doc === 'string' && value.doc.trim() !== '' ? value.doc.trim() : undefined
  const undecided = Array.isArray(value.undecided)
    ? value.undecided.flatMap((one): SysmlUndecided[] => (isObject(one) && said(one.box) && said(one.filter) && said(one.why) ? [{ box: one.box as string, filter: one.filter as string, why: one.why as string }] : []))
    : []
  const origin = isObject(value.origin) && sysmlViewProblem({ metaclass: 'ViewUsage', origin: value.origin }) === undefined ? (structuredClone(value.origin) as unknown as SysmlOrigin) : undefined
  return {
    metaclass: value.metaclass as SysmlViewMetaclass,
    ...(one(value.type) !== undefined && { type: one(value.type) }),
    ...(one(value.render) !== undefined && { render: one(value.render) }),
    ...(one(value.within) !== undefined && { within: one(value.within) }),
    ...(value.moved === true && { moved: true as const }),
    ...(filters.length > 0 && { filters }),
    ...(viewpoints.length > 0 && { viewpoints }),
    ...(doc !== undefined && { doc }),
    ...(aliases.length > 0 && { aliases }),
    ...(origin !== undefined && { origin }),
    ...(unmapped.length > 0 && { unmapped }),
    ...(undecided.length > 0 && { undecided }),
  }
}

/** What is wrong with the SysML views a diagram carries, in words; nothing when they are well formed. */
export function sysmlDiagramViewsProblem(views: unknown, ids: ReadonlySet<string>): string | undefined {
  if (views === undefined) return undefined
  if (!Array.isArray(views)) return 'Its SysML views are no list'
  for (const view of views) {
    if (!isObject(view) || !said(view.name)) return 'A SysML view has no name'
    const called = `The SysML view ${String(view.name)}`
    if (view.owner !== undefined && !ids.has(view.owner as string)) return `${called} is owned by an unknown element: ${String(view.owner)}`
    if (view.notation !== undefined && !isViewNotation(view.notation)) return `${called} has an unknown notation: ${String(view.notation)}`
    if (!Array.isArray(view.exposes) || view.exposes.some((id) => !ids.has(id as string))) return `${called} exposes an unknown element`
    if (view.within !== undefined && (!Number.isInteger(view.within) || (view.within as number) < 0 || (view.within as number) >= views.indexOf(view))) return `${called} stands in no view before it`
    if (view.places !== undefined && !isObject(view.places)) return `${called} has places that are no boxes`
    const problem = sysmlViewProblem(view.sysml)
    if (problem) return `${called}: ${problem}`
  }
  return undefined
}

