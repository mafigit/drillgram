// What came from the core as text, with the objects of before where it says the same
// (js/reused.ts). On whole workspaces: workspaceLogShown.spec.ts.
import { describe, expect, it } from 'vitest'
import { reused } from '../reused'

/** A value as it is read from a text: nothing of it is an object of another. */
const read = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('the objects of before in what was read anew', () => {
  const was = {
    list: [{ id: 'a', at: { x: 1, y: 2 } }, { id: 'b', at: { x: 3, y: 4 } }, { id: 'c', at: { x: 5, y: 6 } }],
    record: { b: { x: 1 }, a: { x: 2 } },
    words: ['one', 'two'],
  }

  it('are all of it when it says the same', () => {
    expect(reused(was, read(was))).toBe(was)
    expect(reused('a', 'a')).toBe('a')
  })

  it('are all but what is on the way to what changed', () => {
    const now = read(was)
    now.list[1]!.at.x = 9
    const got = reused(was, now)
    expect(got).toEqual({ ...was, list: [was.list[0], { id: 'b', at: { x: 9, y: 4 } }, was.list[2]] })
    expect([got === was, got.list === was.list, got.list[1] === was.list[1]]).toEqual([false, false, false])
    expect([got.record === was.record, got.words === was.words, got.list[0] === was.list[0], got.list[2] === was.list[2]]).toEqual([true, true, true, true])
  })

  it('are found where something came in, went or changed its place before them', () => {
    const [a, b, c] = was.list as [unknown, unknown, unknown]
    const put = (...list: unknown[]) => reused(was.list as unknown[], read(list))
    const after = put({ id: 'new' }, a, b, c)
    expect(after.slice(1).map((one, i) => one === was.list[i])).toEqual([true, true, true])
    expect(put(b, c).map((one, i) => one === was.list[i + 1])).toEqual([true, true])
    const turned = put(c, b, a)
    expect(turned).not.toBe(was.list)
    expect(turned.map((one, i) => one === was.list[2 - i])).toEqual([true, true, true])
    expect(put(a, b)).toHaveLength(2)
    expect(put(a, b)).not.toBe(was.list)
  })

  it('are found by the number of a decision and the prefix of a set of icons too', () => {
    for (const name of ['number', 'prefix']) {
      const list = [{ [name]: 1, of: {} }, { [name]: 2, of: {} }]
      expect(reused(list, read(list.slice(1)))[0]).toBe(list[1])
    }
  })

  it('are not given for another order of a record, or for fewer or more of it', () => {
    const { record } = was
    const turned = reused<object>(record, read({ a: record.a, b: record.b }))
    expect(Object.keys(turned)).toEqual(['a', 'b'])
    expect(Object.values(turned)).toEqual([record.a, record.b])
    expect((turned as typeof record).a).toBe(record.a)
    expect(reused<object>(record, { b: { x: 1 } })).toEqual({ b: { x: 1 } })
    expect(reused<object>(record, { ...read(record), c: 1 })).toEqual({ ...record, c: 1 })
  })

  it('are found under names that every object of JavaScript has', () => {
    const named = JSON.parse('{"__proto__":{"x":1},"toString":{"x":2},"a":{"x":3}}') as Record<string, unknown>
    expect(reused(named, read(named))).toBe(named)
    const now = JSON.parse('{"__proto__":{"x":1},"toString":{"x":2},"a":{"x":4}}') as Record<string, unknown>
    const got = reused(named, now)
    expect(JSON.stringify(got)).toBe('{"__proto__":{"x":1},"toString":{"x":2},"a":{"x":4}}')
    expect(Object.values(got)[0]).toBe(Object.values(named)[0])
    // One that was not there before is not taken for what every object has.
    const one = reused<Record<string, unknown>>({}, JSON.parse('{"constructor":{"x":1}}') as Record<string, unknown>)
    expect(one).toEqual({ constructor: { x: 1 } })
    const empty = JSON.parse('{"__proto__":{}}') as object
    expect(Object.values(reused<object>({}, empty))[0]).not.toBe(Object.prototype)
  })

  it('are none where a list became a record or a value, or the other way round', () => {
    for (const [a, b] of [[[1], { 0: 1 }], [{ 0: 1 }, [1]], [{}, 'x'], [null, {}], [{}, null], [undefined, []]]) expect(reused(a, read({ b }).b)).toEqual(b)
  })
})
