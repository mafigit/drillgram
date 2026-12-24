// The viewer (J80): its own build, files for any static host, served by `vite preview`
// (e2e/serve-viewer). A journey hands it a diagram through a route of its page.

export const viewerPort = 4175
export const viewerURL = `http://localhost:${viewerPort}`

/** Where a diagram is looked at (J192): in the editor, and in the viewer at its address. */
export const LOOKED_AT: readonly { where: string; url?: string }[] = [{ where: 'in the editor' }, { where: 'in the viewer', url: viewerURL }]
