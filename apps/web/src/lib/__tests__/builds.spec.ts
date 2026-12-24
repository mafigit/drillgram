import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// What a build of the app is told and holds of the core in Rust (vite.config.ts, #119), and which builds of
// the core are made for it (package.json `core:asked`). The canvas is the same in each.

/** What a build is told and holds with this in its environment, as vite.config.ts has it, and which builds of the core are made for it. */
function build(asked: Record<string, string>, script = 'core:asked') {
  const { VITEST: _, ...rest } = process.env
  const env = { ...Object.fromEntries(Object.entries(rest).filter(([name]) => !/^VITE/.test(name))), ...asked }
  const config = spawnSync(process.execPath, ['--input-type=module', '-e', "const { default: { resolve } } = await import('./vite.config.ts'); console.log('told' + JSON.stringify({ alias: Object.keys(resolve.alias), log: process.env.VITE_CORE_LOG, core: process.env.VITE_CORE_CANVAS }))"], { env, encoding: 'utf8' })
  const { alias, log, core } = JSON.parse(/told(.*)/.exec(config.stdout)?.[1] ?? config.stderr) as { alias: string[]; log: string; core: string }
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
  const asks = `pnpm() { if [ "$*" = "run core:asked" ]; then eval "$ASKED"; else echo "$*"; fi; }\nvite() { :; }\n${scripts[script]}`
  const made = /@drillgram\/core build:(\w+)/.exec(spawnSync('sh', ['-c', asks], { env: { ...env, ASKED: scripts['core:asked']! }, encoding: 'utf8' }).stdout)?.[1]
  return { log, core, holds: { small: !alias.includes('@/lib/coreFile'), canvas: !alias.includes('@/lib/canvasFile') }, made }
}

// A process each, which reads the whole configuration.
describe('a build of the app', { timeout: 30_000 }, () => {
  it('has the log and the canvas on the core, with nothing said', () => {
    expect(build({})).toEqual({ log: '1', core: '1', holds: { small: true, canvas: true }, made: 'canvas' })
    expect(build({ VITE_BROWSER_ONLY: '1' })).toMatchObject({ log: '1', core: '1' })
  })

  it('is never without what moves things on its canvas, whatever it is asked for', () => {
    expect(build({ VITE_CORE_CANVAS: '0' })).toEqual({ log: '1', core: '1', holds: { small: true, canvas: true }, made: 'canvas' })
  })

  it('holds no core for a canvas with the log in TypeScript, which has no place in it', () => {
    expect(build({ VITE_CORE_LOG: '0' })).toEqual({ log: '0', core: '0', holds: { small: false, canvas: false }, made: undefined })
    expect(build({ VITE_CORE_LOG: '0', VITE_CORE_BESIDE: '1' })).toMatchObject({ holds: { small: true, canvas: false }, made: 'small' })
  })

  it('that shows alone, the viewer, holds no core', () => {
    expect(build({ VITE_VIEWER: '1' })).toMatchObject({ log: '0', core: '0', holds: { small: false, canvas: false } })
    expect(build({}, 'build:viewer').made).toBeUndefined()
  })
})
