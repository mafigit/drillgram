import { test, expect } from './fixtures.ts'

// J9 Pan and zoom: docs/journeys.md#j9-pan-and-zoom
test('J9 Zoom, pan and fit the diagram to the screen', async ({ editor, hasTouch }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop', { description: 'Sells books' })
  const shop = editor.element('Online Shop')
  const box = async () => {
    const found = await shop.boundingBox()
    if (!found) throw new Error('"Online Shop" is not visible')
    return found
  }

  const before = await box()
  if (hasTouch) await editor.pinch(2)
  else await editor.zoomWithWheel(-300)
  await expect.poll(async () => (await box()).width).toBeGreaterThan(before.width)

  const zoomed = await box()
  if (hasTouch) await editor.touchPan({ x: -150, y: -100 })
  else await editor.pan({ x: -150, y: -100 })
  await expect.poll(async () => (await box()).x).toBeLessThan(zoomed.x)

  await editor.fitToScreen()
  await expect(shop).toBeInViewport({ ratio: 1 })

  // Zoomed far out a card says its name alone, larger: the rest would be too small to read. The
  // selected card says all of it, to be worked on.
  await editor.clickCanvas()
  const name = shop.getByText('Online Shop', { exact: true })
  const size = () => name.evaluate((element) => element.getBoundingClientRect().height)
  await expect(shop.getByText('Sells books')).toBeVisible()
  const near = await size()
  for (let out = 0; out < 3; out++) await editor.page.getByRole('button', { name: 'Zoom out' }).click()
  await expect(shop.getByText('Sells books')).toBeHidden()
  await expect(shop.getByTestId('card-type')).toBeHidden()
  await expect.poll(size).toBeGreaterThan(near * 0.8)
  for (let back = 0; back < 3; back++) await editor.page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(shop.getByText('Sells books')).toBeVisible()
})

test('J9 Fit keeps the cards clear of the key and of the title', async ({ editor, page }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Load an example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  const title = page.getByRole('heading', { level: 2 })
  await expect(editor.key).toBeVisible()
  // The key's panel with its name, not its list alone.
  const key = editor.key.locator('xpath=..')
  // As the diagram opens, and after "Fit to screen".
  await expect.poll(async () => editor.outOfSight(await editor.cards.all(), { key, title })).toEqual([])
  await editor.fitToScreen()
  await expect.poll(async () => editor.outOfSight(await editor.cards.all(), { key, title })).toEqual([])
  // It fits: nothing says it does not.
  await expect(page.getByRole('status').filter({ hasText: 'does not fit' })).toHaveCount(0)
})

test('J9 After a reload the whole diagram is in sight, not the corner of it at full size', async ({ editor, page }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Load an example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  await page.reload()
  await expect(editor.element('Web Shop')).toBeVisible()
  await expect(editor.key).toBeVisible()
  const key = editor.key.locator('xpath=..')
  await expect.poll(async () => editor.outOfSight(await editor.cards.all(), { key })).toEqual([])
})

test('J9 Fitted far out, names stay readable and lines keep their labels for the selected card', async ({ editor, page, hasTouch }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Load an example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  // A name at least 12 px of the screen (a hair less for rounding), down to the zoom where 34 px of
  // the diagram, three lines in a card, is the most it takes.
  const onScreen = () =>
    editor.element('Order Management').locator('[data-card-name]').evaluate((name) => {
      const zoom = Number(getComputedStyle(name.closest('.vue-flow')!).getPropertyValue('--zoom'))
      return parseFloat(getComputedStyle(name).fontSize) * zoom - Math.min(12, 34 * zoom)
    })
  await expect.poll(onScreen).toBeGreaterThanOrEqual(-0.5)
  // A line's label waits where a pointer can show it; the lines of the selected card show theirs.
  // On a touch screen it stays while it can be read: below 0.4 it waits there too.
  const label = editor.relationship('Places orders in').locator('.vue-flow__edge-text')
  const zoom = await editor.canvas.evaluate((canvas) => Number(getComputedStyle(canvas.querySelector('.vue-flow')!).getPropertyValue('--zoom')))
  if (hasTouch && zoom >= 0.4) await expect(label).toBeVisible()
  else await expect(label).toBeHidden()
  await editor.element('Web Shop').click()
  await expect(label).toBeVisible()
})
