import { test, expect } from './fixtures.ts'

// J122 Change a box's kind, keeping its id, name and lines:
// docs/journeys.md#j122-change-a-boxs-kind-keeping-its-id-name-and-lines
test("J122 A sketch's plain boxes become a software system and a person, the line stays, and a container with parts becomes a system", async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Box', 'Staff')
  await editor.addElement('Box', 'Admin')
  await editor.connect('Staff', 'Admin', 'Repairs bikes using')

  // "Change kind…" lists the kinds of the libraries the workspace uses, by library: no UML here.
  await editor.cardAction('Admin', 'Change kind…')
  const dialog = editor.kindDialog('Admin')
  await expect(dialog.getByRole('group', { name: 'Basic' })).toBeVisible()
  await expect(dialog.getByRole('group', { name: 'C4' })).toBeVisible()
  await expect(dialog.getByRole('group', { name: 'UML' })).toHaveCount(0)
  // What it is now is marked, and picks nothing.
  await expect(dialog.getByRole('option', { name: 'Box (Basic), now', exact: true })).toHaveAttribute('aria-disabled', 'true')
  // Typed, the list keeps what matches.
  await dialog.getByLabel('Find a kind').fill('software')
  await expect(dialog.getByRole('option')).toHaveText([/Software System/])
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(editor.element('Admin')).toContainText('Software system')

  await editor.changeKind('Staff', 'Person (C4)')
  await expect(editor.element('Staff')).toContainText('Person')
  // The line between them stays, with its words.
  await expect(editor.relationship('Repairs bikes using')).toHaveAccessibleName('Staff to Admin: Repairs bikes using')
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Changed "Staff" from a box to a person/)
  await editor.openHistory()

  // One undo takes it back: a plain box again, still on its line.
  await editor.undo()
  await expect(editor.element('Staff')).not.toContainText('Person')
  await expect(editor.element('Admin')).toContainText('Software system')
  await expect(editor.relationship('Repairs bikes using')).toHaveAccessibleName('Staff to Admin: Repairs bikes using')
  await editor.redo()
  await expect(editor.element('Staff')).toContainText('Person')

  // A container with a part becomes a software system: its part stays, its technology goes.
  await editor.drillDown('Admin')
  await editor.addElement('Container', 'Ride API', { technology: 'Go' })
  await editor.drillDown('Ride API')
  await editor.addElement('Component', 'Trips')
  await editor.backTo('Admin')
  await editor.changeKind('Ride API', 'Software System (C4)')
  await expect(editor.element('Ride API')).toContainText('Software system')
  await expect(editor.element('Ride API')).not.toContainText('Go')
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Changed "Ride API" from a container to a software system, without its technology "Go"/)
  await editor.openHistory()
  await editor.backTo('Overview')
  await page.reload()
  await expect(editor.element('Admin')).toContainText('Software system')
  await expect(editor.element('Staff')).toContainText('Person')
  await editor.drillDown('Admin')
  await editor.drillDown('Ride API')
  await expect(editor.element('Trips')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
