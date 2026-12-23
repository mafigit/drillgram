import { LayoutEngineError } from 'tidy-layout'
import type { RouteRequest, Routes } from 'tidy-layout'
import type { FrameLines } from '../components/canvas/routeLabels'
import { sameData } from './sameData'

/** What the lines are laid for: the cards and connections, and the frames whose lines the labels keep off (`framesOff`). */
export interface RouteAsk {
  request: RouteRequest
  keepOff?: FrameLines
}

export type RouteWorker = Pick<Worker, 'postMessage' | 'addEventListener' | 'terminate'>

/**
 * Lays lines: the engine's answer, or `undefined` for an ask a newer one overtook before it was
 * laid. An answer it has already it gives at once, not in a promise.
 */
export type LineRouter = (ask: RouteAsk) => Routes | Promise<Routes | undefined>

type Answer = { id: number; answer: Routes } | { id: number; error: string }

interface Waiting {
  ask: RouteAsk
  resolve: (routes: Routes | undefined) => void
  reject: (error: Error) => void
}

/** The answers a router keeps with their asks: an opened box's lines are asked for twice (`layLines`). */
const KEPT = 2

const BROKEN = 'The worker laying the lines failed'

/**
 * The lines laid by a worker (`workers/route.worker.ts`), one ask at a time: the page asks anew
 * at every change, and only the newest ask matters. Of the asks that wait, the newest is sent
 * next; the others get `undefined`. A worker still busy after `patience` ms while a newer ask
 * waits is stopped, its ask gets `undefined`, and a new worker takes the newer one: on a big
 * diagram a way takes seconds, and the page does not wait for one it no longer shows.
 *
 * Most changes of a workspace move no line (a new name, a description), yet the page asks anew at
 * each: an ask equal to one of the last answered has its answer at once, and one equal to the ask
 * in work waits for that one. The worker is sent neither.
 */
export function routerThrough(start: () => RouteWorker, patience = 300): LineRouter {
  let worker: RouteWorker | undefined
  /** The ask the worker has, who waits for it, and when the worker got it. */
  let sent: { ask: RouteAsk; askers: Omit<Waiting, 'ask'>[]; id: number; at: number } | undefined
  /** The newest ask not yet sent. */
  let next: Waiting | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let ids = 0
  /** The last answers, the newest first. */
  let kept: { ask: RouteAsk; answer: Routes }[] = []

  const unwatch = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const answered = () => {
    unwatch()
    const was = sent
    sent = undefined
    return was
  }

  const listen = (started: RouteWorker) => {
    started.addEventListener('message', (event) => {
      const data = (event as MessageEvent<Answer>).data
      // Ids go on from worker to worker: an answer to an ask no longer out is no answer.
      if (data.id !== sent?.id) return
      const { ask, askers } = answered()!
      if ('error' in data) for (const asker of askers) asker.reject(new LayoutEngineError(data.error))
      else {
        kept = [{ ask, answer: data.answer }, ...kept].slice(0, KEPT)
        for (const asker of askers) asker.resolve(data.answer)
      }
      send()
    })
    const lost = () => {
      if (worker === started) broken(new Error(BROKEN))
    }
    started.addEventListener('error', lost)
    // An answer that cannot be read: the ask would wait for good.
    started.addEventListener('messageerror', lost)
  }

  /** The worker is no good: whoever waits is told, and the next ask starts another. */
  const broken = (error: Error) => {
    worker?.terminate()
    worker = undefined
    const lost = [...(answered()?.askers ?? []), ...(next ? [next] : [])]
    next = undefined
    for (const asker of lost) asker.reject(error)
  }

  // A newer ask waits: the one sent has `patience` ms from when it was sent, then its worker goes.
  const watch = () => {
    if (timer !== undefined || !sent) return
    timer = setTimeout(() => {
      timer = undefined
      worker?.terminate()
      worker = undefined
      for (const asker of answered()!.askers) asker.resolve(undefined)
      send()
    }, Math.max(0, sent.at + patience - Date.now()))
  }

  const send = () => {
    if (!next) return
    const { ask, ...asker } = next
    next = undefined
    sent = { ask, askers: [asker], id: ids++, at: Date.now() }
    try {
      if (!worker) listen((worker = start()))
      worker.postMessage({ id: sent.id, ask })
    } catch (error) {
      // No worker starts, or it takes no ask.
      broken(error instanceof Error ? error : new Error(BROKEN))
    }
  }

  return (ask) => {
    // Whatever waits is overtaken.
    next?.resolve(undefined)
    next = undefined
    const known = kept.find((one) => sameData(one.ask, ask))
    const inWork = !known && sent && sameData(sent.ask, ask) ? sent : undefined
    // Nothing newer waits for the worker: it may finish.
    if (known || inWork) unwatch()
    if (known) return known.answer
    return new Promise((resolve, reject) => {
      if (inWork) {
        inWork.askers.push({ resolve, reject })
        return
      }
      next = { ask, resolve, reject }
      if (sent) watch()
      else send()
    })
  }
}

/** Lines to be asked for (scene/routes.ts `routeRequestOfView`): for the frame of the opened box, once it is known how far they take it. */
interface Asking<Frame, Laid> {
  ask: (frame?: Frame) => RouteAsk & { finish: (answer: Routes) => Laid }
  first?: Frame
  grown: (laid: Laid) => Frame | undefined
}

const then = <A, B>(value: A | Promise<A>, next: (value: A) => B | Promise<B>): B | Promise<B> => (value instanceof Promise ? value.then(next) : next(value))

/**
 * The lines laid by `route`, for the frame round the cards inside first, and once more where the
 * lines took it further: at once where `route` answers at once, else in a promise. None where it
 * has no answer, or where nobody wants them any more after the first step: the second ask would
 * overtake a newer one's.
 */
export function layLines<Frame, Laid>(asking: Asking<Frame, Laid>, route: (ask: RouteAsk) => Routes): Laid
export function layLines<Frame, Laid>(asking: Asking<Frame, Laid>, route: (ask: RouteAsk) => Routes | Promise<Routes | undefined>, wanted?: () => boolean): Laid | undefined | Promise<Laid | undefined>
export function layLines<Frame, Laid>({ ask, first, grown }: Asking<Frame, Laid>, route: (ask: RouteAsk) => Routes | undefined | Promise<Routes | undefined>, wanted = () => true): Laid | undefined | Promise<Laid | undefined> {
  const lay = (frame?: Frame) => {
    const { request, keepOff, finish } = ask(frame)
    return then(route({ request, keepOff }), (answer) => answer && finish(answer))
  }
  return then(lay(first), (laid) => {
    if (laid === undefined || !wanted()) return undefined
    const again = grown(laid)
    return again ? lay(again) : laid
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
