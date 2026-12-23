// The small build of the core (bin/build, the crate without its features): what the web app is
// to load at once, so what is in it and how much that weighs is held here. That it answers as the
// reference does the specs of vitest.config.ts's project `small` say.
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { SMALL_FUNCTIONS, functionsOf, moduleOf, pathsIn } from './builds'

/**
 * In kB. It was 541 and 1,647 on 2026-12-23 (584 and 1,794 that morning, 628 and 2,078 the day before): the room is for what the
 * log comes to need. `whole` may not pass 2 MiB (2,097), the most the offline copy takes of a file.
 * What made it large without need, and what is left: docs/agents/core.md, Three builds.
 */
const BUDGET = { gzip: 600, whole: 1800 }

const small = await moduleOf('small')
const full = await moduleOf('full')

describe('the small build of the core', () => {
  it('answers what events, undo, checking and reading a workspace and its log need, and no more', () => {
    expect(functionsOf(small).sort()).toEqual([...SMALL_FUNCTIONS].sort())
  })

  it('answers nothing the full build does not', () => {
    const all = functionsOf(full)
    expect(SMALL_FUNCTIONS.filter((name) => !all.includes(name))).toEqual([])
    expect(all.length).toBeGreaterThan(SMALL_FUNCTIONS.length)
  })

  // bin/build leaves the folders out, that of the crates too: the file is served to everybody.
  it('says nothing of the machine it was built on, nor does the full one', () => {
    expect(pathsIn(small)).toBeNull()
    expect(pathsIn(full)).toBeNull()
  })

  // A page waits for it before it shows a workspace. Past this, first look at what came in: a module
  // of src/lib.rs that only a later load needs belongs behind the feature `canvas` or `full`.
  it('stays within what a first load may weigh', () => {
    const kB = (bytes: Uint8Array) => Math.ceil(bytes.length / 1000)
    const weighs = { gzip: kB(gzipSync(small, { level: 9 })), whole: kB(small) }
    if (process.env.CORE_SIZE) console.log(weighs)
    expect(weighs.gzip).toBeLessThanOrEqual(BUDGET.gzip)
    expect(weighs.whole).toBeLessThanOrEqual(BUDGET.whole)
  })
})
