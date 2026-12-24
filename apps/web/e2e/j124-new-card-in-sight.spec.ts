import { test, expect } from './fixtures.ts'

// J124 A new card lands in sight, beside the last one: docs/journeys.md#j124-a-new-card-lands-in-sight-beside-the-last-one
test('J124 The first card lands in the middle, the next beside the last one, under nothing that floats', async ({ editor, page, consoleErrors }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await editor.open()
  const over = {
    title: page.getByRole('heading', { level: 2 }),
    key: editor.key.locator('xpath=..'),
    toolbar: page.getByRole('toolbar', { name: 'Diagram tools' }),
    zoom: page.getByRole('button', { name: 'Zoom out' }),
  }
  const middle = async (name: string) => {
    const box = (await editor.element(name).boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height }
  }

  // The first card: in the middle of the canvas, give or take a step of the grid, under none of
  // the title, the key, the toolbar and the zoom's buttons.
  const customer = await editor.addElement('Person', 'Customer')
  await expect(customer).toBeVisible()
  await expect.poll(() => editor.outOfSight([customer], over)).toEqual([])
  const canvas = (await editor.canvas.boundingBox())!
  const first = await middle('Customer')
  expect(Math.abs(first.x - (canvas.x + canvas.width / 2))).toBeLessThan(80)
  expect(Math.abs(first.y - (canvas.y + canvas.height / 2))).toBeLessThan(80)

  // The next one beside it, in its row.
  const shop = await editor.addElement('Software System', 'Online Shop')
  await expect.poll(() => editor.outOfSight([shop], over)).toEqual([])
  const second = await middle('Online Shop')
  expect(second.x).toBeGreaterThan(first.x + first.width / 2)
  expect(Math.abs(second.y - first.y)).toBeLessThan(first.height / 2)
  expect(second.x - (first.x + first.width / 2)).toBeLessThan(first.width)

  // With a card selected, beside that one: its place to the right is taken, the nearest free one.
  await editor.clickCanvas()
  await editor.element('Customer').click()
  const payments = await editor.addElement('Software System', 'Payments')
  await expect.poll(() => editor.outOfSight([payments], over)).toEqual([])
  const third = await middle('Payments')
  expect(Math.hypot(third.x - first.x, third.y - first.y)).toBeLessThan(2 * first.width)
  expect(consoleErrors).toEqual([])
})

test('J124 Inside a box the first part lands in sight too, the frame around it', async ({ editor, page, consoleErrors }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  const api = await editor.addElement('Container', 'API')
  await expect(api).toBeVisible()
  const over = { title: page.getByRole('heading', { level: 2 }), toolbar: page.getByRole('toolbar', { name: 'Diagram tools' }) }
  await expect.poll(() => editor.outOfSight([api, editor.boundary], over)).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('J124 A new card the view has to go to is ringed for a moment, so that the eye finds it', async ({ editor, page, consoleErrors }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await editor.open()
  await editor.addElement('Person', 'Customer')
  // All there is lies far off the canvas.
  await editor.pan({ x: 700, y: 0 })
  await editor.pan({ x: 700, y: 0 })
  await expect(editor.element('Customer')).not.toBeInViewport()

  // Asked from before it comes: the ring is there for a moment.
  const ringed = page.waitForFunction((name) => {
    const names = (element?: Element | null) => element?.closest('[role]')?.getAttribute('aria-label') ?? ''
    return document.getAnimations().some(({ effect }) => effect instanceof KeyframeEffect && names(effect.target).startsWith(name) && effect.getKeyframes().some((frame) => /\d/.test(String(frame.boxShadow ?? ''))))
  }, 'Online Shop')
  const shop = await editor.addElement('Software System', 'Online Shop')
  await ringed
  await expect(shop).toBeInViewport({ ratio: 1 })
  expect(consoleErrors).toEqual([])
})
