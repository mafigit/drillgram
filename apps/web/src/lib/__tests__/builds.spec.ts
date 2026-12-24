import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// What a build of the app holds of the core in Rust (vite.config.ts, #119), and which build of the core
// its script makes for it (package.json).

/** What a build holds with this in its environment, as vite.config.ts has it, and which builds of the core its script makes. */
function build(asked: Record<string, string>, script = 'build-only') {
  const { VITEST: _, ...rest } = process.env
  const env = { ...Object.fromEntries(Object.entries(rest).filter(([name]) => !/^VITE/.test(name))), ...asked }
  const config = spawnSync(process.execPath, ['--input-type=module', '-e', "const { default: { resolve } } = await import('./vite.config.ts'); console.log('told' + JSON.stringify(Object.keys(resolve.alias)))"], { env, encoding: 'utf8' })
  const alias = JSON.parse(/told(.*)/.exec(config.stdout)?.[1] ?? config.stderr) as string[]
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
  return { holds: { small: !alias.includes('@/lib/coreFile'), canvas: !alias.includes('@/lib/canvasFile') }, made: [...scripts[script]!.matchAll(/@drillgram\/core build:(\w+)/g)].map(([, one]) => one) }
}

// A process each, which reads the whole configuration.
describe('a build of the app', { timeout: 30_000 }, () => {
  it('has the log and the canvas on the core, whatever it is asked for', () => {
    // `build:canvas` makes the small one too (packages/core/bin/build).
    expect(build({})).toEqual({ holds: { small: true, canvas: true }, made: ['canvas'] })
    expect(build({ VITE_BROWSER_ONLY: '1' }, 'build:browser')).toEqual({ holds: { small: true, canvas: true }, made: ['canvas'] })
    expect(build({ VITE_CORE_LOG: '0', VITE_CORE_CANVAS: '0' })).toEqual({ holds: { small: true, canvas: true }, made: ['canvas'] })
  })

  it('that shows alone, the viewer, holds no core and needs none built', () => {
    expect(build({ VITE_VIEWER: '1' }, 'build:viewer')).toEqual({ holds: { small: false, canvas: false }, made: [] })
  })
})
