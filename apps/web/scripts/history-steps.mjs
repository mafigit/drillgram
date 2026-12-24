// How long a step of the history holds the page, on Vue Flow's canvas and on the one that paints (#105):
//   node scripts/history-steps.mjs [cards,…] [vue-flow|painted]
// Undo, redo, a look at the past and a restore of an arranged diagram, and with ARRANGE=<seconds> to wait at
// most what Arrange answers. FLOW= and PAINTED= say in which folders the builds without a server are (scripts/editors.mjs says how to build both). Said are
// the pieces of work of 50 ms and more after the press, the longest first, of the round in the middle of
// ROUNDS; "yardstick" is how long the same sums took just before, by which two runs compare. STEPS=undo: no
// more than undo and redo; CORE=held: the core for a canvas never comes, the page draws the picture itself;
// MOVED=<n>: so many cards moved, not all. PROFILE=<folder>: a CPU profile of each step; TRACE=<folder>: a trace of it, which has styles, layout and paint as well; COUNT=<folder>:
// how often each function was called in it (of a build with --minify false it has their names).
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { largeDiagram } from '../e2e/support/largeDiagram.ts'
import { served } from './canvases.mjs'

const web = fileURLToPath(new URL('..', import.meta.url))
const EDITORS = [
  { name: 'vue-flow', folder: process.env.FLOW ?? join(web, 'node_modules/.cache/editor-vue-flow') },
  { name: 'painted', folder: process.env.PAINTED ?? join(web, 'dist-browser') },
]
const [sizes = '96,300,600,1000', only] = process.argv.slice(2)
const ROUNDS = Number(process.env.ROUNDS ?? 5)
const { PROFILE, TRACE, COUNT } = process.env
const browser = await chromium.launch()

