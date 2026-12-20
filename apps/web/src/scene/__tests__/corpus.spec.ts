import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { EXAMPLES, decisionCounts, openView } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { sceneOfView } from '../scene'
import type { SceneInput } from '../scene'
import { displayListOf } from '../drawing'

// The corpus of scenes (#112): every view of every example, recorded from `sceneOfView`, with its
// display list (`displayListOf`, #113), the reference the core's scene and display list are
// checked on (#105, stage 2). Here every one is checked to be a plain value: the same twice, the
// same after JSON, no number that is not one. With DRILLGRAM_SCENE_CORPUS_OUT set
// (`pnpm scene:record`) each is written down as a case, and the workspaces of the core's corpus
// (packages/core/corpus/out, `pnpm corpus:record` there) too.
//
// The inputs a platform works out are fixed for the corpus, so that the core can give the same:
// no routes (every line from outline to outline with one bend at most), a label measured as 7 px
// a character and 16 px high, a text as 0.6 of its font's size a character, no icons, until
// spike B says how the core measures text.

const OUT = process.env.DRILLGRAM_SCENE_CORPUS_OUT
const CORE_CORPUS = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/core/corpus/out')

/** What the corpus is recorded with: everything a platform would work out, fixed. */
export const CORPUS_INPUT = (ws: Workspace): SceneInput => ({
  reader: { hidden: new Set(), notesHidden: false },
  labelSize: (text) => ({ width: 7 * text.length, height: 16 }),
  routes: new Map(),
  frameRoutes: new Map(),
  decisions: decisionCounts(ws),
  iconTitle: (name) => name,
})

/** How the corpus measures a text: 0.6 of its font's size a character. */
export const CORPUS_MEASURE = (text: string, font: string) => text.length * Number(/([\d.]+)px/.exec(font)![1]) * 0.6

/** The views of a workspace: its own, and the view inside every box that has parts. */
function viewsOf(ws: Workspace): string[] {
  const own = ws.views.map((view) => view.id)
  const parents = new Set(ws.model.objects.flatMap((object) => (object.parent === undefined ? [] : [object.parent])))
  return [...new Set([...own, ...[...parents].map((id) => `inside-${id}`)])]
}

/** Whether a value holds a number that is not one, anywhere in it. */
function holdsNaN(value: unknown): boolean {
  if (typeof value === 'number') return !Number.isFinite(value)
  if (Array.isArray(value)) return value.some(holdsNaN)
  if (value && typeof value === 'object') return Object.values(value).some(holdsNaN)
  return false
}

/** The scenes of every view of `ws`, checked; written down where the corpus is recorded. */
function sceneAll(ws: Workspace, file: string): number {
  let count = 0
  const lines: string[] = []
  for (const viewId of viewsOf(ws)) {
    const opened = openView(ws, viewId)
    const scene = sceneOfView(opened, viewId, CORPUS_INPUT(opened))
    const text = JSON.stringify(scene)
    expect(text, `${file} ${viewId}: the same twice`).toBe(JSON.stringify(sceneOfView(opened, viewId, CORPUS_INPUT(opened))))
    expect(holdsNaN(JSON.parse(text)), `${file} ${viewId}: a number that is not one`).toBe(false)
    const drawn = JSON.stringify(displayListOf(JSON.parse(text), { measure: CORPUS_MEASURE }))
    expect(drawn, `${file} ${viewId}: drawn the same twice`).toBe(JSON.stringify(displayListOf(scene, { measure: CORPUS_MEASURE })))
    expect(holdsNaN(JSON.parse(drawn)), `${file} ${viewId}: drawn with a number that is not one`).toBe(false)
    if (OUT) lines.push(JSON.stringify({ workspace: opened, view: viewId, scene: JSON.parse(text), display: JSON.parse(drawn) }))
    count++
  }
  if (OUT && lines.length > 0) {
    mkdirSync(OUT, { recursive: true })
    appendFileSync(join(OUT, `${file}.jsonl`), lines.join('\n') + '\n')
  }
  return count
}

describe('the corpus of scenes', () => {
  it('has a plain scene of every view of every example', () => {
    let views = 0
    for (const example of EXAMPLES) views += sceneAll(example.build(example.edition), `example-${example.id}`)
    expect(views).toBeGreaterThan(EXAMPLES.length * 2)
  })

  it.runIf(OUT !== undefined && existsSync(CORE_CORPUS))('has a plain scene of every view of every workspace of the core corpus', () => {
    const seen = new Set<string>()
    let views = 0
    for (const file of readdirSync(CORE_CORPUS).filter((name) => name.endsWith('.jsonl')).sort()) {
      for (const line of readFileSync(join(CORE_CORPUS, file), 'utf8').split('\n')) {
        if (line === '') continue
        const { workspace } = JSON.parse(line) as { workspace: Workspace }
        const text = JSON.stringify(workspace)
        if (seen.has(text)) continue
        seen.add(text)
        views += sceneAll(workspace, `core-${file.replace(/\.jsonl$/, '')}`)
      }
    }
    expect(views).toBeGreaterThan(1000)
  }, 600_000)
})
