import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

// J136 A frame's name far out: docs/journeys.md#j136-a-frames-name-far-out

type Box = { x: number; y: number; width: number; height: number }
const apart = (a: Box, b: Box) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

test('J136 Zoomed out, a frame\'s name grows to stay legible, on nothing else', async ({ editor, page, hasTouch, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Warehouse')
  // Far apart, as in J9: the line between them has room for its label.
  if (hasTouch) await editor.fingerDrag('Warehouse', { x: 0, y: 400 })
  else await editor.move('Warehouse', { x: 360, y: 0 })
  await editor.fitToScreen()
  await editor.connect('Online Shop', 'Warehouse', 'Sends orders to')
  await editor.groupCards(['Online Shop'], 'web', 'VM')
  await editor.groupCards(['Warehouse'], 'vpc', undefined, 'VPC')
  const web = editor.group('web')
  const vpc = editor.group('vpc')
  await expect(web).toContainText('[VM]')

  const zoom = () => editor.canvas.evaluate((canvas) => Number(getComputedStyle(canvas.querySelector('.vue-flow')!).getPropertyValue('--zoom')))
  // The name's letters on the screen: its font, as large as the canvas and the name itself are drawn.
  const nameOf = (frame: Locator) => frame.locator('.card-group-name')
  const onScreen = (frame: Locator) =>
    nameOf(frame).evaluate((name) => (parseFloat(getComputedStyle(name).fontSize) * name.getBoundingClientRect().height) / (name as HTMLElement).offsetHeight)
  const boxOf = async (locator: Locator) => (await locator.boundingBox())!
  const label = editor.relationship('Sends orders to').locator('.vue-flow__edge-text')

  // Out step by step, below 0.4: at each step below 0.9 each name is 12 px of the screen at the
  // least, down to where 34 px of the diagram (a card's name far out) is the most it takes, and
  // lies on nothing. The names are short: a long one stops where its frame is too narrow for more.
  await editor.clickCanvas()
  for (let step = 0; step < 8 && (await zoom()) >= 0.4; step++) {
    await page.getByRole('button', { name: 'Zoom out' }).click()
    const now = await zoom()
    for (const frame of [web, vpc]) {
      if (now < 0.9) await expect.poll(() => onScreen(frame), { message: `the name at zoom ${now}` }).toBeGreaterThanOrEqual(Math.min(12, 34 * now) - 0.1)
      const name = await boxOf(frame.getByRole('button', { name: /^Group / }))
      for (const card of ['Online Shop', 'Warehouse']) expect(apart(name, await boxOf(editor.element(card))), `"${card}" at zoom ${now}`).toBe(true)
      const other = frame === web ? vpc : web
      expect(apart(name, await boxOf(other.getByRole('button', { name: /^Group / }))), `the other name at zoom ${now}`).toBe(true)
      if (await label.isVisible()) expect(apart(name, await boxOf(label)), `the label at zoom ${now}`).toBe(true)
    }
    // What it is stays, grown with the name.
    await expect(web.getByText('[VM]')).toBeVisible()
  }
  expect(await zoom()).toBeLessThan(0.4)
  // The grown name is pressed as ever: its cards are selected.
  await web.getByRole('button', { name: 'Group web', exact: true }).click()
  await expect(page.getByRole('toolbar', { name: 'Selected card' })).toBeVisible()

  // Near in again, it is as it was: its own size, and what it is.
  await editor.clickCanvas()
  for (let step = 0; step < 12 && (await zoom()) < 1; step++) await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(web).toContainText('[VM]')
  await expect(web.getByText('[VM]')).toBeVisible()
  await expect.poll(() => nameOf(web).evaluate((name) => parseFloat(getComputedStyle(name).fontSize) * name.getBoundingClientRect().height / (name as HTMLElement).offsetHeight)).toBeGreaterThanOrEqual(12 - 0.1)
  expect(consoleErrors).toEqual([])
})
