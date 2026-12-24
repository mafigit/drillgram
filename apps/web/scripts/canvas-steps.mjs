// What each thing done in the editor costs, on Vue Flow's canvas and on the one that paints (#119):
//   node scripts/canvas-steps.mjs [cards,…] [chromium|webkit|firefox] [vue-flow|painted]
// How to build both: scripts/editors.mjs. For each step the longest piece the page is held (from one
// beat of a timer to the next, painting included), from the hand's first move until the page is quiet
// again; where something moves, the usual frame of the move too; and how long until it is quiet
// ("never": something goes on holding it in each frame, as the lines of a selection that move). A
// browser of its own each time, RUNS times (3), the middle one of each figure. JSON=<file> keeps all.
// A move goes on for MOVES turns (90), or for 6 s where each takes long. "Arrange" is the page's part
// of it alone: the engine's answer is made up, the cards set anew in rows, as the engine itself works
// aside in a worker, the same for both, and takes minutes from some 200 cards on.
// ONLY=open leaves the rest away: the opening alone, more often in the same time (RUNS=9).
// No test: a time depends on the machine and what else runs on it. Run it alone.
import { appendFile, readFile, readdir } from 'node:fs/promises'
import * as browsers from '@playwright/test'
import { cardAt } from '../e2e/support/largeDiagram.ts'
import { EDITORS, editorWith, largeWorkspace } from './editors.mjs'

const [sizes = '1000,5000', browserName = 'chromium', only] = process.argv.slice(2)
const RUNS = Number(process.env.RUNS ?? 3)
/** A step that takes longer is given up, and with it the rest: ms. */
const MOST = Number(process.env.MOST ?? 240_000)
const VIEWPORT = { width: 1400, height: 900 }

