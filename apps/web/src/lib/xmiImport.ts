import type { XmiRead } from '@drillgram/model'
import { throughWorker, workerFailure } from './partArriving'

// Reading XMI for the import (#37, J114) in a worker (`workers/xmi.worker.ts`), so the page never
// stops while a large file is read: each request gets its own answer.

type Answer = { id: number; read: XmiRead } | { id: number; error: string }

/** `readXmiDiagram` asked of a worker. */
export function xmiThrough(worker: Pick<Worker, 'postMessage' | 'addEventListener'>): (text: string, interaction: boolean) => Promise<XmiRead> {
  const waiting = new Map<number, { resolve: (read: XmiRead) => void; reject: (error: Error) => void }>()
  let next = 0
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<Answer>).data
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) asker?.reject(new Error(data.error))
    else asker?.resolve(data.read)
  })
  worker.addEventListener('error', (event) => {
    for (const asker of waiting.values()) asker.reject(workerFailure(event, 'Drillgram could not read the file. Try again.'))
    waiting.clear()
  })
  return (text, interaction) =>
    new Promise((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      worker.postMessage({ id, text, interaction })
    })
}

const background = throughWorker(() => new Worker(new URL('../workers/xmi.worker.ts', import.meta.url), { type: 'module' }), xmiThrough)

/** Read XMI without holding the page up; `interaction`: the file's interaction, for an open sequence diagram. */
export function readXmiInBackground(text: string, interaction: boolean): Promise<XmiRead> {
  return background()(text, interaction)
}
