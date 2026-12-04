import { test, expect } from './fixtures.ts'

// J8 Tablet: docs/journeys.md#j8-tablet
// Touch gestures need a touch device: runs on the tablet project only.
test.skip(({ hasTouch }) => !hasTouch, 'Touch journey runs on the tablet project only')

test.fixme('J8 First System Context diagram with touch gestures', async ({ page, editor }) => {
  await editor.open()

  await editor.tapToAdd('Person', 'Customer')
  await editor.tapToAdd('Software System', 'Online Shop')
  await editor.dragToConnect('Customer', 'Online Shop')
  await page.getByRole('textbox', { name: 'Relationship label' }).fill('Places orders in')
  await page.keyboard.press('Enter')

  const before = await editor.element('Online Shop').boundingBox()
  await editor.pinch(2)
  const after = await editor.element('Online Shop').boundingBox()
  expect(after?.width).toBeGreaterThan(before?.width ?? Infinity)

  await page.reload()

  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.relationship('Places orders in')).toBeVisible()
})

test('J8 A tap selects a card and offers what can be done with it; a double tap writes on it', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Load an example' }).tap()
  await expect(editor.element('Web Shop')).toBeVisible()
  // The tap is the card's, not that of the buttons it shows once selected: the box stays shut, its form too.
  await editor.element('Web Shop').tap()
  await expect(editor.element('Web Shop')).toHaveClass(/selected/)
  await expect(editor.element('Customer')).toBeVisible()
  const form = page.getByRole('form', { name: 'Edit software system' })
  await expect(form).toHaveCount(0)
  // Fitted far out: the bar over the card has its buttons, large enough for a finger.
  await page.getByRole('toolbar', { name: 'Selected card' }).getByRole('button', { name: 'Edit' }).tap()
  await expect(form).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)

  await editor.doubleTap('Analytics')
  await expect(editor.element('Analytics').getByRole('textbox')).toBeFocused()
  expect(consoleErrors).toEqual([])
})
