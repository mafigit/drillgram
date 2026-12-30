import { describe, expect, it } from 'vitest'
import { LOOKS_EACH, RESTS_FOR, SLEEPS_AFTER, follower, sleeper } from '../barFollow'

// The bar over a selected card: what is to be done for it in a frame.
const card = (x = 0, y = 0, width = 100) => ({ x, y, width, height: 60 })
const frame = (at = card(), more: Partial<Parameters<ReturnType<typeof follower>>[0]> = {}) => ({ at, others: 'bar 200 40', placed: true, held: false, ...more })
/** What it does in so many frames alike. */
const during = (follow: ReturnType<typeof follower>, frames: number, given: ReturnType<typeof frame>) => Array.from({ length: frames }, () => follow(given))

describe('the bar over a card', () => {
  it('is placed at first, and looked after now and then while all rests', () => {
    const follow = follower()
    const told = during(follow, 1 + 3 * LOOKS_EACH, frame())
    expect(told.flatMap((what, at) => (what === 'look' ? [at] : []))).toEqual([0, LOOKS_EACH, 2 * LOOKS_EACH, 3 * LOOKS_EACH])
    expect(new Set(told)).toEqual(new Set(['look', 'wait']))
  })

  it('goes with its card while that moves, and is placed anew once it has come to rest', () => {
    const follow = follower()
    follow(frame())
    for (let step = 1; step <= 40; step++) expect(follow(frame(card(step * 3)))).toBe('shift')
    expect(during(follow, RESTS_FOR, frame(card(120)))).toEqual([...Array.from({ length: RESTS_FOR - 1 }, () => 'wait'), 'look'])
    // A zoom moves it too.
    expect(follow(frame(card(120, 0, 110)))).toBe('shift')
  })

  it('is not placed anew in a hand that rests on its way, but where the hand has moved nothing', () => {
    const follow = follower()
    follow(frame())
    follow(frame(card(9), { held: true }))
    expect(new Set(during(follow, 200, frame(card(9), { held: true })))).toEqual(new Set(['wait']))
    expect(during(follow, RESTS_FOR, frame(card(9)))).toContain('look')
    expect(during(follow, LOOKS_EACH, frame(card(9), { held: true }))).toContain('look')
  })

  it('is placed at once where it has another size, and only once its card rests where it has no place yet', () => {
    const follow = follower()
    follow(frame())
    follow(frame())
    expect(follow(frame(card(), { others: 'bar 90 40' }))).toBe('look')
    expect(follow(frame(card(), { others: 'bar 90 40' }))).toBe('wait')
    // In a hand that has moved nothing too: a frame may come around it while the button is down.
    expect(follow(frame(card(), { others: 'bar 90 40 1', held: true }))).toBe('look')
    expect(follow(frame(card(5), { placed: false }))).toBe('wait')
    expect(follow(frame(card(5), { placed: false }))).toBe('look')
    expect(follow(frame(card(5), { placed: false }))).toBe('look')
  })
  it('gets its first place once no hand is on the canvas: a frame drawn around several cards has a single one for a moment', () => {
    const follow = follower()
    expect(new Set(during(follow, 100, frame(card(), { held: true, placed: false })))).toEqual(new Set(['wait']))
    expect(follow(frame(card(), { placed: false }))).toBe('look')
  })
})

describe('what looks after the bar', () => {
  it('sleeps once nothing has moved for a while, and only at a look that found all as it was', () => {
    const sleeps = sleeper()
    expect(sleeps.after('still', 1000)).toBe(false)
    expect(sleeps.after('still', 1000 + SLEEPS_AFTER - 1)).toBe(false)
    // What came since the last look is not seen yet.
    expect(sleeps.after('looking', 1000 + SLEEPS_AFTER)).toBe(false)
    expect(sleeps.after('still', 1000 + SLEEPS_AFTER + 1)).toBe(true)
  })

  it('stays awake as long again with each thing that moved, and once woken', () => {
    const sleeps = sleeper()
    sleeps.after('still', 0)
    expect(sleeps.after('moved', SLEEPS_AFTER)).toBe(false)
    expect(sleeps.after('still', 2 * SLEEPS_AFTER - 1)).toBe(false)
    expect(sleeps.after('still', 2 * SLEEPS_AFTER)).toBe(true)
    sleeps.wake()
    expect(sleeps.after('still', 9 * SLEEPS_AFTER)).toBe(false)
    expect(sleeps.after('still', 10 * SLEEPS_AFTER)).toBe(true)
  })
})
