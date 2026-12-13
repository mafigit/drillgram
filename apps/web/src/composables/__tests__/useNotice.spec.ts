import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOTICE_STAYS, dismissNotice, showNotice, useNotice } from '../useNotice'

// The note that says what a press on Home did (J165): one at a time, gone by itself, or when what
// it was about is settled.

describe('showNotice', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    dismissNotice()
    vi.useRealTimers()
  })

  it('shows one note at a time, gone by itself after a while', () => {
    showNotice('Copied as "A (copy)".')
    showNotice('Copied as "B (copy)".')
    expect(useNotice().notice.value?.text).toBe('Copied as "B (copy)".')
    vi.advanceTimersByTime(NOTICE_STAYS)
    expect(useNotice().notice.value).toBeUndefined()
  })

  it('stays until what it is about settles, and a later note is not taken away with it', async () => {
    let settle!: () => void
    showNotice('Deleted "A".', { label: 'Undo', run: () => {} }, new Promise<void>((resolve) => (settle = resolve)))
    vi.advanceTimersByTime(NOTICE_STAYS * 2)
    expect(useNotice().notice.value?.text).toBe('Deleted "A".')
    const later = showNotice('Copied as "B (copy)".')
    settle()
    await Promise.resolve()
    await Promise.resolve()
    expect(useNotice().notice.value?.id).toBe(later)
  })
})
