import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'

// J198 Drillgram drawn in Drillgram: docs/journeys.md#j198-drillgram-drawn-in-drillgram

const root = fileURLToPath(new URL('../../../', import.meta.url))
/** Where the site is on the web: the README's links begin with it. */
const SITE = 'https://mafigit.github.io/drillgram/'
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm' }

// The site as the workflow puts it together (deploy/pages/site.mjs, .github/workflows/pages.yml), of the
// viewer that is built for the journeys, on a static host that has it under /drillgram/ and nothing else.
let folder: string
let host: Server | undefined
let site: string
const asked: string[] = []

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'drillgram-pages-'))
  await promisify(execFile)(process.execPath, [join(root, 'deploy/pages/site.mjs'), join(folder, 'drillgram')])
  const server = createServer((request, answer) => {
    const { pathname } = new URL(request.url!, 'http://localhost')
    asked.push(pathname)
    const file = pathname.endsWith('/') ? `${pathname}index.html` : pathname
    readFile(join(folder, file)).then(
      (body) => answer.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body),
      () => answer.writeHead(404).end(),
    )
  })
  host = server
  await new Promise<void>((done) => server.listen(0, 'localhost', done))
  site = `http://localhost:${(server.address() as AddressInfo).port}/drillgram/`
})

test.afterAll(async () => {
  if (host) await new Promise((done) => host!.close(done))
  await rm(folder, { recursive: true, force: true })
})

test('J198 The site opens on the context, and from there a container, its components and their code', async ({ page, consoleErrors }) => {
  const viewer = new DiagramEditor(page)
  await page.goto(site)
  await expect(viewer.heading).toHaveText('System Context View: Drillgram')
  await expect(page).toHaveTitle('Drillgram')
  await expect(viewer.element('Product Engineer')).toBeVisible()
  await expect(page.getByRole('toolbar', { name: 'Diagram tools' })).toContainText('Read-only')

  await viewer.drillDown('Drillgram')
  await expect(viewer.heading).toHaveText('Container View: Drillgram')
  await expect(viewer.element('Database')).toBeVisible()
  await viewer.drillDown('Server')
  await expect(viewer.heading).toHaveText('Component View: Drillgram - Server')
  await expect(viewer.element('Agent Relay')).toBeVisible()
  await viewer.drillDown('Store')
  await expect(viewer.heading).toHaveText('Code View: Store')
  await expect(viewer.element('workspace_log')).toBeVisible()

  // A static host under a path of its own has all of it: nothing was asked for beside that, or in vain.
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.filter((path) => !path.startsWith('/drillgram/'))).toEqual([])
  await expect(viewer.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J198 The three ways to run it are a press away from where the site opens', async ({ page, consoleErrors }) => {
  const viewer = new DiagramEditor(page)
  for (const [setup, node, container, title] of [
    ['On iPad and iPhone', 'Installed App', 'Apple App', 'Component View: Drillgram - Apple App'],
    ['On Cloudflare', 'Worker', 'Edge Worker', 'Component View: Drillgram - Edge Worker'],
    ['Self-hosted with Helm', 'App Pod', 'Server', 'Component View: Drillgram - Server'],
  ] as const) {
    await test.step(setup, async () => {
      await page.goto(site)
      await expect(viewer.heading).toHaveText('System Context View: Drillgram')
      await viewer.goToView(setup)
      await expect(viewer.heading).toHaveText(`Deployment View: Overview - ${setup}`)
      // In its node stands the container itself: it opens into its components from there too.
      await viewer.drillDown(node)
      await expect(viewer.heading).toHaveText(`Deployment View: ${node}`)
      await viewer.drillDown(container)
      await expect(viewer.heading).toHaveText(title)
    })
  }
  await expect(viewer.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J198 Each picture of the README opens the diagram it shows', async ({ page, consoleErrors }) => {
  const readme = await readFile(join(root, 'README.md'), 'utf8')
  const pictures = [...readme.matchAll(/<a href="([^"]*)"><picture>.*?<img src="([^"]*)"/g)].map(([, link, file]) => ({ link: link!, file: file! }))
  expect(pictures.length).toBeGreaterThan(2)
  // The README's links on a page of their own, to the site served here.
  const readmePage = new URL('/readme.html', site).href
  const links = pictures.map(({ link, file }) => `<p><a href="${link.replace(SITE, site)}">${file}</a></p>`)
  await page.route(readmePage, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><title>README</title>${links.join('')}</html>` }))
  const viewer = new DiagramEditor(page)
  for (const { link, file } of pictures) {
    await test.step(file, async () => {
      expect(link.startsWith(`${SITE}#`), link).toBe(true)
      const picture = await readFile(join(root, file), 'utf8')
      // The names on its cards, the only text of that size.
      const names = [...picture.matchAll(/<text [^>]*font-size="15"[^>]*>([^<]*)</g)].map((found) => found[1]!)
      expect(names.length).toBeGreaterThan(2)
      await page.goto(readmePage)
      await page.getByRole('link', { name: file, exact: true }).click()
      await expect(viewer.heading).toHaveText(/<title>([^<]*)</.exec(picture)![1]!)
      for (const name of names) await expect(viewer.element(name)).toBeVisible()
    })
  }
  expect(consoleErrors).toEqual([])
})
