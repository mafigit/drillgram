import { ref, watch } from 'vue'
import type { Ref } from 'vue'
import type { TagLens } from '../scene/reader'

export type { TagLens } from '../scene/reader'

const KEY = 'drillgram.tagLens.'

/**
 * The reader's lens on the tags of a workspace (`TagLens`, scene/reader.ts): kept in this browser
 * alone for the workspace `of` names, as the lock (J66), on every view until switched off.
 */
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
