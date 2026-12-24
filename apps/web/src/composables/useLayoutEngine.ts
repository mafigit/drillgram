import { readonly, ref, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import { LayoutEngineError, loadLayoutEngine } from 'tidy-layout'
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

type Answer = { id: number; answer: ArrangeResponse } | { id: number; error: string }

type ArrangeWorker = Pick<Worker, 'postMessage' | 'addEventListener' | 'terminate'>
type Asker = { request: ArrangeRequest; signal?: AbortSignal; resolve: (answer: ArrangeResponse) => void; reject: (error: Error) => void }

/**
 * `arrange` asked of a worker (`workers/arrange.worker.ts`), started at the first request: each
 * request gets its own answer. The engine works a request in one go, for minutes on a large
 * diagram, and hears nothing meanwhile: a request given up (`signal`) ends the worker. What else
 * waited in it is asked again of a new one.
 */
export function arrangeThrough(start: () => ArrangeWorker): (request: ArrangeRequest, signal?: AbortSignal) => Promise<ArrangeResponse> {
  const waiting = new Map<number, Asker>()
  let next = 0
  let worker: ArrangeWorker | undefined
  const end = () => {
    worker?.terminate()
    worker = undefined
  }
  const started = () => {
    const one = start()
    one.addEventListener('message', (event) => {
      const data = (event as MessageEvent<Answer>).data
      const asker = waiting.get(data.id)
      waiting.delete(data.id)
      if ('error' in data) asker?.reject(new LayoutEngineError(data.error))
      else asker?.resolve(data.answer)
    })
    // One that broke may never answer again: the next request has a new one.
    one.addEventListener('error', () => {
      if (worker !== one) return
      end()
      for (const asker of waiting.values()) asker.reject(new Error('The layout worker failed'))
      waiting.clear()
    })
    return one
  }
  const ask = (id: number, request: ArrangeRequest) => (worker ??= started()).postMessage({ id, request })
  /** Every request given up by now, at once: those of one Arrange share a signal. */
  const giveUp = () => {
    const given = [...waiting].filter(([, asker]) => asker.signal?.aborted)
    if (given.length === 0) return
    for (const [id, asker] of given) {
      waiting.delete(id)
      asker.reject(asker.signal!.reason as Error)
    }
    end()
    for (const [id, asker] of waiting) ask(id, asker.request)
  }
  return (request, signal) =>
    new Promise<ArrangeResponse>((resolve, reject) => {
      signal?.throwIfAborted()
      const id = next++
      waiting.set(id, { request, signal, resolve, reject })
      signal?.addEventListener('abort', giveUp, { once: true })
      ask(id, request)
    }).finally(() => signal?.removeEventListener('abort', giveUp))
}

const arrangeInWorker = arrangeThrough(() => {
  const worker = new Worker(new URL('../workers/arrange.worker.ts', import.meta.url), { type: 'module' })
  worker.postMessage({ engine: layoutEngineBytes() })
  return worker
})

/**
 * Arrange a diagram without holding the page up: the engine's `arrange` takes long enough to
 * freeze it, so it runs in a worker, started at the first call. An import may ask before the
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
