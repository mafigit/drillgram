import type { Problem } from './workspaceLog'

// How much a change may weigh (J197), and what is said of one that weighs too much. The core has the
// same numbers (packages/core/src/weight.rs); docs/agents/core.md, "The log of a workspace".

/**
 * The heaviest a change may be that is made now, in bytes of UTF-8 as JSON: the largest image a
 * drawing may hold (`LARGEST_IMAGE`, 8,000,000 characters) twice over. The server takes a little more
 * in one request (`appendLimit`, apps/server/internal/api/api.go), so it never refuses one of these
 * itself. What is in a log already may be heavier: it is read, shown and copied as ever.
 */
export const LARGEST_CHANGE = 16_000_000
/**
 * A request refused as too large that weighs less than this says that the server, or a proxy in
 * front, is not well, and is tried again: nobody means to take less. It is half of the least that a
 * common proxy takes when nothing is set (nginx, 1 MB), and a change without images is a few hundred bytes.
 */
export const LEAST_LIMIT = 512_000

/** What a log is held to: these, and less in the tests that would have to move megabytes about. */
export interface LogLimits {
  /** The heaviest change made, and the most that is sent in one request, unless one entry is more. */
  largest: number
  /** A request under this is not refused for its size. */
  least: number
}
export const LOG_LIMITS: LogLimits = { largest: LARGEST_CHANGE, least: LEAST_LIMIT }

const encoder = new TextEncoder()

/** How much something weighs as it is sent: the bytes of its JSON in UTF-8. */
export function weightOf(value: unknown): number {
  const text = JSON.stringify(value)
  return text === undefined ? 0 : encoder.encode(text).length
}

/** Said of a change that is not made because it is too large, on a card, to an agent, or where it was asked for. */
export const TOO_LARGE = 'This is too large for one change, which may be 16 MB at most. Nothing was changed. Use smaller images, or bring them in one after the other.'

/** Said on a card when a change was made and the server, or a proxy in front, does not take it. */
export const TAKEN_BACK = 'This server does not take a change as large as this one. It was taken back; what you did since is kept where it does not need it. With smaller images it may be taken.'
/** The same, when something that was done since went with it. */
export const TAKEN_BACK_WITH_MORE =
  'This server does not take a change as large as this one. It was taken back, and with it what you did since that needs it; the rest is kept. With smaller images it may be taken.'

/** Said to a guest of a shared session (J19), before the changes that went are named. */
export const NOT_TAKEN_THERE = 'The workspace of the one who shares does not take a change as large as this one. With smaller images it may be taken.'

/** What a log says of a change that weighs too much, for a card; none for its other problems. */
export function saidOfWeight(problem: Problem): string | undefined {
  if (problem === 'tooLarge') return TOO_LARGE
  if (problem === 'takenBack') return TAKEN_BACK
  return problem === 'takenBackWithMore' ? TAKEN_BACK_WITH_MORE : undefined
}

/** Said when a workspace from a file, or a copy of one, holds a change that the server does not take. */
export const HOLDS_TOO_LARGE = 'This workspace holds a change that is larger than this server takes, so nothing of it was brought here. Drillgram without a server, in the browser or in a folder, opens its file.'
