import type { SysmlViewLayout } from './text/layout'
import type { SysmlTree, SysmlTreeNode } from './tree'
import type { SysmlDiagramView } from './viewData'
import { ownOf } from '../own'

// Where SysML v2's views draw the boxes they expose (SysML 8/10), as rows of the layout annotation
// (SysML 3/10): a view by its qualified name, the name of the box that owns it and its own; by what
// stays the same through a rename where the import notes the layout (`byIdentity`): the element
// it was read from, else the box that owns it and its name.

export function sysmlViewLayouts(views: readonly SysmlDiagramView[] | undefined, tree: SysmlTree, nameOf: (node: SysmlTreeNode) => string | undefined, byIdentity: boolean): SysmlViewLayout[] {
  const all = views ?? []
  /** A view's qualified name: past the views it stands in (`within`) to the box that owns it. */
  const qualified = (view: SysmlDiagramView): string | undefined => {
    const around = view.within === undefined ? undefined : all[view.within]
    if (around !== undefined) {
      const name = qualified(around)
      return name === undefined ? undefined : `${name}::${view.name}`
    }
    const owner = view.owner === undefined ? undefined : tree.nodes.get(view.owner)
    const ownerName = owner === undefined ? undefined : nameOf(owner)
    if (view.owner !== undefined && ownerName === undefined) return undefined
    return ownerName === undefined ? view.name : `${ownerName}::${view.name}`
  }
  return all.flatMap((view) => {
    const origin = view.sysml.origin
    const name = byIdentity && origin !== undefined ? `${origin.source}@${origin.path.join('.')}` : qualified(view)
    if (name === undefined) return []
    const boxes = view.exposes.flatMap((id) => {
      const node = tree.nodes.get(id)
      const place = ownOf(view.places, id)
      const element = node === undefined ? undefined : nameOf(node)
      return place === undefined || element === undefined ? [] : [{ element, x: place.x, y: place.y, width: place.width, height: place.height }]
    })
    return boxes.length > 0 ? [{ view: name, boxes }] : []
  })
}
