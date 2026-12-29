import type { ElementKind, ForceInput, GraphEdge, GraphNode, ModelGraph } from '@drillgram/model'
import { GRAPH_EDGE_LOOK, graphNodeSize } from '../export/graphSvg'
import { KIND_LABEL, cardType } from '../scene/kinds'

// The model's graph (J98) as its dialog draws it: each box as large as its words need, each connection with
// what it says, the key, and what the layout is asked. The core says the same (`session_editor`,
// packages/core/src/session/graph_view.rs), for the native apps, and lays it out (src/force_layout.rs).

/** How long each kind of edge likes to be between its boxes, in px: a part sits close to its box and what is deployed near its node, so a box and its parts draw as one cluster. */
const LINK_LENGTH: Record<GraphEdge['type'], number> = { connection: 100, partOf: 40, deployedIn: 60 }
/** The kinds of edge, in the order of the key. */
const EDGE_KINDS = ['connection', 'partOf', 'deployedIn'] as const

export interface GraphDrawn {
  /** Each box with what it is, as its card says it ("Container: Go"), and its size. */
  nodes: (GraphNode & { type: string; width: number; height: number })[]
  /** Each edge; a connection with its label and technology ("Reads from [SQL]"), '' for none. */
  edges: (GraphEdge & { says: string })[]
  /** The key: the kinds there are, in the order they are met, and the kinds of edge with how they are drawn. */
  key: { kinds: { kind: ElementKind; label: string }[]; edges: { type: GraphEdge['type']; label: string; width: number; dashes?: string }[] }
  /** What the layout is asked: the same model gives the same places. */
  layout: Required<Pick<ForceInput, 'nodes' | 'links' | 'seed'>>
}

const saysOf = (edge: GraphEdge): string => (edge.type === 'connection' ? [edge.label, edge.technology && `[${edge.technology}]`].filter(Boolean).join(' ') : '')

export function graphDrawn(graph: ModelGraph, measure: (text: string, font: string) => number): GraphDrawn {
  const nodes = graph.nodes.map((node) => {
    const type = cardType({ kind: node.kind, external: node.external === true, technology: node.technology }) || KIND_LABEL[node.kind]
    return { ...node, type, ...graphNodeSize({ name: node.name, type }, measure) }
  })
  return {
    nodes,
    edges: graph.edges.map((edge) => ({ ...edge, says: saysOf(edge) })),
    key: {
      kinds: [...new Set(graph.nodes.map((node) => node.kind))].map((kind) => ({ kind, label: KIND_LABEL[kind] })),
      edges: EDGE_KINDS.filter((type) => graph.edges.some((edge) => edge.type === type)).map((type) => {
        const { words, width, dashes } = GRAPH_EDGE_LOOK[type]
        return { type, label: words, width, ...(dashes !== undefined && { dashes }) }
      }),
    },
    layout: {
      nodes: nodes.map(({ id, width, height }) => ({ id, width, height })),
      links: graph.edges.map(({ type, from, to }) => ({ from, to, length: LINK_LENGTH[type] })),
      seed: 1,
    },
  }
}
