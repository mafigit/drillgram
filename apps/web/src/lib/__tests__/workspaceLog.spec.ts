import { describe, it, expect } from 'vitest'
import { ROOT_VIEW_ID, emptyWorkspace, goTo, record, startHistory } from '@drillgram/model'
import type { LogEntry, WorkspaceEvent } from '@drillgram/model'
import { heldAlready } from '../browserServer'
import { FROM_GIT, WorkspaceLog, vouched } from '../workspaceLog'
import type { LogDeps, LogServer, Problem, ServerEntry } from '../workspaceLog'

const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const AT = '2026-01-01T09:00:00.000Z'

/** What something weighs as it is sent. */
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8')

/** A server's log of one workspace, in memory, that can be made slow, deaf or busy with somebody else. */
class FakeServer implements LogServer {
  entries: ServerEntry[] = []
  head = 0
  appends: { after: number; entries: LogEntry[] }[] = []
  /** What the next appends do instead of answering: thrown. */
  failures: unknown[] = []
  /** When set, an append waits for it. */
  gate: Promise<void> | undefined
  /** Appends reach the log, but their answers get lost. */
  loseAnswers = false
  /** The most an append may weigh, in bytes: a heavier one is refused, by the server or a proxy in front (J197). */
  takes = Infinity
  /** What happens right after an append reached the log, before it is answered. */
  afterAppend: (() => void) | undefined

  async read(after: number) {
    return { head: this.head, entries: this.entries.filter((entry) => entry.seq > after) }
  }

  async append(after: number, entries: LogEntry[]) {
    this.appends.push({ after, entries })
    // A request is never answered in the same breath.
    await Promise.resolve()
    if (this.gate) await this.gate
    const failure = this.failures.shift()
    if (failure !== undefined) throw failure
    if (bytes({ after, entries }) > this.takes) throw { status: 413 }
    let rest = entries
    if (after !== this.head) {
      // Sent again, and the log holds the first of them right after `after`: those taken, the
      // rest appended, and answered as the first time (apps/server/internal/api/testdata/log.json).
      const held = heldAlready(this.entries.filter((kept) => kept.seq > after).slice(0, entries.length).map((kept) => kept.entry.id), entries)
      if (held === 0) return { ok: false as const, head: this.head }
      rest = entries.slice(held)
      if (rest.length === 0) return { ok: true as const, head: after + entries.length }
    }
    this.write(rest)
    const head = this.head
    this.afterAppend?.()
    if (this.loseAnswers) throw new TypeError('Failed to fetch')
    return { ok: true as const, head }
  }

  async clear() {
    this.entries = []
    this.write([{ type: 'cleared' }])
    return { head: this.head }
  }

  /** Somebody (this browser or another) wrote entries. */
  write(entries: LogEntry[]) {
    for (const entry of entries) this.entries.push({ seq: ++this.head, entry })
  }
}

class FakeOutbox {
  kept: { after: number; entries: LogEntry[] } | undefined
  load = () => this.kept
  save = (after: number, entries: LogEntry[]) => {
    this.kept = entries.length > 0 ? { after, entries: [...entries] } : undefined
  }
}

async function open(server = new FakeServer(), outbox = new FakeOutbox(), who?: string, more: Partial<LogDeps> = {}) {
  const problems: Problem[] = []
  let made = 0
  const log = await WorkspaceLog.open({
    server,
    outbox,
    who,
    onHistory: () => {},
    onProblem: (problem) => problems.push(problem),
    newId: () => `local-${++made}`,
    wait: async () => {},
    ...more,
  })
  const names = () => log.history.states[log.history.cursor]!.model.objects.map((o) => o.name)
  return { log, server, outbox, problems, names }
}

describe('vouched', () => {
  it('names a change by the user the server says wrote it, whatever the entry says (#87)', () => {
    const change: LogEntry = { id: 'a', type: 'change', at: AT, event: add('Shop'), who: 'Mallory' }
    expect(vouched({ seq: 1, name: 'Ada', entry: change }).entry).toMatchObject({ who: 'Ada' })
    // A user who is gone: no name, not the one the entry claims.
    expect(vouched({ seq: 1, name: '', entry: change }).entry).not.toHaveProperty('who')
    // Without a server's word (the browser's database, a folder) the entry stays as it is.
    expect(vouched({ seq: 1, entry: change }).entry).toBe(change)
    const move: LogEntry = { id: 'b', type: 'wentTo', position: 0 }
    expect(vouched({ seq: 2, name: 'Ada', entry: move }).entry).toBe(move)
    expect(vouched({ seq: 2, name: 'Ada', entry: move })).toEqual({ seq: 2, entry: move })
  })

  it('knows a change that came from git by the server\'s word alone, and no account by that name (J199)', () => {
    const change: LogEntry = { id: 'a', type: 'change', at: AT, event: add('Shop'), who: 'Mallory' }
    expect(vouched({ seq: 1, name: '', git: true, entry: change })).toEqual({ seq: 1, entry: { ...change, who: FROM_GIT } })
    expect(vouched({ seq: 1, name: 'git', entry: change }).entry).toMatchObject({ who: 'git' })
    // The database of the server takes no name with this sign in it.
    expect(FROM_GIT).toContain('\u0000')
    const left: LogEntry = { id: 'left b', type: 'leftOut', entry: 'b' }
    expect(vouched({ seq: 2, name: '', git: true, entry: left })).toEqual({ seq: 2, entry: left })
  })
})

