import { test, expect } from './fixtures.ts'

// J70 Colour a card: docs/journeys.md#j70-colour-a-card

test('J70 Any card is filled with a colour, and with none again', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const checkout = await editor.addElement('Box', 'Checkout')
  const db = await editor.addShape('Basic', 'Database', 'Orders DB')
  await editor.expectFill(checkout, undefined)

  await checkout.click()
  await checkout.getByRole('button', { name: 'Colour' }).click()
  await expect(checkout.getByRole('button', { name: 'No colour' })).toHaveAttribute('aria-pressed', 'true')
  await checkout.getByRole('button', { name: 'Blue' }).click()
  await editor.expectFill(checkout, 'blue')
  await expect.poll(() => editor.groundOf(checkout)).toBe('rgb(191, 219, 254)')

  // A shape's outline is filled.
  await db.click()
  await db.getByRole('button', { name: 'Colour' }).click()
  await db.getByRole('button', { name: 'Green' }).click()
  await expect.poll(() => editor.groundOf(db)).toBe('rgb(187, 247, 208)')

  await page.reload()
  await editor.expectFill(editor.element('Checkout'), 'blue')
  await editor.element('Checkout').click()
  await editor.element('Checkout').getByRole('button', { name: 'Colour' }).click()
  await editor.element('Checkout').getByRole('button', { name: 'No colour' }).click()
  await editor.expectFill(editor.element('Checkout'), undefined)

  await editor.openHistory()
  await expect(editor.changes.nth(2)).toContainText('Coloured "Checkout" blue')
  await expect(editor.changes.nth(3)).toContainText('Coloured "Orders DB" green')
  await expect(editor.changes.nth(4)).toContainText('Took the colour off "Checkout"')
  expect(consoleErrors).toEqual([])
})

test('J70 The text of a filled card is dark ink in the dark theme too', async ({ editor, page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await editor.open()
  const checkout = await editor.addElement('Box', 'Checkout', { description: 'Takes **every** order' })
  await checkout.click()
  await checkout.getByRole('button', { name: 'Colour' }).click()
  await checkout.getByRole('button', { name: 'Yellow' }).click()
  await editor.clickCanvas()
  const ink = 'oklch(0.268 0.007 34.298)'
  await expect.poll(() => editor.inkOf(checkout, 'Checkout')).toBe(ink)
  await expect.poll(() => editor.inkOf(checkout, 'every')).toBe(ink)
})

test('J70 A locked workspace offers no colours', async ({ editor }) => {
  await editor.open()
  const checkout = await editor.addElement('Box', 'Checkout')
  const colour = checkout.getByRole('button', { name: 'Colour' })
  // Unlocked, the same card has it once it is selected.
  await checkout.click()
  await editor.expectSelected(checkout)
  await expect(colour).toBeVisible()

  await editor.toggleLock()
  await editor.clickCanvas()
  await editor.expectSelected(checkout, false)
  // A selected card has its tools from the moment it is seen to be selected: none comes later.
  await checkout.click()
  await editor.expectSelected(checkout)
  await expect(colour).toHaveCount(0)

  await editor.toggleLock()
  await editor.expectSelected(checkout)
  await expect(colour).toBeVisible()
})
