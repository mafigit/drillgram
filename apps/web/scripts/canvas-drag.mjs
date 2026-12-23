// How long a frame takes while a card is dragged and the view is panned in the editor, on Vue Flow's
// canvas and on the one that paints (#119): node scripts/canvas-drag.mjs [cards,…] [chromium|webkit|firefox]
// Build both first, for the browser alone (no server):
//   VITE_CORE_LOG=1 pnpm run build:browser
//   pnpm --filter @drillgram/core build:canvas
//   VITE_BROWSER_ONLY=1 VITE_CORE_LOG=1 VITE_CORE_CANVAS=1 VITE_DISPLAY_CANVAS=1 pnpm exec vite build --outDir node_modules/.cache/editor-display
// The times of a drag and a pan are between frames, so 17 ms is every frame of a 60 Hz screen; below
// them, what the core was asked meanwhile. No test: a time depends on the machine and what else runs on it.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as browsers from '@playwright/test'
import { cardAt, largeDiagram } from '../e2e/support/largeDiagram.ts'
import { served } from './canvases.mjs'

const web = fileURLToPath(new URL('..', import.meta.url))
const EDITORS = [
  { name: 'vue-flow', folder: join(web, 'dist-browser'), movable: '.vue-flow' },
  { name: 'painted', folder: join(web, 'node_modules/.cache/editor-display'), movable: '.display-canvas[data-movable]' },
]
const [sizes = '100,1000,5000', browserName = 'chromium', only] = process.argv.slice(2)
/** Steps of a drag and turns of the wheel: fewer where each takes seconds. */
const STEPS = Number(process.env.STEPS ?? 120)
const browser = await browsers[browserName].launch()

/** In the page before anything of it: every call into a core is timed, by its name. */
function timeCores() {
  window.asked = {}
  const timed = ({ exports }) => {
    const own = {}
    for (const [name, value] of Object.entries(exports))
      own[name] =
        typeof value !== 'function'
          ? value
          : (...given) => {
              const began = performance.now()
              try {
                return value(...given)
              } finally {
                ;(window.asked[name] ??= []).push(performance.now() - began)
              }
            }
    return { exports: own }
  }
  for (const how of ['instantiate', 'instantiateStreaming']) {
    const as = WebAssembly[how].bind(WebAssembly)
    WebAssembly[how] = async (...given) => {
      const made = await as(...given)
      return made instanceof WebAssembly.Instance ? timed(made) : { module: made.module, instance: timed(made.instance) }
    }
  }
}
const watchFrames = () => {
  const times = []
  let last
  window.asked = {}
  const frame = (now) => {
    if (last !== undefined) times.push(now - last)
    last = now
    if (window.watched === times) requestAnimationFrame(frame)
  }
  window.watched = times
  requestAnimationFrame(frame)
}
const framesSeen = () => {
  const times = window.watched
  window.watched = undefined
  return times.sort((a, b) => a - b)
}
const at = (times, part) => times[Math.min(times.length - 1, Math.floor(times.length * part))] ?? 0
const said = (times) => [0.5, 0.95, 1].map((part) => String(Math.round(at(times, part))).padStart(5)).join('')

