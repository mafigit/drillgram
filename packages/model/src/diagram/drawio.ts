import type { Diagram } from './model'
import { keptAsDrawnText } from './svgDrawing'

// A draw.io diagram (J182): what tells one, and what its import says. The reader itself
// (`drawioRead.ts`, on fast-xml-parser) runs in a worker of its own, so the page's bundle stays
// without it.

/** The format as the import menu names it. Read only, and by its own import. */
export const drawioFormat = { id: 'drawio', name: 'draw.io' }

/** What a diagram of draw.io held that the import leaves out. */
export interface DrawioLeft {
  /** The pages after the first, by their names. */
  pages?: string[]
  /** Edges that join nothing and run through no points. */
  arrow?: number
  /** Containers round nothing that comes in. */
  frame?: number
  /** Edges to a container that is a frame, kept as drawn: a frame takes no connection. */
  toFrame?: number
  /** Pictures given by their address (draw.io's libraries, the web): the import fetches nothing. */
  linked?: number
  /** Edges with no arrowhead at either end, drawn with one. */
  open?: number
  /** The looks of boxes Drillgram has no place for: outline colours, dashed outlines, text colours, rotations, gradients. */
  outline?: number
  dashedOutline?: number
  textColour?: number
  rotated?: number
  gradient?: number
}

/** A diagram of draw.io read for the import: the diagram of its first page, and what it left out. */
export interface DrawioRead {
  diagram: Diagram
  left: DrawioLeft
}

/**
 * Whether a text is a file of draw.io (`<mxfile>`), a model of its (`<mxGraphModel>`, as draw.io
 * copies one) or a picture of its that holds its file (`.drawio.svg`: `<svg content="&lt;mxfile …">`),
 * by its first element.
 */
export function isDrawioText(text: string): boolean {
  const start = text
    .trimStart()
    .replace(/^<\?xml[^>]*\?>\s*/, '')
    .replace(/^(?:(?:<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>)\s*)*/i, '')
  if (/^<(?:mxfile|mxGraphModel)[\s>/]/.test(start)) return true
  const svg = /^<svg\b[^>]*>/.exec(start)
  return svg !== null && /\scontent\s*=\s*(["'])\s*&lt;mxfile[\s&/]/.test(svg[0])
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const listed = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

/** What an import of a diagram of draw.io brought and what it left out, in words. */
export function drawioReportText(read: DrawioRead): string {
  const { diagram, left } = read
  const came = listed([
    counted(diagram.elements.length, 'box', 'boxes'),
    ...(diagram.relationships.length > 0 ? [counted(diagram.relationships.length, 'connection', 'connections')] : []),
    ...((diagram.frames?.length ?? 0) > 0 ? [counted(diagram.frames!.length, 'frame', 'frames')] : []),
  ])
  const out = [
    ...(left.pages?.length ? [`${counted(left.pages.length, 'other page', 'other pages')} (${listed(left.pages.map((name) => `"${name}"`))})`] : []),
    ...(left.arrow ? [counted(left.arrow, 'edge that joins nothing', 'edges that join nothing')] : []),
    ...(left.frame ? [counted(left.frame, 'empty container', 'empty containers')] : []),
    ...(left.open ? [`${counted(left.open, 'line without an arrowhead', 'lines without an arrowhead')}, drawn with one`] : []),
    ...(left.outline ? [counted(left.outline, 'outline colour', 'outline colours')] : []),
    ...(left.dashedOutline ? [counted(left.dashedOutline, 'dashed outline', 'dashed outlines')] : []),
    ...(left.textColour ? [counted(left.textColour, 'text colour', 'text colours')] : []),
    ...(left.rotated ? [counted(left.rotated, 'rotated shape', 'rotated shapes')] : []),
    ...(left.gradient ? [counted(left.gradient, 'gradient', 'gradients')] : []),
    ...(left.linked ? [counted(left.linked, 'picture given by address', 'pictures given by address')] : []),
    ...(left.toFrame ? [`${counted(left.toFrame, 'edge to a container', 'edges to a container')} (kept as drawn: a frame takes no connection)`] : []),
  ]
  const kept = keptAsDrawnText(diagram.elements.filter((element) => element.svg !== undefined).length)
  return `${came} came in, each where the diagram has it. ${kept}${out.length > 0 ? `Left out: ${listed(out)}.` : 'Nothing was left out.'}`
}
