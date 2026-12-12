import { evaluateSysmlFilter, namesByName, namesIn, parseSysmlFilter } from './filters'
import { printSysml } from './cst'
import { samePlace } from './filterContext'
import { sysmlViewNotation, tidySysmlView } from '../viewData'
import type { SysmlNode } from './cst'
import type { SysmlFilterNames } from './filters'
import type { SysmlTextDocument, SysmlTextElement } from './document'
import type { SysmlViewLayout } from './layout'
import type { SysmlDiagramView, SysmlView } from '../viewData'
import type { DrawnBox } from '../../diagram/model'

// SysML v2's views read for the import (SysML 8/10, #100): a `view` or a `view def` at the top of the
// file or in a box is a view, not kept text (one inside kept text stays in it); so is one inside a
// view, a view of its own.
//
// - What it exposes are the boxes its `expose`s name: `expose a;` a, `expose a::*;` what a owns,
//   `expose a::**;` a and all in it, `expose a::*::**;` all in a; a name that is no box (the standard
//   library's) none. A filter in brackets decides which of an expose's names it brings, the view's
//   `filter`s and those of the view def it is typed by (or of a view it specializes) which of them
//   all (`filters.ts`). A name a filter cannot be evaluated for stays, noted as undecided.
// - Its type, its rendering (`render r;`), its filters (`filter …;`) and the viewpoints it
//   satisfies (`satisfy …;`, a `viewpoint` in it) are kept as written, the rest of its body as text.
// - Its places are the layout annotation's view named by its qualified name.

/** A filter of a view, ready to evaluate: its condition, how its names are found, and as it is written. */
export interface SysmlViewFilter {
  condition: SysmlNode
  names: SysmlFilterNames
  text: string
}

/** The text of a filter condition, without the brackets of one after an expose. */
const filterText = (condition: SysmlNode) => printSysml(condition).trim().replace(/^\[\s*/, '').replace(/\s*\]$/, '')

/** Whether an element is a SysML view. */
export function isSysmlViewElement(element: SysmlTextElement): boolean {
  return element.metaclass === 'ViewUsage' || element.metaclass === 'ViewDefinition'
}

/**
 * Whether an element is an unnamed view inside a view that says nothing but `expose`s: a subview
 * (`View::subviews`), typed by `View` alone, so none of the view's filters, own or of its view def,
 * applies to what it exposes. The app reads it as a part of the view around it: what it exposes is
 * on that view. The export writes one for a box added by hand that the view's filters leave out.
 */
export function isExposingSubview(element: SysmlTextElement): boolean {
  return (
    element.metaclass === 'ViewUsage' &&
    element.owner !== undefined &&
    isSysmlViewElement(element.owner) &&
    element.name === undefined &&
    element.shortName === undefined &&
    element.references.length === 0 &&
    element.members.every((member) => member.metaclass === 'Expose')
  )
}

/** The unnamed views inside a view that only expose (`isExposingSubview`). */
export function exposingSubviews(view: SysmlTextElement): SysmlTextElement[] {
  return view.members.filter(isExposingSubview)
}

/** The elements an `expose` exposes, in the order of the text. */
export function exposedBy(document: SysmlTextDocument, expose: SysmlTextElement): SysmlTextElement[] {
  const reference = expose.references.find((one) => one.role === 'import')
  const target = reference === undefined ? undefined : document.resolve(reference)
  if (target === undefined || expose.import === undefined) return []
  const all = (element: SysmlTextElement): SysmlTextElement[] => element.members.flatMap((member) => [member, ...all(member)])
  const { namespace, recursive } = expose.import
  if (!namespace) return recursive ? [target, ...all(target)] : [target]
  return recursive ? all(target) : target.members
}

/** The filters of a view in the text: its own `filter`s, then those of the views and view defs it is typed by or specializes. */
export function viewFiltersOf(document: SysmlTextDocument, view: SysmlTextElement): SysmlViewFilter[] {
  return [...ownFilters(document, view), ...inheritedFilters(document, view)]
}