describe('WorkspaceLog', () => {
  it('names the signed-in user at a change of this browser at once, and writes the name with it (#87)', async () => {
    const { log, server } = await open(new FakeServer(), new FakeOutbox(), 'Ada')
    log.dispatch(add('Shop'), AT)
    log.dispatch(add('Bank'), AT, 'agent')
    expect(log.history.log.map((logged) => [logged.by, logged.who])).toEqual([[undefined, 'Ada'], ['agent', 'Ada']])
    await log.settled()
    expect(server.entries.map((kept) => kept.entry)).toEqual([
      expect.objectContaining({ who: 'Ada' }),
      expect.objectContaining({ by: 'agent', who: 'Ada' }),
    ])
  })

  it('names nobody without a signed-in user (the app without a server)', async () => {
    const { log } = await open()
    log.dispatch(add('Shop'), AT)
    expect(log.history.log[0]).not.toHaveProperty('who')
  })

  it('opens a workspace as the server\'s log says it is', async () => {
    const server = new FakeServer()
    server.write([
      { id: 'a', type: 'change', at: AT, event: add('Shop') },
      { id: 'b', type: 'change', at: AT, event: add('Bank') },
      { id: 'c', type: 'wentTo', position: 1 },
    ])
    const { log, names } = await open(server)
    expect(names()).toEqual(['Shop'])
    expect(log.history.log).toHaveLength(2)
  })

  it('shows a change at once and then writes it to the server', async () => {
    const { log, server, names } = await open()
    let seen = 0
    log.onHistory = () => seen++

    log.dispatch(add('Shop'), AT)
    expect(names()).toEqual(['Shop'])
    expect(seen).toBe(1)
    expect(server.entries).toEqual([])

    await log.settled()
    expect(server.entries).toEqual([{ seq: 1, entry: { id: 'local-1', type: 'change', at: AT, event: add('Shop') } }])
  })

  it('shows a comment at once and writes it, without a step to undo (J17)', async () => {
    const { log, server } = await open()
    log.dispatch(add('Shop'), AT)
    const said = { type: 'started' as const, thread: 't1', comment: 'c1', view: ROOT_VIEW_ID, at: { x: 1, y: 2 }, author: 'Ada', text: 'Who owns this?' }
    log.comment(said, AT)
    expect(log.history.comments.map((thread) => thread.id)).toEqual(['t1'])
    expect(log.history.log).toHaveLength(1)
    await log.settled()
    expect(server.entries.map((kept) => kept.entry)).toEqual([
      { id: 'local-1', type: 'change', at: AT, event: add('Shop') },
      { id: 'local-2', type: 'comment', at: AT, event: said },
    ])
    // Undo takes back the change; the comment stays.
    log.goTo(0)
    expect(log.history.comments).toHaveLength(1)
    // An empty comment is nothing to write.
    log.comment({ ...said, thread: 't2', comment: 'c2', text: ' ' }, AT)
    await log.settled()
    expect(server.entries).toHaveLength(3)
  })

  it('passes over what says that an entry was left out at a sync, and goes on after it', async () => {
    const { log, server, names } = await open()
    log.dispatch(add('Shop'), AT)
    await log.settled()
    server.write([{ id: 'left x', type: 'leftOut', entry: 'x' }, { id: 'other', type: 'change', at: AT, event: add('Bank') }])
    await log.pull()
    expect(names()).toEqual(['Shop', 'Bank'])
    log.dispatch(add('Mail'), AT)
    await log.settled()
    expect(server.entries.map(({ entry }) => entry.type)).toEqual(['change', 'leftOut', 'change', 'change'])
    expect((await open(server)).names()).toEqual(['Shop', 'Bank', 'Mail'])
  })

  it('restores a version (J149): the later changes go, in this browser and for the next one that reads the log', async () => {
    const { log, server, names } = await open()
    log.dispatch(add('Shop'), AT)
    log.dispatch(add('Bank'), AT)
    log.dispatch(add('Mail'), AT)
    log.goTo(1)
    log.restore()
    expect(names()).toEqual(['Shop'])
    expect(log.history.log).toHaveLength(1)
    expect(log.history.cursor).toBe(1)
    await log.settled()
    expect(server.entries.at(-1)!.entry).toMatchObject({ type: 'restored', position: 1 })
    // Nothing after now: nothing to restore, nothing written.
    log.restore()
    await log.settled()
    expect(server.entries.at(-1)!.entry).toMatchObject({ type: 'restored', position: 1 })

    const again = await open(server)
    expect(again.log.history.log).toHaveLength(1)
    expect(again.names()).toEqual(['Shop'])
  })

  it('confirms a requested change only after its entry reaches storage', async () => {
    const { log, server, names } = await open()
    let release = () => {}
    server.gate = new Promise((resolve) => (release = resolve))

    const saved = log.dispatchSaved(add('Shop'), AT)
    expect(names()).toEqual(['Shop'])
    expect(server.entries).toEqual([])

    release()
    await expect(saved).resolves.toBe(true)
    expect(server.entries).toHaveLength(1)
  })

  it('saves a confirmed history position before a later move along the timeline', async () => {
    const { log, server } = await open()
    let release = () => {}
    server.gate = new Promise((resolve) => (release = resolve))
    log.dispatch(add('Shop'), AT)
    log.dispatch(add('Bank'), AT)

    const saved = log.goToSaved(1)
    log.goTo(0)
    release()

    await expect(saved).resolves.toBe(true)
    await log.settled()
    expect(server.entries.slice(-2).map(({ entry }) => entry)).toMatchObject([
      { type: 'wentTo', position: 1 },
      { type: 'wentTo', position: 0 },
    ])
  })

  it('reports an unsaved change if another writer moved the log first', async () => {
    const { log, server, names } = await open()
    let release = () => {}
    server.gate = new Promise((resolve) => (release = resolve))

    const saved = log.dispatchSaved(add('Shop'), AT)
    server.write([{ id: 'other', type: 'change', at: AT, event: add('Bank') }])
    release()

    await expect(saved).resolves.toBe(false)
    expect(names()).toEqual(['Bank'])
  })

  it('writes nothing for a change that changes nothing', async () => {
    const { log, server } = await open()
    log.dispatch(add(' '), AT)
    log.goTo(0)
    await log.settled()
    expect(server.appends).toEqual([])
  })

  it('sends what was changed while a request was on its way in one go, in order', async () => {
    const { log, server, names } = await open()
    let release = () => {}
    server.gate = new Promise((resolve) => (release = resolve))

    log.dispatch(add('Shop'), AT)
    log.dispatch(add('Bank'), AT)
    log.dispatch(add('Mail'), AT)
    release()
    await log.settled()

    expect(server.appends.map((sent) => [sent.after, sent.entries.length])).toEqual([[0, 1], [1, 2]])
    expect(names()).toEqual(['Shop', 'Bank', 'Mail'])
    expect((await open(server)).names()).toEqual(['Shop', 'Bank', 'Mail'])
  })

  it('writes undo, redo and the place on the timeline, so a reload finds the editor where it was', async () => {
    const { log, server, names } = await open()
    log.dispatch(add('Shop'), AT)
    log.dispatch(add('Bank'), AT)
    log.goTo(1)
    await log.settled()
    expect(names()).toEqual(['Shop'])

    const again = await open(server)
    expect(again.names()).toEqual(['Shop'])
    again.log.goTo(2)
    expect(again.names()).toEqual(['Shop', 'Bank'])
  })

  it('writes only the last place of a walk along the timeline', async () => {
    const { log, server } = await open()
    for (const name of ['A', 'B', 'C', 'D']) log.dispatch(add(name), AT)
    await log.settled()
    let release = () => {}
    server.gate = new Promise((resolve) => (release = resolve))

    log.goTo(3) // on its way
    log.goTo(2)
    log.goTo(1)
    log.goTo(0)
    release()
    await log.settled()

    const places = server.entries.map((kept) => kept.entry).filter((entry) => entry.type === 'wentTo')
    expect(places.map((entry) => entry.position)).toEqual([3, 0])
  })

  it('keeps what is not written yet where a reload finds it, and takes it away once it is written', async () => {
    const { log, server, outbox } = await open()
    let release = () => {}
    server.gate = new Promise((resolve) => (release = resolve))

    log.dispatch(add('Shop'), AT)
    expect(outbox.kept).toEqual({ after: 0, entries: [{ id: 'local-1', type: 'change', at: AT, event: add('Shop') }] })
    release()
    await log.settled()
    expect(outbox.kept).toBeUndefined()
  })

  it('writes what a reload interrupted when the workspace opens again', async () => {
    const server = new FakeServer()
    const outbox = new FakeOutbox()
    outbox.kept = { after: 0, entries: [{ id: 'before-reload', type: 'change', at: AT, event: add('Shop') }] }

    const { log, names } = await open(server, outbox)
    expect(names()).toEqual(['Shop'])
    await log.settled()
    expect(server.entries.map((kept) => kept.entry.id)).toEqual(['before-reload'])
    expect(outbox.kept).toBeUndefined()
  })

  it('does not write a second time what reached the server before the reload', async () => {
    const server = new FakeServer()
    const sent: LogEntry = { id: 'before-reload', type: 'change', at: AT, event: add('Shop') }
    const notSent: LogEntry = { id: 'later', type: 'change', at: AT, event: add('Bank') }
    server.write([sent])
    const outbox = new FakeOutbox()
    outbox.kept = { after: 0, entries: [sent, notSent] }

    const { log, names } = await open(server, outbox)
    await log.settled()
    expect(names()).toEqual(['Shop', 'Bank'])
    expect(server.entries.map((kept) => kept.entry.id)).toEqual(['before-reload', 'later'])
  })

  it('writes what a reload interrupted that reached the server only after it was read, once, and then takes what came since', async () => {
    const server = new FakeServer()
    const sent: LogEntry = { id: 'before-reload', type: 'change', at: AT, event: add('Shop') }
    const outbox = new FakeOutbox()
    outbox.kept = { after: 0, entries: [sent] }
    let arrive = () => {}
    server.gate = new Promise((resolve) => (arrive = resolve))

    const { log, names, problems } = await open(server, outbox)
    // The request of the page before the reload reaches the server only now, and somebody
    // else writes after it; then the entry is sent again.
    server.write([sent, { id: 'theirs', type: 'change', at: AT, event: add('Theirs') }])
    arrive()
    await log.settled()
    expect(server.entries.map((kept) => kept.entry.id)).toEqual(['before-reload', 'theirs'])
    expect(problems).toEqual([])
    expect(outbox.kept).toBeUndefined()
    expect(names()).toEqual(['Shop'])

    // The answer is the head right after the entry: what came since is still to be taken.
    await log.pull()
    expect(names()).toEqual(['Shop', 'Theirs'])
  })

  it('drops what a reload interrupted when somebody else has changed the workspace since', async () => {
    const server = new FakeServer()
    server.write([{ id: 'theirs', type: 'change', at: AT, event: add('Theirs') }])
    const outbox = new FakeOutbox()
    outbox.kept = { after: 0, entries: [{ id: 'mine', type: 'change', at: AT, event: add('Mine') }] }

    const { log, names, problems } = await open(server, outbox)
    await log.settled()
    expect(names()).toEqual(['Theirs'])
    expect(problems).toEqual(['conflict'])
    expect(outbox.kept).toBeUndefined()
    expect(server.entries).toHaveLength(1)
  })

  it('goes on after an answer that got lost, without writing the change twice', async () => {
    const { log, server, names, problems } = await open()
    server.loseAnswers = true
    log.dispatch(add('Shop'), AT)
    // The next try sends it again, and the server takes it: it holds it already.
    await expect.poll(() => server.appends.length).toBeGreaterThanOrEqual(2)
    server.loseAnswers = false
    log.dispatch(add('Bank'), AT)
    await log.settled()

    expect(server.entries.map((kept) => kept.entry.id)).toEqual(['local-1', 'local-2'])
    expect(names()).toEqual(['Shop', 'Bank'])
    expect(problems).not.toContain('conflict')
  })

  it('tries again while the server does not answer, says so once, and says when it is back', async () => {
    const { log, server, names, problems } = await open()
    server.failures = [new TypeError('Failed to fetch'), new TypeError('Failed to fetch'), { status: 502 }]

    log.dispatch(add('Shop'), AT)
    await log.settled()

    expect(server.appends).toHaveLength(4)
    expect(server.entries).toHaveLength(1)
    expect(names()).toEqual(['Shop'])
    expect(problems).toEqual(['offline', 'online'])
  })

  it('says that the sign-in of a proxy in front ran out, not that the server does not answer, and keeps the change (J138)', async () => {
    const { log, server, names, problems } = await open()
    // The proxy sent the request on to its sign-in (lib/api.ts, SignInEnded), until a page load signs in again.
    server.failures = [{ signInEnded: true }, { signInEnded: true }]

    log.dispatch(add('Shop'), AT)
    await log.settled()

    expect(server.appends).toHaveLength(3)
    expect(server.entries).toHaveLength(1)
    expect(names()).toEqual(['Shop'])
    expect(problems).toEqual(['signInEnded', 'online'])
  })

  it('says it when what keeps it from writing is another thing now: an outage, then the sign-in, and the other way round (J138)', async () => {
    const { log, server, problems } = await open()
    const away = new TypeError('Failed to fetch')
    server.failures = [away, away, { signInEnded: true }, { signInEnded: true }, { status: 502 }]

    log.dispatch(add('Shop'), AT)
    await log.settled()
    expect(problems).toEqual(['offline', 'signInEnded', 'offline', 'online'])

    // Answered in between: the same thing is said anew.
    server.failures = [away]
    log.dispatch(add('Mail'), AT)
    await log.settled()
    expect(problems.slice(4)).toEqual(['offline', 'online'])
    expect(server.entries).toHaveLength(2)
  })

  it('takes the server\'s workspace when somebody else changed it first, and says so', async () => {
    const { log, server, names, problems, outbox } = await open()
    log.dispatch(add('Shop'), AT)
    await log.settled()

    // Another tab, or another person.
    server.write([{ id: 'theirs', type: 'change', at: AT, event: add('Theirs') }])
    let seen = 0
    log.onHistory = () => seen++
    log.dispatch(add('Mine'), AT)
    expect(names()).toEqual(['Shop', 'Mine'])
    await log.settled()

    expect(names()).toEqual(['Shop', 'Theirs'])
    expect(problems).toEqual(['conflict'])
    expect(seen).toBe(2)
    expect(outbox.kept).toBeUndefined()
    // And goes on from there.
    log.dispatch(add('Again'), AT)
    await log.settled()
    expect(server.entries.map((kept) => kept.entry.id)).toEqual(['local-1', 'theirs', 'local-3'])
  })

  it('takes what somebody else wrote when it is told to, without a word', async () => {
    const { log, server, problems, names } = await open()
    log.dispatch(add('Shop'), AT)
    await log.settled()
    let seen = 0
    log.onHistory = () => seen++

    server.write([{ id: 'theirs', type: 'change', at: AT, event: add('Bank') }])
    await log.pull()
    expect(names()).toEqual(['Shop', 'Bank'])
    expect(seen).toBe(1)
    expect(problems).toEqual([])

    // From there on: the next change of this browser comes after theirs, and is kept.
    log.dispatch(add('Mail'), AT)
    await log.settled()
    expect(server.appends.at(-1)!.after).toBe(2)
    expect(names()).toEqual(['Shop', 'Bank', 'Mail'])
    expect(problems).toEqual([])
  })

  it('takes an undo of somebody else, and a cleared workspace', async () => {
    const { log, server, names } = await open()
    log.dispatch(add('Shop'), AT)
    await log.settled()

    server.write([{ id: 'undo', type: 'wentTo', position: 0 }])
    await log.pull()
    expect(names()).toEqual([])
    expect(log.history.log).toHaveLength(1)

    await server.clear()
    await log.pull()
    expect(log.history.log).toEqual([])
  })

  it('does nothing when it is told to look and nothing is new', async () => {
    const { log, server } = await open()
    let seen = 0
    log.onHistory = () => seen++
    await log.pull()
    await log.pull()
    expect(seen).toBe(0)
    expect(server.head).toBe(0)
  })

  it('leaves it to the answer when a change of its own is on its way', async () => {
    const { log, server, problems, names } = await open()
    let open_: () => void = () => {}
    server.gate = new Promise((resolve) => (open_ = resolve))
    log.dispatch(add('Mail'), AT)
    // Somebody else was first, and the server says so while the change of this browser waits.
    server.write([{ id: 'theirs', type: 'change', at: AT, event: add('Bank') }])
    await log.pull()
    expect(names()).toEqual(['Mail'])

    open_()
    await log.settled()
    // As ever between two writers: the later one is not kept, and is told.
    expect(names()).toEqual(['Bank'])
    expect(problems).toEqual(['conflict'])
  })

  it('looks once more when it is told again while it looks', async () => {
    const { log, server, names } = await open()
    server.write([{ id: 'one', type: 'change', at: AT, event: add('Shop') }])
    const first = log.pull()
    server.write([{ id: 'two', type: 'change', at: AT, event: add('Bank') }])
    await Promise.all([first, log.pull()])
    expect(names()).toEqual(['Shop', 'Bank'])
  })

  it('stops writing when the session is over, and keeps what is not written for after the sign-in', async () => {
    const { log, server, problems, outbox } = await open()
    server.failures = [{ status: 401 }]
    log.dispatch(add('Shop'), AT)
    await log.settled()

    expect(problems).toEqual(['signedOut'])
    expect(server.appends).toHaveLength(1)
    expect(outbox.kept?.entries).toHaveLength(1)
  })

  it('takes a change back that this user may not make', async () => {
    const { log, server, names, problems, outbox } = await open()
    server.failures = [{ status: 403 }]
    log.dispatch(add('Shop'), AT)
    expect(names()).toEqual(['Shop'])
    await log.settled()

    expect(names()).toEqual([])
    expect(problems).toEqual(['readOnly'])
    expect(outbox.kept).toBeUndefined()
  })

  it('says when the workspace is gone', async () => {
    const { log, server, problems } = await open()
    server.failures = [{ status: 404 }]
    log.dispatch(add('Shop'), AT)
    await log.settled()
    expect(problems).toEqual(['gone'])
  })

  it('clears the workspace on the server, with what was not written yet', async () => {
    const { log, server, names, outbox } = await open()
    log.dispatch(add('Shop'), AT)
    await log.settled()
    let release = () => {}
    server.gate = new Promise((resolve) => (release = resolve))
    log.dispatch(add('Bank'), AT)

    const cleared = log.clear()
    release()
    await cleared
    await log.settled()

    expect(names()).toEqual([])
    expect(log.history.log).toEqual([])
    expect(outbox.kept).toBeUndefined()
    expect((await open(server)).names()).toEqual([])
    // And goes on.
    server.gate = undefined
    log.dispatch(add('New'), AT)
    await log.settled()
    expect((await open(server)).names()).toEqual(['New'])
  })

  it('brings a workspace a browser kept, with its changes, their times and the place the editor was at', async () => {
    const { log, server, names } = await open()
    let local = startHistory({ ...emptyWorkspace() })
    local = record(local, add('Shop'), '2025-12-24T18:00:00.000Z')
    local = record(local, add('Bank'), '2025-12-25T10:00:00.000Z')
    local = goTo(local, 1)

    log.bring(local)
    expect(names()).toEqual(['Shop'])
    await log.settled()

    const again = await open(server)
    expect(again.names()).toEqual(['Shop'])
    expect(again.log.history.log.map((logged) => logged.at)).toEqual(['2025-12-24T18:00:00.000Z', '2025-12-25T10:00:00.000Z'])
    again.log.goTo(2)
    expect(again.names()).toEqual(['Shop', 'Bank'])
  })

  it('brings a workspace whose change log does not reach back to its beginning', async () => {
    const { log, server, names } = await open()
    // The oldest changes are part of the base by now.
    const base = record(startHistory(emptyWorkspace()), add('Old'), AT).states[1]!
    const local = record(startHistory(base), add('New'), AT)

    log.bring(local)
    await log.settled()

    const again = await open(server)
    expect(again.names()).toEqual(['Old', 'New'])
    again.log.goTo(1)
    expect(again.names()).toEqual(['Old'])
  })

  it('sends a long backlog in pieces the server takes', async () => {
    const { log, server } = await open()
    let release = () => {}
    server.gate = new Promise((resolve) => (release = resolve))
    // One card renamed over and over: what is sent counts here, not how big the diagram grows.
    log.dispatch(add('S0'), AT)
    const shop = log.history.states[log.history.cursor]!.model.objects[0]!.id
    for (let i = 1; i < 1201; i++) log.dispatch({ type: 'objectRenamed', object: shop, name: `S${i}` }, AT)
    release()
    await log.settled()
    expect(server.appends.map((sent) => sent.entries.length)).toEqual([1, 500, 500, 200])
    expect(server.entries).toHaveLength(1201)
  })
})

