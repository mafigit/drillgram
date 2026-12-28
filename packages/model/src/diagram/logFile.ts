import type { LogEntry } from './log'
import { canonical, withoutWho } from './together/facts'
import { LOG_FILE_MEMBERS, LOG_FILE_VERSION, WORKSPACE_FILE, WorkspaceFileError, readWorkspaceFile, workspaceNameOf, writeWorkspaceFile } from './workspaceFile'

// The whole log of a workspace as a file, for a place where others write it too, such as a git
// repository: what each has is brought together with it (`bringTogether`) and written back. Version 2
// of the workspace's file (workspaceFile.ts), which is a copy for a person to keep and leaves out
// what makes no difference to the workspace. This one keeps every entry, and the same log is the
// same bytes: no time it was written at, and the fields of every object in one order, for a store may
// give them back in another (the server's `jsonb` does).
//
// One thing of an entry is not in it: `who`, the name of the account that made a change, or its address.
// The file may be public, and the name is the server's to say, which keeps it in its own log: one that
// comes from a file is not believed.
//
// What a later version has to add goes into the log, as an entry of a new kind, as `leftOut` did: this
// version keeps one it does not know, and no log with one is brought together with another that went
// its own way. So that needs no version 3. A new member beside `entries` does, for this version refuses it.

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The name as `readWorkspaceFile` gives it, but one that is read again as it is: nothing at its end where it was cut. */
const nameOf = (name: unknown): string => workspaceNameOf(name).trimEnd()

/** The file of a workspace's log: an entry a line. Throws `WorkspaceFileError` for a log with something in it that is no entry. */
export function writeLogFile(name: string, entries: readonly LogEntry[]): string {
  if (!entries.every(isObject)) throw new WorkspaceFileError('This is not a workspace of Drillgram.')
  const head = `{"format":${JSON.stringify(WORKSPACE_FILE)},"version":${LOG_FILE_VERSION},"name":${JSON.stringify(nameOf(name))},"entries":[`
  return `${head}${entries.length > 0 ? `\n${entries.map((entry) => canonical(withoutWho(entry))).join(',\n')}\n` : ''}]}\n`
}

/**
 * The name and the log a file holds, every entry of it, those this version does not know too. A file
 * somebody exported (version 1) is read as well: it is written as version 2 from then on. Throws
 * `WorkspaceFileError` for one that is no workspace, and for one that says more than would be kept.
 */
export function readLogFile(text: string): { name: string; entries: LogEntry[] } {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new WorkspaceFileError('This file is not a workspace of Drillgram: it cannot be read.')
  }
  if (!isObject(file) || file.format !== WORKSPACE_FILE || !Array.isArray(file.entries)) throw new WorkspaceFileError('This file is not a workspace of Drillgram.')
  if ((file.version !== 1 && file.version !== LOG_FILE_VERSION) || Object.keys(file).some((member) => !LOG_FILE_MEMBERS.has(member))) {
    throw new WorkspaceFileError('This workspace was saved by a newer version of Drillgram. Reload the app to get the newest one, then try again.')
  }
  if (!file.entries.every(isObject)) throw new WorkspaceFileError('This file is not a workspace of Drillgram: it holds something that is no change.')
  return { name: nameOf(file.name), entries: (file.entries as unknown as LogEntry[]).map(withoutWho) }
}

/**
 * The file of a workspace in a folder, where other programs write too. One of version 2 is kept
 * `whole`, every entry of it, and written back so; any other is an exported one, as it always was.
 */
export function readFolderFile(text: string): { name: string; entries: LogEntry[]; whole: boolean } {
  const file = readWorkspaceFile(text)
  const whole = (JSON.parse(text) as { version: number }).version === LOG_FILE_VERSION
  return { ...(whole ? readLogFile(text) : file), whole }
}

/** The file of a workspace in a folder, written `at`: whole where it was read so, or says what was left out. */
export function writeFolderFile(name: string, entries: readonly LogEntry[], { whole, at }: { whole: boolean; at: string }): string {
  return whole || entries.some((entry) => entry.type === 'leftOut') ? writeLogFile(name, entries) : writeWorkspaceFile(name, entries, at)
}
