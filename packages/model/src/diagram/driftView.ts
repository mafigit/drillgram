import { findViewInside } from './workspace'
import type { Workspace } from './workspace'

/** The view a container that a Compose file has and the box lacks is added on (`composeDrift`): the first view inside the box. */
export function driftView(ws: Workspace, boxId: string): string {
  return findViewInside(ws, boxId)?.id ?? `inside-${boxId}`
}
