import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import type { RouteRequest, Routes } from 'tidy-layout'
import { ON_PAGE, laidOnPage, routerThrough } from '../lineRouter'
import type { RouteAsk } from '../lineRouter'

/** A worker that answers when the test says so, and notes what it was sent and whether it was stopped. */
function fakeWorker() {
  const target = new EventTarget()
  const asked: { id: number; ask: RouteAsk }[] = []
  let answered = 0
  const worker = {
    asked,
    stopped: false,
    postMessage: (message: { id: number; ask: RouteAsk }) => void asked.push(message),
    addEventListener: target.addEventListener.bind(target),
    terminate: () => void (worker.stopped = true),
    /** What it was sent and has not answered. */
    open: () => asked.length - answered,
    answer: (data: unknown) => {
      answered++
      target.dispatchEvent(new MessageEvent('message', { data }))
    },
    fail: () => target.dispatchEvent(new Event('error')),
  }
  return worker
}

/** Ask number `n`: its one card says which it is. */
const ask = (n: number): RouteAsk => ({ request: { cards: [{ id: `${n}`, x: n, y: 0, width: 1, height: 1 }], connections: [] } })
/** The engine's answer to an ask: it names the ask it answers. */
const answerTo = (request: RouteRequest): Routes => ({ routes: [[{ x: request.cards[0]!.x, y: 0 }]], labels: [] })

