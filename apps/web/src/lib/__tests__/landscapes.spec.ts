import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { LogEntry, WorkspaceEvent } from '@drillgram/model'
import type * as Core from '../core'
import type * as Landscapes from '../landscapes'

// What other workspaces give a landscape (J99), read from their logs in a worker: by the model, and
// with the flag (VITE_CORE_LOG, #119) by the core in Rust. The worker here is the app's own
// (workers/landscape.worker.ts), on this thread: only the constructor and the two ports are stand-ins,
// and what goes across is cloned, but for a compiled module, which Node does not clone.

let file: Uint8Array<ArrayBuffer>
beforeAll(async () => {
  file = new Uint8Array(await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_small.wasm')))
})

const AT = '2026-01-01T09:00:00.000Z'
const change = (event: object): LogEntry => ({ id: JSON.stringify(event), type: 'change', at: AT, event: event as WorkspaceEvent })
const add = (kind: string, name: string, more: object = {}) => change({ type: 'objectAdded', view: ROOT_VIEW_ID, kind, name, ...more })
const joined = (from: string, to: string, label: string) => change({ type: 'connected', view: ROOT_VIEW_ID, from, to, label })
/** The model takes this change; the core says it does not know it. */
const STRANGE = change({ type: 'exampleLoaded', edition: '2' })

const LOGS: Record<string, LogEntry[]> = {
  pay: [add('person', 'Buyer', { details: { description: 'Buys' } }), add('softwareSystem', 'Shop'), add('softwareSystem', 'Bank', { details: { external: true } }), joined('Buyer', 'Shop', 'Pays'), joined('Shop', 'Bank', 'Charges')],
  fleet: [add('softwareSystem', 'Registry'), add('container', 'Loose'), add('softwareSystem', 'Undone'), { id: 'w', type: 'wentTo', at: AT, position: 2 } as LogEntry],
}
const SOURCES = [
  {
    workspace: 'pay',
    name: 'Payments team',
    boxes: [{ id: 'Buyer', kind: 'person', name: 'Buyer', description: 'Buys' }, { id: 'Shop', kind: 'softwareSystem', name: 'Shop' }, { id: 'Bank', kind: 'softwareSystem', name: 'Bank', external: true }],
    relationships: [{ from: 'Buyer', to: 'Shop', label: 'Pays' }, { from: 'Shop', to: 'Bank', label: 'Charges' }],
  },
  { workspace: 'fleet', name: 'Fleet team', boxes: [{ id: 'Registry', kind: 'softwareSystem', name: 'Registry' }], relationships: [] },
]
const BOTH = [{ workspace: 'pay', name: 'Payments team' }, { workspace: 'fleet', name: 'Fleet team' }]
const read = async (workspace: string): Promise<unknown[]> => {
  const log = LOGS[workspace]
  if (!log) throw new Error('404')
  return log
}

type Asked = { workspace: string; core?: WebAssembly.Module }
/** What the workers were asked, and how many of them are still there. */
let asked: Asked[]
let there = 0
let site: ReturnType<typeof vi.fn<() => Promise<Response>>>

/** The app's worker, in place; `breaks`: it does not start. */
function standIn({ breaks = false } = {}) {
  let hear: ((event: { data: unknown }) => void) | undefined
  let tell: ((event: { data: unknown }) => void) | undefined
  const page = globalThis.addEventListener
  vi.stubGlobal('addEventListener', (type: string, listener: never, ...more: never[]) => (type === 'message' ? (hear = listener) : page?.call(globalThis, type, listener, ...more)))
  vi.stubGlobal('postMessage', (data: unknown) => tell?.({ data: structuredClone(data) }))
  vi.stubGlobal(
    'Worker',
    class {
      private readonly listeners: Record<string, (event: { data: unknown }) => void> = {}
      constructor(url: URL) {
        expect(String(url)).toContain('/workers/landscape.worker.ts')
        there++
        if (breaks) setTimeout(() => this.listeners.error?.({ data: undefined }))
      }
      addEventListener(type: string, listener: (event: { data: unknown }) => void) {
        this.listeners[type] = listener
      }
      postMessage({ core, ...rest }: Asked) {
        asked.push({ ...rest, ...(core && { core }) })
        if (breaks) return
        void import('../../workers/landscape.worker').then(() => {
          tell = this.listeners.message
          hear!({ data: { ...structuredClone(rest), ...(core && { core }) } })
        })
      }
      terminate() {
        there--
      }
    },
  )
}

let landscapes: typeof Landscapes
let core: typeof Core
async function open(flag: '0' | '1') {
  vi.stubEnv('VITE_CORE_LOG', flag)
  vi.resetModules()
  core = await import('../core')
  landscapes = await import('../landscapes')
}

beforeEach(() => {
  asked = []
  there = 0
  site = vi.fn(async () => new Response(file, { headers: { 'Content-Type': 'application/wasm' } }))
  vi.stubGlobal('fetch', site)
})
afterEach(() => {
  expect(there, 'workers left behind').toBe(0)
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe.each(['0', '1'] as const)('what other workspaces say now (VITE_CORE_LOG=%s)', (flag) => {
  beforeEach(() => open(flag))

  it('is read from their logs, each in a worker', async () => {
    standIn()
    expect(await landscapes.readLandscapes(BOTH, read)).toEqual({ sources: SOURCES, unread: [] })
    expect(asked.map((one) => one.workspace)).toEqual(['pay', 'fleet'])
  })

  it('is read on the page where a worker does not start, and where there is none', async () => {
    standIn({ breaks: true })
    expect(await landscapes.readLandscapes(BOTH, read)).toEqual({ sources: SOURCES, unread: [] })
    expect(asked).toHaveLength(2)
    vi.stubGlobal('Worker', undefined)
    expect(await landscapes.readLandscapes(BOTH, read)).toEqual({ sources: SOURCES, unread: [] })
  })

  it('names a workspace that cannot be read, and reads the others all the same', async () => {
    standIn()
    expect(await landscapes.readLandscapes([{ workspace: 'gone', name: 'Gone' }, ...BOTH], read)).toEqual({ sources: SOURCES, unread: ['Gone'] })
  })
})

describe('without the flag', () => {
  beforeEach(() => open('0'))

  it('no core is loaded, nor handed to a worker', async () => {
    standIn()
    await landscapes.readLandscapes(BOTH, read)
    expect(site).not.toHaveBeenCalled()
    expect(asked.some((one) => 'core' in one)).toBe(false)
  })
})

describe('on the core', () => {
  beforeEach(() => open('1'))

  it("the workers get the page's, fetched and compiled once", async () => {
    standIn()
    await core.coreThere()
    await landscapes.readLandscapes(BOTH, read)
    await landscapes.readLandscapes(BOTH, read)
    expect(site).toHaveBeenCalledOnce()
    expect(asked).toHaveLength(4)
    expect(new Set(asked.map((one) => one.core)).size).toBe(1)
    expect(asked[0]!.core).toBeInstanceOf(WebAssembly.Module)
  })

  it('a workspace whose log it does not take is named by itself: the model is not asked in its place, on the page either', async () => {
    const odd = async (workspace: string) => (workspace === 'odd' ? [STRANGE] : read(workspace))
    const chosen = [{ workspace: 'odd', name: 'Odd' }, ...BOTH]
    standIn()
    await core.coreThere()
    const started = vi.spyOn(WebAssembly, 'instantiate')
    expect(await landscapes.readLandscapes(chosen, odd)).toEqual({ sources: SOURCES, unread: [], later: ['Odd'] })
    expect(started, 'a core each, and none on the page for the one refused').toHaveBeenCalledTimes(3)
    vi.stubGlobal('Worker', undefined)
    expect(await landscapes.readLandscapes(chosen, odd)).toEqual({ sources: SOURCES, unread: [], later: ['Odd'] })
    // The model would have read it.
    await open('0')
    const { sources, ...none } = await landscapes.readLandscapes(chosen, odd)
    expect([sources.length, none]).toEqual([3, { unread: [] }])
  })

  it('that breaks over a log, in the worker or on the page, is no fault of the workspace: it is named apart, and why is on the console', async () => {
    const chosen = [{ workspace: 'broken', name: 'Broken' }, ...BOTH]
    const logs = async (workspace: string) => (workspace === 'broken' ? [add('person', 'Break it')] : read(workspace))
    const real = WebAssembly.instantiate as (module: WebAssembly.Module, imports: WebAssembly.Imports) => Promise<WebAssembly.Instance>
    vi.spyOn(WebAssembly, 'instantiate').mockImplementation((async (module: WebAssembly.Module, imports: WebAssembly.Imports) => {
      const { exports } = await real(module, imports)
      const { memory, landscape_of } = exports as unknown as { memory: WebAssembly.Memory; landscape_of: (at: number, length: number) => bigint }
      const failing = (at: number, length: number) => {
        if (new TextDecoder().decode(new Uint8Array(memory.buffer, at, length)).includes('Break it')) throw new WebAssembly.RuntimeError('unreachable')
        return landscape_of(at, length)
      }
      return { exports: { ...exports, landscape_of: failing } }
    }) as never)
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    standIn()
    expect(await landscapes.readLandscapes(chosen, logs)).toEqual({ sources: SOURCES, unread: [], broken: ['Broken'] })
    vi.stubGlobal('Worker', undefined)
    expect(await landscapes.readLandscapes(chosen, logs)).toEqual({ sources: SOURCES, unread: [], broken: ['Broken'] })
    expect(said.mock.calls.map(([words, why]) => [words, String(why)])).toEqual([
      ['The core broke over the log of another workspace:', expect.stringContaining('unreachable')],
      ['The core broke over the log of another workspace:', expect.stringContaining('unreachable')],
    ])
  })

  it('that does not load, no workspace is blamed for: the reader hears why', async () => {
    standIn()
    site.mockRejectedValue(new TypeError('Load failed'))
    await expect(landscapes.readLandscapes(BOTH, read)).rejects.toThrow('A part of Drillgram did not load. Check the connection, then try again.')
    expect(asked).toEqual([])
  })
})
