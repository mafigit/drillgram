// What the scripts that measure the editor on its two canvases share (#119). Build both first, for
// the browser alone (no server):
//   VITE_CORE_LOG=1 pnpm run build:browser
//   pnpm --filter @drillgram/core build:canvas
//   VITE_BROWSER_ONLY=1 VITE_CORE_LOG=1 VITE_CORE_CANVAS=1 VITE_DISPLAY_CANVAS=1 pnpm exec vite build --outDir node_modules/.cache/editor-display
// To hold two builds of the painted one against each other, build the other to a folder of its own and
// say it: PAINTED=node_modules/.cache/editor-after node scripts/canvas-steps.mjs …
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { largeDiagram } from '../e2e/support/largeDiagram.ts'
import { served } from './canvases.mjs'

const web = fileURLToPath(new URL('..', import.meta.url))
export const EDITORS = [
  { name: 'vue-flow', folder: join(web, 'dist-browser'), movable: '.vue-flow', pane: '.vue-flow__pane' },
  { name: 'painted', folder: resolve(web, process.env.PAINTED ?? 'node_modules/.cache/editor-display'), movable: '.display-canvas[data-movable]', pane: '[data-testid=canvas-pane]' },
]

/** A large diagram as the file of a workspace. */
export function largeWorkspace(cards) {
  const columns = Math.round(Math.sqrt(cards * 1.2))
  const rows = Math.round(cards / columns)
  const { name, workspace } = JSON.parse(largeDiagram(rows, columns))
  const entries = [{ id: 'brought', type: 'change', at: '2026-11-27T09:00:00.000Z', event: { type: 'workspaceBrought', workspace } }]
  return { rows, columns, file: Buffer.from(JSON.stringify({ format: 'drillgram-workspace', version: 1, name, entries })) }
}

/** An editor served on a port of its own, with a page of `browser` on it; the workspace is in it, `address` is where its diagram opens. */
export async function editorWith(browser, { name, folder }, file, { timeout = 60_000, ...how } = {}) {
  const { url, close } = await served(folder, async (path) => (/\.\w+$/.test(path) ? undefined : ['index.html', await readFile(join(folder, 'index.html'))]))
  const page = await (await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 1400, height: 900 }, serviceWorkers: 'block', ...how })).newPage()
  page.setDefaultTimeout(timeout)
  page.on('pageerror', (error) => console.log(`  ${name}: ${error.message}`))
  return {
    page,
    close,
    async bring() {
      await page.goto(url)
      await page.getByRole('list', { name: 'Recent', exact: true }).getByRole('link').first().click()
      await page.waitForURL(/\/w\/[^/]+/)
      await page.getByRole('button', { name: 'Skip the tour' }).click()
      const from = page.url()
      await page.getByRole('button', { name: /^Workspace: / }).click()
      const choosing = page.waitForEvent('filechooser')
      await page.getByRole('menuitem', { name: 'Import workspace' }).click()
      await (await choosing).setFiles({ name: 'workspace.drillgram.json', mimeType: 'application/json', buffer: file })
      await page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
      return `${page.url()}/view/landscape`
    },
  }
}
