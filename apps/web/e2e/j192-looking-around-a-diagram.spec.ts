import { test, expect } from './fixtures.ts'
import type { Locator, Page } from '@playwright/test'
import { DiagramEditor } from './pages/editor.ts'
import { cardAt, holdLines, largeDiagram } from './support/largeDiagram.ts'
import { CANVAS } from './support/canvas.ts'
import { LOOKED_AT } from './support/viewer.ts'

// J192 Looking around a diagram: docs/journeys.md#j192-looking-around-a-diagram
// The same in the editor and in the viewer.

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

/** A workspace of these objects with these views, the first of them opened, or the one named. */
const file = (objects: object[], views: { id: string; [more: string]: unknown }[], { connections = [], ...more }: { connections?: object[]; interactions?: object; decisions?: object[] } = {}, view = views[0]!.id) =>
  JSON.stringify({ format: 'drillgram-diagram', version: 1, name: 'Bookshop', view, workspace: { model: { objects, connections }, views, ...more } })

/** Three lifelines, their messages and an alternative of two operands; and the same as a timing diagram. */
const LIFELINES = ['Customer', 'Shop', 'Bank'].map((name) => ({ id: name.toLowerCase(), kind: 'softwareSystem', name }))
const across = { customer: { x: 0, y: 0 }, shop: { x: 300, y: 0 }, bank: { x: 600, y: 0 } }
const drawnInTime = (notation: 'umlSequence' | 'umlTiming') =>
  file(LIFELINES, [{ id: 'landscape', positions: across, connections: [] }, { id: 'buying', name: 'Buying', positions: across, connections: [], interaction: 'i1', notation }], {
    interactions: {
      i1: {
        lifelines: [{ object: 'customer' }, { object: 'shop' }, ...(notation === 'umlTiming' ? [] : [{ object: 'bank' }])],
        fragments: [
          { id: 'm1', kind: 'sync', from: 'customer', to: 'shop', text: 'order()', ...(notation === 'umlTiming' && { at: 2 }) },
          ...(notation === 'umlTiming'
            ? []
            : [
                {
                  id: 'f1',
                  operator: 'alt',
                  operands: [
                    { guard: 'paid', fragments: [{ id: 'm2', kind: 'async', from: 'shop', to: 'bank', text: 'book' }] },
                    { guard: 'else', fragments: [{ id: 'm3', kind: 'sync', from: 'shop', to: 'shop', text: 'cancel' }] },
                  ],
                },
              ]),
          { id: 'm4', kind: 'reply', from: 'shop', to: 'customer', text: 'done', ...(notation === 'umlTiming' && { at: 6 }) },
        ],
        ...(notation === 'umlTiming' && {
          stateChanges: [{ id: 's1', lifeline: 'customer', at: 0, state: 'Idle' }, { id: 's2', lifeline: 'customer', at: 3, state: 'Waiting' }, { id: 's3', lifeline: 'shop', at: 0, state: 'Open' }],
          timeConstraints: [{ id: 'c1', lifeline: 'shop', from: 2, to: 6, text: '{t..t+4}' }],
        }),
      },
    },
  }, 'buying')

/** A flow of three steps, drawn as a sequence. */
const flow = file(LIFELINES, [{ id: 'landscape', positions: across, connections: ['orders', 'books'] }, { id: 'buying', name: 'Buying', positions: across, connections: [], flow: { style: 'sequence', steps: [{ id: 's1', connection: 'orders', text: 'Orders a book' }, { id: 's2', connection: 'books', text: 'Books the price' }, { id: 's3', connection: 'orders', text: 'Says when', reverse: true }] } }], {
  connections: [{ id: 'orders', from: 'customer', to: 'shop', label: 'Orders in' }, { id: 'books', from: 'shop', to: 'bank', label: 'Books at' }],
}, 'buying')

/** A box in another, opened: its own connection to a neighbour is no part's yet, so that it runs to the frame. */
const ofTheBox = file(
  [{ id: 'shop', kind: 'softwareSystem', name: 'Online Shop' }, { id: 'web', kind: 'container', name: 'Web', parent: 'shop' }, { id: 'billing', kind: 'softwareSystem', name: 'Billing' }],
  [{ id: 'landscape', positions: { shop: { x: 0, y: 0 }, billing: { x: 600, y: 0 } }, connections: ['bills'] }, { id: 'inside-shop', scope: 'shop', positions: { web: { x: 80, y: 80 } }, connections: [] }],
  { connections: [{ id: 'bills', from: 'shop', to: 'billing', label: 'Sends bills to' }] },
  'inside-shop',
)

