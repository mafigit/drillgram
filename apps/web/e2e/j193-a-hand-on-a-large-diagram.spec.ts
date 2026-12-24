import { test, expect } from './fixtures.ts'
import type { Page } from '@playwright/test'
import type { DiagramEditor } from './pages/editor.ts'
import { PAINTED } from './support/asked.ts'
import { cardAt, largeDiagram } from './support/largeDiagram.ts'
import { frames, workOf } from './support/work.ts'

// J193 Moving cards on a diagram: docs/journeys.md#j193-moving-cards-on-a-diagram
// What a hand on a large diagram has the browser do, counted and not timed: at 1,000 cards a press on one
// held the page for a fifth of a second, as all that stands on the canvas was styled anew for it (#119).

const [ROWS, COLUMNS] = [20, 24]
const CARDS = ROWS * COLUMNS

test.skip(!PAINTED, 'What is counted is the work of the canvas that paints.')
test.skip(({ browserName }) => browserName !== 'chromium', "Counted by Chromium's own trace.")

/** All cards stand: they come in pieces, one with each frame, and so many frames take a busy machine a while; what is waited for is each next piece. */
async function allStand(editor: DiagramEditor) {
  for (let stood = await editor.cards.count(); stood < CARDS; stood = await editor.cards.count()) await expect.poll(() => editor.cards.count()).toBeGreaterThan(stood)
  await expect(editor.cards).toHaveCount(CARDS)
}

/** The large diagram in a workspace of its own, near a card in the middle of the screen; its name, and how many elements the page has. */
async function openLarge(page: Page, editor: DiagramEditor) {
  const { name, workspace } = JSON.parse(largeDiagram(ROWS, COLUMNS)) as { name: string; workspace: object }
  await editor.open()
  const from = page.url()
  await editor.importWorkspace(name, [{ id: 'brought', type: 'change', at: '2026-11-27T09:00:00.000Z', event: { type: 'workspaceBrought', workspace } }])
  await page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
  await allStand(editor)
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

for (const near of [true, false]) {
  const where = near ? 'near' : 'far out'
  test(`J193 On a large diagram a press on a card, a drag and a drop are work for a few, ${where}`, async ({ page, editor, consoleErrors }) => {
    const all = await openLarge(page, editor)
    if (near) await zoomIn(page)
    const { name, x, y } = await middleCard(editor)
    const settled = () => frames(page, 20)

    // What steps back is styled anew, not all that stands on the canvas, and no more where the hand only holds.
    const press = await workOf(page, () => page.mouse.click(x, y), settled)
    await editor.expectSelected(editor.element(name))
    expect(press.styled).toBeLessThan(all / 3)
    const rest = await workOf(page, () => frames(page, 30))
    expect(rest).toMatchObject({ styled: 0, painted: 0, measured: 0 })
    const take = await workOf(page, () => page.mouse.down().then(() => page.mouse.move(x + 25, y + 15)), settled)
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
    const drop = await workOf(page, () => page.mouse.up(), settled)
    expect(drop.styled).toBeLessThan(all / 10)
    await expect(editor.selectedCards).toHaveCount(1)
    // Between four cards, away from where the card went.
    const letGo = await workOf(page, async () => page.mouse.click(x - 160 * (await editor.zoom()), y - 120 * (await editor.zoom())), settled)
    await expect(editor.selectedCards).toHaveCount(0)
    expect(letGo.styled).toBeLessThan(all / 3)
    // A turn of the wheel styles nothing but the view itself and what comes into it.
    const wheel = await workOf(page, () => page.mouse.wheel(60, 0), settled)
    expect(wheel.styled).toBeLessThan(all / 5)
    expect(consoleErrors).toEqual([])
  })
}

test('J193 On a large diagram a zoom through all its steps never has the browser style all there is', async ({ page, editor, consoleErrors }) => {
  const all = await openLarge(page, editor)
  const canvas = (await editor.canvas.boundingBox())!
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
  await page.keyboard.down('Control')
  const turn = (by: number) => async () => {
    for (let step = 0; step < 8; step++) {
      await page.mouse.wheel(0, by)
      await frames(page, 2)
    }
  }
  const settled = () => expect(editor.canvas).toHaveAttribute('aria-busy', 'false').then(() => frames(page, 30))
  // The minimap, with a box for each card, comes once the diagram reaches out of the window.
  await page.mouse.wheel(0, -40)
  await expect(editor.canvas.getByRole('img', { name: 'Minimap' })).toBeVisible()
  await settled()
  // Over each limit there is, and back: of the lines' labels, of the names, and of the small print.
  expect(await editor.zoom()).toBeLessThan(0.4)
  const near = await workOf(page, turn(-120), settled)
  expect(await editor.zoom()).toBeGreaterThan(1)
  const far = await workOf(page, turn(120), settled)
  expect(await editor.zoom()).toBeLessThan(0.4)
  await page.keyboard.up('Control')
  // What some frames paint, and at the limits the button of each card, which goes to its corner; not all that stands there.
  expect(near.atOnce).toBeLessThan(all / 3)
  expect(far.atOnce).toBeLessThan(all / 3)
  expect(consoleErrors).toEqual([])
})

test('J193 On a large diagram the words that come over the zoom are work for the panels, not for each box of the minimap', async ({ page, editor, consoleErrors }) => {
  await openLarge(page, editor)
  const canvas = (await editor.canvas.boundingBox())!
  const settled = () => expect(editor.canvas).toHaveAttribute('aria-busy', 'false').then(() => frames(page, 30))
  // They say that not all is in sight, and go with the first move of the view. Twice, so that the fit that is looked at finds the view as large as it leaves it: whether the words stood already as the diagram was opened, a fit keeps another room for them.
  const fit = page.getByRole('button', { name: 'Fit to screen' })
  const words = editor.canvas.getByRole('status').filter({ hasText: 'fit' })
  for (let times = 0; times < 2; times++) {
    await fit.click()
    await expect(words).toBeVisible()
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2)
    await page.mouse.wheel(0, 20)
    await expect(words).toBeHidden()
    await settled()
  }
  const zoom = await editor.zoom()
  const said = await workOf(page, () => fit.click(), () => expect(words).toBeVisible().then(settled))
  expect(await editor.zoom()).toBe(zoom)
  expect(said.atOnce).toBeLessThan(CARDS / 2)
  expect(consoleErrors).toEqual([])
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
  await openLarge(page, editor)
  await zoomIn(page)
  const { name, x, y } = await middleCard(editor)
  await page.mouse.click(x, y)
  const open = await workOf(page, () => page.getByRole('button', { name: `Open ${name}` }).first().click(), () => expect.poll(() => editor.cards.count()).toBeLessThan(10))
  expect(open.removed).toBeLessThan(100)
  const back = await workOf(page, () => page.goBack(), () => allStand(editor))
  expect(back.together).toBeLessThanOrEqual(100)
  await expect(editor.element(name)).toBeInViewport()
  expect(consoleErrors).toEqual([])
})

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
  const rest = await workOf(page, () => frames(page, 60))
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
