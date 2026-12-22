import { onBeforeUnmount, ref } from 'vue'
import { CORE_LOG, CoreNotLoaded } from '../lib/core'
import { showError } from './useErrors'

/**
 * What a page that opens a workspace does when the core did not load: a card says why, with "Try
 * again". `open`: the page's way to open it, taken again. The card goes when it is pressed, and
 * with the page.
 */
export function useCoreCard(open: () => void) {
  /** The workspace is not open because the core did not load: what the page itself says and offers. */
  const missing = ref(false)
  let close = () => {}
  onBeforeUnmount(() => close())

  let needsNewPage = false
  function tryAgain() {
    close()
    missing.value = false
    if (needsNewPage) location.reload()
    else open()
  }
  return {
    missing,
    tryAgain,
    /** Says so, where that is why the workspace did not open. */
    isMissing(failure: unknown): boolean {
      if (!CORE_LOG || !(failure instanceof CoreNotLoaded)) return false
      needsNewPage = failure.needsNewPage
      missing.value = true
      close = showError(failure.message, { label: 'Try again', press: tryAgain })
      return true
    },
  }
}
