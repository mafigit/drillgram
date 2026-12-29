// The C4 type and the title of a view (J93) as `read_workspace` gives them, `diagram_type` and
// `diagram_title`, against the web's own `viewType` and `diagramTitle`: every view of the corpus,
// and views made by seed, where the type changes with what a view shows, its box and the notation
// it takes from above (#119, #105). No app works the type out.
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { ROOT_VIEW_ID, addContextView, addFlow, addObject, addView, diagramTitle, emptyWorkspace, ensureViewInside, setViewNotation, viewType } from '@drillgram/model'
import type { ElementKind, Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadCore } from '../index'
import type { Core } from '../index'
import { seeded } from './byName'
import type { Random } from './byName'
import { corpusCases } from './corpus'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

type Said = { id: string; diagram_type?: string; diagram_title: string }

/** What the core says of every view of a workspace; undefined where it does not open it. */
function told(ws: Workspace): Said[] | undefined {
  const handle = core.sessions.open({ base: ws })
  if (typeof handle !== 'number') return undefined
  try {
    const said = core.sessions.tool(handle, 'read_workspace', {}, { at: '2026-12-29T00:00:00.000Z' })
    if (!('answer' in said)) throw new Error(JSON.stringify(said))
    return (said.answer as { views: Said[] }).views.map(({ id, diagram_type, diagram_title }) => ({ id, ...(diagram_type !== undefined && { diagram_type }), diagram_title }))
  } finally {
    core.sessions.free(handle)
  }
}

/** What the web says of them, each type counted, `none` for a view of no type. */
function wanted(ws: Workspace, counts: Record<string, number>): Said[] {
  return ws.views.map(({ id }) => {
    const type = viewType(ws, id)
    counts[type ?? 'none'] = (counts[type ?? 'none'] ?? 0) + 1
    return { id, ...(type && { diagram_type: type }), diagram_title: diagramTitle(ws, id) }
  })
}

/**
 * All a view's type and title are read off, the boxes and views by their places in their lists: a
 * workspace that differs from another only in its names, or in nothing of this, is not asked again.
 */
function readOff(ws: Workspace): string {
  const at = new Map(ws.model.objects.map(({ id }, index) => [id, index]))
  const known = new Map(ws.model.objects.map(({ id, kind }) => [id, kind]))
  const place = (id: string | undefined) => (id === undefined ? undefined : (at.get(id) ?? id))
  return JSON.stringify([
    ws.model.objects.map(({ kind, parent }) => [kind, place(parent)]),
    ws.views.map(({ name, scope, notation, context, flow, interaction, positions, groups }) => [
      name !== undefined, place(scope), notation, place(context), flow !== undefined, interaction !== undefined,
      Object.keys(positions).some((id) => known.get(id) === 'deploymentNode'), groups?.map(({ type }) => type),
    ]),
  ])
}

/** Whether some view of it has a type as it is. */
const typed = (ws: Workspace): boolean => ws.views.some(({ id }) => viewType(ws, id) !== undefined)

/** The workspace with its Overview drawn in C4, which hardly one of the corpus is: else no view of it has a type. */
const inC4 = (ws: Workspace): Workspace => ({ ...ws, views: ws.views.map((view) => (view.id === ROOT_VIEW_ID ? { ...view, notation: 'c4' } : view)) })

/** Counts of each type, where they are asked for (VIEW_TYPE_COUNTS=<file>), and at least so many of each. */
function held(name: string, counts: Record<string, number>, floors: Record<string, number>) {
  if (process.env['VIEW_TYPE_COUNTS']) writeFileSync(`${process.env['VIEW_TYPE_COUNTS']}.${name}`, JSON.stringify(counts))
  for (const [type, floor] of Object.entries(floors)) expect(counts[type] ?? 0, type).toBeGreaterThanOrEqual(floor)
}

const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!

const KINDS = ['softwareSystem', 'container', 'component', 'person', 'box', 'code', 'infrastructureNode', 'deploymentNode', 'deploymentNode'] as const satisfies readonly ElementKind[]
/** Frames whose type names a node, nearly does, or says nothing. */
const FRAMES = ['Deployment Node: AWS', 'Deployment Node', 'deployment node', 'A Deployment Node', 'Boundary', undefined] as const

/** A workspace grown at random: views added to views, boxes put on them, opened, framed, and notations set. */
function grown(random: Random): Workspace {
  let ws = emptyWorkspace()
  if (random() < 0.8) ws = setViewNotation(ws, ROOT_VIEW_ID, 'c4')
  for (let step = 0; step < 16; step++) {
    const view = pick(random, ws.views).id
    const box = ws.model.objects.length > 0 ? pick(random, ws.model.objects).id : undefined
    const roll = random()
    if (roll < 0.4 || box === undefined) ws = addObject(ws, view, pick(random, KINDS), `Box ${step}`)
    else if (roll < 0.6) ws = ensureViewInside(ws, box)
    else if (roll < 0.75) ws = addView(ws, view, `View ${step}`, random() < 0.5)
    else if (roll < 0.8) ws = addFlow(ws, view, `Flow ${step}`)
    else if (roll < 0.85) ws = addContextView(ws, box)
    else if (roll < 0.92) ws = setViewNotation(ws, view, pick(random, ['c4', 'c4', 'umlClass', undefined] as const))
    else {
      const type = pick(random, FRAMES)
      ws = { ...ws, views: ws.views.map((one) => (one.id === view ? { ...one, groups: [{ id: 'g1', name: 'Frame', ...(type !== undefined && { type }), members: [] }] } : one)) }
    }
  }
  return ws
}

describe('the C4 type and the title of a view (J93, #119)', () => {
  it('are the web’s on every view of the corpus', () => {
    const lines = new Set<string>()
    const seen = new Set<string>()
    const counts: Record<string, number> = {}
    const drawn: Record<string, number> = {}
    let unopened = 0
    for (const { file, line } of corpusCases()) {
      const key = line.slice(0, line.lastIndexOf(',"event":'))
      if (lines.has(key)) continue
      lines.add(key)
      const { workspace } = JSON.parse(line) as { workspace: Workspace }
      for (const [ws, count] of [...(typed(workspace) ? [[workspace, counts] as const] : []), [inC4(workspace), drawn] as const]) {
        const off = readOff(ws)
        if (seen.has(off)) continue
        seen.add(off)
        const ours = told(ws)
        if (ours === undefined) unopened++
        else if (JSON.stringify(ours) !== JSON.stringify(wanted(ws, count))) expect(ours, file).toEqual(wanted(ws, {}))
      }
    }
    // Half of what they were on 2026-12-29 (VIEW_TYPE_COUNTS=<file> writes them).
    held('corpus', { ...counts, unopened, workspaces: seen.size }, { 'System Context': 82, 'System Landscape': 4, Container: 4, none: 370, workspaces: 2200 })
    expect(unopened).toBe(0)
    held('drawn', drawn, { 'System Landscape': 2900, 'System Context': 80, Container: 450, Component: 500, Code: 150, Dynamic: 650, Deployment: 590, none: 1100 })
  })

  it('are the web’s on views made by seed', () => {
    const random = seeded(930)
    const counts: Record<string, number> = {}
    for (let run = 0; run < 300; run++) {
      const ws = grown(random)
      const ours = told(ws)
      if (JSON.stringify(ours) !== JSON.stringify(wanted(ws, counts))) expect(ours, `run ${run}`).toEqual(wanted(ws, {}))
    }
    held('seeded', counts, { 'System Landscape': 230, 'System Context': 55, Container: 40, Component: 25, Code: 30, Dynamic: 85, Deployment: 170, none: 320 })
  })
})