/** In the page before anything of it: a beat every few ms, whose gaps are how long the page was held, and its frames. */
function watchPage() {
  const beat = { last: performance.now(), held: 0, over: 0, frames: [], tasks: 0, quietSince: performance.now(), busyAt: performance.now() }
  window.beat = beat
  const channel = new MessageChannel()
  const next = () => setTimeout(() => channel.port2.postMessage(0), 1)
  channel.port1.onmessage = () => {
    const now = performance.now()
    const gap = now - beat.last
    beat.last = now
    beat.held = Math.max(beat.held, gap)
    if (gap > 50) {
      beat.over += gap - 50
      beat.quietSince = now
    }
    if (document.querySelector('[role=application]')?.getAttribute('aria-busy') === 'true') beat.quietSince = beat.busyAt = now
    next()
  }
  next()
  let last
  const frame = (now) => {
    if (last !== undefined) beat.frames.push(now - last)
    last = now
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  // Chromium says its long tasks itself: what the beat says is checked by it.
  try {
    new PerformanceObserver((list) => list.getEntries().forEach(({ duration }) => (beat.tasks = Math.max(beat.tasks, duration)))).observe({ type: 'longtask', buffered: true })
  } catch {}
  // The answer to "Arrange", at once: the cards side by side in rows, about as wide as they are high.
  const post = Worker.prototype.postMessage
  Worker.prototype.postMessage = function (message, ...rest) {
    const cards = message?.request?.cards
    if (!cards) return post.call(this, message, ...rest)
    const wide = Math.max(...cards.map(({ width }) => width), 1.3 * Math.sqrt(cards.reduce((all, { width, height }) => all + (width + 120) * (height + 100), 0)))
    let [x, y, high] = [0, 0, 0]
    const placed = cards.map(({ id, width, height }) => {
      if (x > 0 && x + width > wide) [x, y, high] = [0, y + high + 100, 0]
      const at = { id, x, y, width, height }
      x += Math.ceil((width + 120) / 20) * 20
      high = Math.max(high, Math.ceil(height / 20) * 20)
      return at
    })
    setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { id: message.id, answer: { cards: placed, seed: 1 } } })), 100)
  }
  // Of the opening: the first card on the page and painted, and the last one there: they come in pieces.
  const seen = { card: undefined, cards: 0, last: undefined, opening: true }
  window.seen = seen
  const look = () => {
    const canvas = document.querySelector('[role=application]')
    const cards = canvas?.querySelectorAll('[role=group][aria-label^="System "]').length ?? 0
    if (seen.card === undefined && cards > 0) requestAnimationFrame(() => (seen.card = performance.now()))
    if (cards > seen.cards) Object.assign(seen, { cards, last: performance.now() })
    if (seen.opening) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

/** Until nothing holds the page. Lines that move for as long as something is selected may hold it in each frame: after 10 s with nothing else to do it goes on, and `false`. A page that is held just now has not said so yet: its beat is late, and is waited for. */
const quiet = async (page) => {
  const how = await page.waitForFunction(() => performance.now() - window.beat.last < 50 && (performance.now() - window.beat.quietSince > 700 ? 'quiet' : performance.now() - window.beat.busyAt > 10_000 && 'restless'), undefined, { timeout: MOST, polling: 100 })
  return (await how.jsonValue()) === 'quiet'
}

/** One step: `act` moves the hand. The frames are those until it returns, or none where nothing moves. */
async function measured(page, act, moves = false) {
  await quiet(page)
  const began = await page.evaluate(() => {
    Object.assign(window.beat, { held: 0, over: 0, frames: [], tasks: 0, last: performance.now(), quietSince: performance.now(), busyAt: performance.now() })
    return performance.now()
  })
  await act()
  const frames = await page.evaluate(() => window.beat.frames.slice(1).sort((a, b) => a - b))
  const still = await quiet(page)
  const { held, over, tasks, quietAt } = await page.evaluate(() => ({ held: window.beat.held, over: window.beat.over, tasks: window.beat.tasks, quietAt: window.beat.quietSince }))
  return { held, over, tasks, took: still ? quietAt - began : Infinity, ...(moves && { frame: frames[Math.floor(frames.length / 2)], worst: frames.at(-1) }) }
}

/** A turn of the wheel each frame, `ctrl` to zoom. */
const turning = (page, ctrl, turns = Number(process.env.MOVES ?? 90)) =>
  page.evaluate(
    ([ctrl, turns]) =>
      new Promise((done) => {
        const canvas = document.querySelector('[role=application]').getBoundingClientRect()
        const at = { clientX: canvas.x + canvas.width / 2, clientY: canvas.y + canvas.height / 2 }
        const began = performance.now()
        let turn = 0
        const frame = () => {
          if (turn++ === turns || performance.now() - began > 6000) return done()
          const by = ctrl ? { deltaY: Math.floor(turn / 15) % 2 ? 40 : -40, ctrlKey: true } : { deltaX: Math.floor(turn / 23) % 2 ? -90 : 90, deltaY: Math.floor(turn / 45) % 2 ? -40 : 40 }
          document.elementFromPoint(at.clientX, at.clientY).dispatchEvent(new WheelEvent('wheel', { ...at, ...by, bubbles: true, cancelable: true }))
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
    [ctrl, turns],
  )

/** The memory of the page's own process, MB: what it alone holds and its share of the rest (Pss). Linux only. */
async function memoryOf(root) {
  const of = async (pid, file) => readFile(`/proc/${pid}/${file}`, 'utf8').catch(() => '')
  const parents = new Map()
  for (const pid of (await readdir('/proc')).filter((name) => /^\d+$/.test(name))) parents.set(Number(pid), Number(/^PPid:\s+(\d+)/m.exec(await of(pid, 'status'))?.[1]))
  const under = (pid) => pid === root || (parents.has(pid) && parents.get(pid) > 1 && under(parents.get(pid)))
  let most = 0
  for (const pid of parents.keys()) {
    if (!under(pid) || !/--type=renderer|WebProcess|-isForBrowser|tab$/.test((await of(pid, 'cmdline')).replaceAll('\0', ' ').trim())) continue
    most = Math.max(most, Number(/^Pss:\s+(\d+)/m.exec(await of(pid, 'smaps_rollup'))?.[1] ?? 0) / 1024)
  }
  return most
}

async function run(editor, cards) {
  const { rows, columns, file } = largeWorkspace(cards)
  const server = await browsers[browserName].launchServer()
  const browser = await browsers[browserName].connect(server.wsEndpoint())
  const { page, close, bring } = await editorWith(browser, editor, file, { timeout: MOST })
  const found = {}
  const crashed = new Promise((_, stop) => page.on('crash', () => stop(new Error('the tab crashed'))))
  crashed.catch(() => undefined)
  let at = 'open'
  const steps = async () => {
    const address = await bring()
    await page.addInitScript(watchPage)
    await page.goto(address)
    await page.waitForFunction(() => window.seen.card !== undefined, undefined, { polling: 50 })
    await page.locator(editor.movable).waitFor({ state: 'attached' })
    await quiet(page)
    const opened = await page.evaluate(() => ({ ...window.beat, frames: undefined, worst: Math.max(...window.beat.frames), first: window.seen.card, last: window.seen.last, cards: window.seen.cards, opening: (window.seen.opening = false), elements: document.querySelectorAll('*').length }))
    found.open = { held: opened.held, over: opened.over, tasks: opened.tasks, worst: opened.worst, first: opened.first, last: opened.last, cards: opened.cards, took: opened.quietSince }
    if (browserName === 'chromium') await (await page.context().newCDPSession(page)).send('HeapProfiler.collectGarbage')
    found.memory = { mb: await memoryOf(server.process().pid), elements: opened.elements }
    if (process.env.ONLY === 'open') return

    const step = async (name, act, moves) => {
      at = name
      found[name] = await measured(page, act, moves)
    }
    const press = async (what, times) => {
      for (let i = 0; i < times; i++) await page.getByRole('button', { name: what, exact: true }).click()
    }
    const canvas = await page.locator('[role=application]').boundingBox()
    const middle = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }
    /** The cards wholly in sight and clear of what stands over the canvas, by name, the nearest to the middle first. */
    const inSight = () =>
      page.evaluate((middle) => {
        const cards = [...document.querySelectorAll('[role=application] [role=group][aria-label^="System "]')].map((card) => ({ name: card.getAttribute('aria-label'), box: card.getBoundingClientRect() }))
        const free = cards.filter(({ box }) => document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2).slice(0, 4).some((on) => on.closest('[role=group][aria-label^="System "]')))
        const far = ({ x, y, width, height }) => Math.hypot(x + width / 2 - middle.x, y + height / 2 - middle.y)
        return free.map(({ name, box: { x, y, width, height } }) => ({ name, x, y, width, height })).sort((a, b) => far(a) - far(b))
      }, middle)
    const centre = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 })
    const chosen = () => page.evaluate(() => document.querySelectorAll('[role=application] [role=group].selected, [role=application] .selected > [role=group]').length)
    /** Taken up and moved about, then let go: two steps. */
    const dragged = async (name, from) => {
      await step(
        `drag ${name}`,
        async () => {
          await page.mouse.move(from.x, from.y)
          await page.mouse.down()
          const began = Date.now()
          for (let turn = 1; turn <= 40 && Date.now() - began < 6000; turn++) await page.mouse.move(from.x + 90 * Math.sin(turn / 6), from.y + 60 * Math.sin(turn / 4))
          // A slow page gets fewer of them: let go is at the same place all the same.
          await page.mouse.move(from.x + 40, from.y - 40)
        },
        true,
      )
      await step(`drop ${name}`, () => page.mouse.up())
    }
    /** A band drawn with Shift from a corner of `box` to the other. */
    const band = async (from, to) => {
      await page.keyboard.down('Shift')
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 })
      await page.mouse.move(to.x, to.y, { steps: 5 })
      await page.mouse.up()
      await page.keyboard.up('Shift')
    }

    // As it opened: as far out as a fit goes.
    await press('Fit to screen', 1)
    await step('pan, far', () => turning(page, false), true)
    await step('zoom, far', () => turning(page, true), true)
    await press('Fit to screen', 1)
    await quiet(page)
    let one = (await inSight())[0]
    await step('select one, far', () => page.mouse.click(centre(one).x, centre(one).y))
    await dragged('one, far', centre(one))

    // At full size, about a card in the middle of the diagram.
    const near = async () => {
      await press('Fit to screen', 1)
      await press('Zoom in', 14)
      await press('Zoom out', 4)
    }
    await near()
    await step('pan, near', () => turning(page, false), true)
    await step('zoom, near', () => turning(page, true), true)
    // A slow page gets fewer turns of the wheel, and would be left at another zoom than a fast one.
    await near()
    await quiet(page)
    one = (await inSight())[0]
    await step('select one, near', () => page.mouse.click(centre(one).x, centre(one).y))
    await dragged('one, near', centre(one))
    await quiet(page)
    const name = one.name
    await step('open a box', async () => {
      await page.getByRole('button', { name: new RegExp(`^Open ${name.replace('.', '\\.')}(,|$)`) }).first().click()
      await page.waitForURL((now) => !now.pathname.endsWith('/landscape'))
    })
    await step('come back', async () => {
      await page.evaluate(() => history.back())
      await page.waitForURL((now) => now.pathname.endsWith('/landscape'))
    })

    // Twenty cards side by side, chosen by a band around them: four rows of five.
    await press('Fit to screen', 1)
    await press('Zoom in', 2)
    await quiet(page)
    const seen = new Map((await inSight()).map((card) => [card.name, card]))
    // One that was dragged before may stand elsewhere.
    const inBlock = (first, last, card) => first && last && card && card.x > first.x - 1 && card.y > first.y - 1 && card.x < last.x + 1 && card.y < last.y + 1
    const corner = [...seen.values()].map(({ name }) => /(\d+)\.(\d+)/.exec(name).slice(1).map(Number)).find(([row, column]) => Array.from({ length: 20 }, (_, i) => cardAt(row + Math.floor(i / 5), column + (i % 5))).every((name) => inBlock(seen.get(cardAt(row, column)), seen.get(cardAt(row + 3, column + 4)), seen.get(name))))
    if (corner) {
      const [first, last] = [seen.get(cardAt(...corner)), seen.get(cardAt(corner[0] + 3, corner[1] + 4))]
      const air = first.height * 0.3
      await step('select twenty', () => band({ x: first.x - air, y: first.y - air }, { x: last.x + last.width + air, y: last.y + last.height + air }))
      found['select twenty'].cards = await chosen()
      await dragged('twenty', centre(first))
    }

    // All that can be seen as far out as it goes.
    await press('Fit to screen', 1)
    for (let i = 0; i < 14; i++) await page.getByRole('button', { name: 'Zoom out', exact: true }).click()
    await quiet(page)
    const { from, to } = await page.evaluate(
      ({ canvas, pane }) => {
        const cards = [...document.querySelectorAll('[role=application] [role=group][aria-label^="System "]')].map((card) => card.getBoundingClientRect())
        const [left, top] = [Math.min(...cards.map((box) => box.left)), Math.min(...cards.map((box) => box.top))]
        const [right, bottom] = [Math.max(...cards.map((box) => box.right)), Math.max(...cards.map((box) => box.bottom))]
        const free = (x, y) => document.elementFromPoint(x, y)?.matches(pane)
        const [x1, x2] = [Math.max(canvas.x + 2, left - 6), Math.min(canvas.x + canvas.width - 2, right + 6)]
        const [y1, y2] = [Math.max(canvas.y + 2, top - 6), Math.min(canvas.y + canvas.height - 2, bottom + 6)]
        for (const [from, to] of [[[x1, y1], [x2, y2]], [[x2, y1], [x1, y2]], [[x1, y2], [x2, y1]], [[x2, y2], [x1, y1]]]) {
          for (let by = 0; by < 40; by += 2) if (free(from[0], from[1] + (from[1] === y1 ? -by : by))) return { from: { x: from[0], y: from[1] + (from[1] === y1 ? -by : by) }, to: { x: to[0], y: to[1] } }
        }
        return { from: { x: canvas.x + canvas.width - 30, y: canvas.y + canvas.height / 3 }, to: { x: x1, y: y2 } }
      },
      { canvas, pane: editor.pane },
    )
    await step('select all in sight', () => band(from, to))
    found['select all in sight'].cards = await chosen()
    await step('select none', () => page.mouse.click(from.x, from.y))
    await step('arrange', () => page.getByRole('button', { name: 'Arrange', exact: true }).click())
    // Each card back where it was: all that is painted is painted anew.
    await step('undo arrange', () => page.keyboard.press('Control+z'), true)
    await step('redo arrange', () => page.keyboard.press('Control+Shift+z'), true)
  }
  try {
    await Promise.race([steps(), crashed, new Promise((_, stop) => setTimeout(() => stop(new Error(`given up after ${(MOST * 4) / 60_000} min`)), MOST * 4).unref())])
  } catch (error) {
    found.stopped = { at, why: error.message.split('\n')[0] }
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, timeout: 5000 }).catch(() => undefined)
  }
  await Promise.race([browser.close(), new Promise((done) => setTimeout(done, 5000).unref())])
  await server.kill()
  close()
  if (process.env.JSON) await appendFile(process.env.JSON, `${JSON.stringify({ browser: browserName, canvas: editor.name, cards, columns, rows, found })}\n`)
  return found
}

