import type { RouteLocationNormalizedLoaded } from 'vue-router'

/**
 * Address of a view, in the workspace that is open (`route`): its Overview is the workspace's
 * own address. In a shared session (`/s/<room>#<key>`) the workspace is the session's, and every
 * address of it keeps the session's key: a reload joins again with it.
 */
export function viewPathOf(route: Pick<RouteLocationNormalizedLoaded, 'params' | 'hash'>, viewId: string, rootViewId: string): string {
  const { params, hash } = route
  if (params.room === undefined) {
    const base = `/w/${encodeURIComponent(String(params.workspace ?? ''))}`
    return viewId === rootViewId ? base : `${base}/view/${encodeURIComponent(viewId)}`
  }
  const base = `/s/${encodeURIComponent(String(params.room))}`
  return `${viewId === rootViewId ? base : `${base}/view/${encodeURIComponent(viewId)}`}${hash}`
}
