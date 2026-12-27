import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

type Box = { x: number; y: number; width: number; height: number }

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}

/** The space between two boxes: negative when they overlap. */
function gap(a: Box, b: Box): number {
  const horizontal = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width))
  const vertical = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height))
  return Math.max(horizontal, vertical)
}

// J23 Cards snap to a free place: docs/journeys.md#j23-cards-snap-to-a-free-place
test('J23 A card dropped on another one lands on the previewed free place', async ({ page, editor }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Billing')
  const shop = editor.element('Online Shop')
  const billing = editor.element('Billing')
  const preview = editor.canvas.getByTestId('drop-preview')
  await expect(preview).toHaveCount(0)

  // Hold Billing right on top of Online Shop.
  await editor.takesHands()
  const shopBox = await boxOf(shop)
  const from = await boxOf(billing)
  const held = { x: shopBox.x + 10, y: shopBox.y + 6 }
  await editor.hold('Billing', { x: held.x - from.x, y: held.y - from.y })
  // The card and its preview are drawn together, a frame after the hand moved: once the card is where it
  // is held, within half a step of the grid, the preview is the one of that place and not of one on the way.
  await expect
    .poll(async () => {
      const box = await boxOf(billing)
      return Math.max(Math.abs(box.x - held.x), Math.abs(box.y - held.y))
    })
    .toBeLessThanOrEqual(10)

  await expect(preview).toBeVisible()
  const previewBox = await boxOf(preview)
  expect(gap(previewBox, shopBox)).toBeGreaterThanOrEqual(20)

  await page.mouse.up()
  await expect(preview).toHaveCount(0)
  await expect.poll(async () => boxOf(billing)).toEqual(previewBox)
  expect(gap(await boxOf(billing), await boxOf(shop))).toBeGreaterThanOrEqual(20)

  // After a reload it is where it landed, beside Online Shop as it was: the view may be fitted
  // to the diagram now, so the place is measured from Online Shop, in widths of a card.
  const beside = async () => {
    const [b, s] = [await boxOf(editor.element('Billing')), await boxOf(editor.element('Online Shop'))]
    return [Math.round(((b.x - s.x) / s.width) * 50) / 50, Math.round(((b.y - s.y) / s.width) * 50) / 50]
  }
  const before = await beside()
  await page.reload()
  await expect.poll(beside).toEqual(before)
})

test('J23 A card held where no place is near shows that it stays, and let go says why', async ({ page, editor, consoleErrors }) => {
  // A card as large as a diagram: from its middle no place is within reach.
  const objects = [{ id: 'wall', kind: 'box', name: 'Wall' }, { id: 'shop', kind: 'box', name: 'Shop' }]
  const view = { id: 'landscape', positions: { wall: { x: 0, y: 0 }, shop: { x: -600, y: 2400 } }, sizes: { wall: { width: 5000, height: 5000 } }, connections: [] }
  await editor.open()
  const from = page.url()
  await editor.importWorkspace('A wall', [{ id: 'brought', type: 'change', at: '2026-12-23T09:00:00.000Z', event: { type: 'workspaceBrought', workspace: { model: { objects, connections: [] }, views: [view] } } }])
  await page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
  await editor.element('Shop').waitFor()
  // Far out, as the card and the middle of the wall are 3,000 px from each other, and both in sight.
  while ((await editor.zoom()) > 0.201) await page.getByRole('button', { name: 'Zoom out' }).click()
  const canvas = await boxOf(editor.canvas)
  const shop = await boxOf(editor.element('Shop'))
  const empty = { x: shop.x - 30, y: shop.y + 100 }
  await page.mouse.move(empty.x, empty.y)
  await page.mouse.down()
  await page.mouse.move(canvas.x + 10, empty.y, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await boxOf(editor.element('Shop'))).x).toBeCloseTo(canvas.x + 40, -1)
  await editor.takesHands()
  const stands = await boxOf(editor.element('Shop'))
  const wall = await boxOf(editor.element('Wall'))
  const preview = editor.canvas.getByTestId('drop-preview')

  const heard = await editor.listen()
  await page.mouse.move(stands.x + stands.width / 2, stands.y + stands.height / 2)
  await page.mouse.down()
  await page.mouse.move(wall.x + wall.width / 2, wall.y + wall.height / 2, { steps: 8 })
  // While it is held, the preview is where the card stood.
  await expect(preview).toBeVisible()
  await expect.poll(async () => gap(await boxOf(preview), stands)).toBeLessThan(-0.9 * Math.min(stands.width, stands.height))

  await page.mouse.up()
  await expect(page.getByRole('alert')).toContainText('There is no free place near there, so the card stays where it was.')
  await expect(preview).toHaveCount(0)
  await expect.poll(async () => gap(await boxOf(editor.element('Shop')), stands)).toBeLessThan(-0.9 * Math.min(stands.width, stands.height))
  // The card is read to who hears the page: that it stayed is not said a second time (J193).
  expect(await heard()).toEqual([])
  expect(consoleErrors).toEqual([])
})
