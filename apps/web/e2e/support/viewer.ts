// The viewer (J80): its own build, files for any static host, served by `vite preview`
// (e2e/serve-viewer). A journey hands it a diagram through a route of its page.

export const viewerPort = 4175
export const viewerURL = `http://localhost:${viewerPort}`

/** The same viewer built to paint the display list itself, without Vue Flow (`VITE_DISPLAY_CANVAS`, #105). */
export const displayViewerPort = 4176
export const displayViewerURL = `http://localhost:${displayViewerPort}`

/** The viewer on each of the two canvases: a journey about looking at a diagram is played on both. */
export const VIEWERS = [
  { canvas: 'Vue Flow', url: viewerURL, painted: false },
  { canvas: 'the display list', url: displayViewerURL, painted: true },
] as const
