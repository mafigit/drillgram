import { readFileSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import { ref, shallowRef } from 'vue'
import type * as CoreCanvas from '../coreCanvas'
import type { OnCanvas } from '../onCanvas'

// The core's canvas build as the app loads it (lib/coreCanvas.ts): after the diagram is drawn, for
// whoever takes it then, and never in anybody's way.

let file: Uint8Array<ArrayBuffer>
beforeAll(async () => {
  file = new Uint8Array(await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_canvas.wasm')))
})

let canvas: typeof CoreCanvas
let site: () => Promise<Response> | Response
const asked = vi.fn<(address: string, how?: RequestInit) => Promise<Response>>()
/** What waits for the browser: a frame, a quiet moment. */
let frames: FrameRequestCallback[]
let quiet: (() => void)[]
const online = vi.spyOn(navigator, 'onLine', 'get')
const theFile = () => new Response(file, { headers: { 'Content-Type': 'application/wasm' } })
/** All that is ready to go on does. */
const goesOn = () => new Promise((resolve) => setTimeout(resolve))

beforeEach(async () => {
  vi.resetModules()
  canvas = await import('../coreCanvas')
  site = theFile
  frames = []
  quiet = []
  online.mockReturnValue(true)
  asked.mockReset().mockImplementation(async () => site())
  vi.stubGlobal('fetch', asked)
  vi.stubGlobal('requestAnimationFrame', (then: FrameRequestCallback) => frames.push(then))
  vi.stubGlobal('requestIdleCallback', (then: () => void) => quiet.push(then))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

/** The browser paints a frame, then has a quiet moment. */
async function paints() {
  for (const frame of frames.splice(0)) frame(0)
  await goesOn()
}
async function drawn() {
  await paints()
  await paints()
  for (const then of quiet.splice(0)) then()
  await goesOn()
}

describe("the core's canvas build", () => {
  it('is asked for once what the page shows is painted and the browser has nothing else to do', async () => {
    const started = canvas.startCanvas()
    await goesOn()
    expect(canvas.canvasState.value).toBe('none')
    await paints()
    await paints()
    expect(asked).not.toHaveBeenCalled()
    await drawn()
    await started
    expect(asked).toHaveBeenCalledOnce()
    // Whatever else the page still fetches goes first.
    expect(asked.mock.lastCall![1]).toMatchObject({ priority: 'low' })
    expect(canvas.canvasState.value).toBe('there')
  })

  it('is loaded once, however many diagrams are opened, and draws', async () => {
    const started = [canvas.startCanvas(), canvas.startCanvas()]
    await goesOn()
    await drawn()
    await Promise.all(started)
    const again = canvas.startCanvas()
    await drawn()
    await again
    expect(asked).toHaveBeenCalledOnce()
    const core = await canvas.canvasThere()
    const workspace = { model: { objects: [{ id: 'shop', kind: 'softwareSystem', name: 'Shop' }], connections: [] }, views: [{ id: ROOT_VIEW_ID, positions: { shop: { x: 0, y: 0 } }, connections: [] }] }
    expect(core.pictures.keep({ workspace, view: ROOT_VIEW_ID, measure: 'core' }, () => [])).toMatchObject({ put: [{ id: 'card:shop' }] })
  })

  it('that does not come is nobody\'s trouble, and is asked for again with the next diagram', async () => {
    const unheard = vi.fn()
    process.on('unhandledRejection', unheard)
    site = () => Promise.reject(new TypeError('Load failed'))
    const started = canvas.startCanvas()
    await goesOn()
    await drawn()
    await started
    expect(canvas.canvasState.value).toBe('failed')
    site = theFile
    const again = canvas.startCanvas()
    await goesOn()
    await drawn()
    await again
    expect(canvas.canvasState.value).toBe('there')
    expect(unheard).not.toHaveBeenCalled()
    process.off('unhandledRejection', unheard)
  })

  // It is not in the offline copy: asked for without a network it would only be an error on the console.
  it('waits for a network where there is none', async () => {
    online.mockReturnValue(false)
    const started = canvas.startCanvas()
    await goesOn()
    await drawn()
    expect(asked).not.toHaveBeenCalled()
    online.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    await started
    expect(asked).toHaveBeenCalledOnce()
    expect(canvas.canvasState.value).toBe('there')
  })

  /** The log of the open workspace, as the store has it (lib/onCanvas.ts). */
  const aLog = (drawn = Promise.resolve()) => ({ place: shallowRef(), gone: ref(false), drawn, isDrawn: vi.fn(), moveTo: vi.fn<OnCanvas['moveTo']>(async () => {}), stay: vi.fn() })

  it('takes over the log of the workspace once it is there, in the quiet moments of the browser', async () => {
    const log = aLog()
    const started = canvas.startCanvas(log)
    await goesOn()
    expect(log.moveTo).not.toHaveBeenCalled()
    await drawn()
    await started
    expect(log.moveTo).toHaveBeenCalledOnce()
    const [core, pace] = log.moveTo.mock.lastCall!
    expect(core).toBe(await canvas.canvasThere())
    // Longer than that would be felt: a frame is 16 ms.
    expect(pace.most).toBeLessThanOrEqual(10)
    let went = false
    void pace.pause().then(() => (went = true))
    await goesOn()
    expect(went).toBe(false)
    for (const then of quiet.splice(0)) then()
    await goesOn()
    expect(went).toBe(true)

    // With a card in the hand the browser has such moments too, and a long stretch would be felt there.
    went = false
    window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1 }))
    void pace.pause().then(() => (went = true))
    for (let moment = 0; moment < 3; moment++) {
      for (const then of quiet.splice(0)) then()
      await goesOn()
    }
    expect(went).toBe(false)
    window.dispatchEvent(new PointerEvent('pointerup', { buttons: 0 }))
    await vi.waitUntil(() => quiet.length > 0)
    for (const then of quiet.splice(0)) then()
    await goesOn()
    expect(went).toBe(true)

    // Safari has no such moment to tell of.
    vi.stubGlobal('requestIdleCallback', undefined)
    Reflect.deleteProperty(globalThis, 'requestIdleCallback')
    await pace.pause()
    expect(log.stay).not.toHaveBeenCalled()
  })

  // Its part of the app comes after the editor, and its picture waits for the fonts of the page.
  it('waits for the canvas that paints until its picture is there', async () => {
    vi.stubEnv('VITE_DISPLAY_CANVAS', '1')
    let isDrawn = () => {}
    const started = canvas.startCanvas(aLog(new Promise((resolve) => (isDrawn = resolve))))
    await goesOn()
    await drawn()
    expect(asked).not.toHaveBeenCalled()
    isDrawn()
    await goesOn()
    expect(asked).not.toHaveBeenCalled()
    await drawn()
    await started
    expect(asked).toHaveBeenCalledOnce()
  })

  // Taken up before the core was there, and held still since: nothing says so any more by then.
  it('knows of a card that was in the hand before it came', async () => {
    const log = aLog()
    const started = canvas.startCanvas(log)
    window.dispatchEvent(new PointerEvent('pointerdown', { buttons: 1 }))
    await goesOn()
    await drawn()
    await started
    let went = false
    void log.moveTo.mock.lastCall![1].pause().then(() => (went = true))
    for (let moment = 0; moment < 3; moment++) {
      for (const then of quiet.splice(0)) then()
      await goesOn()
    }
    expect(went).toBe(false)
    window.dispatchEvent(new PointerEvent('pointerup', { buttons: 0 }))
    await vi.waitUntil(() => quiet.length > 0)
    for (const then of quiet.splice(0)) then()
    await goesOn()
    expect(went).toBe(true)
  })

  it('leaves the log where it is where it does not come, and nothing is kept for it any more', async () => {
    site = () => Promise.reject(new TypeError('Load failed'))
    const log = aLog()
    const started = canvas.startCanvas(log)
    await goesOn()
    await drawn()
    await started
    expect(log.stay).toHaveBeenCalledOnce()
    expect(log.moveTo).not.toHaveBeenCalled()
  })

  it('that broke is not given to the next diagram: that gets a new one', async () => {
    const { instantiate } = WebAssembly
    let breaks = false
    const started = vi.spyOn(WebAssembly, 'instantiate').mockImplementation((async (module: WebAssembly.Module) => {
      const { exports } = await instantiate(module)
      const kept = exports.log_kept as (...given: number[]) => bigint
      return {
        exports: {
          ...exports,
          log_kept: (...given: number[]) => {
            if (breaks) throw new WebAssembly.RuntimeError('unreachable')
            return kept(...given)
          },
        },
      }
    }) as never)
    const core = await canvas.canvasThere()
    expect(core.logs.kept()).toBe(0)
    breaks = true
    expect(() => core.logs.kept()).toThrow('unreachable')
    breaks = false
    expect(canvas.canvasState.value).toBe('none')
    const next = await canvas.canvasThere()
    expect(next).not.toBe(core)
    expect(next.logs.kept()).toBe(0)
    started.mockRestore()
  })
})

describe('its file', () => {
  const src = join(process.cwd(), 'src')
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((path) => /\.(ts|vue)$/.test(path) && !path.includes('__tests__'))
  const importers = (of: RegExp) => files.filter((path) => of.test(readFileSync(join(src, path), 'utf8')))

  it('is imported by the one name that a build without it puts another file under (vite.config.ts)', () => {
    expect(importers(/\/canvasFile(\.\w+)*'/)).toEqual(['lib/coreCanvas.ts'])
    expect(importers(/from '@\/lib\/canvasFile'/)).toEqual(['lib/coreCanvas.ts'])
  })

  // From `@drillgram/core` its JavaScript would be with that of the small build, which the page loads first.
  it('brings its own JavaScript, not with what a page loads first', () => {
    expect(readFileSync(join(src, 'lib/canvasFile.ts'), 'utf8')).toContain("export { loadCanvasCore } from '@drillgram/core/canvas'")
    const crossing = readFileSync(join(process.cwd(), '../../packages/core/js/crossing.ts'), 'utf8')
    expect([...crossing.matchAll(/^import (type )?/gm)].every(([, type]) => type)).toBe(true)
  })

  // Asked for behind the flag right where it is imported, a build without it holds nothing of it.
  it('comes with a part of the app that a build without the flag leaves out', () => {
    expect(importers(/\/coreCanvas'/)).toEqual(['pages/OpenWorkspace.vue'])
    expect(readFileSync(join(src, 'pages/OpenWorkspace.vue'), 'utf8')).toMatch(/if \(import\.meta\.env\.VITE_CORE_CANVAS === '1'\).*import\('@\/lib\/coreCanvas'\)/)
  })
})
