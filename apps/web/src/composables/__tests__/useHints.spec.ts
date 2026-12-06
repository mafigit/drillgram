import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import { ROOT_VIEW_ID, addObject, emptyWorkspace, setViewNotation } from '@drillgram/model'
import type { Hint, Workspace } from '@drillgram/model'
import { hintsThrough, useHints } from '../useHints'

// Hints (J87) are worked out off the main thread, a moment after an edit: the answer to the last
// edit is the one shown, whatever order the answers come in.

const hint = (message: string): Hint => ({ ruleSet: 'c4', rule: 'c4.description', severity: 'info', element: { kind: 'object', id: 'x' }, message })

describe('useHints', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('checks at once, then again a moment after the last edit, and keeps the answer to that one', async () => {
    const workspace = shallowRef<Workspace>(emptyWorkspace())
    const asked: { ws: Workspace; answer: (hints: Hint[]) => void }[] = []
    const check = (ws: Workspace) => new Promise<Hint[]>((resolve) => asked.push({ ws, answer: resolve }))
    const scope = effectScope()
    const hints = scope.run(() => useHints(() => workspace.value, check, 100))!
    expect(asked).toHaveLength(1)

    // Two edits close together: one check, for the second.
    workspace.value = addObject(workspace.value, ROOT_VIEW_ID, 'person', 'Ann')
    await nextTick()
    workspace.value = addObject(workspace.value, ROOT_VIEW_ID, 'person', 'Bob')
    await nextTick()
    vi.advanceTimersByTime(99)
    expect(asked).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(asked).toHaveLength(2)
    expect(asked[1]!.ws).toBe(workspace.value)

    // The late answer to the first check comes after the second: it is not taken.
    asked[1]!.answer([hint('second')])
    asked[0]!.answer([hint('first')])
    await vi.waitFor(() => expect(hints.value.map((h) => h.message)).toEqual(['second']))
    scope.stop()
  })

  it('works the hints out on the page when the worker fails', async () => {
    const workspace = addObject(setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'c4'), ROOT_VIEW_ID, 'person', 'Ann')
    const scope = effectScope()
    const hints = scope.run(() => useHints(() => workspace, () => Promise.reject(new Error('gone'))))!
    await vi.waitFor(() => expect(hints.value.map((h) => h.rule)).toEqual(['c4.description']))
    scope.stop()
  })
})

describe('hintsThrough', () => {
  it('gives each request its own answer, and a failed worker fails them all', async () => {
    const target = new EventTarget()
    const posted: { id: number }[] = []
    const ask = hintsThrough({ postMessage: (message: { id: number }) => void posted.push(message), addEventListener: target.addEventListener.bind(target) })
    const [first, second] = [ask(emptyWorkspace()), ask(emptyWorkspace())]
    target.dispatchEvent(new MessageEvent('message', { data: { id: posted[1]!.id, hints: [hint('b')] } }))
    target.dispatchEvent(new MessageEvent('message', { data: { id: posted[0]!.id, error: 'no' } }))
    expect((await second).map((h) => h.message)).toEqual(['b'])
    await expect(first).rejects.toThrow('no')
    const third = ask(emptyWorkspace())
    target.dispatchEvent(new Event('error'))
    await expect(third).rejects.toThrow()
  })
})
