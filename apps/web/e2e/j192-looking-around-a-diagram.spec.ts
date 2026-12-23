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

/** A system with two parts, whose text has a link, between a person and another system; a group around the systems. */
const read = JSON.stringify({
  format: 'drillgram-diagram',
  version: 1,
  name: 'Bookshop',
  view: 'landscape',
  workspace: {
    model: {
      objects: [
        { id: 'customer', kind: 'person', name: 'Customer' },
        { id: 'shop', kind: 'softwareSystem', name: 'Online Shop', description: 'Sells [new books](https://books.example/new) to all' },
        { id: 'billing', kind: 'softwareSystem', name: 'Billing', external: true },
        { id: 'web', kind: 'container', name: 'Web App', parent: 'shop', technology: 'Vue' },
        { id: 'stock', kind: 'container', name: 'Stock', parent: 'shop' },
      ],
      connections: [{ id: 'orders', from: 'customer', to: 'shop', label: 'Places orders in' }, { id: 'bills', from: 'shop', to: 'billing', colour: 'blue' }],
    },
    views: [
      {
        id: 'landscape',
        positions: { customer: { x: 40, y: 60 }, shop: { x: 440, y: 60 }, billing: { x: 840, y: 60 } },
        connections: ['orders', 'bills'],
        groups: [{ id: 'ours', name: 'Our own', members: ['shop', 'billing'] }],
      },
      { id: 'inside-shop', scope: 'shop', positions: { web: { x: 80, y: 80 }, stock: { x: 400, y: 80 } }, connections: [] },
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

/** A system whose text is links alone, each on a line of its own, more than the card has room for. */
const cutShort = JSON.stringify({
  format: 'drillgram-diagram',
  version: 1,
  name: 'Bookshop',
  view: 'landscape',
  workspace: {
    model: {
      objects: [{ id: 'shop', kind: 'softwareSystem', name: 'Online Shop', description: Array.from({ length: 12 }, (_, at) => `- [Book ${at}](https://books.example/${at})`).join('\n') }],
      connections: [],
    },
    views: [{ id: 'landscape', positions: { shop: { x: 0, y: 0 } }, connections: [] }],
  },
})

async function open(page: Page, { url, parts }: (typeof VIEWERS)[number], file: string): Promise<DiagramEditor> {
  await page.route(`${url}/diagram.json`, (route) => route.fulfill({ contentType: 'application/json', body: file }))
  await page.goto(`${url}/viewer.html?src=diagram.json`)
  return new DiagramEditor(page, parts)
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

for (const on of VIEWERS) {
  const { painted } = on
  test.describe(`on ${on.canvas}`, () => {
    test('J192 A diagram is shown whole, and moves and zooms under the hand', async ({ page, hasTouch, consoleErrors }) => {
      const viewer = await open(page, on, small)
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
      const viewer = await open(page, on, inside)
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
      const viewer = await open(page, on, small.replace('aws-amazon-kinesis-data-streams', 'no-such-icon'))
      const why = 'no-such-icon: not in this workspace any more'
      if (painted) await expect(viewer.canvas.getByTestId('painting').locator('[data-part=icon] > title')).toHaveText(why)
      else await expect(viewer.canvas.getByTitle(why)).toHaveCount(1)
      await expect(viewer.canvas.getByRole('group').getByRole('img', { name: 'no-such-icon', exact: true })).toHaveCount(1)
      await expect(viewer.canvas.locator('image[href*=no-such], img[src*=no-such]')).toHaveCount(0)
    })

    test('J192 A screen reader finds the cards, what they say and the lines by the names they have', async ({ page, consoleErrors }) => {
      const viewer = await open(page, on, read)
      await expect(viewer.cards).toHaveCount(3)
      for (const name of ['Customer', 'Online Shop', 'Billing']) await expect(viewer.element(name)).toBeVisible()
      const shop = viewer.element('Online Shop')
      await expect(shop).toHaveAccessibleDescription(/arrow keys go to the next card that way.*Enter opens it/)
      for (const words of ['Online Shop', /^Software system$/i, 'Sells new books to all']) await expect(shop.getByText(words, { exact: true })).toHaveCount(1)
      await expect(viewer.element('Billing').getByText('External system')).toHaveCount(1)
      await expect(shop.getByRole('link')).toHaveAccessibleName('new books')
      await expect(shop.getByRole('button', { name: 'Open Online Shop, 2 parts', exact: true })).toBeVisible()
      await expect(viewer.canvas.getByRole('button', { name: 'Customer to Online Shop: Places orders in', exact: true })).toHaveCount(1)
      await expect(viewer.canvas.getByRole('button', { name: 'Online Shop to Billing', exact: true })).toHaveAttribute('data-colour', 'blue')
      await expect(viewer.canvas.getByRole('button', { name: 'Group Our own', exact: true })).toBeVisible()
      // The painting itself says nothing: it would say it all twice.
      if (painted) await expect(viewer.canvas.locator('svg[aria-hidden=true]').and(viewer.canvas.getByTestId('painting'))).toHaveCount(1)
      expect(consoleErrors).toEqual([])
    })

    test('J192 The keyboard goes from card to card and to the lines, opens a box and comes back', async ({ page, hasTouch }) => {
      test.skip(hasTouch, 'The keyboard: a touch screen has none at hand')
      const viewer = await open(page, on, read)
      const [customer, shop, billing] = ['Customer', 'Online Shop', 'Billing'].map((name) => viewer.element(name)) as [Locator, Locator, Locator]
      const line = (name: string) => viewer.canvas.getByRole('button', { name, exact: true })
      await expect(customer).toHaveAttribute('tabindex', '0')
      await expect(shop).toHaveAttribute('tabindex', '-1')
      await viewer.tabTo(customer)
      // The focus is seen: a ring of 3:1 at the least.
      expect((await viewer.focusRing()).ratio).toBeGreaterThanOrEqual(3)
      await page.keyboard.press('ArrowRight')
      await expect(shop).toBeFocused()
      await expect(customer).toHaveAttribute('tabindex', '-1')
      // Its link is the next stop, then the lines, one stop with the arrow keys between them.
      await page.keyboard.press('Tab')
      await expect(shop.getByRole('link', { name: 'new books' })).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(line('Customer to Online Shop: Places orders in')).toBeFocused()
      expect((await viewer.focusRing()).ratio).toBeGreaterThanOrEqual(3)
      if (painted) {
        // The painted line is thicker with it: 3 px of the screen, from further out too.
        await viewer.zoomWithWheel(400)
        const wide = () => viewer.canvas.getByTestId('painting').locator('[data-piece="line:orders"] > path').first().evaluate((path: SVGPathElement) => parseFloat(getComputedStyle(path).strokeWidth) * path.getScreenCTM()!.a)
        await expect.poll(wide).toBeCloseTo(3, 1)
      }
      await page.keyboard.press('ArrowDown')
      await expect(line('Online Shop to Billing')).toBeFocused()
      await page.keyboard.press('Tab')
      expect(await viewer.canvas.evaluate((canvas) => document.activeElement!.closest('[role=group][aria-label], [data-testid=relationship]') === null || !canvas.contains(document.activeElement))).toBe(true)
      await page.keyboard.press('Shift+Tab')
      await expect(line('Online Shop to Billing')).toBeFocused()
      // Space selects, Escape lets go, of the focus too. A line as well, but not on Vue Flow: its
      // lines listen for `key-down`, which no browser sends.
      for (const thing of painted ? [line('Online Shop to Billing'), billing] : [billing]) {
        await thing.focus()
        await page.keyboard.press('Space')
        await viewer.expectSelected(thing)
        await page.keyboard.press('Escape')
        await viewer.expectSelected(thing, false)
        await expect(thing).not.toBeFocused()
      }
      // Enter opens a box, the keyboard then on its first part; back up, on the box again.
      await shop.focus()
      await page.keyboard.press('Enter')
      await expect(viewer.title).toHaveText('Online Shop')
      await expect(viewer.element('Web App')).toBeFocused()
      await expect(viewer.canvas.getByTestId('boundary-name')).toContainText('Online Shop')
      await page.keyboard.press('Alt+ArrowUp')
      await expect(viewer.title).toHaveText('Overview')
      await expect(shop).toBeFocused()
      // A card out of sight comes to the middle as the keyboard comes to it.
      const canvasBox = (await viewer.canvas.boundingBox())!
      await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2)
      for (const [key, card] of [['ArrowLeft', customer], ['ArrowRight', shop], ['ArrowRight', billing]] as const) {
        await page.mouse.wheel(0, 3000)
        await expect(card).not.toBeInViewport()
        await page.keyboard.press(key)
        await expect(card).toBeFocused()
        await expect.poll(async () => {
          const box = (await card.boundingBox())!
          return Math.hypot(box.x + box.width / 2 - canvasBox.x - canvasBox.width / 2, box.y + box.height / 2 - canvasBox.y - canvasBox.height / 2)
        }).toBeLessThan(5)
      }
    })

    test('J192 A press selects a card, follows its link, and opens it', async ({ page, context, hasTouch }) => {
      await context.route('https://books.example/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>New books</title>' }))
      const viewer = await open(page, on, read)
      const [customer, shop, billing] = ['Customer', 'Online Shop', 'Billing'].map((name) => viewer.element(name)) as [Locator, Locator, Locator]
      const press = (thing: Locator) => (hasTouch ? thing.tap() : thing.click())
      const name = (card: Locator, words: string) => card.getByText(words, { exact: true })
      await press(name(customer, 'Customer'))
      await viewer.expectSelected(customer)
      // Another one instead, both with Ctrl, none where the canvas is empty.
      await press(name(billing, 'Billing'))
      await viewer.expectSelected(billing)
      await viewer.expectSelected(customer, false)
      if (!hasTouch) {
        await name(customer, 'Customer').click({ modifiers: ['ControlOrMeta'] })
        await viewer.expectSelected(customer)
        await viewer.expectSelected(billing)
      }
      // A line where it says what it is.
      const line = viewer.canvas.getByRole('button', { name: 'Customer to Online Shop: Places orders in', exact: true })
      await press(line)
      await viewer.expectSelected(line)
      await viewer.clickCanvas()
      await expect(viewer.selectedCards).toHaveCount(0)
      await viewer.expectSelected(line, false)
      // The link opens in a page of its own, which is told nothing of this one.
      const link = shop.getByRole('link', { name: 'new books' })
      if (painted && !hasTouch) {
        // It lies over its words as they are painted: as small as a tablet shows them they are bars.
        const [there, words] = await Promise.all([link, viewer.canvas.getByTestId('painting').locator('text', { hasText: /^new books$/ })].map(async (one) => (await one.boundingBox())!))
        for (const side of ['x', 'width'] as const) expect(Math.abs(there![side] - words![side])).toBeLessThan(1.5)
        expect(Math.abs(there!.y + there!.height / 2 - words!.y - words!.height / 2)).toBeLessThan(2)
      }
      const [books] = await Promise.all([context.waitForEvent('page'), press(link)])
      await expect(books).toHaveTitle('New books')
      expect(await books.evaluate(() => [document.referrer, window.opener])).toEqual(['', null])
      await books.close()
      // The magnifier keeps its 24 px of the screen from afar. It opens, and so does a double-click on a box with parts.
      const size = async () => Math.round((await viewer.openButton('Online Shop').boundingBox())!.width)
      for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
      await expect.poll(size).toBe(24)
      await page.getByRole('button', { name: 'Fit to screen' }).click()
      await press(viewer.openButton('Online Shop'))
      await expect(viewer.title).toHaveText('Online Shop')
      await viewer.backTo('Overview')
      await expect(shop).toBeVisible()
      if (hasTouch) await viewer.doubleTap('Online Shop', 'Online Shop')
      else await name(shop, 'Online Shop').dblclick()
      await expect(viewer.title).toHaveText('Online Shop')
    })

    test('J192 A link in a text cut short is pressed where it is seen, and nowhere else', async ({ page }) => {
      const viewer = await open(page, on, cutShort)
      const shop = viewer.element('Online Shop')
      const kind = shop.getByText('Software system', { exact: true })
      const links = () => shop.getByRole('link', { name: /^Book/, includeHidden: true }).evaluateAll((links) => links.map((link) => {
        const { x, y, width, height } = link.getBoundingClientRect()
        // Whether a press in the middle of it meets it.
        return { middle: y + height / 2, pressed: document.elementFromPoint(x + width / 2, y + height / 2)?.closest('a') === link }
      }))
      await expect.poll(async () => (await links()).filter(({ pressed }) => pressed).length).toBeGreaterThan(1)
      const all = await links()
      expect(all).toHaveLength(12)
      // Those over what the card says at its foot, from the first on, and none that lies under it or further down.
      const foot = (await kind.boundingBox())!.y
      const seen = all.filter(({ pressed }) => pressed)
      expect(all.slice(0, seen.length)).toEqual(seen)
      expect(seen.at(-1)!.middle).toBeLessThan(foot)
      expect(seen.length).toBeLessThan(8)
    })

    test('J192 A large diagram is read near and seen as a whole from afar', async ({ page, consoleErrors, hasTouch }) => {
      const viewer = await open(page, on, largeDiagram(12, 20))
      const name = (row: number, column: number) => viewer.canvas.getByText(cardAt(row, column), { exact: true }).first()
      const out = page.getByRole('button', { name: 'Zoom out' })
      const near = page.getByRole('button', { name: 'Zoom in' })
      await expect(near).toBeVisible()
      const picture = page.getByTestId('painting')
      const drawn = () => picture.locator('> g > *').count()

      // As far out as it goes: more of it than near, with its names, and in bars where the small print stands.
      for (let i = 0; i < 12; i++) await out.click()
      if (painted) {
        // How far out is written over nothing that is painted: the browser would style it all anew at each step.
        expect(await picture.evaluate((picture) => getComputedStyle(picture).getPropertyValue('--zoom'))).toBe('')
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
      if (painted && !hasTouch) {
        // A magnifier stays as large as it was pressed, half a second of the page's clock too, and is
        // let go of; then it is 24 px of the screen again.
        await viewer.searchAndOpen(cardAt(5, 9))
        const magnifier = viewer.openButton(cardAt(5, 9))
        const wide = async () => Math.round((await magnifier.boundingBox())!.width)
        await expect.poll(wide).toBe(24)
        await magnifier.hover()
        await page.mouse.down()
        await page.keyboard.down('Control')
        await page.mouse.wheel(0, 100)
        await page.keyboard.up('Control')
        await expect.poll(wide).toBeLessThan(23)
        const pressed = await wide()
        await page.clock.runFor(500)
        expect(await wide()).toBe(pressed)
        await page.mouse.move(2, 2)
        await page.mouse.up()
        await expect.poll(wide).toBe(24)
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
  const viewer = await open(page, painted, small)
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
