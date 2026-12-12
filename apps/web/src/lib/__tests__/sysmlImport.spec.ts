import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import { sysmlThrough } from '../sysmlImport'

// The worker of SysML text asked to work out a SysML view's edit (SysML 8/10, J147): what it is
// sent is plain data, the part of the workspace the filters need; its answer comes back to the asker.

describe('a SysML view’s edit asked of the worker', () => {
  it('sends the boxes, the view and the texts as plain data, and gives back what the worker answers', async () => {
    const posted: { id: number; viewEdit: { workspace: { views: { id: string }[] }; view: string; change: unknown } }[] = []
    const listeners: Record<string, (event: unknown) => void> = {}
    const worker = sysmlThrough({
      postMessage: (message: (typeof posted)[number]) => {
        posted.push(message)
        queueMicrotask(() => listeners.message!({ data: { id: message.id, viewEdit: { filtered: { shown: ['b1'] } } } }))
      },
      addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] = listener),
    } as never)
    let ws = applyEvent(emptyWorkspace(), { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'parts', copy: false, sysml: { metaclass: 'ViewUsage' } })
    ws = reactive(ws) as typeof ws
    const view = ws.views.at(-1)!.id
    expect(await worker.viewEdit(ws, view, { filters: ['@SysML::PartUsage'] })).toEqual({ filtered: { shown: ['b1'] } })
    expect(posted[0]!.viewEdit.view).toBe(view)
    expect(posted[0]!.viewEdit.workspace.views.map((one) => one.id)).toEqual([view])
    // Plain data, which a worker can be sent: no proxy of the page's state.
    expect(() => structuredClone(posted[0])).not.toThrow()
  })
})

describe('a SysML text read by the worker', () => {
  it('sends the other texts of the workspace with it, as plain data, for its views\' filters (#103)', async () => {
    const posted: { id: number; text: string; context: string[] }[] = []
    const listeners: Record<string, (event: unknown) => void> = {}
    const worker = sysmlThrough({
      postMessage: (message: (typeof posted)[number]) => {
        posted.push(message)
        queueMicrotask(() => listeners.message!({ data: { id: message.id, read: { kept: 0 } } }))
      },
      addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] = listener),
    } as never)
    const texts = reactive(['package Lib;\n'])
    expect(await worker.read('package Car;\n', texts)).toEqual({ kept: 0 })
    expect(posted[0]).toMatchObject({ text: 'package Car;\n', context: ['package Lib;\n'] })
    expect(() => structuredClone(posted[0])).not.toThrow()
  })
})
