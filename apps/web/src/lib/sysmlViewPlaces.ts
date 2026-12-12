import { sysmlPlaces } from './sysmlPlaces'
import type { SysmlArrange } from './sysmlPlaces'
import type { Diagram, DiagramElement, Size } from '@drillgram/model'

// Where the boxes of SysML v2's views go (SysML 8/10, J146): on each view the boxes it exposes, as
// on any view of an imported text (`sysmlPlaces`): where the layout annotation places them, the rest
// arranged by the layout engine among themselves, with the lines between them, beside the placed ones.

/** Each SysML view of an imported text with a place for every box it exposes. */
export async function sysmlViewPlaces(diagram: Diagram, sizeOf: (element: DiagramElement) => Size, arrange: SysmlArrange): Promise<Diagram['sysmlViews']> {
  if (diagram.sysmlViews === undefined) return undefined
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  const views: NonNullable<Diagram['sysmlViews']> = []
  for (const view of diagram.sysmlViews) {
    // The boxes it exposes, each a card of its own on it, and the lines between them.
    const shown = new Set(view.exposes)
    const elements = view.exposes.flatMap((id) => {
      const element = byId.get(id)
      return element === undefined ? [] : [{ ...element, inside: undefined }]
    })
    const relationships = diagram.relationships.filter((line) => shown.has(line.from) && shown.has(line.to))
    const places = await sysmlPlaces({ ...diagram, elements, relationships, sysmlViews: undefined }, view.places ?? {}, sizeOf, arrange)
    views.push({ ...view, places: { ...view.places, ...places } })
  }
  return views
}
