import { readFileSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Core from '../core'

// The core in Rust as the app loads it (lib/core.ts): once, and what is said when it does not come.

let file: Uint8Array<ArrayBuffer>
beforeAll(async () => {
  file = new Uint8Array(await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_small.wasm')))
})

/** The module as a page has it that has just been opened: nothing loaded. */
let core: typeof Core
/** What the site answers, one after the other; the last one from then on. */
let site: (() => Promise<Response> | Response)[]
const asked = vi.fn<(address: string, how?: RequestInit) => Promise<Response>>()

const theFile = () => new Response(file, { headers: { 'Content-Type': 'application/wasm' } })
const garbage = () => new Response('no core at all', { headers: { 'Content-Type': 'application/wasm' } })
const noNetwork = () => Promise.reject(new TypeError('Load failed'))
const why = async (loading: Promise<unknown>) => {
  const failure = await loading.then(
    () => undefined,
    (thrown: unknown) => thrown,
  )
  expect(failure).toBeInstanceOf(core.CoreNotLoaded)
  return failure as Core.CoreNotLoaded
}

beforeEach(async () => {
  vi.resetModules()
  core = await import('../core')
  site = [theFile]
  asked.mockReset().mockImplementation(async () => (site.length > 1 ? site.shift()! : site[0]!)())
  vi.stubGlobal('fetch', asked)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the core', () => {
  it('is loaded once, whoever asks for it, and says how far it is', async () => {
    expect(core.coreState.value).toBe('none')
    core.startCore()
    expect(core.coreState.value).toBe('loading')
    const [one, other] = await Promise.all([core.coreThere(), core.coreThere()])
    expect(core.coreState.value).toBe('there')
    expect(one).toBe(other)
    expect(one.ported().length).toBeGreaterThan(50)
    expect(await core.coreThere()).toBe(one)
    expect(asked).toHaveBeenCalledOnce()
  })

  it('that did not come when the app started is asked for again by who needs it, and nobody hears of the first time', async () => {
    const unheard = vi.fn()
    process.on('unhandledRejection', unheard)
    site = [noNetwork, theFile]
    core.startCore()
    await vi.waitFor(() => expect(core.coreState.value).toBe('failed'))
    const loading = core.coreThere()
    expect(core.coreState.value).toBe('loading')
    expect((await loading).ported().length).toBeGreaterThan(50)
    expect(core.coreState.value).toBe('there')
    await new Promise((resolve) => setTimeout(resolve))
    expect(unheard).not.toHaveBeenCalled()
    process.off('unhandledRejection', unheard)
  })
})

describe('a core that does not load says why, and what to try', () => {
  it.each([
    ['nothing answers', noNetwork],
    ['the site is out of order', () => new Response('<h1>Out of order</h1>', { status: 503, headers: { 'Content-Type': 'text/html' } })],
    ['the answer breaks off', () => ({ ok: true, status: 200, headers: new Headers(), arrayBuffer: noNetwork }) as unknown as Response],
  ])('%s: the connection', async (_, answer) => {
    site = [answer]
    const failure = await why(core.coreThere())
    expect(core.coreState.value).toBe('failed')
    expect(failure.why).toBe('unreachable')
    expect(failure.message).toMatch(/Check the connection, then try again\.$/)
    expect(failure.needsNewPage).toBe(false)
  })

  it.each([
    ['a file that went with an update', () => new Response('There is no such file.', { status: 404 })],
    ["a page in the file's place", () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })],
    ['a sign-in in front of the site', () => ({ ok: false, status: 0, type: 'opaqueredirect', headers: new Headers() }) as unknown as Response],
  ])('%s: the page is of an earlier day, and only a new one helps', async (_, answer) => {
    site = [answer]
    const failure = await why(core.coreThere())
    expect(failure.why).toBe('gone')
    expect(failure.needsNewPage).toBe(true)
  })

  it('a browser without WebAssembly: that it cannot, and nothing is loaded for it', async () => {
    vi.stubGlobal('WebAssembly', undefined)
    const failure = await why(core.coreThere())
    expect(failure.why).toBe('unsupported')
    expect(failure.message).toContain('WebAssembly')
    // Switched on for the site, it is there for the next page, not for this one.
    expect(failure.needsNewPage).toBe(true)
    expect(asked).not.toHaveBeenCalled()
  })

  it('a browser that refuses to run a file that is as it should be (a content security policy)', async () => {
    vi.spyOn(WebAssembly, 'instantiate').mockRejectedValue(new WebAssembly.CompileError('violates the policy'))
    expect((await why(core.coreThere())).why).toBe('unsupported')
  })

  it('a file that comes broken from the site too', async () => {
    site = [garbage]
    expect((await why(core.coreThere())).why).toBe('broken')
    expect(asked.mock.calls.map(([, how]) => how?.cache)).toEqual([undefined, 'reload'])
    expect(core.coreState.value).toBe('failed')
  })

  it('a file broken in what the browser kept is fetched anew without a word, and the copy is mended', async () => {
    // Two copies: the one for offline use holds the file, the other does not.
    const mended: unknown[] = []
    const kept = (has: boolean) => ({
      delete: vi.fn(async () => has),
      put: vi.fn(async (address: string, answer: Response) => void mended.push({ address, type: answer.headers.get('Content-Type'), bytes: (await answer.arrayBuffer()).byteLength })),
    })
    const copies = { app: kept(true), icons: kept(false) }
    vi.stubGlobal('caches', { keys: async () => Object.keys(copies), open: async (name: 'app' | 'icons') => copies[name] })
    site = [garbage, noNetwork, theFile]
    // The site may not answer then: what is kept is broken still, and the next try knows.
    expect((await why(core.coreThere())).why).toBe('unreachable')
    expect(asked.mock.lastCall?.[1]?.cache).toBe('reload')
    copies.app.delete.mockResolvedValue(false)
    expect((await core.coreThere()).ported().length).toBeGreaterThan(50)
    expect(asked.mock.lastCall?.[1]?.cache).toBe('reload')
    const address = asked.mock.lastCall![0]
    await vi.waitFor(() => expect(mended).toEqual([{ address, type: 'application/wasm', bytes: file.length }]))
    expect(copies.icons.put).not.toHaveBeenCalled()
  })

  it.each([
    ['has no copies for the page', undefined],
    ['refuses the page its copies', { keys: () => Promise.reject(new DOMException('The operation is insecure.', 'SecurityError')) }],
  ])('a broken file is fetched anew where the browser %s', async (_, caches) => {
    vi.stubGlobal('caches', caches)
    site = [garbage, theFile]
    expect((await core.coreThere()).ported().length).toBeGreaterThan(50)
  })

  it('a second failure of another kind says the other kind', async () => {
    site = [noNetwork, () => new Response('', { status: 404 }), theFile]
    expect((await why(core.coreThere())).why).toBe('unreachable')
    expect((await why(core.coreThere())).why).toBe('gone')
    await core.coreThere()
    expect(core.coreState.value).toBe('there')
  })
})

