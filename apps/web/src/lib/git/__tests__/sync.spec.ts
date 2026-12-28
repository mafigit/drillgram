// @vitest-environment node
import { IDBKeyRange, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LogEntry } from '@drillgram/model'
import { ANYTHING, streamOf, work } from '../../../../../../packages/model/src/diagram/testing/twoSides'
import { got, openBoth } from '../../browserDatabase'
import { LARGEST_FILE } from '../hosts'
import { begin, bring, COPIES, disconnect, Ended, logOf, prepare, settle, within } from '../kept'
import { sync } from '../sync'
import { box, boxesIn, broken, Browser, core, FILE, goOn, objectOf } from './browsers'
import { GitHub, GitLab } from './standIns'
import type { StandIn } from './standIns'

vi.stubGlobal('IDBKeyRange', IDBKeyRange)

const MINUTE = 60_000
const entriesOf = (log: { entries: { entry: LogEntry }[] }) => log.entries.map(({ entry }) => entry).filter(({ type }) => type !== 'cleared')

afterEach(() => void vi.restoreAllMocks())

describe.each([['GitHub', () => new GitHub()], ['GitLab', () => new GitLab()]] as const)('a sync with %s', (_, make) => {
  let there: StandIn
  beforeEach(() => {
    there = make()
    there.commit('README.md', 'Diagrams')
  })
  /** A workspace that is connected, with two boxes on both sides. */
  const connected = async () => {
    const browser = await Browser.with(there, { boxes: ['Shop', 'Bank'] })
    expect(await browser.sync()).toBeUndefined()
    there.seen.length = 0
    return browser
  }
  /** Both sides have every one of these, the log and the file say the same, and nothing waits. */
  const agree = async (browser: Browser, boxes: string[]) => {
    expect(await browser.boxes()).toEqual([...boxes].sort())
    expect(boxesIn(there)).toEqual([...boxes].sort())
    expect((core.logFile.read(there.read(FILE)!) as { entries: LogEntry[] }).entries.map((entry) => 'id' in entry && entry.id)).toEqual(entriesOf(await browser.log()).map((entry) => 'id' in entry && entry.id))
    expect(await browser.row()).toMatchObject({ commit: there.tip()!.id, tries: 0 })
  }

  it('adds the file, as one commit by Drillgram, and is connected then', async () => {
    const browser = await Browser.with(there, { boxes: ['Shop'] })
    expect((await browser.row())!.syncedAt).toBeUndefined()
    await browser.sync()
    await agree(browser, ['Shop'])
    expect(there.tip()).toMatchObject({ message: 'Add My workspace', author: { name: 'Drillgram' } })
    expect(await browser.row()).toMatchObject({ syncedAt: browser.now, nextAt: browser.now + 5 * MINUTE })
  })

  it('asks for the branch alone while nothing is new, and needs no core for it', async () => {
    const browser = await connected()
    const rule = vi.fn<() => Promise<typeof core>>(async () => core)
    browser.now += MINUTE
    await browser.sync({ core: rule })
    expect(there.seen).toHaveLength(1)
    expect(rule).not.toHaveBeenCalled()
    expect(await browser.row()).toMatchObject({ syncedAt: browser.now, nextAt: browser.now + 5 * MINUTE })
  })

  it('writes what was changed here, once', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    await browser.sync()
    await agree(browser, ['Shop', 'Bank', 'Till'])
    expect(there.tip()!.message).toBe('Update My workspace')
    await browser.sync()
    expect(there.writes()).toHaveLength(1)
  })

  it('brings what was changed there, marks it as from git, and writes nothing', async () => {
    const browser = await connected()
    const { head } = await browser.log()
    goOn(there, (side) => side.do(box(side, 'Mail')))
    await browser.sync()
    await agree(browser, ['Shop', 'Bank', 'Mail'])
    expect(there.writes()).toEqual([])
    // A tab that has the rest gets this alone.
    expect((await browser.log(head)).entries.map(({ git }) => git)).toEqual([true])
    expect((await browser.log()).entries.map(({ git }) => git)).toEqual([undefined, undefined, true])
  })

  it('puts what was changed there first where both went on, and tells an open tab to begin again', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    const { head } = await browser.log()
    goOn(there, (side) => side.do(box(side, 'Mail')))
    await browser.sync()
    await agree(browser, ['Shop', 'Bank', 'Mail', 'Till'])
    const { entries } = await browser.log(head)
    expect(entries[0]!.entry).toEqual({ type: 'cleared' })
    expect(entries.slice(1).map(({ entry, git }) => [(entry as { event: { name: string } }).event.name, git])).toEqual([['Shop', undefined], ['Bank', undefined], ['Mail', true], ['Till', undefined]])
    // What came from git before is still marked so when the log is written anew again. Nor does what tells the tabs go into the file, or a third time into the log.
    await browser.work((side) => side.do(box(side, 'Stock')))
    goOn(there, (side) => side.do(box(side, 'Cart')))
    await browser.sync()
    await agree(browser, ['Shop', 'Bank', 'Mail', 'Till', 'Stock', 'Cart'])
    expect(there.read(FILE)).not.toContain('cleared')
    const all = (await browser.log()).entries
    expect(all.filter(({ entry }) => entry.type === 'cleared')).toHaveLength(1)
    expect(all.filter(({ git }) => git).map(({ entry }) => (entry as { event: { name: string } }).event.name)).toEqual(['Mail', 'Cart'])
  })

  it('takes over a file that is there already, into a workspace without a change', async () => {
    goOn(there, (side) => side.do(box(side, 'Shop')))
    const browser = await Browser.with(there)
    await browser.sync()
    await agree(browser, ['Shop'])
    expect(there.writes()).toEqual([])
  })

  it('never writes over what somebody else wrote in between, but begins again with it', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    let times = 0
    there.before = ({ method }) => {
      if (method !== 'GET' && ++times <= 4) goOn(there, (side) => side.do(box(side, `Ben ${times}`)))
    }
    expect(await browser.sync()).toBeUndefined()
    expect(times).toBe(5)
    await agree(browser, ['Shop', 'Bank', 'Till', 'Ben 1', 'Ben 2', 'Ben 3', 'Ben 4'])
  })

  it('follows the file it read, not the one that is there when it writes', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    let once = true
    const rule: typeof core = {
      ...core,
      bringTogether: (...sides) => {
        if (once) goOn(there, (side) => side.do(box(side, 'Mail')))
        once = false
        return core.bringTogether(...sides)
      },
    }
    await browser.sync({ core: async () => rule })
    await agree(browser, ['Shop', 'Bank', 'Till', 'Mail'])
  })

  it('gives up after five rounds, says so, and loses nothing', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    let times = 0
    there.before = ({ method }) => {
      if (method !== 'GET') goOn(there, (side) => side.do(box(side, `Ben ${++times}`)))
    }
    expect((await browser.sync())!.failure.code).toBe('busy')
    expect(times).toBe(5)
    expect(await browser.row()).toMatchObject({ error: { code: 'busy' }, tries: 1, nextAt: browser.now + MINUTE })
    there.before = () => {}
    await browser.sync()
    await agree(browser, ['Shop', 'Bank', 'Till', 'Ben 1', 'Ben 2', 'Ben 3', 'Ben 4', 'Ben 5'])
  })

  it('keeps what is changed in the workspace while the two are brought together', async () => {
    const browser = await connected()
    goOn(there, (side) => side.do(box(side, 'Mail')))
    const side = await browser.side()
    side.do(box(side, 'Stock'))
    const deps = await browser.deps()
    let once = true
    const rule: typeof core = {
      ...core,
      bringTogether: (...sides) => {
        if (once) {
          // Another tab appends: before what comes of this is written.
          const transaction = deps.kept.workspaces.transaction(['workspaces', 'log'], 'readwrite')
          const workspaces = transaction.objectStore('workspaces')
          workspaces.get(browser.workspace).onsuccess = ({ target }) => {
            const kept = (target as IDBRequest<{ head: number }>).result
            workspaces.put({ ...kept, head: kept.head + 1 })
            transaction.objectStore('log').add({ workspace: browser.workspace, seq: kept.head + 1, entry: side.entries.at(-1) })
          }
        }
        once = false
        return core.bringTogether(...sides)
      },
    }
    expect(await browser.sync({ core: async () => rule })).toBeUndefined()
    await agree(browser, ['Shop', 'Bank', 'Mail', 'Stock'])
  })

  it('begins again where the workspace went on between reading and writing its log', async () => {
    const browser = await connected()
    goOn(there, (side) => side.do(box(side, 'Mail')))
    const kept = await openBoth(browser.storage)
    const job = await begin(kept, browser.workspace)
    const was = await logOf(kept, job)
    await browser.work((side) => side.do(box(side, 'Till')))
    await expect(bring(kept, job, was, { entries: [], notice: { says: 'not to be told', copy: 'x' } }, browser.now)).rejects.toThrow()
    expect(await browser.notices()).toEqual([])
    expect(await browser.boxes()).toEqual(['Bank', 'Shop', 'Till'])
    await browser.sync()
    await agree(browser, ['Shop', 'Bank', 'Till', 'Mail'])
  })

  it('goes out soon again where the workspace was changed while the file was written', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    const send = there.fetch
    await browser.sync({
      fetch: async (...asked) => {
        const answer = await send(...asked)
        if (asked[1]?.method !== 'GET') await browser.work((side) => side.do(box(side, 'Stock')))
        return answer
      },
    })
    expect(boxesIn(there)).toEqual(['Bank', 'Shop', 'Till'])
    expect(await browser.row()).toMatchObject({ waitingSince: browser.now, nextAt: browser.now + MINUTE / 2 })
    await browser.sync()
    await agree(browser, ['Shop', 'Bank', 'Till', 'Stock'])
  })

  /** Ada renames Shop, and Ben deletes it: Ada's change does not fit. */
  const apart = async () => {
    const browser = await connected()
    await browser.work((side) => side.do({ type: 'objectRenamed', object: objectOf(side, 'Shop'), name: 'Bookshop' }))
    goOn(there, (side) => side.do({ type: 'objectsRemoved', objects: [objectOf(side, 'Shop')] }))
    return browser
  }

  it('tells what of this workspace was left out, with the workspace as it was', async () => {
    const browser = await apart()
    await browser.sync()
    await agree(browser, ['Bank'])
    const [notice, ...others] = await browser.notices()
    expect(others).toEqual([])
    expect(notice).toMatchObject({ at: browser.now, notice: { title: '1 change was left out', open: 'Open as a workspace', leftOut: [{ says: expect.stringContaining('Bookshop') }] } })
    const copy = core.logFile.read(notice!.copy!) as { name: string; entries: LogEntry[] }
    expect(copy.name).toBe('My workspace')
    expect(JSON.stringify(copy.entries)).toContain('Bookshop')
  })

  it('tells it once, though the file was not written after it, and somebody wrote in between', async () => {
    const browser = await apart()
    there.before = ({ method }) => (method === 'GET' ? undefined : 'cut')
    for (let time = 0; time < 3; time++) {
      expect((await browser.sync())!.failure.code).toBe('unsure')
      expect(await browser.notices()).toHaveLength(1)
    }
    goOn(there, (side) => side.do(box(side, 'Mail')))
    there.before = () => {}
    await browser.sync()
    await agree(browser, ['Bank', 'Mail'])
    expect(await browser.notices()).toHaveLength(1)
  })

  it('tells what was written over, which the history still has', async () => {
    const browser = await connected()
    const named = (name: string) => (side: Parameters<typeof objectOf>[0]) => void side.do({ type: 'objectRenamed', object: objectOf(side, 'Shop'), name })
    await browser.work(named('Bookshop'))
    goOn(there, named('Store'))
    await browser.sync()
    const [notice] = await browser.notices()
    expect(notice!.notice).toMatchObject({ title: '1 value was written over', leftOut: [] })
    expect(notice!.copy).toBeUndefined()
    await agree(browser, ['Bank', 'Bookshop'])
  })

  it('tells that something was left out where there are no words for it', async () => {
    const browser = await apart()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await browser.sync({
      core: async () => ({
        ...core,
        broughtNotice: () => {
          throw new Error('A change of a later version.')
        },
      }),
    })
    const [notice] = await browser.notices()
    expect(notice).toMatchObject({ notice: { title: 'Changes were left out or written over', leftOut: [] }, copy: expect.stringContaining('Bookshop') })
  })

  it('does not write anew a file that somebody took away', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    there.commit(FILE, undefined)
    expect((await browser.sync())!.failure.code).toBe('gone')
    expect(there.writes()).toEqual([])
    expect(await browser.boxes()).toEqual(['Bank', 'Shop', 'Till'])
  })

  it('refuses the file of another workspace with its name, and one that cannot be read, and touches neither', async () => {
    goOn(there, (side) => side.do(box(side, 'Ship')), 'Harbour')
    const browser = await Browser.with(there, { boxes: ['Shop'] })
    expect((await browser.sync())!.failure).toMatchObject({ code: 'another', words: 'Harbour' })
    for (const text of ['{', '{"a":1}']) {
      there.commit(FILE, text)
      expect((await browser.sync())!.failure.code, text).toBe('unreadable')
      expect(there.read(FILE)).toBe(text)
    }
    expect(await browser.boxes()).toEqual(['Shop'])
    expect(there.writes()).toEqual([])
    // It was never connected: nothing is tried by itself.
    expect((await browser.row())!.nextAt).toBeUndefined()
  })

  it('refuses a file with a change of a later version, and keeps what it has', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    goOn(there, (side) => side.entries.push({ id: 'later', type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'fromTheFuture' } } as never))
    expect((await browser.sync())!.failure.code).toBe('unreadable')
    expect(there.writes()).toEqual([])
    expect(await browser.boxes()).toEqual(['Bank', 'Shop', 'Till'])
  })

  it('is refused where another workspace of this browser is kept in the file', async () => {
    const browser = await connected()
    const { data } = await browser.ask('POST', '/workspaces', { name: 'Second' })
    const second = (data as { id: string }).id
    await prepare(await openBoth(browser.storage), second, { repository: there.address.replace('team', 'Team'), branch: 'main', file: FILE }, 'the-token', browser.now)
    expect(await sync(await browser.deps(), second)).toMatchObject({ failure: { code: 'taken' }, noted: true })
    expect(there.writes()).toEqual([])
  })

  it('does not send a workspace whose file would be too large, and says so before anything is written', async () => {
    const browser = await apart()
    const large = 'x'.repeat(LARGEST_FILE + 1)
    const before = await browser.log()
    const failed = await browser.sync({ core: async () => ({ ...core, logFile: { ...core.logFile, write: () => ({ text: large }) } }) as never })
    expect(failed!.failure.code).toBe('tooLarge')
    expect(await browser.log()).toEqual(before)
    expect(await browser.notices()).toEqual([])
  }, 20_000)

  it('ends when the workspace is disconnected meanwhile, and leaves nothing of the repository', async () => {
    for (const at of [0, 1, 2]) {
      there = make()
      const browser = await connected()
      await browser.work((side) => side.do(box(side, 'Till')))
      goOn(there, (side) => side.do(box(side, 'Mail')))
      let asked = 0
      const send = there.fetch
      const syncing = browser.sync({
        fetch: async (...sent) => {
          const answer = await send(...sent)
          if (asked++ === at) await disconnect(await openBoth(browser.storage), browser.workspace)
          return answer
        },
      })
      await expect(syncing).rejects.toThrow(Ended)
      const { git, gitTokens, gitFiles, gitNotices, gitCopies } = await browser.everything()
      expect({ git, gitTokens, gitFiles, gitNotices, gitCopies }).toEqual({ git: '[]', gitTokens: '[]', gitFiles: '[]', gitNotices: '[]', gitCopies: '[]' })
      expect(there.writes()).toHaveLength(at < 2 ? 0 : 1)
      expect(await browser.boxes()).toEqual(expect.arrayContaining(['Shop', 'Bank', 'Till']))
    }
  })

  it('takes no notice away that nobody saw, wherever the sync is as somebody disconnects', async () => {
    let steps = 0
    const answers = new Set<string>()
    for (let last = 0; last <= steps; last++) {
      there = make()
      const browser = await apart()
      let had: boolean | undefined
      const run = broken(await browser.deps(), last, async () => {
        had = (await browser.boxes()).includes('Bookshop')
        answers.add(await disconnect(await openBoth(browser.storage), browser.workspace))
      })
      await sync(run.deps, browser.workspace).catch(() => {})
      steps = Math.max(steps, run.steps())
      if (had && !(await browser.boxes()).includes('Bookshop')) expect((await browser.notices()).map(({ copy }) => copy?.includes('Bookshop')), `at step ${last}`).toEqual([true])
    }
    expect(steps).toBeGreaterThan(12)
    expect([...answers].sort()).toEqual(['done', 'unseen'])
  }, 30_000)

  it('leaves nothing out untold where another tab clears up after it, and it is not quite gone yet', async () => {
    let steps = 0
    for (let last = 0; last <= steps; last++) {
      there = make()
      const browser = await apart()
      const run = broken(await browser.deps(), last, async () => void (await settle(await openBoth(browser.storage), browser.workspace)))
      await sync(run.deps, browser.workspace).catch(() => {})
      steps = Math.max(steps, run.steps())
      const lacks = !(await browser.boxes()).includes('Bookshop')
      expect((await browser.notices()).map(({ copy }) => copy?.includes('Bookshop')), `at step ${last}`).toEqual(lacks ? [true] : [])
      // The next one tells it, and once.
      await browser.sync()
      expect(await browser.boxes(), `at step ${last}, then synced`).toEqual(['Bank'])
      expect((await browser.notices()).map(({ copy }) => copy?.includes('Bookshop')), `at step ${last}, then synced`).toEqual([true])
    }
    expect(steps).toBeGreaterThan(12)
  }, 30_000)

  it('sends nothing once it is disconnected, nor where it was connected again since', async () => {
    for (const again of [false, true]) {
      there = make()
      const browser = await connected()
      await browser.work((side) => side.do(box(side, 'Till')))
      const send = there.fetch
      const syncing = browser.sync({
        fetch: async (...sent) => {
          const answer = await send(...sent)
          const kept = await openBoth(browser.storage)
          await disconnect(kept, browser.workspace)
          if (again) await prepare(kept, browser.workspace, { repository: there.address, branch: 'main', file: 'other.json' }, 'the-token', browser.now)
          return answer
        },
      })
      await expect(syncing).rejects.toThrow(Ended)
      expect(there.writes()).toEqual([])
      expect((await browser.row())?.file).toBe(again ? 'other.json' : undefined)
    }
  })

  /** The log and the notices say the same at any time: what is missing in the one the others tell, once, with the copy that has it. */
  const tells = async (browser: Browser, when: string) => {
    const lacks = !(await browser.boxes()).some((name) => name === 'Bookshop')
    const notices = await browser.notices()
    expect(notices.map(({ copy }) => copy?.includes('Bookshop')), when).toEqual(lacks ? [true] : [])
  }

  it.each(['closed', 'failed'] as const)('leaves nothing half done, wherever it breaks off: %s', async (how) => {
    let steps = 0
    for (let last = 0; ; last++) {
      const when = `${how} at step ${last}`
      there = make()
      const browser = await apart()
      await browser.work((side) => side.do(box(side, 'Till')))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const run = broken(await browser.deps(), last, how)
      await Promise.race([sync(run.deps, browser.workspace), run.gone])
      steps = run.steps()
      expect(await browser.boxes(), when).toEqual(expect.arrayContaining(['Bank', 'Till']))
      await tells(browser, when)
      await browser.sync()
      await agree(browser, ['Bank', 'Till'])
      await tells(browser, `${when}, then synced`)
      expect(there.commits().filter(({ message }) => message === 'Update My workspace'), when).toHaveLength(1)
      // Nothing that was begun and dropped is kept any longer than that.
      const { gitNotices, gitCopies } = await browser.everything()
      expect([gitNotices, gitCopies].map((store) => (JSON.parse(store!) as { waits?: true }[]).map(({ waits }) => waits)), when).toEqual([[undefined], [undefined]])
      if (last > steps) break
    }
    expect(steps).toBeGreaterThan(12)
  }, 30_000)

  it('says that the browser has no room, wherever it runs out, and loses nothing', async () => {
    let runs = 0
    for (let room = 0; ; room++) {
      there = make()
      const browser = await apart()
      let left = room
      for (const write of ['add', 'put'] as const) {
        const real = IDBObjectStore.prototype[write]
        vi.spyOn(IDBObjectStore.prototype, write).mockImplementation(function (this: IDBObjectStore, ...record: Parameters<typeof real>) {
          const request = real.apply(this, record)
          const transaction = this.transaction as unknown as { _abort(name: string): void }
          if (left-- === 0) queueMicrotask(() => transaction._abort('QuotaExceededError'))
          return request
        })
      }
      const failed = await browser.sync()
      vi.restoreAllMocks()
      if (failed) expect(failed.failure.code, `room for ${room}`).toBe('full')
      await tells(browser, `room for ${room}`)
      await browser.sync()
      await agree(browser, ['Bank'])
      await tells(browser, `room for ${room}, then synced`)
      runs = room
      if (left > 0) break
    }
    expect(runs).toBeGreaterThan(5)
  }, 30_000)

  it('keeps, for a power cut too, a notice before the log it is of, and the log before what says that it was synced', async () => {
    const browser = await apart()
    const deps = await browser.deps()
    const kept: string[] = []
    for (const [name, database] of Object.entries(deps.kept)) {
      const real = database.transaction.bind(database)
      vi.spyOn(database, 'transaction').mockImplementation((stores, mode, options) => {
        if (mode === 'readwrite') kept.push(`${name} ${(options as IDBTransactionOptions | undefined)?.durability}`)
        return real(stores, mode, options)
      })
    }
    await browser.sync(deps)
    const log = kept.indexOf('workspaces strict')
    expect(kept.slice(log - 1, log + 1)).toEqual(['git strict', 'workspaces strict'])
    expect(kept.slice(-2)).toEqual(['workspaces strict', 'git default'])
  })

  it('is tried again after a minute, then twice as long each time, up to an hour', async () => {
    const browser = await connected()
    there.before = () => 'cut'
    const waits: number[] = []
    const since = browser.now
    for (let time = 0; time < 9; time++) {
      await browser.sync()
      const row = (await browser.row())!
      waits.push((row.nextAt! - browser.now) / MINUTE)
      expect(row.error).toMatchObject({ code: 'noAnswer', since })
      browser.now = row.nextAt!
    }
    expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60])
    there.before = () => {}
    await browser.sync()
    expect(await browser.row()).toMatchObject({ tries: 0, syncedAt: browser.now })
    expect((await browser.row())!.error).toBeUndefined()
  })

  it('is not tried before the host allows it', async () => {
    const browser = await connected()
    there.before = () => new Response('{"message":"Slow down"}', { status: 429, headers: { 'Retry-After': '1800' } })
    await browser.sync()
    expect(await browser.row()).toMatchObject({ until: browser.now + 30 * MINUTE, nextAt: browser.now + 30 * MINUTE, error: { code: 'later' } })
  })

  it('is not tried again with a token that is refused, until there is another', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    there.tokens.clear()
    expect((await browser.sync())!.failure.code).toBe('notLetIn')
    expect((await browser.row())!.nextAt).toBeUndefined()
    // A change does not make it due either.
    await browser.work((side) => side.do(box(side, 'Stock')))
    expect((await browser.row())!.nextAt).toBeUndefined()
    there.tokens.set('another-token', 'write')
    await prepare(await openBoth(browser.storage), browser.workspace, { repository: there.address, branch: 'main', file: FILE }, 'another-token', browser.now)
    expect(await browser.row()).toMatchObject({ nextAt: browser.now, tries: 0 })
    await browser.sync()
    await agree(browser, ['Shop', 'Bank', 'Till', 'Stock'])
  })

  it('says that the browser is offline where that is why, and syncs where the browser only says so', async () => {
    const browser = await connected()
    await browser.work((side) => side.do(box(side, 'Till')))
    browser.online = false
    there.before = () => 'cut'
    expect((await browser.sync())!.failure.code).toBe('offline')
    // Behind some VPNs a browser knows of no connection and has one.
    there.before = () => {}
    expect(await browser.sync()).toBeUndefined()
    await agree(browser, ['Shop', 'Bank', 'Till'])
  })

  it('gives the file a new name of the workspace, and leaves another one that is only there', async () => {
    const browser = await connected()
    goOn(there, (side) => side.do(box(side, 'Mail')), 'Theirs')
    await browser.sync()
    await browser.work((side) => side.do(box(side, 'Till')))
    await browser.sync()
    const nameThere = () => (core.logFile.read(there.read(FILE)!) as { name: string }).name
    expect(nameThere()).toBe('Theirs')
    await browser.ask('PATCH', `/workspaces/${browser.workspace}`, { name: 'Bookshop' })
    await browser.sync()
    expect(nameThere()).toBe('Bookshop')
    expect(there.tip()!.message).toBe('Update Bookshop')
    const writes = there.writes().length
    await browser.sync()
    expect(there.writes()).toHaveLength(writes)
  })

  it('takes a start over from either side, and the other side goes with it', async () => {
    const browser = await connected()
    await browser.ask('DELETE', `/workspaces/${browser.workspace}/log`)
    await browser.sync()
    expect(boxesIn(there)).toEqual([])
    await browser.work((side) => side.do(box(side, 'New')))
    await browser.sync()
    expect(boxesIn(there)).toEqual(['New'])
    goOn(there, (side) => side.startOver().do(box(side, 'Newer')))
    await browser.sync()
    expect(await browser.boxes()).toEqual(['Newer'])
  })

  it('keeps the token in one store of the databases and sends it to the host alone', async () => {
    const browser = await apart()
    await browser.sync()
    there.before = () => new Response(JSON.stringify({ message: 'the-token is no good' }), { status: 403 })
    const said = await browser.sync()
    expect(JSON.stringify([said, said!.failure.message, said!.failure.stack])).not.toContain('the-token')
    const { gitTokens, ...rest } = await browser.everything()
    expect(gitTokens).toContain('the-token')
    expect(JSON.stringify(rest)).not.toContain('the-token')
    expect(there.commits().some(({ files, message }) => [message, ...files.values()].some((text) => text.includes('the-token')))).toBe(false)
    expect(there.seen.some(({ url, body }) => `${url}${body}`.includes('the-token'))).toBe(false)
  })

  it('has two browsers come to the same, whatever they do and wherever it is cut', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (let seed = 1; seed <= 12; seed++) {
      const random = streamOf(seed * 7919)
      there = make()
      const browsers = [await Browser.with(there, { boxes: ['Shop', 'Bank'] }), await Browser.with(there, { who: 'ben' })]
      for (const browser of browsers) expect(await browser.sync()).toBeUndefined()
      const made = new Set<string>()
      for (let turn = 0; turn < 8; turn++) {
        const browser = browsers[Math.floor(random() * 2)]!
        await browser.work((side) => {
          const before = side.entries.length
          work(side, random, 2, ANYTHING)
          for (const entry of side.entries.slice(before)) if ('id' in entry) made.add(entry.id as string)
        })
        there.before = () => (random() < 0.15 ? 'cut' : random() < 0.15 ? 'lost' : undefined)
        if (random() < 0.7) {
          const one = browsers[Math.floor(random() * 2)]!
          // Some pages are closed in the middle, and some transactions given up.
          const run = broken(await one.deps(), random() < 0.5 ? Math.floor(random() * 20) : Infinity, random() < 0.7 ? 'closed' : 'failed')
          await Promise.race([sync(run.deps, one.workspace), run.gone])
        }
      }
      there.before = () => {}
      for (const browser of [...browsers, ...browsers]) expect(await browser.sync(), `seed ${seed}`).toBeUndefined()
      const [one, other] = await Promise.all(browsers.map((browser) => browser.log()))
      expect(entriesOf(one!), `seed ${seed}`).toEqual(entriesOf(other!))
      // Every change is in the log, or in its place that it was left out.
      const log = JSON.stringify(one!.entries)
      expect([...made].filter((id) => !log.includes(`"${id}"`)), `seed ${seed}`).toEqual([])
      // And each that was left out in one of them, where it was made, is told there and nowhere twice.
      for (const browser of browsers) {
        const told = (await browser.notices()).map(({ notice }) => JSON.stringify(notice))
        expect(new Set(told).size, `seed ${seed}`).toBe(told.length)
      }
    }
  }, 60_000)
})

