import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'vue'
import type { Piece } from '../../../scene/picture'
import { AS_IT_OPENS, IN_ONE_GO, Standing } from '../standing'

// What stands over the painting of a large diagram comes in pieces, what is nearest to the reader first.
const piece = (id: string, x = 0, of: Piece['of'] = 'card') => ({ id, of, box: { x, y: 0, width: 10, height: 10 }, items: [] }) as Piece
const cards = (count: number, name = 'c', step = 100) => Array.from({ length: count }, (_, at) => piece(`${name}${at}`, at * step))
const ids = (pieces: readonly Piece[]) => pieces.map(({ id }) => id)

describe('what stands over the painting', () => {
  let frames: (() => void)[] = []
  const frame = () => frames.splice(0).forEach((step) => step())
  let standing: Standing
  let focused: string | undefined
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (step: () => void) => frames.push(step))
    vi.stubGlobal('cancelAnimationFrame', (at: number) => (frames[at - 1] = () => undefined))
    frames = []
    focused = undefined
    standing = new Standing(() => ({ x: 0, y: 0 }), () => focused)
    // The canvas was opened with a small diagram.
    standing.show(cards(1, 'opened'))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('stands at once where little is new, in the order of the picture', () => {
    const some = cards(IN_ONE_GO)
    standing.show(some)
    expect(standing.now.value).toBe(some)
    const more = [piece('first'), ...some]
    standing.show(more)
    expect(standing.now.value).toBe(more)
    expect(frames).toEqual([])
  })

  it('comes in pieces where much is new: the nearest first, each in its place, until all are there', () => {
    const many = cards(3 * IN_ONE_GO + 5).reverse()
    standing.show(many)
    const seen = [ids(standing.now.value)]
    for (let turn = 0; turn < 3; turn++) {
      frame()
      seen.push(ids(standing.now.value))
    }
    expect(seen.map((some) => some.length)).toEqual([1, 2, 3, 3].map((times, at) => (at === 3 ? many.length : times * IN_ONE_GO)))
    for (const some of seen) expect(some).toEqual(ids(many).filter((id) => some.includes(id)))
    expect(new Set(seen[0])).toEqual(new Set(ids(cards(IN_ONE_GO))))
    expect(standing.now.value).toBe(many)
    expect(frames).toEqual([])
  })

  it('comes in larger pieces as the canvas is opened, when no hand is at it yet, and in small ones from then on', () => {
    const opened = new Standing(() => ({ x: 0, y: 0 }))
    // Nothing is there while the fonts are on their way: that is no opening yet.
    opened.show([])
    const many = cards(2 * AS_IT_OPENS + 5)
    opened.show(many)
    const seen = [opened.now.value.length]
    // What is given anew meanwhile is the same opening.
    opened.show(many.map((one) => ({ ...one })))
    while (frames.length > 0) {
      frame()
      seen.push(opened.now.value.length)
    }
    expect(seen).toEqual([AS_IT_OPENS, 2 * AS_IT_OPENS, many.length])
    opened.leave([])
    opened.show(cards(3 * IN_ONE_GO, 'other'))
    expect(opened.now.value).toHaveLength(IN_ONE_GO)
  })

  it('says that it is busy while some come with the frames to come, until the last stands, and nothing of what stands at once', () => {
    const said: [boolean, number][] = []
    watch(standing.busy, (busy) => said.push([busy, standing.now.value.length]), { flush: 'sync' })
    standing.show(cards(IN_ONE_GO))
    standing.show(cards(3 * IN_ONE_GO))
    while (frames.length > 0) frame()
    expect(said).toEqual([[true, IN_ONE_GO], [false, 3 * IN_ONE_GO]])
    // To a small view from a large one: gone and there in the same go.
    standing.leave([])
    standing.show(cards(3, 'other'))
    expect([said.length, ids(standing.now.value).length]).toEqual([2, 3])
  })

  it('has what is no card and no line at once, and what stood already in its new state', () => {
    const many = [piece('frame', 99999, 'frame'), piece('group', 99999, 'group'), ...cards(2 * IN_ONE_GO)]
    standing.show(many)
    expect(ids(standing.now.value).slice(0, 2)).toEqual(['frame', 'group'])
    const others = many.map((one) => ({ ...one }))
    standing.show(others)
    // What waited goes on waiting, and none of what stood is gone or as it was.
    expect(standing.now.value.length).toBe(2 + IN_ONE_GO)
    expect(standing.now.value.every((one) => others.includes(one))).toBe(true)
    frame()
    expect(ids(standing.now.value)).toEqual(ids(others))
    expect(frames).toEqual([])
  })

  it('lets go of what is gone while it waited, and of all with the canvas', () => {
    const many = cards(3 * IN_ONE_GO)
    standing.show(many)
    standing.show(many.slice(0, IN_ONE_GO + 1))
    expect(standing.now.value).toHaveLength(IN_ONE_GO)
    frame()
    expect(standing.now.value).toHaveLength(IN_ONE_GO + 1)
    standing.show(cards(3 * IN_ONE_GO, 'other'))
    standing.stop()
    frame()
    expect(standing.now.value).toHaveLength(IN_ONE_GO)
  })

  it('is on another sheet where most of it is gone: the one before goes in one go', () => {
    const many = cards(3 * IN_ONE_GO)
    standing.show(many)
    const first = standing.sheet.value
    standing.show(many.slice(IN_ONE_GO))
    expect(standing.sheet.value).toBe(first)
    frame()
    frame()
    // A third of them goes, and the others stay the elements they are.
    standing.show(many.slice(IN_ONE_GO, 2 * IN_ONE_GO + 40))
    expect(standing.sheet.value).toBe(first)
    standing.show([...many.slice(0, 5), ...cards(9, 'other')])
    expect(standing.sheet.value).not.toBe(first)
    expect(standing.now.value).toHaveLength(14)
    // A small one is not worth a new one.
    const now = standing.sheet.value
    standing.show([piece('alone')])
    expect(standing.sheet.value).toBe(now)
  })
  it('stays on its sheet where a card that has the focus stays, and leaves it with one that goes', () => {
    const many = cards(2 * IN_ONE_GO)
    standing.show(many)
    frame()
    const first = standing.sheet.value
    focused = 'c3'
    standing.leave(many.slice(0, 5))
    expect(standing.now.value).toBe(many)
    standing.show(many.slice(0, 5))
    expect(standing.sheet.value).toBe(first)
    standing.show(many)
    frame()
    standing.leave([])
    expect(standing.sheet.value).not.toBe(first)
    expect(standing.now.value).toEqual([])
  })
})
