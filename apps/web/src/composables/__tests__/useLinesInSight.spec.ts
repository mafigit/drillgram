import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, shallowRef } from 'vue'
import type { EffectScope } from 'vue'
import type { Routes } from 'tidy-layout'
import type { Box } from '../../components/canvas/geometry'
import type { RouteAsk } from '../../lib/lineRouter'
import type { LaidLines } from '../../scene/routes'
import { useLinesInSight } from '../useLinesInSight'
import type { LinesInWork } from '../useLinesInSight'

// While all lines of a large diagram are being laid, for seconds, those in sight are laid ahead.
describe('useLinesInSight', () => {
  let scope: EffectScope
  beforeEach(() => (scope = effectScope()))
  afterEach(() => {
    scope.stop()
    vi.restoreAllMocks()
  })

  const COLUMNS = 400
  /** A row of cards, each joined to the next: line `n` from card `n`. `moved` cards stand 50 px lower. */
  function row(count = COLUMNS, moved: number[] = []): LinesInWork {
    const cards = Array.from({ length: count }, (_, i) => ({ id: `card ${i}`, x: i * 1000, y: moved.includes(i) ? 50 : 0, width: 60, height: 40 }))
    const ids = Array.from({ length: count - 1 }, (_, i) => `line ${i}`)
    return {
      ask: {
        request: { cards, connections: ids.map((_, i) => ({ from: `card ${i}`, to: `card ${i + 1}` })) },
        finish: ({ routes }) => ({ found: new Map(ids.map((id, i) => [id, { route: routes[i]! }])) }),
      },
      ends: new Map(ids.map((id, i) => [id, [cards[i]!, cards[i + 1]!]])),
    }
  }
  /** The engine's answer: each line from its first card's right side to the other's left one; `by`: who laid it. */
  const lay = ({ request }: RouteAsk, by: number): Routes => ({
    routes: request.connections.map(({ from, to }) => {
      const [a, b] = [from, to].map((id) => request.cards.find((card) => card.id === id)!)
      return [{ x: a!.x + 60, y: a!.y + 20 }, { x: a!.x + 70, y: by }, { x: b!.x, y: b!.y + 20 }]
    }),
    labels: request.connections.map(() => null),
  })
  const sees = (from: number, to: number): Box => ({ x: from * 1000, y: -100, width: (to - from) * 1000 + 10, height: 300 })

  function started(first: LinesInWork | undefined, at: Box | undefined, known: LaidLines = new Map()) {
    const [work, sight, laid] = [shallowRef(first), ref(at), shallowRef(known)]
    const asks: { ask: RouteAsk; answer: (by: number) => Promise<void>; fail: () => Promise<void> }[] = []
    const route = (ask: RouteAsk) =>
      new Promise<Routes>((resolve, reject) => {
        const settle = async (how: () => void) => {
          how()
          for (let i = 0; i < 4; i++) await nextTick()
        }
        asks.push({ ask, answer: (by) => settle(() => resolve(lay(ask, by))), fail: () => settle(() => reject(new Error('broken'))) })
      })
    const drawn = scope.run(() => {
      const lines = useLinesInSight({ work: () => work.value, sight: () => sight.value, laid: () => laid.value, route })
      return computed(() => new Map([...lines.value].map(([id, { route }]) => [Number(id.slice(5)), route[1]!.y])))
    })!
    /** The lines asked for, each by its first card. */
    const asked = () => asks.map(({ ask }) => ask.request.connections.map(({ from }) => Number(from.slice(5))))
    return { work, sight, laid, asks, asked, drawn: () => Object.fromEntries(drawn.value) }
  }

  it('draws the lines in sight as soon as they are laid, and all once they are', async () => {
    const { work, laid, asks, asked, drawn } = started(row(), sees(10, 13))
    expect(asked()).toEqual([[10, 11, 12]])
    expect(drawn()).toEqual({})
    await asks[0]!.answer(1)
    expect(drawn()).toEqual({ 10: 1, 11: 1, 12: 1 })
    // All are laid: theirs count, for the lines in sight too.
    const all = work.value!.ask.finish(lay(work.value!.ask, 9)).found
    laid.value = all
    work.value = undefined
    expect(Object.values(drawn())).toEqual(Array(COLUMNS - 1).fill(9))
    await nextTick()
    expect(asked()).toHaveLength(1)
    // And nothing laid ahead comes back with the next work.
    laid.value = new Map()
    work.value = row()
    expect(drawn()).toEqual({})
  })

  it('asks one at a time as the view moves on, for what is in sight then, and no line drawn moves', async () => {
    const { sight, asks, asked, drawn } = started(row(), sees(10, 13))
    for (const at of [11, 14, 12]) {
      sight.value = sees(at, at + 3)
      await nextTick()
    }
    expect(asked()).toHaveLength(1)
    await asks[0]!.answer(1)
    expect(asked().slice(1)).toEqual([[12, 13, 14]])
    await asks[1]!.answer(2)
    expect(drawn()).toEqual({ 10: 1, 11: 1, 12: 1, 13: 2, 14: 2 })
    // Back where every line in sight is drawn: nothing is to be laid.
    sight.value = sees(11, 14)
    await nextTick()
    expect(asked()).toHaveLength(2)
  })

  it('draws ahead only the lines a moved card left without a way, the others as they were', async () => {
    const first = row()
    const all = first.ask.finish(lay(first.ask, 9)).found
    const { work, laid, asks, asked, drawn } = started(first, sees(10, 13), new Map(all))
    // Every line in sight runs as it did.
    expect(asked()).toEqual([])
    work.value = row(COLUMNS, [11])
    laid.value = new Map([...all].filter(([id]) => id !== 'line 10' && id !== 'line 11'))
    await nextTick()
    expect(asked()).toEqual([[10, 11, 12]])
    await asks[0]!.answer(1)
    expect(drawn()).toMatchObject({ 9: 9, 10: 1, 11: 1, 12: 9 })
  })

  it('takes no answer for cards as they stood before', async () => {
    const { work, asks, asked, drawn } = started(row(), sees(10, 13))
    work.value = row(COLUMNS, [11])
    await nextTick()
    await asks[0]!.answer(1)
    expect(drawn()).toEqual({})
    expect(asked()).toHaveLength(2)
    await asks[1]!.answer(2)
    expect(drawn()).toEqual({ 10: 2, 11: 2, 12: 2 })
    // A card moves again: its lines wait for the next answer, the others stay.
    work.value = row(COLUMNS, [11, 13])
    expect(drawn()).toEqual({ 10: 2, 11: 2 })
    await nextTick()
    await asks[2]!.answer(3)
    expect(drawn()).toEqual({ 10: 2, 11: 2, 12: 3 })
  })

  it('asks for none on a small diagram, with all of it in sight, or with nothing in work', async () => {
    const { work, sight, asked } = started(row(200), sees(10, 13))
    work.value = row()
    sight.value = undefined
    await nextTick()
    work.value = undefined
    sight.value = sees(10, 13)
    await nextTick()
    expect(asked()).toEqual([])
  })

  it('leaves the lines to come with all the others where they cannot be laid ahead, and says why once', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { sight, asks, asked, drawn } = started(row(), sees(10, 13))
    await asks[0]!.fail()
    expect(asked()).toHaveLength(1)
    expect(warned).toHaveBeenCalledOnce()
    // The next part is another ask.
    sight.value = sees(20, 23)
    await nextTick()
    await asks[1]!.answer(1)
    expect(drawn()).toEqual({ 20: 1, 21: 1, 22: 1 })
  })
})
