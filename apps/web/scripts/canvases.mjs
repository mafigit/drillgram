// What the scripts that measure the canvas share (#105, #119): builds served as a static host would.
// Here the viewer's, in a browser, showing a diagram given as text: `pnpm run build:viewer` first. To
// hold it against another build, say the folder of that one, from apps/web: BEFORE=<folder>.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as browsers from '@playwright/test'

const web = fileURLToPath(new URL('..', import.meta.url))
/** The builds to measure: the one in `folder`, and the one it is held against where that is said. */
export const buildsOf = (folder) => [...(process.env.BEFORE ? [{ name: 'before', folder: resolve(web, process.env.BEFORE) }] : []), { name: 'now', folder: join(web, folder) }]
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

/** A page on the viewer of each build, with `show(file)` to open a diagram on it. */
export async function openViewers({ browser: named = 'chromium', ...how } = {}) {
  const browser = await browsers[named].launch()
  const servers = []
  const pages = []
  for (const { name, folder } of buildsOf('dist-viewer')) {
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
      await page.locator('[data-testid=painting] > g > *').first().waitFor({ state: 'attached', timeout: 120_000 })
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

export const fileOf = (workspace, view, name = 'Measured') => JSON.stringify({ format: 'drillgram-diagram', version: 1, name, view, workspace })
