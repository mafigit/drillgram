import { describe, expect, it } from 'vitest'
import { readExcalidraw } from '@drillgram/model'
import { excalidrawThrough } from '../excalidrawImport'

/** A worker in the page, as `workers/excalidraw.worker.ts` answers, a moment later. */
function fakeWorker() {
  const listeners: Record<string, ((event: unknown) => void)[]> = {}
  return {
    addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] ??= []).push(listener),
    postMessage: ({ id, text }: { id: number; text: string }) =>
      setTimeout(() => {
        let data: unknown
        try {
          data = { id, read: readExcalidraw(text) }
        } catch (error) {
          data = { id, error: (error as Error).message }
        }
        for (const listener of listeners.message ?? []) listener({ data })
      }),
    fail: () => {
      for (const listener of listeners.error ?? []) listener({})
    },
  }
}

const drawing = (name: string) => JSON.stringify({ type: 'excalidraw', elements: [{ id: 'a', type: 'text', x: 0, y: 0, width: 50, height: 20, text: name }] })

describe('excalidrawThrough', () => {
  it('answers each request with its own drawing', async () => {
    const read = excalidrawThrough(fakeWorker() as unknown as Worker)
    const [first, second] = await Promise.all([read(drawing('First')), read(drawing('Second'))])
    expect(first.diagram.elements[0]!.name).toBe('First')
    expect(second.diagram.elements[0]!.name).toBe('Second')
  })

  it('says in words what does not read', async () => {
    const read = excalidrawThrough(fakeWorker() as unknown as Worker)
    await expect(read('not json')).rejects.toThrow(/no Excalidraw drawing/)
  })

  it('says so when the worker fails', async () => {
    const worker = fakeWorker()
    const read = excalidrawThrough(worker as unknown as Worker)
    const asked = read(drawing('Lost'))
    worker.fail()
    await expect(asked).rejects.toThrow('Drillgram could not read the drawing. Try again.')
  })
})
