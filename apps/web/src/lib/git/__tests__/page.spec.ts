// @vitest-environment node
import { IDBKeyRange, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GIT, GIT_NOTICES, hearGit, LOG, openBoth, WORKSPACES } from '../../browserDatabase'
import type { GitNews } from '../../browserDatabase'
import { browserServer } from '../../browserServer'
import type { Answer } from '../../browserServer'
import { gitPage } from '../page'
import type { GitPage, PageDeps } from '../page'
import { work } from '../work'
import type { Asked, Said } from '../work'
import type { SyncDeps } from '../sync'
import { box, boxesIn, broken, Browser, FILE, goOn, objectOf } from './browsers'
import { GitHub, GitLab } from './standIns'

vi.stubGlobal('IDBKeyRange', IDBKeyRange)

const SECOND = 1000
const MINUTE = 60 * SECOND
const TOKEN = 'the-token'

/** Locks as a browser has them: one after the other, for all its tabs; a tab that is closed lets go. */
class Locks {
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly held = new Set<string>()
  readonly of = (closed: Promise<void>): PageDeps['locks'] =>
    ({
      request: (name: string, does: () => Promise<unknown>) => {
        const mine = (this.queues.get(name) ?? Promise.resolve()).then(async () => {
          this.held.add(name)
          try {
            return await Promise.race([does(), closed.then(() => new Promise<never>((_, reject) => reject(new Error('closed'))))])
          } finally {
            this.held.delete(name)
          }
        })
        this.queues.set(name, mine.catch(() => {}))
        return mine
      },
      query: async () => ({ held: [...this.held].map((name) => ({ name })) }),
    }) as unknown as PageDeps['locks']
}

/** A tab of a browser that keeps workspaces in git. */
interface Tab {
  ask: ReturnType<typeof browserServer>
  page: GitPage
  asked: Asked[]
  visible: boolean
  fire: (event: 'visible' | 'online') => void
  close: () => void
}

/** A worker, which can be ended: from then on it does nothing more. */
function worker(deps: SyncDeps, asked: Asked, ends?: AbortSignal): Promise<Said> {
  const alive = (database: IDBDatabase) => ({ transaction: (...all: Parameters<IDBDatabase['transaction']>) => (ends?.aborted ? { objectStore: () => ({ get: () => ({}), getAll: () => ({}), getAllKeys: () => ({}) }) } : database.transaction(...all)) }) as unknown as IDBDatabase
  const kept = { workspaces: alive(deps.kept.workspaces), git: alive(deps.kept.git) }
  const ended = new Promise<Said>((resolve) => ends?.addEventListener('abort', () => resolve({ went: 'ended' })))
  return Promise.race([ended, work({ ...deps, kept, fetch: (...sent) => (ends?.aborted ? new Promise(() => {}) : deps.fetch(...sent)) }, asked)])
}

/** Lets everything go on that waits for nothing but the database. */
async function settled(): Promise<void> {
  for (let turn = 0; turn < 120; turn++) await new Promise((resolve) => setImmediate(resolve))
}

