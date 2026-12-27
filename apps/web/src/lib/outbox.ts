import type { LogEntry } from '@drillgram/model'
import type { WordedOutbox } from './unsent'

/** Where the entries of a workspace wait that the server does not have yet. */
export const outboxKey = (workspaceId: string) => `drillgram.outbox.${workspaceId}`

/**
 * The outbox of a workspace in the browser's storage: what it holds is still there after a
 * reload, so a change made a moment before is not lost, or named where it does not fit any more.
 */
export function storedOutbox(workspaceId: string, storage: Storage = window.localStorage): WordedOutbox {
  const key = outboxKey(workspaceId)
  return {
    load() {
      try {
        const kept = JSON.parse(storage.getItem(key) ?? 'null') as { after?: unknown; entries?: unknown; words?: unknown } | null
        if (kept && typeof kept.after === 'number' && Array.isArray(kept.entries)) {
          const words = typeof kept.words === 'object' && kept.words !== null ? { words: kept.words as Record<string, string> } : {}
          return { after: kept.after, entries: kept.entries as LogEntry[], ...words }
        }
      } catch {
        // Not what this wrote: nothing waits.
      }
      return undefined
    },
    save(after, entries, words = {}) {
      if (entries.length === 0) return storage.removeItem(key)
      try {
        storage.setItem(key, JSON.stringify({ after, entries, ...(Object.keys(words).length > 0 && { words }) }))
      } catch {
        // The storage is full: the entries are still on their way, only a reload would lose them.
      }
    },
  }
}
