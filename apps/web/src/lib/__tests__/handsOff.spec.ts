import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STILL, handsOff } from '../handsOff'

// When nobody is at it (lib/handsOff.ts): work that would be felt under a hand waits for that.

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }))
afterEach(() => vi.useRealTimers())

const hands = handsOff()
const does = (type: string, init: PointerEventInit = {}) => window.dispatchEvent(type.startsWith('pointer') ? new PointerEvent(type, init) : new Event(type))
/** Whether it is over by now, asked at any time after. */
function waited() {
  const state = { over: false }
  void hands().then(() => (state.over = true))
  return state
}
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('hands off', () => {
  it('is at once where nothing was touched for a while', async () => {
    await after(STILL)
    const wait = waited()
    await after(0)
    expect(wait.over).toBe(true)
  })

  it.each(['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchmove'])('is a while after the last %s, counted anew with each', async (type) => {
    await after(STILL)
    does(type)
    const wait = waited()
    await after(STILL - 1)
    does(type)
    await after(STILL - 1)
    expect(wait.over).toBe(false)
    await after(1)
    expect(wait.over).toBe(true)
  })

  it('is not while a pointer is held, however still, but once it is let go or taken away', async () => {
    for (const end of ['pointerup', 'pointercancel']) {
      does('pointermove', { buttons: 1 })
      const wait = waited()
      await after(60_000)
      expect(wait.over).toBe(false)
      does(end, { buttons: 0 })
      await after(STILL)
      expect(wait.over).toBe(true)
    }
  })

  // Let go where no page hears of it: the next move of the pointer tells.
  it('is again after a pointer that was let go unheard', async () => {
    does('pointerdown', { buttons: 1 })
    const wait = waited()
    await after(1000)
    does('pointermove', { buttons: 0 })
    await after(STILL)
    expect(wait.over).toBe(true)
  })
})