/** What stands on a box: a note stuck on it with a link in it, a figure kept as it was drawn, a command wider than its card. */
const written = file(
  [
    { id: 'shop', kind: 'softwareSystem', name: 'Online Shop', description: 'Runs:\n\n```sh\ndocker run --rm --publish 8080:8080 --env DATABASE=books registry.example/shop:latest\n```' },
    { id: 'note', kind: 'box', name: 'Ask', shape: 'stickyNote', description: 'Ask [the owner](https://books.example/owner) first' },
    { id: 'cloud', kind: 'box', name: 'Old cloud', svg: { width: 200, height: 120, parts: [{ type: 'ellipse', cx: 100, cy: 60, rx: 98, ry: 58, stroke: '#1e1e1e', strokeWidth: 2 }] } },
  ],
  [{ id: 'landscape', positions: { shop: { x: 0, y: 0 }, note: { x: 280, y: 200 }, cloud: { x: 500, y: 0 } }, sizes: { shop: { width: 320, height: 240 } }, attached: { note: 'shop' }, connections: [] }],
)

/** What has tools and a decision: a box, and two signs too small to hold their tools, a state machine's start and a decision of an activity. */
const signs = file(
  [
    { id: 'shop', kind: 'softwareSystem', name: 'Online Shop' },
    { id: 'start', kind: 'box', name: 'Start', uml: { metaclass: 'Pseudostate', kind: 'initial' } },
    { id: 'paid', kind: 'box', name: 'Paid', uml: { metaclass: 'DecisionNode' } },
  ],
  [{ id: 'landscape', positions: { shop: { x: 0, y: 0 }, start: { x: 340, y: 40 }, paid: { x: 520, y: 30 } }, sizes: { shop: { width: 220, height: 120 }, start: { width: 40, height: 40 }, paid: { width: 60, height: 60 } }, connections: [] }],
  { decisions: [{ number: 1, title: 'Sell books', status: 'accepted', date: '2026-01-01', boxes: ['shop'] }] },
)

async function open(page: Page, { url }: (typeof LOOKED_AT)[number], file: string): Promise<DiagramEditor> {
  if (url === undefined) return openLocked(page, new DiagramEditor(page), file)
  await page.route(`${url}/diagram.json`, (route) => route.fulfill({ contentType: 'application/json', body: file }))
  await page.goto(`${url}/viewer.html?src=diagram.json`)
  return new DiagramEditor(page)
}

/**
 * The same in the editor, in a workspace of its own that is locked: nothing is changed, as in the viewer.
 * The editor leaves the view of a diagram that is in sight where it is; the viewer always shows it as
 * "Fit to screen" does, so that is pressed here.
 */
