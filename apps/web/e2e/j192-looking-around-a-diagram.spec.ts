import { test, expect } from './fixtures.ts'
import type { Locator, Page } from '@playwright/test'
import { DiagramEditor } from './pages/editor.ts'
import { cardAt, largeDiagram } from './support/largeDiagram.ts'
import { VIEWERS } from './support/viewer.ts'

// J192 Looking around a diagram: docs/journeys.md#j192-looking-around-a-diagram
// The same on both canvases: Vue Flow's, and the one that paints the view's picture (#105).

const small = JSON.stringify({
  format: 'drillgram-diagram',
  version: 1,
  name: 'Bookshop',
  view: 'landscape',
  workspace: {
    model: {
      objects: [
        { id: 'customer', kind: 'person', name: 'Customer', description: 'Reads books' },
        { id: 'shop', kind: 'softwareSystem', name: 'Online Shop', description: 'Lets customers order' },
        { id: 'note', kind: 'softwareSystem', name: 'Billing', fill: 'yellow', icons: ['aws-amazon-kinesis-data-streams'] },
      ],
      connections: [{ id: 'orders', from: 'customer', to: 'shop', label: 'Places orders in' }, { id: 'bills', from: 'shop', to: 'note', colour: 'blue' }],
    },
    views: [
      {
        id: 'landscape',
        positions: { customer: { x: 40, y: 60 }, shop: { x: 440, y: 60 }, note: { x: 840, y: 60 } },
        connections: ['orders', 'bills'],
        groups: [{ id: 'ours', name: 'Our own', members: ['shop', 'note'] }],
      },
    ],
  },
})

/** Three parts in a row in an opened box, the first joined to the last: that line runs round the middle one, and the frame reaches around it. */
const inside = JSON.stringify({
  format: 'drillgram-diagram',
  version: 1,
  name: 'Bookshop',
  view: 'inside-shop',
  workspace: {
    model: {
      objects: [
        { id: 'shop', kind: 'softwareSystem', name: 'Online Shop' },
        ...['Web', 'Orders', 'Stock'].map((name) => ({ id: name.toLowerCase(), kind: 'container', name, parent: 'shop' })),
      ],
      connections: [{ id: 'asks', from: 'web', to: 'stock', label: 'Asks what is left of' }],
    },
    views: [
      { id: 'landscape', positions: { shop: { x: 0, y: 0 } }, connections: [] },
      { id: 'inside-shop', scope: 'shop', positions: { web: { x: 80, y: 80 }, orders: { x: 400, y: 80 }, stock: { x: 720, y: 80 } }, connections: ['asks'] },
    ],
  },
})

async function open(page: Page, url: string, file: string): Promise<DiagramEditor> {
  await page.route(`${url}/diagram.json`, (route) => route.fulfill({ contentType: 'application/json', body: file }))
  await page.goto(`${url}/viewer.html?src=diagram.json`)
  return new DiagramEditor(page)
}

/**
 * Whether all of a text is on the screen, by its box: WebKit's own answer (`toBeInViewport`) cuts
 * what is painted in an SVG at the SVG's own box, which nothing on the screen does.
 */
async function expectInSight(text: Locator): Promise<void> {
  await expect(async () => {
    const box = (await text.boundingBox({ timeout: 1000 }))!
    const screen = text.page().viewportSize()!
    expect(box.width).toBeGreaterThan(0)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(screen.width)
    expect(box.y + box.height).toBeLessThanOrEqual(screen.height)
  }).toPass({ timeout: 10_000 })
}

