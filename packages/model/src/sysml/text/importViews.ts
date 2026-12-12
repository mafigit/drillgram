import { sysmlViewNotation, tidySysmlView } from '../viewData'
import type { SysmlTextDocument, SysmlTextElement } from './document'
import type { SysmlViewLayout } from './layout'
import type { SysmlDiagramView, SysmlView } from '../viewData'
import type { DrawnBox } from '../../diagram/model'

// SysML v2's views read for the import (SysML 8/10, #100): a `view` or a `view def` at the top of the
// file or in a box is a view, not kept text (one inside kept text stays in it).
//
// - What it exposes are the boxes its `expose`s name: `expose a;` a, `expose a::*;` what a owns,
//   `expose a::**;` a and all in it, `expose a::*::**;` all in a; a name that is no box (the standard
//   library's) none. A filter in brackets is kept in the text, not applied.
// - Its type, its rendering (`render r;`), its filters (`filter …;`) and the viewpoints it
//   satisfies (`satisfy …;`, a `viewpoint` in it) are kept as written, the rest of its body as text.
// - Its places are the layout annotation's view named by its qualified name.

/** Whether an element is a SysML view. */
export function isSysmlViewElement(element: SysmlTextElement): boolean {
  return element.metaclass === 'ViewUsage' || element.metaclass === 'ViewDefinition'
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

/** What a view's body says, as `SysmlView` keeps it, and the `expose`s in it. */
function viewData(element: SysmlTextElement, origin: SysmlView['origin']): { sysml: SysmlView; exposes: SysmlTextElement[] } {
  const filters: string[] = []
  const viewpoints: string[] = []
  const unmapped: string[] = []
  const exposes: SysmlTextElement[] = []
  let render: string | undefined
  for (const member of element.members) {
    const text = member.text
    if (member.metaclass === 'Expose') exposes.push(member)
    else if (member.metaclass === 'ElementFilter') filters.push(text.replace(/^filter\s+/, '').replace(/\s*;$/, ''))
    else if (member.metaclass === 'SatisfyRequirementUsage' || member.metaclass === 'ViewpointUsage') viewpoints.push(text)
    else if (member.metaclass === 'RenderingUsage' && member.membership === 'render' && render === undefined && member.members.length === 0 && /^render\s[^{]*;$/.test(text)) {
      render = text.replace(/^render\s+/, '').replace(/\s*;$/, '')
    } else unmapped.push(text)
  }
  const typing = element.references.find((reference) => reference.role === 'typing')
  const sysml = tidySysmlView({
    metaclass: element.metaclass,
    type: typing?.text,
    render,
    filters,
    viewpoints,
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
): SysmlDiagramView {
  const { sysml, exposes } = viewData(element, { source, path, ...(element.qualifiedName !== undefined && { qualifiedName: element.qualifiedName }) })
  const ids: string[] = []
  for (const expose of exposes) {
    for (const exposed of exposedBy(document, expose)) {
      const id = idOf(exposed)
      if (id !== undefined && !ids.includes(id)) ids.push(id)
    }
  }
  const named = new Map<string, string>()
  for (const exposed of exposes.flatMap((expose) => exposedBy(document, expose))) {
    const id = idOf(exposed)
    if (id !== undefined && exposed.qualifiedName !== undefined) named.set(exposed.qualifiedName, id)
  }
  const rows = element.qualifiedName === undefined ? [] : (layout.find((view) => view.view === element.qualifiedName)?.boxes ?? [])
  const places: Record<string, DrawnBox> = {}
  for (const row of rows) {
    const id = named.get(row.element)
    if (id !== undefined && !Object.hasOwn(places, id)) places[id] = { x: row.x, y: row.y, width: row.width, height: row.height }
  }
  const owner = element.owner === undefined ? undefined : idOf(element.owner)
  return {
    name: element.name ?? element.effectiveName ?? element.shortName ?? 'view',
    ...(owner !== undefined && { owner }),
    notation: sysmlViewNotation(sysml),
    exposes: ids,
    sysml,
    ...(Object.keys(places).length > 0 && { places }),
  }
}
