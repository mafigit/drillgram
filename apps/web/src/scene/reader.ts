import { LINE_COLOURS } from '@drillgram/model'
import type { LineColour, TagGroup, Workspace } from '@drillgram/model'

// What the reader chose that changes what a view shows (#112): not a change of the workspace, the
// reader's own (composables/useTagLens.ts keeps it in this browser).

/**
 * How the reader looks at the tags of a workspace (J12): the tags focused on (only boxes with one
 * of them are shown), the tags hidden (boxes with one are not shown) and the perspective, a group
 * of tags whose tag every card shows.
 */
export interface TagLens {
  focus: string[]
  hidden: string[]
  perspective?: string
}

/** Whether the lens leaves a box out: it has none of the tags focused on, or one that is hidden. */
export function hiddenByLens(lens: TagLens, tags: readonly string[] | undefined, known: ReadonlySet<string>): boolean {
  const has = new Set(tags ?? [])
  const focus = lens.focus.filter((id) => known.has(id))
  if (focus.length > 0 && !focus.some((id) => has.has(id))) return true
  return lens.hidden.some((id) => known.has(id) && has.has(id))
}

/** The ids of every tag of a workspace. */
export function knownTags(ws: Workspace): Set<string> {
  return new Set((ws.tags ?? []).flatMap((group) => group.tags.map((tag) => tag.id)))
}

/** The boxes the reader's focus and hidden tags leave out, on every view (J12). */
export function hiddenOf(ws: Workspace, lens: TagLens): Set<string> {
  if (lens.focus.length === 0 && lens.hidden.length === 0) return new Set<string>()
  const known = knownTags(ws)
  return new Set(ws.model.objects.filter((o) => hiddenByLens(lens, o.tags, known)).map((o) => o.id))
}

/** The colour of each tag of a group under a perspective: the line colours in turn, by its place in the group. */
export function tagColour(group: TagGroup, tagId: string): LineColour {
  const at = Math.max(0, group.tags.findIndex((tag) => tag.id === tagId))
  return LINE_COLOURS[(at + 4) % LINE_COLOURS.length]!
}
