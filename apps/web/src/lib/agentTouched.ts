import type { Workspace } from '@drillgram/model'
import { ownOf } from '@drillgram/model'

/**
 * The cards and lines a change of an agent touched on a view (J7): boxes and relationships that
 * are new or changed, and cards that moved there. The editor rings them a moment.
 */
export function touchedBy(before: Workspace, after: Workspace, viewId: string): Set<string> {
  const touched = new Set<string>()
  const objects = new Map(before.model.objects.map((object) => [object.id, object]))
  for (const object of after.model.objects) if (objects.get(object.id) !== object) touched.add(object.id)
  const connections = new Map(before.model.connections.map((connection) => [connection.id, connection]))
  for (const connection of after.model.connections) if (connections.get(connection.id) !== connection) touched.add(connection.id)
  const was = before.views.find((view) => view.id === viewId)?.positions ?? {}
  for (const [id, at] of Object.entries(after.views.find((view) => view.id === viewId)?.positions ?? {})) {
    const then = ownOf(was, id)
    if (!then || then.x !== at.x || then.y !== at.y) touched.add(id)
  }
  return touched
}
