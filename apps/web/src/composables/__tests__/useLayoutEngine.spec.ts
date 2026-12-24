import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArrangeRequest } from 'tidy-layout'
import { arrangeThrough } from '../useLayoutEngine'
import type { arrangeInBackground } from '../useLayoutEngine'

/** A worker that answers when the test says so. */
function fakeWorker() {
  const target = new EventTarget()
  const asked: { id: number; request: ArrangeRequest }[] = []
  return {
    asked,
    terminate: vi.fn(),
    postMessage: (message: { id: number; request: ArrangeRequest }) => void asked.push(message),
    addEventListener: target.addEventListener.bind(target),
    answer: (data: unknown) => target.dispatchEvent(new MessageEvent('message', { data })),
    fail: () => target.dispatchEvent(new Event('error')),
  }
}

/** The workers started one after the other, and what starts them. */
function fakeWorkers() {
  const started: ReturnType<typeof fakeWorker>[] = []
  return { started, start: () => (started.push(fakeWorker()), started.at(-1)!) }
}

const request: ArrangeRequest = { cards: [], connections: [] }

describe('arrangeThrough', () => {
  it('gives each request its own answer, in whatever order they come', async () => {
    const worker = fakeWorker()
    const arrange = arrangeThrough(() => worker)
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
    const answer = arrangeThrough(() => worker)(request)
    worker.answer({ id: worker.asked[0]!.id, error: 'no layout' })
    await expect(answer).rejects.toThrow('no layout')
  })

  it('rejects everything that waits when the worker breaks', async () => {
    const worker = fakeWorker()
    const answer = arrangeThrough(() => worker)(request)
    worker.fail()
    await expect(answer).rejects.toThrow('The layout worker failed')
  })

  it('ends a worker that broke, and asks the next request of a new one', async () => {
    const { started, start } = fakeWorkers()
    const arrange = arrangeThrough(start)
    const broken = arrange(request)
    started[0]!.fail()
    await expect(broken).rejects.toThrow('The layout worker failed')
    expect(started[0]!.terminate).toHaveBeenCalledTimes(1)
    const next = arrange(request)
    expect(started).toHaveLength(2)
    // What the first may still say is nothing to the second's requests.
    started[0]!.fail()
    started[1]!.answer({ id: started[1]!.asked[0]!.id, answer: { cards: [], seed: 4 } })
    expect(await next).toEqual({ cards: [], seed: 4 })
  })

  // The engine works a request in one go: only the end of its worker ends that.
  it('ends the worker of a request that is given up, and asks the next one of a new worker', async () => {
    const { started, start } = fakeWorkers()
    const arrange = arrangeThrough(start)
    const given = new AbortController()
    const first = arrange(request, given.signal)
    expect(started[0]!.terminate).not.toHaveBeenCalled()
    given.abort(new Error('stopped'))
    await expect(first).rejects.toThrow('stopped')
    expect(started[0]!.terminate).toHaveBeenCalledTimes(1)
    expect(started).toHaveLength(1)

    const second = arrange(request)
    expect(started).toHaveLength(2)
    started[1]!.answer({ id: started[1]!.asked[0]!.id, answer: { cards: [], seed: 2 } })
    expect(await second).toEqual({ cards: [], seed: 2 })
  })

  it('asks what else waited in that worker again of the new one: an import goes on when an Arrange before it is stopped', async () => {
    const { started, start } = fakeWorkers()
    const arrange = arrangeThrough(start)
    const given = new AbortController()
    const stopped = arrange({ ...request, shortPaths: true }, given.signal)
    const kept = arrange(request, new AbortController().signal)
    given.abort(new Error('stopped'))
    await expect(stopped).rejects.toThrow('stopped')
    expect(started).toHaveLength(2)
    expect(started[1]!.asked.map((message) => message.request)).toEqual([request])
    started[1]!.answer({ id: started[1]!.asked[0]!.id, answer: { cards: [], seed: 3 } })
    expect(await kept).toEqual({ cards: [], seed: 3 })
  })

  it('ends one worker, and starts none, for all the requests of one Arrange that is given up', async () => {
    const { started, start } = fakeWorkers()
    const arrange = arrangeThrough(start)
    const given = new AbortController()
    const frames = [1, 2, 3].map(() => arrange(request, given.signal))
    given.abort(new Error('stopped'))
    for (const frame of frames) await expect(frame).rejects.toThrow('stopped')
    // Nor does the next stage of it ask for anything.
    await expect(arrange(request, given.signal)).rejects.toThrow('stopped')
    expect(started).toHaveLength(1)
    expect(started[0]!.terminate).toHaveBeenCalledTimes(1)
  })

  it('leaves the worker be when what was answered is given up afterwards', async () => {
    const { started, start } = fakeWorkers()
    const given = new AbortController()
    const answer = arrangeThrough(start)(request, given.signal)
    started[0]!.answer({ id: started[0]!.asked[0]!.id, answer: { cards: [], seed: 1 } })
    await answer
    given.abort()
    expect(started[0]!.terminate).not.toHaveBeenCalled()
  })
})

// An import may ask before the page has the engine's file (J141); "Arrange" waits for it itself.
describe('arrangeInBackground', () => {
  const workers: ReturnType<typeof fakeWorker>[] = []
  let answer: (response: Response) => void
  let refuse: (error: Error) => void
  let arrange: typeof arrangeInBackground
  const settled = () => new Promise((resolve) => setTimeout(resolve))
  const file = new Uint8Array([1, 2, 3])

  beforeEach(async () => {
    workers.length = 0
    vi.resetModules()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.doMock('tidy-layout', () => ({ LayoutEngineError: Error, loadLayoutEngine: async (bytes: ArrayBuffer) => ({ bytes }) }))
    vi.stubGlobal('fetch', () => new Promise((resolve, reject) => ([answer, refuse] = [resolve, reject])))
    vi.stubGlobal('Worker', function () {
      workers.push(fakeWorker())
      return workers.at(-1)
    })
    arrange = (await import('../useLayoutEngine')).arrangeInBackground
  })
  afterEach(() => {
    vi.doUnmock('tidy-layout')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('starts the worker once the page has the engine, with a copy of its file', async () => {
    const first = arrange(request)
    await settled()
    expect(workers).toHaveLength(0)
    answer(new Response(file))
    await vi.waitFor(() => expect(workers[0]?.asked).toHaveLength(2))
    const [given, asked] = workers[0]!.asked as unknown as [{ engine: ArrayBuffer }, { id: number; request: ArrangeRequest }]
    expect(new Uint8Array(given.engine)).toEqual(file)
    expect(asked.request).toEqual(request)
    workers[0]!.answer({ id: asked.id, answer: { cards: [], seed: 1 } })
    expect(await first).toEqual({ cards: [], seed: 1 })
  })

  it('refuses where the engine did not load, and keeps no worker without one', async () => {
    const first = arrange(request)
    const refused = expect(first).rejects.toThrow('The layout engine did not load')
    refuse(new TypeError('Failed to fetch'))
    await refused
    await expect(arrange(request)).rejects.toThrow('The layout engine did not load')
    expect(workers).toHaveLength(0)
  })

  it('is given up while it waits for the engine: no worker is started for it', async () => {
    const given = new AbortController()
    const first = arrange(request, given.signal)
    const refused = expect(first).rejects.toThrow('stopped')
    given.abort(new Error('stopped'))
    await refused
    answer(new Response(file))
    await settled()
    expect(workers).toHaveLength(0)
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
