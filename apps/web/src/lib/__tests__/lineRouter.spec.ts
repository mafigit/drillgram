import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import type { RouteRequest, Routes } from 'tidy-layout'
import { ON_PAGE, laidOnPage, layLines, routerThrough } from '../lineRouter'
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
    fail: (how: 'error' | 'messageerror' = 'error') => target.dispatchEvent(new Event(how)),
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
    const keepOff = { frames: [{ x: 1, y: 2, width: 3, height: 4 }], holding: [[]] }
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
    void Promise.resolve(newer).then(() => (done = true), () => (done = true))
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

  // Most changes of a workspace move no line: a card renamed, a description written, a note put on.
  // The canvas asks anew at every change, and what it asks is often what it asked before.
  it('gives the answer it has to an ask equal to an answered one, at once, and asks nothing', async () => {
    const route = routerThrough(start)
    const laid = route(ask(1))
    answerLast()
    await laid
    // No promise: the canvas does not even say it lays its lines.
    expect(route(ask(1))).toEqual(answerTo(ask(1).request))
    expect(workers[0]!.asked).toHaveLength(1)
    // An opened box's lines are asked for twice, the second time for the frame they took further:
    // both answers are kept.
    const again = route(ask(2))
    answerLast()
    await again
    expect(route(ask(1))).toEqual(answerTo(ask(1).request))
    expect(route(ask(2))).toEqual(answerTo(ask(2).request))
    expect(workers[0]!.asked).toHaveLength(2)
  })

  it('asks anew where anything in the ask differs', async () => {
    const card = (id: string, x: number) => ({ id, x, y: 0, width: 200, height: 100 })
    const frame = { x: 1, y: 2, width: 3, height: 4 }
    const base: RouteAsk = { request: { cards: [card('a', 0), card('b', 400)], connections: [{ from: 'a', to: 'b', label: { width: 40, height: 22 } }] }, keepOff: { frames: [frame], holding: [[0]] } }
    const [{ cards, connections }, line] = [base.request, base.request.connections[0]!]
    const others: RouteAsk[] = [
      { ...base, request: { cards: [card('a', 0), card('b', 401)], connections } },
      { ...base, request: { cards: [card('a', 0), card('c', 400)], connections } },
      { ...base, request: { cards: [...cards, card('c', 800)], connections } },
      { ...base, request: { cards: [...cards].reverse(), connections } },
      { ...base, request: { cards, connections: [{ ...line, label: { width: 41, height: 22 } }] } },
      { ...base, request: { cards, connections: [{ ...line, label: undefined }] } },
      { ...base, request: { cards, connections: [{ ...line, more: 1 } as RouteRequest['connections'][number]] } },
      { ...base, request: { cards, connections: [{ ...line, from: 'b', to: 'a' }] } },
      { ...base, request: { cards, connections: [line, line] } },
      { ...base, keepOff: { frames: [{ ...frame, y: 3 }], holding: [[0]] } },
      { ...base, keepOff: { frames: [frame], holding: [[]] } },
      { request: base.request },
    ]
    for (const other of others) {
      workers = []
      const route = routerThrough(start)
      const laid = route(base)
      answerLast()
      await laid
      void route(structuredClone(base))
      expect(workers[0]!.asked).toHaveLength(1)
      void route(other)
      expect(workers[0]!.asked.at(-1)!.ask).toEqual(other)
      expect(workers[0]!.asked).toHaveLength(2)
    }
  })

  it('waits for the answer in work where the newest ask is equal to it, however long that takes', async () => {
    const route = routerThrough(start, 300)
    const first = route(ask(1))
    const second = route(ask(2))
    const third = route(ask(1))
    // Asked, changed and changed back: what waited between is asked for no more.
    expect(await second).toBeUndefined()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(workers).toHaveLength(1)
    expect(workers[0]!.stopped).toBe(false)
    answerLast()
    expect(await first).toEqual(answerTo(ask(1).request))
    expect(await third).toEqual(answerTo(ask(1).request))
    expect(workers[0]!.asked).toHaveLength(1)
  })

  it('drops an ask that waits once the newest has its answer already', async () => {
    const route = routerThrough(start, 300)
    const first = route(ask(1))
    answerLast()
    await first
    const slow = route(ask(2))
    const waiting = route(ask(3))
    expect(route(ask(1))).toEqual(answerTo(ask(1).request))
    expect(await waiting).toBeUndefined()
    // Nothing newer waits for the worker: it may finish.
    await vi.advanceTimersByTimeAsync(10_000)
    expect(workers[0]!.stopped).toBe(false)
    answerLast()
    expect(await slow).toEqual(answerTo(ask(2).request))
    expect(workers[0]!.asked).toHaveLength(2)
  })

  it('asks again for what failed', async () => {
    const route = routerThrough(start)
    const failing = route(ask(1))
    workers[0]!.answer({ id: workers[0]!.asked[0]!.id, error: 'cards overlap' })
    await expect(failing).rejects.toThrow('cards overlap')
    const again = route(ask(1))
    answerLast()
    expect(await again).toEqual(answerTo(ask(1).request))
  })

  // Who exports waits for the lines: an ask that nobody answers would hold them for good.
  it('tells everybody who waits when an answer cannot be read, and starts another worker for the next ask', async () => {
    const route = routerThrough(start)
    const sent = route(ask(1))
    const waiting = route(ask(2))
    workers[0]!.fail('messageerror')
    await expect(sent).rejects.toThrow()
    await expect(waiting).rejects.toThrow()
    expect(workers[0]!.stopped).toBe(true)
    const again = route(ask(2))
    expect(workers).toHaveLength(2)
    answerLast()
    expect(await again).toEqual(answerTo(ask(2).request))
  })

  it('tells who waits when the worker takes no ask, or none starts', async () => {
    let refuse = false
    const route = routerThrough(() => {
      const worker = start()
      const post = worker.postMessage
      worker.postMessage = (message) => {
        if (refuse) throw new Error('cannot be sent')
        post(message)
      }
      return worker
    })
    const first = route(ask(1))
    const waiting = route(ask(2))
    refuse = true
    answerLast()
    expect(await first).toEqual(answerTo(ask(1).request))
    await expect(waiting).rejects.toThrow('cannot be sent')
    refuse = false
    const again = route(ask(2))
    answerLast()
    expect(await again).toEqual(answerTo(ask(2).request))

    const none = routerThrough(() => {
      throw new Error('no worker here')
    })
    await expect(none(ask(1))).rejects.toThrow('no worker here')
  })

  // Whatever comes when, every ask is settled, no worker has two asks at once, an answer is to
  // its own ask, and the newest ask is laid once the workers answer. No worker is asked what it was
  // asked last and answered.
  it('settles every ask, one at a time, the newest laid', async () => {
    type Step = { ask: number } | { answer: true } | { wait: number } | { error: true } | { fail: true }
    const step: fc.Arbitrary<Step> = fc.oneof(
      { weight: 4, arbitrary: fc.integer({ min: 1, max: 4 }).map((ask) => ({ ask })) },
      { weight: 3, arbitrary: fc.constant({ answer: true as const }) },
      { weight: 2, arbitrary: fc.integer({ min: 1, max: 500 }).map((wait) => ({ wait })) },
      { weight: 1, arbitrary: fc.constant({ error: true as const }) },
      { weight: 1, arbitrary: fc.constant({ fail: true as const }) },
    )
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 40 }), fc.integer({ min: 50, max: 400 }), async (steps, patience) => {
        workers = []
        const route = routerThrough(start, patience)
        const settled: { n: number; what: number; outcome: Routes | undefined | Error }[] = []
        let n = 0
        let lastBroken = -1
        const live = () => workers.filter((worker) => !worker.stopped).at(-1)
        const openAsk = () => {
          const worker = live()
          if (!worker || worker.open() === 0) return undefined
          return { worker, message: worker.asked.at(-1)! }
        }
        let answeredLast: number | undefined
        const sent = () => workers.reduce((sum, worker) => sum + worker.asked.length, 0)
        const askNext = (what: number) => {
          const mine = ++n
          const before = sent()
          const laid = route(ask(what))
          if (what === answeredLast) {
            expect(laid).toEqual(answerTo(ask(what).request))
            expect(sent()).toBe(before)
          }
          Promise.resolve(laid).then(
            (outcome) => settled.push({ n: mine, what, outcome }),
            (error: Error) => settled.push({ n: mine, what, outcome: error }),
          )
        }
        for (const s of steps) {
          if ('ask' in s) askNext(s.ask)
          else if ('wait' in s) await vi.advanceTimersByTimeAsync(s.wait)
          else {
            const open = openAsk()
            if (!open) continue
            if ('answer' in s) {
              answeredLast = Number(open.message.ask.request.cards[0]!.id)
              open.worker.answer({ id: open.message.id, answer: answerTo(open.message.ask.request) })
            } else if ('error' in s) {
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
        for (const { what, outcome } of settled) if (outcome && !(outcome instanceof Error)) expect(outcome).toEqual(answerTo(ask(what).request))
        // The newest ask is laid, unless the engine failed on it.
        const newest = settled.find((s) => s.n === n)
        if (n > lastBroken && newest) expect(newest.outcome).toEqual(answerTo(ask(newest.what).request))
      }),
      { numRuns: 200 },
    )
  })
})

