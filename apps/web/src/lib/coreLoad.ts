import { loadCore } from '@drillgram/core'
import { canonical, firstDifference } from '@drillgram/core/canonical'
import coreUrl from '@drillgram/core/core.wasm?url'
import { besideCore } from './coreBeside'

/** Loads the core and puts it beside the model; one that does not load is an error of its own. */
export async function loadCoreBeside(): Promise<void> {
  try {
    besideCore({ ...(await loadCore(fetch(coreUrl))), canonical, firstDifference })
  } catch (error) {
    console.error('The core did not load:', error)
  }
}