describe('WorkspaceLog with others in the room of the workspace (J134)', () => {
  const change = (id: string, name: string): LogEntry => ({ id, type: 'change', at: AT, event: add(name) })

  it('shows a change that came directly from another browser at once, and the server\'s word does not change it', async () => {
    const { log, server, names, problems } = await open()
    log.tentative(0, [change('b1', 'Bank')])
    expect(names()).toEqual(['Bank'])
    server.write([change('b1', 'Bank')])
    log.received(1, [{ seq: 1, entry: change('b1', 'Bank') }])
    expect(names()).toEqual(['Bank'])
    expect(server.appends).toEqual([])
    expect(problems).toEqual([])
  })

  it('drops a change that came directly when the server kept another one in its place', async () => {
    const { log, server, names } = await open()
    log.tentative(0, [change('b1', 'Bank')])
    server.write([change('c1', 'Cafe')])
    log.received(1, [{ seq: 1, entry: change('c1', 'Cafe')}])
    expect(names()).toEqual(['Cafe'])
  })

  it('takes a change that came directly once only, sent again after the log moved', async () => {
    const { log, names } = await open()
    log.tentative(0, [change('b1', 'Bank')])
    log.tentative(0, [change('b1', 'Bank'), change('b2', 'Bus')])
    expect(names()).toEqual(['Bank', 'Bus'])
  })

  it('writes a change made after one it saw directly after that one, without a conflict', async () => {
    const { log, server, names, problems } = await open()
    log.tentative(0, [change('b1', 'Bank')])
    // The other browser's change reaches the server first.
    server.write([change('b1', 'Bank')])
    log.dispatch(add('Shop'), AT)
    expect(names()).toEqual(['Bank', 'Shop'])
    await log.settled()
    expect(problems).toEqual([])
    expect(server.entries.map((kept) => kept.entry.id)).toEqual(['b1', 'local-1'])
    expect(names()).toEqual(['Bank', 'Shop'])
  })

  it('waits for the server to say it kept a change it shows from another browser before it writes its own after it', async () => {
    const server = new FakeServer()
    const problems: Problem[] = []
    let made = 0
    let waited = 0
    const log = await WorkspaceLog.open({
      server,
      outbox: new FakeOutbox(),
      onHistory: () => {},
      onProblem: (problem) => problems.push(problem),
      newId: () => `local-${++made}`,
      // A moment that does not end by itself: the server's word ends the wait.
      wait: () => (waited++, new Promise(() => {})),
    })
    log.tentative(0, [change('b1', 'Bank')])
    log.dispatch(add('Shop'), AT)
    await Promise.resolve()
    expect(server.appends).toEqual([])
    expect(waited).toBe(1)
    server.write([change('b1', 'Bank')])
    log.received(1, [{ seq: 1, entry: change('b1', 'Bank') }])
    await log.settled()
    // Written after the other browser's change, at the first go: no 409, nothing to say.
    expect(server.appends.map((append) => append.after)).toEqual([1])
    expect(problems).toEqual([])
  })

  it('reads the log when the server\'s word on a change it shows is late, and writes its own after it without a refusal', async () => {
    const { log, server, names, problems } = await open()
    log.tentative(0, [change('b1', 'Bank')])
    // The other browser's change is in the log; what the server passes on is late.
    server.write([change('b1', 'Bank')])
    log.dispatch(add('Shop'), AT)
    await log.settled()
    expect(server.appends.map((append) => append.after)).toEqual([1])
    expect(problems).toEqual([])
    expect(names()).toEqual(['Bank', 'Shop'])
  })

  it('takes what the server passes on, and asks for what it missed', async () => {
    const { log, server, names } = await open()
    server.write([change('b1', 'Bank'), change('b2', 'Bus')])
    // Only the second of them was passed on: the first is read.
    log.received(2, [{ seq: 2, entry: change('b2', 'Bus') }])
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(names()).toEqual(['Bank', 'Bus'])
    // What it has already, it does not take twice.
    log.received(2, [{ seq: 2, entry: change('b2', 'Bus') }])
    expect(names()).toEqual(['Bank', 'Bus'])
  })

  it('takes what the server passed on while a change of its own was on its way, once that is written', async () => {
    const server = new FakeServer()
    const { log, names } = await open(server)
    server.afterAppend = () => {
      server.afterAppend = undefined
      server.write([change('b1', 'Bank')])
      log.received(server.head, [{ seq: server.head, entry: change('b1', 'Bank') }])
    }
    log.dispatch(add('Shop'), AT)
    await log.settled()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(names()).toEqual(['Shop', 'Bank'])
  })
})

