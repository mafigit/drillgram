import { readonly, ref, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import { LayoutEngineError, loadLayoutEngine } from 'tidy-layout'
import type { ArrangeRequest, ArrangeResponse, LayoutEngine } from 'tidy-layout'
import type { Routes } from 'tidy-layout'
import engineUrl from 'tidy-layout/engine.wasm?url'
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

/** `arrange` asked of a worker (`workers/arrange.worker.ts`): each request gets its own answer. */
export function arrangeThrough(
  worker: Pick<Worker, 'postMessage' | 'addEventListener'>,
): (request: ArrangeRequest) => Promise<ArrangeResponse> {
  const waiting = new Map<number, { resolve: (answer: ArrangeResponse) => void; reject: (error: Error) => void }>()
  let next = 0
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<Answer>).data
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) asker?.reject(new LayoutEngineError(data.error))
    else asker?.resolve(data.answer)
  })
  worker.addEventListener('error', () => {
    for (const asker of waiting.values()) asker.reject(new Error('The layout worker failed'))
    waiting.clear()
  })
  return (request) =>
    new Promise((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      worker.postMessage({ id, request })
    })
}

let background: ((request: ArrangeRequest) => Promise<ArrangeResponse>) | undefined

/**
 * Arrange a diagram without holding the page up: the engine's `arrange` takes long enough to
 * freeze it, so it runs in a worker, started at the first call.
 */
export function arrangeInBackground(request: ArrangeRequest): Promise<ArrangeResponse> {
  background ??= arrangeThrough(
    new Worker(new URL('../workers/arrange.worker.ts', import.meta.url), { type: 'module' }),
  )
  return background(request)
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
