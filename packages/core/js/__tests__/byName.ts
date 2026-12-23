// What a seeded test draws, by name (#119). The corpus grows with every test the model gets. Drawn
// from one stream through all of it, or by a place in a list, everything after the new case is
// another: then a floor on something rare is missed though no difference was found. So a case is
// seeded by its own name, and picked by it: a new one changes the sequences it is in and no others.
//
// `DRAWS=<file>` writes down each stream: its test file, its name, how much was drawn from it and
// which cases of the corpus it picked; and for each file the cases it could pick from. `sort` two
// such files and `diff` them to see what a change of the corpus moved.
import { createHash } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { basename } from 'node:path'
import { afterAll, expect } from 'vitest'

/** A stream of numbers in [0, 1). */
export type Random = () => number

/** mulberry32. */
function streamOf(seed: number): Random {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A number of a text, of 32 bits, as evenly spread as at random and the same in every run. */
export const numberOf = (text: string): number => createHash('sha1').update(text).digest().readUInt32LE(0)

/** What was drawn from each stream, where it is written down (`DRAWS`). */
interface Drawn {
  name: string
  draws: number
  /** The cases it picked: the list each is of, and its number. */
  picked: string[]
}
const DRAWS = process.env.DRAWS
const drawn = new Map<Random, Drawn>()
/** All that could be picked, each by the list it is in and its number. */
const pool = new Set<string>()
let lists = 0
/** What was picked for a test that draws from no stream of these, since the last that was noted. */
const loose: string[] = []
if (DRAWS) {
  afterAll(() => {
    const file = `${basename(expect.getState().testPath ?? '')} ${process.env.DRILLGRAM_CORE_BUILD}`
    const said = [...drawn.values()].map((one) => `${JSON.stringify({ file, ...one })}\n`)
    appendFileSync(DRAWS, `${said.join('')}${JSON.stringify({ file, pool: [...pool].sort() })}\n`)
  })
}

/** Notes what a test made that draws from no stream of these (fast-check's), where they are written down. */
export function noted(name: string, made: () => string): void {
  if (DRAWS) drawn.set(() => 0, { name, draws: 0, picked: [...loose.splice(0), `made ${numberOf(made())}`] })
}

/** The same stream, each draw of it counted where they are written down. */
function counted(name: string, stream: Random): Random {
  if (!DRAWS) return stream
  const said: Drawn = { name: name.length > 200 ? `${name.slice(0, 100)}… ${numberOf(name)}` : name, draws: 0, picked: [] }
  const noted = () => {
    said.draws++
    return stream()
  }
  drawn.set(noted, said)
  return noted
}

const times = new Map<number, number>()
/** A stream of numbers, the same for the same seed: for what a test makes itself. What it draws on the corpus is `drawnFor`'s. */
export function seeded(seed: number): Random {
  times.set(seed, (times.get(seed) ?? 0) + 1)
  return counted(`seed ${seed}, time ${times.get(seed)}`, streamOf(seed))
}

/** The stream of a name: of the test, and of the case where it is one of the corpus. */
export const drawnFor = (name: string): Random => counted(name, streamOf(numberOf(name)))

/** How many places a case has among those a pick may fall on: the more, the more alike their chances. */
const PLACES = 16
/** More cases than any list here has. */
const MOST = 2 ** 20

/**
 * Picks from a list by the names of what is in it, wherever it stands there: a pick falls on a
 * number, and takes the case whose own is the next. One more in the list takes the picks that fall
 * just before it, and leaves every other as it was. What is in the list twice comes twice as often.
 */
export function picker<T>(all: readonly T[], nameOf: (one: T) => string = (one) => (typeof one === 'string' ? one : JSON.stringify(one))): (random: Random) => T {
  if (all.length === 0) throw new Error('nothing to pick from')
  const times = new Map<string, number>()
  const names = all.map((one) => {
    const name = nameOf(one)
    const time = times.get(name) ?? 0
    times.set(name, time + 1)
    return numberOf(time === 0 ? name : `${name}, again ${time}`)
  })
  const list = lists++
  if (DRAWS) for (const name of names) pool.add(`${list} ${name}`)
  // Each place is one number: where it lies, and below that whose it is.
  const places = new Float64Array(all.length * PLACES)
  names.forEach((number, at) => {
    const stream = streamOf(number)
    for (let place = 0; place < PLACES; place++) places[at * PLACES + place] = stream() * 2 ** 32 * MOST + at
  })
  places.sort()
  return (random) => {
    const wanted = random() * 2 ** 32 * MOST
    let [from, to] = [0, places.length]
    while (from < to) {
      const middle = (from + to) >> 1
      if (places[middle]! < wanted) from = middle + 1
      else to = middle
    }
    const at = places[from % places.length]! % MOST
    if (DRAWS) (drawn.get(random)?.picked ?? loose).push(`${list} ${names[at]}`)
    return all[at]!
  }
}

/** At most so many of a list, chosen by their names: one more in the list is among them or it is not, and takes the place of one. */
export function fewOf<T>(all: readonly T[], most: number, nameOf: (one: T) => string = (one) => (typeof one === 'string' ? one : JSON.stringify(one))): T[] {
  return all
    .map((one) => ({ one, number: numberOf(nameOf(one)) }))
    .sort((a, b) => a.number - b.number)
    .slice(0, most)
    .map(({ one }) => one)
}

/** Whether a case is among such a share of all, by its name. */
export const among = (name: string, share: number): boolean => numberOf(name) < share * 2 ** 32
