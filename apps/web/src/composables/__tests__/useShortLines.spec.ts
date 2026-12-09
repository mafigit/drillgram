import { beforeEach, describe, expect, it } from 'vitest'
import { useShortLines } from '../useShortLines'

describe('useShortLines', () => {
  beforeEach(() => window.localStorage.clear())

  it('is off in a browser that never ticked it', () => {
    expect(useShortLines().value).toBe(false)
  })

  it('is kept in the browser, for every workspace', () => {
    useShortLines().value = true
    expect(useShortLines().value).toBe(true)
    useShortLines().value = false
    expect(useShortLines().value).toBe(false)
  })
})
