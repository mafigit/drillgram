import type { Answer } from '../browserServer'
import { forget, GIT, GIT_COPIES, GIT_NOTICES, GIT_TOKENS, got, hearGit, LOG, openBoth, rowsAfter, tellGit, WORKSPACES } from '../browserDatabase'
import type { Databases, GitRow, NoticeRow } from '../browserDatabase'
import { goodBranch, goodFile, parseRepository } from './address'
import { FieldError, GitFailure, LONGEST_WAIT, orOffline, say, whyOf } from './failure'
import { Connected, disconnect, Ended, failed, LONGEST, LONGEST_RETRY, note as noteChange, noticesOf, NoToken, placeOf, prepare, QUIET, rowOf, settle, sweep, tokenOf, waits, within, workspaceOf } from './kept'
import type { Stands } from './kept'
import type { Why } from './failure'
import type { Asked, Said } from './work'

// Workspaces kept in a repository, as the page has them (J200): what is asked under `/workspaces/:id/git`,
// in the words of the server (apps/server/internal/api/git.go), and when each is synced. The work itself is a
// worker's (work.ts), one at a time, and one tab's: whoever holds the workspace's lock.

/** The longest a sync may take, and any other question to a host. */
const SYNC_WITHIN = 5 * 60_000
const ASK_WITHIN = 45_000
/** How long the answer to "Sync now" waits for the sync, which goes on after it. */
const ANSWERS_WITHIN = 25_000
/** How long "Disconnect" takes at most: the tab that syncs ends at once, and longer takes only one that the browser has put to sleep. It may have a store of the browser's too, which answers nobody then. */
const ENDS_WITHIN = 10_000
/** How long a token that was never connected with is kept. */
const TOKEN_LIFE = 7 * 24 * 60 * 60_000

export interface PageDeps {
  storage: IDBFactory
  /** Has a worker do it, and gives it up after so many ms. Always answers; at once, and with the worker gone, where it `ends`. */
  ask: (asked: Asked, within: number, ends?: AbortSignal) => Promise<Said>
  /** `navigator.locks`; not every browser has them. */
  locks: Pick<LockManager, 'request' | 'query'> | undefined
  now: () => number
  online: () => boolean
  visible: () => boolean
  /** Calls back when the page becomes visible, or the browser is online again, until the function it gives is called. */
  on: (event: 'visible' | 'online', then: () => void) => () => void
}

/** Why a sync is asked for: a person does, its time has come, the page is looked at again, or the browser is online again. */
type Reason = 'asked' | 'due' | 'visible' | 'online'

/** What another connection, or another moment, may mend. */
const OF_THE_LINE = ['offline', 'noAnswer', 'unsure', 'notLoaded']

const says = (status: number, error: string, more: object = {}): Answer => ({ status, data: { error, ...more } })
const NOT_THERE = says(404, 'There is no such workspace.')
const NOT_IN_GIT = says(404, 'This workspace is not connected with a repository.')
const UNSEEN = says(409, 'A sync left something out that you have not seen yet. Look at it, then disconnect.')
const ASLEEP = says(503, 'Another tab is syncing this workspace and does not answer. Look at that tab, or close it, then disconnect.')
const NO_COPY = says(404, 'The copy of the workspace is not there any more.')

const lockOf = (workspace: string) => `drillgram-git:${workspace}`

export interface GitPage {
  answer: (method: string, workspace: string, rest: string[], body?: unknown) => Promise<Answer>
  /** Syncs what is due from now on, until `stop`. */
  start: () => void
  /** Finishes what was broken off, and takes away what is kept of workspaces that are gone. */
  tidy: () => Promise<void>
  stop: () => void
}

