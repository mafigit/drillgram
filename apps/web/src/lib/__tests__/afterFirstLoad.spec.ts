import { describe, expect, it, vi } from 'vitest'
import { afterDrawn, afterFirstLoad } from '../afterFirstLoad'

/** A window as far as the wait asks it: how far the page is, its load event, a quiet moment. */
function page(readyState: DocumentReadyState, idle: boolean) {
  const listeners: (() => void)[] = []
  const quiet: (() => void)[] = []
  const frames: (() => void)[] = []
  const win = {
    document: { readyState },
    addEventListener: vi.fn((type: string, listener: () => void) => type === 'load' && listeners.push(listener)),
    requestAnimationFrame: vi.fn((callback: () => void) => frames.push(callback)),
    setTimeout: vi.fn((callback: () => void) => quiet.push(callback)),
    ...(idle && { requestIdleCallback: vi.fn((callback: () => void) => quiet.push(callback)) }),
  }
  return {
    win: win as unknown as Window,
    load: () => listeners.splice(0).forEach((listener) => listener()),
    frame: () => frames.splice(0).forEach((callback) => callback()),
    quiet: () => quiet.splice(0).forEach((callback) => callback()),
    raw: win,
  }
}

const settled = async (promise: Promise<void>) => {
  let done = false
  void promise.then(() => (done = true))
  await new Promise((resolve) => setTimeout(resolve, 0))
  return done
}

describe('afterFirstLoad', () => {
  it('waits for the page to load, then for a quiet moment', async () => {
    const { win, load, quiet, raw } = page('loading', true)
    const waiting = afterFirstLoad(win)
    expect(await settled(waiting)).toBe(false)
    load()
    expect(await settled(waiting)).toBe(false)
    expect(raw.requestIdleCallback).toHaveBeenCalledOnce()
    quiet()
    expect(await settled(waiting)).toBe(true)
  })

  it('waits for a quiet moment alone when the page has loaded already', async () => {
    const { win, quiet, raw } = page('complete', true)
    const waiting = afterFirstLoad(win)
    expect(await settled(waiting)).toBe(false)
    expect(raw.addEventListener).not.toHaveBeenCalled()
    quiet()
    expect(await settled(waiting)).toBe(true)
  })

  it('takes a second for the quiet moment where the browser does not say it (Safari)', async () => {
    const { win, load, quiet, raw } = page('interactive', false)
    const waiting = afterFirstLoad(win)
    load()
    expect(await settled(waiting)).toBe(false)
    expect(raw.setTimeout).toHaveBeenCalledWith(expect.any(Function), 1000)
    quiet()
    expect(await settled(waiting)).toBe(true)
  })
})

describe('afterDrawn', () => {
  it('waits until what was put in the page is painted, one frame and then the next, before it waits for a quiet moment', async () => {
    const { win, frame, quiet, raw } = page('complete', true)
    const waiting = afterDrawn(win)
    expect(await settled(waiting)).toBe(false)
    frame()
    expect(await settled(waiting)).toBe(false)
    expect(raw.requestIdleCallback).not.toHaveBeenCalled()
    frame()
    expect(await settled(waiting)).toBe(false)
    expect(raw.requestIdleCallback).toHaveBeenCalledOnce()
    quiet()
    expect(await settled(waiting)).toBe(true)
  })
})
