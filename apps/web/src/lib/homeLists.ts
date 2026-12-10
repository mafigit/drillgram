import type { SpaceRef, WorkspaceInfo } from './api'

// The lists of Home (J132), from the workspaces the server lists: pure, so that the page only
// shows them.

/** How Browse sorts. */
export type Sort = 'opened' | 'name' | 'created'
export const SORTS: readonly { id: Sort; name: string }[] = [
  { id: 'opened', name: 'Last opened' },
  { id: 'name', name: 'Name' },
  { id: 'created', name: 'Created' },
]

/** Whose workspaces Browse shows: anybody's, the user's own, or those of one owner by name. */
export type OwnerFilter = { anyone: true } | { you: true } | { owner: string }

const time = (at: string | null) => (at === null ? -Infinity : Date.parse(at))
const byName = (a: WorkspaceInfo, b: WorkspaceInfo) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || a.id.localeCompare(b.id)
const newest = (a: WorkspaceInfo, b: WorkspaceInfo) => time(b.createdAt) - time(a.createdAt) || byName(a, b)

/** The one opened last first; those never opened after them, the newest first. */
export function recent(workspaces: readonly WorkspaceInfo[]): WorkspaceInfo[] {
  return [...workspaces].sort((a, b) => {
    if (a.openedAt !== null && b.openedAt !== null) return time(b.openedAt) - time(a.openedAt) || byName(a, b)
    if (a.openedAt !== null || b.openedAt !== null) return a.openedAt === null ? 1 : -1
    return newest(a, b)
  })
}

export function sorted(workspaces: readonly WorkspaceInfo[], sort: Sort): WorkspaceInfo[] {
  if (sort === 'opened') return recent(workspaces)
  return [...workspaces].sort(sort === 'name' ? byName : newest)
}

/** The user's own: those they own. */
export const isYours = (workspace: WorkspaceInfo) => workspace.role === 'owner'

/** The owners of the workspaces shared with the user, by name, each once. */
export function otherOwners(workspaces: readonly WorkspaceInfo[]): string[] {
  const names = workspaces.flatMap((workspace) => (!isYours(workspace) && workspace.owner ? [workspace.owner] : []))
  return [...new Set(names)].sort((a, b) => a.localeCompare(b))
}

export function ownedBy(workspaces: readonly WorkspaceInfo[], filter: OwnerFilter): WorkspaceInfo[] {
  if ('anyone' in filter) return [...workspaces]
  if ('you' in filter) return workspaces.filter(isYours)
  return workspaces.filter((workspace) => !isYours(workspace) && workspace.owner === filter.owner)
}

/** Which space's workspaces Browse shows (J133): any, those in none, or those of one space by its id. */
export type SpaceFilter = { any: true } | { none: true } | { space: string }

/** The spaces the workspaces are in, each once, by name. */
export function spacesOf(workspaces: readonly WorkspaceInfo[]): SpaceRef[] {
  const found = new Map<string, SpaceRef>()
  for (const { space } of workspaces) if (space && !found.has(space.id)) found.set(space.id, { id: space.id, name: space.name })
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || a.id.localeCompare(b.id))
}

export function inSpace(workspaces: readonly WorkspaceInfo[], filter: SpaceFilter): WorkspaceInfo[] {
  if ('any' in filter) return [...workspaces]
  if ('none' in filter) return workspaces.filter((workspace) => !workspace.space)
  return workspaces.filter((workspace) => workspace.space?.id === filter.space)
}

/** Text as a search compares it: without case and without accents. */
const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/** The workspaces with the words typed somewhere in their name, the one opened last first. Nothing for nothing typed. */
export function matching(workspaces: readonly WorkspaceInfo[], typed: string): WorkspaceInfo[] {
  const wanted = folded(typed.trim())
  if (wanted === '') return []
  return recent(workspaces.filter((workspace) => folded(workspace.name).includes(wanted)))
}

/** The starred ones, the one opened last first. */
export const favourites = (workspaces: readonly WorkspaceInfo[]) => recent(workspaces.filter((workspace) => workspace.starred))

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * When a workspace was opened last, in words, as of `now`: "Opened just now", "Opened 5 minutes
 * ago", "Opened yesterday", "Opened on 3 Mar 2026"; "Not opened yet" for one never opened. A time
 * after `now` (the server's clock is ahead of the browser's) is just now.
 */
export function openedSaid(at: string | null, now: number): string {
  if (at === null) return 'Not opened yet'
  const ago = now - Date.parse(at)
  if (ago < MINUTE) return 'Opened just now'
  if (ago < HOUR) return `Opened ${plural(Math.floor(ago / MINUTE), 'minute')} ago`
  if (ago < DAY) return `Opened ${plural(Math.floor(ago / HOUR), 'hour')} ago`
  if (ago < 2 * DAY) return 'Opened yesterday'
  if (ago < 7 * DAY) return `Opened ${Math.floor(ago / DAY)} days ago`
  return `Opened on ${day.format(new Date(at))}`
}
