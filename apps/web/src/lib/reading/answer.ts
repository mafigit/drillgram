// What reading a file answers (#114): what it read, or why not in words fit for the person (and
// for an agent), with whether a format refused it. A worker posts it; a session with no page
// (session/readers.ts) reads in place and gets the same answer. One file a format, so a worker's
// chunk holds its own reader alone.

export type ReadAnswer<R> = { read: R } | { error: string; format?: true }

/** What was read, or the error the answer says, as the page's readers reject with it. */
export function readOf<R>(answer: ReadAnswer<R>): R {
  if ('read' in answer) return answer.read
  const error = new Error(answer.error)
  if (answer.format) error.name = 'DiagramFormatError'
  throw error
}

/** An error's message, whatever was thrown. */
export const said = (error: unknown) => (error instanceof Error ? error.message : String(error))
