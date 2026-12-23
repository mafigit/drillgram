import { applyEvent } from '@drillgram/model'
import type { View, Workspace, WorkspaceEvent } from '@drillgram/model'

/** What a change would do if it were made: whether it changes anything, and the view asked for as it would be then, where there is one. */
export interface Tried {
  changed: boolean
  view?: View
}
/** Tries a change on the open workspace, which stays as it is; `view`: the id of the view to see (`WorkspaceStore.tried`). */
export type TryOut = (event: WorkspaceEvent, view: string) => Tried

/** `TryOut` by the model: only where the log is the model's too, so that a page whose log is the core's loads none of it. */
export function triedOn(workspace: Workspace, event: WorkspaceEvent, view: string): Tried {
  const after = applyEvent(workspace, event)
  if (after === workspace) return { changed: false }
  const seen = after.views.find(({ id }) => id === view)
  return { changed: true, ...(seen && { view: seen }) }
}
