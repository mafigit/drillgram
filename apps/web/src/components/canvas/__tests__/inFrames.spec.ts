import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { watch } from 'vue'
import { InFrames } from '../inFrames'

let done: string[]
const says = (what: string) => () => void done.push(what)
beforeEach(() => {
  done = []
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
})
afterEach(() => void vi.useRealTimers())
/** What is done in each frame until nothing more is. */
function frames(): string[][] {
  const each: string[][] = []
  while (vi.getTimerCount() > 0) {
    done = []
    vi.advanceTimersToNextFrame()
    each.push(done)
  }
  return each
}

it('does one piece a frame, in their order, and none before the next', () => {
  const work = new InFrames()
  work.start(says('keep'), says('paint'), says('stand'))
  expect([done, work.waits]).toEqual([[], true])
  expect(frames()).toEqual([['keep'], ['paint'], ['stand']])
  expect(work.waits).toBe(false)
})

it('does what is left at once where somebody goes by it, and nothing twice', () => {
  const work = new InFrames()
  work.start(says('keep'), says('paint'), says('stand'))
  vi.advanceTimersToNextFrame()
  work.now()
  expect(done).toEqual(['keep', 'paint', 'stand'])
  expect(frames()).toEqual([])
  work.now()
  expect(done).toHaveLength(3)
})

it('begins anew with other work, by a piece of it too, and stops', () => {
  const work = new InFrames()
  work.start(says('old'))
  work.start(says('new'), () => work.start(says('newer')), says('never'))
  expect(frames()).toEqual([['new'], [], ['newer']])
  work.start(says('never'))
  work.stop()
  expect(frames()).toEqual([])
})

it('goes on after a piece that fails', () => {
  const work = new InFrames()
  work.start(() => {
    throw new Error('broken')
  }, says('next'))
  expect(() => vi.advanceTimersToNextFrame()).toThrow('broken')
  expect(frames()).toEqual([['next']])
})

it('is busy until the last piece is done, not only begun, also where one starts more or fails', () => {
  const work = new InFrames()
  const seen: unknown[] = []
  const says = (what: string) => () => void seen.push([what, work.busy.value])
  const after = () => (vi.advanceTimersToNextFrame(), void seen.push(work.busy.value))
  expect(work.busy.value).toBe(false)
  work.start(says('keep'), says('paint'))
  expect(work.busy.value).toBe(true)
  after()
  after()
  expect(seen.splice(0)).toEqual([['keep', true], true, ['paint', true], false])
  // In one breath from one piece of work to the next: who watches it is told once.
  const told: boolean[] = []
  watch(work.busy, (now) => void told.push(now), { flush: 'sync' })
  work.start(() => work.start(says('more')))
  after()
  after()
  expect([seen.splice(0), told.splice(0)]).toEqual([[true, ['more', true], false], [true, false]])
  work.start(says('keep'), () => work.start(says('newer')))
  work.now()
  expect(work.busy.value).toBe(true)
  after()
  expect([seen.splice(0), told.splice(0)]).toEqual([[['keep', true], ['newer', true], false], [true, false]])
  work.start(() => {
    throw new Error('broken')
  })
  expect(() => vi.advanceTimersToNextFrame()).toThrow('broken')
  expect(work.busy.value).toBe(false)
  work.start(says('never'))
  work.stop()
  expect([work.busy.value, seen]).toEqual([false, []])
})
