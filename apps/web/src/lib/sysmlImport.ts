import type { Diagram } from '@drillgram/model'
import type { SysmlRead } from '@drillgram/model/sysml-text'

// Reading SysML v2 text for the import (SysML 2/10, J140), and writing it for the export (SysML 3/10,
// J141), in a worker (`workers/sysml.worker.ts`), so the page never stops while a large file is read
// or an imported one is edited: each request gets its own answer. A text that does not read is an
// error whose message says its line and column; what cannot be written is a `DiagramFormatError`,
// as any format's.

type Answer = { id: number; read: SysmlRead } | { id: number; text: string } | { id: number; error: string; format?: true }

export interface SysmlWorker {
  read(text: string): Promise<SysmlRead>
  write(diagram: Diagram): Promise<string>
}

/** `readSysmlDiagram` and `sysmlFormat.serialize` asked of a worker. */
export function sysmlThrough(worker: Pick<Worker, 'postMessage' | 'addEventListener'>): SysmlWorker {
  const waiting = new Map<number, { resolve: (answer: SysmlRead | string) => void; reject: (error: Error) => void }>()
  let next = 0
  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<Answer>).data
    const asker = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) {
      const error = new Error(data.error)
      if (data.format) error.name = 'DiagramFormatError'
      asker?.reject(error)
    } else asker?.resolve('read' in data ? data.read : data.text)
  })
  worker.addEventListener('error', () => {
    for (const asker of waiting.values()) asker.reject(new Error('Drillgram could not read the file. Try again.'))
    waiting.clear()
  })
  const ask = <T extends SysmlRead | string>(message: object) =>
    new Promise<T>((resolve, reject) => {
      const id = next++
      waiting.set(id, { resolve: resolve as (answer: SysmlRead | string) => void, reject })
      worker.postMessage({ id, ...message })
    })
  return { read: (text) => ask<SysmlRead>({ text }), write: (diagram) => ask<string>({ write: diagram }) }
}

let background: SysmlWorker | undefined
const worker = () => (background ??= sysmlThrough(new Worker(new URL('../workers/sysml.worker.ts', import.meta.url), { type: 'module' })))

/** Read SysML v2 text without holding the page up. */
export function readSysmlInBackground(text: string): Promise<SysmlRead> {
  return worker().read(text)
}

/** Write a view as SysML v2 text (`sysmlDiagramOfView`) without holding the page up. */
export function writeSysmlInBackground(diagram: Diagram): Promise<string> {
  return worker().write(diagram)
}
