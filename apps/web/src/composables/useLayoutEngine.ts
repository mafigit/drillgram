import { readonly, ref, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import { LayoutEngineError, drawingsOf, loadLayoutEngine } from 'tidy-layout'
import type { ArrangeRequest, ArrangeResponse, LayoutEngine } from 'tidy-layout'
import type { Routes } from 'tidy-layout'
import engineUrl from 'tidy-layout/engine.wasm?url'
import { orGivenUp } from '../lib/givenUp'
import { routerThrough } from '../lib/lineRouter'
import type { LineRouter, RouteAsk } from '../lib/lineRouter'

const engine = shallowRef<LayoutEngine>()
let bytes: ArrayBuffer | undefined
let loading: Promise<void> | undefined

/**
 * How long anything waits for the engine, in ms. On a slow 4G line it comes 2.7 s after the editor
 * (2026-12-23); a line that stalls holds nothing up for longer.
 */
const WAITED_FOR = 5_000
const onItsWay = ref(false)
/**
 * Whether the engine is still to come: the lines and their labels are not yet where it will lay
 * them. Its coming, its failing and too long a wait end it; `useLayoutEngine` alone gives nothing
 * both while it loads and where it failed.
 */
export const layoutEngineOnItsWay = readonly(onItsWay)

/** Loads the engine; settles whether it did or not. */
async function load() {
  onItsWay.value = true
  const waited = setTimeout(() => (onItsWay.value = false), WAITED_FOR)
  try {
    bytes = await (await fetch(engineUrl)).arrayBuffer()
    engine.value = await loadLayoutEngine(bytes)
  } catch (error) {
    console.warn('The layout engine did not load:', error)
  }
  clearTimeout(waited)
  onItsWay.value = false
}

/**
 * The layout engine (packages/layout, WebAssembly). It loads once, in the background; until then,
 * and if loading fails, the value is `undefined` and callers fall back to the model's own rules.
 */
export function useLayoutEngine(): ShallowRef<LayoutEngine | undefined> {
  loading ??= load()
  return engine
}

/**
 * The engine's file as the page fetched it, once it has: a worker given a copy fetches none of its
 * own (`routeInBackground`).
 */
export function layoutEngineBytes(): ArrayBuffer | undefined {
  return bytes
}

/** What a worker is asked for: a whole Arrange, one of the drawings it picks from (`which`), or the pick from all of them. */
export type ArrangeTask = { request: ArrangeRequest; which?: number; drawings?: string[] }
type Answer = { id: number; answer: unknown } | { id: number; error: string }

type ArrangeWorker = Pick<Worker, 'postMessage' | 'addEventListener' | 'terminate'>
type Waiting = { task: ArrangeTask; worker?: ArrangeWorker; signal?: AbortSignal; resolve: (answer: unknown) => void; reject: (error: Error) => void }

/** From how many cards on the drawings are made side by side: fewer are arranged within half a second. */
const SIDE_BY_SIDE = 25

/**
 * How many workers arrange at most: one for each of the engine's three seeds, but the page keeps a
 * core of its own. One where the browser says that there is little memory (Chromium alone says).
 */
export function arrangersOn({ hardwareConcurrency, deviceMemory = Infinity }: { hardwareConcurrency: number; deviceMemory?: number }): number {
  return deviceMemory < 4 ? 1 : Math.min(3, Math.max(1, hardwareConcurrency - 1))
}

/**
 * `arrange` asked of workers (`workers/arrange.worker.ts`), the first started at the first request.
 * A large diagram's drawings are made side by side in `atMost` of them, and one picks from all as
 * the engine does in one go; the additional ones are let go once nothing waits. The engine works a
 * task in one go, for many seconds on a large diagram, and hears nothing meanwhile: so a worker has
 * one at a time, and a request given up (`signal`) ends those that work on it.
 */
export function arrangeThrough(start: () => ArrangeWorker, atMost = 1): (request: ArrangeRequest, signal?: AbortSignal) => Promise<ArrangeResponse> {
  /** Every task not answered yet, in their order; one without a worker is still to be begun. */
  const waiting = new Map<number, Waiting>()
  let next = 0
  let workers: ArrangeWorker[] = []
  const end = (ended: ArrangeWorker[]) => {
    workers = workers.filter((worker) => !ended.includes(worker))
    for (const worker of ended) worker.terminate()
  }
  const started = () => {
    const one = start()
    workers.push(one)
    one.addEventListener('message', (event) => {
      const data = (event as MessageEvent<Answer>).data
      const asker = waiting.get(data.id)
      waiting.delete(data.id)
      if ('error' in data) asker?.reject(new LayoutEngineError(data.error))
      else asker?.resolve(data.answer)
      if (waiting.size === 0) end(workers.slice(1))
      begin()
    })
    // One that broke may never answer again: the next request has new ones.
    one.addEventListener('error', () => {
      if (!workers.includes(one)) return
      end(workers)
      for (const asker of waiting.values()) asker.reject(new Error('The layout worker failed'))
      waiting.clear()
    })
    return one
  }
  /** Gives what waits to the workers that have nothing to do. Only a drawing is worth one more. */
  const begin = () => {
    for (const [id, asker] of waiting) {
      if (asker.worker) continue
      const busy = new Set([...waiting.values()].map(({ worker }) => worker))
      const free = workers.find((worker) => !busy.has(worker))
      if (!free && workers.length >= (asker.task.which === undefined ? 1 : atMost)) continue
      asker.worker = free ?? started()
      asker.worker.postMessage({ id, ...asker.task })
    }
  }
  /** Every request given up by now, at once: those of one Arrange share a signal. */
  const giveUp = () => {
    const given = [...waiting].filter(([, asker]) => asker.signal?.aborted)
    for (const [id, asker] of given) {
      waiting.delete(id)
      asker.reject(asker.signal!.reason as Error)
    }
    end(workers.filter((worker) => given.some(([, asker]) => asker.worker === worker)))
    begin()
  }
  const ask = <T>(task: ArrangeTask, signal?: AbortSignal) =>
    new Promise<T>((resolve, reject) => {
      signal?.throwIfAborted()
      waiting.set(next++, { task, signal, resolve: resolve as (answer: unknown) => void, reject })
      signal?.addEventListener('abort', giveUp, { once: true })
      begin()
    }).finally(() => signal?.removeEventListener('abort', giveUp))
  return async (request, signal) => {
    if (atMost === 1 || request.cards.length < SIDE_BY_SIDE) return ask({ request }, signal)
    const drawings = await Promise.all(Array.from({ length: drawingsOf(request) }, (_, which) => ask<string>({ request, which }, signal)))
    return ask({ request, drawings }, signal)
  }
}

const arrangeInWorker = arrangeThrough(() => {
  const worker = new Worker(new URL('../workers/arrange.worker.ts', import.meta.url), { type: 'module' })
  worker.postMessage({ engine: layoutEngineBytes() })
  return worker
}, arrangersOn(navigator))

/**
 * Arrange a diagram without holding the page up: the engine's `arrange` takes long enough to
 * freeze it, so it runs in workers, the first started at the first call. An import may ask before the
 * page has the engine: the worker is started with a copy of its file, so the request waits for
 * that, and is refused where the engine did not load. Given up with `signal`, also while it waits.
 */
export async function arrangeInBackground(request: ArrangeRequest, signal?: AbortSignal): Promise<ArrangeResponse> {
  loading ??= load()
  await (signal ? orGivenUp(loading, signal) : loading)
  if (!engine.value) throw new LayoutEngineError('The layout engine did not load')
  return arrangeInWorker(request, signal)
}

/** One worker per stream of asks the canvas makes, started at its first ask. */
const routers = new Map<string, LineRouter>()

/**
 * Lay lines without holding the page up: on a big diagram the engine's `route` takes seconds.
 * `kind` names a stream of asks of its own (the diagram's lines, the lines to an opened box's
 * frame): each has its own worker, and a newer ask overtakes only an older one of its kind. An ask
 * equal to the last has its answer at once (`routerThrough`).
 */
export function routeInBackground(kind: string, ask: RouteAsk): Routes | Promise<Routes | undefined> {
  let router = routers.get(kind)
  if (!router) {
    router = routerThrough(() => {
      const worker = new Worker(new URL('../workers/route.worker.ts', import.meta.url), { type: 'module' })
      // The engine the page fetched, copied: the worker fetches none of its own (`layoutEngineBytes`).
      worker.postMessage({ engine: layoutEngineBytes() })
      return worker
    })
    routers.set(kind, router)
  }
  return router(ask)
}
