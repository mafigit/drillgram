// The two builds of the core (bin/build). The specs of what both answer run on each of them:
// vitest.config.ts has a project for each and says here which it is.
import { readFile } from 'node:fs/promises'
import { loadSmallCore } from '../index'
import type { SmallCore } from '../index'

export type Build = 'full' | 'small'

const FILES = { full: 'drillgram_core.wasm', small: 'drillgram_small.wasm' }

/** The module of a build, as bin/build wrote it. */
export const moduleOf = (build: Build) => readFile(new URL(`../../pkg/${FILES[build]}`, import.meta.url))

/** What both builds answer, answered by the one these specs run on. */
export async function loadBuild(): Promise<SmallCore> {
  const build = process.env.DRILLGRAM_CORE_BUILD
  if (build !== 'full' && build !== 'small') throw new Error(`no build of the core is named: ${build}`)
  return loadSmallCore(await moduleOf(build))
}
