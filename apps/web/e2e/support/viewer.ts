// The viewer (J80): its own build, files for any static host, served by `vite preview`
// (e2e/serve-viewer). A journey hands it a diagram through a route of its page.

import { PAINTED } from './asked.ts'
import { DISPLAY_LIST, VUE_FLOW, type CanvasParts } from './canvas.ts'

export const viewerPort = 4175
const viewerURL = `http://localhost:${viewerPort}`

/** The same viewer built with Vue Flow as its canvas (`VITE_DISPLAY_CANVAS=0`), there for one release more (#119). */
export const vueFlowViewerPort = 4176
const vueFlowViewerURL = `http://localhost:${vueFlowViewerPort}`

/** The viewer on each of the two canvases, the one that ships first: a journey about looking at a diagram is played on both. */
export const VIEWERS = [
  { canvas: 'the display list', url: viewerURL, parts: DISPLAY_LIST, painted: true },
  { canvas: 'Vue Flow', url: vueFlowViewerURL, parts: VUE_FLOW, painted: false },
] as const

/** Where a diagram is looked at (J192): in the viewer on both, and in the editor where a run is on the canvas that paints it. */
export const LOOKED_AT: readonly { canvas: string; url?: string; parts: CanvasParts; painted: boolean }[] = PAINTED ? [{ canvas: 'the canvas of the editor', parts: DISPLAY_LIST, painted: true }, ...VIEWERS] : VIEWERS
