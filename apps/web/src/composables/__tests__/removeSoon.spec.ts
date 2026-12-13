import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../lib/api'
import type { WorkspaceInfo } from '../../lib/api'
import { UNDO_STAYS, useWorkspaces } from '../useWorkspaces'

// A delete on Home with a moment to take it back (J165): gone from the list at once, deleted on
// the server only once its undo has passed.

const info = (id: string): WorkspaceInfo => ({ id, name: id, role: 'owner', createdAt: '2026-12-13T09:00:00.000Z', openedAt: null, starred: false })

describe('removeSoon', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useWorkspaces().workspaces.value = [info('a'), info('b'), info('c')]
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('takes it off the list at once and deletes it on the server when the undo has passed', async () => {
    const deleted = vi.spyOn(api, 'delete').mockResolvedValue(undefined as never)
    const { gone } = useWorkspaces().removeSoon('b')
    expect(useWorkspaces().workspaces.value.map((one) => one.id)).toEqual(['a', 'c'])
    await vi.advanceTimersByTimeAsync(UNDO_STAYS - 1)
    expect(deleted).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await gone
    expect(deleted).toHaveBeenCalledWith('/workspaces/b')
  })

  it('puts it back where it was with undo, and never deletes it', async () => {
    const deleted = vi.spyOn(api, 'delete').mockResolvedValue(undefined as never)
    const { undo, gone } = useWorkspaces().removeSoon('b')
    undo()
    await gone
    expect(useWorkspaces().workspaces.value.map((one) => one.id)).toEqual(['a', 'b', 'c'])
    await vi.advanceTimersByTimeAsync(UNDO_STAYS * 2)
    expect(deleted).not.toHaveBeenCalled()
  })

  it('keeps it off the list when the list is read again before the undo has passed', async () => {
    vi.spyOn(api, 'delete').mockResolvedValue(undefined as never)
    vi.spyOn(api, 'get').mockResolvedValue([info('a'), info('b'), info('c')] as never)
    const { undo } = useWorkspaces().removeSoon('b')
    expect((await useWorkspaces().load()).map((one) => one.id)).toEqual(['a', 'c'])
    undo()
  })

  it('brings it back, and says so, when the server does not delete it', async () => {
    vi.spyOn(api, 'delete').mockRejectedValue(new Error('No answer'))
    const { gone } = useWorkspaces().removeSoon('b')
    const failed = expect(gone).rejects.toThrow('No answer')
    await vi.advanceTimersByTimeAsync(UNDO_STAYS)
    await failed
    expect(useWorkspaces().workspaces.value.map((one) => one.id)).toEqual(['a', 'b', 'c'])
  })
})