/** A view's own `filter`s, as written in its body. */
export function ownFilters(document: SysmlTextDocument, view: SysmlTextElement): SysmlViewFilter[] {
  return view.members.flatMap((member) => {
    if (member.metaclass !== 'ElementFilter') return []
    const condition = member.node.children.find((child): child is SysmlNode => !('text' in child) && child.kind === 'FilterCondition')
    return condition === undefined ? [] : [{ condition, names: namesIn(document, member), text: filterText(condition) }]
  })
}

/** The filters a view takes from the views and view defs of the file it is typed by or specializes, however far up. */
export function inheritedFilters(document: SysmlTextDocument, view: SysmlTextElement): SysmlViewFilter[] {
  const seen = new Set<SysmlTextElement>([view])
  const found: SysmlViewFilter[] = []
  const visit = (at: SysmlTextElement) => {
    for (const reference of at.references) {
      if (reference.role !== 'typing' && reference.role !== 'specialization' && reference.role !== 'subsetting') continue
      const general = document.resolve(reference)
      if (general === undefined || seen.has(general) || !isSysmlViewElement(general)) continue
      seen.add(general)
      found.push(...ownFilters(document, general))
      visit(general)
    }
  }
  visit(view)
  return found
}

/** Filters written apart from the text (a form, a tool), each as written after `filter`; one that does not read is left out. */
export function filtersOfTexts(document: SysmlTextDocument, texts: readonly string[]): SysmlViewFilter[] {
  const names = namesByName(document)
  return texts.flatMap((text) => {
    const condition = parseSysmlFilter(text)
    return condition === undefined ? [] : [{ condition, names, text }]
  })
}

/** An element an expose brings past its filters, and, where a filter could not be evaluated for it, which and why. */
export interface SysmlShown {
  element: SysmlTextElement
  undecided?: { filter: string; why: string }
}

/** What a view's filters say of an element: left out, or kept, and undecided where one of them could not be evaluated. */
export function filtered(document: SysmlTextDocument, element: SysmlTextElement, filters: readonly SysmlViewFilter[]): SysmlShown | undefined {
  let undecided: SysmlShown['undecided']
  for (const filter of filters) {
    const verdict = evaluateSysmlFilter(document, filter.condition, element, filter.names)
    if ('kept' in verdict) {
      if (!verdict.kept) return undefined
    } else undecided ??= { filter: filter.text.replace(/\s+/g, ' '), why: verdict.undecided }
  }
  return { element, ...(undecided !== undefined && { undecided }) }
}

/** The elements an `expose` brings onto a view: those its filter in brackets and the view's filters keep. */
export function shownBy(document: SysmlTextDocument, expose: SysmlTextElement, filters: readonly SysmlViewFilter[]): SysmlShown[] {
  const own = (expose.import?.filters ?? []).map((condition) => ({ condition, names: namesIn(document, expose), text: filterText(condition) }))
  return exposedBy(document, expose).flatMap((element) => filtered(document, element, [...own, ...filters]) ?? [])
}

/** A `doc` of no name and no language, as the view's data keeps it: a comment after `doc`. */
export function isPlainDoc(member: SysmlTextElement): boolean {
  return member.metaclass === 'Documentation' && /^doc\s*\/\*/.test(member.text)
}