describe('beside a tab, or after a time, with the app of before there was git', () => {
  let there: GitHub
  let browser: Browser
  beforeEach(async () => {
    there = new GitHub()
    there.commit('README.md', 'Diagrams')
    browser = await Browser.with(there, { boxes: ['Shop', 'Bank'] })
    await browser.sync()
  })
  const added = (name: string) => ({ id: `older ${name}`, type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectAdded', view: 'landscape', kind: 'person', name } })

  it('the database with the workspaces is as that app made it: version 1, two stores', async () => {
    for (const { name, version } of await browser.storage.databases()) expect([name, version]).toEqual([expect.stringMatching(/^drillgram(-git)?$/), 1])
    const { workspaces } = await openBoth(browser.storage)
    expect([...workspaces.objectStoreNames]).toEqual(['log', 'workspaces'])
  })

  it('what it changes goes out: a box, a name, a start over', async () => {
    const older = await browser.older()
    await older.append(browser.workspace, added('Clerk'))
    await older.rename(browser.workspace, 'Bookshop')
    await browser.sync()
    expect(boxesIn(there)).toEqual(['Bank', 'Clerk', 'Shop'])
    expect(core.logFile.read(there.read(FILE)!)).toMatchObject({ name: 'Bookshop' })
    await older.startOver(browser.workspace)
    await older.append(browser.workspace, added('New'))
    await browser.sync()
    expect(boxesIn(there)).toEqual(['New'])
    expect(await browser.boxes()).toEqual(['New'])
  })

  it('its tab, open all the while, writes on after a sync brought something, and what waits of a notice is finished', async () => {
    const older = await browser.older()
    await browser.work((side) => side.do({ type: 'objectRenamed', object: objectOf(side, 'Shop'), name: 'Bookshop' }))
    goOn(there, (side) => side.do({ type: 'objectsRemoved', objects: [objectOf(side, 'Shop')] }))
    const kept = await openBoth(browser.storage)
    // Up to the log, and no further.
    const real = kept.git.transaction.bind(kept.git)
    let written = false
    const only = { ...kept, git: { transaction: (...asked: Parameters<typeof real>) => (written ? { objectStore: () => ({ get: () => ({}), getAll: () => ({}) }) } : real(...asked)) } as unknown as IDBDatabase }
    const done = kept.workspaces.transaction.bind(kept.workspaces)
    let over = () => {}
    const logged = new Promise<void>((resolve) => (over = resolve))
    vi.spyOn(kept.workspaces, 'transaction').mockImplementation((stores, mode, options) => {
      const transaction = done(stores, mode, options)
      if (mode === 'readwrite') transaction.addEventListener('complete', () => ((written = true), over()))
      return transaction
    })
    void browser.sync({ kept: only })
    await logged
    expect(JSON.parse((await browser.everything()).gitNotices!)).toMatchObject([{ waits: true }])
    await older.append(browser.workspace, added('Clerk'))
    await older.rename(browser.workspace, 'Kept')
    // It is told before anything settles it, and after.
    expect(await browser.notices()).toHaveLength(1)
    expect(await settle(await openBoth(browser.storage), browser.workspace)).toBeDefined()
    expect(await browser.notices()).toMatchObject([{ copy: expect.stringContaining('Bookshop') }])
    await browser.sync()
    expect(boxesIn(there)).toEqual(['Bank', 'Clerk'])
    expect(await browser.notices()).toHaveLength(1)
  })

  it('a workspace it deleted takes its place in the repository with it, for another one', async () => {
    await (await browser.older()).remove(browser.workspace)
    const second = ((await browser.ask('POST', '/workspaces', { name: 'Second' })).data as { id: string }).id
    await prepare(await openBoth(browser.storage), second, { repository: there.address, branch: 'main', file: FILE }, 'another-token', browser.now)
    there.tokens.set('another-token', 'write')
    expect(await sync(await browser.deps(), second)).toBeUndefined()
    expect((await browser.everything()).gitTokens).not.toContain('the-token')
  })
})

describe('a workspace\'s row', () => {
  /** An app of today is the older one to the next: what that adds would be lost with the first change made here. */
  it('keeps the fields that this app does not know, whoever writes it', async () => {
    const there = new GitHub()
    there.commit('README.md', 'Diagrams')
    const browser = await Browser.with(there, { boxes: ['Shop', 'Bank'] })
    await browser.sync()
    const { workspaces } = await openBoth(browser.storage)
    type Row = Record<string, unknown>
    const rowNow = async () => (await within(workspaces, 'readonly', ['workspaces'], (transaction) => got(transaction.objectStore('workspaces').get(browser.workspace)))) as Row
    const marked = { ...(await rowNow()), ofALaterApp: 'kept', brought: 'one', dropped: 'another' }
    await within(workspaces, 'readwrite', ['workspaces'], async (transaction) => got(transaction.objectStore('workspaces').put(marked)))
    const at = `/workspaces/${browser.workspace}`
    /** Asks for something that writes the row. */
    const writes = async (method: string, path: string, body?: unknown) => {
      const before = await rowNow()
      expect((await browser.ask(method, path, body)).status, `${method} ${path}`).toBe(200)
      const row = await rowNow()
      expect(row, `${method} ${path} writes`).not.toEqual(before)
      expect(row, `${method} ${path}`).toMatchObject({ ofALaterApp: 'kept', brought: before.brought, dropped: before.dropped })
    }
    await writes('PATCH', at, { name: 'Renamed' })
    await writes('POST', `${at}/opened`)
    await writes('PUT', `${at}/starred`, { starred: true })
    await writes('POST', `${at}/log`, { after: (await browser.log()).head, entries: [{ id: 'more', type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectAdded', view: 'landscape', kind: 'person', name: 'Clerk' } }] })
    expect(await browser.sync()).toBeUndefined()

    // A sync that leaves something out, broken off at each step, and the next one, which finishes it or drops it.
    const seen = new Set<string>()
    for (let last = 0, steps = 0; last <= steps; last++) {
      const name = `Box ${last}`
      await browser.work((side) => side.do(box(side, name)))
      expect(await browser.sync(), `before step ${last}`).toBeUndefined()
      await browser.work((side) => side.do({ type: 'objectRenamed', object: objectOf(side, name), name: `${name} here` }))
      goOn(there, (side) => side.do({ type: 'objectsRemoved', objects: [objectOf(side, name)] }))
      const run = broken(await browser.deps(), last, 'closed')
      await Promise.race([sync(run.deps, browser.workspace), run.gone])
      steps = Math.max(steps, run.steps())
      for (const when of ['broken off', 'then synced']) {
        const row = await rowNow()
        expect(row, `${when} at step ${last}`).toMatchObject({ ofALaterApp: 'kept', starred: true, name: 'Renamed' })
        for (const field of ['brought', 'dropped']) if (row[field] !== (marked as Row)[field]) seen.add(field)
        if (when === 'broken off') await browser.sync()
      }
    }
    expect([...seen].sort()).toEqual(['brought', 'dropped'])
    await writes('DELETE', `${at}/log`)
  }, 30_000)
})

describe('the notices that are kept', () => {
  it('are the last ten, with the newest copies that fit into 64 MB', async () => {
    const browser = await Browser.with(new GitHub(), { boxes: ['Shop'] })
    const kept = await openBoth(browser.storage)
    const job = await begin(kept, browser.workspace)
    const tell = async (says: number, copy: string) => {
      const was = await logOf(kept, job)
      await bring(kept, job, was, { entries: was.rows.map(({ entry }) => entry), notice: { says, copy } }, browser.now)
    }
    for (let one = 1; one <= 12; one++) await tell(one, 'x')
    expect((await browser.notices()).map(({ notice }) => notice)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    await tell(13, 'x'.repeat(COPIES / 2))
    await tell(14, 'x'.repeat(COPIES / 2))
    expect((await browser.notices()).filter(({ copy }) => copy !== undefined).map(({ notice }) => notice)).toEqual([13, 14])
    expect((await browser.notices()).filter(({ bytes }) => bytes === undefined)).toEqual([])
  }, 20_000)
})
