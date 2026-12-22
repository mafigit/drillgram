import { loadSmallCore } from '@drillgram/core'
import { canonical, firstDifference } from '@drillgram/core/canonical'
import coreUrl from '@drillgram/core/small.wasm?url'
import { besideCore } from './coreBeside'

/** How long after a load cut off by leaving the page is still there because it stays. */
const STAYS = 5000

/**
 * The page is being left: the browser cuts off what it still loads, WebKit with an error the page
 * lives long enough to hear (J170 on the tablet, reloaded as the core was on its way).
 */
let leaving = false
addEventListener('beforeunload', () => (leaving = true))

/** Loads the core's small build and puts it beside the model; one that does not load is an error of its own. */
export async function loadCoreBeside(): Promise<void> {
  try {
    besideCore({ ...(await loadSmallCore(fetch(coreUrl))), canonical, firstDifference })
  } catch (error) {
    if (!leaving) return console.error('The core did not load:', error)
    // Nothing is wrong with the core. A page that stays all the same loads it again.
    setTimeout(() => {
      leaving = false
      void loadCoreBeside()
    }, STAYS)
  }
}
