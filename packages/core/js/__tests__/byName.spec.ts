// What byName.ts is for (#119): a case more in the corpus moves the picks that take it, and no other.
import { describe, expect, it } from 'vitest'
import { among, drawnFor, fewOf, numberOf, picker, seeded } from './byName'

const cases = (count: number, of = 'case') => Array.from({ length: count }, (_, at) => `${of} ${at}`)
const picks = (all: readonly string[], count = 20_000) => {
  const pick = picker(all)
  return Array.from({ length: count }, (_, at) => pick(drawnFor(`pick ${at}`)))
}

describe('what a seeded test draws, by name (#119)', () => {
  it('gives twenty new cases their picks and leaves every other as it was, wherever they stand', () => {
    const [old, added] = [cases(2000), cases(20, 'new case')]
    const before = picks(old)
    const [first, last] = [picks([...added, ...old]), picks([...old, ...added])]
    expect(first).toEqual(last)
    const moved = first.filter((one, at) => one !== before[at])
    expect(moved.filter((one) => !added.includes(one))).toEqual([])
    // About as many as the share of the new ones: 200 of 20,000.
    expect(moved.length).toBeGreaterThan(100)
    expect(moved.length).toBeLessThan(400)
  })

  it('picks each case about as often as any other, and one that is there twice twice as often', () => {
    const count = new Map<string, number>()
    for (const one of picks([...cases(50), 'case 0'], 51_000)) count.set(one, (count.get(one) ?? 0) + 1)
    expect(count.size).toBe(50)
    const twice = count.get('case 0')!
    count.delete('case 0')
    expect(Math.min(...count.values())).toBeGreaterThan(300)
    expect(Math.max(...count.values())).toBeLessThan(2200)
    expect(twice).toBeGreaterThan(1000)
  })

  it('takes some of a list, or a share of it, whatever else is in it', () => {
    const [old, added] = [cases(1000), cases(20, 'new case')]
    const [before, after] = [fewOf(old, 200), fewOf([...added, ...old], 200)]
    expect(after).toHaveLength(200)
    const pushedOut = before.filter((one) => !after.includes(one))
    expect(pushedOut).toEqual(before.slice(200 - pushedOut.length))
    expect(after.filter((one) => !before.includes(one) && !added.includes(one))).toEqual([])
    const share = old.filter((one) => among(one, 1 / 4)).length
    expect(share).toBeGreaterThan(200)
    expect(share).toBeLessThan(300)
  })

  it('draws the same for a name in every run, and other numbers for another', () => {
    const five = (random: () => number) => Array.from({ length: 5 }, () => random())
    expect(five(drawnFor('a'))).toEqual(five(seeded(numberOf('a'))))
    expect(five(drawnFor('a'))).not.toEqual(five(drawnFor('b')))
    expect(numberOf('constructor')).toBe(957_553_802)
  })
})
