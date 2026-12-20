import { describe, it, expect } from 'vitest'
import { ROOT_VIEW_ID, emptyWorkspace, goTo, record, startHistory } from '@drillgram/model'
import type { LogEntry, WorkspaceEvent } from '@drillgram/model'
import { heldAlready } from '../browserServer'
import { WorkspaceLog, vouched } from '../workspaceLog'
import type { LogServer, Problem, ServerEntry } from '../workspaceLog'
import { withCoreBeside } from './withCoreBeside'

// Every history these make, the core beside the model makes too (#111).
withCoreBeside()

const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const AT = '2026-01-01T09:00:00.000Z'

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

async function open(server = new FakeServer(), outbox = new FakeOutbox(), who?: string) {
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