for (const { canvas, url, painted } of VIEWERS) {
  test.describe(`on ${canvas}`, () => {
    test('J192 A diagram is shown whole, and moves and zooms under the hand', async ({ page, hasTouch, consoleErrors }) => {
      const viewer = await open(page, url, small)
      const said = (words: string) => viewer.canvas.getByText(words, { exact: true }).first()
      for (const words of ['Customer', 'Online Shop', 'Billing']) await expectInSight(said(words))
      // What a line says is text at every zoom, as a name is; the small print is a bar on the painted canvas under a zoom of 0.4 (scene/levels.ts).
      await expectInSight(said('Places orders in'))
      const zoom = painted ? await viewer.canvas.getByTestId('painting').evaluate((picture) => (picture as SVGSVGElement).getScreenCTM()!.a) : 1
      if (zoom >= 0.4) await expectInSight(said('Our own'))
      else await expect(viewer.canvas.getByText('Our own', { exact: true })).toHaveCount(0)
      // The icon of a card, which says what it is.
      if (painted) await expect(viewer.canvas.getByTestId('painting').locator('[data-part=icon] > title')).toHaveText('Amazon Kinesis Data Streams')
      // Which canvas this is.
      await expect(page.locator('.vue-flow')).toHaveCount(painted ? 0 : 1)
      const at = async (words = 'Online Shop') => (await said(words).boundingBox())!
      /** How far apart two cards stand: how large the diagram is shown, whatever its names do. */
      const apart = async () => (await at('Billing')).x + (await at('Billing')).width / 2 - (await at('Customer')).x - (await at('Customer')).width / 2
      const start = await at()

      // Dragged from the empty canvas, and from a card, which nothing moves here: one view.
      const canvasBox = (await viewer.canvas.boundingBox())!
      const empty = { x: canvasBox.x + canvasBox.width / 2, y: canvasBox.y + canvasBox.height * 0.75 }
      if (!hasTouch) {
        for (const from of [empty, { x: start.x + start.width / 2, y: start.y + start.height / 2 }]) {
          const before = await at()
          await page.mouse.move(from.x, from.y)
          await page.mouse.down()
          await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 })
          await page.mouse.up()
          await expect.poll(async () => Math.round((await at()).x - before.x)).toBe(40)
          expect(Math.round((await at()).y - before.y)).toBe(30)
        }
        // The wheel moves the view, half as far as it turns; with Ctrl it zooms, and what is under
        // the pointer stays there.
        let before = await at()
        await page.mouse.move(empty.x, empty.y)
        await page.mouse.wheel(0, 60)
        await expect.poll(async () => Math.round((await at()).y - before.y)).toBe(-30)
        const small = await apart()
        before = await at()
        const under = { x: before.x + before.width / 2, y: before.y + before.height / 2 }
        await page.mouse.move(under.x, under.y)
        await page.keyboard.down('Control')
        await page.mouse.wheel(0, -200)
        await page.keyboard.up('Control')
        await expect.poll(async () => (await apart()) / small).toBeGreaterThan(1.2)
        const after = await at()
        expect(Math.abs(after.x + after.width / 2 - under.x)).toBeLessThan(1.5)
        expect(Math.abs(after.y + after.height / 2 - under.y)).toBeLessThan(1.5)
      } else {
        await viewer.fingerPan({ x: 40, y: 30 })
        await expect.poll(async () => Math.round((await at()).x - start.x)).toBe(40)
        const small = await apart()
        await viewer.pinch(1.5)
        await expect.poll(async () => (await apart()) / small).toBeCloseTo(1.5, 1)
      }

      // The buttons, and the whole of it again.
      const before = await apart()
      await page.getByRole('button', { name: 'Zoom out' }).click()
      await expect.poll(async () => before / (await apart())).toBeCloseTo(1.2, 1)
      await page.getByRole('button', { name: 'Zoom in' }).click()
      await expect.poll(async () => (await apart()) / before).toBeCloseTo(1, 1)
      await page.getByRole('button', { name: 'Fit to screen' }).click()
      await expect.poll(async () => Math.abs((await at()).x - start.x)).toBeLessThan(1)
      expect(consoleErrors).toEqual([])
    })

    test('J192 A diagram opens as "Fit to screen" shows it, however late its lines are laid', async ({ page }) => {
      // The engine that lays them comes when the rest has long been there.
      await page.route('**/*.wasm', async (route) => {
        await new Promise((later) => setTimeout(later, 1500))
        await route.continue()
      })
      const viewer = await open(page, url, inside)
      const card = viewer.canvas.getByText('Orders', { exact: true }).first()
      await expect(card).toBeVisible()
      await expect(viewer.canvas).toHaveAttribute('aria-busy', 'true')
      await expect(viewer.canvas).toHaveAttribute('aria-busy', 'false')
      const frames = () => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
      await frames()
      const opened = (await card.boundingBox())!
      await page.getByRole('button', { name: 'Fit to screen' }).click()
      await frames()
      const fitted = (await card.boundingBox())!
      expect([fitted.x - opened.x, fitted.y - opened.y].map(Math.round)).toEqual([0, 0])
    })

    test('J192 An icon nobody has a picture of leaves its place empty and says so', async ({ page }) => {
      const viewer = await open(page, url, small.replace('aws-amazon-kinesis-data-streams', 'no-such-icon'))
      const why = 'no-such-icon: not in this workspace any more'
      if (painted) await expect(viewer.canvas.getByTestId('painting').locator('[data-part=icon] > title')).toHaveText(why)
      else await expect(viewer.canvas.getByTitle(why)).toHaveCount(1)
      await expect(viewer.canvas.locator('image[href*=no-such], img[src*=no-such]')).toHaveCount(0)
    })

    test('J192 A large diagram is read near and seen as a whole from afar', async ({ page, consoleErrors }) => {
      const viewer = await open(page, url, largeDiagram(12, 20))
      const name = (row: number, column: number) => viewer.canvas.getByText(cardAt(row, column), { exact: true }).first()
      const out = page.getByRole('button', { name: 'Zoom out' })
      const near = page.getByRole('button', { name: 'Zoom in' })
      await expect(near).toBeVisible()
      const picture = page.getByTestId('painting')
      const drawn = () => picture.locator('> g > *').count()

      // As far out as it goes: more of it than near, with its names, and in bars where the small print stands.
      for (let i = 0; i < 12; i++) await out.click()
      if (painted) {
        await expect.poll(drawn).toBeGreaterThan(300)
        await expect.poll(() => picture.locator('text', { hasText: /^System / }).count()).toBeGreaterThan(100)
        await expect(picture.locator('text', { hasText: /^Works in row/ })).toHaveCount(0)
      }
      const afar = painted ? await drawn() : 0
      // Near: a card in the middle of the diagram, its name and what it says of itself.
      for (let i = 0; i < 12; i++) await near.click()
      if (painted) {
        await expect.poll(drawn).toBeLessThan(afar / 3)
        await expect.poll(() => picture.locator('text').count()).toBeGreaterThan(0)
        const { inPage, onScreen } = await picture.evaluate((picture) => {
          const names = [...picture.querySelectorAll('text')].filter((text) => /^System /.test(text.textContent))
          return { inPage: names.length, onScreen: names.filter((text) => (({ x, y }) => x > 0 && y > 0 && x < innerWidth && y < innerHeight)(text.getBoundingClientRect())).length }
        })
        expect(inPage).toBeLessThan(120)
        expect(onScreen).toBeGreaterThan(0)
      }
      // Sought: it glides to the middle, and is there to read.
      await viewer.searchAndOpen(cardAt(11, 19))
      await expectInSight(name(11, 19))
      await expectInSight(viewer.canvas.getByText('Works in row 11', { exact: true }).last())
      expect(consoleErrors).toEqual([])
    })
  })
}

