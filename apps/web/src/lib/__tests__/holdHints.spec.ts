import { describe, expect, it } from 'vitest'
import type { Hint } from '@drillgram/model'
import { HINTS_HOLD, holdHints } from '../holdHints'

const hint = (id: string, kind: 'object' | 'connection' = 'object'): Hint => ({
  ruleSet: 'c4',
  rule: 'c4.description',
  severity: 'info',
  element: { kind, id },
  message: `${id} has no description`,
})
const messages = (hints: readonly Hint[]) => hints.map((one) => one.element.id)

describe('holding back the hints of what is being made (J128)', () => {
  it('shows a hint about what was left alone at once', () => {
    const held = holdHints([hint('Shop')], { shown: new Set(), busy: new Set(), touched: new Map() }, 10_000)
    expect(messages(held.hints)).toEqual(['Shop'])
    expect(held.wakeAt).toBeUndefined()
  })

  it('holds a new hint while its form is open, and until the hold has passed since it closed', () => {
    const state = { shown: new Set<string>(), busy: new Set(['connection:c1']), touched: new Map([['object:Shop', 9_000]]) }
    const held = holdHints([hint('Shop'), hint('c1', 'connection')], state, 10_000)
    expect(held.hints).toEqual([])
    expect(held.wakeAt).toBe(9_000 + HINTS_HOLD)
    expect(messages(holdHints([hint('Shop')], { ...state, shown: held.shown }, 9_000 + HINTS_HOLD).hints)).toEqual(['Shop'])
  })

  it('keeps a hint that is shown, whatever is done to its element after', () => {
    const first = holdHints([hint('Shop')], { shown: new Set(), busy: new Set(), touched: new Map() }, 10_000)
    const again = holdHints([hint('Shop')], { shown: first.shown, busy: new Set(['object:Shop']), touched: new Map([['object:Shop', 10_500]]) }, 10_600)
    expect(messages(again.hints)).toEqual(['Shop'])
  })

  it('forgets a hint that went: back again, it is new', () => {
    const first = holdHints([hint('Shop')], { shown: new Set(), busy: new Set(), touched: new Map() }, 10_000)
    const gone = holdHints([], { shown: first.shown, busy: new Set(), touched: new Map() }, 10_100)
    const back = holdHints([hint('Shop')], { shown: gone.shown, busy: new Set(), touched: new Map([['object:Shop', 10_100]]) }, 10_200)
    expect(back.hints).toEqual([])
  })
})
