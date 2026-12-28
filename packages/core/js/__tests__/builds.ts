// The builds of the core (bin/build). The specs of what the full and the small one both answer run on
// each of them: vitest.config.ts has a project for each and says here which it is.
import { readFile } from 'node:fs/promises'
import { loadSmallCore } from '../index'
import type { SmallCore } from '../index'

export type Build = 'full' | 'canvas' | 'small' | 'together'

const FILES = { full: 'drillgram_core.wasm', canvas: 'drillgram_canvas.wasm', small: 'drillgram_small.wasm', together: 'drillgram_together.wasm' }

/** The module of a build, as bin/build wrote it. */
export const moduleOf = (build: Build) => readFile(new URL(`../../pkg/${FILES[build]}`, import.meta.url))

/** The functions a module answers. */
export const functionsOf = (bytes: Uint8Array) =>
  WebAssembly.Module.exports(new WebAssembly.Module(bytes as BufferSource))
    .filter((one) => one.kind === 'function')
    .map((one) => one.name)

/** What the small build answers: `SmallCore` of js/index.ts, function for function. */
export const SMALL_FUNCTIONS = [
  ...['alloc', 'dealloc'],
  ...['apply', 'roundtrip', 'ported', 'replay', 'parse_history', 'drill_down', 'breadcrumb', 'read_workspace_file', 'words', 'landscape_of'],
  ...['history_open', 'history_adopt', 'history_fork', 'history_free', 'history_do', 'history_view', 'history_kept'],
  ...['log_open', 'log_give', 'log_state', 'log_words', 'log_try', 'log_opened', 'log_free', 'log_kept'],
]

/** The paths of a machine a module names. */
export const pathsIn = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1').match(/[\w.\-/\\:]*(?:\.cargo|registry\/src|\/packages\/core|\/home\/|\/Users\/)[\w.\-/]*/g)

/** What the full and the small build both answer, answered by the one these specs run on. */
export async function loadBuild(): Promise<SmallCore> {
  const build = process.env.DRILLGRAM_CORE_BUILD
  if (build !== 'full' && build !== 'small') throw new Error(`no build of the core is named: ${build}`)
  return loadSmallCore(await moduleOf(build))
}
