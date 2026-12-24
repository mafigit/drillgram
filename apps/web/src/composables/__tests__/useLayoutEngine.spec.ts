import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArrangeRequest } from 'tidy-layout'
import { arrangeThrough, arrangersOn } from '../useLayoutEngine'
import type { arrangeInBackground } from '../useLayoutEngine'

type Asked = { id: number; request: ArrangeRequest; which?: number; drawings?: string[] }

/** A worker that answers when the test says so. */
function fakeWorker() {
  const target = new EventTarget()
  const asked: Asked[] = []
  return {
    asked,
    terminate: vi.fn(),
    postMessage: (message: Asked) => void asked.push(message),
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
/** One that takes long enough to be worth several workers. */
const large: ArrangeRequest = { cards: Array.from({ length: 25 }, (_, card) => ({ id: `c${card}`, x: 0, y: 0, width: 160, height: 80 })), connections: [] }
const settled = () => new Promise((resolve) => setTimeout(resolve))

describe('arrangeThrough', () => {
  it('gives each request its own answer, one after the other in one worker', async () => {
    const { started, start } = fakeWorkers()
    const arrange = arrangeThrough(start, 3)
    const first = arrange(request)
    const second = arrange({ ...request, shortPaths: true })
    const [worker] = started
    expect(worker!.asked).toEqual([{ id: expect.any(Number), request }])
    worker!.answer({ id: worker!.asked[0]!.id, answer: { cards: [], seed: 1 } })
    expect(worker!.asked[1]).toEqual({ id: expect.any(Number), request: { ...request, shortPaths: true } })
    worker!.answer({ id: worker!.asked[1]!.id, answer: { cards: [], seed: 2 } })
    expect(await first).toEqual({ cards: [], seed: 1 })
    expect(await second).toEqual({ cards: [], seed: 2 })
    expect(started).toHaveLength(1)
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

  it('has the drawings of a large diagram made side by side, and picks from all of them in their order', async () => {
    const { started, start } = fakeWorkers()
    const answer = arrangeThrough(start, 3)(large)
    expect(started.map((worker) => worker.asked)).toEqual([0, 1, 2].map((which) => [{ id: expect.any(Number), request: large, which }]))
    for (const which of [2, 0, 1]) started[which]!.answer({ id: started[which]!.asked[0]!.id, answer: `drawing ${which}` })
    await settled()
    // The additional workers are let go, the one that stays picks.
    expect(started.map((worker) => worker.terminate.mock.calls.length)).toEqual([0, 1, 1])
    expect(started[0]!.asked[1]).toEqual({ id: expect.any(Number), request: large, drawings: ['drawing 0', 'drawing 1', 'drawing 2'] })
    started[0]!.answer({ id: started[0]!.asked[1]!.id, answer: { cards: [], seed: 2 } })
    expect(await answer).toEqual({ cards: [], seed: 2 })
    expect(started).toHaveLength(3)
  })

  it('gives the next drawing to the first worker that is through with one', async () => {
    const { started, start } = fakeWorkers()
    void arrangeThrough(start, 2)({ ...large, shortPaths: true })
    const drawn = () => started.map((worker) => worker.asked.map((message) => message.which))
    expect(drawn()).toEqual([[0], [1]])
    started[1]!.answer({ id: started[1]!.asked[0]!.id, answer: 'drawing 1' })
    started[1]!.answer({ id: started[1]!.asked[1]!.id, answer: 'drawing 2' })
    started[0]!.answer({ id: started[0]!.asked[0]!.id, answer: 'drawing 0' })
    expect(drawn()).toEqual([[0, 4], [1, 2, 3]])
  })

  it('asks for a large diagram in one go where there is one worker only', () => {
    const worker = fakeWorker()
    void arrangeThrough(() => worker, 1)(large)
    expect(worker.asked).toEqual([{ id: expect.any(Number), request: large }])
  })

  it('ends every worker of an Arrange that is given up, and none that works on something else', async () => {
    const { started, start } = fakeWorkers()
    const arrange = arrangeThrough(start, 3)
    const kept = arrange(request)
    const given = new AbortController()
    const stopped = arrange(large, given.signal)
    expect(started.map((worker) => worker.asked[0]!.which)).toEqual([undefined, 0, 1])
    given.abort(new Error('stopped'))
    await expect(stopped).rejects.toThrow('stopped')
    expect(started.map((worker) => worker.terminate.mock.calls.length)).toEqual([0, 1, 1])
    started[0]!.answer({ id: started[0]!.asked[0]!.id, answer: { cards: [], seed: 1 } })
    expect(await kept).toEqual({ cards: [], seed: 1 })
    // The drawing that waited went with the rest.
    expect(started[0]!.asked).toHaveLength(1)
    expect(started).toHaveLength(3)
  })

  it('ends all workers when one breaks, and starts anew with the next request', async () => {
    const { started, start } = fakeWorkers()
    const arrange = arrangeThrough(start, 3)
    const broken = arrange(large)
    started[1]!.fail()
    await expect(broken).rejects.toThrow('The layout worker failed')
    expect(started.map((worker) => worker.terminate.mock.calls.length)).toEqual([1, 1, 1])
    void arrange(large)
    expect(started.slice(3).map((worker) => worker.asked[0]!.which)).toEqual([0, 1, 2])
  })
})

describe('arrangersOn', () => {
  it('leaves the page a core of its own, takes three workers at most, and one where there is little memory', () => {
    const cores = (hardwareConcurrency: number, deviceMemory?: number) => arrangersOn({ hardwareConcurrency, deviceMemory })
    expect([1, 2, 3, 4, 16].map((count) => cores(count))).toEqual([1, 1, 2, 3, 3])
    expect([0.5, 2, 4, 8].map((memory) => cores(8, memory))).toEqual([1, 1, 3, 3])
  })
})

// An import may ask before the page has the engine's file (J141); "Arrange" waits for it itself.
describe('arrangeInBackground', () => {
  const workers: ReturnType<typeof fakeWorker>[] = []
  let answer: (response: Response) => void
  let refuse: (error: Error) => void
  let arrange: typeof arrangeInBackground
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