/**
 * A server in front of the log whose requests wait, as do the waits before a request is tried
 * again: each reaches the log and is answered when a test says so. So an answer can be older than
 * what the browser learned since it asked (#121).
 */
class HeldServer implements LogServer {
  readonly log = new FakeServer()
  private open: { kind: 'read' | 'append' | 'clear'; reach: () => Promise<unknown>; reached?: Promise<unknown>; resolve: (answer: unknown) => void; reject: (failure: unknown) => void }[] = []
  private waits: (() => void)[] = []

  private hold<T>(kind: 'read' | 'append' | 'clear', reach: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => this.open.push({ kind, reach, resolve: resolve as (answer: unknown) => void, reject }))
  }
  read = (after: number) => this.hold('read', () => this.log.read(after))
  append = (after: number, entries: LogEntry[]) => this.hold('append', () => this.log.append(after, entries))
  clear = () => this.hold('clear', () => this.log.clear())
  wait = () => new Promise<void>((resolve) => this.waits.push(resolve))

  /** What is on its way, in the order it was asked. */
  get asked() {
    return this.open.map(({ kind }) => kind)
  }
  private the(kind: 'read' | 'append' | 'clear') {
    const found = this.open.find((request) => request.kind === kind)
    if (!found) throw new Error(`no ${kind} is on its way`)
    return found
  }
  /** The first request of a kind reaches the log; its answer is still on its way back. */
  async reach(kind: 'read' | 'append' | 'clear') {
    const request = this.the(kind)
    await (request.reached ??= request.reach())
  }
  /** It is answered, with what the log said when it was reached. */
  async answer(kind: 'read' | 'append' | 'clear') {
    const request = this.the(kind)
    this.open.splice(this.open.indexOf(request), 1)
    request.resolve(await (request.reached ??= request.reach()))
    await ran()
  }
  /** It fails; unless it reached the log before, it never does. */
  async fail(kind: 'read' | 'append' | 'clear', failure: unknown = new TypeError('Failed to fetch')) {
    const request = this.the(kind)
    this.open.splice(this.open.indexOf(request), 1)
    request.reject(failure)
    await ran()
  }
  /** The waits so far are over. */
  async waited() {
    for (const over of this.waits.splice(0)) over()
    await ran()
  }
}
/** Everything that had to run has run. */
const ran = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** A log open on such a server. */
async function openHeld(before: LogEntry[] = [], more: Partial<LogDeps> = {}) {
  const server = new HeldServer()
  server.log.write(before)
  const outbox = new FakeOutbox()
  const problems: Problem[] = []
  let made = 0
  const opening = WorkspaceLog.open({ server, outbox, onHistory: () => {}, onProblem: (problem) => problems.push(problem), newId: () => `local-${++made}`, wait: server.wait, ...more })
  await server.answer('read')
  const log = await opening
  return {
    log,
    server,
    outbox,
    problems,
    names: () => log.history.states[log.history.cursor]!.model.objects.map((o) => o.name),
    /** What the log keeps, by the ids of its entries. */
    kept: () => server.log.entries.map(({ entry }) => entry.id ?? entry.type),
  }
}

