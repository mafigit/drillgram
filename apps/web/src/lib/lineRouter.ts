import { LayoutEngineError } from 'tidy-layout'
import type { RouteRequest, Routes } from 'tidy-layout'
import type { Box } from '../components/canvas/geometry'

/** What the lines are laid for: the cards and connections, and per connection what its label keeps off (`routeWithClearLabels`). */
export interface RouteAsk {
  request: RouteRequest
  keepOff?: readonly (readonly Box[])[]
}

export type RouteWorker = Pick<Worker, 'postMessage' | 'addEventListener' | 'terminate'>

/** Lays lines: the engine's answer, or `undefined` for an ask a newer one overtook before it was laid. */
export type LineRouter = (ask: RouteAsk) => Promise<Routes | undefined>

type Answer = { id: number; answer: Routes } | { id: number; error: string }

interface Waiting {
  ask: RouteAsk
  resolve: (routes: Routes | undefined) => void
  reject: (error: Error) => void
}

const BROKEN = 'The worker laying the lines failed'

/**
 * The lines laid by a worker (`workers/route.worker.ts`), one ask at a time: the page asks anew
 * at every change, and only the newest ask matters. Of the asks that wait, the newest is sent
 * next; the others get `undefined`. A worker still busy after `patience` ms while a newer ask
 * waits is stopped, its ask gets `undefined`, and a new worker takes the newer one: on a big
 * diagram a way takes seconds, and the page does not wait for one it no longer shows.
 */
export function routerThrough(start: () => RouteWorker, patience = 300): LineRouter {
  let worker: RouteWorker | undefined
  /** The ask the worker has, and when it got it. */
  let sent: (Waiting & { id: number; at: number }) | undefined
  /** The newest ask not yet sent. */
  let next: Waiting | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let ids = 0

  const answered = (): Waiting | undefined => {
    clearTimeout(timer)
    timer = undefined
    const was = sent
    sent = undefined
    return was
  }

  const listen = (started: RouteWorker) => {
    started.addEventListener('message', (event) => {
      const data = (event as MessageEvent<Answer>).data
      // Ids go on from worker to worker: an answer to an ask no longer out is no answer.
      if (data.id !== sent?.id) return
      const asker = answered()!
      if ('error' in data) asker.reject(new LayoutEngineError(data.error))
      else asker.resolve(data.answer)
      send()
    })
    started.addEventListener('error', () => {
      if (worker !== started) return
      worker = undefined
      const lost = [answered(), next]
      next = undefined
      for (const asker of lost) asker?.reject(new Error(BROKEN))
    })
  }

  // A newer ask waits: the one sent has `patience` ms from when it was sent, then its worker goes.
  const watch = () => {
    if (timer !== undefined || !sent) return
    timer = setTimeout(() => {
      timer = undefined
      worker?.terminate()
      worker = undefined
      answered()!.resolve(undefined)
      send()
    }, Math.max(0, sent.at + patience - Date.now()))
  }

  const send = () => {
    if (!next) return
    const asker = next
    next = undefined
    if (!worker) listen((worker = start()))
    sent = { ...asker, id: ids++, at: Date.now() }
    worker.postMessage({ id: sent.id, ask: asker.ask })
  }

  return (ask) =>
    new Promise((resolve, reject) => {
      next?.resolve(undefined)
      next = { ask, resolve, reject }
      if (sent) watch()
      else send()
    })
}

/**
 * The most cards (names in the way counted) times connections laid on the page itself: up to
 * about 40 ms in the check's image, with the labels kept clear (`routeWithClearLabels`), measured
 * on grids with frames (2026-12-17: 20 by 20 took 16 ms, 22 by 30 26, 25 by 40 39, 40 by 40 50,
 * 60 by 60 135). A small diagram is laid at once, in step with a dragged card, and needs no
 * worker; a bigger one goes to the worker. At 400 the tour's example and the three-tier web app
 * went to the worker: the bar over a selected card and a delete's note came late (J63, J151).
 */
export const ON_PAGE = 1000

/** Whether lines are laid on the page, at once, or in the worker. */
export function laidOnPage(request: RouteRequest): boolean {
  return request.cards.length * request.connections.length <= ON_PAGE
}

/** One worker per stream of asks the canvas makes, started at its first ask. */
const routers = new Map<string, LineRouter>()

/**
 * Lay lines without holding the page up: on a big diagram the engine's `route` takes seconds.
 * `kind` names a stream of asks of its own (the diagram's lines, the lines to an opened box's
 * frame): each has its own worker, and a newer ask overtakes only an older one of its kind.
 */
export function routeInBackground(kind: string, ask: RouteAsk): Promise<Routes | undefined> {
  let router = routers.get(kind)
  if (!router) {
    router = routerThrough(() => new Worker(new URL('../workers/route.worker.ts', import.meta.url), { type: 'module' }))
    routers.set(kind, router)
  }
  return router(ask)
}
