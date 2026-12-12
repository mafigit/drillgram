import type { ViewNotation, Workspace } from '@drillgram/model'

// SysML v2 is for who asks for it (SysML 1/10, as J117 for UML): its controls show only where it
// is in use, on a view in its notation or on a box or line with `sysml` data. Agents are not the
// UI: the MCP tools offer SysML everywhere.

/** Whether a view's notation is SysML's: the general view, the interconnection view (SysML 4/10), the action flow and the state transition views (SysML 6/10), the sequence view (SysML 7/10). */
export function isSysmlNotation(notation: ViewNotation | undefined): boolean {
  return notation === 'sysmlGeneral' || notation === 'sysmlInterconnection' || notation === 'sysmlActionFlow' || notation === 'sysmlStateTransition' || notation === 'sysmlSequence'
}

/** Whether the workspace uses SysML: a view in its notation, a box or a line with SysML data. */
export function usesSysml(ws: Workspace): boolean {
  return (
    ws.views.some((view) => isSysmlNotation(view.notation)) ||
    ws.model.objects.some((object) => object.sysml !== undefined) ||
    ws.model.connections.some((connection) => connection.sysml !== undefined)
  )
}
