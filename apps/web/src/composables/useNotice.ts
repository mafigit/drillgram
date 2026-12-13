import { shallowRef } from 'vue'

// What a press on Home did, said where the eye is (J165): "Copied as …", "Deleted …" with Undo.
// Not an error, so not a card in the corner (useErrors): one note at a time, at the foot of the
// page, gone by itself as a card is, or when what it was about is settled.

export interface Notice {
  id: number
  text: string
  /** A press it offers: Undo, Open. */
  action?: { label: string; run: () => unknown }
}

/** How long a note stays when nothing settles it first, in ms: as long as a card. */
export const NOTICE_STAYS = 8000

const notice = shallowRef<Notice>()
let timer: ReturnType<typeof setTimeout> | undefined
let next = 1

/** Takes a note away; with an id, only that one, not one shown since. */
export function dismissNotice(id?: number): void {
  if (id !== undefined && notice.value?.id !== id) return
  clearTimeout(timer)
  notice.value = undefined
}

/** Says what a press did. `until`: it goes when that settles, not after a while. */
export function showNotice(text: string, action?: Notice['action'], until?: Promise<unknown>): number {
  clearTimeout(timer)
  const id = next++
  notice.value = { id, text, ...(action && { action }) }
  if (until) void until.then(() => dismissNotice(id), () => dismissNotice(id))
  else timer = setTimeout(() => dismissNotice(id), NOTICE_STAYS)
  return id
}

export function useNotice() {
  return { notice, dismiss: dismissNotice }
}
