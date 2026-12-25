import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOT_LOADED, PartNotLoaded, UPDATED_SINCE, part, throughWorker, workerFailure } from '../partArriving'

// A part of the app that comes when it is needed (J195).

const page = (script: string) => `<!doctype html><script type="module" crossorigin src="${script}"></script>`
const onItsWay = () => (globalThis as { drillgramPart?: Promise<boolean> }).drillgramPart

beforeEach(() => {
  document.head.innerHTML = '<script type="text/plain"></script>'
  const own = document.createElement('meta')
  document.head.append(own)
  // A script element with an address would be fetched by the document: found by the same question all the same.
  vi.spyOn(document, 'querySelector').mockReturnValue({ getAttribute: () => '/assets/index-mine.js' } as unknown as Element)
  vi.stubGlobal('fetch', vi.fn(async () => new Response(page('/assets/index-mine.js'))))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a part', () => {
  it('is loaded once, whoever asks', async () => {
    const load = vi.fn(async () => ({ name: 'formats' }))
    const formats = part(load)
    expect(load).not.toHaveBeenCalled()
    const [one, two] = await Promise.all([formats(), formats()])
    expect(one).toBe(two)
    await formats()
    expect(load).toHaveBeenCalledOnce()
  })

  it('that does not come says so in words, and is loaded again when asked again', async () => {
    const load = vi.fn(async () => 'here').mockRejectedValueOnce(new TypeError('Importing a module script failed.'))
    const formats = part(load)
    const failure = await formats().catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(PartNotLoaded)
    expect(failure).toMatchObject({ message: NOT_LOADED, needsNewPage: false })
    expect(await formats()).toBe('here')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('that went with an update says that the page has to be loaded anew', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(page('/assets/index-newer.js')))
    await expect(part(() => Promise.reject(new Error('404')))()).rejects.toMatchObject({ message: UPDATED_SINCE, needsNewPage: true })
  })

  it.each([
    ['the site cannot be reached', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the site answers with an error', async () => new Response('no', { status: 502 })],
  ])('is not said to be gone where %s', async (_, answer) => {
    vi.mocked(fetch).mockImplementation(answer)
    await expect(part(() => Promise.reject(new Error('no line')))()).rejects.toMatchObject({ message: NOT_LOADED, needsNewPage: false })
  })

  it('tells the script of index.html while it is on its way, and whether it came', async () => {
    let come = () => {}
    const slow = part(() => new Promise<void>((resolve) => (come = resolve)))
    const never = part(() => Promise.reject(new Error('gone')))
    expect(onItsWay()).toBeUndefined()
    const coming = slow()
    const told = onItsWay()!
    come()
    await coming
    expect(await told).toBe(true)
    expect(onItsWay()).toBeUndefined()

    const both = [slow().catch(() => {}), never().catch(() => {})]
    const said = onItsWay()!
    come()
    await Promise.all(both)
    expect(await said).toBe(false)
    expect(onItsWay()).toBeUndefined()
  })
})

describe('a worker', () => {
  const workers: (EventTarget & { terminate: () => void })[] = []
  const make = () => {
    const worker = Object.assign(new EventTarget(), { terminate: vi.fn() })
    workers.push(worker)
    return worker as unknown as Worker
  }

  it('is made when it is first asked, and anew after one that failed: that one answers nothing more', () => {
    const asked = throughWorker(make, (worker) => ({ worker }))
    expect(workers).toHaveLength(0)
    const first = asked()
    expect(asked()).toBe(first)
    workers[0]!.dispatchEvent(new Event('error'))
    expect(workers[0]!.terminate).toHaveBeenCalledOnce()
    expect(asked()).not.toBe(first)
    expect(workers).toHaveLength(2)
  })

  it('whose file did not come is a part that did not come; one that threw says what it could not do', () => {
    expect(workerFailure(new Event('error'), 'Drillgram could not read the drawing.')).toBeInstanceOf(PartNotLoaded)
    const threw = workerFailure(new ErrorEvent('error', { message: 'x is undefined' }), 'Drillgram could not read the drawing.')
    expect(threw).not.toBeInstanceOf(PartNotLoaded)
    expect(threw.message).toBe('Drillgram could not read the drawing.')
  })
})