describe('WorkspaceLog when a request fails or an answer comes late (#121)', () => {
  const change = (id: string, name: string): LogEntry => ({ id, type: 'change', at: AT, event: add(name) })

  it('takes a refused change back once the log can be read, tells so, and writes the next change', async () => {
    const { log, server, names, problems, outbox, kept } = await openHeld()
    log.dispatch(add('Shop'), AT)
    await server.fail('append', { status: 403 })
    // The read that is to take it back fails, twice: a proxy may refuse that too.
    await server.fail('read')
    expect(problems).toEqual(['offline'])
    expect(names()).toEqual(['Shop'])
    await server.waited()
    await server.fail('append', { status: 403 })
    await server.fail('read', { status: 403 })
    expect(server.asked).toEqual([])
    await server.waited()
    await server.fail('append', { status: 403 })
    await server.answer('read')
    expect(problems).toEqual(['offline', 'online', 'readOnly'])
    expect(names()).toEqual([])
    expect(outbox.kept).toBeUndefined()

    await log.settled()
    log.dispatch(add('Bank'), AT)
    await server.answer('append')
    expect(kept()).toEqual(['local-2'])
  })

  it.each([
    ['conflict', { status: 409 }],
    ['readOnly', { status: 403 }],
  ])('tells %s after the page has taken up what is shown: a change of the workspace closes the cards that say such things', async (problem, { status }) => {
    const said: string[] = []
    const { log, server } = await openHeld([], { onProblem: (told) => said.push(told) })
    log.onHistory = () => void Promise.resolve().then(() => said.push('taken up'))
    log.dispatch(add('Shop'), AT)
    server.log.write([change('b1', 'Bank')])
    if (status === 409) {
      await server.answer('append')
      await server.answer('read')
    } else await server.fail('append', { status })
    await server.answer('read')
    expect(said).toEqual(['taken up', 'taken up', problem])
  })

  it('stops, and keeps what waits, when the session is over by the time a refused change is taken back', async () => {
    const { log, server, problems, outbox } = await openHeld()
    log.dispatch(add('Shop'), AT)
    await server.fail('append')
    await server.waited()
    await server.fail('append', { status: 403 })
    await server.fail('read', { status: 401 })
    expect(problems).toEqual(['offline', 'signedOut'])
    expect(outbox.kept?.entries).toHaveLength(1)
    await log.settled()
  })

  it('keeps a change made while the workspace is being cleared, and writes it after that', async () => {
    const { log, server, names, problems, outbox, kept } = await openHeld()
    log.dispatch(add('Old'), AT)
    const old = log.dispatchSaved(add('Older'), AT)
    const cleared = log.clear()
    const saved = log.dispatchSaved(add('Shop'), AT)
    expect(names()).toEqual(['Old', 'Older', 'Shop'])
    // What was on its way when the user cleared is answered; nothing more is sent, or the clear would take it.
    await server.answer('append')
    expect(server.asked).toEqual(['clear'])
    expect(outbox.kept?.entries.map((entry) => entry.id)).toEqual(['local-2', 'local-3'])

    await server.answer('clear')
    await cleared
    expect(await old).toBe(false)
    expect(names()).toEqual(['Shop'])
    expect(outbox.kept).toMatchObject({ after: 2, entries: [{ id: 'local-3' }] })
    await server.answer('append')
    expect(await saved).toBe(true)
    expect(kept()).toEqual(['cleared', 'local-3'])
    expect(names()).toEqual(['Shop'])
    expect(problems).toEqual([])
  })

  it('writes what waited when a clear fails', async () => {
    const { log, server, names, problems, outbox, kept } = await openHeld()
    log.dispatch(add('Shop'), AT)
    const saved = log.dispatchSaved(add('Bank'), AT)
    const cleared = log.clear()
    await server.fail('append')
    await server.waited()
    expect(server.asked).toEqual(['clear'])
    const failed = expect(cleared).rejects.toThrow('Failed to fetch')
    await server.fail('clear')
    await failed
    expect(outbox.kept?.entries).toHaveLength(2)
    await server.answer('append')
    expect(await saved).toBe(true)
    expect(names()).toEqual(['Shop', 'Bank'])
    expect(kept()).toEqual(['local-1', 'local-2'])
    expect(problems).toEqual(['offline', 'online'])
  })

  it('waits for the last of two clears, and keeps what was made after it', async () => {
    const { log, server, names, kept } = await openHeld()
    void log.clear()
    log.dispatch(add('Between'), AT)
    void log.clear()
    log.dispatch(add('Shop'), AT)
    await server.answer('clear')
    expect(names()).toEqual(['Between', 'Shop'])
    expect(server.asked).toEqual(['clear'])
    await server.answer('clear')
    expect(names()).toEqual(['Shop'])
    await server.answer('append')
    expect(kept()).toEqual(['cleared', 'local-2'])
  })

  it('writes its change after another\'s it shows, when the word on that one comes while it reads it', async () => {
    const { log, server, names, problems, kept } = await openHeld()
    log.tentative(0, [change('b1', 'Bank')])
    log.dispatch(add('Shop'), AT)
    // The word is late, and the log does not have it yet: its own is sent, and the other one is first.
    await server.waited()
    await server.answer('read')
    server.log.write([change('b1', 'Bank')])
    await server.answer('append')
    log.received(1, [{ seq: 1, entry: change('b1', 'Bank') }])
    await server.answer('read')
    expect(names()).toEqual(['Bank', 'Shop'])
    await server.answer('append')
    expect(problems).toEqual([])
    expect(names()).toEqual(['Bank', 'Shop'])
    expect(kept()).toEqual(['b1', 'local-1'])
    expect(log.unwritten()).toEqual([])
  })

  it('does not bring a cleared change back when its answer comes after the clear\'s', async () => {
    const { log, server, names, kept } = await openHeld()
    log.dispatch(add('Shop'), AT)
    await server.reach('append')
    void log.clear()
    await server.answer('clear')
    expect(names()).toEqual([])
    await server.answer('append')
    server.log.write([change('b1', 'Bank')])
    log.received(3, [{ seq: 3, entry: change('b1', 'Bank') }])
    expect(names()).toEqual(['Bank'])
    expect(kept()).toEqual(['cleared', 'b1'])
  })

  it('says nothing of a request that fails after what it sent was cleared', async () => {
    const { log, server, problems, kept } = await openHeld()
    log.dispatch(add('Shop'), AT)
    void log.clear()
    log.dispatch(add('Bank'), AT)
    await server.answer('clear')
    await server.fail('append')
    expect(problems).toEqual([])
    await server.answer('append')
    expect(kept()).toEqual(['cleared', 'local-2'])
  })

  it('stays with the cleared workspace when the whole log, asked before, is answered after it', async () => {
    const { log, server, names, problems, kept } = await openHeld()
    log.dispatch(add('Shop'), AT)
    server.log.write([change('b1', 'Bank')])
    await server.answer('append')
    // Somebody else was first: the whole log is read, and cleared before that is answered.
    await server.answer('read')
    await server.reach('read')
    void log.clear()
    await server.answer('clear')
    expect(names()).toEqual([])
    log.dispatch(add('Mail'), AT)
    await server.answer('read')
    expect(names()).toEqual(['Mail'])
    await server.answer('append')
    expect(kept()).toEqual(['cleared', 'local-2'])
    expect(problems).toEqual([])
  })

  it('does not take its own clear for somebody else\'s change', async () => {
    const { log, server, names, problems, kept } = await openHeld()
    log.dispatch(add('Shop'), AT)
    server.log.write([change('b1', 'Bank')])
    await server.answer('append')
    void log.clear()
    log.dispatch(add('Mail'), AT)
    await server.reach('clear')
    await server.answer('read')
    expect(server.asked).toEqual(['clear'])
    await server.answer('clear')
    await server.answer('append')
    expect(names()).toEqual(['Mail'])
    expect(kept()).toEqual(['cleared', 'local-2'])
    expect(problems).toEqual([])
  })

  it('stays with what followed a clear when the word on that comes before the clear is answered', async () => {
    const { log, server, names } = await openHeld([change('a1', 'Old')])
    void log.clear()
    await server.reach('clear')
    server.log.write([change('b1', 'Bank')])
    log.received(2, [{ seq: 2, entry: { type: 'cleared' } }])
    log.received(3, [{ seq: 3, entry: change('b1', 'Bank') }])
    expect(names()).toEqual(['Bank'])
    await server.answer('clear')
    expect(names()).toEqual(['Bank'])
    // And goes on from there.
    log.dispatch(add('Shop'), AT)
    await server.answer('append')
    expect(server.log.appends.at(-1)!.after).toBe(3)
  })

  it('shows its own change once when a look asked before it is answered after it was written', async () => {
    const { log, server, names } = await openHeld()
    const looked = log.pull()
    log.dispatch(add('Shop'), AT)
    await server.answer('append')
    server.log.write([change('b1', 'Bank')])
    await server.answer('read')
    expect(names()).toEqual(['Shop'])
    // That answer began at an older place of the log: it is asked again, from where it is known to be now.
    await server.answer('read')
    await looked
    expect(names()).toEqual(['Shop', 'Bank'])
  })

  it('sends nothing when what waited behind another\'s change was cleared, and says no word', async () => {
    const { log, server, problems } = await openHeld()
    log.tentative(0, [change('b1', 'Bank')])
    log.dispatch(add('Shop'), AT)
    void log.clear()
    await server.answer('clear')
    expect(server.asked).toEqual([])
    expect(problems).toEqual([])
    await log.settled()
  })

  it('sends nothing while a clear is on its way, when the wait for another\'s change is over', async () => {
    const { log, server } = await openHeld()
    log.tentative(0, [change('b1', 'Bank')])
    log.dispatch(add('Shop'), AT)
    void log.clear()
    await server.waited()
    await server.answer('read')
    expect(server.asked).toEqual(['clear'])
  })

  it('sends nothing when the log held all that waited already', async () => {
    const { log, server, problems, names } = await openHeld()
    log.dispatch(add('Shop'), AT)
    await server.reach('append')
    log.tentative(0, [change('b1', 'Bank')])
    await server.fail('append')
    await server.waited()
    await server.waited()
    await server.answer('read')
    expect(server.asked).toEqual([])
    expect(problems).toEqual(['offline', 'online'])
    expect(names()).toEqual(['Shop'])
  })

  it('says that the server answers again when a clear took what was to be tried again', async () => {
    const { log, server, problems } = await openHeld()
    log.dispatch(add('Shop'), AT)
    await server.fail('append')
    void log.clear()
    await server.answer('clear')
    await server.waited()
    expect(server.asked).toEqual([])
    expect(problems).toEqual(['offline', 'online'])
  })

  it('knows an undo again that the log has, though its answer got lost and the user went on since', async () => {
    const { log, server, names, problems, kept } = await openHeld([change('a1', 'Shop'), change('a2', 'Bank'), change('a3', 'Mail')])
    log.goTo(2)
    await server.reach('append')
    await server.fail('append')
    log.goTo(1)
    log.goTo(0)
    await server.waited()
    await server.answer('append')
    expect(problems).toEqual(['offline', 'online'])
    expect(names()).toEqual([])
    expect(kept()).toEqual(['a1', 'a2', 'a3', 'local-1', 'local-3'])
    expect(log.unwritten()).toEqual([])
  })

  it('goes on with a log shorter than it knew: a server that was set back to a copy', async () => {
    const { log, server, problems, kept } = await openHeld([change('a1', 'Shop'), change('a2', 'Bank')])
    server.log.entries.pop()
    server.log.head = 1
    log.dispatch(add('Mail'), AT)
    await server.answer('append')
    await server.answer('read')
    await server.answer('append')
    expect(kept()).toEqual(['a1', 'local-1'])
    expect(problems).toEqual([])
    expect(log.unwritten()).toEqual([])
  })

  it('looks again after a look that failed when it was told of more meanwhile', async () => {
    const { log, server, names } = await openHeld()
    void log.pull()
    server.log.write([change('b1', 'Bank')])
    log.received(1, [{ seq: 1, entry: change('b1', 'Bank') }])
    await server.fail('read')
    await server.answer('read')
    expect(names()).toEqual(['Bank'])
  })
})

