// Why a workspace was not brought together with its file, and what a person reads of it: the codes and,
// where it is the same, the words of the server (apps/server/internal/gitsync/words.go).

/** What a person reads of each. HOST is the host's name, WAIT how long it asks to wait. */
const SENTENCES = {
  offline: 'This browser is offline. The workspace is synced once there is a connection again.',
  noAnswer: 'HOST did not answer.',
  later: 'HOST asks not to be asked again before WAIT.',
  notLetIn: 'HOST does not take the token any more. Give a new one.',
  mayNotRead: 'HOST does not let the token read the repository. Give one that may read and write its files.',
  mayNotWrite: 'HOST does not let the token write to the repository. Give one that may.',
  moved: 'The repository has moved. Disconnect, and connect again with its new address.',
  noRepository: 'HOST has no such repository, or the token may not see it.',
  noBranch: 'The repository has no such branch.',
  notAFile: 'In the repository there is no file at this path, but something else.',
  tooLarge: "This is too large: a workspace's file may have 32 MB, and a host may take less.",
  tooLong: 'It took too long, and was given up.',
  gone: 'The file is not in the repository any more. It is not written anew: bring it back there, or disconnect.',
  unreadable: 'The file in the repository cannot be read.',
  another: 'This file is another workspace.',
  taken: 'Another workspace of this browser is kept in this file already.',
  apart: 'The file and this workspace went apart, and cannot be brought together.',
  refused: 'HOST did not take the change.',
  unsure: 'HOST did not say whether it took the change. It is looked up at the next try.',
  busy: 'Others wrote to the repository or the workspace each time. It is tried again.',
  git: 'HOST answered in a way that is not understood.',
  full: 'This browser has no room left for what came from the repository. Make some, then sync again. Nothing is lost.',
  noLocks: 'This browser cannot keep two tabs from syncing at once (Web Locks), so nothing is synced. Take a newer one.',
  notLoaded: 'A part of Drillgram did not load. Check the connection, then sync again.',
  updated: 'Drillgram was updated since this page was opened. Load the page again to go on syncing.',
  failed: 'Something went wrong in Drillgram.',
}

export type Code = keyof typeof SENTENCES

/** The most characters shown of what somebody else wrote. */
const LONGEST_WORDS = 500

/** One line to show of what somebody else wrote, without what would steer a screen, and not a long one; as the server's `fit`. */
export function fit(words: string): string {
  const letters = [...words.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()]
  return letters.length > LONGEST_WORDS ? `${letters.slice(0, LONGEST_WORDS - 1).join('')}…` : letters.join('')
}

/** Why a sync did not come through. It is kept, and shown (`say`). */
export class GitFailure extends Error {
  /** `words`: the other side's own, or a name in its file; of `unreadable` they are ours. */
  readonly words: string
  /** Seconds the host asks to be left alone. */
  readonly wait: number | undefined
  /** Trying again changes nothing until a person does something. */
  readonly stops: boolean

  constructor(
    readonly code: Code,
    words = '',
    { wait, stops = false }: { wait?: number; stops?: boolean } = {},
  ) {
    super(code)
    this.words = fit(words)
    this.wait = wait
    this.stops = stops
  }
}

/** `GitFailure` as data. */
export interface Why {
  code: Code
  words: string
  wait?: number
  stops: boolean
}

export const whyOf = ({ code, words, wait, stops }: GitFailure): Why => ({ code, words, stops, ...(wait !== undefined && { wait }) })

/**
 * The same, said to be of the browser where that knows of no connection. It is asked only after something
 * failed: a browser may say so and be wrong (behind some VPNs), and would never sync.
 */
export function orOffline(failure: GitFailure, online: boolean): GitFailure {
  return !online && ['noAnswer', 'notLoaded'].includes(failure.code) ? new GitFailure('offline') : failure
}

/** The most seconds a host is believed that asks to be left alone: a clock may be wrong. */
export const LONGEST_WAIT = 86_400

/** What was typed cannot be used: which field, and why. */
export class FieldError extends Error {
  constructor(
    readonly field: 'repository' | 'branch' | 'file' | 'token',
    message: string,
  ) {
    super(message)
  }
}

/** How long that is, for a person. */
function duration(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  const hours = Math.ceil(minutes / 60)
  return `${hours} hour${hours === 1 ? '' : 's'}`
}

/** A failure in a sentence. `wait`: the seconds left that the host asked for. */
export function say(code: string, words: string, host: string, wait = 0): string {
  if (code === 'another' && words !== '') return `This file is another workspace, "${words}".`
  if (code === 'later' && wait <= 0) return `${host} asked to be left alone for a while. It is tried again.`
  return (SENTENCES[code as Code] ?? SENTENCES.failed).replace('HOST', () => host).replace('before WAIT', `for ${duration(wait)}`)
}
