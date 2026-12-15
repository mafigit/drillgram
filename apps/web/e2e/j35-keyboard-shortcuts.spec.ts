import { test, expect } from './fixtures.ts'

// J35 Keyboard shortcuts: docs/journeys.md#j35-keyboard-shortcuts
test('J35 The canvas lists its keyboard shortcuts, and Shift+A arranges the diagram', async ({ editor, consoleErrors, hasTouch }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Billing')
  await editor.connect('Online Shop', 'Billing', 'Pays')

  // A touch screen has no keys to list until a keyboard comes: its first key outside a field.
  if (hasTouch) {
    await expect(editor.page.getByRole('button', { name: 'Keyboard shortcuts' })).toHaveCount(0)
    await editor.clickCanvas()
    await editor.page.keyboard.press('Shift')
  }

  // The legend opens from the panel at the bottom right and says what each key does.
  await editor.page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  const legend = editor.page.getByRole('list', { name: 'Keyboard shortcuts' })
  for (const what of ['Search', 'Arrange', 'Undo', 'Redo', 'Delete the selection', 'Add to the selection', 'Select with a frame', 'Quick menu', 'Open the card with the focus', 'Up a level', 'Edit the line with the focus', 'Delete the line with the focus', 'Go to the next card that way', 'Move the card with the focus']) {
    await expect(legend.getByRole('listitem').filter({ hasText: what })).toHaveCount(1)
  }
  await expect(legend.getByRole('listitem').filter({ hasText: 'Arrange' })).toContainText('Shift')
  await expect(legend.getByRole('listitem').filter({ hasText: 'Arrange' })).toContainText('A')
  await expect(legend.getByRole('listitem').filter({ hasText: 'Open the card with the focus' })).toContainText('Enter')
  await expect(legend.getByRole('listitem').filter({ hasText: 'Up a level' })).toContainText('↑')
  await expect(legend.getByRole('listitem').filter({ hasText: 'Edit the line with the focus' })).toContainText('Enter')
  await expect(legend.getByRole('listitem').filter({ hasText: 'Delete the line with the focus' })).toContainText('Delete')
  await editor.page.keyboard.press('Escape')
  await expect(legend).toHaveCount(0)

  // A alone changes nothing (WCAG 2.1.4); Shift+A arranges, as the button does: busy, then at rest.
  await editor.clickCanvas()
  await expect(editor.arrangeButton).toBeEnabled()
  const busy = await editor.recordAttribute(editor.arrangeButton, 'aria-busy')
  await editor.page.keyboard.press('a')
  // Arrange is busy at once (design.md): a few frames later it would have said so.
  for (let frame = 0; frame < 3; frame++) await editor.page.evaluate(() => new Promise(requestAnimationFrame))
  expect(await busy()).toEqual([])
  await editor.page.keyboard.press('Shift+A')
  await expect.poll(busy).toEqual(['true', 'false'])
  await expect(editor.page.getByRole('status').filter({ hasText: 'Arranged 2 cards' })).toBeVisible()

  // Typing an "a" into a field arranges nothing.
  const typed = await editor.recordAttribute(editor.arrangeButton, 'aria-busy')
  await editor.pickShape('Software System')
  await editor.page.getByRole('textbox', { name: 'Title' }).fill('a')
  await editor.page.keyboard.press('a')
  await editor.page.keyboard.press('Enter')
  await expect(editor.element('aa')).toBeVisible()
  expect(await typed()).toEqual([])
  expect(consoleErrors).toEqual([])
})