const middleOf = (values) => values.filter((value) => value !== undefined).sort((a, b) => a - b)[Math.floor((values.filter((value) => value !== undefined).length - 1) / 2)]
const ms = (value) => (value === undefined ? '–' : value === 0 || value === Infinity ? (value ? 'never' : 'at once') : value >= 9950 ? `${(value / 1000).toFixed(0)} s` : value >= 995 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`)
for (const cards of sizes.split(',').map(Number)) {
  const all = {}
  for (const editor of EDITORS) {
    if (only && only !== editor.name) continue
    all[editor.name] = []
    for (let i = 0; i < RUNS; i++) all[editor.name].push(await run(editor, cards))
  }
  const names = Object.keys(all)
  const steps = [...new Set(Object.values(all).flat().flatMap(Object.keys))].filter((step) => !['memory', 'stopped'].includes(step))
  const of = (name, step, what) => middleOf(all[name].map((found) => found[step]?.[what]))
  console.log(`\n${cards} cards in ${browserName}, the middle of ${RUNS}\n\n| Step | ${names.map((name) => `${name}: held | frame | until quiet`).join(' | ')} |\n|---|${names.map(() => '--:|--:|--:|').join('')}`)
  for (const step of steps) console.log(`| ${step}${step.startsWith('select ') && of(names.at(-1), step, 'cards') !== undefined ? ` (${names.map((name) => of(name, step, 'cards') ?? '–').join(', ')} cards)` : ''} | ${names.map((name) => ['held', 'frame', 'took'].map((what) => ms(of(name, step, what))).join(' | ')).join(' | ')} |`)
  console.log(`| first picture | ${names.map((name) => `| | ${ms(of(name, 'open', 'first'))}`).join(' | ')} |`)
  console.log(`| last card there (${names.map((name) => of(name, 'open', 'cards') ?? '–').join(', ')} cards) | ${names.map((name) => `| | ${ms(of(name, 'open', 'last'))}`).join(' | ')} |`)
  console.log(`| memory after opening | ${names.map((name) => `${Math.round(of(name, 'memory', 'mb') ?? NaN)} MB | | ${of(name, 'memory', 'elements') ?? '–'} elements`).join(' | ')} |`)
  for (const name of names) for (const { stopped } of all[name]) if (stopped) console.log(`${name} stopped at "${stopped.at}": ${stopped.why}`)
}
// Whatever a browser given up left open keeps nobody waiting for the machine.
process.exit(0)