async function openLocked(page: Page, editor: DiagramEditor, file: string): Promise<DiagramEditor> {
  const { name, view, workspace } = JSON.parse(file) as { name: string; view: string; workspace: object }
  await editor.open()
  const from = page.url()
  await editor.importWorkspace(name, [{ id: 'brought', type: 'change', at: '2026-11-27T09:00:00.000Z', event: { type: 'workspaceBrought', workspace } }])
  await page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
  await expect(editor.cards.first()).toBeVisible()
  await editor.toggleLock()
  await page.goto(`${page.url()}/view/${view}`)
  // The lines of 240 cards take past 5 s where another journey has the same core (docs/agents/testing.md).
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Fit to screen' }).click()
  return editor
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

for (const on of LOOKED_AT) {
  test.describe(on.where, () => {
    test('J192 A diagram is shown whole, and moves and zooms under the hand', async ({ page, hasTouch, consoleErrors }) => {
      const viewer = await open(page, on, small)
      const said = (words: string) => viewer.canvas.getByText(words, { exact: true }).first()
      for (const words of ['Customer', 'Online Shop', 'Billing']) await expectInSight(said(words))
      // What a line says is text at every zoom, as a name is; the small print is a bar under a zoom of 0.4 (scene/levels.ts).
      await expectInSight(said('Places orders in'))
      const zoom = await viewer.canvas.getByTestId('painting').evaluate((picture) => (picture as SVGSVGElement).getScreenCTM()!.a)
      if (zoom >= 0.4) await expectInSight(said('Our own'))
      else await expect(viewer.canvas.getByText('Our own', { exact: true })).toHaveCount(0)
      // The icon of a card, which says what it is.
      await expect(viewer.canvas.getByTestId('painting').locator('[data-part=icon] > title')).toHaveText('Amazon Kinesis Data Streams')
      // Found and measured in one step: as the core comes, the words are painted anew, and those found before are gone.
      const at = async (words = 'Online Shop') => said(words).evaluateAll(([element]) => element!.getBoundingClientRect().toJSON() as DOMRect)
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
      test.skip(on.url === undefined, 'The editor leaves the view of a diagram that is in sight where it is')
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
      await expect(viewer.canvas.getByTestId('painting').locator('[data-part=icon] > title')).toHaveText(why)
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
      await expect(viewer.canvas.locator('svg[aria-hidden=true]').and(viewer.canvas.getByTestId('painting'))).toHaveCount(1)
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
      // The painted line is thicker with it: 3 px of the screen, from further out too.
      await viewer.zoomWithWheel(400)
      const wide = () => viewer.canvas.getByTestId('painting').locator('[data-piece="line:orders"] > path').first().evaluate((path: SVGPathElement) => parseFloat(getComputedStyle(path).strokeWidth) * path.getScreenCTM()!.a)
      await expect.poll(wide).toBeCloseTo(3, 1)
      await page.keyboard.press('ArrowDown')
      await expect(line('Online Shop to Billing')).toBeFocused()
      await page.keyboard.press('Tab')
      expect(await viewer.canvas.evaluate((canvas) => document.activeElement!.closest('[role=group][aria-label], [data-testid=relationship]') === null || !canvas.contains(document.activeElement))).toBe(true)
      await page.keyboard.press('Shift+Tab')
      await expect(line('Online Shop to Billing')).toBeFocused()
      // Space selects, Escape lets go, of the focus too. A line as well.
      for (const thing of [line('Online Shop to Billing'), billing]) {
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
      if (!hasTouch) {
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
      if (hasTouch) await viewer.doubleTap('Online Shop', { words: 'Online Shop' })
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

    test('J192 The name of a frame at the top is clear of the title, drawn larger far out', async ({ page, consoleErrors }) => {
      // A phone, held in the hand: there the title and its tabs stand over most of the width.
      await page.setViewportSize({ width: 393, height: 750 })
      // All of it is shown, and a part.
      for (const [rows, columns] of [[5, 2], [9, 2]] as const) {
        const file = JSON.parse(largeDiagram(rows, columns)) as { workspace: { views: { groups: object[] }[] } }
        Object.assign(file.workspace.views[0]!.groups[0]!, { type: 'Availability zone' })
        const viewer = await open(page, on, JSON.stringify(file))
        const words = page.getByTestId('painting').locator('text').filter({ hasText: /^First row$|^\[Availability zone\]$/ })
        await expect(words).toHaveCount(2)
        await expect.poll(async () => viewer.outOfSight(await words.all(), { title: viewer.titleRow }), { message: `${rows} times ${columns} cards` }).toEqual([])
        await expect(viewer.titleRow).toBeVisible()
      }
      expect(consoleErrors).toEqual([])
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
      // How far out is written over nothing that is painted: the browser would style it all anew at each step.
      expect(await picture.evaluate((picture) => getComputedStyle(picture).getPropertyValue('--zoom'))).toBe('')
      await expect.poll(drawn).toBeGreaterThan(300)
      await expect.poll(() => picture.locator('text', { hasText: /^System / }).count()).toBeGreaterThan(100)
      await expect(picture.locator('text', { hasText: /^Works in row/ })).toHaveCount(0)
      // Each card has its name, and no other text but the keywords over one.
      await expect(picture.locator('[data-of=card]:not(:has(text))')).toHaveCount(0)
      const named = ':is([data-part=title], [data-part=keywords])'
      await expect(picture.locator(`[data-of=card] text:not(${named}, ${named} *)`)).toHaveCount(0)
      const afar = await drawn()
      // Near: a card in the middle of the diagram, its name and what it says of itself.
      for (let i = 0; i < 12; i++) await near.click()
      await expect.poll(drawn).toBeLessThan(afar / 3)
      await expect.poll(() => picture.locator('text').count()).toBeGreaterThan(0)
      const { inPage, onScreen } = await picture.evaluate((picture) => {
        const names = [...picture.querySelectorAll('text')].filter((text) => /^System /.test(text.textContent))
        return { inPage: names.length, onScreen: names.filter((text) => (({ x, y }) => x > 0 && y > 0 && x < innerWidth && y < innerHeight)(text.getBoundingClientRect())).length }
      })
      expect(inPage).toBeLessThan(120)
      expect(onScreen).toBeGreaterThan(0)
      if (!hasTouch) {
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

    test("J192 A large diagram's lines in sight are laid before all the others, and stay as they are", async ({ page, consoleErrors }) => {
      // The lines in sight come without the ask for all of them, which waits here.
      const viewer = await open(page, on, largeDiagram(12, 20, { around: true }))
      const lines = await holdLines(page)
      await page.reload()
      // Drawn first: a browser takes a while over 240 cards.
      await viewer.canvas.getByText(/^System /).first().waitFor()
      await expect.poll(lines.held).toBeGreaterThan(0)
      /** The lines to the next card but one with both ends in sight, by the row and the card they start from: how each runs, and whether round the card between. */
      const ways = () =>
        viewer.canvas.evaluate((canvas, path) => {
          const room = canvas.getBoundingClientRect()
          const found: Record<string, { way: string; around: boolean }> = {}
          for (const line of canvas.querySelectorAll<SVGPathElement>(path)) {
            const [start, end] = [line.getPointAtLength(0), line.getPointAtLength(line.getTotalLength())]
            // From card to card in a row: 100 to the next one, 420 to the one after that.
            if (Math.abs(end.x - start.x) < 250) continue
            const inSight = [start, end].every((at) => {
              const { x, y } = at.matrixTransform(line.getScreenCTM()!)
              return x > room.x + 30 && x < room.right - 30 && y > room.y + 70 && y < room.bottom - 90
            })
            // Half way it is over the card between or under it, which stands from 80 to 200 in its row of 240 px.
            const level = line.getPointAtLength(line.getTotalLength() / 2).y % 240
            if (inSight) found[`${Math.round(start.x)} ${Math.floor(start.y / 240)}`] = { way: line.getAttribute('d')!, around: level < 80 || level > 200 }
          }
          return found
        }, CANVAS.path)
      const allAround = async () => {
        const found = Object.values(await ways())
        return found.length > 3 && found.every(({ around }) => around)
      }
      await expect.poll(allAround).toBe(true)
      await expect(viewer.canvas).toHaveAttribute('aria-busy', 'true')
      const first = await ways()

      // Moved on by three cards, to where more are, whichever end it opened at: those that come in sight are laid, and none that was drawn moves.
      const zoom = await viewer.canvas.evaluate((canvas, path) => canvas.querySelector<SVGPathElement>(path)!.getScreenCTM()!.a, CANVAS.path)
      const starts = Object.keys(first).map((line) => Number(line.split(' ')[0]))
      // The lines looked at start from 260 to 5,060.
      const leftOfMiddle = Math.min(...starts) + Math.max(...starts) < 260 + 5060
      await viewer.pan({ x: (leftOfMiddle ? -1 : 1) * 1000 * zoom, y: 0 })
      await expect.poll(async () => Object.keys(await ways()).some((line) => !(line in first))).toBe(true)
      await expect.poll(allAround).toBe(true)
      const then = await ways()
      for (const [line, { way }] of Object.entries(then)) if (line in first) expect(way, line).toBe(first[line]!.way)

      // All are laid: these run as they did.
      await lines.lay()
      await expect(viewer.canvas).toHaveAttribute('aria-busy', 'false')
      expect(await ways()).toMatchObject(then)
      expect(await allAround()).toBe(true)
      expect(consoleErrors).toEqual([])
    })
  })
}

for (const on of LOOKED_AT) {
  test.describe(`${on.where}, what stands on the canvas`, () => {
    test('J192 The minimap shows the whole diagram small, and moves the view', async ({ page, hasTouch, consoleErrors }) => {
      const viewer = await open(page, on, read)
      const minimap = viewer.canvas.getByRole('img', { name: 'Minimap' })
      const cards = minimap.getByTestId('minimap-card')
      const [shop, customer] = [viewer.element('Online Shop'), viewer.element('Customer')]
      await expect(shop).toBeVisible()
      // All is in sight: none over it. A card out of sight: there it is, top right, each card in it.
      await expect(minimap).toHaveCount(0)
      await (hasTouch ? viewer.fingerPan({ x: -500, y: 0 }) : viewer.pan({ x: -900, y: 0 }))
      await expect(customer).not.toBeInViewport()
      await expect(minimap).toBeVisible()
      await expect(cards).toHaveCount(3)
      const [map, canvas] = [(await minimap.boundingBox())!, (await viewer.canvas.boundingBox())!]
      expect([map.width, map.height]).toEqual([180, 120])
      expect(Math.abs(map.x + map.width - canvas.x - canvas.width + 15)).toBeLessThan(3)
      expect(map.y - canvas.y).toBeLessThan(20)
      // The cards stand in it as they do on the canvas, one colour for those that are not selected.
      const boxes = async (all: Locator) => (await all.all()).reduce(async (made, one) => [...(await made), (await one.boundingBox())!], Promise.resolve([] as { x: number; y: number; width: number; height: number }[]))
      const [little, large] = [await boxes(cards), await boxes(viewer.cards)]
      const small = little[0]!.width / large[0]!.width
      for (const [at, card] of large.entries()) expect(Math.abs(little[at]!.x - little[0]!.x - (card.x - large[0]!.x) * small)).toBeLessThan(1)
      // The part on the screen is left clear, what is beyond it lies under a veil: there, not under the card that is out of sight.
      const veiled = (x: number, y: number) => minimap.evaluate((svg, at) => {
        const veil = svg.lastElementChild as SVGPathElement
        const inIt = new DOMPoint(at.x, at.y).matrixTransform(veil.getScreenCTM()!.inverse())
        // Filled by the even-odd rule, as it is drawn.
        const path = new Path2D(veil.getAttribute('d')!)
        return document.createElement('canvas').getContext('2d')!.isPointInPath(path, inIt.x, inIt.y, getComputedStyle(veil).fillRule as CanvasFillRule)
      }, { x, y })
      expect(await veiled(little[0]!.x + 2, little[0]!.y + 2)).toBe(true)
      const at = async () => (await customer.boundingBox())!
      const middle = { x: map.x + map.width / 2, y: map.y + map.height / 2 }

      // Dragged in, the part on the screen goes with the hand: the cards the other way, further than the hand.
      const before = await at()
      const [scale, by] = [1 / small, { x: 18, y: 6 }]
      if (hasTouch) await viewer.fingerDragBy(minimap, by)
      else {
        await page.mouse.move(middle.x, middle.y)
        await page.mouse.down()
        await page.mouse.move(middle.x + by.x, middle.y + by.y, { steps: 6 })
        await page.mouse.up()
      }
      await expect.poll(async () => (await at()).x - before.x).toBeLessThan(-by.x * scale * 0.5)
      expect((await at()).y - before.y).toBeLessThan(-by.y * scale * 0.5)
      expect((await at()).x - before.x).toBeGreaterThan(-by.x * scale * 1.2)
      if (!hasTouch) {
        // No longer held, it stays.
        const left = await at()
        await page.mouse.move(middle.x - 40, middle.y)
        expect(await at()).toEqual(left)
        // The wheel over it zooms, without a key, about the middle of the canvas.
        const point = async () => ((canvas.x + canvas.width / 2 - (await at()).x) / (await at()).width)
        const was = await point()
        await page.mouse.wheel(0, -200)
        await expect.poll(async () => (await at()).width / left.width).toBeGreaterThan(1.2)
        expect(Math.abs((await point()) - was)).toBeLessThan(0.02)
      }

      // A card that is selected is one in it too.
      await page.getByRole('button', { name: 'Fit to screen' }).click()
      await expect(minimap).toHaveCount(0)
      await (hasTouch ? shop.tap() : shop.click())
      await (hasTouch ? viewer.fingerPan({ x: -500, y: 0 }) : viewer.pan({ x: -900, y: 0 }))
      const colours = () => cards.evaluateAll((all) => all.map((card) => getComputedStyle(card).fill))
      await expect.poll(async () => { const [a, b, c] = await colours(); return a === c && a !== b }).toBe(true)
      // The marks of the view stand on it (J73).
      if (!hasTouch) {
        await viewer.setMark(1)
        await expect(minimap.getByTestId('minimap-mark')).toHaveText(['1'])
        const number = (await minimap.getByTestId('minimap-mark').locator('circle').boundingBox())!
        expect(Math.round(number.width)).toBeGreaterThanOrEqual(11)
        expect(Math.round(number.width)).toBeLessThanOrEqual(14)
      }
      // In an opened box its frame is in it, around the parts.
      await page.getByRole('button', { name: 'Fit to screen' }).click()
      await (hasTouch ? viewer.openButton('Online Shop').tap() : viewer.openButton('Online Shop').click())
      await expect(viewer.title).toHaveText('Online Shop')
      await expect(viewer.element('Web App')).toBeVisible()
      await (hasTouch ? viewer.fingerPan({ x: -600, y: 0 }) : viewer.pan({ x: -900, y: 0 }))
      const frame = (await minimap.getByTestId('minimap-frame').boundingBox())!
      // Beside it the two the box is joined to.
      const parts = (await boxes(cards)).filter((card) => card.x > frame.x && card.x + card.width < frame.x + frame.width && card.y > frame.y && card.y + card.height < frame.y + frame.height)
      expect([await cards.count(), parts.length]).toEqual([4, 2])
      expect(consoleErrors).toEqual([])
    })

    test('J192 A sequence diagram says its messages and fragments, and one is selected at a time', async ({ page, hasTouch, consoleErrors }) => {
      const viewer = await open(page, on, drawnInTime('umlSequence'))
      const press = (thing: Locator) => (hasTouch ? thing.tap() : thing.click())
      const named = (name: string) => viewer.canvas.getByRole('button', { name, exact: true })
      const [order, book, cancel] = [named('Customer to Shop: order()'), named('Shop to Bank: book'), named('Shop to Shop: cancel')]
      const alt = named('Fragment alt')
      for (const message of [order, book, cancel, named('Shop to Customer: done')]) await expect(message).toHaveAttribute('aria-pressed', 'false')
      await expect(viewer.interactionMessages).toHaveCount(4)
      await expect(order).toHaveAttribute('data-kind', 'sync')
      await expect(alt).toHaveText('alt')
      for (const guard of ['[paid]', '[else]']) await expect(viewer.canvas.getByTestId('interaction-fragment').getByText(guard, { exact: true })).toHaveCount(1)

      // Pressed at its words, a message is selected, seen by a ring; then a fragment by its operator, a card, none.
      await press(order.getByText('order()'))
      await expect(order).toHaveAttribute('aria-pressed', 'true')
      await press(alt)
      await expect(alt).toHaveAttribute('aria-pressed', 'true')
      await expect(order).toHaveAttribute('aria-pressed', 'false')
      await press(viewer.element('Bank').getByText('Bank', { exact: true }))
      await viewer.expectSelected(viewer.element('Bank'))
      await expect(alt).toHaveAttribute('aria-pressed', 'false')
      await press(cancel.getByText('cancel'))
      await expect(cancel).toHaveAttribute('aria-pressed', 'true')
      await viewer.expectSelected(viewer.element('Bank'), false)
      await viewer.clickCanvas()
      await expect(viewer.canvas.locator('[aria-pressed=true]')).toHaveCount(0)
      // The frame of a fragment lets a press through to what it stands around.
      const inside = (await viewer.canvas.getByTestId('interaction-fragment').boundingBox())!
      await (hasTouch ? page.touchscreen.tap(inside.x + inside.width - 12, inside.y + 12) : page.mouse.click(inside.x + inside.width - 12, inside.y + 12))
      await expect(viewer.canvas.locator('[aria-pressed=true]')).toHaveCount(0)

      if (!hasTouch) {
        // Each is a stop of Tab, the focus seen, and Enter selects it.
        await viewer.tabTo(alt)
        expect((await viewer.focusRing()).ratio).toBeGreaterThanOrEqual(3)
        await page.keyboard.press('Tab')
        await expect(order).toBeFocused()
        expect((await viewer.focusRing()).ratio).toBeGreaterThanOrEqual(3)
        await page.keyboard.press('Enter')
        await expect(order).toHaveAttribute('aria-pressed', 'true')
        await page.keyboard.press('Tab')
        await expect(book).toBeFocused()
        // Out of sight, it comes to the middle with the focus, as a card does.
        await viewer.canvas.hover({ position: { x: 600, y: 500 } })
        await page.mouse.wheel(0, 3000)
        await expect(cancel).not.toBeInViewport()
        await page.keyboard.press('Tab')
        await expect(cancel).toBeFocused()
        await expectInSight(cancel)
      }
      expect(consoleErrors).toEqual([])
    })

    test('J192 A timing diagram says its states, their changes, its constraints and messages', async ({ page, hasTouch, consoleErrors }) => {
      const viewer = await open(page, on, drawnInTime('umlTiming'))
      const press = (thing: Locator) => (hasTouch ? thing.tap() : thing.click())
      const named = (name: string) => viewer.canvas.getByRole('button', { name, exact: true })
      const [waiting, limit, order] = [named('State Waiting of Customer at 3'), named('Constraint {t..t+4} of Shop'), named('Customer to Shop: order()')]
      await expect(viewer.stateChanges).toHaveCount(3)
      await expect(viewer.timingMessages).toHaveCount(2)
      const band = viewer.timelines.and(viewer.canvas.locator('[data-name=Customer]'))
      await expect(band).toHaveAttribute('data-style', 'state')
      for (const state of ['Idle', 'Waiting']) await expect(band.getByText(state, { exact: true })).toHaveCount(1)
      for (const time of ['0', '6']) await expect(viewer.canvas.getByTestId('time-axis').getByText(time, { exact: true })).toHaveCount(1)
      for (const thing of [waiting, limit, order]) {
        await expect(thing).toHaveAttribute('aria-pressed', 'false')
        await press(thing === order ? order.getByText('order()') : thing)
        await expect(thing).toHaveAttribute('aria-pressed', 'true')
        await expect(viewer.canvas.locator('[aria-pressed=true]')).toHaveCount(1)
      }
      await viewer.clickCanvas()
      await expect(viewer.canvas.locator('[aria-pressed=true]')).toHaveCount(0)
      if (!hasTouch) {
        for (const thing of [limit, order, waiting]) {
          await viewer.tabTo(thing)
          expect((await viewer.focusRing()).ratio).toBeGreaterThanOrEqual(3)
          await page.keyboard.press('Enter')
          await expect(thing).toHaveAttribute('aria-pressed', 'true')
        }
      }
      expect(consoleErrors).toEqual([])
    })

    test('J192 A flow drawn as a sequence is played step by step', async ({ page, consoleErrors }) => {
      const viewer = await open(page, on, flow)
      const steps = viewer.canvas.getByTestId('sequence-message')
      await expect(steps).toHaveCount(3)
      await expect(viewer.canvas.getByLabel('Shop to Bank: 2. Books the price', { exact: true })).toContainText('Books the price')
      await expect(steps.nth(2)).toHaveAttribute('data-reply', 'true')
      // What is pressed of a step are its words in the list beside the diagram.
      await expect(viewer.canvas.getByRole('button', { name: /Books the price/ })).toHaveCount(0)
      /** How strongly each step shows, the one that is on fully. */
      const shown = () => viewer.canvas.getByTestId('painting').locator('[data-of=message]').evaluateAll((all) => all.map((one) => Number(getComputedStyle(one).opacity)))
      const isOn = (at: number) => expect.poll(async () => (await shown()).map((opacity) => opacity === 1)).toEqual([0, 1, 2].map((step) => at < 0 || step === at))
      await isOn(-1)
      await page.getByRole('button', { name: 'Play flow' }).click()
      await isOn(0)
      await expect(steps.nth(0)).toHaveAttribute('data-current', 'true')
      await page.getByRole('button', { name: 'Next step' }).click()
      await isOn(1)
      await page.getByRole('button', { name: /^Stop/ }).click()
      await isOn(-1)
      expect(consoleErrors).toEqual([])
    })

    test('J192 The key lists what is on the diagram, and folds away', async ({ page, hasTouch }) => {
      const viewer = await open(page, on, read)
      const entries = viewer.keyPanel.getByTestId('key-words')
      const fold = viewer.keyPanel.getByRole('button', { name: 'Key', exact: true })
      await expect(viewer.element('Online Shop')).toBeVisible()
      if ((await fold.getAttribute('aria-expanded')) === 'false') await (hasTouch ? fold.tap() : fold.click())
      await expect(entries).toHaveText(['Person', 'Software System', 'External: not ours', 'Group', 'Relationship', 'Relationship, blue'])
      await expect(viewer.keyPanel.getByTestId('key-parts')).toHaveText('Has parts')
      await (hasTouch ? fold.tap() : fold.click())
      await expect(entries).toHaveCount(0)
    })

    test('J192 A line to the frame is pressed like another, and lets the cards go', async ({ page, hasTouch }) => {
      const viewer = await open(page, on, ofTheBox)
      const [web, billing] = [viewer.element('Web'), viewer.element('Billing')]
      const line = viewer.boundaryRelationships
      await expect(line).toHaveCount(1)
      await expect(line).toHaveAccessibleName('Online Shop to Billing: Sends bills to')
      await (hasTouch ? web.tap() : web.click())
      await viewer.expectSelected(web)
      const atRest = await viewer.widthDrawn(line)
      // The neighbour stands under the frame, the line between them.
      const [frame, card] = [(await viewer.boundary.boundingBox())!, (await billing.boundingBox())!]
      const at = { x: card.x + card.width / 2, y: (frame.y + frame.height + card.y) / 2 }
      await (hasTouch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y))
      await viewer.expectSelected(web, false)
      await expect(viewer.chosenFrameLines).toHaveCount(1)
      // It is in ink and dashed at rest already (J40): that it is chosen is seen by its width.
      await expect.poll(() => viewer.widthDrawn(line), 'Chosen, it is drawn wider').toBeGreaterThanOrEqual(1.5 * atRest)
      await (hasTouch ? billing.tap() : billing.click())
      await viewer.expectSelected(billing)
      await expect(viewer.chosenFrameLines).toHaveCount(0)
      await expect.poll(() => viewer.widthDrawn(line), 'Let go, it is as before').toBeCloseTo(atRest, 2)
    })

    test('J192 A note stuck on a box is read and its link followed, and a figure kept as drawn says that it is one', async ({ page, context, hasTouch, consoleErrors }) => {
      await context.route('https://books.example/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>The owner</title>' }))
      const viewer = await open(page, on, written)
      const press = (thing: Locator) => (hasTouch ? thing.tap() : thing.click())
      const note = viewer.element('Ask')
      await expect(note).toContainText('Ask the owner first')
      await expect(note.getByRole('button', { name: 'Stuck on Online Shop' })).toHaveAttribute('title', /it goes where that goes/)
      const link = note.getByRole('link', { name: 'the owner' })
      const [owner] = await Promise.all([context.waitForEvent('page'), press(link)])
      await expect(owner).toHaveTitle('The owner')
      await owner.close()

      const convert = viewer.canvas.getByRole('button', { name: 'Convert to Drillgram shape' })
      await expect(convert).toHaveCount(1)
      await expect(convert).toBeDisabled()
      await expect(convert).toHaveAttribute('title', 'Unlock the diagram to convert it')
      // Under its card, in the middle.
      const [button, cloud] = [(await convert.boundingBox())!, (await viewer.element('Old cloud').boundingBox())!]
      expect(Math.abs(button.x + button.width / 2 - cloud.x - cloud.width / 2)).toBeLessThan(2)
      const zoom = await convert.evaluate((button) => button.getBoundingClientRect().width / (button as HTMLElement).offsetWidth)
      expect(Math.abs((button.y - cloud.y - cloud.height) / zoom - 5), `As far under it at a zoom of ${zoom}`).toBeLessThan(0.3)
      expect(consoleErrors).toEqual([])
    })

    test('J192 What says something of a card or changes it stands near to the card', async ({ page, hasTouch, consoleErrors }) => {
      const viewer = await open(page, on, signs)
      // Over its top edge, by its left corner.
      const badge = await viewer.withinItsCard(viewer.decisionBadge('Online Shop'))
      expect([badge.left, badge.top]).toEqual([5, -21])
      // Its tools over it, a sign's beside it or in the middle over it.
      const tools = async (name: string) => {
        const card = viewer.element(name)
        await (hasTouch ? card.tap() : card.click())
        const row = card.getByRole('button', { name: 'More actions', includeHidden: true }).locator('..')
        await expect(row).toHaveCount(1)
        return viewer.withinItsCard(row)
      }
      const [box, start, paid] = [await tools('Online Shop'), await tools('Start'), await tools('Paid')]
      expect([box.left, box.bottom], 'Of a box 120 px high').toEqual([126, 125])
      expect([start.left, start.top], 'Of a sign 40 px wide').toEqual([51, -1])
      expect([paid.left - paid.right, paid.bottom], 'Of a sign 60 px high').toEqual([0, 59])
      expect(consoleErrors).toEqual([])
    })

    test('J192 A command wider than its card is scrolled with the keyboard, and seen as it is scrolled', async ({ page, hasTouch, browserName }) => {
      test.skip(hasTouch || browserName !== 'chromium', 'Only Chromium brings the keyboard to what scrolls')
      const viewer = await open(page, on, written)
      const code = viewer.element('Online Shop').locator('pre')
      const scrolled = () => code.evaluate((block) => block.scrollLeft)
      /** Whether the words are drawn by the block itself, which is what scrolls: in an ink, on a ground, and nothing around it unseen. */
      const drawn = () => code.evaluate((block) => getComputedStyle(block.querySelector('code')!).color !== 'rgba(0, 0, 0, 0)' && getComputedStyle(block).backgroundColor !== 'rgba(0, 0, 0, 0)' && block.checkVisibility({ opacityProperty: true }))
      await expect(code).toBeVisible()
      expect(await drawn()).toBe(false)
      await viewer.tabTo(code)
      expect((await viewer.focusRing()).ratio).toBeGreaterThanOrEqual(3)
      expect(await drawn()).toBe(true)
      const at = (await viewer.element('Online Shop').boundingBox())!
      for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
      await expect.poll(scrolled).toBeGreaterThan(50)
      // The block, not the canvas under it.
      expect(await viewer.element('Online Shop').boundingBox()).toEqual(at)
      // Left, it is the picture again, which begins at the start of the line.
      await page.keyboard.press('Shift+Tab')
      await expect.poll(scrolled).toBe(0)
      expect(await drawn()).toBe(false)
    })
  })
}

for (const on of LOOKED_AT) {
  test(`J192 What is painted takes the colours of the theme, and a card of a colour of its own stays light, ${on.where}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    const viewer = await open(page, on, small)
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
    await expect(viewer.canvas.getByText('Online Shop', { exact: true }).first()).toBeVisible()
    await expect.poll(async () => (await look('Online Shop')).ground).not.toBe(shop.ground)
    expect((await look('Online Shop')).ink).not.toBe(shop.ink)
    expect(await look('Billing')).toEqual(billing)
  })
}
