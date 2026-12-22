import { onBeforeUnmount, shallowRef } from 'vue'
import { CORE_LOG, CoreFailed } from '../lib/core'
import { CHANGE_REFUSED, CannotRead, CoreBroke } from '../lib/coreLog'
import type { Problem } from '../lib/workspaceLog'
import { showError } from './useErrors'

/**
 * What a page that opens a workspace does when it cannot because of the core, or no longer can: a card
 * says why, with "Try again". The card goes when it is pressed, and with the page. `open`: the
 * page's way to open the workspace, taken again; `leave`: closes the editor, for what is changed in it
 * once the log is over would be kept nowhere.
 */
export function useCoreCard(open: () => void, leave: () => void) {
  /** Why the workspace is not open, where that is the core: what the page itself says and offers. */
  const missing = shallowRef<CoreFailed>()
  let close = () => {}
  onBeforeUnmount(() => close())

  let needsNewPage = false
  /** What an earlier try came to counts no more. */
  function anew() {
    close()
    missing.value = undefined
  }
  function tryAgain() {
    anew()
    if (needsNewPage) location.reload()
    else open()
  }
  /** Says so, where that is why the workspace did not open. */
  function isMissing(failure: unknown): boolean {
    if (!CORE_LOG || !(failure instanceof CoreFailed)) return false
    needsNewPage = failure.needsNewPage
    missing.value = failure
    close = showError(failure.message, { label: 'Try again', press: tryAgain })
    return true
  }
  return {
    missing,
    anew,
    tryAgain,
    isMissing,
    /** Says what the open log told, where that is the core's: a change it did not make, or that the log goes on no more. */
    isOfCore(problem: Problem): boolean {
      if (!CORE_LOG) return false
      if (problem === 'refused') showError(CHANGE_REFUSED)
      else if (problem === 'unreadable' || problem === 'broken') {
        leave()
        isMissing(problem === 'broken' ? new CoreBroke() : new CannotRead())
      } else return false
      return true
    },
  }
}
