import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// Which canvas a build has (vite.config.ts): the one that paints its diagram, or with VITE_DISPLAY_CANVAS=0
// Vue Flow, for one release more. The editor has it from one file (components/canvas/whichCanvas.ts), in whose
// place that build has another, so that neither holds anything of the other. That is walked here.

const src = join(process.cwd(), 'src')
const STATEMENT = /^\s*(?:import|export)\b(?!\s+type\b)[^'"\n]*(?:\{[^}]*\}[^'"\n]*)?['"]([^'"]+)['"]/gm
const LATER = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g
const PAINTED = '@/components/canvas/whichCanvas'
const FLOW = 'components/canvas/whichCanvas.flow.ts'

function fileOf(from: string, name: string, flow: boolean): string | undefined {
  if (flow && name === PAINTED) return join(src, FLOW)
  const path = name.startsWith('@/') ? join(src, name.slice(2)) : name.startsWith('.') ? join(dirname(from), name) : undefined
  if (path === undefined) return
  return [path, `${path}.ts`, join(path, 'index.ts')].find((file) => /\.(ts|vue)$/.test(file) && existsSync(file))
}

/** Every file of the app reached from `main.ts`, and every package, in a build with this canvas. */
function reached(flow: boolean): Set<string> {
  const found = new Set<string>()
  const packages = new Set<string>()
  const open = [join(src, 'main.ts')]
  for (let file = open.pop(); file !== undefined; file = open.pop()) {
    if (found.has(file)) continue
    found.add(file)
    const text = readFileSync(file, 'utf8')
    for (const pattern of [STATEMENT, LATER])
      for (const [, name] of text.matchAll(pattern)) {
        const next = fileOf(file, name!, flow)
        if (next !== undefined) open.push(next)
        else if (!/^[.@]\/|^\./.test(name!)) packages.add(name!)
      }
  }
  return new Set([...[...found].map((file) => relative(src, file)), ...packages])
}

describe('the canvas of a build', () => {
  const [painted, flow] = [reached(false), reached(true)]
  const its = (one: Set<string>, other: Set<string>) => [...one].filter((file) => !other.has(file)).sort()

  it('is the one that paints, with nothing of Vue Flow', () => {
    expect(painted).toContain('components/DiagramEditor.vue')
    expect(painted).toContain('components/canvas/PaintedCanvas.vue')
    expect([...painted].filter((file) => file.startsWith('@xyflow'))).toEqual([])
    expect(its(flow, painted)).toEqual(['@xyflow/vue', '@xyflow/vue/style.css', ...['ConnectionEdge.vue', 'FlowCanvas.vue', 'FlowCard.vue', 'InteractionLayer.vue', 'LineLabel.vue', 'ObjectNode.vue', 'TimingLayer.vue', 'connect.ts', 'inPieces.ts', 'insideList.ts', 'whichCanvas.flow.ts'].map((file) => `components/canvas/${file}`)].sort())
  })

  it('is Vue Flow where that is asked for, with nothing only the other one needs', () => {
    for (const file of ['PaintedCanvas.vue', 'CanvasMinimap.vue', 'DisplayCanvas.vue', 'CanvasThings.vue', 'bandInHand.ts', 'cardsInHand.ts', 'coreView.ts', 'heldThings.ts', 'livePicture.ts', 'painter.ts', 'viewPicture.ts'])
      expect(its(painted, flow), file).toContain(`components/canvas/${file}`)
  })

  it('is asked for by the one name that is another file in the other build', () => {
    const names = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((path) => /\.(ts|vue)$/.test(path) && !path.includes('__tests__'))
      .flatMap((path) => [...readFileSync(join(src, path), 'utf8').matchAll(/(?:from|import\() ?'([^']*\/whichCanvas(?:\.\w+)*)'/g)].map((found) => found[1]))
    expect(new Set(names.filter((name) => name !== './whichCanvas'))).toEqual(new Set([PAINTED]))
  })
})

/** What a build is told and holds with this in its environment, as vite.config.ts has it, and which builds of the core are made for it. */
function build(asked: Record<string, string>, script = 'core:asked') {
  const { VITEST: _, ...rest } = process.env
  const env = { ...Object.fromEntries(Object.entries(rest).filter(([name]) => !/^VITE/.test(name))), ...asked }
  const config = spawnSync(process.execPath, ['--input-type=module', '-e', "const { default: { resolve } } = await import('./vite.config.ts'); console.log('told' + JSON.stringify({ alias: Object.keys(resolve.alias), log: process.env.VITE_CORE_LOG, core: process.env.VITE_CORE_CANVAS, painted: process.env.VITE_DISPLAY_CANVAS }))"], { env, encoding: 'utf8' })
  const { alias, log, core, painted } = JSON.parse(/told(.*)/.exec(config.stdout)?.[1] ?? config.stderr) as { alias: string[]; log: string; core: string; painted: string }
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
  const asks = `pnpm() { if [ "$*" = "run core:asked" ]; then eval "$ASKED"; else echo "$*"; fi; }\nvite() { :; }\n${scripts[script]}`
  const made = /@drillgram\/core build:(\w+)/.exec(spawnSync('sh', ['-c', asks], { env: { ...env, ASKED: scripts['core:asked']! }, encoding: 'utf8' }).stdout)?.[1]
  return { log, core, painted, flow: alias.includes(PAINTED), holds: { small: !alias.includes('@/lib/coreFile'), canvas: !alias.includes('@/lib/canvasFile') }, made }
}

// A process each, which reads the whole configuration.
describe('a build of the app', { timeout: 30_000 }, () => {
  it('is on the canvas that paints and holds the core for it, with nothing said', () => {
    expect(build({})).toEqual({ log: '1', core: '1', painted: '1', flow: false, holds: { small: true, canvas: true }, made: 'canvas' })
    expect(build({ VITE_BROWSER_ONLY: '1' })).toMatchObject({ painted: '1', core: '1', flow: false })
  })

  it('goes back to Vue Flow with one word, without that core', () => {
    expect(build({ VITE_DISPLAY_CANVAS: '0' })).toEqual({ log: '1', core: '0', painted: '0', flow: true, holds: { small: true, canvas: false }, made: 'small' })
  })

  it('goes back to it with the log in TypeScript too: nothing moves on the other without the core', () => {
    expect(build({ VITE_CORE_LOG: '0' })).toEqual({ log: '0', core: '0', painted: '0', flow: true, holds: { small: false, canvas: false }, made: undefined })
    expect(build({ VITE_CORE_LOG: '0', VITE_CORE_BESIDE: '1' })).toMatchObject({ painted: '0', holds: { small: true, canvas: false }, made: 'small' })
  })

  it('is never on the one that paints without what moves things there, whatever it is asked for', () => {
    expect(build({ VITE_CORE_LOG: '0', VITE_DISPLAY_CANVAS: '1' })).toMatchObject({ log: '0', painted: '0', flow: true })
    expect(build({ VITE_CORE_LOG: '0', VITE_DISPLAY_CANVAS: '1', VITE_CORE_CANVAS: '1' })).toMatchObject({ log: '0', painted: '0', flow: true })
    expect(build({ VITE_CORE_CANVAS: '0' })).toEqual({ log: '1', core: '1', painted: '1', flow: false, holds: { small: true, canvas: true }, made: 'canvas' })
  })

  it('that shows alone, the viewer, is on the canvas that paints without holding a core, and goes back to Vue Flow by the same word', () => {
    expect(build({ VITE_VIEWER: '1' })).toMatchObject({ log: '0', core: '0', painted: '1', flow: false, holds: { small: false, canvas: false } })
    expect(build({ VITE_VIEWER: '1', VITE_DISPLAY_CANVAS: '0' })).toMatchObject({ log: '0', core: '0', painted: '0', flow: true, holds: { small: false, canvas: false } })
    expect(build({}, 'build:viewer').made).toBeUndefined()
  })
})
