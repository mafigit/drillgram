// What a first visit fetches, and when (#119): node scripts/first-visit.mjs <folder of a build>… [chromium|webkit]
// Build for the browser alone (no server): `pnpm run build:browser`, with another `--outDir` for a second one.
// Of each: what Home asks for, what a diagram that is opened to look at asks for on top, what changing it does,
// and what the copy for use without a network holds; as the files are and with gzip. And how long until the first
// card is seen with nothing kept, on a line of 9 Mbit/s and 60 ms (Chromium alone can be slowed down).
// No test: a time depends on the machine and what else runs on it.
import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import * as browsers from '@playwright/test'

const names = Object.keys(browsers).filter((name) => ['chromium', 'webkit', 'firefox'].includes(name))
const browserName = process.argv.slice(2).find((one) => names.includes(one)) ?? 'chromium'
const folders = process.argv.slice(2).filter((one) => !names.includes(one))
const TIMES = Number(process.env.TIMES ?? 5)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' }
const PACKED = /\.(html|js|css|svg|wasm|json|txt|webmanifest)$/

/** A build as a server that packs gives it out: each file with what it weighs. */
async function weighed(folder) {
  const files = new Map()
  for (const path of await readdir(folder, { recursive: true })) {
    if (!extname(path)) continue
    const whole = await readFile(join(folder, path)).catch(() => undefined)
    if (whole) files.set(`/${path}`, { whole, packed: PACKED.test(path) && !path.startsWith('tech-icons/') ? gzipSync(whole) : whole })
  }
  return files
}
function served(files) {
  const server = createServer((request, answer) => {
    const path = new URL(request.url, 'http://x').pathname
    const name = files.has(path) ? path : extname(path) ? undefined : '/index.html'
    if (!name) return answer.writeHead(404).end()
    const { whole, packed } = files.get(name)
    answer.writeHead(200, { 'Content-Type': TYPES[extname(name)] ?? 'application/octet-stream', 'Cache-Control': name.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache', ...(packed !== whole && { 'Content-Encoding': 'gzip' }) })
    answer.end(packed)
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })))
}
const kB = (bytes) => String(Math.round(bytes / 1000)).padStart(7)
const median = (all) => all.sort((a, b) => a - b)[Math.floor(all.length / 2)]

const browser = await browsers[browserName].launch()
for (const folder of folders) {
  const files = await weighed(folder)
  const { url, close } = await served(files)
  const row = (what, paths) => {
    const [whole, packed] = ['whole', 'packed'].map((as) => paths.reduce((sum, path) => sum + (files.get(path)?.[as].length ?? 0), 0))
    console.log(`${what.padEnd(34)}${String(paths.length).padStart(5)}${kB(whole)}${kB(packed)}`)
    if (process.env.FILES) for (const path of paths) console.log(`    ${kB(files.get(path)?.whole.length ?? 0)}${kB(files.get(path)?.packed.length ?? 0)}  ${basename(path)}`)
  }
  console.log(`\n${folder}\n${'asked for'.padEnd(34)}files     kB   gzip`)
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' })
  const page = await context.newPage()
  let asked = []
  const seen = new Set()
  page.on('request', (request) => {
    const { pathname, origin } = new URL(request.url())
    if (origin !== url) return
    const path = files.has(pathname) ? pathname : '/index.html'
    if (!seen.has(path)) asked.push(path)
    seen.add(path)
  })
  const settled = async (what) => {
    // The core for a canvas comes in a quiet moment: some seconds with nothing under way.
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(6000)
    row(what, asked)
    asked = []
  }
  await page.goto(url)
  await settled('Home')
  await page.getByRole('list', { name: 'Recent', exact: true }).getByRole('link').first().click()
  await page.getByRole('button', { name: 'Skip the tour' }).click()
  await settled('+ an empty diagram')
  await page.getByRole('button', { name: 'Add shape' }).click()
  await page.getByRole('button', { name: 'Add Box', exact: true }).first().click()
  const title = page.getByRole('textbox', { name: /^(Name|Title)$/ }).first()
  await title.fill('Shop')
  await title.press('Enter')
  const card = page.getByRole('group', { name: 'Shop', exact: true })
  await card.waitFor()
  await settled('+ a card added to it')
  const diagram = page.url()
  const manifest = String(files.get('/sw.js')?.whole ?? '')
  const copy = [...new Set([...manifest.matchAll(/url:\s*"([^"]+)"/g)].map(([, path]) => `/${path}`))]
  row('the copy for no network', copy)

  if (browserName === 'chromium') {
    const times = []
    const home = []
    for (let turn = 0; turn < TIMES; turn++) {
      const cdp = await context.newCDPSession(page)
      await cdp.send('Network.clearBrowserCache')
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 9e6 / 8, uploadThroughput: 4e6 / 8 })
      await page.goto('about:blank')
      let began = Date.now()
      await page.goto(diagram, { waitUntil: 'commit' })
      await card.waitFor()
      times.push(Date.now() - began)
      await page.goto('about:blank')
      await cdp.send('Network.clearBrowserCache')
      began = Date.now()
      await page.goto(url, { waitUntil: 'commit' })
      await page.getByRole('list', { name: 'Recent', exact: true }).waitFor()
      home.push(Date.now() - began)
      await cdp.detach()
    }
    console.log(`the first card is seen after ${median(times)} ms (${times.join(' ')}), Home after ${median(home)} (${home.join(' ')})`)
  }
  await context.close()
  close()
}
await browser.close()
