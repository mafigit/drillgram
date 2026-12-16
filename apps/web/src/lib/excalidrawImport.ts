import type { ExcalidrawRead } from '@drillgram/model'

// Reading an Excalidraw drawing for the import (J180) in a worker (`workers/excalidraw.worker.ts`),
// so the page never stops while a large drawing is read: each request gets its own answer.

type Answer = { id: number; read: ExcalidrawRead } | { id: number; error: string }

/** `readExcalidraw` asked of a worker. */
export function excalidrawThrough(worker: Pick<Worker, 'postMessage' | 'addEventListener'>): (text: string) => Promise<ExcalidrawRead> {
  const waiting = new Map<number, { resolve: (read: ExcalidrawRead) => void; reject: (error: Error) => void }>()
  let next = 0
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<Answer>).data
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) asker?.reject(new Error(data.error))
    else asker?.resolve(data.read)
  })
  worker.addEventListener('error', () => {
    for (const asker of waiting.values()) asker.reject(new Error('Drillgram could not read the drawing. Try again.'))
    waiting.clear()
  })
  return (text) =>
    new Promise((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      worker.postMessage({ id, text })
    })
}

let background: ((text: string) => Promise<ExcalidrawRead>) | undefined

/** Read an Excalidraw drawing, or a copy from it, without holding the page up. */
export function readExcalidrawInBackground(text: string): Promise<ExcalidrawRead> {
  background ??= excalidrawThrough(new Worker(new URL('../workers/excalidraw.worker.ts', import.meta.url), { type: 'module' }))
  return background(text)
}
