import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J85 A connection is drawn solid, dashed or dotted:
// docs/journeys.md#j85-a-connection-is-drawn-solid-dashed-or-dotted
test('J85 A connection takes a line style in its form, at once, and keeps it', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')
  await editor.addElement('Software System', 'Billing')
  await editor.connect('Shop', 'Billing', 'Sends events to')
  const line = editor.relationship('Sends events to')
  await expect(line).not.toHaveAttribute('data-line')
  await expect(editor.key).not.toContainText('dashed')
  // The label lies under the row of the views' tabs, at the top of the canvas: that row stays short
  // enough to cover none of it (the matrix and "New sequence diagram" stand with the view's controls).
  expect(await editor.coverOfLabel('Sends events to')).toBeUndefined()

  // The form of a connection offers the lines; the one in use is ticked.
  await editor.openRelationshipForm('Sends events to')
  // Under "Style": the label and its technology come first.
  await editor.openLineStyle()
  const lines = page.getByRole('radiogroup', { name: 'Line' })
  await expect(lines.getByRole('radio')).toHaveCount(3)
  await expect(lines.getByRole('radio', { name: 'Solid' })).toBeChecked()

  // A press draws the line so at once; the form stays open.
  await lines.getByRole('radio', { name: 'Dashed' }).click()
  await expect(line).toHaveAttribute('data-line', 'dashed')
  await expect(lines.getByRole('radio', { name: 'Dashed' })).toBeChecked()
  await expect(editor.key).toContainText('Relationship, dashed')
  await lines.getByRole('radio', { name: 'Dotted' }).click()
  await expect(line).toHaveAttribute('data-line', 'dotted')
  await expect(editor.key).toContainText('Relationship, dotted')
  await expect(editor.key).not.toContainText('Relationship, dashed')
  await page.keyboard.press('Escape')

  // One undo per press; kept over a reload.
  await editor.undo()
  await expect(line).toHaveAttribute('data-line', 'dashed')
  await page.reload()
  const kept = editor.relationship('Sends events to')
  await expect(kept).toHaveAttribute('data-line', 'dashed')

  // The exports.
  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain('stroke-dasharray')
  expect(svg).toContain('Relationship, dashed')
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toMatch(/"Sends events to" \{style\.stroke-dash: \d+\}/)

  // "Solid" gives the usual line back.
  await editor.openRelationshipForm('Sends events to')
  await page.getByRole('radiogroup', { name: 'Line' }).getByRole('radio', { name: 'Solid' }).click()
  await expect(kept).not.toHaveAttribute('data-line')
  await expect(editor.key).not.toContainText('Relationship, dashed')
  expect(consoleErrors).toEqual([])
})
