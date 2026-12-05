import { test, expect } from './fixtures.ts'

// J121 Move a box into another, or out to the top:
// docs/journeys.md#j121-move-a-box-into-another-or-out-to-the-top
test('J121 A box moves out of its box to the top and into another, keeping its parts and connections', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Rider')
  await editor.addElement('Software System', 'Ride Platform')
  await editor.connect('Rider', 'Ride Platform', 'Books rides using')
  await editor.drillDown('Ride Platform')
  await editor.addElement('Container', 'Ride API')
  await editor.addElement('Container', 'Billing')
  await editor.connect('Ride API', 'Billing', 'Bills rides through')
  await editor.drillDown('Billing')
  await editor.addElement('Component', 'Invoices')
  await editor.backTo('Ride Platform')

  // "Move into…" offers the top and every box but itself and what it holds.
  await editor.cardAction('Billing', 'Move into…')
  const dialog = page.getByRole('dialog', { name: 'Move "Billing" into' })
  await expect(dialog.getByRole('option', { name: 'The top: on the Overview', exact: true })).toBeVisible()
  await expect(dialog.getByRole('option', { name: 'Rider', exact: true })).toBeVisible()
  await expect(dialog.getByRole('option', { name: 'Ride API, in Ride Platform', exact: true })).toBeVisible()
  // Not where it stands already, not itself, not its own part.
  await expect(dialog.getByRole('option', { name: 'Ride Platform', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('option', { name: /^Billing/ })).toHaveCount(0)
  await expect(dialog.getByRole('option', { name: /^Invoices/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // Out to the top: no longer a part, it stands around the frame as what the API bills through.
  await editor.moveInto('Billing', 'The top: on the Overview')
  await expect(editor.element('Billing')).toBeVisible()
  await expect.poll(() => editor.insideBoundary('Billing')).toBe(false)
  await expect(editor.relationship('Bills rides through')).toHaveAccessibleName('Ride API to Billing: Bills rides through')
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Moved "Billing" out of "Ride Platform" to the top/)
  await editor.openHistory()

  // On the Overview it is a box of its own, and the API's line shows one level up.
  await editor.backTo('Overview')
  await expect(editor.element('Billing')).toBeVisible()
  await expect(editor.relationship('Bills rides through')).toHaveAccessibleName('Ride Platform to Billing: Bills rides through')
  // Its part went with it.
  await editor.drillDown('Billing')
  await expect(editor.element('Invoices')).toBeVisible()
  await editor.backTo('Overview')

  // Undone, it is a part again; done again, a box of its own.
  await editor.undo()
  await expect(editor.element('Billing')).toHaveCount(0)
  await editor.redo()
  await expect(editor.element('Billing')).toBeVisible()

  // Into the box it came from, from the Overview: gone from there, a part inside it again.
  await editor.moveInto('Billing', 'Ride Platform')
  await expect(editor.element('Billing')).toHaveCount(0)
  await expect(editor.relationships).toHaveCount(1)
  await page.reload()
  await expect(editor.element('Ride Platform')).toBeVisible()
  await expect(editor.element('Billing')).toHaveCount(0)
  await editor.drillDown('Ride Platform')
  await expect(editor.element('Billing')).toBeVisible()
  await expect.poll(() => editor.insideBoundary('Billing')).toBe(true)
  await expect(editor.relationship('Bills rides through')).toHaveAccessibleName('Ride API to Billing: Bills rides through')
  expect(consoleErrors).toEqual([])
})
