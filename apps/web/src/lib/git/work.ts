import type { GitRow } from '../browserDatabase'
import { FieldError, GitFailure } from './failure'
import type { Code } from './failure'
import { hostOf } from './hosts'
import { Ended, placeOf, Taken } from './kept'
import { fetched, sync } from './sync'
import type { SyncDeps } from './sync'

// What the page has its worker do (workers/gitSync.worker.ts): all that talks to a host, and all that reads a
// whole log or file. Each is asked once, and answered as data.

type Kept = Pick<GitRow, 'repository' | 'branch' | 'file'>

export type Asked =
  | { do: 'sync'; workspace: string }
  /** Whether a workspace may be kept there with this token. */
  | { do: 'check'; place: Kept; token: string }
  /** The file as it is now. */
  | { do: 'file'; place: Kept; token: string }

/** `GitFailure` as data. */
export interface Why {
  code: Code
  words: string
  wait?: number
  stops: boolean
}

export type Said =
  | { went: 'well'; text?: string }
  /** `noted`: it is kept with the workspace already. */
  | { went: 'wrong'; why: Why; noted?: boolean }
  | { went: 'field'; field: FieldError['field']; message: string }
  /** It is not connected any more. */
  | { went: 'ended' }
  /** Another workspace is kept in the file. */
  | { went: 'taken' }

export const whyOf = ({ code, words, wait, stops }: GitFailure): Why => ({ code, words, stops, ...(wait !== undefined && { wait }) })

export async function work(deps: SyncDeps, asked: Asked): Promise<Said> {
  try {
    if (asked.do === 'sync') {
      const failed = await sync(deps, asked.workspace)
      return failed ? { went: 'wrong', why: whyOf(failed.failure), noted: failed.noted } : { went: 'well' }
    }
    if (!deps.online()) throw new GitFailure('offline')
    const host = hostOf(placeOf(asked.place), { token: asked.token, fetch: deps.fetch, signal: deps.signal, now: deps.now })
    if (asked.do === 'check') {
      await host.check()
      return { went: 'well' }
    }
    const { text } = await fetched(await deps.core(), host, await host.tip())
    if (text === undefined) throw new GitFailure('gone')
    return { went: 'well', text }
  } catch (failure) {
    if (failure instanceof Ended) return { went: 'ended' }
    if (failure instanceof Taken) return { went: 'taken' }
    if (failure instanceof FieldError) return { went: 'field', field: failure.field, message: failure.message }
    if (!(failure instanceof GitFailure)) console.error('A repository was not asked.', failure)
    return { went: 'wrong', why: whyOf(failure instanceof GitFailure ? failure : new GitFailure('failed')) }
  }
}
