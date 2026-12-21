// The lines of a view in the core against the reference (#116): `linesOfView` (apps/web
// `scene/lines.ts`), with what it calls of the model (`liftedConnections`, `flowLines`, the words
// of UML's and SysML's lines). Every view of every workspace of the corpus and of every example,
// each opened first as the editor opens it (`openView`): with no box hidden, and with a seeded few
// of its boxes hidden (J12). What a line says must be the reference's character for character.
import { readFile } from 'node:fs/promises'
import { EXAMPLES, openView } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { linesOfView } from '../../../../apps/web/src/scene/lines'
import { CoreError, loadCore } from '../index'
import type { Core } from '../index'
import { canonical, firstDifference } from '../canonical'
import { corpusCases } from './corpus'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** mulberry32: a seeded stream of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The workspaces of the corpus, each once, and of the examples. */
function workspaces(): { name: string; workspace: Workspace }[] {
  const seen = new Set<string>()
  const found: { name: string; workspace: Workspace }[] = []
  for (const { file, line } of corpusCases()) {
    const { workspace } = JSON.parse(line) as { workspace: Workspace }
    const text = canonical(workspace)
    if (seen.has(text)) continue
    seen.add(text)
    found.push({ name: file, workspace })
  }
  for (const example of EXAMPLES) found.push({ name: `example ${example.id}`, workspace: example.build(example.edition) })
  return found
}

/** The views of a workspace: its own and the one inside every box with parts (`viewsOf` of the scene's corpus). */
function viewsOf(ws: Workspace): string[] {
  const own = ws.views.map((view) => view.id)
  const parents = new Set(ws.model.objects.flatMap((object) => (object.parent === undefined ? [] : [object.parent])))
  return [...new Set([...own, ...[...parents].map((id) => `inside-${id}`)])]
}

/** The reference's lines as JSON carries them (no field that is undefined), or what it threw. */
function byModel(ws: Workspace, viewId: string, hidden: ReadonlySet<string>): unknown {
  try {
    return JSON.parse(JSON.stringify(linesOfView(ws, viewId, hidden)))
  } catch (error) {
    return { threw: (error as Error).message }
  }
}

function byCore(ws: Workspace, viewId: string, hidden: ReadonlySet<string>): unknown {
  try {
    return core.linesOfView(ws, viewId, [...hidden])
  } catch (error) {
    if (error instanceof CoreError) return { threw: error.message }
    throw error
  }
}

