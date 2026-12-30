import { test, expect } from './fixtures.ts'
import type { Page } from '@playwright/test'
import type { DiagramEditor } from './pages/editor.ts'
import { cardAt, largeDiagram } from './support/largeDiagram.ts'
import { frames, workOf } from './support/work.ts'

// J193 Moving cards on a diagram: docs/journeys.md#j193-moving-cards-on-a-diagram
// What a hand on a large diagram has the browser do, counted and not timed: at 1,000 cards a press on one
// held the page for a fifth of a second, as all that stands on the canvas was styled anew for it (#119).

// Each test asks one thing, on as many cards as it takes: what comes in pieces does so from 60 on.
const LARGE = { rows: 10, columns: 14 }
/** Where the cards are the count: as they go and come, and by the boxes they have in the minimap. */
const LARGER = { rows: 20, columns: 24 }
/** Over a zoom 1,200 elements come with a frame, and what comes into sight in it: a third of all is to be well over both. */
const LARGEST = { rows: 20, columns: 30 }
const CARDS = LARGER.rows * LARGER.columns

test.skip(({ browserName }) => browserName !== 'chromium', "Counted by Chromium's own trace.")

/** All cards stand: they come in pieces, one with each frame, and so many frames take a busy machine a while; what is waited for is each next piece. */
async function allStand(editor: DiagramEditor, cards: number) {
  for (let stood = await editor.cards.count(); stood < cards; stood = await editor.cards.count()) await expect.poll(() => editor.cards.count()).toBeGreaterThan(stood)
  await expect(editor.cards).toHaveCount(cards)
}

/** The large diagram in a workspace of its own, near a card in the middle of the screen; its name, and how many elements the page has. */
async function openLarge(page: Page, editor: DiagramEditor, { rows, columns } = LARGE) {
  const { name, workspace } = JSON.parse(largeDiagram(rows, columns)) as { name: string; workspace: object }
  await editor.open()
  const from = page.url()
  await editor.importWorkspace(name, [{ id: 'brought', type: 'change', at: '2026-11-27T09:00:00.000Z', event: { type: 'workspaceBrought', workspace } }])
  await page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
  await allStand(editor, rows * columns)
  await editor.takesHands()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
  return page.evaluate(() => document.querySelectorAll('*').length)
}

/** The middle of the card nearest to the middle of the canvas, and its name. */
async function middleCard(editor: DiagramEditor) {
  const canvas = (await editor.canvas.boundingBox())!
  const middle = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }
  return editor.cards.evaluateAll((cards, middle) => {
    const all = cards.map((card) => ({ name: card.getAttribute('aria-label')!, box: card.getBoundingClientRect() })).map(({ name, box }) => ({ name, x: box.x + box.width / 2, y: box.y + box.height / 2 }))
    const off = ({ x, y }: { x: number; y: number }) => Math.hypot(x - middle.x, y - middle.y)
    return all.reduce((near, one) => (off(one) < off(near) ? one : near))
  }, middle)
}

const zoomIn = async (page: Page) => {
  for (let step = 0; step < 6; step++) await page.getByRole('button', { name: 'Zoom in' }).click()
  await frames(page, 20)
}

const settled = (page: Page) => frames(page, 20)
/** All the pieces of the painting are there, and what is sized once the view rests has its size. */
const painted = (page: Page, editor: DiagramEditor) => expect(editor.canvas).toHaveAttribute('aria-busy', 'false').then(() => frames(page, 30))

