// The model's graph as its dialog draws it (J98), in the core against the web's own: `modelGraph` of
// `session_editor`, each box with its size, what each edge says, the key and what the layout is asked
// (apps/web session/modelGraph.ts, which ModelGraph.vue draws), as JSON text; and `graph_layout`, which asks
// no session, against the model's `forceLayout` to the pixel, with the ends of the lines (`graphEdgeEnds`).
// On workspaces of the corpus and on graphs by seed (#119, #105). And the files the dialog saves (`graphFile`), to
// the letter, on the corpus's workspaces with more said of their boxes.
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { forceLayout, modelGraph } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { graphEdgeEnds } from '../../../../apps/web/src/export/graphSvg'
import { graphDrawn, graphFile } from '../../../../apps/web/src/session/modelGraph'
import type { GraphDrawn, GraphPlaces } from '../../../../apps/web/src/session/modelGraph'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { among, drawnFor, seeded } from './byName'
import type { Random } from './byName'
import { clientCounting, coreMeasured, referenceMeasure } from './coreMeasure'
import type { CoreMeasured } from './coreMeasure'
import { corpusCases, namesAlone } from './corpus'
import { NAMES, one, told, workspaces } from './exportWorlds'

let core: Core
let measured: CoreMeasured

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  measured = coreMeasured(core)
})

type Layout = GraphDrawn['layout']

/** What the web draws of a layout: the places in the order of the nodes, the ends of each line. */
function laidOnTheWeb(layout: Layout) {
  const at = forceLayout(layout)
  const box = new Map(layout.nodes.map((node) => [node.id, { ...at[node.id]!, width: node.width!, height: node.height! }]))
  return {
    places: layout.nodes.map(({ id }) => at[id]!),
    lines: layout.links.map(({ from, to }) => {
      const [a, b] = [box.get(from), box.get(to)]
      return a && b ? graphEdgeEnds(a, b) : null
    }),
  }
}

/** The first difference of the core's layout, if any. */
function laidOtherwise(layout: Layout): string | undefined {
  const [ours, theirs] = [core.graphLayout(layout), laidOnTheWeb(layout)]
  return JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys')
}

/** Half of what ran on 2026-12-29 (GRAPH_COUNTS=<file> writes it there). */
const FLOORS = { graphs: 1200, nodes: 155000, connection: 1400, partOf: 950, deployedIn: 8, external: 29, says: 640, laid: 500 }

const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!

/** A graph at random: loose nodes and clusters, a link twice, one to itself or to no node. */
function graph(random: Random, most: number): Layout {
  const count = Math.floor(random() * most)
  const id = (i: number) => `n${i}`
  const nodes = Array.from({ length: count }, (_, i) => ({ id: id(i), width: Math.round(96 + random() * 124), height: pick(random, [44, 44, 80]) }))
  const far = pick(random, [2, 5, most])
  const links = Array.from({ length: Math.floor(random() * count * pick(random, [0.5, 1, 2])) }, () => {
    const from = Math.floor(random() * count)
    const to = random() < 0.05 ? count : Math.max(0, Math.min(count, from + Math.floor((random() - 0.5) * 2 * far)))
    return { from: id(from), to: id(to), length: pick(random, [40, 60, 100]) }
  })
  return { nodes, links, seed: pick(random, [1, 1, 7, 4294967295]) }
}

