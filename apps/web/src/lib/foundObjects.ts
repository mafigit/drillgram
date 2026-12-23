import { viewTitle } from '@drillgram/model'
import type { View, Workspace } from '@drillgram/model'
import type { Found } from '@/components/ObjectSearch.vue'

/**
 * What the search looks through (J11): every box that stands on a diagram, and the diagram to go to
 * for it, in words; none for a box that is on the open one, else the first that has it.
 */
export function foundObjects(ws: Workspace, open: View): Found[] {
  const first = new Map<string, View>()
  for (const view of ws.views) for (const id of Object.keys(view.positions)) if (!first.has(id)) first.set(id, view)
  const titles = new Map<View, string>()
  const titleOf = (view: View): string => {
    // Given the one view, it looks through no others for it.
    const known = titles.get(view) ?? viewTitle({ ...ws, views: [view] }, view.id)
    titles.set(view, known)
    return known
  }
  const { positions } = open
  return ws.model.objects.flatMap(({ id, name, kind }) => {
    const here = Object.hasOwn(positions, id)
    const on = first.get(id)
    return here || on ? [{ id, name, kind, where: here ? undefined : titleOf(on!) }] : []
  })
}
