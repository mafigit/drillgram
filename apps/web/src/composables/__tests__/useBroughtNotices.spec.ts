import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeNotice, followNotices, loadNotices, useBroughtNotices } from '../useBroughtNotices'
import type { GitNotice } from '../useBroughtNotices'

// The notices of the open workspace (J199): read when asked, closed in this browser alone.

const server = vi.hoisted(() => ({ notices: {} as Record<string, unknown>, asked: [] as string[], waits: undefined as Promise<void> | undefined }))
vi.mock('../../lib/api', () => ({
  api: {
    get: async (path: string) => {
      server.asked.push(path)
      const answer = server.notices[path.split('/')[2]!]
      await server.waits
      if (answer instanceof Error) throw answer
      return answer
    },
  },
}))

const notice = (id: string): GitNotice => ({ id, ago: 5, file: '', notice: { title: '1 value was written over', says: '', leftOut: [], overwritten: { title: '', says: [] } } })
const ids = () => useBroughtNotices().shown.value.map((one) => one.id)

beforeEach(() => {
  localStorage.clear()
  Object.assign(server, { notices: { w1: [notice('b'), notice('a')], w2: [notice('c')] }, asked: [], waits: undefined })
})

describe('the notices of what came from git (J199)', () => {
  it('are those of the open workspace, and gone with it', async () => {
    const leave = followNotices('w1')
    await loadNotices('w1')
    await loadNotices('w2')
    expect(server.asked).toEqual(['/workspaces/w1/git/notices'])
    expect(ids()).toEqual(['b', 'a'])
    leave()
    expect(ids()).toEqual([])
    await loadNotices('w1')
    expect(ids()).toEqual([])
  })

  it('are not those of the workspace before, however late they come', async () => {
    let goOn = () => {}
    server.waits = new Promise((resolve) => (goOn = resolve))
    const leave = followNotices('w1')
    const late = loadNotices('w1')
    leave()
    const leaveNext = followNotices('w2')
    const now = loadNotices('w2')
    goOn()
    await Promise.all([late, now])
    expect(ids()).toEqual(['c'])
    leaveNext()
  })

  it('are as they were read last, in whatever order the answers come', async () => {
    const leave = followNotices('w1')
    let goOn = () => {}
    server.waits = new Promise((resolve) => (goOn = resolve))
    const late = loadNotices('w1')
    server.waits = undefined
    server.notices.w1 = [notice('new'), notice('b')]
    await loadNotices('w1')
    goOn()
    await late
    expect(ids()).toEqual(['new', 'b'])
    leave()
  })

  it('stay closed once closed, for this browser, and are listed still', async () => {
    const leave = followNotices('w1')
    await loadNotices('w1')
    closeNotice('b')
    expect(ids()).toEqual(['a'])
    await loadNotices('w1')
    expect(ids()).toEqual(['a'])
    expect(useBroughtNotices().notices.value).toHaveLength(2)
    expect(JSON.parse(localStorage.getItem('drillgram.git.closed')!)).toEqual(['b'])
    leave()
  })

  it('stay as they were where they cannot be read', async () => {
    const leave = followNotices('w1')
    await loadNotices('w1')
    server.notices.w1 = new Error('no answer')
    await loadNotices('w1')
    expect(useBroughtNotices().notices.value).toHaveLength(2)
    leave()
  })
})