// Held to less than the app is, so that no test has to move megabytes about (largeChange.ts). What
// stays when a change is taken back is withoutChange.spec.ts's.
describe('WorkspaceLog with a change that is large (J197)', () => {
  const LIMITS = { largest: 4000, least: 500 }
  /** A change that weighs so much, of letters of two bytes each: half as many letters. */
  const weighing = (weight: number, name = 'L'): WorkspaceEvent => {
    const rest = weight - bytes(add(name))
    return add(name + ' '.repeat(rest % 2) + 'é'.repeat(Math.floor(rest / 2)))
  }
  const short = (names: string[]) => names.map((name) => name.replace(/[ é]+$/, ''))
  const large = (server = new FakeServer(), outbox = new FakeOutbox(), more: Partial<LogDeps> = {}) => open(server, outbox, undefined, { limits: LIMITS, wait: () => new Promise((resolve) => setTimeout(resolve)), ...more })
  const rename = (object: string, name: string): WorkspaceEvent => ({ type: 'objectRenamed', object, name })
  const idOf = (log: { history: { states: readonly { model: { objects: { id: string; name: string }[] } }[]; cursor: number } }, name: string) => log.history.states[log.history.cursor]!.model.objects.find((o) => o.name.startsWith(name))!.id

  it('makes none that weighs more than one may, in bytes as sent, says so, and goes on', async () => {
    const { log, server, names, problems, outbox } = await large()
    const before = log.history
    log.dispatch(weighing(4001), AT)
    expect(log.history).toBe(before)
    expect(problems).toEqual(['tooLarge'])
    expect(outbox.kept).toBeUndefined()
    expect(await log.dispatchSaved(weighing(4001), AT)).toBe(false)
    expect(server.appends).toEqual([])
    // As large as one may be, and one after it.
    log.dispatch(weighing(4000), AT)
    log.dispatch(add('Shop'), AT)
    await log.settled()
    expect(problems).toEqual(['tooLarge', 'tooLarge'])
    expect(short(names())).toEqual(['L', 'Shop'])
    expect(server.entries).toHaveLength(2)
  })

  it('says nothing of one that would change nothing', async () => {
    const { log, problems } = await large()
    log.dispatch(rename('nowhere', 'é'.repeat(4000)), AT)
    expect(problems).toEqual([])
  })

  it('opens a log that holds a larger one, which is shown, changed, undone and made again as any', async () => {
    const server = new FakeServer()
    server.write([{ id: 'old', type: 'change', at: AT, event: weighing(9000) }])
    const { log, names, problems } = await large(server)
    expect(short(names())).toEqual(['L'])
    log.dispatch(rename(idOf(log, 'L'), 'Drawing'), AT)
    expect(names()).toEqual(['Drawing'])
    log.goTo(0)
    expect(names()).toEqual([])
    log.goTo(2)
    await log.settled()
    expect(names()).toEqual(['Drawing'])
    expect((await large(server)).names()).toEqual(['Drawing'])
    expect(problems).toEqual([])
  })

  it('brings a workspace that holds a larger one, which was made before', async () => {
    const { log, server, names, problems } = await large()
    log.bring(record(startHistory(emptyWorkspace()), weighing(9000), AT))
    await log.settled()
    expect(short(names())).toEqual(['L'])
    expect(server.entries).toHaveLength(1)
    expect(problems).toEqual([])
  })

  it('sends no more at once than weighs as much as one change may, in order', async () => {
    const { log, server } = await large()
    server.gate = new Promise((resolve) => setTimeout(resolve, 5))
    const sent = Array.from({ length: 12 }, (_, n) => weighing(n % 5 === 4 ? 3900 : 900, `N${n} `))
    for (const event of sent) log.dispatch(event, AT)
    await log.settled()
    expect(server.entries.map(({ entry }) => (entry as { event: WorkspaceEvent }).event)).toEqual(sent)
    for (const { entries } of server.appends) if (entries.length > 1) expect(entries.reduce((sum, entry) => sum + bytes(entry), 0)).toBeLessThanOrEqual(LIMITS.largest)
    // And no less than fits: seven requests for what weighs 25 kB.
    expect(server.appends.length).toBeLessThanOrEqual(8)
  })

  it('sends in smaller pieces what was refused together, and says no word', async () => {
    const { log, server, problems } = await large()
    server.takes = 1500
    server.gate = new Promise((resolve) => setTimeout(resolve, 5))
    const sent = Array.from({ length: 9 }, (_, n) => weighing(700, `N${n} `))
    for (const event of sent) log.dispatch(event, AT)
    await log.settled()
    expect(server.entries.map(({ entry }) => (entry as { event: WorkspaceEvent }).event)).toEqual(sent)
    expect(problems).toEqual([])
    // What was found to be too much is not tried again and again.
    const pieces = server.appends.length
    server.gate = undefined
    for (let n = 0; n < 6; n++) log.dispatch(weighing(700, `M${n} `), AT)
    await log.settled()
    expect(server.appends.slice(pieces).every(({ entries }) => bytes(entries) <= server.takes)).toBe(true)
  })

  it('takes one back that is refused alone, keeps what was done after it, and says so', async () => {
    const { log, server, names, problems, outbox } = await large()
    server.takes = 1500
    server.gate = new Promise((resolve) => setTimeout(resolve, 5))
    log.dispatch(add('Shop'), AT)
    const refused = log.dispatchSaved(weighing(3000), AT)
    const kept = log.dispatchSaved(add('Bank'), AT)
    log.goTo(2)
    log.goTo(3)
    await log.settled()
    expect(await refused).toBe(false)
    expect(await kept).toBe(true)
    expect(names()).toEqual(['Shop', 'Bank'])
    expect(problems).toEqual(['takenBack'])
    expect(outbox.kept).toBeUndefined()
    expect((await large(server)).names()).toEqual(['Shop', 'Bank'])
    // It is no step to undo either.
    log.goTo(log.history.cursor - 1)
    expect(names()).toEqual(['Shop'])
  })

  it('says so when some of what was done after it needed it, and went too', async () => {
    const { log, server, names, problems } = await large()
    server.takes = 1500
    server.gate = new Promise((resolve) => setTimeout(resolve, 5))
    log.dispatch(weighing(3000), AT)
    const more = log.dispatchSaved(rename(idOf(log, 'L'), 'Drawing'), AT)
    log.dispatch(add('Bank'), AT)
    await log.settled()
    expect(await more).toBe(false)
    expect(names()).toEqual(['Bank'])
    expect(problems).toEqual(['takenBackWithMore'])
  })

  it('takes each back that is refused, one after the other, and no other', async () => {
    const { log, server, names, problems } = await large()
    server.takes = 1500
    server.gate = new Promise((resolve) => setTimeout(resolve, 5))
    for (const event of [weighing(3000, 'one'), add('Shop'), weighing(2000, 'two'), add('Bank')]) log.dispatch(event, AT)
    await log.settled()
    expect(names()).toEqual(['Shop', 'Bank'])
    expect(problems).toEqual(['takenBack', 'takenBack'])
  })

  it('has an answer in a refusal for size: that changes wait is over with it, and said anew when they wait again (J138)', async () => {
    const { log, server, names, problems } = await large()
    const away = new TypeError('Failed to fetch')
    server.takes = 1500
    for (const failures of [[away, away], [{ signInEnded: true }, away]]) {
      server.failures = failures
      log.dispatch(weighing(3000), AT)
      await log.settled()
    }
    server.failures = [away]
    log.dispatch(add('Shop'), AT)
    await log.settled()
    expect(problems).toEqual(['offline', 'online', 'takenBack', 'signInEnded', 'offline', 'online', 'takenBack', 'offline', 'online'])
    expect(names()).toEqual(['Shop'])
  })

  it('takes no small change back that is refused for its size: such a server is not well, and is asked again', async () => {
    const { log, server, names, problems, outbox } = await large()
    server.takes = 0
    log.dispatch(add('Shop'), AT)
    log.dispatch(add('Bank'), AT)
    const settled = log.settled()
    await expect.poll(() => server.appends.length).toBeGreaterThan(3)
    expect(names()).toEqual(['Shop', 'Bank'])
    expect(problems).toEqual(['offline'])
    expect(outbox.kept?.entries).toHaveLength(2)
    server.takes = Infinity
    await settled
    expect(server.entries).toHaveLength(2)
    expect(problems).toEqual(['offline', 'online'])
  })

  it('never takes more back than the large ones from a server that refuses everything', async () => {
    const { log, server, names, problems } = await large()
    server.takes = 0
    log.dispatch(weighing(3000), AT)
    log.dispatch(add('Shop'), AT)
    await expect.poll(() => problems.length).toBe(2)
    expect(problems).toEqual(['takenBack', 'offline'])
    expect(names()).toEqual(['Shop'])
    server.takes = Infinity
    await log.settled()
    expect(server.entries).toHaveLength(1)
  })

  it('writes what waited since a release that waited for the server for ever, where the server takes it now', async () => {
    // As the release before left it: a change the server did not take, and all that was done since.
    const outbox = new FakeOutbox()
    const waiting: LogEntry[] = [
      { id: 'w1', type: 'change', at: AT, event: weighing(3900) },
      { id: 'w2', type: 'change', at: AT, event: add('Shop') },
    ]
    outbox.kept = { after: 0, entries: waiting }
    const { log, server, names, problems } = await large(new FakeServer(), outbox)
    await log.settled()
    expect(server.entries.map(({ entry }) => entry)).toEqual(waiting)
    expect(short(names())).toEqual(['L', 'Shop'])
    expect(problems).toEqual([])
    expect(outbox.kept).toBeUndefined()
  })

  it('takes back what waited since such a release, larger than any may be now, and writes the rest', async () => {
    const outbox = new FakeOutbox()
    outbox.kept = {
      after: 0,
      entries: [
        { id: 'w1', type: 'change', at: AT, event: add('Shop') },
        { id: 'w2', type: 'change', at: AT, event: weighing(9000) },
        { id: 'w3', type: 'change', at: AT, event: add('Bank') },
      ],
    }
    const server = new FakeServer()
    server.takes = 4200
    const { log, names, problems } = await large(server, outbox)
    expect(short(names())).toEqual(['Shop', 'L', 'Bank'])
    await log.settled()
    expect(names()).toEqual(['Shop', 'Bank'])
    expect(server.entries.map(({ entry }) => entry.id)).toEqual(['w1', 'w3'])
    expect(problems).toEqual(['takenBack'])
    expect(outbox.kept).toBeUndefined()
  })

  it('takes one back on top of a change of somebody else, which stays', async () => {
    const { log, server, names, kept, problems } = await openHeld([], { limits: LIMITS })
    log.tentative(0, [{ id: 'hers', type: 'change', at: AT, event: add('Hers') }])
    log.dispatch(weighing(3000), AT)
    log.dispatch(add('Mine'), AT)
    await ran()
    server.log.write([{ id: 'hers', type: 'change', at: AT, event: add('Hers') }])
    log.received(1, server.log.entries)
    await ran()
    await server.fail('append', { status: 413 })
    await server.fail('append', { status: 413 })
    expect(names()).toEqual(['Hers', 'Mine'])
    await server.answer('append')
    await log.settled()
    expect(kept()).toEqual(['hers', 'local-2'])
    expect(problems).toEqual(['takenBack'])
  })
})
