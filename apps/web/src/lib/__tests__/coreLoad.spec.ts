import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadCoreBeside } from '../coreLoad'

// The core in Rust beside the model (#111), as the journeys' and development's builds load it.

let refuse: (why: Error) => void

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', () => new Promise((_, reject) => (refuse = reject)))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('says that the core did not load', async () => {
  const loaded = loadCoreBeside()
  const why = new TypeError('Load failed')
  refuse(why)
  await loaded
  expect(console.error).toHaveBeenCalledExactlyOnceWith('The core did not load:', why)
})

it('says nothing of a load the browser cut off because the page is being left, and loads again on a page that stays', async () => {
  void loadCoreBeside()
  window.dispatchEvent(new Event('beforeunload'))
  refuse(new TypeError('Load failed'))
  await vi.advanceTimersByTimeAsync(0)
  expect(console.error).not.toHaveBeenCalled()

  // Still here: the core is loaded again, and one that does not load then is told of.
  const cutOff = refuse
  await vi.advanceTimersByTimeAsync(5000)
  expect(refuse).not.toBe(cutOff)
  refuse(new TypeError('Load failed'))
  await vi.advanceTimersByTimeAsync(0)
  expect(console.error).toHaveBeenCalledOnce()
})
