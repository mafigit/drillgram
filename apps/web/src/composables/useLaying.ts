import { ref, shallowRef, watch } from 'vue'
import type { Ref, ShallowRef } from 'vue'

/** Lines to be laid: `lay` has them laid off the page's thread; without it they are laid already. */
export interface Laying<T> {
  /**
   * The lines: at once where they are known already, else once they are laid, or none where newer
   * work overtook this one. `wanted`: whether this is still the newest work, for who asks in steps.
   */
  lay?: (wanted: () => boolean) => T | undefined | Promise<T | undefined>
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
      let answer: T | undefined
      try {
        const lines = now.lay(() => mine === asks)
        // Known already: nothing is laid, and nothing says so.
        laying.value = lines instanceof Promise
        answer = lines instanceof Promise ? await lines : lines
      } catch (error) {
        console.warn(`The layout engine could not route ${what}:`, error)
        answer = none
      }
      // A newer ask overtook this one: its answer comes.
      if (mine !== asks) return
      // Given up though nothing newer is asked: the lines there were stay, and nobody waits for others.
      if (answer) laid.value = answer
      laying.value = false
    },
    { immediate: true },
  )
  return { laid, laying }
}
