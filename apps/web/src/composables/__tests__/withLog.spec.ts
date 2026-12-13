import { afterEach, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import { api } from '../../lib/api'
import { withLog } from '../useWorkspaces'

// `withLog` is exported for the tutorials (Tutorial 1/11): a course opens in a workspace of its
// own, made with the log that starts it.

const entry = (id: string, name: string): LogEntry => ({
  id,
  type: 'change',
  at: '2026-01-01T09:00:00.000Z',
  event: { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name },
})

afterEach(() => vi.restoreAllMocks())

describe('withLog', () => {
  it('makes a workspace and writes its log into it', async () => {
    const asked: [string, unknown][] = []
    vi.spyOn(api, 'post').mockImplementation(async (path: string, body?: unknown) => {
      asked.push([path, body])
      return (path === '/workspaces' ? { id: 'w1', name: 'C4 course', role: 'owner' } : { head: 2 }) as never
    })
    const made = await withLog('C4 course', [entry('a', 'Ride Platform'), entry('b', 'Payment Provider')])
    // With the head of its log: Home tells one with something in it from an empty one (J164).
    expect(made).toEqual({ id: 'w1', name: 'C4 course', role: 'owner', head: 2 })
    expect(asked).toEqual([
      ['/workspaces', { name: 'C4 course' }],
      ['/workspaces/w1/log', { after: 0, entries: [entry('a', 'Ride Platform'), entry('b', 'Payment Provider')] }],
    ])
  })

  it('makes none when the server does not take the log', async () => {
    vi.spyOn(api, 'post').mockImplementation(async (path: string) => {
      if (path === '/workspaces') return { id: 'w2', name: 'C4 course', role: 'owner' } as never
      throw Object.assign(new Error('refused'), { status: 413 })
    })
    const removed = vi.spyOn(api, 'delete').mockResolvedValue(undefined as never)
    await expect(withLog('C4 course', [entry('a', 'Ride Platform')])).rejects.toThrow('refused')
    expect(removed).toHaveBeenCalledWith('/workspaces/w2')
  })
})