describe('the graph of the model (J98, #119)', () => {
  it('is drawn and laid out as the web does it, on workspaces of the corpus', () => {
    const client = clientCounting(measured).measure
    const measure = referenceMeasure(core, measured, client)
    const counts = { graphs: 0, nodes: 0, connection: 0, partOf: 0, deployedIn: 0, external: 0, says: 0, laid: 0 }
    const seen = new Set<string>()
    const laid = new Set<string>()
    for (const { file, line } of corpusCases()) {
      if (namesAlone(file)) continue
      const name = line.slice(0, line.lastIndexOf(',"event":'))
      if (seen.has(name)) continue
      seen.add(name)
      // Few hold a deployment: those are all taken, of the others a part.
      if (!line.includes('"deploymentNode"') && !among(name, 0.2)) continue
      const { workspace } = JSON.parse(line) as { workspace: Workspace }
      const handle = core.sessions.open({ base: workspace })
      if (typeof handle !== 'number') continue
      try {
        const ours = core.sessions.modelGraph(handle, client)
        const theirs = graphDrawn(modelGraph(workspace), measure)
        if (JSON.stringify(ours) !== JSON.stringify(theirs)) expect.fail(`${file}: ${canonical(ours) === canonical(theirs) ? 'the order of keys' : firstDifference(ours, theirs)}`)
        counts.graphs++
        counts.nodes += theirs.nodes.length
        counts.external += theirs.nodes.filter((node) => node.external).length
        for (const edge of theirs.edges) {
          counts[edge.type]++
          if (edge.says !== '') counts.says++
        }
        // Many workspaces are one graph with other words in it; a large one takes the forces long.
        const key = JSON.stringify(theirs.layout)
        if (theirs.nodes.length > 60 || laid.has(key)) continue
        laid.add(key)
        const difference = laidOtherwise(theirs.layout)
        if (difference) expect.fail(`${file}, laid out: ${difference}`)
        counts.laid++
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['GRAPH_COUNTS']) writeFileSync(process.env['GRAPH_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThan(floor)
    expect(core.sessions.kept()).toBe(0)
  })

  it('is laid out to the pixel as the web lays it out, on graphs by seed', () => {
    const random = seeded(98)
    for (let run = 0; run < 150; run++) {
      const layout = graph(random, 40)
      const difference = laidOtherwise(layout)
      if (difference) expect.fail(`run ${run}, ${layout.nodes.length} nodes, ${layout.links.length} links: ${difference}`)
    }
    const large = { nodes: Array.from({ length: 160 }, (_, i) => ({ id: `n${i}`, width: 140, height: 44 })), links: Array.from({ length: 200 }, (_, i) => ({ from: `n${i % 160}`, to: `n${(i * 7 + 3) % 160}`, length: 100 })), seed: 1 }
    expect(laidOtherwise(large)).toBeUndefined()
  })

  it('has nothing to lay out of an empty model, and says of a request that it is none', () => {
    expect(core.graphLayout({ nodes: [], links: [] })).toEqual({ places: [], lines: [] })
    expect(() => core.graphLayout({} as never)).toThrow('the request is no graph')
  })
})

describe('the files of the graph (J98, #119)', () => {
  /** Half of what ran on 2026-12-30 (GRAPH_FILE_COUNTS=<file> writes it there). */
  const FLOORS = { graphs: 970, named: 760, unplaced: 170, cut: 60000, external: 11000, connection: 1000, partOf: 21000, deployedIn: 7, says: 670 }

  it('are those the web saves, to the letter, wherever the boxes stand', () => {
    const client = clientCounting(measured).measure
    const measure = referenceMeasure(core, measured, client)
    const counts = { graphs: 0, named: 0, unplaced: 0, cut: 0, external: 0, connection: 0, partOf: 0, deployedIn: 0, says: 0 }
    for (const { file, name, ws } of workspaces(1)) {
      // Few hold a deployment: those are all taken, of the others a part.
      if (!name.includes('"deploymentNode"') && !among(name, 0.15)) continue
      const random = drawnFor(`graph ${name}`)
      const handle = core.sessions.open({ base: told(ws, random) })
      if (typeof handle !== 'number') continue
      try {
        const called = random() < 0.8 ? one(random, NAMES) : undefined
        if (called !== undefined) core.sessions.set(handle, { name: called })
        const { workspace, name: title } = core.sessions.shown(handle)
        const theirs = modelGraph(workspace)
        // Whole px as the layout says them, or any; boxes over each other; some without a place.
        const [far, whole, all] = [one(random, [0, 300, 5000]), random() < 0.5, random() < 0.7]
        const along = () => (random() - 0.5) * far
        const places: GraphPlaces = Object.fromEntries(
          theirs.nodes.filter(() => all || random() < 0.8).map(({ id }) => [id, whole ? { x: Math.round(along()), y: Math.round(along()) } : { x: along(), y: along() }]),
        )
        for (const format of ['svg', 'png', 'json'] as const) {
          const ours = core.sessions.graphFile(handle, { format, ...(format !== 'json' && { places }) }, client)
          const web = graphFile(format, called ?? title, theirs, places, measure)
          if (JSON.stringify(ours) !== JSON.stringify(web)) expect.fail(`${file}, ${format}: ${firstDifference(ours, web)}`)
          if (format !== 'svg') continue
          const has = (pattern: RegExp) => [...web.text.matchAll(pattern)].length
          counts.graphs++
          if (called !== undefined) counts.named++
          if (Object.keys(places).length < theirs.nodes.length) counts.unplaced++
          counts.cut += has(/…<\/text>/g)
          counts.external += has(/ stroke-dasharray="4 3"/g)
          for (const type of ['connection', 'partOf', 'deployedIn'] as const) counts[type] += has(new RegExp(`data-edge="${type}"`, 'g'))
          counts.says += has(/ fill-opacity="0.9"/g)
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['GRAPH_FILE_COUNTS']) writeFileSync(process.env['GRAPH_FILE_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThanOrEqual(floor)
    expect(core.sessions.kept()).toBe(0)
  })

  it('are its title alone where no box has a place, and none in another format', () => {
    const handle = core.sessions.open({}) as number
    try {
      core.sessions.set(handle, { name: 'Büro & Co.' })
      const web = (format: 'svg' | 'json') => graphFile(format, 'Büro & Co.', { nodes: [], edges: [] }, {}, referenceMeasure(core, measured, () => []))
      for (const format of ['svg', 'json'] as const) expect(core.sessions.graphFile(handle, { format })).toEqual(web(format))
      expect(core.sessions.graphFile(handle, { format: 'pdf' as never })).toEqual({ refused: 'The graph is saved as svg, png or json.' })
      expect(core.sessions.graphFile(handle, { format: 'svg', places: { a: { x: 1 } } as never })).toEqual({ refused: 'A place is {x, y}, by the id of its box.' })
    } finally {
      core.sessions.free(handle)
    }
  })
})
