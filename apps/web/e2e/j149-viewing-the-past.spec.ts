import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

/** Four changes: two systems, the line between them, a person. */
async function drawFourChanges(editor: DiagramEditor): Promise<void> {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Billing')
  await editor.connect('Online Shop', 'Billing', 'Pays')
  await editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
}

const WHY = 'Viewing the past: Back to now or Restore this version'

// J149 Looking back is safe: docs/journeys.md#j149-looking-back-is-safe
test('J149 The past is read-only until "Restore this version"', async ({ page, editor, consoleErrors }) => {
  await drawFourChanges(editor)

  await editor.openHistory()
  await expect(editor.changes).toHaveCount(4)
  await editor.pickChange(2)
  await page.keyboard.press('Escape')
  await expect(editor.history).toHaveCount(0)

  // The panel is closed, and the canvas still says that this is the past.
  await expect(editor.pastBar).toContainText('Viewing change 2 of 4')
  await expect(editor.pastBar.getByRole('button', { name: 'Back to now' })).toBeVisible()
  await expect(editor.pastBar.getByRole('button', { name: 'Restore this version' })).toBeVisible()
  await expect(editor.element('Billing')).toBeVisible()
  await expect(editor.element('Customer')).toHaveCount(0)
  await expect(editor.relationships).toHaveCount(0)

  // A hand that moves a card while looking moves nothing, and the later changes stay. A card that
  // cannot be dragged moves the whole diagram: it stays where it was among the others.
  const among = async () => {
    const [a, b] = [(await editor.element('Billing').boundingBox())!, (await editor.element('Online Shop').boundingBox())!]
    return { x: a.x - b.x, y: a.y - b.y }
  }
  const before = await among()
  await editor.move('Billing', { x: 48, y: 0 })
  await expect(editor.pastBar).toContainText('Viewing change 2 of 4')
  // To half a pixel: on a tablet the zoomed canvas pans by fractions that round apart (4e-6 px).
  const after = await among()
  expect(after.x).toBeCloseTo(before.x, 0)
  expect(after.y).toBeCloseTo(before.y, 0)
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled()

  // Every edit control is there, disabled, and says why; the toolbar keeps its width.
  const add = editor.toolbar.getByRole('button', { name: 'Add shape' })
  const remove = editor.toolbar.getByRole('button', { name: 'Delete' })
  await expect(add).toBeDisabled()
  await expect(add).toHaveAttribute('title', WHY)
  await editor.element('Billing').click()
  await expect(remove).toBeDisabled()
  await expect(remove).toHaveAttribute('title', WHY)
  const edit = editor.element('Billing').getByRole('button', { name: 'Edit' })
  await expect(edit).toBeDisabled()
  await expect(edit).toHaveAttribute('title', WHY)
  await page.keyboard.press('Delete')
  await expect(editor.element('Billing')).toBeVisible()

  // Back to now: all four changes again, and the editor edits.
  await editor.pastBar.getByRole('button', { name: 'Back to now' }).click()
  await expect(editor.pastBar).toHaveCount(0)
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.relationship('Pays')).toBeVisible()
  await expect(add).toBeEnabled()

  // "Restore this version" is the one way to drop the later changes: it asks first and says how many go.
  await editor.openHistory()
  await editor.pickChange(2)
  await editor.pastBar.getByRole('button', { name: 'Restore this version' }).click()
  const ask = page.getByRole('dialog', { name: 'Restore this version?' })
  await expect(ask).toContainText('2 later changes')
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(editor.changes).toHaveCount(4)
  await expect(editor.pastBar).toContainText('Viewing change 2 of 4')

  await editor.pastBar.getByRole('button', { name: 'Restore this version' }).click()
  await ask.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(editor.pastBar).toHaveCount(0)
  await expect(editor.changes).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled()
  await expect(editor.element('Customer')).toHaveCount(0)
  await expect(add).toBeEnabled()

  // The log keeps what was restored.
  await page.reload()
  await editor.openHistory()
  await expect(editor.changes).toHaveCount(2)
  await expect(editor.element('Billing')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J149 At the start of a history the canvas offers no fresh start', async ({ page, editor, consoleErrors }) => {
  await drawFourChanges(editor)
  await editor.openHistory()
  await editor.holdTimelineAt(0)
  await page.mouse.up()

  const start = page.getByRole('group', { name: 'Start of the history' })
  await expect(start).toContainText('Start of the history')
  await expect(editor.pastBar).toContainText('Viewing change 0 of 4')
  await expect(page.getByRole('button', { name: 'Open the bookshop example' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add your first box' })).toHaveCount(0)

  await start.getByRole('button', { name: 'Back to now' }).click()
  await expect(editor.pastBar).toHaveCount(0)
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.changes).toHaveCount(4)
  expect(consoleErrors).toEqual([])
})

test('J149 Undo is no look back: a change after it drops the undone ones, as ever', async ({ page, editor, consoleErrors }) => {
  await drawFourChanges(editor)
  await editor.undo()
  await editor.undo()
  await expect(editor.pastBar).toHaveCount(0)
  await editor.addElement('Software System', 'Warehouse')
  await editor.openHistory()
  await expect(editor.changes).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled()
  expect(consoleErrors).toEqual([])
})
