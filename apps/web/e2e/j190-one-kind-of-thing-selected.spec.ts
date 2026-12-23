import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

// J190 One kind of thing is selected at a time: docs/journeys.md#j190-one-kind-of-thing-is-selected-at-a-time

/** Draw a rubber band around cards: Shift held, from the canvas above the first to below the last, card by card. */
async function bandAround(editor: DiagramEditor, names: string[]): Promise<void> {
  const { page } = editor
  const boxes = await Promise.all(names.map(async (name) => (await editor.element(name).boundingBox())!))
  const from = { x: Math.min(...boxes.map((b) => b.x)) - 14, y: Math.min(...boxes.map((b) => b.y)) - 14 }
  await page.keyboard.down('Shift')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  // One card after the other comes into the band, a move each: the last move is the one that takes the last card.
  for (const box of boxes) await page.mouse.move(box.x + box.width + 14, Math.max(...boxes.map((b) => b.y + b.height)) + 14)
  await page.mouse.up()
  await page.keyboard.up('Shift')
}

/** Draw a rubber band that takes no card: on a piece of empty canvas, clear of the cards and the panels of this screen. */
async function bandAroundNothing(editor: DiagramEditor): Promise<void> {
  const { page } = editor
  const canvas = (await editor.canvas.boundingBox())!
  const corners = [0.3, 0.4, 0.2, 0.5, 0.6, 0.7].flatMap((v) => [0.3, 0.2, 0.5, 0.7].map((u) => ({ x: canvas.x + canvas.width * u, y: canvas.y + canvas.height * v })))
  const free = await page.evaluate((corners) => corners.findIndex(({ x, y }) => [0, 15, 30].every((by) => document.elementFromPoint(x + by, y + by)?.classList.contains('vue-flow__pane'))), corners)
  if (free < 0) throw new Error('No empty canvas to draw a rubber band on')
  const { x, y } = corners[free]!
  await page.keyboard.down('Shift')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 30, y + 30, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
}

test('J190 A line is chosen or cards are selected, never both, and Delete deletes what was selected last', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.addElement('Software System', 'Stock')
  await editor.connect('Shop', 'Payments', 'Pays with')
  await editor.clickCanvas()
  const line = editor.relationship('Pays with')

  // Cards added with Ctrl or Shift let the line go.
  for (const modifier of ['Control', 'Shift'] as const) {
    await editor.chooseLine('Pays with')
    await editor.element('Stock').click({ modifiers: [modifier] })
    await expect(editor.element('Stock')).toHaveClass(/\bselected\b/)
    await expect(line).not.toHaveClass(/\bselected\b/)
    await editor.clickCanvas()
  }

  // A line pressed with Ctrl held lets the cards go: it is what Delete deletes, and nothing else.
  await editor.element('Stock').click()
  await page.keyboard.down('Control')
  await editor.chooseLine('Pays with')
  await page.keyboard.up('Control')
  await expect(editor.element('Stock')).not.toHaveClass(/\bselected\b/)
  await expect(editor.toolbarDelete).toHaveAttribute('title', 'Delete the line "Shop" to "Payments"')
  await page.keyboard.press('Delete')
  await expect(line).toHaveCount(0)
  await expect(editor.element('Stock')).toBeVisible()
  await editor.undo()
  await expect(line).toHaveCount(1)

  // A rubber band takes cards, not their lines: the first around one card alone, for which Vue Flow
  // selects the line of that card too, then one around two.
  for (const names of [['Shop'], ['Shop', 'Payments']]) {
    await editor.clickCanvas()
    await bandAround(editor, names)
    for (const name of names) await expect(editor.element(name)).toHaveClass(/\bselected\b/)
    await expect(line).not.toHaveClass(/\bselected\b/)
  }
  // One that takes no card lets a chosen line go, as the empty canvas pressed does.
  await editor.clickCanvas()
  await editor.chooseLine('Pays with')
  await bandAroundNothing(editor)
  await expect(line).not.toHaveClass(/\bselected\b/)
  expect(consoleErrors).toEqual([])
})

test('J190 What a step in the history takes away is let go, and does not come back selected: a line as a card', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.connect('Shop', 'Payments', 'Pays with')
  const line = editor.relationship('Pays with')

  // A card: its adding undone and done again, it is there and not selected.
  await editor.addElement('Software System', 'Stock')
  await editor.element('Stock').click()
  await expect(editor.element('Stock')).toHaveClass(/\bselected\b/)
  await editor.undo()
  await expect(editor.element('Stock')).toHaveCount(0)
  await editor.redo()
  await expect(editor.element('Stock')).not.toHaveClass(/\bselected\b/)
  await editor.undo()

  // A line, the same: Delete after it deletes nothing.
  await editor.chooseLine('Pays with')
  await editor.undo()
  await expect(line).toHaveCount(0)
  await editor.redo()
  await expect(line).toHaveCount(1)
  await expect(line).not.toHaveClass(/\bselected\b/)
  await expect(editor.toolbarDelete).toBeDisabled()
  await page.keyboard.press('Delete')
  await expect(line).toHaveCount(1)

  // So with one deleted by its key and brought back.
  await editor.chooseLine('Pays with')
  await page.keyboard.press('Delete')
  await expect(line).toHaveCount(0)
  await editor.undo()
  await expect(line).toHaveCount(1)
  await expect(line).not.toHaveClass(/\bselected\b/)
  expect(consoleErrors).toEqual([])
})

test('J190 A message of a sequence diagram is selected or its lifelines are, never both', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.newSequenceDiagram('Checkout')
  await editor.addElement('Software System', 'Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.addMessage('Shop', 'Payments', 'Synchronous call', 'pay()')
  const message = editor.interactionMessages.filter({ hasText: 'pay()' })

  // Cards added with Shift let it go.
  await message.click()
  await expect(message).toHaveAttribute('aria-pressed', 'true')
  await editor.element('Shop').click({ modifiers: ['Shift'] })
  await expect(message).toHaveAttribute('aria-pressed', 'false')
  // The message pressed lets them go.
  await message.click()
  await expect(editor.element('Shop')).not.toHaveClass(/\bselected\b/)

  // A rubber band lets it go, whatever it takes.
  await bandAroundNothing(editor)
  await expect(message).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Delete')
  await expect(editor.interactionMessages).toHaveCount(1)

  // Taken away by an undo, it does not come back selected.
  await message.click()
  await editor.undo()
  await expect(editor.interactionMessages).toHaveCount(0)
  await editor.redo()
  await expect(message).toHaveAttribute('aria-pressed', 'false')
  expect(consoleErrors).toEqual([])
})