for (const near of [true, false]) {
  const where = near ? 'near' : 'far out'
  /** The large diagram, near or far out; the card in the middle, and how many elements the page has. */
  const opened = async (page: Page, editor: DiagramEditor) => {
    const all = await openLarge(page, editor)
    if (near) await zoomIn(page)
    return { all, ...(await middleCard(editor)) }
  }

  test(`J193 On a large diagram a press on a card is work for a few, and none once it is done, ${where}`, async ({ page, editor, consoleErrors }) => {
    const { all, name, x, y } = await opened(page, editor)
    // What steps back is styled anew, not all that stands on the canvas, and no more where the hand only holds.
    const press = await workOf(page, () => page.mouse.click(x, y), () => settled(page))
    await editor.expectSelected(editor.element(name))
    expect(press.styled).toBeLessThan(all / 3)
    // Done it is once the bar over the card takes a press, which it does not for as long as a double-click may take. Near it is hidden, and the same goes for it.
    await expect(page.getByRole('toolbar', { name: 'Selected card', includeHidden: true })).toHaveCSS('pointer-events', 'auto')
    const rest = await workOf(page, () => frames(page, 30))
    expect(rest).toMatchObject({ styled: 0, painted: 0, measured: 0 })
    expect(consoleErrors).toEqual([])
  })

  test(`J193 On a large diagram a drag and a drop of a card are work for a few, ${where}`, async ({ page, editor, consoleErrors }) => {
    const { all, x, y } = await opened(page, editor)
    await page.mouse.click(x, y)
    await settled(page)
    const take = await workOf(page, () => page.mouse.down().then(() => page.mouse.move(x + 25, y + 15)), () => settled(page))
    expect(take.styled).toBeLessThan(all / 10)
    // The bar over a card goes with it: it asks no other card where that is until the hand has come to rest.
    const drag = await workOf(page, async () => {
      for (let step = 1; step <= 10; step++) {
        await page.mouse.move(x + 25 + step * 6, y + 15 + step * 5)
        await frames(page, 2)
      }
    }, () => frames(page, 1))
    expect(drag.styled).toBeLessThan(all / 10)
    expect(drag.measured).toBe(0)
    const drop = await workOf(page, () => page.mouse.up(), () => settled(page))
    expect(drop.styled).toBeLessThan(all / 10)
    await expect(editor.selectedCards).toHaveCount(1)
    expect(consoleErrors).toEqual([])
  })

  test(`J193 On a large diagram a press beside the cards and a turn of the wheel are work for a few, ${where}`, async ({ page, editor, consoleErrors }) => {
    const { all, x, y } = await opened(page, editor)
    await page.mouse.click(x, y)
    await settled(page)
    // Between four cards, away from the one that was pressed.
    const letGo = await workOf(page, async () => page.mouse.click(x - 160 * (await editor.zoom()), y - 120 * (await editor.zoom())), () => settled(page))
    await expect(editor.selectedCards).toHaveCount(0)
    expect(letGo.styled).toBeLessThan(all / 3)
    // A turn of the wheel styles nothing but the view itself and what comes into it.
    const wheel = await workOf(page, () => page.mouse.wheel(60, 0), () => settled(page))
    expect(wheel.styled).toBeLessThan(all / 5)
    expect(consoleErrors).toEqual([])
  })
}

test.describe('what a frame has the browser do at once', () => {
  // The browser's own frames: of those of the test's clock, a timer every 16 ms, the browser draws several as one on
  // a busy machine, and their work would be counted together (support/ownFrames.ts).
  test.use({ ownFrames: true })

  test('J193 What the page leaves for a frame each is counted as a frame each', async ({ page, editor }) => {
    await editor.open()
    await expect(editor.canvas).toBeVisible()
    // As many turns as show it: a clock's frame is 16 ms, the browser's a little more, and one in some 25 would be drawn with the next.
    const [turns, many] = [150, 100]
    const work = await workOf(page, () =>
      page.evaluate(({ turns, many }) => new Promise<void>((done) => {
        const turn = (left: number) => {
          if (left === 0) return done()
          const piece = document.body.appendChild(document.createElement('div'))
          for (let more = 1; more < many; more++) piece.append(document.createElement('i'))
          requestAnimationFrame(() => turn(left - 1))
        }
        requestAnimationFrame(() => turn(turns))
      }), { turns, many }))
    expect(work.styled).toBeGreaterThan(turns * many * 0.9)
    expect(work.atOnce).toBeLessThan(many * 1.5)
  })

  for (const way of ['in', 'out'] as const) {
    test(`J193 On a large diagram a zoom ${way} through all its steps never has the browser style all there is`, async ({ page, editor, consoleErrors }) => {
      const all = await openLarge(page, editor, LARGEST)
      const canvas = (await editor.canvas.boundingBox())!
      // The minimap, with a box for each card, is there once the diagram reaches out of the window.
      if (way === 'out') await zoomIn(page)
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
      await page.keyboard.down('Control')
      if (way === 'in') await page.mouse.wheel(0, -40)
      await expect(editor.canvas.getByRole('img', { name: 'Minimap' })).toBeVisible()
      await painted(page, editor)
      // Over each limit there is: of the lines' labels, of the names, and of the small print.
      const from = await editor.zoom()
      const zoom = await workOf(page, async () => {
        for (let step = 0; step < 8; step++) {
          await page.mouse.wheel(0, way === 'in' ? -120 : 120)
          await frames(page, 2)
        }
      }, () => painted(page, editor))
      await page.keyboard.up('Control')
      const [least, most] = [from, await editor.zoom()].sort((a, b) => a - b)
      expect(least).toBeLessThan(0.4)
      expect(most).toBeGreaterThan(1)
      // What some frames paint, and the size of what keeps it on the screen; not all that stands there.
      expect(zoom.atOnce).toBeLessThan(all / 3)
      expect(consoleErrors).toEqual([])
    })
  }

  test('J193 On a large diagram the words that come over the zoom are work for the panels, not for each box of the minimap', async ({ page, editor, consoleErrors }) => {
    await openLarge(page, editor, LARGER)
    const canvas = (await editor.canvas.boundingBox())!
    // They say that not all is in sight, and go with the first move of the view. Twice, so that the fit that is looked at finds the view as large as it leaves it: whether the words stood already as the diagram was opened, a fit keeps another room for them.
    const fit = page.getByRole('button', { name: 'Fit to screen' })
    const words = editor.canvas.getByRole('status').filter({ hasText: 'fit' })
    for (let times = 0; times < 2; times++) {
      await fit.click()
      await expect(words).toBeVisible()
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
      await page.mouse.wheel(0, 20)
      await expect(words).toBeHidden()
      await painted(page, editor)
    }
    const zoom = await editor.zoom()
    const said = await workOf(page, () => fit.click(), () => expect(words).toBeVisible().then(() => painted(page, editor)))
    expect(await editor.zoom()).toBe(zoom)
    expect(said.atOnce).toBeLessThan(CARDS / 2)
    expect(consoleErrors).toEqual([])
  })
})

