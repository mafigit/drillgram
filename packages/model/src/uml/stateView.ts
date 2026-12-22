import type { Diagram, DiagramElement, Relationship } from '../diagram/model'
import { diagramTitle, findViewInside } from '../diagram/workspace'
import type { ModelObject, View, Workspace } from '../diagram/workspace'

// A view drawn as a UML state machine (J105) as the formats that nest write it (Mermaid's
// stateDiagram-v2, PlantUML): the states on the view and, inside each composite state, the states
// on the view inside it, each in the region it stands in (the frame around it there), down to
// the last level. D2 and the picture write the view as it is drawn.

/** The top frame of a view that holds a card: a frame in a frame is part of its region. */
function regionOf(view: View, objectId: string): string | undefined {
  const groups = view.groups ?? []
  let frame = groups.find((group) => group.members.includes(objectId))
  while (frame?.parent !== undefined) {
    const parent: string = frame.parent
    frame = groups.find((group) => group.id === parent)
  }
  return frame?.name
}

/**
 * The state machine a view shows, nested: `undefined` for a view not drawn as one (its notation
 * is not `umlState`) or a flow. On the view inside a state, that state is written around its own
 * states. The relationships are all those between the states written.
 */
export function stateDiagramOfView(ws: Workspace, viewId: string): Diagram | undefined {
  const view = ws.views.find((each) => each.id === viewId)
  if (!view || view.flow || view.notation !== 'umlState') return undefined
  const placed = (on: View, id: string) => Object.hasOwn(on.positions, id)
  const elements: DiagramElement[] = []
  const written = new Set<string>()
  const write = ({ parent: _parent, icons: _icons, sources: _sources, tags: _tags, ...rest }: ModelObject, inside?: string, region?: string) => {
    written.add(rest.id)
    elements.push({ ...rest, ...(inside !== undefined && { inside }), ...(region !== undefined && { region }) })
  }
  const opened = view.scope === undefined ? undefined : ws.model.objects.find((object) => object.id === view.scope)
  const holders: ModelObject[] = []
  if (opened) {
    write(opened)
    holders.push(opened)
  } else {
    for (const object of ws.model.objects.filter((each) => placed(view, each.id))) {
      write(object)
      holders.push(object)
    }
  }
  // Level by level: what stands inside each box written, on the view inside it.
  for (let at = 0; at < holders.length; at++) {
    const holder = holders[at]!
    const inside = holder === opened ? view : findViewInside(ws, holder.id)
    if (!inside) continue
    for (const part of ws.model.objects.filter((object) => object.parent === holder.id && placed(inside, object.id) && !written.has(object.id))) {
      write(part, holder.id, regionOf(inside, part.id))
      holders.push(part)
    }
  }
  const relationships: Relationship[] = ws.model.connections
    .filter((connection) => written.has(connection.from) && written.has(connection.to))
    .map(({ id: _id, sources: _sources, ...relationship }) => relationship)
  return { level: 'context', title: diagramTitle(ws, viewId), notation: 'umlState', elements, relationships }
}
