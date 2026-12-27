import { ref } from 'vue'
import { ROOT_VIEW_ID, cardSize } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'

// A small picture of a workspace's Overview (J160): its cards as boxes and its lines, nothing
// else, kept in this browser by workspace as the editor shows it. Home draws the workspaces opened
// here with it, and the examples, which are built in the browser, with their own.

export interface Preview {
  width: number
  height: number
  /** Each card: x, y, width, height, from the top left corner of all of them. */
  boxes: [number, number, number, number][]
  /** Each line, from the middle of one card to the middle of the other. */
  lines: [number, number, number, number][]
}

/** At most this many cards and lines: a picture, not the diagram; the first ones placed. */
export const PREVIEW_BOXES = 60
export const PREVIEW_LINES = 90
/** At most this many workspaces are kept: the ones written last. */
const KEPT = 60
const KEY = 'drillgram.previews'

/** The part of the diagram's plane a picture is drawn in. */
export interface PreviewFrame {
  x: number
  y: number
  width: number
  height: number
}

/**
 * A diagram of a few cards is not blown up: the frame is at least as large as a small diagram's,
 * so one card stays card-sized beside the pictures of larger diagrams, in the middle.
 */
const SMALLEST = { width: 1800, height: 620 }

/** The frame of a preview: room around the cards, a tenth of its larger side. */
export function previewFrame({ width, height }: Preview): PreviewFrame {
  const room = Math.max(width, height) * 0.1
  const [w, h] = [Math.max(width + 2 * room, SMALLEST.width), Math.max(height + 2 * room, SMALLEST.height)]
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h }
}

/** The Overview of a workspace as a preview; none when nothing is on it. The core draws the same (packages/core/src/catalogue.rs), for the native apps. */
export function previewOfWorkspace(ws: Workspace): Preview | undefined {
  const view = ws.views.find((one) => one.id === ROOT_VIEW_ID)
  if (!view) return undefined
  const placed = Object.entries(view.positions).slice(0, PREVIEW_BOXES)
  if (placed.length === 0) return undefined
  const size = (id: string) => cardSize(view, id)
  const left = Math.min(...placed.map(([, at]) => at.x))
  const top = Math.min(...placed.map(([, at]) => at.y))
  const boxes = placed.map(([id, at]): [number, number, number, number] => [Math.round(at.x - left), Math.round(at.y - top), size(id).width, size(id).height])
  const middles = new Map(placed.map(([id], at) => [id, [boxes[at]![0] + boxes[at]![2] / 2, boxes[at]![1] + boxes[at]![3] / 2] as const]))
  const connections = new Map(ws.model.connections.map((one) => [one.id, one]))
  const lines: [number, number, number, number][] = []
  for (const id of view.connections) {
    if (lines.length >= PREVIEW_LINES) break
    const line = connections.get(id)
    const [from, to] = [line && middles.get(line.from), line && middles.get(line.to)]
    if (from && to) lines.push([Math.round(from[0]), Math.round(from[1]), Math.round(to[0]), Math.round(to[1])])
  }
  return { width: Math.max(...boxes.map(([x, , w]) => x + w)), height: Math.max(...boxes.map(([, y, , h]) => y + h)), boxes, lines }
}

function readAll(): Record<string, Preview> {
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown
    return typeof kept === 'object' && kept !== null ? (kept as Record<string, Preview>) : {}
  } catch {
    return {}
  }
}

/** Grows with each preview kept: a page that shows them draws them again (a copy's, J165). */
const keptCount = ref(0)

/** The preview kept for a workspace in this browser; none when it was never opened here. */
export function previewOf(workspace: string): Preview | undefined {
  void keptCount.value
  const one = readAll()[workspace]
  return one && Array.isArray(one.boxes) && Array.isArray(one.lines) ? one : undefined
}

/** Keeps a workspace's preview, the newest last; none forgets it. */
export function keepPreview(workspace: string, preview: Preview | undefined): void {
  const { [workspace]: _before, ...others } = readAll()
  const entries = Object.entries(others).slice(-(KEPT - 1))
  try {
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(preview ? [...entries, [workspace, preview]] : entries)))
    keptCount.value++
  } catch {
    // Storage full or refused: Home shows the canvas without a picture.
  }
}
