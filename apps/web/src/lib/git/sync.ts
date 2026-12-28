import type { BroughtNotice, LogEntry } from '@drillgram/model'
import type { TogetherCore } from '@drillgram/core/together'
import { tellGit } from '../browserDatabase'
import type { Databases } from '../browserDatabase'
import { fit, GitFailure, orOffline } from './failure'
import { hostOf, LARGEST_FILE } from './hosts'
import type { Host, Tip } from './hosts'
import { begin, bring, done, Ended, failed, headOf, logOf, placeOf, settle, Stale, stillOwn, syncedFile } from './kept'
import type { Job, OwnLog, Synced } from './kept'

// One sync of a workspace and its file (J200): what the branch has, the log, the two brought together by the
// core's rule, and each written where it lacks something. What the server does in internal/gitsync/sync.go,
// but the other way round: on a device what the repository has goes first, and what is left out is its own.
//
// The log is written before the file. Closed after that, the next sync finds a file that lacks something and
// writes it; what the rule told once it does not tell again. A file written and not noted is found as it is.

/** How often a sync begins again as somebody else was faster. */
const ROUNDS = 5
/** How many of what was left out or written over a notice names. Its title counts all. */
const LONGEST_LIST = 100

export interface SyncDeps {
  kept: Databases
  /** The rule; asked for when there is something to bring together. */
  core: () => Promise<TogetherCore>
  fetch: (input: string, init?: RequestInit) => Promise<Response>
  /** Ends the sync: it takes too long. */
  signal: AbortSignal
  now: () => number
  online: () => boolean
}

/** What the branch has: no text where there is no file yet. */
interface Theirs {
  tip: Tip
  text?: string
  version?: string
  name?: string
  entries: LogEntry[]
}

/** Why a sync did not come through. `noted`: it is kept with the workspace; not where the browser keeps nothing any more. */
export interface Failed {
  failure: GitFailure
  noted: boolean
}

/**
 * Brings a workspace and its file together now, and notes how it went: nothing where it came through. Throws
 * `Ended` where there is nothing to sync any more.
 */
export async function sync(deps: SyncDeps, workspace: string): Promise<Failed | undefined> {
  let run: string | undefined
  try {
    const job = await begin(deps.kept, workspace)
    run = job.run
    // One that broke off right behind the log told nobody.
    const brought = await settle(deps.kept, workspace)
    if (brought !== undefined) tellGit({ workspace, brought })
    await done(deps.kept, job, await together(deps, job), deps.now())
    return undefined
  } catch (failure) {
    if (failure instanceof Ended) throw failure
    if (!(failure instanceof GitFailure)) console.error('A workspace was not synced with its repository.', failure)
    const why = orOffline(failure instanceof GitFailure ? failure : new GitFailure(deps.signal.aborted ? 'tooLong' : 'failed'), deps.online())
    try {
      await failed(deps.kept, workspace, why, deps.now(), run)
      return { failure: why, noted: true }
    } catch (unnoted) {
      if (unnoted instanceof Ended) throw unnoted
      return { failure: why, noted: false }
    }
  }
}

async function together(deps: SyncDeps, job: Job): Promise<Synced> {
  const { kept } = deps
  const { row } = job
  const host = hostOf(placeOf(row), { token: job.token, fetch: deps.fetch, signal: deps.signal, now: deps.now })
  const first = row.syncedAt === undefined
  const known: Tip = { ...(row.commit !== undefined && { commit: row.commit }), ...(row.etag !== undefined && { etag: row.etag }) }
  let tip = await host.tip(first ? undefined : known)

  // Most of the time nothing is new.
  if (!first && tip.commit === row.commit) {
    const { head, name } = await headOf(kept, job)
    if (head === row.head && name === row.name) return { head, place: { ...tip, ...(row.version !== undefined && { version: row.version }) } }
  }

  const core = await deps.core()
  const last = first ? undefined : await syncedFile(kept, job)
  const synced = last === undefined ? undefined : read(core, last).entries
  let there: Theirs | undefined
  for (let round = 0; round < ROUNDS; round++) {
    if (!there) {
      if (round > 0) tip = await host.tip(tip)
      there = tip.commit === row.commit && last !== undefined && row.version !== undefined ? { tip, text: last, version: row.version, ...read(core, last) } : await fetched(core, host, tip)
    }
    if (there.text === undefined && !first) throw new GitFailure('gone')
    const was = await logOf(kept, job)
    let brought: { log: OwnLog; entries: readonly LogEntry[]; writes: boolean }
    try {
      brought = await intoTheLog(deps, core, job, was, there, synced)
    } catch (failure) {
      // Somebody works on the workspace: with what they did, once more.
      if (failure instanceof Stale) continue
      throw failure
    }
    const { log, entries, writes } = brought
    // A new name is a change of ours; one that is only another there is not, or two devices would write it in turns.
    const renamed = row.name !== undefined && row.name !== log.name
    const result: Synced = { head: log.head, name: log.name, place: { ...there.tip, version: there.version }, text: there.text }
    if (!writes && !renamed) return result
    const name = renamed || there.name === undefined ? log.name : there.name
    const text = write(core, name, entries)
    // What is sent is this one's to send: not once disconnected.
    await stillOwn(kept, job)
    const pushed = await host.write({ text, message: `${there.text === undefined ? 'Add' : 'Update'} ${fit(name)}`, follows: there.version })
    if (pushed !== 'movedOn') return { ...result, place: pushed, text }
    there = undefined
  }
  throw new GitFailure('busy')
}

