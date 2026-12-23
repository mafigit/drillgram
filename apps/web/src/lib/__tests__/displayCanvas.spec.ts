import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// The canvas that paints ships in no build yet (lib/displayCanvas.ts). A bundler leaves out what
// nothing imports but behind a flag that is off, so what the app imports otherwise is walked here.

const src = join(process.cwd(), 'src')
const STATEMENT = /^\s*(?:import|export)\b(?!\s+type\b)[^'"\n]*(?:\{[^}]*\}[^'"\n]*)?['"]([^'"]+)['"]/gm
const LATER = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

function fileOf(from: string, name: string): string | undefined {
  const path = name.startsWith('@/') ? join(src, name.slice(2)) : name.startsWith('.') ? join(dirname(from), name) : undefined
  if (path === undefined) return
  return [path, `${path}.ts`, join(path, 'index.ts')].find((file) => /\.(ts|vue)$/.test(file) && existsSync(file))
}

/** Every file of the app reached from `start`; `off`: without what a line asks a flag for. */
function reached(start: string, off: boolean): Set<string> {
  const found = new Set<string>()
  const open = [join(src, start)]
  for (let file = open.pop(); file !== undefined; file = open.pop()) {
    if (found.has(file)) continue
    found.add(file)
    const text = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !off || !/import\.meta\.env\.VITE_\w+ === '1'.*import\(/.test(line))
      .join('\n')
    for (const pattern of [STATEMENT, LATER]) for (const [, name] of text.matchAll(pattern)) open.push(...[fileOf(file, name!)].filter((next) => next !== undefined))
  }
  return new Set([...found].map((file) => relative(src, file)))
}

describe('the canvas that paints', () => {
  it('is in no build without its flag, nor is anything only it needs', () => {
    const shipped = reached('main.ts', true)
    const [painted, minimap] = ['PaintedCanvas', 'CanvasMinimap'].map((name) => reached(`components/canvas/${name}.vue`, true))
    expect(shipped).toContain('components/canvas/FlowCanvas.vue')
    expect(reached('main.ts', false)).toContain('components/canvas/PaintedCanvas.vue')
    const its = [...painted!, ...minimap!].filter((file) => !shipped.has(file))
    for (const file of ['PaintedCanvas.vue', 'CanvasMinimap.vue', 'DisplayCanvas.vue', 'CanvasThings.vue', 'bandInHand.ts', 'cardsInHand.ts', 'coreView.ts', 'heldThings.ts', 'livePicture.ts', 'painter.ts', 'viewPicture.ts'])
      expect(its, file).toContain(`components/canvas/${file}`)
  })
})
