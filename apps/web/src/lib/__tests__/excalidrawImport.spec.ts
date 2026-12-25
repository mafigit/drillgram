import { describe, expect, it } from 'vitest'
import { readExcalidraw } from '@drillgram/model'
import type { DrawioRead } from '@drillgram/model'
import { readDrawio } from '@drillgram/model/drawio'
import { excalidrawThrough, readerThrough } from '../excalidrawImport'

/** A worker in the page, as `workers/excalidraw.worker.ts` answers, a moment later. */
function fakeWorker(reader: (text: string) => unknown = readExcalidraw) {
  const listeners: Record<string, ((event: unknown) => void)[]> = {}
  return {
    addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] ??= []).push(listener),
    postMessage: ({ id, text }: { id: number; text: string }) =>
      setTimeout(() => {
        let data: unknown
        try {
          data = { id, read: reader(text) }
        } catch (error) {
          data = { id, error: (error as Error).message }
        }
        for (const listener of listeners.message ?? []) listener({ data })
      }),
    fail: (event: Event) => {
      for (const listener of listeners.error ?? []) listener(event)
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
    worker.fail(new ErrorEvent('error', { message: 'x is undefined' }))
    await expect(asked).rejects.toThrow('Drillgram could not read the drawing. Try again.')
    // Its file did not come (J195).
    const again = read(drawing('Lost'))
    worker.fail(new Event('error'))
    await expect(again).rejects.toThrow('A part of Drillgram did not load. Check the connection, then try again.')
  })

  it('asks another reader of a drawing so: draw.io\'s (J182)', async () => {
    const read = readerThrough<DrawioRead>(fakeWorker(readDrawio) as unknown as Worker)
    const model = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="Alone" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>'
    expect((await read(model)).diagram.elements[0]!.name).toBe('Alone')
    await expect(read('<mxfile/>')).rejects.toThrow(/no draw.io diagram/)
  })
})
