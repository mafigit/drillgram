// How long a frame takes while a diagram is panned and zoomed in the viewer (#105):
//   node scripts/canvas-frames.mjs [cards,…] [chromium|webkit|firefox]
// How to build it, and hold it against another build: scripts/canvases.mjs.
// A turn of the wheel each frame, for 150 frames; the times are between frames, so 17 ms is every
// frame of a 60 Hz screen. No test: a time depends on the machine and what else runs on it.
import { largeDiagram } from '../e2e/support/largeDiagram.ts'
import { fileOf, openViewers } from './canvases.mjs'

const [sizes = '100,1000,5000', browser = 'chromium'] = process.argv.slice(2)
const { pages, close } = await openViewers({ browser, viewport: { width: 1400, height: 900 } })

/** The times between frames, sorted, while a wheel turns: a `pan`, a `zoom` in and out by turns, or slowly from full size to a fifth of it and back, `through` every step at which names and labels get another size; `placing`: a pan at once after a turn further out, over a step, while the labels are placed there. */
const turning = (page, what) =>
  page.evaluate(
    (what) =>
      new Promise((done) => {
        const canvas = document.querySelector('[role=application]').getBoundingClientRect()
        const at = { clientX: canvas.x + canvas.width / 2, clientY: canvas.y + canvas.height / 2 }
        const times = []
        let last
        let turn = 0
        const frame = (now) => {
          if (last !== undefined) times.push(now - last)
          last = now
          if (turn++ === 150) return done(times.sort((a, b) => a - b))
          const by = what === 'zoom' ? { deltaY: Math.floor(turn / 30) % 2 ? 40 : -40, ctrlKey: true } : what === 'placing' && turn === 1 ? { deltaY: 40, ctrlKey: true } : what === 'through' ? { deltaY: turn <= 75 ? 1.5 : -1.5, ctrlKey: true } : { deltaX: Math.floor(turn / 38) % 2 ? -90 : 90, deltaY: Math.floor(turn / 75) % 2 ? -40 : 40 }
          document.elementFromPoint(at.clientX, at.clientY).dispatchEvent(new WheelEvent('wheel', { ...at, ...by, bubbles: true, cancelable: true }))
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
    what,
  )
const labelled = (file) => {
  const { workspace, view, name } = JSON.parse(file)
  const connections = workspace.model.connections.map((one, i) => ({ ...one, label: `Calls ${i}` }))
  return fileOf({ ...workspace, model: { ...workspace.model, connections } }, view, name)
}
const said = (times) => [0.5, 0.95, 1].map((part) => String(Math.round(times[Math.min(times.length - 1, Math.floor(times.length * part))])).padStart(5)).join('')

console.log(`${browser}: ms a frame, median, 95 of 100, longest\n${'build'.padEnd(10)}${'cards'.padStart(6)}${'opens'.padStart(8)}  ${['pan far', 'zoom far', 'pan near', 'zoom near', 'through', 'placing', 'placed'].map((what) => what.padStart(15)).join(' ')}  elements`)
for (const cards of sizes.split(',').map(Number)) {
  const columns = Math.round(Math.sqrt(cards * 1.2))
  const file = largeDiagram(Math.round(cards / columns), columns)
  for (const { name, page, show } of pages) {
    const began = Date.now()
    try {
      await show(file)
    } catch (error) {
      console.log(`${name.padEnd(10)}${String(cards).padStart(6)}  did not open after ${Math.round((Date.now() - began) / 1000)} s: ${error.message.split('\n')[0]}`)
      continue
    }
    const opened = Date.now() - began
    const cells = []
    for (const near of [false, true]) {
      // Far: all of it, or as far out as it goes. Near: at full size.
      await page.getByRole('button', { name: 'Fit to screen' }).click()
      for (let i = 0; i < 14; i++) await page.getByRole('button', { name: near ? 'Zoom in' : 'Zoom out' }).click()
      if (near) for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
      await page.waitForTimeout(500)
      cells.push(said(await turning(page, 'pan')), said(await turning(page, 'zoom')))
    }
    // In as far as it goes, twice as large as the diagram, and out to its size.
    for (let i = 0; i < 24; i++) await page.getByRole('button', { name: 'Zoom in' }).click()
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
    await page.waitForTimeout(500)
    cells.push(said(await turning(page, 'through')))
    // Every line has a label, all to be placed anew at another step; then the same pan with all of them placed.
    await show(labelled(file))
    await page.getByRole('button', { name: 'Fit to screen' }).click()
    for (let i = 0; i < 14; i++) await page.getByRole('button', { name: 'Zoom in' }).click()
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
    await page.waitForTimeout(500)
    cells.push(said(await turning(page, 'placing')), said(await turning(page, 'pan')))
    const elements = await page.evaluate(() => document.querySelectorAll('[role=application] *').length)
    console.log(`${name.padEnd(10)}${String(cards).padStart(6)}${`${(opened / 1000).toFixed(1)} s`.padStart(8)}  ${cells.join(' ')}  ${elements}`)
  }
}
await close()
