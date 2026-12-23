// The small build of the core (bin/build, the crate without its feature `full`): what the web app is
// to load at once, so what is in it and how much that weighs is held here. That it answers as the
// reference does the specs of vitest.config.ts's project `small` say.
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { moduleOf } from './builds'

/** What the small build answers: `SmallCore` of js/index.ts, function for function. */
const FUNCTIONS = [
  ...['alloc', 'dealloc'],
  ...['apply', 'roundtrip', 'ported', 'replay', 'parse_history', 'drill_down', 'breadcrumb', 'read_workspace_file', 'words', 'landscape_of'],
  ...['history_open', 'history_adopt', 'history_fork', 'history_free', 'history_do', 'history_view', 'history_kept'],
  ...['log_open', 'log_give', 'log_state', 'log_words', 'log_try', 'log_opened', 'log_free', 'log_kept'],
]

/**
 * In kB, a little above what it was on 2026-12-23 (570 and 1,752; the day before 628 and 2,078, of a
 * budget of 645 and 2,090). `whole` may not pass 2 MiB (2,097), the most the offline copy takes of a
 * file. What made it large without need, and what is left: docs/agents/core.md, Two builds.
 */
const BUDGET = { gzip: 600, whole: 1800 }

const small = await moduleOf('small')
const full = await moduleOf('full')
const functions = (bytes: Uint8Array) =>
  WebAssembly.Module.exports(new WebAssembly.Module(bytes as BufferSource))
    .filter((one) => one.kind === 'function')
    .map((one) => one.name)

describe('the small build of the core', () => {
  it('answers what events, undo, checking and reading a workspace and its log need, and no more', () => {
    expect(functions(small).sort()).toEqual([...FUNCTIONS].sort())
  })

  it('answers nothing the full build does not', () => {
    const all = functions(full)
    expect(FUNCTIONS.filter((name) => !all.includes(name))).toEqual([])
    expect(all.length).toBeGreaterThan(FUNCTIONS.length)
  })

  // bin/build leaves the folders out, that of the crates too: the file is served to everybody.
  it('says nothing of the machine it was built on, nor does the full one', () => {
    const paths = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1').match(/[\w.\-/\\:]*(?:\.cargo|registry\/src|\/packages\/core|\/home\/|\/Users\/)[\w.\-/]*/g)
    expect(paths(small)).toBeNull()
    expect(paths(full)).toBeNull()
  })

  // A page waits for it before it shows a workspace. Past this, first look at what came in: a module
  // of src/lib.rs that only a later load needs belongs behind the feature `full`.
  it('stays within what a first load may weigh', () => {
    const kB = (bytes: Uint8Array) => Math.ceil(bytes.length / 1000)
    const weighs = { gzip: kB(gzipSync(small, { level: 9 })), whole: kB(small) }
    if (process.env.CORE_SIZE) console.log(weighs)
    expect(weighs.gzip).toBeLessThanOrEqual(BUDGET.gzip)
    expect(weighs.whole).toBeLessThanOrEqual(BUDGET.whole)
  })
})