describe('the lines of a view in the core against the reference (#116)', { timeout: 600_000 }, () => {
  it('gives the lines of every view of the corpus and the examples as the reference does, with and without boxes hidden', () => {
    const all = workspaces()
    let views = 0
    let hiddenViews = 0
    let lines = 0
    const seen = { lifted: 0, flow: 0, communication: 0, labelled: 0, technology: 0, keyword: 0, uml: 0, sysml: 0, junctionEnd: 0 }
    for (const [n, { name, workspace }] of all.entries()) {
      const pick = seeded(n + 1)
      for (const viewId of viewsOf(workspace)) {
        const opened = openView(workspace, viewId)
        const expected = byModel(opened, viewId, new Set())
        const actual = byCore(opened, viewId, new Set())
        const difference = firstDifference(actual, expected)
        if (difference) expect.fail(`${name} ${viewId}: ${difference}`)
        expect(actual).toEqual(expected)
        views++
        if (Array.isArray(expected)) {
          lines += expected.length
          for (const line of expected as Record<string, unknown>[]) {
            if (line.lifted) seen.lifted++
            if (typeof line.id === 'string' && line.id.startsWith('flow ')) seen.flow++
            if (line.label !== undefined) seen.labelled++
            if (line.uml !== undefined) seen.uml++
            if (line.sysml !== undefined) seen.sysml++
            if (typeof line.id === 'string' && line.id.startsWith('flow ') && line.uml !== undefined) seen.communication++
            if (typeof line.label === 'string' && / \[.*\]$/.test(line.label)) seen.technology++
            if (typeof line.label === 'string' && line.label.includes('«')) seen.keyword++
            if ((line.sysml as { metaclass?: string } | undefined)?.metaclass === 'EndFeatureMembership') seen.junctionEnd++
          }
        }
        // Some of its boxes hidden (J12): about one in three, on one view in four.
        const view = opened.views.find((v) => v.id === viewId)
        if (!view || pick() >= 0.25) continue
        const hidden = new Set(Object.keys(view.positions).filter(() => pick() < 0.3))
        if (hidden.size === 0) continue
        const [actualHidden, expectedHidden] = [byCore(opened, viewId, hidden), byModel(opened, viewId, hidden)]
        const without = firstDifference(actualHidden, expectedHidden)
        if (without) expect.fail(`${name} ${viewId} with ${[...hidden].join(', ')} hidden: ${without}`)
        expect(actualHidden).toEqual(expectedHidden)
        hiddenViews++
      }
    }
    console.log('lines of views:', { workspaces: all.length, views, hiddenViews, lines, ...seen })
    // The corpus is recorded on every run: with none, nothing was compared.
    expect(all.length).toBeGreaterThan(1000)
    expect(views).toBeGreaterThan(10_000)
    expect(hiddenViews).toBeGreaterThan(1000)
    // The corpus draws no junction's line to an end (counted all the same): the crafted case below does.
    for (const [what, count] of Object.entries(seen)) if (what !== 'junctionEnd') expect(count, what).toBeGreaterThan(50)
  })

  it('says what crafted lines of UML and SysML say as the reference does, a junction’s flows on its lines to its ends among them', () => {
    // The corpus draws no junction's line to an end, and few of these words: each by hand.
    const lines: Record<string, unknown>[] = [
      { label: 'Uses', technology: 'HTTPS' },
      { label: '', technology: '' },
      { technology: 'gRPC' },
      { label: 'x', uml: { metaclass: 'Extend', extensionPoint: 'Discount' } },
      { label: 'x', uml: { metaclass: 'Extend' } },
      { uml: { metaclass: 'Include' }, technology: 'T' },
      { uml: { metaclass: 'PackageImport', visibility: 'private' } },
      { uml: { metaclass: 'PackageImport' } },
      { uml: { metaclass: 'Connector', kind: 'delegation' } },
      { label: 'owns', uml: { metaclass: 'Link', association: 'Owns' } },
      { label: 'owns', uml: { metaclass: 'Link', association: '' } },
      { label: 'plain', uml: { metaclass: 'Association' }, sysml: { metaclass: 'Satisfy' } },
      { label: 'r', sysml: { metaclass: 'Satisfy' } },
      { sysml: { metaclass: 'Require', multiplicity: '0..*' } },
      { sysml: { metaclass: 'Assume', multiplicity: 2 } },
      { sysml: { metaclass: 'Verify', multiplicity: '1' } },
      { label: 'torque', sysml: { metaclass: 'AllocationUsage', type: 'LogicalToPhysical' } },
      { label: '', sysml: { metaclass: 'AllocationUsage' } },
      { sysml: { metaclass: 'AllocationUsage', type: 'T' }, technology: 'CAN' },
      { label: 'd', sysml: { metaclass: 'AllocationDefinition' } },
      { label: 'hose', sysml: { metaclass: 'InterfaceUsage', type: 'FuelLine', item: 'Fuel', flows: [{ kind: 'flow', name: 'f', type: 'FF', item: 'Fuel' }, { kind: 'message', item: 'Ping' }] } },
      { sysml: { metaclass: 'ConnectionUsage' } },
      { label: '', sysml: { metaclass: 'ConnectionUsage', type: 'C' } },
      { sysml: { metaclass: 'BindingConnectorAsUsage' } },
      { label: 'sf', sysml: { metaclass: 'SuccessionFlowUsage', item: 'Water' } },
      { label: 'fl', sysml: { metaclass: 'FlowUsage', flows: [{ kind: 'flow' }, {}] } },
      { label: 'ghost', sysml: { metaclass: 'FlowUsage', flows: [{ name: null }] } },
      { label: 'ends', sysml: { metaclass: 'Succession' } },
    ]
    const junctionEnds: Record<string, unknown>[] = [
      { from: 'j', to: 'a', label: 's', sysml: { metaclass: 'EndFeatureMembership', multiplicity: '1', targetChain: 'a.x' } },
      { from: 'j', to: 'b', label: 'd', sysml: { metaclass: 'EndFeatureMembership' } },
      { from: 'j', to: 'c', sysml: { metaclass: 'EndFeatureMembership', multiplicity: '0..1', flows: [] } },
      { from: 'k', to: 'a', label: 's', sysml: { metaclass: 'EndFeatureMembership' } },
      { from: 'a', to: 'b', label: '', sysml: { metaclass: 'EndFeatureMembership' } },
    ]
    const box = (id: string, sysml?: unknown) => ({ id, kind: 'container', name: id.toUpperCase(), ...(sysml !== undefined && { sysml }) })
    const ws = {
      model: {
        objects: [
          box('a'),
          box('b'),
          box('c'),
          box('j', {
            metaclass: 'InterfaceUsage',
            flows: [
              { kind: 'flow', name: 'fuel', item: 'Fuel', from: 's', to: 'd', text: 'Fuel' },
              { kind: 'flow', item: 'Air', from: 'd', to: 's', isReversed: false },
              { kind: 'flow', from: 'x', to: 'y' },
            ],
          }),
          box('k', { metaclass: 'PartUsage' }),
        ],
        connections: [
          ...lines.map((line, i) => ({ id: `c${i + 1}`, from: i % 2 ? 'a' : 'b', to: i % 2 ? 'b' : 'a', ...line })),
          ...junctionEnds.map((line, i) => ({ id: `e${i + 1}`, ...line })),
        ],
      },
      views: [
        {
          id: 'root',
          positions: Object.fromEntries(['a', 'b', 'c', 'j', 'k'].map((id, i) => [id, { x: i * 300, y: 0 }])),
          connections: [...lines.map((_, i) => `c${i + 1}`), ...junctionEnds.map((_, i) => `e${i + 1}`)],
        },
      ],
    } as unknown as Workspace
    for (const hidden of [new Set<string>(), new Set(['a']), new Set(['j', 'c'])]) {
      const expected = byModel(ws, 'root', hidden)
      expect(byCore(ws, 'root', hidden)).toEqual(expected)
    }
    expect((byModel(ws, 'root', new Set()) as unknown[]).length).toBe(lines.length + junctionEnds.length)
  })

    it('refuses a view that is not there, as the reference throws', () => {
    const ws = EXAMPLES[0]!.build(EXAMPLES[0]!.edition)
    expect(byModel(ws, 'nowhere', new Set())).toEqual({ threw: 'linesOfView: no view nowhere' })
    expect(byCore(ws, 'nowhere', new Set())).toEqual({ threw: 'linesOfView: no view nowhere' })
  })
})
