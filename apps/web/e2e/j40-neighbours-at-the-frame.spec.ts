import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

type Box = { x: number; y: number; width: number; height: number }

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

// J40 What an object is connected to stands at its frame:
// docs/journeys.md#j40-what-an-object-is-connected-to-stands-at-its-frame
test('J40 Inside an object, its own connections run to its frame', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.connect('Customer', 'Online Shop', 'Buys from')
  await editor.connect('Online Shop', 'Payments', 'Charges through')

  await editor.drillDown('Online Shop')
  await expect(editor.title).toHaveText('Online Shop')
  const web = await editor.addElement('Container', 'Web App')

  // Who the system is connected to is here too, outside its frame.
  const customer = editor.element('Customer')
  const payments = editor.element('Payments')
  await expect(customer).toBeVisible()
  await expect(payments).toBeVisible()
  await expect.poll(async () => overlap(await boxOf(editor.boundary), await boxOf(customer))).toBe(false)
  await expect.poll(async () => overlap(await boxOf(editor.boundary), await boxOf(payments))).toBe(false)
  await expect.poll(async () => overlap(await boxOf(editor.boundary), await boxOf(web))).toBe(true)

  // Their connections are the system's own: they run to the frame, with their labels.
  await expect(editor.boundaryRelationships).toHaveText(['Buys from', 'Charges through'])
  await expect(editor.boundaryRelationships.first()).toHaveAccessibleName('Customer to Online Shop: Buys from')
  await expect(editor.boundaryRelationships.last()).toHaveAccessibleName('Online Shop to Payments: Charges through')

  // Not done yet, nothing wrong: dashed ink with an open arrowhead, the label in ink; red is for
  // errors. The key draws it so, as the canvas does.
  const looks = await editor.page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'))
    const colour = (value: string) => ((probe.style.color = value), getComputedStyle(probe).color)
    const [ink, red] = [colour('var(--foreground)'), colour('var(--destructive)')]
    probe.remove()
    const all = (testId: string) => [...document.querySelectorAll(`[data-testid="${testId}"]`)]
    const head = document.querySelector('#boundary-arrow path')
    return {
      ink,
      red,
      lines: all('boundary-connector').map((el) => ({ stroke: getComputedStyle(el).stroke, dashed: getComputedStyle(el).strokeDasharray !== 'none' })),
      labels: all('boundary-relationship').map((el) => getComputedStyle(el).color),
      head: head && { fill: getComputedStyle(head).fill, stroke: getComputedStyle(head).stroke },
    }
  })
  expect(looks.lines).toEqual([
    { stroke: looks.ink, dashed: true },
    { stroke: looks.ink, dashed: true },
  ])
  expect(looks.labels).toEqual([looks.ink, looks.ink])
  expect(looks.head).toEqual({ fill: 'none', stroke: looks.ink })
  const words = 'Relationship of the box, not yet of a part'
  await expect(editor.key).toContainText(words)
  await expect(editor.keyEntry(words).getByTestId('key-sign')).toHaveCSS('color', looks.ink)
  expect(looks.ink).not.toBe(looks.red)

  // Said for a card inside, a connection no longer runs to the frame as well.
  // Opened again, the diagram shows all of it, the neighbours above the frame too.
  await editor.backTo('Overview')
  await editor.drillDown('Online Shop')
  // By their boxes: the fit leaves room around the diagram, so the zoom is no whole number, and
  // there the browser's own measure of "in the viewport" is a hair under 1 for a card that is.
  await expect.poll(() => editor.outOfSight([customer, payments, editor.boundary], {})).toEqual([])
  await editor.connect('Customer', 'Web App', 'Shops in')
  await expect(editor.relationship('Shops in')).toHaveCount(1)
  await expect(editor.boundaryRelationships).toHaveText(['Charges through'])

  // With the last one said for a part, no line runs to the frame and the key drops it.
  await editor.connect('Web App', 'Payments', 'Pays with')
  await expect(editor.boundaryRelationships).toHaveCount(0)
  await expect(editor.key).not.toContainText(words)
  expect(consoleErrors).toEqual([])
})

