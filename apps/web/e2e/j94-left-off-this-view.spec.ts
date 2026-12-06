import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J94 Leave a card off a diagram:
// docs/journeys.md#j94-leave-a-card-off-a-diagram
test('J94 A card the diagram brings by itself is left off a view, which says so in a note', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Logging')
  await editor.addElement('Software System', 'Auditing')
  await editor.connect('Customer', 'Online Shop', 'Buys from')
  await editor.connect('Online Shop', 'Logging', 'Logs to')
  await editor.connect('Online Shop', 'Auditing', 'Audits with')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')
  await editor.addElement('Container', 'API')
  await editor.connect('API', 'Auditing', 'Writes audit records to')

  // "Logging" stands around the frame by itself, with a line to the frame: Delete offers to
  // leave it off this view instead of deleting it.
  await expect(editor.element('Logging')).toBeVisible()
  await expect(editor.boundaryConnectors).toHaveCount(2)
  await editor.delete('Logging')
  const dialog = page.getByRole('dialog', { name: 'Leave "Logging" off this view?' })
  await expect(dialog).toContainText('Left off this view')
  await dialog.getByRole('button', { name: 'Leave off' }).click()
  await expect(editor.element('Logging')).toHaveCount(0)
  await expect(editor.errors).toHaveCount(0)
  // Its connections go with it, the one to the frame too.
  await expect(editor.boundaryConnectors).toHaveCount(1)
  await expect(editor.leftOffNote).toHaveText(/Left off this view:\s*Logging/)

  // A part keeps its delete: inside the frame, Delete deletes.
  await editor.delete('Web App')
  await expect(editor.element('Web App')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await editor.undo()
  await expect(editor.element('Web App')).toBeVisible()

  // The view remembers it: over a reload, and when it is opened again it does not come back.
  await page.reload()
  await expect(editor.element('API')).toBeVisible()
  await expect(editor.element('Logging')).toHaveCount(0)
  await editor.backTo('Overview')
  await expect(editor.element('Logging')).toBeVisible()
  await editor.drillDown('Online Shop')
  await expect(editor.element('Logging')).toHaveCount(0)
  await expect(editor.leftOffNote).toContainText('Logging')

  // "Leave off this view" on the card, here for a card with a line from a part.
  await editor.leaveOff('Auditing')
  await expect(editor.element('Auditing')).toHaveCount(0)
  await expect(editor.relationship('Writes audit records to')).toHaveCount(0)
  await expect(editor.leftOffNote).toHaveText(/Left off this view:\s*Logging,\s*Auditing/)
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Left "Auditing" off "Online Shop"/)
  await expect(editor.changes.last()).not.toContainText('brevity')

  // The export says it too.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('Left off this view: Logging, Auditing')
  expect(svg).not.toContain('Writes audit records to')

  // Pressed in the note, a name is shown again, where the diagram puts it.
  await editor.showAgain('Logging')
  await expect(editor.element('Logging')).toBeVisible()
  await expect(editor.boundaryConnectors).toHaveCount(2)
  await expect(editor.leftOffNote).toHaveText(/Left off this view:\s*Auditing/)
  await expect(editor.changes.last()).toHaveText(/Showed "Logging" again on "Online Shop"/)
  await editor.undo()
  await expect(editor.element('Logging')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J94 On the Overview a box is left off its first view and shown again', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Logging')
  await editor.connect('Online Shop', 'Logging', 'Logs to')

  await editor.leaveOff('Logging')
  await expect(editor.element('Logging')).toHaveCount(0)
  await expect(editor.relationships).toHaveCount(0)
  await expect(editor.leftOffNote).toHaveText(/Left off this view:\s*Logging/)
  // Not deleted: the box is still in the model and can be put on a view again.
  await editor.drillDown('Online Shop')
  await expect(editor.element('Logging')).toBeVisible()
  await editor.backTo('Overview')
  await editor.showAgain('Logging')
  await expect(editor.element('Logging')).toBeVisible()
  await expect(editor.relationships).toHaveCount(1)
  await expect(editor.leftOffNote).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J94 On an added view inside a box a part is left off too, and stays on the first view', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'Web App')
  await editor.addElement('Container', 'API')
  await editor.addElement('Container', 'Logging')
  await editor.connect('Web App', 'Logging', 'Logs to')
  await editor.connect('API', 'Logging', 'Logs to')

  // On the first view inside the box a part keeps its delete: nothing offers to leave it off.
  await editor.element('Logging').click()
  await editor.element('Logging').getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Move into…' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Leave off this view' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // On an added view the cross-cutting part is left off, and the note says so.
  await editor.addView('Runtime')
  await expect(editor.element('Logging')).toBeVisible()
  await editor.leaveOff('Logging')
  await expect(editor.element('Logging')).toHaveCount(0)
  await expect(editor.relationships).toHaveCount(0)
  await expect(editor.leftOffNote).toHaveText(/Left off this view:\s*Logging/)
  // The first view keeps it with its lines.
  await editor.views.filter({ hasText: 'Structure' }).click()
  await expect(editor.element('Logging')).toBeVisible()
  await expect(editor.relationships).toHaveCount(2)
  await expect(editor.leftOffNote).toHaveCount(0)
  // Back on the added view, it is shown again from the note.
  await editor.views.filter({ hasText: 'Runtime' }).click()
  await editor.showAgain('Logging')
  await expect(editor.element('Logging')).toBeVisible()
  await expect(editor.leftOffNote).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J94 Several selected cards are left off a view at once, as one change', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  for (const name of ['Online Shop', 'Logging', 'Auditing']) await editor.addElement('Software System', name)
  await editor.connect('Online Shop', 'Logging', 'Logs to')

  // "More actions" on one card of a selection of several leaves them all off, and says how many.
  await editor.element('Logging').click()
  await editor.selectAlso('Auditing')
  await editor.element('Auditing').getByRole('button', { name: 'More actions' }).click()
  const leave = page.getByRole('menuitem', { name: /^Leave off this view/ })
  await expect(leave).toContainText('2 cards')
  await leave.click()
  await expect(editor.element('Logging')).toHaveCount(0)
  await expect(editor.element('Auditing')).toHaveCount(0)
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.leftOffNote).toHaveText(/Left off this view:\s*(Logging,\s*Auditing|Auditing,\s*Logging)/)
  await editor.openHistory()
  await expect(editor.changes.last()).toContainText('Left 2 objects off')
  await editor.openHistory()
  // One undo brings both back.
  await editor.undo()
  await expect(editor.element('Logging')).toBeVisible()
  await expect(editor.element('Auditing')).toBeVisible()
  await expect(editor.leftOffNote).toHaveCount(0)

  // A card alone leaves alone: the menu names no count.
  await editor.element('Online Shop').click()
  await editor.element('Auditing').click()
  await editor.element('Auditing').getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Leave off this view', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})