/** What a commit has of the file. */
export async function fetched(core: TogetherCore, host: Host, tip: Tip): Promise<Theirs> {
  const { text, version } = tip.commit === undefined ? {} : await host.read(tip.commit)
  return text === undefined ? { tip, entries: [] } : { tip, text, ...(version !== undefined && { version }), ...read(core, text) }
}

/** Reads a file. One that others wrote is refused as a whole where anything in it cannot be read. */
export function read(core: TogetherCore, text: string): { name: string; entries: LogEntry[] } {
  const said = core.logFile.read(text)
  if ('refused' in said) throw new GitFailure('unreadable', said.refused)
  if ('unported' in said) throw new GitFailure('unreadable', 'The file holds something this version cannot read: half a sign, a number too large, or values too deep in others.')
  return { name: said.name, entries: said.entries as LogEntry[] }
}

/** The file of a log. */
function write(core: TogetherCore, name: string, entries: readonly LogEntry[]): string {
  const said = core.logFile.write(name, entries)
  if (!('text' in said)) throw new Error(`The log was not written as a file: ${JSON.stringify(said)}`)
  if (new TextEncoder().encode(said.text).length > LARGEST_FILE) throw new GitFailure('tooLarge')
  return said.text
}

/** Brings the two together and writes into the log what it lacks. Gives the log as it is then, what the file is to hold, and whether it lacks something. */
async function intoTheLog({ kept, now }: SyncDeps, core: TogetherCore, job: Job, was: OwnLog, there: Theirs, synced: LogEntry[] | undefined) {
  const own = was.rows.map((row) => row.entry as LogEntry)
  if (there.text === undefined) return { log: was, entries: own, writes: true }
  const both = core.bringTogether(there.entries, own, synced)
  if ('unported' in both) throw new GitFailure('unreadable', 'The file holds a change this version does not know.')
  if (!both.fits) {
    if (both.misfit.reason === 'unreadable') throw new GitFailure('unreadable', 'The file holds a change this version does not know.')
    throw both.misfit.reason === 'noSharedStart' ? new GitFailure('another', there.name) : new GitFailure('apart')
  }
  if (!both.write.second) return { log: was, entries: both.entries, writes: both.write.first }
  // Made before anything is written: what is left out goes nowhere without them.
  const notice = both.leftOut.length + both.overwritten.length === 0 ? undefined : told(core, own, both)
  const copy = notice?.open === undefined ? undefined : write(core, was.name, own)
  const log = await bring(kept, job, was, { entries: both.entries, ...(notice && { notice: { says: notice, ...(copy !== undefined && { copy }) } }) }, now())
  tellGit({ workspace: job.workspace, brought: log.head })
  return { log, entries: both.entries, writes: both.write.first }
}

const WORDLESS: BroughtNotice = {
  title: 'Changes were left out or written over',
  says: 'This version cannot say which. The copy of this workspace as it was has all of them.',
  leftOut: [],
  open: 'Open as a workspace',
}

/** What a person is told, short enough to be shown: what is named in it others wrote, as many and as long as they like. */
function told(core: TogetherCore, own: readonly LogEntry[], both: Parameters<TogetherCore['broughtNotice']>[1]): BroughtNotice | undefined {
  let notice: BroughtNotice | undefined
  try {
    notice = core.broughtNotice(own, both, true)
  } catch (failure) {
    console.error('What a repository brought is not told in words.', failure)
    return WORDLESS
  }
  if (!notice) return undefined
  // A change it has no words for: that something was left out is told all the same.
  if (!notice.title) return WORDLESS
  const { leftOut, overwritten } = notice
  return {
    ...notice,
    leftOut: leftOut.slice(0, LONGEST_LIST).map(({ entry, says, why }) => ({ entry: fit(entry), says: fit(says ?? ''), why: fit(why) })),
    ...(overwritten && { overwritten: { title: overwritten.title, says: overwritten.says.slice(0, LONGEST_LIST).map(fit) } }),
  }
}
