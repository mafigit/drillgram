import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J94 Leave a neighbour off a diagram, not shown for brevity:
// docs/journeys.md#j94-leave-a-neighbour-off-a-diagram-not-shown-for-brevity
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
  await expect(dialog).toContainText('not shown for brevity')
  await dialog.getByRole('button', { name: 'Leave off' }).click()
  await expect(editor.element('Logging')).toHaveCount(0)
  await expect(editor.errors).toHaveCount(0)
  // Its connections go with it, the one to the frame too.
  await expect(editor.boundaryConnectors).toHaveCount(1)
  await expect(editor.brevityNote).toHaveText(/Not shown for brevity:\s*Logging/)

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
  await expect(editor.brevityNote).toContainText('Logging')

  // "Leave off this view" on the card, here for a card with a line from a part.
  await editor.leaveOff('Auditing')
  await expect(editor.element('Auditing')).toHaveCount(0)
  await expect(editor.relationship('Writes audit records to')).toHaveCount(0)
  await expect(editor.brevityNote).toHaveText(/Not shown for brevity:\s*Logging,\s*Auditing/)
  await editor.openHistory()
  await expect(editor.changes.last()).toHaveText(/Left "Auditing" off "Online Shop", not shown for brevity/)

  // The export says it too.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('Not shown for brevity: Logging, Auditing')
  expect(svg).not.toContain('Writes audit records to')

  // Pressed in the note, a name is shown again, where the diagram puts it.
  await editor.showAgain('Logging')
  await expect(editor.element('Logging')).toBeVisible()
  await expect(editor.boundaryConnectors).toHaveCount(2)
  await expect(editor.brevityNote).toHaveText(/Not shown for brevity:\s*Auditing/)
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
  await expect(editor.brevityNote).toHaveText(/Not shown for brevity:\s*Logging/)
  // Not deleted: the box is still in the model and can be put on a view again.
  await editor.drillDown('Online Shop')
  await expect(editor.element('Logging')).toBeVisible()
  await editor.backTo('Overview')
  await editor.showAgain('Logging')
  await expect(editor.element('Logging')).toBeVisible()
  await expect(editor.relationships).toHaveCount(1)
  await expect(editor.brevityNote).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
