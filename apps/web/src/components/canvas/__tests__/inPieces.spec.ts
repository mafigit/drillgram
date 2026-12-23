import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { effectScope, nextTick, shallowRef } from 'vue'
import type { EffectScope } from 'vue'
import { PIECE, useInPieces } from '../inPieces'

type Card = { id: string; at: number; selected?: boolean }
const cards = (many: number, at: number): Card[] => Array.from({ length: many }, (_, i) => ({ id: `c${i}`, at }))

describe('a list given to the canvas in pieces', () => {
  let scope: EffectScope
  let frames: Map<number, () => void>
  beforeEach(() => {
    scope = effectScope()
    frames = new Map()
    let last = 0
    vi.stubGlobal('requestAnimationFrame', (draw: () => void) => (frames.set(++last, draw), last))
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  })
  afterEach(() => {
    scope.stop()
    vi.unstubAllGlobals()
  })
  /** The next frame of the browser. */
  const frame = () => {
    const now = [...frames.values()]
    frames.clear()
    for (const draw of now) draw()
  }
  const given = (first: Card[], inSight: (card: Card, was: Card) => boolean = () => false) => {
    const list = shallowRef(first)
    const pieces = scope.run(() => useInPieces(() => list.value, inSight))!
    /** The cards drawn as they are now. */
    const done = () => pieces.drawn.value.filter((card) => list.value.includes(card)).map(({ id }) => id)
    return { list, ...pieces, done }
  }

  it('gives what little changed at once, and the very list', async () => {
    const { list, drawn } = given(cards(200, 0))
    list.value = list.value.map((card, i) => (i < PIECE ? { ...card, at: 1 } : card))
    await nextTick()
    expect(drawn.value).toBe(list.value)
    expect(frames.size).toBe(0)
  })

  it('gives much that changed a piece with each frame, and then the very list', async () => {
    const { list, drawn, done } = given(cards(100, 0))
    list.value = cards(100, 1)
    await nextTick()
    expect(done()).toHaveLength(0)
    for (const many of [30, 60, 90, 100]) {
      frame()
      expect(done()).toHaveLength(many)
      expect(drawn.value.map(({ id }) => id)).toEqual(list.value.map(({ id }) => id))
    }
    expect(drawn.value).toBe(list.value)
    expect(frames.size).toBe(0)
  })

  it('gives what is in sight first', async () => {
    const { list, done } = given(cards(100, 0), ({ id }) => Number(id.slice(1)) >= 70)
    list.value = cards(100, 1)
    await nextTick()
    frame()
    expect(done()).toEqual(Array.from({ length: 30 }, (_, i) => `c${70 + i}`))
  })

  it('gives what is new or gone, and a small change beside, without the wait of the rest', async () => {
    const { list, drawn, waiting } = given(cards(100, 0))
    list.value = cards(100, 1)
    await nextTick()
    frame()
    // While 70 wait: one comes, one goes, one that was drawn is selected.
    list.value = [{ id: 'new', at: 1 }, ...list.value.filter(({ id }) => id !== 'c99').map((card) => (card.id === 'c0' ? { ...card, selected: true } : card))]
    await nextTick()
    expect(drawn.value.map(({ id }) => id)).toEqual(list.value.map(({ id }) => id))
    expect(drawn.value[0]).toBe(list.value[0])
    expect(drawn.value[1]).toBe(list.value[1])
    expect(waiting().size).toBe(69)
  })

  it('has nothing wait that the canvas said itself, however much', async () => {
    const { list, drawn, said } = given(cards(100, 0))
    const now = cards(100, 1)
    said(now, [])
    list.value = now
    await nextTick()
    expect(drawn.value).toBe(now)
  })

  it('gives no other list where nothing in it is another: the canvas would say it again, without end', async () => {
    const { list, drawn } = given(cards(100, 0))
    list.value = cards(100, 1)
    await nextTick()
    const before = drawn.value
    list.value = [...list.value]
    await nextTick()
    expect(drawn.value).toBe(before)
  })

  it('stops with the canvas', async () => {
    const { list } = given(cards(100, 0))
    list.value = cards(100, 1)
    await nextTick()
    expect(frames.size).toBe(1)
    scope.stop()
    expect(frames.size).toBe(0)
  })

  it('ends with the list as it is, whatever changes on the way', async () => {
    const change = fc.record({ from: fc.nat(150), many: fc.nat(150), gone: fc.nat(20), frames: fc.nat(3) })
    await fc.assert(
      fc.asyncProperty(fc.array(change, { maxLength: 6 }), async (changes) => {
        const { list, drawn } = given(cards(150, 0))
        for (const [turn, { from, many, gone, frames: some }] of changes.entries()) {
          list.value = list.value.slice(gone).map((card, i) => (i >= from && i < from + many ? { ...card, at: turn + 1 } : card))
          await nextTick()
          expect(drawn.value.map(({ id }) => id)).toEqual(list.value.map(({ id }) => id))
          for (let i = 0; i < some; i++) frame()
        }
        for (let i = 0; frames.size > 0; i++) {
          expect(i).toBeLessThan(10)
          frame()
        }
        expect(drawn.value.every((card, i) => card === list.value[i])).toBe(true)
      }),
    )
  })
})
