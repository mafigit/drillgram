import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openBoth } from '../browserDatabase'
import type { GitPage } from '../git/page'
import { prepare } from '../git/kept'
import { memoryFolder } from './memoryFolder'

// When the app without a server loads what syncs its workspaces with their repositories (J200): once one has
// any, or somebody asks. The first load of everybody else gets no larger by it.

const git = { answer: vi.fn<GitPage['answer']>(async () => ({ status: 200, data: 'by git' })), start: vi.fn<() => void>(), tidy: vi.fn<() => Promise<void>>(async () => {}), stop: vi.fn<() => void>() }
const loaded = vi.fn<() => void>()
vi.mock('../git/gitStart', () => {
  loaded()
  return { git }
})
vi.mock('../afterFirstLoad', () => ({ afterFirstLoad: async () => {} }))

const settled = async () => {
  for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setImmediate(resolve))
}

describe('a page without a server', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('VITE_BROWSER_ONLY', '1')
    vi.resetModules()
    globalThis.indexedDB = new IDBFactory()
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
  })
  /** The page is loaded, and has read its workspaces. */
  const load = async () => {
    const folder = await import('../folder')
    const ask = await folder.storageServer()
    const [{ id }] = (await ask('GET', '/workspaces')).data as [{ id: string }]
    await settled()
    return { folder, ask, id }
  }
  const inGit = async (id: string) => prepare(await openBoth(indexedDB), id, { repository: 'https://github.com/team/diagrams', branch: 'main', file: 'a.json' }, 'the-token', Date.now())

  it('loads nothing of git while no workspace is in it, though it is asked how each stands', async () => {
    const { ask, id } = await load()
    expect((await ask('GET', `/workspaces/${id}/git`)).data).toEqual({ available: true, with: 'token', git: null })
    await settled()
    expect(loaded).not.toHaveBeenCalled()
  })

  it('syncs from its start where one is', async () => {
    const { id } = await load()
    await inGit(id)
    vi.resetModules()
    await load()
    expect(git.start).toHaveBeenCalledOnce()
  })

  it('loads it when somebody connects one, and ends it when a folder keeps the workspaces', async () => {
    const { folder, ask, id } = await load()
    expect((await ask('PUT', `/workspaces/${id}/git`, {})).data).toBe('by git')
    Object.assign(window, { showDirectoryPicker: async () => memoryFolder() })
    // A real folder can be kept in the database, one in memory cannot: its name stands for it.
    const put = IDBObjectStore.prototype.put
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      return key === 'folder' ? put.call(this, 'diagrams', key) : put.call(this, value, key)
    })
    await folder.chooseFolder(id)
    vi.restoreAllMocks()
    expect(git.stop).toHaveBeenCalledOnce()
    const inFolder = await folder.storageServer()
    const [{ id: there }] = (await inFolder('GET', '/workspaces')).data as [{ id: string }]
    expect((await inFolder('GET', `/workspaces/${there}/git`)).data).toEqual({ available: false })
    expect((await inFolder('GET', `/workspaces/${there}/git/notices`)).data).toEqual([])
  })

  it('syncs nothing at its start while a folder keeps the workspaces, but sees to what is kept of the browser\'s own', async () => {
    const { id } = await load()
    await inGit(id)
    const place = new Promise<void>((resolve) => {
      const opening = indexedDB.open('drillgram-folder', 1)
      opening.onupgradeneeded = () => (opening.result.createObjectStore('logs', { keyPath: 'id' }), opening.result.createObjectStore('place').put({ name: 'diagrams' }, 'folder'))
      opening.onsuccess = () => (opening.result.close(), resolve())
    })
    await place
    Object.assign(window, { showDirectoryPicker: async () => memoryFolder() })
    vi.resetModules()
    const folder = await import('../folder')
    void folder.storageServer()
    await settled()
    expect(git.tidy).toHaveBeenCalledOnce()
    expect(git.start).not.toHaveBeenCalled()
  })
})
