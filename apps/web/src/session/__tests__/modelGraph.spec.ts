import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, connect, emptyWorkspace, modelGraph } from '@drillgram/model'
import { graphDrawn } from '../modelGraph'

/** Ten px a letter. */
const measure = (text: string) => text.length * 10

describe('the graph of the model as its dialog draws it (J98)', () => {
  it('has no key and nothing to lay out of an empty model', () => {
    expect(graphDrawn(modelGraph(emptyWorkspace()), measure)).toEqual({ nodes: [], edges: [], key: { kinds: [], edges: [] }, layout: { nodes: [], links: [], seed: 1 } })
  })

  it('says what a box is as its card does, a plain box by its kind, each as large as its words', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Ideas')
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Payments', { external: true })
    ws = addObject(ws, ROOT_VIEW_ID, 'container', 'A name far longer than a node of the graph is')
    const { nodes, key, layout } = graphDrawn(modelGraph(ws), measure)
    expect(nodes.map(({ type, width, height }) => ({ type, width, height }))).toEqual([
      { type: 'Box', width: 98, height: 44 },
      { type: 'External system', width: 198, height: 44 },
      { type: 'Container', width: 220, height: 44 },
    ])
    expect(key.kinds).toEqual([{ kind: 'box', label: 'Box' }, { kind: 'softwareSystem', label: 'Software System' }, { kind: 'container', label: 'Container' }])
    expect(layout.nodes[1]).toEqual({ id: 'Payments', width: 198, height: 44 })
  })

  it('says what a connection says, and how long each kind of edge likes to be', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'A')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'B')
    ws = connect(ws, ROOT_VIEW_ID, ws.model.objects[0]!.id, ws.model.objects[1]!.id)
    const graph = modelGraph(ws)
    const [connection] = graph.edges
    const { edges, key, layout } = graphDrawn(
      { ...graph, edges: [{ ...connection!, label: 'Reads', technology: 'SQL' } as typeof connection & object, { ...connection!, technology: 'SQL' } as typeof connection & object, connection!, { type: 'partOf', from: 'A', to: 'B' }, { type: 'deployedIn', from: 'A', to: 'B' }] },
      measure,
    )
    expect(edges.map(({ says }) => says)).toEqual(['Reads [SQL]', '[SQL]', '', '', ''])
    expect(layout.links.map(({ length }) => length)).toEqual([100, 100, 100, 40, 60])
    expect(key.edges).toEqual([
      { type: 'connection', label: 'Connection', width: 1.5 },
      { type: 'partOf', label: 'Part of', width: 1, dashes: '2 3' },
      { type: 'deployedIn', label: 'Deployed in', width: 1, dashes: '6 4' },
    ])
  })
})
