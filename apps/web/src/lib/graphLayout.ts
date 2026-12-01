import { forceLayout } from '@drillgram/model'
import type { ForceInput, ForcePlace } from '@drillgram/model'

// The force-directed layout of the model's graph (J98), asked of a worker (`workers/graph.worker.ts`)
// so the page stays live while it runs (docs/agents/design.md).

type Places = Record<string, ForcePlace>
type Answer = { id: number; places: Places } | { id: number; error: string }

/** `forceLayout` asked of a worker: each request gets its own answer. */
export function graphLayoutThrough(worker: Pick<Worker, 'postMessage' | 'addEventListener'>): (input: ForceInput) => Promise<Places> {
  const waiting = new Map<number, { resolve: (places: Places) => void; reject: (error: Error) => void }>()
  let next = 0
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<Answer>).data
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) asker?.reject(new Error(data.error))
    else asker?.resolve(data.places)
  })
  worker.addEventListener('error', () => {
    for (const asker of waiting.values()) asker.reject(new Error('The worker of the graph failed'))
    waiting.clear()
  })
  return (input) =>
    new Promise((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      worker.postMessage({ id, input })
    })
}

let background: ((input: ForceInput) => Promise<Places>) | undefined

/** The places of the graph's nodes, worked out in a worker started at the first call; on the page where there is none. */
export function layoutGraphInBackground(input: ForceInput): Promise<Places> {
  if (typeof Worker === 'undefined') return Promise.resolve(forceLayout(input))
  background ??= graphLayoutThrough(new Worker(new URL('../workers/graph.worker.ts', import.meta.url), { type: 'module' }))
  return background(input)
}
