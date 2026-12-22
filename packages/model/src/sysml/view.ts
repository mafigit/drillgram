import { DiagramFormatError } from '../diagram/model'
import { cardSize, findViewInside, ownSize, viewTitle } from '../diagram/workspace'
import { sysmlSequencesOf } from './sequence'
import type { Diagram, DiagramElement, DrawnBox, Relationship } from '../diagram/model'
import type { ModelObject, View, Workspace } from '../diagram/workspace'
import { sysmlViewsOf, withSysmlContext } from './views'
import { isInherited, ownEnd } from './inherited'
import { put } from '../own'

// A view as SysML v2 text writes it (SysML 3/10, J142): the boxes on it with everything inside them,
// nested, and each where the view it stands on draws it. In SysML v2 the model is the text and its
// owners hold their members, so the export of a view is the model under its boxes, not only what
// the view shows; an imported text is written whole, with the boxes of it the view no longer shows.

/**
 * The open view as a diagram for `sysmlFormat`: the boxes placed on it, and every box of the text
 * imported onto it (`SysmlSource.view`), with all that stands in them (`ModelObject.parent`), an
 * owner before its members (`inside`); the connections between any two of them; that text
 * (`sysmlSource`); and the place of each box on the view it stands on (`layout`): the view inside
 * its owner, or this one. Its title names the view.
 */
export function sysmlDiagramOfView(ws: Workspace, viewId: string): Diagram {
  const view = ws.views.find((one) => one.id === viewId)
  if (view === undefined) throw new DiagramFormatError(`Unknown view: ${viewId}`)
  const source = ws.sysmlSources?.find((one) => one.view === viewId)
  const placed = (on: View | undefined, id: string) => on !== undefined && Object.hasOwn(on.positions, id)
  // What a part has from its definition (J152) is the model's, not the text's: never written.
  const objects = ws.model.objects.filter((object) => !isInherited(object))
  const wanted = new Set(objects.filter((object) => placed(view, object.id) || (source !== undefined && object.sysml?.origin?.source === source.id)).map((object) => object.id))
  // And all that stands in them.
  const byParent = new Map<string, ModelObject[]>()
  for (const object of objects) if (object.parent !== undefined) byParent.set(object.parent, [...(byParent.get(object.parent) ?? []), object])
  for (const id of [...wanted]) {
    const todo = [id]
    while (todo.length > 0) {
      for (const child of byParent.get(todo.pop()!) ?? []) {
        if (wanted.has(child.id)) continue
        wanted.add(child.id)
        todo.push(child.id)
      }
    }
  }
  const inSet = (object: ModelObject) => object.parent !== undefined && wanted.has(object.parent)
  const elements: DiagramElement[] = []
  const boxes: Record<string, DrawnBox> = {}
  const add = (object: ModelObject) => {
    const on = inSet(object) ? findViewInside(ws, object.parent!) : view
    elements.push({
      id: object.id,
      kind: object.kind,
      name: object.name,
      ...(object.description !== undefined && { description: object.description }),
      ...(object.technology !== undefined && { technology: object.technology }),
      ...(object.external === true && { external: true }),
      ...(object.instances !== undefined && { instances: object.instances }),
      ...(object.shape !== undefined && { shape: object.shape }),
      ...(object.fill !== undefined && { fill: object.fill }),
      ...(object.icons !== undefined && object.icons.length > 0 && { icons: [...object.icons] }),
      ...(inSet(object) && { inside: object.parent }),
      ...(object.sysml !== undefined && { sysml: object.sysml }),
      // The switch of the box around the view inside it (J96), where it is switched.
      ...(findViewInside(ws, object.id)?.enclosing !== undefined && { viewEnclosing: findViewInside(ws, object.id)!.enclosing }),
    })
    if (on !== undefined && placed(on, object.id)) put(boxes, object.id, { ...on.positions[object.id]!, ...(ownSize(object) ?? cardSize(on, object.id)) })
    for (const child of byParent.get(object.id) ?? []) if (wanted.has(child.id)) add(child)
  }
  for (const object of objects) if (wanted.has(object.id) && !inSet(object)) add(object)
  // A line that ends on what a part inherits ends, in the text, on the part its chain starts from.
  const byId = new Map(ws.model.objects.map((object) => [object.id, object]))
  const end = (id: string) => ownEnd(ws, id, byId)
  const relationships: Relationship[] = ws.model.connections
    .filter((connection) => !isInherited(connection) && wanted.has(end(connection.from)) && wanted.has(end(connection.to)))
    .map((connection) => ({
      from: end(connection.from),
      to: end(connection.to),
      ...(connection.label !== undefined && { label: connection.label }),
      ...(connection.technology !== undefined && { technology: connection.technology }),
      ...(connection.colour !== undefined && { colour: connection.colour }),
      ...(connection.line !== undefined && { line: connection.line }),
      ...(connection.sysml !== undefined && { sysml: connection.sysml }),
    }))
  // SysML v2's views (SysML 8/10): those of the text imported here, and the SysML views of its scope and its boxes.
  const sysmlViews = sysmlViewsOf(ws, view, wanted, source)
  // The sequence views whose lifelines it writes (SysML 7/10): their messages, in their order.
  const referred = sysmlSequencesOf(ws, wanted)
  return {
    level: 'context',
    title: viewTitle(ws, viewId),
    ...(view.notation !== undefined && { notation: view.notation }),
    elements,
    relationships,
    ...(Object.keys(boxes).length > 0 && { layout: { boxes, lines: [] } }),
    // With the other texts of the workspace, where its views' filters find names too (#103).
    ...(source !== undefined && { sysmlSource: withSysmlContext(ws, source) }),
    ...(sysmlViews.length > 0 && { sysmlViews }),
    ...(Object.keys(referred).length > 0 && { referred }),
  }
}