console.log(`${browserName}: ms a frame, median, 95 of 100, longest\n${'canvas'.padEnd(10)}${'cards'.padStart(6)}${'opens'.padStart(8)}${'movable'.padStart(9)}  ${['drag near', 'drag far', 'pan near', 'pan far'].map((what) => what.padStart(15)).join(' ')}${'taken up'.padStart(10)}${'let go'.padStart(8)}`)
for (const cards of sizes.split(',').map(Number)) {
  const columns = Math.round(Math.sqrt(cards * 1.2))
  const rows = Math.round(cards / columns)
  const { name: title, workspace } = JSON.parse(largeDiagram(rows, columns))
  const entries = [{ id: 'brought', type: 'change', at: '2026-11-27T09:00:00.000Z', event: { type: 'workspaceBrought', workspace } }]
  const file = Buffer.from(JSON.stringify({ format: 'drillgram-workspace', version: 1, name: title, entries }))
  for (const { name, folder, movable } of EDITORS) {
    if (only && only !== name) continue
    const { url, close } = await served(folder, async (path) => (/\.\w+$/.test(path) ? undefined : ['index.html', await readFile(join(folder, 'index.html'))]))
    const page = await (await browser.newContext({ deviceScaleFactor: 1, reducedMotion: 'reduce', viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' })).newPage()
    page.setDefaultTimeout(60_000)
    page.on('pageerror', (error) => console.log(`  ${name}: ${error.message}`))
    await page.addInitScript(timeCores)
    try {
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
      const began = Date.now()
      // Anew, as a page opens it.
      await page.goto(`${page.url()}/view/landscape`)
      const card = page.getByRole('group', { name: cardAt(Math.floor(rows / 2), Math.floor(columns / 2)), exact: true })
      await card.waitFor({ state: 'attached' })
      const opened = Date.now() - began
      await page.locator(movable).waitFor({ state: 'attached' })
      const taken = Date.now() - began
      const press = (what, times) => Array.from({ length: times }).reduce((before) => before.then(() => page.getByRole('button', { name: what, exact: true }).click()), Promise.resolve())
      const cells = { drag: [], pan: [] }
      const asked = []
      let [takenUp, letGo] = [0, 0]
      for (const near of [true, false]) {
        await press('Fit to screen', 1)
        if (near) {
          // The card of the middle is there, whatever the zoom about the middle of the canvas.
          await press('Zoom in', 14)
          await press('Zoom out', 4)
        }
        await page.waitForTimeout(700)
        const canvas = await page.locator('[role=application]').boundingBox()
        const middle = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }
        const boxes = await page.getByRole('group').evaluateAll((all, { x, y }) => {
          const near = (box) => Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y)
          return all.filter((one) => /^System /.test(one.getAttribute('aria-label') ?? '')).map((one) => one.getBoundingClientRect()).sort((a, b) => near(a) - near(b)).slice(0, 1).map(({ x, y, width, height }) => ({ x, y, width, height }))
        }, middle)
        const start = { x: boxes[0].x + boxes[0].width / 2, y: boxes[0].y + boxes[0].height / 2 }
        await page.mouse.move(start.x, start.y)
        await page.mouse.down()
        let clock = performance.now()
        await page.mouse.move(start.x + 4, start.y)
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
        if (near) takenUp = performance.now() - clock
        await page.evaluate(watchFrames)
        for (let turn = 1; turn <= STEPS; turn++) await page.mouse.move(start.x + 180 * Math.sin(turn / 12), start.y + 120 * Math.sin(turn / 7))
        cells.drag.push(said(await page.evaluate(framesSeen)))
        asked.push(await page.evaluate(() => window.asked))
        clock = performance.now()
        await page.mouse.up()
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
        if (near) letGo = performance.now() - clock
        await page.keyboard.press('ControlOrMeta+z')
        await page.waitForTimeout(1500)
        await page.mouse.move(middle.x, middle.y)
        await page.evaluate(watchFrames)
        for (let turn = 1; turn <= STEPS; turn++) await page.mouse.wheel(Math.floor(turn / 38) % 2 ? -90 : 90, Math.floor(turn / 60) % 2 ? -40 : 40)
        cells.pan.push(said(await page.evaluate(framesSeen)))
      }
      console.log(`${name.padEnd(10)}${String(cards).padStart(6)}${`${(opened / 1000).toFixed(1)} s`.padStart(8)}${`${(taken / 1000).toFixed(1)} s`.padStart(9)}  ${[...cells.drag, ...cells.pan].join(' ')}${String(Math.round(takenUp)).padStart(10)}${String(Math.round(letGo)).padStart(8)}`)
      for (const [i, one] of asked.entries()) {
        const calls = Object.entries(one).map(([what, times]) => ({ what, times: times.sort((a, b) => a - b), all: times.reduce((a, b) => a + b, 0) }))
        for (const { what, times } of calls.filter(({ all }) => all > 20).sort((a, b) => b.all - a.all)) console.log(`${''.padEnd(16)}${i ? 'far ' : 'near'} ${what.padEnd(24)}${String(times.length).padStart(5)} times  ${[0.5, 0.95, 1].map((part) => at(times, part).toFixed(1).padStart(7)).join('')}`)
      }
    } catch (error) {
      await page.screenshot({ path: process.env.SHOT ?? 'node_modules/.cache/canvas-drag.png' }).catch(() => undefined)
      console.log(`${name.padEnd(10)}${String(cards).padStart(6)}  stopped: ${error.message.split('\n')[0]}`)
    }
    await page.context().close()
    close()
  }
}
await browser.close()
