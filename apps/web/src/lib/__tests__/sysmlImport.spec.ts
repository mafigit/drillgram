import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import { chosenSysmlFiles, sysmlFilesPicked, sysmlThrough } from '../sysmlImport'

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

describe('the files of a folder read by the worker (J150)', () => {
  it('sends the files by their names, with the other texts of the workspace, as plain data', async () => {
    const posted: { id: number; files: { name: string; text: string }[]; context: string[] }[] = []
    const listeners: Record<string, (event: unknown) => void> = {}
    const worker = sysmlThrough({
      postMessage: (message: (typeof posted)[number]) => {
        posted.push(message)
        queueMicrotask(() => listeners.message!({ data: { id: message.id, read: { kept: 0 } } }))
      },
      addEventListener: (type: string, listener: (event: unknown) => void) => (listeners[type] = listener),
    } as never)
    const files = reactive([{ name: 'm/a.sysml', text: 'part def A;\n' }])
    expect(await worker.readFiles(files, reactive(['package Lib;\n']))).toEqual({ kept: 0 })
    expect(posted[0]).toMatchObject({ files: [{ name: 'm/a.sysml', text: 'part def A;\n' }], context: ['package Lib;\n'] })
    expect(() => structuredClone(posted[0])).not.toThrow()
  })
})

describe('the files chosen in the dialog (J150)', () => {
  /** A file as the browser gives one of a folder: its path from the folder chosen, or none when picked alone. */
  const file = (path: string, text: string, inFolder = true) => {
    const one = new File([text], path.split('/').at(-1)!)
    if (inFolder) Object.defineProperty(one, 'webkitRelativePath', { value: path })
    return one
  }

  it('reads the .sysml files of a folder by their paths, in order, and leaves the rest unread', async () => {
    const readme = file('garage/README.md', '# Garage')
    readme.text = () => Promise.reject(new Error('read a file that is no SysML'))
    const chosen = [file('garage/ports/Ports.sysml', 'package Ports;'), readme, file('garage/Vehicle.sysml', 'part def Vehicle;'), file('garage/.git/x.sysml', '')]
    expect(await chosenSysmlFiles(chosen)).toEqual([
      { name: 'garage/Vehicle.sysml', text: 'part def Vehicle;' },
      { name: 'garage/ports/Ports.sysml', text: 'package Ports;' },
    ])
  })

  it('names files picked together by their own names', async () => {
    expect(await chosenSysmlFiles([file('b.sysml', 'part def B;', false), file('a.sysml', 'part def A;', false)])).toEqual([
      { name: 'a.sysml', text: 'part def A;' },
      { name: 'b.sysml', text: 'part def B;' },
    ])
  })
})

describe('which of the files picked, or of a folder, are read as one model (J150)', () => {
  it('are the .sysml files, hidden ones left out, in the order of their paths', () => {
    expect(sysmlFilesPicked(['g/ports/Ports.sysml', 'g/README.md', 'g/B.SYSML', 'g/.git/x.sysml', 'g/a.sysml'], true)).toEqual({ read: [2, 4, 0] })
    expect(sysmlFilesPicked(['b.sysml', 'a.sysml'], false)).toEqual({ read: [1, 0] })
    expect(sysmlFilesPicked(['g/a.sysml'], true)).toEqual({ read: [0] })
  })

  it('is said in words where there is none', () => {
    expect(sysmlFilesPicked(['g/README.md'], true)).toEqual({ refused: 'This folder has no .sysml file in it, nor in its folders.' })
    expect(sysmlFilesPicked(['a.txt', 'b.md'], false)).toEqual({ refused: 'None of these is a .sysml file.' })
  })

  it('is none of them where one file is picked alone, whatever its name: it goes into the field', () => {
    expect(sysmlFilesPicked(['notes.txt'], false)).toEqual({ field: 0 })
    expect(sysmlFilesPicked(['a.sysml'], false)).toEqual({ field: 0 })
  })
})
