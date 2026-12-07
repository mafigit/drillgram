import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

type Box = { x: number; y: number; width: number; height: number }

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}

const holds = (outer: Box, inner: Box) =>
  inner.x > outer.x && inner.y > outer.y && inner.x + inner.width < outer.x + outer.width && inner.y + inner.height < outer.y + outer.height

// J39 The opened object is a frame around what is inside it:
// docs/journeys.md#j39-the-opened-object-is-a-frame-around-what-is-inside-it
test('J39 Inside an object its parts stand in a frame that carries its name', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  // The Overview shows the system as a card: no frame.
  await expect(editor.boundary).toHaveCount(0)
  await editor.drillDown('Online Shop')
  await expect(editor.boundary).toBeVisible()
  await expect(editor.boundary).toContainText('Online Shop')
  await expect(editor.boundary).toContainText('Software System')
  const web = await editor.addElement('Container', 'Web App')
  const database = await editor.addElement('Container', 'Database')
  await expect.poll(async () => holds(await boxOf(editor.boundary), await boxOf(web))).toBe(true)
  await expect.poll(async () => holds(await boxOf(editor.boundary), await boxOf(database))).toBe(true)

  // The frame goes with its cards: moved to below the other card, it is still inside.
  await editor.connect('Database', 'Web App', 'Sends every single change of an order back to')
  const scale = (await boxOf(web)).width / 220
  await editor.move('Database', { x: -320 * scale, y: 260 * scale })
  await expect.poll(async () => (await boxOf(database)).y).toBeGreaterThan((await boxOf(web)).y + 100)
  // The connector now runs upright between the two, and its long label lies beside it, further
  // out than the cards: the frame goes around the label as well.
  const label = editor.relationship('Sends every single change').getByText('Sends every single change')
  await expect.poll(async () => holds(await boxOf(editor.boundary), await boxOf(label))).toBe(true)
  await expect.poll(async () => holds(await boxOf(editor.boundary), await boxOf(database))).toBe(true)
  await expect.poll(async () => holds(await boxOf(editor.boundary), await boxOf(web))).toBe(true)

  // One level further: the container is the frame of its Component diagram.
  await editor.drillDown('Web App')
  await expect(editor.boundary).toContainText('Web App')
  await expect(editor.boundary).toContainText('Container')
  expect(consoleErrors).toEqual([])
})

// Far out, the opened box's name on its frame is 12 px of the screen or more, its kind 10 or
// more; where the frame is too narrow for both, the name alone; else it waits, and the view's
// title says it (#76).
const screens = [{ width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]
test.describe('J39 far out', () => {
  for (const screen of [...screens, undefined]) {
    const at = screen ? `at ${screen.width}x${screen.height}` : 'on a touch screen'
    test(`J39 Far out ${at}, the frame's name is 12 px of the screen or more, or waits`, async ({ editor, page, hasTouch, consoleErrors }) => {
      test.skip(screen ? hasTouch : !hasTouch, screen ? 'The screen sizes are a desktop\'s' : 'A touch screen\'s own size')
      if (screen) await page.setViewportSize(screen)
      await editor.open()
      const press = (target: Locator) => (hasTouch ? target.tap() : target.click())
      await press(page.getByRole('button', { name: 'Open the bookshop example' }))
      await press(editor.element('Web Shop'))
      await press(page.getByRole('toolbar', { name: 'Selected card' }).getByRole('button', { name: 'Open' }))
      await expect(editor.title).toHaveText('Web Shop')
      await editor.fitToScreen()
      await expect(editor.canvas.locator('.vue-flow.is-far')).toHaveCount(1)
      // Its size on the screen, px: the font's size times what it is drawn at.
      const sizeOf = (part: Locator) =>
        part.evaluate((el: HTMLElement) => {
          const box = el.getBoundingClientRect()
          return box.width > 0 && box.height > 0 ? (box.height / el.offsetHeight) * parseFloat(getComputedStyle(el).fontSize) : undefined
        })
      const name = editor.boundaryName.getByText('Web Shop', { exact: true })
      const kind = editor.boundaryName.getByText('[Software System]')
      await expect.poll(async () => {
        const [named, kinded] = [await sizeOf(name), await sizeOf(kind)]
        return { name: named === undefined || named >= 12, kind: kinded === undefined || (named !== undefined && kinded >= 10) }
      }).toEqual({ name: true, kind: true })
      expect(consoleErrors).toEqual([])
    })
  }
})
