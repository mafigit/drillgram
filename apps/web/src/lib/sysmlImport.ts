import type { SysmlRead } from '@drillgram/model/sysml-text'

// Reading SysML v2 text for the import (SysML 2/10, J140) in a worker (`workers/sysml.worker.ts`),
// so the page never stops while a large file is read: each request gets its own answer. A text that
// does not read is an error whose message says its line and column.

type Answer = { id: number; read: SysmlRead } | { id: number; error: string }

/** `readSysmlDiagram` asked of a worker. */
export function sysmlThrough(worker: Pick<Worker, 'postMessage' | 'addEventListener'>): (text: string) => Promise<SysmlRead> {
  const waiting = new Map<number, { resolve: (read: SysmlRead) => void; reject: (error: Error) => void }>()
  let next = 0
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<Answer>).data
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) asker?.reject(new Error(data.error))
    else asker?.resolve(data.read)
  })
  worker.addEventListener('error', () => {
    for (const asker of waiting.values()) asker.reject(new Error('Drillgram could not read the file. Try again.'))
    waiting.clear()
  })
  return (text) =>
    new Promise((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve, reject })
      worker.postMessage({ id, text })
    })
}

let background: ((text: string) => Promise<SysmlRead>) | undefined

/** Read SysML v2 text without holding the page up. */
export function readSysmlInBackground(text: string): Promise<SysmlRead> {
  background ??= sysmlThrough(new Worker(new URL('../workers/sysml.worker.ts', import.meta.url), { type: 'module' }))
  return background(text)
}
