// What the scripts that compare the two canvases share (#105, #119): builds served as a static host
// would. Here the viewer's, in a browser, showing a diagram given as text. Build both first:
//   pnpm run build:viewer
//   VITE_VIEWER=1 VITE_DISPLAY_CANVAS=0 pnpm exec vite build --outDir node_modules/.cache/viewer-vue-flow
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as browsers from '@playwright/test'

const web = fileURLToPath(new URL('..', import.meta.url))
export const CANVASES = [
  { name: 'vue-flow', folder: join(web, 'node_modules/.cache/viewer-vue-flow') },
  { name: 'display', folder: join(web, 'dist-viewer') },
]
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm' }

/** A folder on a port of its own; `other` says what is there where it has no file. */
export async function served(folder, other = () => undefined) {
  const server = createServer(async (request, answer) => {
    const path = normalize(new URL(request.url, 'http://localhost').pathname)
    const [file, body] = await readFile(join(folder, path)).then(
      (body) => [path, body],
      async () => (await other(path)) ?? [path],
    )
    if (body === undefined) answer.writeHead(404).end()
    else answer.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}

/** A page on each canvas, with `show(file)` to open a diagram on it. */
export async function openCanvases({ browser: named = 'chromium', ...how } = {}) {
  const browser = await browsers[named].launch()
  const servers = []
  const pages = []
  for (const { name, folder } of CANVASES) {
    let diagram = ''
    const server = await served(folder, (path) => (path === '/diagram.json' ? [path, diagram] : undefined))
    servers.push(server)
    const page = await (await browser.newContext({ deviceScaleFactor: 1, reducedMotion: 'reduce', ...how })).newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
    const show = async (file) => {
      diagram = file
      await page.goto('about:blank')
      await page.goto(`${server.url}/viewer.html?src=diagram.json`)
      const refused = page.getByText('This file holds no diagrams')
      await page.locator('[role=application][aria-busy=false]').or(refused).first().waitFor({ timeout: 120_000 })
      if (await refused.isVisible()) throw new Error((await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 200))
      await page.locator(name === 'display' ? '[data-testid=painting] > g > *' : '.vue-flow__node').first().waitFor({ state: 'attached', timeout: 120_000 })
      await page.evaluate(() => document.fonts.ready)
    }
    pages.push({ name, page, show, errors })
  }
  return {
    pages,
    close: async () => {
      await browser.close()
      for (const server of servers) server.close()
    },
  }
}

export const fileOf = (workspace, view, name = 'Compared') => JSON.stringify({ format: 'drillgram-diagram', version: 1, name, view, workspace })
