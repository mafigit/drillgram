// SysML text nested deep, read by a core whose code has not warmed up (#105). V8 runs a module's
// functions first in its baseline compiler, whose frames are larger than the optimised ones', and
// more so on arm64: `then then … action b;` 2,900 deep filled the stack of a fresh core there, read
// on x86-64 and by a core whose functions had been called often. What the core reads must fit the
// stack in the worst case, so this file keeps V8 on the baseline tier (a process of its own).
import { readFile } from 'node:fs/promises'
import { setFlagsFromString } from 'node:v8'
import { describe, expect, it } from 'vitest'
import { loadCore } from '../index'

setFlagsFromString('--no-wasm-tier-up')
setFlagsFromString('--no-wasm-dynamic-tiering')

const nested = (depth: number) => ({
  brackets: `attribute a = ${'('.repeat(depth)}1${')'.repeat(depth)};`,
  packages: `${'package P { '.repeat(depth)}${'}'.repeat(depth)}`,
  bodies: `attribute a = ${'{ '.repeat(depth)}1${' }'.repeat(depth)};`,
  minus: `attribute a = ${'- '.repeat(depth)}1;`,
  conditions: `attribute a = ${'if a ? 1 else '.repeat(depth)}1;`,
  parts: 'part { '.repeat(depth),
  then: `action a { ${'then '.repeat(depth)}action b; }`,
  returns: `calc def C { ${'return '.repeat(depth)}attribute x; }`,
  variants: `part def P { ${'variant '.repeat(depth)}part x; }`,
  transitions: `state def S { ${'if g then '.repeat(depth)}s; }`,
})

describe('SysML v2 text nested deep, on a core that has not warmed up (#105)', () => {
  it.each(Object.keys(nested(1)))('reads %s or says "not ported", and never fills the stack', async (kind) => {
    const bytes = await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url))
    for (const depth of [100, 1000, 2000, 2900, 4000, 60_000]) {
      // A trap leaves an instance broken: each depth is read by a core of its own.
      const core = await loadCore(bytes)
      const text = nested(depth)[kind as keyof ReturnType<typeof nested>]
      const read = core.sysml.read(text)
      if ('unported' in read) expect(read.unported, `${kind} ${depth}`).toContain('nested so deep')
    }
  })
})
