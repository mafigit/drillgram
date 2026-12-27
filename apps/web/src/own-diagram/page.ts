import { loadLayoutEngine } from 'tidy-layout'
import type { LayoutEngine } from 'tidy-layout'
import wasmUrl from 'tidy-layout/engine.wasm?url'
import type { Workspace } from '@drillgram/model'
import '../assets/main.css'
import { labelSize, textWidth } from '../components/canvas/labelSize'
import { framesOff, routeWithClearLabels } from '../components/canvas/routeLabels'
import { measurer, svgOf } from '../export/download'
import { layLines } from '../lib/lineRouter'
import { frameLinesOf, frameRouteRequestOf, outsideOf } from '../scene/frameLines'
import { routeRequestOfView } from '../scene/routes'
import { viewPartsOf } from '../scene/scene'
import type { SceneInput } from '../scene/scene'
import { drawnView, inputOf, pictureName, picturedViews, sourceOf, viewerFileOf } from './files'

// The part of `pnpm diagram` (scripts/own-diagram.mjs) that needs a page: letters are measured in the
// app's fonts, the layout engine lays the lines, and the app's own SVG export draws the pictures.

/** A view's input with its lines as the layout engine lays them, all of them at once and here. The editor lays the same lines as the cards move, a large diagram's in a worker (DiagramEditor.vue). */
function withLinesLaid(workspace: Workspace, id: string, engine: LayoutEngine): SceneInput {
  const input = inputOf(workspace, labelSize)
  const asking = routeRequestOfView(workspace, id, viewPartsOf(workspace, id, input).lines, { labelSize, textWidth })
  if (asking) input.routes = layLines(asking, ({ request, keepOff }) => routeWithClearLabels(engine, request, (i) => (keepOff ? framesOff(keepOff, i) : []))).found
  // The frame goes around the lines inside it: so the lines to it are laid once those are.
  const { frame, boxes, cards, lines } = viewPartsOf(workspace, id, input)
  const toFrame = frame && frameRouteRequestOf(frame, outsideOf(workspace, id, boxes), frameLinesOf(workspace, id, cards, lines), labelSize)
  if (toFrame) {
    const answer = routeWithClearLabels(engine, toFrame.request)
    input.frameRoutes = new Map(toFrame.routed.map((line, i) => [line.key, { route: answer.routes[i] ?? [], labelAt: answer.labels[i] ?? undefined }]))
  }
  return input
}

/** The files of docs/diagram, by name, from the text of the one that is edited. */
export async function filesOf(text: string): Promise<Record<string, string>> {
  // The fonts first: every measure is in them.
  await measurer(text)
  const engine = await loadLayoutEngine(await (await fetch(wasmUrl)).arrayBuffer())
  const source = await sourceOf(text)
  const { workspace } = source
  const files: Record<string, string> = { 'drillgram.drillgram.json': source.text, 'viewer.json': viewerFileOf(source) }
  for (const { id } of picturedViews(workspace)) {
    const { scene } = drawnView(workspace, id, withLinesLaid(workspace, id, engine))
    const name = pictureName(workspace, id)
    for (const theme of ['light', 'dark'] as const) {
      const file = `${name}-${theme}.svg`
      if (file in files) throw new Error(`Two diagrams would be ${file}: give one of their boxes another name.`)
      files[file] = `${await svgOf(scene, theme)}\n`
    }
  }
  return files
}
