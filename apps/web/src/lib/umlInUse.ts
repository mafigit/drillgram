import type { ViewNotation, Workspace } from '@drillgram/model'

// UML is for who asks for it (J117): its controls show only where it is in use. The app is for
// C4 and free drawing first. Agents are not the UI: the MCP tools offer UML everywhere.

/** Whether a view's notation is one of UML's: any but C4, SysML's (sysmlInUse.ts) and none. */
export function isUmlNotation(notation: ViewNotation | undefined): boolean {
  return notation !== undefined && notation.startsWith('uml')
}

/** Whether the workspace uses UML: a view in a UML notation or of an interaction, a box or a line with UML data. */
export function usesUml(ws: Workspace): boolean {
  return (
    ws.views.some((view) => isUmlNotation(view.notation) || view.interaction !== undefined) ||
    ws.model.objects.some((object) => object.uml !== undefined) ||
    ws.model.connections.some((connection) => connection.uml !== undefined)
  )
}
