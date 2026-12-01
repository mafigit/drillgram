import { ref, watch } from 'vue'
import type { Ref } from 'vue'
import { LINE_COLOURS } from '@drillgram/model'
import type { LineColour, TagGroup, Workspace } from '@drillgram/model'

const KEY = 'drillgram.tagLens.'

/**
 * How the reader looks at the tags of a workspace (J12): the tags focused on (only boxes with one
 * of them are shown), the tags hidden (boxes with one are not shown) and the perspective, a group
 * of tags whose tag every card shows. Not a change of the workspace: the reader's own, as the lock
 * (J66), kept in this browser alone for the workspace `of` names, on every view until switched off.
 */
export interface TagLens {
  focus: string[]
  hidden: string[]
  perspective?: string
}

export function useTagLens(of: string): Ref<TagLens> {
  const key = KEY + of
  let kept: TagLens = { focus: [], hidden: [] }
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? 'null') as Partial<TagLens> | null
    const ids = (list: unknown) => (Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [])
    if (saved && typeof saved === 'object') {
      kept = { focus: ids(saved.focus), hidden: ids(saved.hidden), ...(typeof saved.perspective === 'string' && { perspective: saved.perspective }) }
    }
  } catch {
    // No storage (a private window), or nothing that reads: as long as the page lasts.
  }
  const lens = ref<TagLens>(kept)
  watch(
    lens,
    (now) => {
      try {
        if (now.focus.length === 0 && now.hidden.length === 0 && now.perspective === undefined) window.localStorage.removeItem(key)
        else window.localStorage.setItem(key, JSON.stringify(now))
      } catch {
        // As above.
      }
    },
    { deep: true, flush: 'sync' },
  )
  return lens
}

/** Whether the lens leaves a box out: it has none of the tags focused on, or one that is hidden. */
export function hiddenByLens(lens: TagLens, tags: readonly string[] | undefined, known: ReadonlySet<string>): boolean {
  const has = new Set(tags ?? [])
  const focus = lens.focus.filter((id) => known.has(id))
  if (focus.length > 0 && !focus.some((id) => has.has(id))) return true
  return lens.hidden.some((id) => known.has(id) && has.has(id))
}

/** The colour of each tag of a group under a perspective: the line colours in turn, by its place in the group. */
export function tagColour(group: TagGroup, tagId: string): LineColour {
  const at = Math.max(0, group.tags.findIndex((tag) => tag.id === tagId))
  return LINE_COLOURS[(at + 4) % LINE_COLOURS.length]!
}

/** The ids of every tag of a workspace. */
export function knownTags(ws: Workspace): Set<string> {
  return new Set((ws.tags ?? []).flatMap((group) => group.tags.map((tag) => tag.id)))
}
