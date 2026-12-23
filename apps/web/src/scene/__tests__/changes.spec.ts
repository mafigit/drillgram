import { describe, expect, it } from 'vitest'
import { changed, changesOf, inOrder, piecesIn, reaches } from '../changes'
import type { Piece } from '../picture'

// What became of a live picture (changes.ts, #119): whatever it was, done to the pieces painted
// before it gives those of the picture now, and it says no more than it has to.

const piece = (id: string, x = 0, more: Partial<Piece> = {}): Piece => ({ id, of: 'card', box: { x, y: 0, width: 10, height: 10 }, items: [], ...more })
const pieces = (ids: string) => [...ids].map((id, i) => piece(id, id.charCodeAt(0) * 100, { name: String(i * 0) }))
const same = (a: Piece, b: Piece) => JSON.stringify(a) === JSON.stringify(b)
const said = (before: Piece[], after: Piece[]) => {
  const { gone, put } = changesOf(before, after, same)
  return { gone: gone.map((one) => one.id).join(''), put: put.map((one) => `${one.id}<${one.after ?? ''}`).join(' ') }
}

function drawsOf(seed: number): (below: number) => number {
  let a = seed >>> 0
  return (below) => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) % below
  }
}

describe('what became of a picture', () => {
  it('is nothing where it is the same', () => {
    expect(changesOf(pieces('abc'), pieces('abc'), same)).toEqual({ gone: [], put: [] })
  })
  it('names what is new, what is gone, what is another one and what is over others than before', () => {
    expect(said(pieces('abc'), pieces('abxc'))).toEqual({ gone: '', put: 'x<b' })
    expect(said(pieces('abc'), pieces('xabc'))).toEqual({ gone: '', put: 'x<' })
    expect(said(pieces('abc'), pieces('ac'))).toEqual({ gone: 'b', put: '' })
    expect(said(pieces('abc'), [piece('a', 1), ...pieces('bc')])).toEqual({ gone: '', put: 'a<' })
    // The one that went to the front, not all it went over.
    expect(said(pieces('abcde'), pieces('acdeb'))).toEqual({ gone: '', put: 'b<e' })
    expect(said(pieces('abcde'), pieces('eabcd'))).toEqual({ gone: '', put: 'e<' })
  })
  it('says the room taken before and now', () => {
    const [was, box] = [piece('a', 1).box, piece('a', 2).box]
    expect(changesOf([piece('a', 1)], [piece('a', 2)], same)).toEqual({ gone: [], put: [{ id: 'a', box, was }] })
    expect(changesOf([piece('a', 1)], [], same)).toEqual({ gone: [{ id: 'a', was }], put: [] })
    expect(changesOf([], [piece('a', 2)], same)).toEqual({ gone: [], put: [{ id: 'a', box }] })
  })
  it('done to the pieces painted before gives those now, whatever changed, and leaves the longest run in order alone', () => {
    let moved = 0
    for (let seed = 0; seed < 3_000; seed++) {
      const draw = drawsOf(seed)
      const some = (most: number) => Array.from({ length: draw(most) }, () => String.fromCharCode(97 + draw(12)))
      const list = (of: string[]) => [...new Set(of)].map((id) => piece(id, draw(8) === 0 ? 1 : 0))
      const [before, after] = [list(some(14)), list(some(14))]
      const changes = changesOf(before, after, same)
      expect(changed(before, changes, new Map(after.map((one) => [one.id, one]))), `seed ${seed}`).toEqual(after)
      // A piece in both that did not change is named only for its place, and as few of them as can be.
      const alike = after.filter((one) => before.some((old) => same(old, one)))
      const named = changes.put.filter((one) => alike.some((other) => other.id === one.id)).length
      const there = after.filter((one) => before.some((old) => old.id === one.id))
      const longest = inOrder(there.map((one) => before.findIndex((old) => old.id === one.id))).size
      expect(named, `seed ${seed}`).toBeLessThanOrEqual(there.length - longest)
      moved += named
    }
    expect(moved).toBeGreaterThan(1_000)
  })
})

describe('the longest run in order', () => {
  it('is as long as any there is', () => {
    const longest = (of: number[]): number => of.reduce<number[]>((best, one, i) => [...best, 1 + Math.max(0, ...best.filter((_, j) => of[j]! < one && j < i))], []).reduce((a, b) => Math.max(a, b), 0)
    for (let seed = 0; seed < 500; seed++) {
      const draw = drawsOf(seed)
      const places = [...new Set(Array.from({ length: draw(16) }, () => draw(20)))]
      const kept = inOrder(places)
      expect(kept.size, `seed ${seed}`).toBe(longest(places))
      const run = places.filter((place) => kept.has(place))
      expect(run, `seed ${seed}`).toEqual([...run].sort((a, b) => a - b))
    }
  })
})

describe('the pieces of a part of a view', () => {
  it('are those whose room reaches into it, not those that end at its edge, in their order', () => {
    const area = { x: 10, y: 0, width: 20, height: 10 }
    expect(reaches(piece('a', 0), area)).toBe(false)
    expect(reaches(piece('a', 0.5), area)).toBe(true)
    expect(reaches(piece('a', 30), area)).toBe(false)
    expect(reaches({ ...piece('a', 15), box: { x: 15, y: 10, width: 1, height: 1 } }, area)).toBe(false)
    const picture = { title: '', credits: [], arrowheads: [], pieces: [piece('far', 90), piece('b', 25), piece('a', 5)] }
    expect(piecesIn(picture, area).map((one) => one.id)).toEqual(['b', 'a'])
  })
})