test('J192 What is painted takes the colours of the theme, and a card of a colour of its own stays light', async ({ page }) => {
  const painted = VIEWERS.find((viewer) => viewer.painted)!
  await page.emulateMedia({ colorScheme: 'light' })
  const viewer = await open(page, painted.url, small)
  const look = (words: string) =>
    viewer.canvas
      .getByTestId('painting')
      .locator('g', { has: page.locator('text', { hasText: words }) })
      .first()
      .evaluate((card, words) => {
        const text = [...card.querySelectorAll('text')].find((one) => one.textContent === words)!
        const whole = [...document.querySelectorAll('[data-testid=painting] > g > g')].find((one) => one.contains(text))!
        // Its ground is the first thing over its shadow, which is black in every theme.
        const ground = [...whole.querySelectorAll('rect')].find((one) => !one.getAttribute('fill')!.includes('#000'))!
        return { ink: getComputedStyle(text).fill, ground: getComputedStyle(ground).fill }
      }, words)
  await expect(viewer.canvas.getByText('Online Shop', { exact: true }).first()).toBeVisible()
  const [shop, billing] = [await look('Online Shop'), await look('Billing')]
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expect.poll(async () => (await look('Online Shop')).ground).not.toBe(shop.ground)
  expect((await look('Online Shop')).ink).not.toBe(shop.ink)
  expect(await look('Billing')).toEqual(billing)
})
