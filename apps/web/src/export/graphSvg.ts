import type { ElementKind } from '@drillgram/model'
import { KIND_LABEL } from '../components/canvas/kinds'
import { COLOURS } from './palette'
import { SANS, escapeXml, kindIcon, svgArrow, svgNumber as n, svgText as text, truncate } from './svg'
import type { SvgOptions } from './svg'

// The model as a force-directed graph (J98), as a picture of its own: what the graph's dialog
// (ModelGraph.vue) shows, where the simulation put it. Node sizes and where an edge meets a node
// are worked out here for both, so the dialog and the file draw the same.

export interface GraphPictureNode {
  id: string
  /** Its middle. */
  x: number
  y: number
  name: string
  /** Its kind and technology as a card says them: "Container: Go". */
  type: string
  kind: ElementKind
  external: boolean
}

export interface GraphPictureEdge {
  type: 'connection' | 'partOf' | 'deployedIn'
  from: string
  to: string
  /** A connection's label and technology: "Reads from [SQL]". */
  label?: string
}

export interface GraphPicture {
  title: string
  nodes: readonly GraphPictureNode[]
  edges: readonly GraphPictureEdge[]
}

export const GRAPH_FONT = { name: `600 13px ${SANS}`, type: `400 11px ${SANS}`, label: `500 11px ${SANS}`, title: `600 16px ${SANS}`, small: `400 12px ${SANS}` }
/** A node: room for an icon at the left, its name over its type. */
const NODE = { height: 44, icon: 28, padX: 10, most: 220, least: 96 }

/** The size of a node for its name and type. */
export function graphNodeSize(node: { name: string; type: string }, measure: SvgOptions['measure']): { width: number; height: number } {
  const words = Math.max(measure(node.name, GRAPH_FONT.name), measure(node.type, GRAPH_FONT.type))
  return { width: Math.round(Math.min(NODE.most, Math.max(NODE.least, words + NODE.icon + 2 * NODE.padX))), height: NODE.height }
}

/** Where the line from the middle of one box to the middle of another leaves the first's outline. */
function onOutline(from: { x: number; y: number; width: number; height: number }, to: { x: number; y: number }) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return { x: from.x, y: from.y }
  const scale = Math.min(dx === 0 ? Infinity : from.width / 2 / Math.abs(dx), dy === 0 ? Infinity : from.height / 2 / Math.abs(dy))
  return { x: from.x + dx * scale, y: from.y + dy * scale }
}

/** The ends of an edge on the outlines of its nodes, a little short of the target for the arrow. */
export function graphEdgeEnds(
  from: { x: number; y: number; width: number; height: number },
  to: { x: number; y: number; width: number; height: number },
): { x1: number; y1: number; x2: number; y2: number } {
  const start = onOutline(from, to)
  const end = onOutline(to, from)
  return { x1: start.x, y1: start.y, x2: end.x, y2: end.y }
}

/** How each kind of edge is drawn, on the canvas (`ModelGraph.vue`) and in the file. */
export const GRAPH_EDGE_LOOK = {
  connection: { width: 1.5, dashes: undefined, words: 'Connection' },
  partOf: { width: 1, dashes: '2 3', words: 'Part of' },
  deployedIn: { width: 1, dashes: '6 4', words: 'Deployed in' },
} as const

const MARGIN = 32
const GAP = 24

