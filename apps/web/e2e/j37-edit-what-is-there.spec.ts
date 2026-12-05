import { test, expect } from './fixtures.ts'

// J37 Edit what is there: docs/journeys.md#j37-edit-what-is-there
test('J37 A card gets other details, a connector another label, and a connector is deleted', async ({ editor, consoleErrors }) => {
  await editor.open()
  const shop = await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Billing')
  await editor.connect('Online Shop', 'Billing', 'Pays')

  // The card's form opens with what the card says now.
  await editor.openEditForm('Online Shop')
  const form = editor.page.getByRole('form', { name: 'Edit software system' })
  await expect(form.getByRole('textbox', { name: 'Title' })).toHaveValue('Online Shop')
  await form.getByRole('textbox', { name: 'Title' }).fill('Web Shop')
  await form.getByRole('textbox', { name: 'Description' }).fill('Sells books to customers')
  await form.getByRole('checkbox', { name: 'External' }).check()
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toHaveCount(0)
  const edited = editor.element('Web Shop')
  await expect(edited).toContainText('Sells books to customers')
  await expect(edited).toContainText('External')
  // One change: undo brings the old card back whole.
  await editor.undo()
  await expect(shop).toBeVisible()
  await expect(shop).not.toContainText('External')
  await editor.redo()
  await expect(edited).toBeVisible()

  // A double-click on a connector opens its label, as it is, to be changed.
  await editor.relabel('Pays', 'Charges', 'HTTPS')
  await expect(editor.relationship('Charges [HTTPS]')).toHaveCount(1)
  await expect(editor.relationship('Pays')).toHaveCount(0)

  // The same fields have the button that deletes it.
  await editor.deleteRelationship('Charges [HTTPS]')
  await expect(editor.relationships).toHaveCount(0)
  await expect(edited).toBeVisible()
  await editor.undo()
  await expect(editor.relationship('Charges [HTTPS]')).toHaveCount(1)

  // From the keyboard: the cards come first, then the lines, each named by its ends and its
  // label; Enter opens its form, Escape gives the focus back to it, Delete deletes it.
  const line = editor.line('Web Shop to Billing: Charges [HTTPS]')
  const onCanvas = () => editor.page.evaluate(() => document.activeElement?.closest('.vue-flow__node, .vue-flow__edge')?.getAttribute('aria-label') ?? null)
  await editor.clickCanvas()
  await editor.element('Web Shop').focus()
  await editor.page.keyboard.press('Shift+Tab')
  expect(await onCanvas()).toBeNull()
  // From the last card (or the marker of its hints, a stop of its own) on to the line, and back.
  await editor.element('Billing').focus()
  await editor.tabTo(line, { presses: 2 })
  await editor.page.keyboard.press('Shift+Tab')
  expect(await onCanvas()).toBe('Billing')
  await editor.page.keyboard.press('Tab')
  await expect(line).toBeFocused()
  await expect(line).toHaveCSS('outline-style', 'solid')
  await editor.page.keyboard.press('Enter')
  const label = editor.page.getByRole('textbox', { name: 'Relationship label' })
  await expect(label).toBeFocused()
  await expect(label).toHaveValue('Charges')
  await editor.page.keyboard.press('Escape')
  await expect(label).toHaveCount(0)
  await expect(line).toBeFocused()
  // The last line is the canvas's last stop: Tab leaves it, Shift+Tab comes back.
  await editor.page.keyboard.press('Tab')
  expect(await onCanvas()).toBeNull()
  await editor.page.keyboard.press('Shift+Tab')
  await expect(line).toBeFocused()
  await editor.page.keyboard.press('Delete')
  await expect(editor.relationships).toHaveCount(0)
  await expect(edited).toBeVisible()
  await editor.undo()
  await expect(editor.relationship('Charges [HTTPS]')).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})
