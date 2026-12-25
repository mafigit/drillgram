import type { ExcalidrawRead } from '@drillgram/model'
import { throughWorker, workerFailure } from './partArriving'

// Reading an Excalidraw drawing for the import (J180) in a worker (`workers/excalidraw.worker.ts`),
// so the page never stops while a large drawing is read: each request gets its own answer.

type Answer<R> = { id: number; read: R } | { id: number; error: string }

/** A reader of a drawing asked of a worker that answers as `workers/excalidraw.worker.ts` does: Excalidraw's, draw.io's (J182). */
export function readerThrough<R>(worker: Pick<Worker, 'postMessage' | 'addEventListener'>): (text: string) => Promise<R> {
  const waiting = new Map<number, { resolve: (read: R) => void; reject: (error: Error) => void }>()
  let next = 0
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<Answer<R>>).data
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) asker?.reject(new Error(data.error))
    else asker?.resolve(data.read)
  })
  worker.addEventListener('error', (event) => {
    for (const asker of waiting.values()) asker.reject(workerFailure(event, 'Drillgram could not read the drawing. Try again.'))
    waiting.clear()
  })
  return (text) =>
    new Promise((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      worker.postMessage({ id, text })
    })
}

/** `readExcalidraw` asked of a worker. */
export const excalidrawThrough = (worker: Pick<Worker, 'postMessage' | 'addEventListener'>) => readerThrough<ExcalidrawRead>(worker)

const background = throughWorker(() => new Worker(new URL('../workers/excalidraw.worker.ts', import.meta.url), { type: 'module' }), excalidrawThrough)

/** Read an Excalidraw drawing, or a copy from it, without holding the page up. */
export function readExcalidrawInBackground(text: string): Promise<ExcalidrawRead> {
  return background()(text)
}