describe('a workspace in git, as the page has it', () => {
  let there: GitHub | GitLab
  let browser: Browser
  let locks: Locks
  let tabs: Tab[]

  const open = (over: Partial<PageDeps> = {}): Tab => {
    const listeners = { visible: new Set<() => void>(), online: new Set<() => void>() }
    let gone = () => {}
    const closed = new Promise<void>((resolve) => (gone = resolve))
    const tab = { asked: [], visible: true } as unknown as Tab
    tab.page = gitPage({
      storage: browser.storage,
      ask: async (asked, _, ends) => {
        tab.asked.push(asked)
        return worker(await browser.deps(), asked, ends)
      },
      locks: locks.of(closed),
      now: () => browser.now,
      online: () => browser.online,
      visible: () => tab.visible,
      on: (event, then) => {
        listeners[event].add(then)
        return () => listeners[event].delete(then)
      },
      ...over,
    })
    tab.ask = browserServer(browser.storage, () => {}, async () => tab.page.answer)
    tab.fire = (event) => listeners[event].forEach((then) => then())
    tab.close = () => {
      tab.page.stop()
      gone()
    }
    tabs.push(tab)
    return tab
  }

  beforeEach(async () => {
    there = new GitHub()
    there.commit('README.md', 'Diagrams')
    browser = new Browser(there)
    locks = new Locks()
    tabs = []
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: browser.now })
    browser.workspace = ((await browser.ask('GET', '/workspaces')).data as { id: string }[])[0]!.id
    await browser.work((side) => side.do(box(side, 'Shop'), box(side, 'Bank')))
  })
  afterEach(() => {
    tabs.forEach((tab) => tab.close())
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  const at = (rest = '') => `/workspaces/${browser.workspace}/git${rest}`
  const place = (over: object = {}) => ({ repository: there.address, branch: 'main', file: FILE, token: TOKEN, ...over })
  const git = async (tab: Tab) => ((await tab.ask('GET', at())).data as { git: Record<string, unknown> }).git
  const pass = async (ms: number) => {
    browser.now += ms
    await vi.advanceTimersByTimeAsync(ms)
    await settled()
  }
  /** Both sides have two boxes. */
  const connected = async (tab: Tab): Promise<void> => {
    expect(await tab.ask('PUT', at(), place())).toMatchObject({ status: 200 })
    expect(await tab.ask('POST', at('/sync'), {})).toMatchObject({ status: 200, data: { git: { connected: true, error: null } } })
    await settled()
    there.seen.length = 0
    tab.asked.length = 0
  }

  describe('is asked under /git', () => {
    it('says that it can, before anything is loaded or kept for it', async () => {
      const load = vi.fn<() => Promise<GitPage['answer']>>()
      const ask = browserServer(browser.storage, () => {}, load)
      expect(await ask('GET', at())).toEqual({ status: 200, data: { available: true, with: 'token', git: null } })
      expect(await ask('GET', at('/notices'))).toEqual({ status: 200, data: [] })
      expect((await ask('GET', '/workspaces/none/git')).status).toBe(404)
      expect(load).not.toHaveBeenCalled()
      expect((await browser.storage.databases()).map(({ name }) => name)).toEqual(['drillgram'])
    })

    it('says that a part of the app did not load', async () => {
      const ask = browserServer(browser.storage, () => {}, () => Promise.reject(new Error('A part of Drillgram did not load.')))
      expect(await ask('PUT', at(), place())).toEqual({ status: 503, data: { error: 'A part of Drillgram did not load.' } })
    })

    it('prepares, connects, syncs and disconnects', async () => {
      const tab = open()
      const { data } = await tab.ask('PUT', at(), place({ repository: `${there.address}.git/` }))
      expect(data).toEqual({ available: true, with: 'token', git: { repository: there.address, branch: 'main', file: FILE, hasToken: true, connected: false, syncing: false, syncedAgo: null, commit: '', error: null } })
      expect(there.writes()).toEqual(['POST /repos/team/diagrams/git/blobs'])
      const synced = await tab.ask('POST', at('/sync'), {})
      expect(synced).toMatchObject({ status: 200, data: { git: { connected: true, syncedAgo: 0, commit: there.tip()!.id, error: null } } })
      expect(boxesIn(there)).toEqual(['Bank', 'Shop'])
      await settled()
      browser.now += 90 * SECOND
      expect(await git(tab)).toMatchObject({ syncedAgo: 90, syncing: false })
      expect(await tab.ask('DELETE', at())).toEqual({ status: 204, data: undefined })
      expect(await git(tab)).toBeNull()
      expect((await tab.ask('DELETE', at())).status).toBe(404)
      expect((await tab.ask('POST', at('/sync'), {})).status).toBe(404)
      expect((await tab.ask('POST', at('/file'), {})).status).toBe(404)
      const { gitTokens } = await browser.everything()
      expect(gitTokens).toBe('[]')
      expect(there.read(FILE)).toBeDefined()
    })

    it.each([
      ['repository', { repository: 'http://github.com/team/diagrams' }],
      ['repository', { repository: 'git@github.com:team/diagrams.git' }],
      ['repository', { repository: 'https://ada:secret@github.com/team/diagrams' }],
      ['repository', { repository: 'https://github.com/team/nothing' }],
      ['repository', { repository: undefined }],
      ['branch', { branch: 'a..b' }],
      ['branch', { branch: 'nothing' }],
      ['file', { file: '../x' }],
      ['file', { file: '.git/config' }],
      ['token', { token: undefined }],
      ['token', { token: 'with a space' }],
      ['token', { token: 'wrong' }],
    ])('says at the field %s what is wrong with %j, and keeps nothing', async (field, over) => {
      const { status, data } = await open().ask('PUT', at(), place(over))
      expect({ status, data }).toEqual({ status: 400, data: { field, error: expect.stringMatching(/\.$/) } })
      expect(JSON.stringify(data)).not.toMatch(/secret|with a space/)
      expect((await browser.everything()).gitTokens).toBe('[]')
    })

    it('keeps the token that is there, for the same host alone', async () => {
      const tab = open()
      await tab.ask('PUT', at(), place())
      expect(await tab.ask('PUT', at(), place({ token: undefined, file: 'other.json' }))).toMatchObject({ status: 200, data: { git: { file: 'other.json', hasToken: true } } })
      const said = await tab.ask('PUT', at(), place({ token: '', repository: 'https://gitlab.example.org/team/diagrams' }))
      expect(said).toEqual({ status: 400, data: { field: 'token', error: 'Give a token for gitlab.example.org.' } })
      expect(there.seen.every(({ url }) => url.hostname === 'api.github.com')).toBe(true)
    })

    it('takes a new token while it is connected, and no other place', async () => {
      const tab = open()
      await connected(tab)
      expect(await tab.ask('PUT', at(), place({ file: 'other.json' }))).toEqual({ status: 409, data: { error: 'This workspace is connected already. Disconnect it first.' } })
      there.tokens.delete(TOKEN)
      expect(await tab.ask('POST', at('/sync'), {})).toMatchObject({ data: { git: { connected: true, error: { code: 'notLetIn', message: 'github.com does not take the token any more. Give a new one.', sinceAgo: 0 } } } })
      await browser.work((side) => side.do(box(side, 'Till')))
      there.seen.length = 0
      await pass(120 * MINUTE)
      tab.fire('visible')
      tab.fire('online')
      await settled()
      expect(there.seen).toEqual([])
      there.tokens.set('new-token', 'write')
      expect(await tab.ask('PUT', at(), place({ token: 'new-token' }))).toMatchObject({ status: 200, data: { git: { connected: true, error: null } } })
      await settled()
      expect(boxesIn(there)).toEqual(['Bank', 'Shop', 'Till'])
    })

    it('refuses a file that another workspace of this browser is kept in', async () => {
      const tab = open()
      await connected(tab)
      const { id } = (await tab.ask('POST', '/workspaces', { name: 'Second' })).data as { id: string }
      await tab.ask('PUT', `/workspaces/${id}/git`, place())
      const taken = { status: 200, data: { git: { connected: false, error: { code: 'taken', message: 'Another workspace of this browser is kept in this file already.', words: '' } } } }
      expect(await tab.ask('POST', `/workspaces/${id}/git/sync`, {})).toMatchObject(taken)
      // It stands there for the next look too, in another tab as well, and nothing is tried by itself.
      expect(await open().ask('GET', `/workspaces/${id}/git`)).toMatchObject(taken)
      there.seen.length = 0
      await pass(6 * MINUTE)
      expect(await tab.ask('GET', `/workspaces/${id}/git`)).toMatchObject(taken)
      expect(there.writes()).toEqual([])
      // Let go of by the first, it is this one's at the next press: an empty workspace takes what is there.
      await tab.ask('DELETE', at())
      expect(await tab.ask('POST', `/workspaces/${id}/git/sync`, {})).toMatchObject({ status: 200, data: { git: { connected: true, error: null } } })
    })

    it('gives the file as it is now, and says why it cannot', async () => {
      goOn(there, (side) => side.do(box(side, 'Ship')), 'Harbour')
      const tab = open()
      await tab.ask('PUT', at(), place())
      expect(await tab.ask('POST', at('/sync'), {})).toMatchObject({ data: { git: { connected: false, error: { code: 'another', message: 'This file is another workspace, "Harbour".' } } } })
      expect(await tab.ask('POST', at('/file'), {})).toMatchObject({ status: 200, data: { name: 'Harbour', entries: [{ event: { name: 'Ship' } }] } })
      there.commit(FILE, undefined)
      expect(await tab.ask('POST', at('/file'), {})).toMatchObject({ status: 409, data: { error: expect.stringContaining('not in the repository any more') } })
    })

    it('lists the notices, the newest first, and gives the copy of each', async () => {
      const tab = open()
      await connected(tab)
      for (const name of ['Shop', 'Bank']) {
        await browser.work((side) => side.do({ type: 'objectRenamed', object: objectOf(side, name), name: `Old ${name}` }))
        goOn(there, (side) => side.do({ type: 'objectsRemoved', objects: [objectOf(side, name)] }))
        await tab.ask('POST', at('/sync'), {})
        browser.now += MINUTE
      }
      const { data } = await tab.ask('GET', at('/notices'))
      const all = data as { id: string; ago: number; notice: { leftOut: { says: string }[] }; file: string }[]
      expect(all.map(({ ago, notice, file }) => [ago, notice.leftOut[0]!.says.includes('Old Bank'), file])).toEqual([[60, true, 'kept'], [120, false, 'kept']])
      expect(JSON.stringify((await tab.ask('GET', at(`/notices/${all[1]!.id}/file`))).data)).toContain('Old Shop')
      expect((await tab.ask('GET', at('/notices/none/file'))).status).toBe(404)
    })

    it('forgets all of it with the workspace', async () => {
      const tab = open()
      await connected(tab)
      expect((await tab.ask('DELETE', `/workspaces/${browser.workspace}`)).status).toBe(204)
      const { git, gitTokens, gitFiles } = await browser.everything()
      expect([git, gitTokens, gitFiles]).toEqual(['[]', '[]', '[]'])
      expect((await tab.ask('GET', at())).status).toBe(404)
    })

    it('answers after 25 seconds that it still syncs, and goes on', async () => {
      const tab = open()
      await tab.ask('PUT', at(), place())
      let release = () => {}
      const waits = new Promise<void>((resolve) => (release = resolve))
      const slow = open({ ask: async (asked) => (await waits, work(await browser.deps(), asked)) })
      const answer = slow.ask('POST', at('/sync'), {})
      await settled()
      await vi.advanceTimersByTimeAsync(25 * SECOND)
      expect((await answer).data).toMatchObject({ git: { syncing: true, connected: false } })
      // Another tab sees it too.
      expect(await git(tab)).toMatchObject({ syncing: true })
      release()
      await settled()
      expect(await git(tab)).toMatchObject({ syncing: false, connected: true })
    })
  })

  describe('is synced by itself', () => {
    it('30 seconds after the last change, and at the latest 5 minutes after the first', async () => {
      const tab = open()
      await connected(tab)
      await tab.ask('PATCH', `/workspaces/${browser.workspace}`, { name: 'Bookshop' })
      await settled()
      await pass(29 * SECOND)
      expect(there.writes()).toEqual([])
      await pass(SECOND)
      expect(there.writes()).toHaveLength(1)
      const from = browser.now
      for (let change = 0; there.writes().length === 1 && change < 40; change++) {
        await browser.work((side) => side.do(box(side, `Box ${change}`)))
        await settled()
        await pass(20 * SECOND)
      }
      expect(browser.now - from).toBe(5 * MINUTE)
      expect(boxesIn(there)).toContain('Box 14')
    })

    it('30 seconds after the change itself, however long the browser takes to note it', async () => {
      let opens: Promise<void> | undefined
      /** The browser's databases, which open only when `opens` says so. */
      const storage = {
        open(name: string, version?: number) {
          const request = browser.storage.open(name, version)
          const wait = opens
          if (wait) Object.defineProperty(request, 'onsuccess', { set: (done: () => void) => request.addEventListener('success', () => void wait.then(() => done.call(request))) })
          return request
        },
      } as IDBFactory
      const tab = open({ storage })
      await connected(tab)
      let goes = () => {}
      opens = new Promise((resolve) => (goes = resolve))
      await browser.work((side) => side.do(box(side, 'Till')))
      await settled()
      await pass(20 * SECOND)
      opens = undefined
      goes()
      await settled()
      await pass(9 * SECOND)
      expect(there.writes()).toEqual([])
      await pass(SECOND)
      expect(boxesIn(there)).toContain('Till')
    })

    it('every 5 minutes while the page is visible, and when it is looked at again', async () => {
      const tab = open()
      await connected(tab)
      await pass(5 * MINUTE)
      expect(there.seen).toHaveLength(1)
      await pass(5 * MINUTE)
      expect(there.seen).toHaveLength(2)
      tab.visible = false
      await pass(5 * MINUTE)
      await pass(5 * MINUTE)
      expect(there.seen).toHaveLength(2)
      // What was changed goes out all the same.
      await browser.work((side) => side.do(box(side, 'Till')))
      await settled()
      await pass(30 * SECOND)
      expect(boxesIn(there)).toContain('Till')
      await pass(MINUTE)
      goOn(there, (side) => side.do(box(side, 'Mail')))
      tab.visible = true
      tab.fire('visible')
      await settled()
      expect(await browser.boxes()).toContain('Mail')
    })

    it('when the browser is online again, and never before the host allows it', async () => {
      const tab = open()
      await connected(tab)
      await browser.work((side) => side.do(box(side, 'Till')))
      await settled()
      browser.online = false
      there.before = () => 'cut'
      await pass(30 * SECOND)
      expect(await git(tab)).toMatchObject({ error: { code: 'offline' } })
      browser.online = true
      there.before = () => {}
      tab.fire('online')
      await settled()
      expect(boxesIn(there)).toContain('Till')
      there.before = () => new Response('{}', { status: 429, headers: { 'Retry-After': '7200' } })
      await pass(5 * MINUTE)
      expect(await git(tab)).toMatchObject({ error: { code: 'later', message: 'github.com asks not to be asked again for 2 hours.' } })
      there.seen.length = 0
      there.before = () => {}
      for (const event of ['visible', 'online'] as const) tab.fire(event)
      await settled()
      await tab.ask('POST', at('/sync'), {})
      await pass(60 * MINUTE)
      await pass(59 * MINUTE)
      expect(there.seen).toEqual([])
      await pass(MINUTE)
      expect(there.seen).toHaveLength(1)
      expect(await git(tab)).toMatchObject({ error: null })
    })

    it('not before the host allows it, though it was given a new token', async () => {
      const tab = open()
      await connected(tab)
      there.before = () => new Response('{}', { status: 429, headers: { 'Retry-After': '7200' } })
      await tab.ask('POST', at('/sync'), {})
      there.before = () => {}
      there.tokens.set('new-token', 'write')
      expect((await tab.ask('PUT', at(), place({ token: 'new-token' }))).status).toBe(200)
      await settled()
      there.seen.length = 0
      await pass(MINUTE)
      for (const event of ['visible', 'online'] as const) tab.fire(event)
      await settled()
      expect(there.seen).toEqual([])
      await pass(119 * MINUTE)
      expect(there.seen).toHaveLength(1)
    })

    it('by one tab, and the others see the result', async () => {
      const [one, other] = [open(), open()]
      const heard: GitNews[] = []
      const stop = hearGit((news) => heard.push(news))
      await connected(one)
      other.page.start()
      await settled()
      there.seen.length = 0
      goOn(there, (side) => side.do(box(side, 'Mail')))
      await pass(5 * MINUTE)
      expect(there.seen.filter(({ url }) => url.pathname.includes('/ref/'))).toHaveLength(1)
      expect(one.asked.length + other.asked.length).toBe(1)
      expect(heard).toContainEqual({ workspace: browser.workspace, brought: 3 })
      expect(await git(other)).toMatchObject({ syncedAgo: 0 })
      stop()
    })

    it('by the next tab when the one that did it is closed in the middle', async () => {
      const one = open()
      await connected(one)
      one.close()
      const hanging = open({ ask: () => new Promise(() => {}) })
      const other = open()
      await browser.work((side) => side.do(box(side, 'Till')))
      hanging.page.start()
      await settled()
      await pass(30 * SECOND)
      other.page.start()
      await settled()
      expect(boxesIn(there)).not.toContain('Till')
      vi.spyOn(console, 'error').mockImplementation(() => {})
      hanging.close()
      await settled()
      expect(boxesIn(there)).toContain('Till')
    })

    it('when a page is opened after it was due, and forgets a token that was never connected with', async () => {
      const tab = open()
      await connected(tab)
      const { id } = (await tab.ask('POST', '/workspaces', { name: 'Second' })).data as { id: string }
      await tab.ask('PUT', `/workspaces/${id}/git`, place({ file: 'second.json' }))
      await browser.work((side) => side.do(box(side, 'Till')))
      tab.close()
      await pass(8 * 24 * 60 * MINUTE)
      expect(boxesIn(there)).not.toContain('Till')
      open().page.start()
      await settled()
      expect(boxesIn(there)).toContain('Till')
      const { gitTokens } = await browser.everything()
      expect(JSON.parse(gitTokens!)).toHaveLength(1)
    })

    it('though the clock was put back since', async () => {
      const tab = open()
      await connected(tab)
      tab.close()
      browser.now -= 365 * 24 * 60 * MINUTE
      goOn(there, (side) => side.do(box(side, 'Mail')))
      open().page.start()
      await settled()
      for (let hour = 0; hour < 13; hour++) await pass(5 * MINUTE)
      expect(await browser.boxes()).toContain('Mail')
    })
  })

  describe('beside the app of before there was git', () => {
    it('sends what that one changed with the next due sync, though nobody looks at the page', async () => {
      const tab = open()
      await connected(tab)
      const older = await browser.older()
      tab.visible = false
      await older.rename(browser.workspace, 'Bookshop')
      await pass(5 * MINUTE)
      await pass(5 * MINUTE)
      expect(there.tip()!.message).toBe('Update Bookshop')
      const writes = there.writes().length
      await pass(5 * MINUTE)
      await pass(5 * MINUTE)
      expect(there.writes()).toHaveLength(writes)
      await older.startOver(browser.workspace)
      tab.close()
      browser.now += MINUTE
      open().page.start()
      await settled()
      expect(boxesIn(there)).toEqual([])
    })

    it.each(['while a page is open', 'before the next one starts'])('forgets the token and all else of a workspace that one deleted, %s', async (when) => {
      const tab = open()
      await connected(tab)
      await browser.work((side) => side.do({ type: 'objectRenamed', object: objectOf(side, 'Shop'), name: 'Old' }))
      goOn(there, (side) => side.do({ type: 'objectsRemoved', objects: [objectOf(side, 'Shop')] }))
      await tab.ask('POST', at('/sync'), {})
      expect((await browser.everything()).gitCopies).toContain('Old')
      if (when.startsWith('before')) tab.close()
      await (await browser.older()).remove(browser.workspace)
      if (when.startsWith('before')) open().page.start()
      else await pass(5 * MINUTE)
      await settled()
      const { workspaces, log, ...git } = await browser.everything()
      expect([workspaces, log]).toEqual(['[]', '[]'])
      expect(git).toEqual({ git: '[]', gitTokens: '[]', gitFiles: '[]', gitNotices: '[]', gitCopies: '[]' })
    })
  })

  it('"Disconnect" ends a sync that hangs in another tab, and one that waits for its turn, and is answered', async () => {
    const other = open()
    await connected(other)
    const { id } = (await other.ask('POST', '/workspaces', { name: 'Second' })).data as { id: string }
    await other.ask('PUT', `/workspaces/${id}/git`, place({ file: 'second.json' }))
    let hangs = 0
    const tab = open({ ask: (_, __, ends) => new Promise((resolve) => (hangs++, ends!.addEventListener('abort', () => resolve({ went: 'ended' })))) })
    void tab.ask('POST', at('/sync'), {})
    await settled()
    void tab.ask('POST', `/workspaces/${id}/git/sync`, {})
    await settled()
    expect(hangs).toBe(1)
    expect((await other.ask('DELETE', `/workspaces/${id}/git`)).status).toBe(204)
    expect((await other.ask('DELETE', at())).status).toBe(204)
    expect(hangs).toBe(1)
    expect(await browser.everything()).toMatchObject({ git: '[]', gitTokens: '[]' })
  })

  const UNSEEN = { status: 409, data: { error: 'A sync left something out that you have not seen yet. Look at it, then disconnect.' } }
  const notices = async (tab: Tab) => (await tab.ask('GET', at('/notices'))).data as { id: string; file: string }[]
  /** He deletes "Shop" while it gets another name here. */
  const apart = async (name: string) => {
    await browser.work((side) => side.do({ type: 'objectRenamed', object: objectOf(side, 'Shop'), name }))
    goOn(there, (side) => side.do({ type: 'objectsRemoved', objects: [objectOf(side, 'Shop')] }))
  }

  it('"Disconnect" takes no notice away that was not before who pressed it, and says so', async () => {
    const tab = open()
    await connected(tab)
    await apart('Old')
    const other = open()
    expect(await other.ask('POST', at('/sync'), {})).toMatchObject({ data: { git: { error: null } } })
    // With what the page showed, or from one that does not say it.
    for (const sent of [{ seen: [] }, { seen: ['another'] }, undefined]) expect(await tab.ask('DELETE', at(), sent)).toEqual(UNSEEN)
    const [one, ...more] = await notices(tab)
    expect([one!.file, more]).toEqual(['kept', []])
    expect(JSON.stringify((await tab.ask('GET', at(`/notices/${one!.id}/file`))).data)).toContain('Old')
    // It is as connected as before.
    await browser.work((side) => side.do(box(side, 'Till')))
    expect(await tab.ask('POST', at('/sync'), {})).toMatchObject({ data: { git: { connected: true, error: null } } })
    expect(boxesIn(there)).toEqual(['Bank', 'Till'])
    expect(await tab.ask('DELETE', at(), { seen: [one!.id] })).toEqual({ status: 204, data: undefined })
    expect(await browser.everything()).toMatchObject({ git: '[]', gitTokens: '[]', gitFiles: '[]', gitNotices: '[]', gitCopies: '[]' })
  })

  it('"Disconnect" waits ten seconds for a tab that does not answer, says so, and does nothing after that', async () => {
    const tab = open()
    await connected(tab)
    let goOnThere = () => {}
    const frozen = open({ ask: () => new Promise((resolve) => (goOnThere = () => resolve({ went: 'well' }))) })
    void frozen.ask('POST', at('/sync'), {})
    await settled()
    const before = await browser.everything()
    let answer: Answer | undefined
    void tab.ask('DELETE', at(), { seen: [] }).then((said) => (answer = said))
    await settled()
    await pass(9 * SECOND)
    expect(answer).toBeUndefined()
    await pass(SECOND)
    expect(answer).toEqual({ status: 503, data: { error: 'Another tab is syncing this workspace and does not answer. Look at that tab, or close it, then disconnect.' } })
    goOnThere()
    await settled()
    expect(await browser.everything()).toEqual(before)
    expect((await tab.ask('DELETE', at(), { seen: [] })).status).toBe(204)
  })

  /** Another tab was put to sleep in the middle of a transaction: whoever wants the same stores waits. Gives what wakes it. */
  const asleepWith = async (database: 'workspaces' | 'git', stores: string[]): Promise<() => void> => {
    const kept = await openBoth(browser.storage)
    const transaction = kept[database].transaction(stores, 'readwrite')
    let awake = false
    // A transaction lives for as long as it is asked something.
    const goesOn = () => {
      if (!awake) transaction.objectStore(stores[0]!).count().onsuccess = goesOn
    }
    goesOn()
    return () => {
      awake = true
      kept.workspaces.close()
      kept.git.close()
    }
  }

  it.each([
    ['the store of the workspaces', 'workspaces', [WORKSPACES, LOG]],
    ['the store of git', 'git', [GIT, GIT_NOTICES]],
  ] as const)('"Disconnect" gives up after ten seconds in all where %s does not answer, takes nothing away, and the next press does it', async (_, database, stores) => {
    const tab = open()
    await connected(tab)
    const before = await browser.everything()
    const wake = await asleepWith(database, [...stores])
    let answer: Answer | undefined
    void tab.ask('DELETE', at(), { seen: [] }).then((said) => (answer = said))
    await settled()
    await pass(9 * SECOND)
    expect(answer).toBeUndefined()
    await pass(SECOND)
    expect(answer).toEqual({ status: 503, data: { error: 'Another tab is syncing this workspace and does not answer. Look at that tab, or close it, then disconnect.' } })
    // Nor later, as the store answers again.
    wake()
    await settled()
    expect(await browser.everything()).toEqual(before)
    expect((await tab.ask('DELETE', at(), { seen: [] })).status).toBe(204)
    expect(await browser.everything()).toMatchObject({ git: '[]', gitTokens: '[]' })
  })

  it('"Disconnect" that gave up before it knew the workspace ends no sync any more', async () => {
    const tab = open()
    await connected(tab)
    let [syncs, ended] = [false, false]
    const other = open({ ask: (_, __, ends) => new Promise(() => ((syncs = true), ends!.addEventListener('abort', () => (ended = true)))) })
    void other.ask('POST', at('/sync'), {})
    await settled()
    const wake = await asleepWith('workspaces', [WORKSPACES, LOG])
    void tab.ask('DELETE', at(), { seen: [] })
    await settled()
    await pass(10 * SECOND)
    wake()
    await settled()
    expect([syncs, ended]).toEqual([true, false])
  })

  /** A tab syncs, as something came that this workspace's own change does not fit, and stops before one step after the other. */
  it.each(['Disconnect', 'the workspace is deleted'])('nothing on its way is written after "%s" was answered, wherever the sync is', async (what) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let steps = 0
    const answers = new Set<number>()
    for (let last = 0; last <= steps; last++) {
      there = new GitHub()
      there.commit('README.md', 'Diagrams')
      browser = new Browser(there)
      browser.workspace = ((await browser.ask('GET', '/workspaces')).data as { id: string }[])[0]!.id
      await browser.work((side) => side.do(box(side, 'Shop'), box(side, 'Bank')))
      const other = open()
      await connected(other)
      await apart('Old')
      // The one that syncs is another tab than the one that is asked, and is ended or, every second time, says nothing of it.
      let answered: Promise<[Answer, Record<string, string>]> | undefined
      let run: ReturnType<typeof broken> | undefined
      const tab = open({
        ask: async (asked, _, ends) => {
          run = broken(await browser.deps(), last, async () => {
            // And all that is kept as it is answered.
            answered = other.ask('DELETE', what === 'Disconnect' ? at() : `/workspaces/${browser.workspace}`).then(async (answer) => [answer, await browser.everything()])
            await settled()
          })
          return worker(run.deps, asked, last % 2 === 0 ? ends : undefined)
        },
      })
      void tab.ask('POST', at('/sync'), {})
      await settled()
      await settled()
      steps = Math.max(steps, run!.steps())
      if (answered === undefined) continue
      let [answer, before] = await answered
      answers.add(answer.status)
      if (answer.status === 409) {
        // The sync had left it out by then: told, with its copy, and nothing is taken away before that was seen.
        expect(answer, `at step ${last}`).toEqual(UNSEEN)
        const told = await notices(other)
        expect(told.map(({ file }) => file), `at step ${last}`).toEqual(['kept'])
        expect(JSON.stringify((await other.ask('GET', at(`/notices/${told[0]!.id}/file`))).data), `at step ${last}`).toContain('Old')
        answer = await other.ask('DELETE', at(), { seen: told.map(({ id }) => id) })
        before = await browser.everything()
      } else if (what === 'Disconnect') expect(await browser.boxes(), `at step ${last}`).toContain('Old')
      expect(answer, `at step ${last}`).toEqual({ status: 204, data: undefined })
      expect([before.git, before.gitTokens, before.gitFiles, before.gitNotices, before.gitCopies], `at step ${last}`).toEqual(['[]', '[]', '[]', '[]', '[]'])
      const sent = there.commits().length
      await settled()
      await pass(6 * MINUTE)
      expect(await browser.everything(), `at step ${last}`).toEqual(before)
      expect(there.commits()).toHaveLength(sent)
      tabs.forEach((one) => one.close())
    }
    expect(steps).toBeGreaterThan(12)
    expect([...answers].sort()).toEqual(what === 'Disconnect' ? [204, 409] : [204])
  }, 60_000)

  describe('says what the browser lacks, and loses nothing', () => {
    it('without Web Locks: nothing is synced', async () => {
      const tab = open({ locks: undefined })
      await tab.ask('PUT', at(), place())
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { data } = await tab.ask('POST', at('/sync'), {})
      expect(data).toMatchObject({ git: { error: { code: 'noLocks', message: expect.stringContaining('Web Locks') } } })
      expect(there.read(FILE)).toBeUndefined()
    })

    it('without room, not even for why it failed: it is told all the same, and tried again after a while', async () => {
      const tab = open()
      await connected(tab)
      goOn(there, (side) => side.do(box(side, 'Mail')))
      for (const write of ['add', 'put'] as const) {
        const real = IDBObjectStore.prototype[write]
        vi.spyOn(IDBObjectStore.prototype, write).mockImplementation(function (this: IDBObjectStore, ...record: Parameters<typeof real>) {
          const request = real.apply(this, record)
          const transaction = this.transaction as unknown as { _abort(name: string): void }
          queueMicrotask(() => transaction._abort('QuotaExceededError'))
          return request
        })
      }
      const { data } = await tab.ask('POST', at('/sync'), {})
      expect(data).toMatchObject({ git: { connected: true, error: { code: 'full', message: expect.stringContaining('no room left'), sinceAgo: 0 } } })
      await settled()
      tab.asked.length = 0
      for (let time = 0; time < 10; time++) await pass(MINUTE)
      expect(tab.asked.length).toBeGreaterThan(1)
      expect(tab.asked.length).toBeLessThan(6)
      vi.restoreAllMocks()
      await tab.ask('POST', at('/sync'), {})
      expect(await browser.boxes()).toEqual(['Bank', 'Mail', 'Shop'])
      expect(await git(tab)).toMatchObject({ error: null })
    })

    it('without a connection, where the worker is not there either', async () => {
      browser.online = false
      const tab = open({ ask: async () => ({ went: 'wrong', why: { code: 'notLoaded', words: '', stops: false } }) })
      expect(await tab.ask('PUT', at(), place())).toEqual({ status: 400, data: { field: 'repository', error: 'This browser is offline. The workspace is synced once there is a connection again.' } })
    })

    it('where the worker did not load, or was given up', async () => {
      const tab = open({ ask: async () => ({ went: 'wrong', why: { code: 'notLoaded', words: '', stops: false } }) })
      const other = open()
      await connected(other)
      other.close()
      expect(await tab.ask('POST', at('/sync'), {})).toMatchObject({ data: { git: { connected: true, error: { code: 'notLoaded' } } } })
      expect(await browser.row()).toMatchObject({ tries: 1, nextAt: browser.now + MINUTE })
    })
  })

  it('has the token in no answer, no log, no file, no notice and no message', async () => {
    const said: unknown[] = []
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...words) => void said.push(words))
    const tab = open()
    const heard: GitNews[] = []
    const stop = hearGit((news) => heard.push(news))
    const asked = async (method: string, path: string, body?: unknown): Promise<Answer> => {
      const answer = await tab.ask(method, path, body)
      said.push(answer)
      return answer
    }
    await asked('PUT', at(), place({ branch: 'nothing' }))
    await asked('PUT', at(), place())
    await asked('POST', at('/sync'), {})
    await browser.work((side) => side.do({ type: 'objectRenamed', object: objectOf(side, 'Shop'), name: 'Old' }))
    goOn(there, (side) => side.do({ type: 'objectsRemoved', objects: [objectOf(side, 'Shop')] }))
    await asked('POST', at('/sync'), {})
    for (const fault of [new Response(`{"message":"${TOKEN} is no good"}`, { status: 403 }), new Response(TOKEN, { status: 500 }), 'cut'] as const) {
      there.before = () => (fault instanceof Response ? fault.clone() : fault)
      await asked('POST', at('/sync'), {})
      await asked('PUT', at(), place())
      await asked('POST', at('/file'), {})
    }
    for (const rest of ['', '/notices']) await asked('GET', at(rest))
    const [{ id }] = (await tab.ask('GET', at('/notices'))).data as [{ id: string }]
    await asked('GET', at(`/notices/${id}/file`))
    await asked('GET', '/workspaces')
    await asked('GET', `/workspaces/${browser.workspace}/log?after=0`)
    await asked('GET', '/session')
    await settled()
    stop()
    expect(said.length).toBeGreaterThan(15)
    const all = [said, heard].map((one) => JSON.stringify(one, (_, value: unknown) => (value instanceof Error ? `${value.message} ${value.stack}` : value))).join()
    expect(all).not.toContain(TOKEN)
    const { gitTokens, ...stores } = await browser.everything()
    expect(gitTokens).toContain(TOKEN)
    expect(JSON.stringify(stores)).not.toContain(TOKEN)
    expect(JSON.stringify(there.commits().map(({ message, files }) => [message, ...files.values()]))).not.toContain(TOKEN)
  })
})