it('a load the browser cuts off because the page is being left is no failure, and goes on where the page stays', async () => {
  vi.useFakeTimers()
  let cutOff!: (why: Error) => void
  site = [() => new Promise<Response>((_, reject) => (cutOff = reject)), theFile]
  const loading = core.coreThere()
  await vi.advanceTimersByTimeAsync(0)
  window.dispatchEvent(new Event('beforeunload'))
  cutOff(new TypeError('Load failed'))
  await vi.advanceTimersByTimeAsync(4999)
  expect(core.coreState.value).toBe('loading')
  expect(asked).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1)
  vi.useRealTimers()
  expect((await loading).ported().length).toBeGreaterThan(50)
  expect(core.coreState.value).toBe('there')
})

describe("the core's file", () => {
  it('is imported by the one name that a build without the core puts another file under (vite.config.ts)', () => {
    const src = join(process.cwd(), 'src')
    const names = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((path) => /\.(ts|vue)$/.test(path) && !path.includes('__tests__'))
      .flatMap((path) => [...readFileSync(join(src, path), 'utf8').matchAll(/(?:from|import\() ?'([^']*\/coreFile(?:\.\w+)*)'/g)].map((found) => found[1]))
    expect(names.length).toBeGreaterThan(1)
    expect(new Set(names)).toEqual(new Set(['@/lib/coreFile']))
  })

  it('is in a build unless that is told otherwise, which vite.config.ts alone decides: no other way to build the app says it too', () => {
    const root = join(process.cwd(), '../..')
    const workflows = readdirSync(join(root, '.github/workflows')).map((name) => `.github/workflows/${name}`)
    for (const file of ['Dockerfile', 'compose.yaml', 'mise.toml', 'apps/web/e2e/serve', 'apps/web/e2e/serve-browser', ...workflows]) {
      const said = readFileSync(join(root, file), 'utf8').split('\n').filter((line) => !line.trimStart().startsWith('#') && /VITE_(CORE_LOG|CORE_CANVAS|DISPLAY_CANVAS)\S*[=:]/.test(line))
      // GitHub hands on what the repository says, which is nothing: the way back (deploy/changed-parts, wayBack.spec.ts).
      const handsOn = ['.github/workflows/ci.yml', '.github/workflows/helm.yml', '.github/workflows/viewer.yml'].includes(file) ? ['  VITE_DISPLAY_CANVAS: ${{ vars.VITE_DISPLAY_CANVAS }}'] : []
      expect(said, file).toEqual(handsOn)
    }
    // The viewer has no log, whatever is asked for: its script says so to what builds the core.
    const scripts = Object.entries((JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts)
    expect(scripts.filter(([, script]) => /VITE_CORE_LOG\S*=/.test(script)).map(([name]) => name)).toEqual(['build:viewer'])
    // The image compiles both it is to give out, and a build made with one of these named gets it.
    const image = readFileSync(join(root, 'Dockerfile'), 'utf8')
    expect(image).toMatch(/^RUN bin\/build canvas && mv pkg \/pkg$/m)
    for (const name of ['VITE_CORE_LOG', 'VITE_DISPLAY_CANVAS']) expect(image).toMatch(new RegExp(`^ARG ${name}$`, 'm'))
  })
})

describe("the model's reducer", () => {
  // What applies or says a change in TypeScript (packages/model's events.ts and history.ts), and what makes or fills a view.
  const REDUCER = ['applyEvent', 'describeEvent', 'changeWords', 'record', 'replay', 'replayFrom', 'parseHistory', 'changeEntry', 'commentEntry', 'moveEntry', 'restoreEntry', 'solution', 'openView', 'syncView', 'ensureViewInside', 'drillDown']

  // docs/agents/core.md, "What still asks the model's reducer": this list only gets shorter.
  it('is asked by these alone: with the log on the core, a page is to need none of it', () => {
    const src = join(process.cwd(), 'src')
    const asking = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((path) => /\.(ts|vue)$/.test(path) && !path.includes('__tests__'))
      .filter((path) => {
        const imports = [...readFileSync(join(src, path), 'utf8').matchAll(/import \{([^}]*)\} from '@drillgram\/model'/g)].flatMap((found) => found[1]!.split(','))
        return imports.some((name) => REDUCER.includes(name.trim().split(' as ')[0]!))
      })
    // The courses as one: what is in them is theirs.
    const parts = new Set(asking.map((path) => path.replace(/^tutorials\/.*/, 'tutorials')))
    expect([...parts].sort()).toEqual([
      // The key of a view for the courses' checks, where there is no editor.
      'export/viewKey.ts',
      'lib/coreBeside.ts',
      'lib/landscapes.ts',
      'lib/localWorkspace.ts',
      'lib/modelBeside.ts',
      'lib/tried.ts',
      'lib/workspaceLog.ts',
      'session/memoryStore.ts',
      'tutorials',
    ])
  })
})
