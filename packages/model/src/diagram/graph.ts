import type { ElementKind } from './model'
import { boxesIn } from './usages'
import { deployedIn, isDeploymentNode, isStickyNote } from './workspace'
import type { Workspace } from './workspace'

// Other views of the model (J98), as the book's chapter 12 says: "alternative visualisations".
// The model is a directed graph and every diagram a part of it; here it is the whole graph, for
// a force-directed drawing and for a graph database, and the tree of what stands in what. Derived
// from the workspace every time, never stored.

/** A box of the model as a node of its graph: what it says, and the box it is in. */
export interface GraphNode {
  id: string
  name: string
  kind: ElementKind
  technology?: string
  description?: string
  /** Not ours (c4model.com: a person or software system outside the team). */
  external?: true
  /** The box it is a part of. */
  parent?: string
}

/**
 * An edge of the model's graph: a connection (from source to target), a part to the box it is in
 * (`partOf`), or a container or software system to the deployment node it is deployed in
 * (`deployedIn`, J83).
 */
export type GraphEdge =
  | { type: 'connection'; id: string; from: string; to: string; label?: string; technology?: string }
  | { type: 'partOf'; from: string; to: string }
  | { type: 'deployedIn'; from: string; to: string }

/** The whole model as nodes and edges. */
export interface ModelGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/**
 * Every box of the model (no sticky note: it says something about a diagram) as a node, in the
 * model's order; every connection as an edge, then each part to its box, then what is deployed to
 * its node.
 */
export function modelGraph(ws: Workspace): ModelGraph {
  const boxes = ws.model.objects.filter((o) => !isStickyNote(o))
  const known = new Set(boxes.map((o) => o.id))
  const nodes = boxes.map(
    (o): GraphNode => ({
      id: o.id,
      name: o.name,
      kind: o.kind,
      ...(o.technology && { technology: o.technology }),
      ...(o.description && { description: o.description }),
      ...(o.external && { external: true as const }),
      ...(o.parent !== undefined && known.has(o.parent) && { parent: o.parent }),
    }),
  )
  const connections = ws.model.connections
    .filter((c) => known.has(c.from) && known.has(c.to))
    .map(
      (c): GraphEdge => ({
        type: 'connection',
        id: c.id,
        from: c.from,
        to: c.to,
        ...(c.label && { label: c.label }),
        ...(c.technology && { technology: c.technology }),
      }),
    )
  const parts = nodes.flatMap((node): GraphEdge[] => (node.parent === undefined ? [] : [{ type: 'partOf', from: node.id, to: node.parent }]))
  const deployed = boxes
    .filter((node) => isDeploymentNode(node))
    .flatMap((node) => boxes.filter((o) => deployedIn(ws, node.id, o.id)).map((o): GraphEdge => ({ type: 'deployedIn', from: o.id, to: node.id })))
  return { nodes, edges: [...connections, ...parts, ...deployed] }
}

/** A line of the model's tree: a box, and the boxes in it. */
export interface TreeLine {
  id: string
  /** It is deployed in the node above it, not a part of it (J83). It has no lines under it here. */
  deployed?: true
  children: TreeLine[]
}

/**
 * The model as a tree: the boxes that stand in no other, and under each box the boxes in it
 * (`boxesIn`, as the dependency matrix has them), so under a deployment node also what is
 * deployed in it. A box deployed in a node stands there too, as a line of its own without its
 * parts: they are under it where it is a part.
 */
export function modelTree(ws: Workspace): TreeLine[] {
  const linesIn = (scope: string | undefined, seen: ReadonlySet<string>): TreeLine[] =>
    boxesIn(ws, scope).flatMap((id): TreeLine[] => {
      if (seen.has(id)) return []
      const object = ws.model.objects.find((o) => o.id === id)
      if (scope !== undefined && object?.parent !== scope) return [{ id, deployed: true, children: [] }]
      return [{ id, children: linesIn(id, new Set([...seen, id])) }]
    })
  return linesIn(undefined, new Set())
}