export function gitPage({ storage, ask, locks, now, online, visible, on }: PageDeps): GitPage {
  /** What went wrong and could not be kept, as the browser keeps nothing any more: known to this page alone. */
  const unkept = new Map<string, { why: Why; since: number; tries: number; nextAt: number }>()
  /** The syncs this page waits for or does. */
  const under = new Map<string, { asked: boolean; went: Promise<Said>; ends: AbortController }>()
  let before: Promise<unknown> = Promise.resolve()

  async function using<T>(work: (kept: Databases) => Promise<T>): Promise<T> {
    const kept = await openBoth(storage)
    try {
      return await work(kept)
    } finally {
      kept.workspaces.close()
      kept.git.close()
    }
  }
  /** Reads what is kept of git. */
  const reading = <T>(stores: string[], work: (transaction: IDBTransaction) => Promise<T>): Promise<T> => using(({ git }) => within(git, 'readonly', stores, work))
  const row = (workspace: string) => reading([GIT], (transaction) => rowOf(transaction, workspace))
  const there = (workspace: string) => using((kept) => workspaceOf(kept, workspace))

  /** Has a worker do it. One whose file did not come says nothing of the connection itself. */
  async function asked(what: Asked, within: number, ends?: AbortSignal): Promise<Said> {
    const said = await ask(what, within, ends)
    return said.went === 'wrong' ? { ...said, why: whyOf(orOffline(new GitFailure(said.why.code, said.why.words, said.why), online())) } : said
  }

  // --- When ---

  /** When a workspace is to be synced by itself; never before it is connected, and where a person has to act first. */
  function dueAt({ row }: Stands): number | undefined {
    if (row.syncedAt === undefined || row.nextAt === undefined) return undefined
    // Nobody looks, and nothing waits to go out.
    if (!visible() && row.waitingSince === undefined) return undefined
    // Later than a sync ever says it: the clock was put back since.
    const at = row.nextAt > now() + (row.until === undefined ? LONGEST_RETRY : LONGEST_WAIT * 1000) ? now() : row.nextAt
    return Math.max(at, unkept.get(row.workspace)?.nextAt ?? 0)
  }

  function wanted(stands: Stands | undefined, reason: Reason): boolean {
    if (!stands) return false
    if (reason === 'asked') return true
    const { row } = stands
    const due = dueAt(stands)
    if (due === undefined) return false
    if (due <= now()) return true
    if (reason === 'due' || row.until !== undefined) return false
    if (reason === 'online' && OF_THE_LINE.includes(unkept.get(row.workspace)?.why.code ?? row.error?.code ?? '')) return true
    return row.tries === 0 && now() - row.syncedAt! >= QUIET
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  let planned = 0
  let stops: (() => void)[] | undefined

  /** Every workspace in git; what was changed in one and noted by nobody is noted first. */
  async function looked(kept: Databases): Promise<Stands[]> {
    const all = await sweep(kept)
    const noted = await Promise.all(all.map((one) => noteChange(kept, one, now()).catch(() => false)))
    return noted.includes(true) ? sweep(kept) : all
  }

  /** Begins what is due, or what the reason makes so, and comes again when the next one is. */
  async function plan(reason: Reason = 'due'): Promise<void> {
    if (!stops) return
    const mine = ++planned
    const all = await using(looked).catch((): Stands[] => [])
    if (!stops) return
    for (const one of all) if (!under.has(one.row.workspace) && wanted(one, reason)) void sync(one.row.workspace, reason)
    if (mine !== planned) return
    clearTimeout(timer)
    const next = all.flatMap((one) => (under.has(one.row.workspace) ? [] : [dueAt(one) ?? Infinity]))
    timer = setTimeout(() => void plan(), Math.min(LONGEST, Math.max(0, Math.min(...next) - now())))
  }

  /** It was changed in some tab. Where this is not noted it goes out with the next sync that is due. */
  async function changed(workspace: string): Promise<void> {
    // When it was changed, not when the databases are open: the time it goes out counts from here.
    const at = now()
    await using((kept) => waits(kept, workspace, at)).catch(() => {})
    await plan()
  }

  // --- A sync ---

  function sync(workspace: string, reason: Reason): Promise<Said> {
    const one = under.get(workspace)
    if (one) {
      one.asked ||= reason === 'asked'
      return one.went
    }
    const ends = new AbortController()
    const mine = { asked: reason === 'asked', went: undefined as unknown as Promise<Said>, ends }
    const told = new Promise<void>((resolve) => ends.signal.addEventListener('abort', () => resolve()))
    under.set(workspace, mine)
    mine.went = alone(workspace, async (): Promise<Said> => {
      // Another tab may have done it while this one waited for the lock.
      const stands = (await using(sweep)).find(({ row }) => row.workspace === workspace)
      if (!wanted(stands, mine.asked ? 'asked' : reason)) return { went: 'well' }
      const turn = Promise.race([before, told]).then((): Said | Promise<Said> => (ends.signal.aborted ? { went: 'ended' } : asked({ do: 'sync', workspace }, SYNC_WITHIN, ends.signal)))
      before = Promise.all([before, turn])
      const said = await turn
      if (said.went === 'wrong' && !said.noted) await note(workspace, said.why)
      else unkept.delete(workspace)
      return said
    })
      .catch(async (failure: unknown): Promise<Said> => {
        console.error('A workspace was not synced with its repository.', failure)
        const why: Why = { code: failure instanceof GitFailure ? failure.code : 'failed', words: '', stops: false }
        await note(workspace, why)
        return { went: 'wrong', why }
      })
      .finally(() => {
        under.delete(workspace)
        tellGit({ workspace, stands: true })
        void plan()
      })
    return mine.went
  }

  async function alone<T>(workspace: string, does: () => Promise<T>): Promise<T> {
    if (!locks) throw new GitFailure('noLocks')
    return (await locks.request(lockOf(workspace), does)) as T
  }

  /** Ends a sync under way, in whichever tab, and does this once it is over: nothing of it is written after that, and none begins before this is done. */
  function ended<T>(workspace: string, then: () => Promise<T>): Promise<T> {
    // Its last transaction may still be on its way as its worker is gone: this one comes after it.
    const over = async () => {
      await using(({ workspaces }) => within(workspaces, 'readwrite', [WORKSPACES, LOG], async () => {}))
      return then()
    }
    under.get(workspace)?.ends.abort()
    // Without locks nothing is synced. The lock is asked for first: a sync that begins from here on waits for this.
    const done = locks ? alone(workspace, over) : over()
    tellGit({ workspace, stands: true, ends: true })
    return done
  }

  /** Keeps why a sync did not come through; in the page alone where the browser keeps nothing any more. */
  async function note(workspace: string, why: Why): Promise<void> {
    try {
      await using((kept) => failed(kept, workspace, new GitFailure(why.code, why.words, why), now()))
      unkept.delete(workspace)
    } catch (failure) {
      if (failure instanceof Ended) return void unkept.delete(workspace)
      const { tries, since } = unkept.get(workspace) ?? { tries: 0, since: now() }
      unkept.set(workspace, { why, since, tries: tries + 1, nextAt: now() + Math.min(QUIET * 2 ** (tries + 1), LONGEST_RETRY) })
    }
  }

  // --- What is asked ---

  const ago = (at: number | undefined) => (at === undefined ? null : Math.max(0, Math.floor((now() - at) / 1000)))

  async function stands(workspace: string): Promise<Answer> {
    const held = (await locks?.query())?.held?.some(({ name }) => name === lockOf(workspace)) ?? false
    if (!(await there(workspace))) return NOT_THERE
    const [row, hasToken] = await reading([GIT, GIT_TOKENS], async (transaction) => [await rowOf(transaction, workspace), (await tokenOf(transaction, workspace)) !== undefined] as const)
    if (!row) return { status: 200, data: { available: true, with: 'token', git: null } }
    const { repository, branch, file, syncedAt, commit = '', until = 0 } = row
    const { host } = placeOf(row).repository
    const here = unkept.get(workspace)
    const error = here ? { ...here.why, since: here.since } : row.error
    return {
      status: 200,
      data: {
        available: true,
        with: 'token',
        git: {
          ...{ repository, branch, file, hasToken, connected: syncedAt !== undefined, syncing: held || under.has(workspace), syncedAgo: ago(syncedAt), commit },
          error: error ? { code: error.code, message: say(error.code, error.words, host, (until - now()) / 1000), words: error.words, sinceAgo: ago(error.since) } : null,
        },
      },
    }
  }

  /** What was typed, in the form it is kept in. */
  function placeIn(body: unknown): { place: Pick<GitRow, 'repository' | 'branch' | 'file'>; token?: string } {
    const sent = (body ?? {}) as Record<string, unknown>
    const [address, branch, file, token] = ['repository', 'branch', 'file', 'token'].map((field) => (typeof sent[field] === 'string' ? sent[field].trim() : ''))
    const repository = parseRepository(address!)
    if (!repository) throw new FieldError('repository', 'Give the address of the repository on the web, like https://github.com/team/diagrams.')
    if (!goodBranch(branch!)) throw new FieldError('branch', 'This is no name of a branch.')
    if (!goodFile(file!)) throw new FieldError('file', 'Give the path of a file in the repository, like diagrams/shop.drillgram.json.')
    // What a header can carry. The token itself is in no answer, not even in this one.
    if (!/^[\x21-\x7e]{0,1000}$/.test(token!)) throw new FieldError('token', 'This is no token.')
    return { place: { repository: repository.address, branch: branch!, file: file! }, ...(token && { token }) }
  }

  const wrongField = ({ field, message }: { field: string; message: string }) => says(400, message, { field })

  async function put(workspace: string, body: unknown): Promise<Answer> {
    const { place, token } = placeIn(body)
    const { host } = placeOf(place).repository
    if (!(await there(workspace))) return NOT_THERE
    const [row, kept] = await reading([GIT, GIT_TOKENS], async (transaction) => [await rowOf(transaction, workspace), await tokenOf(transaction, workspace)] as const)
    // A token goes to the host it was given for, and to no other.
    const used = token ?? (row && placeOf(row).repository.host === host ? kept : undefined)
    if (used === undefined) return wrongField(new FieldError('token', `Give a token for ${host}.`))
    const said = await asked({ do: 'check', place, token: used }, ASK_WITHIN)
    if (said.went === 'field') return wrongField(said)
    if (said.went === 'wrong') return wrongField({ field: 'repository', message: say(said.why.code, said.why.words, host, said.why.wait) })
    try {
      await using((both) => prepare(both, workspace, place, token, now()))
      // One that began with what was there before.
      if (row) await ended(workspace, async () => {})
    } catch (failure) {
      if (failure instanceof Connected) return says(409, 'This workspace is connected already. Disconnect it first.')
      if (failure instanceof NoToken) return wrongField(new FieldError('token', `Give a token for ${host}.`))
      throw failure
    }
    unkept.delete(workspace)
    tellGit({ workspace, stands: true })
    void plan()
    return stands(workspace)
  }

  async function syncNow(workspace: string): Promise<Answer> {
    const stood = await row(workspace)
    if (!stood) return NOT_IN_GIT
    // The host asked to be left alone.
    if ((stood.until ?? 0) > now()) return stands(workspace)
    let late: ReturnType<typeof setTimeout> | undefined
    await Promise.race([sync(workspace, 'asked'), new Promise<undefined>((resolve) => (late = setTimeout(() => resolve(undefined), ANSWERS_WITHIN)))])
    clearTimeout(late)
    return stands(workspace)
  }

  /** What is in a file, as whoever asks the server gets it. */
  function dataOf(text: string, otherwise: Answer): Answer {
    try {
      return { status: 200, data: JSON.parse(text) as unknown }
    } catch {
      return otherwise
    }
  }

  async function fileNow(workspace: string): Promise<Answer> {
    const [row, token] = await reading([GIT, GIT_TOKENS], async (transaction) => [await rowOf(transaction, workspace), await tokenOf(transaction, workspace)] as const)
    if (!row || token === undefined) return NOT_IN_GIT
    const said = await asked({ do: 'file', place: row, token }, ASK_WITHIN)
    const { host } = placeOf(row).repository
    if (said.went === 'well') return dataOf(said.text ?? '', says(409, say('unreadable', '', host)))
    const why: Why = said.went === 'wrong' ? said.why : { code: 'failed', words: '', stops: false }
    return says(409, say(why.code, why.words, host, why.wait))
  }

  const notices = (workspace: string): Promise<Answer> =>
    using(async (kept) => {
      const all = await noticesOf(kept, workspace)
      const keys = await within(kept.git, 'readonly', [GIT_COPIES], (transaction) => got(transaction.objectStore(GIT_COPIES).getAllKeys(rowsAfter(workspace, -1))))
      const copies = new Set(keys.map((key) => (key as [string, number])[1]))
      return { status: 200, data: all.reverse().map(({ id, n, at, notice, bytes }) => ({ id, ago: ago(at), notice, file: copies.has(n) ? 'kept' : bytes === undefined ? '' : 'gone' })) }
    })

  const copyOf = (workspace: string, id: string): Promise<Answer> =>
    using(async (kept) => {
      const one = (await noticesOf(kept, workspace)).find((notice) => notice.id === id)
      const copy = one && (await within(kept.git, 'readonly', [GIT_COPIES], (transaction) => got(transaction.objectStore(GIT_COPIES).get([workspace, one.n])) as Promise<{ text: string } | undefined>))
      return copy ? dataOf(copy.text, NO_COPY) : NO_COPY
    })

  /**
   * `seen`: the notices that whoever disconnects had before them; none where the page does not say. The sync is ended
   * first: what it left out is known only then, and is told before anything goes.
   */
  async function drop(workspace: string, body: unknown): Promise<Answer> {
    const { seen } = (body ?? {}) as { seen?: unknown }
    let late: ReturnType<typeof setTimeout> | undefined
    let gaveUp = false
    const asleep = new Promise<Answer>((resolve) => (late = setTimeout(() => ((gaveUp = true), resolve(ASLEEP)), ENDS_WITHIN)))
    // Asked as the transaction is about to take all away: from there on it is done, whatever the time.
    const inTime = () => (clearTimeout(late), !gaveUp)
    const drops = async (): Promise<Answer> => {
      const known = await there(workspace)
      // Before a sync is ended that may have begun since.
      if (gaveUp) return ASLEEP
      if (!known) return NOT_THERE
      return ended(workspace, async () => {
        if (gaveUp) return ASLEEP
        return using(async (kept) => {
          const brought = await settle(kept, workspace)
          if (brought !== undefined) tellGit({ workspace, brought })
          const went = await disconnect(kept, workspace, Array.isArray(seen) ? seen : [], inTime)
          if (went === 'late') return ASLEEP
          if (went === 'unseen') return UNSEEN
          unkept.delete(workspace)
          return went === 'done' ? { status: 204, data: undefined } : NOT_IN_GIT
        })
      })
    }
    try {
      return await Promise.race([drops(), asleep])
    } finally {
      clearTimeout(late)
      tellGit({ workspace, stands: true })
    }
  }

  async function answer(method: string, workspace: string, rest: string[], body?: unknown): Promise<Answer> {
    start()
    const asked = [method, ...rest.map((part, at) => (at === 1 ? ':notice' : part))].join(' ')
    try {
      if (asked === 'PUT') return await put(workspace, body)
      if (asked === 'GET') return await stands(workspace)
      if (asked === 'DELETE') return await drop(workspace, body)
      if (!(await there(workspace))) return NOT_THERE
      if (asked === 'POST sync') return await syncNow(workspace)
      if (asked === 'POST file') return await fileNow(workspace)
      if (asked === 'GET notices') return await notices(workspace)
      if (asked === 'GET notices :notice file') return await copyOf(workspace, rest[1]!)
    } catch (failure) {
      if (failure instanceof FieldError) return wrongField(failure)
      if (failure instanceof GitFailure) return says(507, say(failure.code, failure.words, 'The host'))
      throw failure
    }
    return says(404, 'This app runs without a server: there is nothing here.')
  }

  /** Tokens that were given and never connected with go after a while, too. */
  async function tidy(): Promise<void> {
    await using(async (kept) => {
      for (const { row } of await sweep(kept)) if (row.syncedAt === undefined && now() - row.asked > TOKEN_LIFE) await forget(kept.git, row.workspace)
    })
    const all = await reading([GIT_NOTICES], async (transaction) => (await got(transaction.objectStore(GIT_NOTICES).getAll())) as NoticeRow[])
    for (const { workspace, waits } of all) {
      if (!waits || !locks) continue
      const brought = await alone(workspace, () => using((kept) => settle(kept, workspace)))
      if (brought !== undefined) tellGit({ workspace, brought })
    }
  }

  function start(): void {
    if (stops) return
    stops = [
      hearGit((news) => {
        if ('changed' in news) return void changed(news.workspace)
        if (!('stands' in news)) return
        if (news.ends) under.get(news.workspace)?.ends.abort()
        void plan()
      }),
      on('visible', () => void plan('visible')),
      on('online', () => void plan('online')),
    ]
    void tidy().catch(() => {})
    void plan('visible')
  }

  return {
    answer,
    start,
    tidy,
    stop() {
      stops?.forEach((stop) => stop())
      stops = undefined
      clearTimeout(timer)
    },
  }
}
