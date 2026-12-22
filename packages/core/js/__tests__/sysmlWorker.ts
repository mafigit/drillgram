// The web app's worker of SysML text in Node (#119), where `Worker` is not there. The reference's
// tools that read or edit SysML text ask it (`apps/web/src/lib/sysmlImport.ts`, whose `worker()`
// makes one on the first question). What runs here is the app's own code on both sides: its
// sysmlImport.ts asks, its workers/sysml.worker.ts answers. The harness stands in for the browser
// only, for four things: the constructor `Worker`, which loads that very module here instead of on
// a thread of its own; the two message ports, on which every message is cloned as `postMessage`
// clones it; and the worker's global `addEventListener` and `postMessage`, which are those ports.
import { afterAll, beforeAll } from 'vitest'

type Listener = (event: { data: unknown }) => void

/** Messages one way: cloned when posted, in order, each heard on a task of its own, held until somebody listens. */
class Port {
  private readonly listeners: Listener[] = []
  private held: unknown[] = []

  listen(listener: Listener) {
    this.listeners.push(listener)
    const held = this.held
    this.held = []
    for (const data of held) this.hear(data)
  }

  post(message: unknown) {
    const data: unknown = structuredClone(message)
    if (this.listeners.length === 0) this.held.push(data)
    else this.hear(data)
  }

  private hear(data: unknown) {
    setImmediate(() => {
      for (const listener of this.listeners) listener({ data })
    })
  }
}

const MODULE = '/workers/sysml.worker.ts'
const GLOBALS = ['Worker', 'addEventListener', 'postMessage'] as const

/** How many questions the worker was asked: a test of it that asks nothing says nothing. */
export const asked = { count: 0 }

/** Give the tests of a file the app's SysML worker. */
export function withSysmlWorker() {
  const before = new Map(GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
  const set = (name: (typeof GLOBALS)[number], value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })

  beforeAll(() => {
    set('Worker', class {
      private readonly toWorker = new Port()
      private readonly toPage = new Port()

      constructor(url: URL) {
        if (!url.pathname.endsWith(MODULE)) throw new Error(`no worker but ${MODULE} runs here: ${url.pathname}`)
        // The worker's own globals, there while its module is loaded and after: nothing else here uses them.
        set('addEventListener', (type: string, listener: Listener) => {
          if (type === 'message') this.toWorker.listen(listener)
        })
        set('postMessage', (message: unknown) => this.toPage.post(message))
        void import('../../../../apps/web/src/workers/sysml.worker')
      }

      addEventListener(type: string, listener: Listener) {
        if (type === 'message') this.toPage.listen(listener)
      }

      postMessage(message: unknown) {
        asked.count++
        this.toWorker.post(message)
      }
    })
  })
  afterAll(() => {
    for (const [name, descriptor] of before) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name)
      else Object.defineProperty(globalThis, name, descriptor)
    }
  })
}
