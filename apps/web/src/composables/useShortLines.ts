import { ref, watch } from 'vue'
import type { Ref } from 'vue'

const KEY = 'drillgram.shortLines'

/**
 * Whether Arrange puts short lines before TALA's levels and rows of alike cards (J131). Kept in
 * this browser alone, for every workspace.
 */
export function useShortLines(): Ref<boolean> {
  let kept = false
  try {
    kept = window.localStorage.getItem(KEY) === '1'
  } catch {
    // No storage (a private window): the choice lasts as long as the page.
  }
  const on = ref(kept)
  watch(on, (now) => {
    try {
      if (now) window.localStorage.setItem(KEY, '1')
      else window.localStorage.removeItem(KEY)
    } catch {
      // As above.
    }
  }, { flush: 'sync' })
  return on
}
