// The build with nothing but the rule for two logs (bin/build, the feature `together-exports`): what a page
// loads once a workspace is kept in a repository (apps/web/src/lib/git, J200). What the rule has to do is held
// by bringTogether.spec.ts on the full build; here is what this one holds, and that it answers the same.
import { ROOT_VIEW_ID } from '@drillgram/model'
import { gzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { ANYTHING, streamOf, twoSides } from '../../../model/src/diagram/testing/twoSides'
import { loadCore } from '../index'
import type { Core } from '../index'
import { loadTogether } from '../together'
import type { TogetherCore } from '../together'
import { functionsOf, moduleOf, pathsIn } from './builds'

/** In kB, with gzip and whole: what the first sync of a page loads. */
const BUDGET = { gzip: 590, whole: 1800 }

const bytes = await moduleOf('together')

describe('the build with the rule for two logs alone', () => {
  let [core, full] = [undefined as unknown as TogetherCore, undefined as unknown as Core]
  beforeAll(async () => {
    core = await loadTogether(bytes)
    full = await loadCore(await moduleOf('full'))
  })

  it('answers the rule, its notice and the file, and no more', () => {
    expect(functionsOf(bytes).sort()).toEqual(['alloc', 'bring_together', 'brought_notice', 'dealloc', 'log_file'])
  })

  it('says nothing of the machine it was built on, and stays small', () => {
    expect(pathsIn(bytes)).toBeNull()
    const kB = (of: Uint8Array) => Math.ceil(of.length / 1000)
    const weighs = { gzip: kB(gzipSync(bytes, { level: 9 })), whole: kB(bytes) }
    if (process.env.CORE_SIZE) console.log(weighs)
    expect(weighs.gzip).toBeLessThanOrEqual(BUDGET.gzip)
    expect(weighs.whole).toBeLessThanOrEqual(BUDGET.whole)
  })

  it('answers as the full build does', () => {
    let told = 0
    for (let seed = 0; seed < 60; seed++) {
      const random = streamOf(seed * 7919 + 1)
      const { first, second } = twoSides(random, { start: 6, first: 4, second: 4, habits: ANYTHING })
      const both = core.bringTogether(first.entries, second.entries)
      expect(both, `seed ${seed}`).toEqual(full.bringTogether(first.entries, second.entries))
      if (!('fits' in both) || !both.fits) continue
      const notice = core.broughtNotice(second.entries, both, true)
      if (notice) told++
      expect(notice, `seed ${seed}`).toEqual(full.broughtNotice(second.entries, both, true))
      const file = core.logFile.write('Shop', both.entries)
      expect(file).toEqual(full.logFile.write('Shop', both.entries))
      expect(core.logFile.read((file as { text: string }).text)).toEqual(full.logFile.read((file as { text: string }).text))
    }
    expect(told).toBeGreaterThan(5)
  })

  it('refuses what is no file in the words of the full build', () => {
    expect(core.logFile.read(`{"${ROOT_VIEW_ID}":1}`)).toEqual({ refused: 'This file is not a workspace of Drillgram.' })
  })
})