// Far out, a line's label is 10 px of the screen or more, or it waits (#72): the labels of the
// lines that leave the opened box for a card outside its frame too, and on a touch screen, where
// nothing points at a line, as on a desktop. A line pointed at, or tapped, shows its label.
const screens = [{ width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]
test.describe('J40 far out', () => {
  for (const screen of [...screens, undefined]) {
    const at = screen ? `at ${screen.width}x${screen.height}` : 'on a touch screen'
    test(`J40 Far out ${at}, a label of a line to the frame is 10 px of the screen or more, or waits until its line is pointed at`, async ({ editor, page, hasTouch, consoleErrors }) => {
      test.skip(screen ? hasTouch : !hasTouch, screen ? 'The screen sizes are a desktop\'s' : 'A touch screen\'s own size')
      if (screen) await page.setViewportSize(screen)
      await editor.open()
      const press = (target: Locator) => (hasTouch ? target.tap() : target.click())
      await press(page.getByRole('button', { name: 'Open the bookshop example' }))
      await press(editor.element('Web Shop'))
      await press(page.getByRole('toolbar', { name: 'Selected card' }).getByRole('button', { name: 'Open' }))
      await expect(editor.title).toHaveText('Web Shop')
      await editor.fitToScreen()
      await expect(editor.canvas.locator('.vue-flow.is-far-labels')).toHaveCount(1)
      await expect(editor.boundaryRelationships.first()).toBeAttached()
      await expect.poll(async () => (await editor.lineLabelSizes()).filter((label) => label.px < 10)).toEqual([])

      // A line to the frame, pointed at (tapped on a touch screen) clear of the cards, shows its
      // label. Where it is once the view stands still: the fit may glide.
      const label = editor.boundaryRelationships.first()
      await expect(async () => {
        const points = await editor.pointsOfPath(editor.boundaryConnectors.first())
        const free = await page.evaluate(({ points, room }) => {
          const cards = [...document.querySelectorAll('.vue-flow__node')].map((card) => card.getBoundingClientRect())
          const clear = (p: { x: number; y: number }) => cards.every((card) => p.x < card.left - room || p.x > card.right + room || p.y < card.top - room || p.y > card.bottom + room)
          // The middle of what is free of them: at its very ends a line meets the frame and the card.
          const free = points.filter((p) => clear(p))
          return free[Math.floor(free.length / 2)]
        }, { points, room: hasTouch ? 12 : 4 })
        expect(free).toBeDefined()
        if (hasTouch) await page.touchscreen.tap(free!.x, free!.y)
        else {
          await page.mouse.move(1, 1)
          await page.mouse.move(free!.x, free!.y)
        }
        await expect(label).toBeVisible({ timeout: 1000 })
      }).toPass()
      const text = (await label.textContent())!.trim()
      await expect.poll(async () => (await editor.lineLabelSizes()).find((shown) => shown.text === text)?.px ?? 0).toBeGreaterThanOrEqual(10)

      // The card outside at its other end, selected, says it: on the canvas at 10 px or more, clear
      // of the names and the other labels, or in the bar over the card.
      const [, from, to, words] = /^(.*) to (.*): (.*)$/.exec((await label.getAttribute('aria-label'))!)!
      const outside = from === 'Web Shop' ? to! : from!
      await press(editor.element(outside))
      const bar = page.getByRole('toolbar', { name: 'Selected card' })
      await expect(bar).toBeVisible()
      const folded = bar.getByRole('button', { name: /line labels?$/, expanded: false })
      if (await folded.isVisible()) await press(folded)
      await expect
        .poll(async () => (await bar.innerText()).includes(`: ${words}`) || ((await editor.lineLabelSizes()).find((shown) => words!.startsWith(shown.text))?.px ?? 0) >= 10)
        .toBe(true)
      await expect.poll(() => editor.lineLabelClashes()).toEqual([])
      expect(consoleErrors).toEqual([])
    })
  }
})