/** An alias the view's data keeps: `alias Eng for Car::engine;`, with no short name and no body. */
export function isPlainAlias(member: SysmlTextElement): boolean {
  return member.metaclass === 'Alias' && /^alias\s+[^<{;]+\sfor\s[^{;]+;$/.test(member.text)
}

/** An alias as the view's data keeps it, after `alias`: `Eng for Car::engine`. */
export function aliasText(member: SysmlTextElement): string {
  return member.text.replace(/^alias\s+/, '').replace(/\s*;$/, '')
}

/** What a view's body says, as `SysmlView` keeps it, and the `expose`s in it. */
function viewData(element: SysmlTextElement, origin: SysmlView['origin']): { sysml: SysmlView; exposes: SysmlTextElement[] } {
  const filters: string[] = []
  const viewpoints: string[] = []
  const aliases: string[] = []
  const unmapped: string[] = []
  const exposes: SysmlTextElement[] = []
  let render: string | undefined
  const doc = element.members.find((member) => member.metaclass === 'Documentation')
  for (const member of element.members) {
    const text = member.text
    if (member.metaclass === 'Expose') exposes.push(member)
    else if (member === doc && doc.annotation?.body !== undefined && doc.annotation.body.trim() !== '' && isPlainDoc(doc)) continue
    else if (isPlainAlias(member)) aliases.push(aliasText(member))
    // A view inside it is a view of its own (`within`), or, unnamed with only exposes, a part of it.
    else if (isSysmlViewElement(member)) continue
    else if (member.metaclass === 'ElementFilter') filters.push(text.replace(/^filter\s+/, '').replace(/\s*;$/, ''))
    else if (member.metaclass === 'SatisfyRequirementUsage' || member.metaclass === 'ViewpointUsage') viewpoints.push(text)
    else if (member.metaclass === 'RenderingUsage' && member.membership === 'render' && render === undefined && member.members.length === 0 && /^render\s[^{]*;$/.test(text)) {
      render = text.replace(/^render\s+/, '').replace(/\s*;$/, '')
    } else unmapped.push(text)
  }
  // A view's type is the view def it is typed by; a view def's, the one it specializes.
  const typing = element.references.find((reference) => reference.role === (element.metaclass === 'ViewDefinition' ? 'specialization' : 'typing'))
  const sysml = tidySysmlView({
    metaclass: element.metaclass,
    type: typing?.text,
    render,
    filters,
    viewpoints,
    doc: doc !== undefined && isPlainDoc(doc) ? doc.annotation?.body : undefined,
    aliases,
    origin,
    unmapped,
  })!
  return { sysml, exposes }
}

/**
 * A view of the text as the diagram carries it, with the element ids the reading gave: its owner,
 * the boxes it exposes and where the layout annotation places them.
 */
export function readSysmlView(
  document: SysmlTextDocument,
  element: SysmlTextElement,
  path: number[],
  source: string,
  idOf: (element: SysmlTextElement) => string | undefined,
  layout: readonly SysmlViewLayout[],
  context: SysmlTextDocument = document,
): SysmlDiagramView {
  const { sysml } = viewData(element, { source, path, ...(element.qualifiedName !== undefined && { qualifiedName: element.qualifiedName }) })
  // Its filters evaluated in the text read with the other texts of the workspace (`withContext`), on the same elements.
  const at = samePlace(document, element, context) ?? element
  const where = at === element ? document : context
  const filters = viewFiltersOf(where, at)
  const ids: string[] = []
  const named = new Map<string, string>()
  const undecided: NonNullable<SysmlView['undecided']> = []
  // The exposes of an unnamed view inside it meet none of its filters (`isExposingSubview`).
  const exposes = at.members.filter((member) => member.metaclass === 'Expose')
  const brought = [...exposes.map((expose) => ({ expose, filters })), ...exposingSubviews(at).flatMap((subview) => subview.members.map((expose) => ({ expose, filters: [] })))]
  for (const { expose, filters } of brought) {
    for (const shown of shownBy(where, expose, filters)) {
      const own = samePlace(where, shown.element, document)
      const id = own === undefined ? undefined : idOf(own)
      if (id === undefined || own === undefined) continue
      if (own.qualifiedName !== undefined) named.set(own.qualifiedName, id)
      if (ids.includes(id)) continue
      ids.push(id)
      if (shown.undecided !== undefined) undecided.push({ box: id, ...shown.undecided })
    }
  }
  if (undecided.length > 0) sysml.undecided = undecided
  const rows = element.qualifiedName === undefined ? [] : (layout.find((view) => view.view === element.qualifiedName)?.boxes ?? [])
  const places: Record<string, DrawnBox> = {}
  for (const row of rows) {
    const id = named.get(row.element)
    if (id !== undefined && !Object.hasOwn(places, id)) places[id] = { x: row.x, y: row.y, width: row.width, height: row.height }
  }
  // A view inside a view is of the box the outermost one stands in.
  let around = element.owner
  while (around !== undefined && isSysmlViewElement(around)) around = around.owner
  const owner = around === undefined ? undefined : idOf(around)
  return {
    name: element.name ?? element.effectiveName ?? element.shortName ?? 'view',
    ...(owner !== undefined && { owner }),
    notation: sysmlViewNotation(sysml),
    exposes: ids,
    sysml,
    ...(Object.keys(places).length > 0 && { places }),
  }
}