test('J193 On a large diagram the bar over a card waits until the hand that draws a frame around several lets go', async ({ page, editor, consoleErrors }) => {
  await openLarge(page, editor)
  const [{ x, y }, zoom] = [await middleCard(editor), await editor.zoom()]
  const bar = page.getByRole('toolbar', { name: 'Selected card' })
  await page.keyboard.down('Shift')
  // Up to a single card first, as each frame drawn by hand has one for a moment.
  const alone = await workOf(page, async () => {
    await page.mouse.move(x - 160 * zoom, y - 120 * zoom)
    await page.mouse.down()
    await page.mouse.move(x + 160 * zoom, y + 120 * zoom, { steps: 4 })
  }, () => frames(page, 30))
  await expect(editor.selectedCards).toHaveCount(1)
  expect(alone.measured).toBe(0)
  await expect(bar).toBeHidden()
  await page.mouse.move(x + 480 * zoom, y + 120 * zoom, { steps: 4 })
  await expect(editor.selectedCards).toHaveCount(2)
  await page.mouse.move(x + 160 * zoom, y + 120 * zoom, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(editor.selectedCards).toHaveCount(1)
  await expect(bar).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J193 On a large diagram the cards of a view that is left go in one go, and those of the next come in pieces, what is in sight first', async ({ page, editor, consoleErrors }) => {
  await openLarge(page, editor, LARGER)
  await zoomIn(page)
  const { name, x, y } = await middleCard(editor)
  await page.mouse.click(x, y)
  const open = await workOf(page, () => page.getByRole('button', { name: `Open ${name}` }).first().click(), () => expect.poll(() => editor.cards.count()).toBeLessThan(10))
  expect(open.removed).toBeLessThan(100)
  const back = await workOf(page, () => page.goBack(), () => allStand(editor, CARDS))
  expect(back.together).toBeLessThanOrEqual(100)
  await expect(editor.element(name)).toBeInViewport()
  expect(consoleErrors).toEqual([])
})

test.describe('what a card that is selected costs while all rests', () => {
  // The browser's own frames, as above: a page that asks for them while all rests has it style what moves in each.
  test.use({ ownFrames: true })

  test('J22 The dots along the lines of a selected card cost the page nothing once they run, and stand where many are selected', async ({ page, editor, consoleErrors }) => {
    await openLarge(page, editor)
    // The journeys stand still; this one is about what moves.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.evaluate(() => document.querySelector('[data-no-motion]')!.remove())
    await zoomIn(page)
    const { x, y } = await middleCard(editor)
    await page.mouse.click(x, y)
    const running = () => page.evaluate(() => document.getAnimations().filter(({ playState, effect }) => playState === 'running' && effect!.getTiming().iterations === Infinity).map(({ effect }) => (effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame).filter((name) => !['offset', 'easing', 'composite', 'computedOffset'].includes(name)))))
    await expect.poll(async () => (await running()).length).toBeGreaterThanOrEqual(2)
    // Moved, and nothing else: what is moved the browser moves by itself, without the page.
    expect(new Set((await running()).flat())).toEqual(new Set(['transform']))
    await frames(page, 60)
    // A second goes by. Not counted in frames: one the test asks for has the browser style what moves, as one the page asks for would.
    const second = () => page.evaluate(() => new Promise((done) => setTimeout(done, 1000)))
    const rest = await workOf(page, second, async () => {})
    expect(rest.painted).toBe(0)
    // Now and then the browser asks again whether they are in sight.
    expect(rest.styled).toBeLessThan(60)

    // A frame drawn around some fifty cards, from between four of them to between four others.
    await page.getByRole('button', { name: 'Fit to screen' }).click()
    await frames(page, 20)
    const [middle, zoom] = [await middleCard(editor), await editor.zoom()]
    const between = (columns: number, rows: number) => [middle.x + (columns - 0.5) * 320 * zoom, middle.y + (rows - 0.5) * 240 * zoom] as const
    await page.keyboard.down('Shift')
    await page.mouse.move(...between(-4, -2))
    await page.mouse.down()
    await page.mouse.move(...between(5, 3), { steps: 4 })
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await expect(editor.selectedCards).toHaveCount(45)
    await expect.poll(async () => (await running()).length).toBe(0)
    expect(consoleErrors).toEqual([])
  })
})
