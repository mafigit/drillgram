import { part } from '../lib/partArriving'
import type { LogServer } from '../lib/workspaceLog'
import { seen } from './shown'
import type { HostSharing } from './shown'

/**
 * What shares a workspace under a link and joins one (sharing.ts, J19), which nobody needs to open a diagram: it
 * comes with the press that shares, or with the page a link leads to. Throws `PartNotLoaded` where it does not come.
 */
export const linkSharing = part(() => import('./sharing'))

/**
 * Sharing of a workspace this browser keeps, as `hostSharing` of sharing.ts, which comes when it is first started.
 * Until then nobody is in the session: there is nobody to tell of a change, and who comes reads the whole log.
 */
export function hostSharingLater(deps: { server: LogServer; workspace: () => string; pull: () => void }): HostSharing {
  const state = seen()
  let host: HostSharing | undefined
  /** Counts what was asked for: a start that waits for the part is none any more once it was stopped. */
  let asked = 0
  return {
    role: 'host',
    ...state,
    async start(name) {
      if (host) return host.start(name)
      if (state.state.value !== 'off') return
      const mine = ++asked
      state.state.value = 'starting'
      try {
        const { hostSharing } = await linkSharing()
        if (mine !== asked) return
        host = hostSharing(deps, state)
      } catch (failure) {
        // Stopped, or left, meanwhile: nobody waits for it.
        if (mine !== asked) return
        throw failure
      } finally {
        if (mine === asked) state.state.value = 'off'
      }
      return host.start(name)
    },
    stop() {
      asked++
      if (host) host.stop()
      else state.state.value = 'off'
    },
    point: (at) => host?.point(at),
    select: () => {},
    moved: (head) => host?.moved(head),
  }
}
