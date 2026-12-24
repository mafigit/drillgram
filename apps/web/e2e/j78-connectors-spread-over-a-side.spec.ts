import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'

type Box = { x: number; y: number; width: number; height: number }

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not visible')
  return box
}

// J78 Connectors spread over the side of a card: docs/journeys.md#j78-connectors-spread-over-the-side-of-a-card
test('J78 The connectors on one side of a card split it into equal parts', async ({ editor }) => {
  await editor.open()
  const shop = await editor.addElement('Software System', 'Online Shop')
  const billing = await editor.addElement('Software System', 'Billing')
  await editor.addElement('Software System', 'Shipping')
  await editor.addElement('Software System', 'Stock')
  await editor.connect('Online Shop', 'Billing', 'Charges with')
  await editor.connect('Online Shop', 'Shipping', 'Ships with')
  await editor.connect('Online Shop', 'Stock', 'Reserves in')
  await expect(editor.relationships).toHaveCount(3)

  // The cards land 320 px apart, side by side: that tells how large the diagram is shown. After a
  // card is added the canvas may still be zooming to show it: wait until that has settled.
  const scaleNow = async () => ((await boxOf(billing)).x - (await boxOf(shop)).x) / 320
  let scale = await scaleNow()
  const settled = () =>
    expect
      .poll(async () => {
        const before = scale
        scale = await scaleNow()
        return scale === before
      })
      .toBe(true)
  await settled()
  // Zoomed out until the furthest of the moves below ends on the canvas, clear of its edge.
  const fits = async () => {
    const [canvas, card] = [await boxOf(editor.canvas), await boxOf(shop)]
    return card.y + card.height / 2 + 620 * scale < canvas.y + canvas.height - 40
  }
  for (let step = 0; step < 6 && !(await fits()); step++) {
    await editor.page.getByRole('button', { name: 'Zoom out' }).click()
    await settled()
  }

  // From Online Shop at (0, 0): Billing to (740, 220), Shipping to (640, 620), Stock to (340, 400).
  // Each lands well clear of the others, so none is pushed aside.
  await editor.move('Stock', { x: (340 - 960) * scale, y: 400 * scale })
  await editor.move('Billing', { x: (740 - 320) * scale, y: 220 * scale })
  await editor.move('Shipping', { x: 0, y: 620 * scale })

  // Where each connector leaves Online Shop, in pixels of the diagram from its top-left corner.
  const ends = async () => {
    const box = await boxOf(shop)
    const found = []
    for (const connector of await editor.relationships.all()) {
      const points = await editor.pointsAlong(connector)
      const [first, last] = [points[0]!, points.at(-1)!]
      const near = (p: { x: number; y: number }) => Math.hypot(p.x - (box.x + box.width / 2), p.y - (box.y + box.height / 2))
      const end = near(first) < near(last) ? first : last
      found.push({ x: Math.round((end.x - box.x) / scale), y: Math.round((end.y - box.y) / scale) })
    }
    return found.sort((p, q) => p.x - q.x)
  }
  // The bottom side, 220 wide, in four parts of 55. The line is drawn a pixel or two off.
  await expect
    .poll(async () => (await ends()).map((end) => ({ x: Math.round(end.x / 5) * 5, y: Math.round(end.y / 5) * 5 })))
    .toEqual([
      { x: 55, y: 120 },
      { x: 110, y: 120 },
      { x: 165, y: 120 },
    ])
})