for (const cards of sizes.split(',').map(Number)) {
  const columns = Math.round(Math.sqrt(cards * 1.2))
  const { name: title, view, workspace } = JSON.parse(largeDiagram(Math.round(cards / columns), columns))
  const { positions } = workspace.views[0]
  // Some of them by less than the room between two: on another card the change would be refused.
  const { MOVED } = process.env
  const to = ({ x, y }) => (MOVED ? { x: x + 30, y: y + 20 } : { x: Math.round(x * 1.1) + 60, y: Math.round(y * 1.1) + 40 })
  const arranged = Object.entries(positions).slice(0, Number(MOVED ?? Infinity)).map(([object, at]) => ({ object, to: to(at), size: { width: 220, height: 120 } }))
  const at = (minute) => `2026-11-27T09:0${minute}:00.000Z`
  const entries = [
    { id: 'brought', type: 'change', at: at(0), event: { type: 'workspaceBrought', workspace } },
    { id: 'arranged', type: 'change', at: at(1), event: { type: 'viewArranged', view, cards: arranged } },
  ]
  const file = Buffer.from(JSON.stringify({ format: 'drillgram-workspace', version: 1, name: title, entries }))
  for (const { name, folder } of EDITORS) {
    if (only && only !== name) continue
    const { url, close } = await served(folder, async (path) => (/\.\w+$/.test(path) ? undefined : ['index.html', await readFile(join(folder, 'index.html'))]))
    const page = await (await browser.newContext({ deviceScaleFactor: 1, reducedMotion: process.env.MOTION ? 'no-preference' : 'reduce', viewport: { width: 1400, height: 900 }, serviceWorkers: 'block' })).newPage()
    page.setDefaultTimeout(120_000)
    page.on('pageerror', (error) => console.log(`  ${name}: ${error.message}`))
    await page.addInitScript(() => {
      window.pieces = []
      new PerformanceObserver((list) => window.pieces.push(...list.getEntries().map(({ startTime, duration }) => ({ startTime, duration })))).observe({ type: 'longtask', buffered: true })
    })
    if (process.env.CORE === 'held') await page.route(/canvas[^/]*\.wasm/, () => undefined)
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
      await page.goto(`${page.url()}/view/${view}`)
      const place = () => page.evaluate(() => (document.querySelector('.canvas-card[data-id=s0]') ?? document.querySelector('.vue-flow__node[data-id=s0]'))?.getAttribute('style'))
      await page.getByRole('group', { name: 'System 0.0', exact: true }).waitFor({ state: 'attached' })
      await page.getByRole('button', { name: 'Fit to screen', exact: true }).click()
      await page.waitForTimeout(4000)
      const cdp = await page.context().newCDPSession(page)
      const button = (what) => page.getByRole('button', { name: what, exact: true })
      /** Presses, and says what held the page until it was quiet for a second. */
      const step = async (what, on, press = (it) => it.click()) => {
        const was = await place()
        const count = () => page.locator(':is(.canvas-card, .vue-flow__node)').count()
        const there = await count()
        // Looked up before: the search for it takes the page as well.
        const pressed = await on.elementHandle()
        await page.waitForTimeout(1000)
        // What the machine is worth right now: the same sums each time. Other work beside this makes them, and all below, slower.
        const slow = await page.evaluate(() => {
          const times = Array.from({ length: 5 }, () => {
            const began = performance.now()
            const seen = new Map()
            for (let i = 0; i < 60_000; i++) seen.set(`k${i % 5000}`, { i, before: seen.get(`k${(i * 7) % 5000}`)?.i })
            return performance.now() - began
          })
          return times.sort((a, b) => a - b)[2]
        })
        await page.waitForTimeout(300)
        await page.evaluate(() => (window.pieces.length = 0))
        if (PROFILE) {
          await cdp.send('Profiler.enable')
          await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
          await cdp.send('Profiler.start')
        }
        if (TRACE) await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', 'v8'] })
        if (COUNT) {
          await cdp.send('Profiler.enable')
          await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: false })
          await cdp.send('Profiler.takePreciseCoverage')
        }
        await pressed.evaluate(press)
        if (what === 'arrange') await page.waitForFunction((it) => it.getAttribute('aria-busy') !== 'true', pressed, { polling: 1000, timeout: Number(process.env.ARRANGE) * 1000 })
        await page.waitForTimeout(400)
        await page.evaluate(async () => {
          let seen = -1
          while (seen !== window.pieces.length) {
            seen = window.pieces.length
            await new Promise((done) => setTimeout(done, 1000))
          }
        })
        if (PROFILE) await writeFile(join(PROFILE, `${name}-${cards}-${what}.cpuprofile`), JSON.stringify((await cdp.send('Profiler.stop')).profile))
        if (COUNT) {
          const { result } = await cdp.send('Profiler.takePreciseCoverage')
          await cdp.send('Profiler.stopPreciseCoverage')
          await writeFile(join(COUNT, `${name}-${cards}-${what}.calls.json`), JSON.stringify(result.filter(({ url }) => url.startsWith('http')).flatMap(({ url, functions }) => functions.map(({ functionName, ranges }) => [ranges[0].count, functionName, new URL(url).pathname, ranges[0].startOffset]))))
        }
        if (TRACE) await writeFile(join(TRACE, `${name}-${cards}-${what}.trace.json`), await browser.stopTracing())
        const held = (await page.evaluate(() => window.pieces.map(({ duration }) => duration))).sort((a, b) => b - a)
        if ((await count()) !== there) throw new Error(`${what}: ${there} cards were there, and ${await count()} are`)
        return { held, slow, moved: (await place()) !== was }
      }
      const rounds = { undo: [], redo: [], restore: [], arrange: [] }
      for (let round = 0; round < ROUNDS; round++) {
        rounds.undo.push(await step('undo', button('Undo')))
        rounds.redo.push(await step('redo', button('Redo')))
      }
      const say = () => {
        for (const [what, all] of Object.entries(rounds)) {
          if (all.length === 0) continue
          const { held, slow, moved } = all.sort((a, b) => (a.held[0] ?? 0) - (b.held[0] ?? 0))[Math.floor(all.length / 2)]
          console.log(`${name.padEnd(10)}${String(cards).padStart(6)}  ${what.padEnd(8)} ${held.length ? held.slice(0, 6).map((ms) => String(Math.round(ms)).padStart(5)).join('') : '    –'}${moved ? '' : '   (nothing moved)'}   yardstick ${slow.toFixed(1)}`)
        }
      }
      if (process.env.STEPS === 'undo') {
        say()
        continue
      }
      // Back to after the first change, by the history, and what came later dropped.
      await button('History').click()
      await page.waitForTimeout(1000)
      rounds.past = [await step('past', page.getByRole('slider', { name: 'Timeline' }), (it) => ((it.value = '1'), it.dispatchEvent(new Event('input', { bubbles: true })), it.dispatchEvent(new Event('change', { bubbles: true }))))]
      await button('Restore this version').click()
      rounds.restore.push(await step('restore', page.getByRole('dialog', { name: 'Restore this version?' }).getByRole('button', { name: 'Restore', exact: true })))
      if (process.env.ARRANGE) {
        rounds.arrange.push(await step('arrange', button('Arrange')))
      }
      say()
    } catch (error) {
      await page.screenshot({ path: 'node_modules/.cache/history-steps.png' }).catch(() => undefined)
      console.log(`${name.padEnd(10)}${String(cards).padStart(6)}  stopped: ${error.message.split('\n').slice(0, 3).join(' ')}`)
    } finally {
      await page.context().close()
      close()
    }
  }
}
await browser.close()
