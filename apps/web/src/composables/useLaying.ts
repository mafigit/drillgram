import { ref, shallowRef, watch } from 'vue'
import type { Ref, ShallowRef } from 'vue'

/** Lines to be laid: `lay` has them laid off the page's thread; without it they are laid already. */
export interface Laying<T> {
  /** The lines, or none where a newer ask overtook this one before it was laid. */
  lay?: () => Promise<T | undefined>
}

/**
 * The lines the worker laid last, for the newest `work`, and whether they are being laid anew.
 * Until the worker answers they stay as they were. Where it fails there are none: the lines then
 * run from card to card with one bend at most, not around other cards. `what`: what was to be
 * laid, for the message about it.
 */
export function useLaying<T>(work: () => Laying<T> | undefined, none: T, what: string): { laid: Readonly<ShallowRef<T>>; laying: Readonly<Ref<boolean>> } {
  const laid = shallowRef(none)
  const laying = ref(false)
  let asks = 0
  watch(
    work,
    async (now) => {
      const mine = ++asks
      if (!now?.lay) {
        laying.value = false
        return
      }
      laying.value = true
      let answer: T | undefined
      try {
        answer = await now.lay()
      } catch (error) {
        console.warn(`The layout engine could not route ${what}:`, error)
        answer = none
      }
      // A newer ask overtook this one: its answer comes.
      if (mine !== asks || !answer) return
      laid.value = answer
      laying.value = false
    },
    { immediate: true },
  )
  return { laid, laying }
}