// The frame of an opened box goes round the lines inside it too: they are laid for the frame round
// its cards, and once more where they took it further.
describe('layLines', () => {
  /** Lines that take the frame `first` to `then`, if any: an ask names its frame's width. */
  const asking = (first?: number, then?: number) => {
    const frame = (width?: number) => (width === undefined ? undefined : { x: 0, y: 0, width, height: 1 })
    return {
      ask: (box?: { width: number }) => ({ ...ask(box?.width ?? 0), finish: (answer: Routes) => answer.routes[0]![0]!.x }),
      first: frame(first),
      grown: (laid: number) => (laid === first ? frame(then) : undefined),
    }
  }

  it('lays them once, and again for the frame they took further, at once where the lines come at once', () => {
    const asked: number[] = []
    const route = ({ request }: RouteAsk) => (asked.push(request.cards[0]!.x), answerTo(request))
    expect(layLines(asking(), route)).toBe(0)
    expect(layLines(asking(5), route)).toBe(5)
    expect(layLines(asking(5, 7), route)).toBe(7)
    expect(asked).toEqual([0, 5, 5, 7])
  })

  it('lays them so in a worker', async () => {
    const route = async ({ request }: RouteAsk) => answerTo(request)
    expect(await layLines(asking(5, 7), route)).toBe(7)
    expect(await layLines(asking(5, 7), async () => undefined)).toBeUndefined()
  })

  it('asks no second time for lines nobody waits for any more: that ask would overtake the newest', async () => {
    const asked: number[] = []
    let wanted = true
    const laid = layLines(asking(5, 7), async ({ request }) => (asked.push(request.cards[0]!.x), answerTo(request)), () => wanted)
    wanted = false
    expect(await laid).toBeUndefined()
    expect(asked).toEqual([5])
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