/** The graph as a standalone SVG document, with its title and a key. */
export function graphSvg(picture: GraphPicture, options: SvgOptions): string {
  const { measure } = options
  const sized = picture.nodes.map((node) => ({ ...node, ...graphNodeSize(node, measure) }))
  const byId = new Map(sized.map((node) => [node.id, node]))
  const titleWidth = measure(picture.title, GRAPH_FONT.title)
  if (sized.length === 0) {
    const width = Math.ceil(titleWidth + 2 * MARGIN)
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${2 * MARGIN + 20}" viewBox="0 0 ${width} ${2 * MARGIN + 20}" role="img" text-rendering="geometricPrecision">`,
      `<rect width="100%" height="100%" fill="${COLOURS.canvas}"/>`,
      text({ x: MARGIN, y: MARGIN + 10, text: picture.title, font: GRAPH_FONT.title, size: 16, weight: 600, fill: COLOURS.foreground, anchor: 'start' }),
      '</svg>',
    ].join('\n')
  }
  const left = Math.min(...sized.map((node) => node.x - node.width / 2))
  const right = Math.max(...sized.map((node) => node.x + node.width / 2))
  const top = Math.min(...sized.map((node) => node.y - node.height / 2))
  const bottom = Math.max(...sized.map((node) => node.y + node.height / 2))

  const kinds = [...new Set(sized.map((node) => node.kind))]
  const edgeKinds = (['connection', 'partOf', 'deployedIn'] as const).filter((type) => picture.edges.some((edge) => edge.type === type))
  const keyRows = [...kinds.map((kind) => KIND_LABEL[kind]), ...edgeKinds.map((type) => GRAPH_EDGE_LOOK[type].words)]
  const keyWidth = Math.ceil(Math.max(...keyRows.map((row) => measure(row, GRAPH_FONT.small))) + 28 + 24)
  const keyHeight = 30 + keyRows.length * 22

  const diagramTop = MARGIN + 20 + GAP
  const width = Math.ceil(Math.max(right - left, titleWidth, keyWidth) + 2 * MARGIN)
  const height = Math.ceil(diagramTop + (bottom - top) + GAP + keyHeight + MARGIN)
  const shift = `translate(${n(MARGIN - left)} ${n(diagramTop - top)})`

  const edges = picture.edges.flatMap((edge) => {
    const from = byId.get(edge.from)
    const to = byId.get(edge.to)
    if (!from || !to) return []
    const look = GRAPH_EDGE_LOOK[edge.type]
    const { x1, y1, x2, y2 } = graphEdgeEnds(from, to)
    const line = `<path data-edge="${edge.type}" d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" fill="none" stroke="${COLOURS['muted-foreground']}" stroke-width="${look.width}"${look.dashes ? ` stroke-dasharray="${look.dashes}"` : ''}${edge.type === 'connection' ? ' marker-end="url(#graph-arrow)"' : ' stroke-opacity="0.7"'}/>`
    if (!edge.label) return [line]
    const labelWidth = measure(edge.label, GRAPH_FONT.label) + 10
    const mid = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }
    return [
      line,
      `<rect x="${n(mid.x - labelWidth / 2)}" y="${n(mid.y - 9)}" width="${n(labelWidth)}" height="18" rx="4" fill="${COLOURS.canvas}" fill-opacity="0.9"/>`,
      text({ x: mid.x, y: mid.y, text: edge.label, font: GRAPH_FONT.label, size: 11, weight: 500, fill: COLOURS.foreground }),
    ]
  })
  const nodes = sized.map((node) => {
    const x = node.x - node.width / 2
    const y = node.y - node.height / 2
    const colour = COLOURS[`kind-${node.kind}`]
    const words = node.width - NODE.icon - 2 * NODE.padX
    return [
      `<g data-node="${escapeXml(node.id)}">`,
      `<rect x="${n(x + 0.5)}" y="${n(y + 0.5)}" width="${node.width - 1}" height="${node.height - 1}" rx="10" fill="${node.external ? COLOURS.muted : COLOURS.card}" stroke="${node.external ? COLOURS['muted-foreground'] : colour}" stroke-width="1.5"${node.external ? ' stroke-dasharray="4 3"' : ''}/>`,
      kindIcon(node.kind, x + NODE.padX, node.y - 8, 16, colour),
      text({ x: x + NODE.padX + NODE.icon, y: node.y - 8, text: truncate(node.name, words, GRAPH_FONT.name, measure), font: GRAPH_FONT.name, size: 13, weight: 600, fill: COLOURS.foreground, anchor: 'start' }),
      text({ x: x + NODE.padX + NODE.icon, y: node.y + 9, text: truncate(node.type, words, GRAPH_FONT.type, measure), font: GRAPH_FONT.type, size: 11, weight: 400, fill: COLOURS['muted-foreground'], anchor: 'start' }),
      '</g>',
    ].join('')
  })
  const keyTop = diagramTop + (bottom - top) + GAP
  const key = [
    `<rect x="${MARGIN + 0.5}" y="${n(keyTop + 0.5)}" width="${keyWidth - 1}" height="${keyHeight - 1}" rx="14" fill="${COLOURS.popover}" stroke="${COLOURS.border}"/>`,
    text({ x: MARGIN + 12, y: keyTop + 16, text: 'KEY', font: GRAPH_FONT.small, size: 12, weight: 500, fill: COLOURS['muted-foreground'], anchor: 'start' }),
    ...kinds.map((kind, i) => kindIcon(kind, MARGIN + 12, keyTop + 30 + i * 22, 14, COLOURS[`kind-${kind}`])),
    ...edgeKinds.map((type, i) => {
      const look = GRAPH_EDGE_LOOK[type]
      const y = keyTop + 37 + (kinds.length + i) * 22
      return `<path d="M${MARGIN + 12} ${y}h16" stroke="${COLOURS['muted-foreground']}" stroke-width="${look.width}"${look.dashes ? ` stroke-dasharray="${look.dashes}"` : ''}/>`
    }),
    ...keyRows.map((row, i) => text({ x: MARGIN + 40, y: keyTop + 37 + i * 22, text: row, font: GRAPH_FONT.small, size: 12, weight: 400, fill: COLOURS.foreground, anchor: 'start' })),
  ]
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" text-rendering="geometricPrecision">`,
    `<title>${escapeXml(picture.title)}</title>`,
    `<defs>${svgArrow('graph-arrow', COLOURS['muted-foreground'])}</defs>`,
    `<rect width="${width}" height="${height}" fill="${COLOURS.canvas}"/>`,
    text({ x: MARGIN, y: MARGIN + 10, text: picture.title, font: GRAPH_FONT.title, size: 16, weight: 600, fill: COLOURS.foreground, anchor: 'start' }),
    `<g transform="${shift}">`,
    ...edges,
    ...nodes,
    '</g>',
    ...key,
    '</svg>',
  ].join('\n')
}
