import type { SmallCore } from '@drillgram/core'
import { arriving } from './coreArriving'
import { coreUrl, loadSmallCore } from '@/lib/coreFile'

// The core in Rust (packages/core), its small build, as the app loads it: once for the page, started
// with the app (main.ts) and awaited by what cannot go on without it (`coreThere`). There is no way
// round a core that does not load: the page says so and offers to try again (useCoreCard.ts).

export { CORE_LOG } from './coreFlag'
export { CoreFailed, CoreNotLoaded } from './coreArriving'
export type { CoreState } from './coreArriving'

const core = arriving(coreUrl, loadSmallCore)

/** How far the core is. */
export const coreState = core.state

/** The core broke, and what it holds is not to be relied on: who asks next gets a new one. */
export const dropCore = core.drop

/**
 * The core, once it is there: at once when it is, else when it has loaded. Throws `CoreNotLoaded`
 * when it does not load; asked again after that, it loads again.
 */
export const coreThere: () => Promise<SmallCore> = core.there

/**
 * What a worker starts a core of its own from: the page's, compiled already, so that nothing is
 * fetched again. Waits and throws as `coreThere` does.
 */
export const coreModule = core.module

/**
 * Starts loading the core, for whoever needs it later. One that does not come now is nobody's
 * trouble yet: who needs it asks again, and says so.
 */
export function startCore(): void {
  coreThere().catch(() => {})
}
