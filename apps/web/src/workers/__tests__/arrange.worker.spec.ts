import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The worker that arranges, on the page's copy of the engine's file.
describe('the worker that arranges', () => {
  const loadLayoutEngine = vi.fn()
  const said: unknown[] = []
  let tell: (data: unknown) => Promise<void>

  beforeEach(async () => {
    vi.resetModules()
    loadLayoutEngine.mockReset()
    said.length = 0
    vi.doMock('tidy-layout', () => ({ loadLayoutEngine }))
    vi.stubGlobal('postMessage', (data: unknown) => void said.push(data))
    vi.stubGlobal('addEventListener', (_: string, listener: (event: { data: unknown }) => Promise<void>) => (tell = (data) => listener({ data })))
    await import('../arrange.worker')
  })
  afterEach(() => {
    vi.doUnmock('tidy-layout')
    vi.unstubAllGlobals()
  })
  const file = new ArrayBuffer(8)
  const request = { cards: [], connections: [] }

  it('starts the engine once, from the file it is given', async () => {
    loadLayoutEngine.mockResolvedValue({ arrange: () => ({ cards: [], seed: 1 }) })
    await tell({ engine: file })
    await tell({ id: 1, request })
    await tell({ id: 2, request })
    expect(loadLayoutEngine.mock.calls).toEqual([[file]])
    expect(said).toEqual([1, 2].map((id) => ({ id, answer: { cards: [], seed: 1 } })))
  })

  it('makes one drawing, or picks from all, where it is asked for that', async () => {
    const draw = vi.fn(() => 'a drawing')
    const pick = vi.fn(() => ({ cards: [], seed: 2 }))
    loadLayoutEngine.mockResolvedValue({ draw, pick })
    await tell({ engine: file })
    await tell({ id: 1, request, which: 0 })
    await tell({ id: 2, request, drawings: ['a drawing', 'another'] })
    expect(said).toEqual([{ id: 1, answer: 'a drawing' }, { id: 2, answer: { cards: [], seed: 2 } }])
    expect([draw.mock.calls, pick.mock.calls]).toEqual([[[request, 0]], [[request, ['a drawing', 'another']]]])
  })

  it('tries again with the next request where the engine did not start', async () => {
    loadLayoutEngine.mockRejectedValueOnce(new Error('no memory')).mockRejectedValueOnce(new Error('no memory')).mockResolvedValue({ arrange: () => ({ cards: [], seed: 1 }) })
    await tell({ engine: file })
    await tell({ id: 1, request })
    await tell({ id: 2, request })
    expect(said).toEqual([{ id: 1, error: 'no memory' }, { id: 2, answer: { cards: [], seed: 1 } }])
  })

  it('says so where it is given none', async () => {
    await tell({ engine: undefined })
    await tell({ id: 1, request })
    expect(said).toEqual([{ id: 1, error: 'The worker that arranges was given no engine' }])
  })
})
