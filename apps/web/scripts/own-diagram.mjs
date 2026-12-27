// Drillgram drawn in Drillgram (J198): writes docs/diagram from the one file there that is edited,
// drillgram.drillgram.json. `pnpm diagram` in the root of the repository runs it; it needs Playwright's
// Chromium (context/operations.md, "The diagram of Drillgram", says how without one).
//
// To change the diagram: "Import workspace" in the app, edit, "Export workspace", then
//   pnpm diagram <the exported file>
import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

// The app that needs no server. Not the viewer: that has no core, which reads the log of an export.
process.env.VITE_BROWSER_ONLY = '1'
const { createServer } = await import('vite')

const web = fileURLToPath(new URL('..', import.meta.url))
const folder = fileURLToPath(new URL('../../../docs/diagram/', import.meta.url))
// pnpm runs a script in the folder of its package: a path is meant from where it was typed.
const given = process.argv[2] ? resolve(process.env.INIT_CWD ?? '.', process.argv[2]) : join(folder, 'drillgram.drillgram.json')
const text = await readFile(given, 'utf8')

const server = await createServer({ root: web, logLevel: 'warn', server: { host: '127.0.0.1', port: 0, hmr: false } })
await server.listen()
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  page.on('pageerror', (error) => console.error(error.message))
  const url = `http://127.0.0.1:${server.httpServer.address().port}/own-diagram.html`
  await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><title>Drillgram</title></html>' }))
  await page.goto(url)
  const files = await page.evaluate(async (text) => (await import('/src/own-diagram/page.ts')).filesOf(text), text)
  // A picture of a box that is gone goes too.
  for (const file of await readdir(folder)) if (file.endsWith('.svg') && !(file in files)) await rm(join(folder, file))
  for (const [file, content] of Object.entries(files)) await writeFile(join(folder, file), content)
  console.log(`docs/diagram: ${Object.keys(files).join(', ')}`)
} finally {
  await browser.close()
  await server.close()
}