describe('routerThrough', () => {
  let workers: ReturnType<typeof fakeWorker>[]
  const start = () => {
    const worker = fakeWorker()
    workers.push(worker)
    return worker
  }
  const answerLast = (worker = workers.at(-1)!) => {
    const { id, ask } = worker.asked.at(-1)!
    worker.answer({ id, answer: answerTo(ask.request) })
  }

  beforeEach(() => {
    workers = []
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it('lays the lines in a worker and gives its answer', async () => {
    const route = routerThrough(start)
    const keepOff = [[{ x: 1, y: 2, width: 3, height: 4 }]]
    const laid = route({ ...ask(1), keepOff })
    expect(workers).toHaveLength(1)
    expect(workers[0]!.asked.map((message) => message.ask)).toEqual([{ ...ask(1), keepOff }])
    answerLast()
    expect(await laid).toEqual(answerTo(ask(1).request))
  })

  it('sends one ask at a time, and of those waiting only the newest', async () => {
    const route = routerThrough(start)
    const first = route(ask(1))
    const second = route(ask(2))
    const third = route(ask(3))
    // The second was overtaken before it was sent: it gets no answer of its own.
    expect(await second).toBeUndefined()
    expect(workers[0]!.asked.map((message) => message.ask)).toEqual([ask(1)])
    answerLast()
    expect(await first).toEqual(answerTo(ask(1).request))
    expect(workers[0]!.asked.map((message) => message.ask)).toEqual([ask(1), ask(3)])
    answerLast()
    expect(await third).toEqual(answerTo(ask(3).request))
  })

  it('stops a worker that takes longer than its patience while a newer ask waits, and asks a new one', async () => {
    const route = routerThrough(start, 300)
    const slow = route(ask(1))
    await vi.advanceTimersByTimeAsync(100)
    const newer = route(ask(2))
    // Within its patience the worker may finish.
    await vi.advanceTimersByTimeAsync(150)
    expect(workers).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(workers[0]!.stopped).toBe(true)
    expect(await slow).toBeUndefined()
    expect(workers).toHaveLength(2)
    expect(workers[1]!.asked.map((message) => message.ask)).toEqual([ask(2)])
    answerLast()
    expect(await newer).toEqual(answerTo(ask(2).request))
  })

  it('takes nothing more from a stopped worker: no late answer, no breakdown', async () => {
    const route = routerThrough(start, 300)
    void route(ask(1))
    const newer = route(ask(2))
    await vi.advanceTimersByTimeAsync(300)
    const [stopped, taking] = workers
    expect(stopped!.stopped).toBe(true)
    // An answer it had sent already comes late, and then it breaks: the newer ask waits on.
    stopped!.answer({ id: stopped!.asked[0]!.id, answer: answerTo(ask(1).request) })
    stopped!.fail()
    let done = false
    void newer.then(() => (done = true), () => (done = true))
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(false)
    answerLast(taking)
    expect(await newer).toEqual(answerTo(ask(2).request))
  })

  it('lets a slow worker finish when nothing newer waits', async () => {
    const route = routerThrough(start, 300)
    const slow = route(ask(1))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(workers[0]!.stopped).toBe(false)
    answerLast()
    expect(await slow).toEqual(answerTo(ask(1).request))
  })

  it('rejects with the engine’s reason, and goes on with the next ask', async () => {
    const route = routerThrough(start)
    const failing = route(ask(1))
    const next = route(ask(2))
    workers[0]!.answer({ id: workers[0]!.asked[0]!.id, error: 'cards overlap' })
    await expect(failing).rejects.toThrow('cards overlap')
    answerLast()
    expect(await next).toEqual(answerTo(ask(2).request))
  })

  it('rejects what waits when the worker breaks, and starts a new one for the next ask', async () => {
    const route = routerThrough(start)
    const sent = route(ask(1))
    const waiting = route(ask(2))
    workers[0]!.fail()
    await expect(sent).rejects.toThrow('The worker laying the lines failed')
    await expect(waiting).rejects.toThrow('The worker laying the lines failed')
    const next = route(ask(3))
    expect(workers).toHaveLength(2)
    answerLast()
    expect(await next).toEqual(answerTo(ask(3).request))
  })

  // Whatever comes when, every ask is settled, no worker has two asks at once, an answer is to
  // its own ask, and the newest ask is laid once the workers answer.
  it('settles every ask, one at a time, the newest laid', async () => {
    type Step = { ask: true } | { answer: true } | { wait: number } | { error: true } | { fail: true }
    const step: fc.Arbitrary<Step> = fc.oneof(
      { weight: 4, arbitrary: fc.constant({ ask: true as const }) },
      { weight: 3, arbitrary: fc.constant({ answer: true as const }) },
      { weight: 2, arbitrary: fc.integer({ min: 1, max: 500 }).map((wait) => ({ wait })) },
      { weight: 1, arbitrary: fc.constant({ error: true as const }) },
      { weight: 1, arbitrary: fc.constant({ fail: true as const }) },
    )
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 40 }), fc.integer({ min: 50, max: 400 }), async (steps, patience) => {
        workers = []
        const route = routerThrough(start, patience)
        const settled: { n: number; outcome: Routes | undefined | Error }[] = []
        let n = 0
        let lastBroken = -1
        const live = () => workers.filter((worker) => !worker.stopped).at(-1)
        const openAsk = () => {
          const worker = live()
          if (!worker || worker.open() === 0) return undefined
          return { worker, message: worker.asked.at(-1)! }
        }
        const askNext = () => {
          const mine = ++n
          route(ask(mine)).then(
            (outcome) => settled.push({ n: mine, outcome }),
            (error: Error) => settled.push({ n: mine, outcome: error }),
          )
        }
        for (const s of steps) {
          if ('ask' in s) askNext()
          else if ('wait' in s) await vi.advanceTimersByTimeAsync(s.wait)
          else {
            const open = openAsk()
            if (!open) continue
            if ('answer' in s) open.worker.answer({ id: open.message.id, answer: answerTo(open.message.ask.request) })
            else if ('error' in s) {
              lastBroken = n
              open.worker.answer({ id: open.message.id, error: 'no way' })
            } else {
              lastBroken = n
              open.worker.fail()
              open.worker.stopped = true
            }
          }
          await vi.advanceTimersByTimeAsync(0)
          for (const worker of workers) expect(worker.open()).toBeLessThanOrEqual(1)
        }
        // The workers answer all that is left.
        for (let open = openAsk(); open; open = openAsk()) {
          open.worker.answer({ id: open.message.id, answer: answerTo(open.message.ask.request) })
          await vi.advanceTimersByTimeAsync(0)
        }
        expect(settled.map((s) => s.n).sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i + 1))
        for (const { n: mine, outcome } of settled) if (outcome && !(outcome instanceof Error)) expect(outcome).toEqual(answerTo(ask(mine).request))
        // The newest ask is laid, unless the engine failed on it.
        const newest = settled.find((s) => s.n === n)
        if (n > lastBroken && newest) expect(newest.outcome).toEqual(answerTo(ask(n).request))
      }),
      { numRuns: 200 },
    )
  })
})

describe('laidOnPage', () => {
  const request = (cards: number, connections: number): RouteRequest => ({
    cards: Array.from({ length: cards }, (_, i) => ({ id: `${i}`, x: i * 300, y: 0, width: 200, height: 100 })),
    connections: Array.from({ length: connections }, (_, i) => ({ from: `${i % cards}`, to: `${(i + 1) % cards}` })),
  })

  it('lays a small diagram on the page and a big one in the worker, by cards times connections', () => {
    expect(laidOnPage(request(5, 4))).toBe(true)
    // The tour's example, and the three-tier web app with the names of its frames (J63, J151).
    expect(laidOnPage(request(22, 30))).toBe(true)
    expect(laidOnPage(request(23, 18))).toBe(true)
    expect(laidOnPage(request(25, 40))).toBe(true)
    expect(laidOnPage(request(25, 41))).toBe(false)
    expect(laidOnPage(request(ON_PAGE, 1))).toBe(true)
    // J25's drawing.
    expect(laidOnPage(request(43, 40))).toBe(false)
  })
})
