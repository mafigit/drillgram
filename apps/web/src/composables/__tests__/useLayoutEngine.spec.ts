import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArrangeRequest } from 'tidy-layout'
import { arrangeThrough } from '../useLayoutEngine'

/** A worker that answers when the test says so. */
function fakeWorker() {
  const target = new EventTarget()
  const asked: { id: number; request: ArrangeRequest }[] = []
  return {
    asked,
    postMessage: (message: { id: number; request: ArrangeRequest }) => void asked.push(message),
    addEventListener: target.addEventListener.bind(target),
    answer: (data: unknown) => target.dispatchEvent(new MessageEvent('message', { data })),
    fail: () => target.dispatchEvent(new Event('error')),
  }
}

const request: ArrangeRequest = { cards: [], connections: [] }

describe('arrangeThrough', () => {
  it('gives each request its own answer, in whatever order they come', async () => {
    const worker = fakeWorker()
    const arrange = arrangeThrough(worker)
    const first = arrange(request)
    const second = arrange(request)
    expect(worker.asked.map((message) => message.request)).toEqual([request, request])
    const [a, b] = worker.asked
    worker.answer({ id: b!.id, answer: { cards: [], seed: 2 } })
    worker.answer({ id: a!.id, answer: { cards: [], seed: 1 } })
    expect(await first).toEqual({ cards: [], seed: 1 })
    expect(await second).toEqual({ cards: [], seed: 2 })
  })

  it('rejects with the engine’s reason', async () => {
    const worker = fakeWorker()
    const answer = arrangeThrough(worker)(request)
    worker.answer({ id: worker.asked[0]!.id, error: 'no layout' })
    await expect(answer).rejects.toThrow('no layout')
  })

  it('rejects everything that waits when the worker breaks', async () => {
    const worker = fakeWorker()
    const answer = arrangeThrough(worker)(request)
    worker.fail()
    await expect(answer).rejects.toThrow('The layout worker failed')
  })
})

describe('layoutEngineOnItsWay', () => {
  let answer: (response: Response) => void
  let refuse: (error: Error) => void

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.doMock('tidy-layout', () => ({ LayoutEngineError: Error, loadLayoutEngine: async (bytes: ArrayBuffer) => ({ bytes }) }))
    vi.stubGlobal('fetch', () => new Promise((resolve, reject) => ([answer, refuse] = [resolve, reject])))
  })
  afterEach(() => {
    vi.doUnmock('tidy-layout')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  const asked = async () => {
    const { layoutEngineOnItsWay, useLayoutEngine } = await import('../useLayoutEngine')
    expect(layoutEngineOnItsWay.value).toBe(false)
    return { engine: useLayoutEngine(), onItsWay: layoutEngineOnItsWay }
  }

  it('holds from when the engine is asked for until it is there', async () => {
    const { engine, onItsWay } = await asked()
    expect(onItsWay.value).toBe(true)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(onItsWay.value).toBe(true)
    answer(new Response(new Uint8Array([1])))
    await vi.advanceTimersByTimeAsync(0)
    expect(engine.value).toBeDefined()
    expect(onItsWay.value).toBe(false)
  })

  it('ends where the engine does not load', async () => {
    const { engine, onItsWay } = await asked()
    refuse(new TypeError('Failed to fetch'))
    await vi.advanceTimersByTimeAsync(0)
    expect(engine.value).toBeUndefined()
    expect(onItsWay.value).toBe(false)
  })

  it('ends after five seconds on a line that stalls; the engine is taken when it comes', async () => {
    const { engine, onItsWay } = await asked()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(onItsWay.value).toBe(false)
    answer(new Response(new Uint8Array([1])))
    await vi.advanceTimersByTimeAsync(0)
    expect(engine.value).toBeDefined()
    expect(onItsWay.value).toBe(false)
  })
})
