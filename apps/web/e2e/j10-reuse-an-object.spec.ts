import { test, expect } from './fixtures.ts'

// J10 Reuse an object on a second diagram: docs/journeys.md#j10-reuse-an-object-on-a-second-diagram
test('J10 A box on two diagrams is one box: a new name on one is its name on the other, and so is the old one after an undo', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')

  // A second diagram without cards: the box is put on it as the one it is, not made again.
  await editor.addView('Payments', { empty: true })
  await expect(editor.title).toHaveText('Overview: Payments')
  await expect(editor.cards).toHaveCount(0)
  await editor.addExisting('Online Shop')
  await expect(editor.element('Online Shop')).toBeVisible()

  /** What the open diagram shows: this box, and no other. */
  const showsOnly = async (name: string) => {
    await expect(editor.element(name)).toBeVisible()
    await expect(editor.cards).toHaveCount(1)
  }
  await editor.rename('Online Shop', 'Web Shop')
  await showsOnly('Web Shop')
  await editor.goToView('Structure')
  await showsOnly('Web Shop')

  // One change of the one box: taken back once, both diagrams have the old name.
  await editor.undo()
  await showsOnly('Online Shop')
  await editor.goToView('Payments')
  await showsOnly('Online Shop')

  // Done again on this one, kept, and read on the other.
  await editor.redo()
  await showsOnly('Web Shop')
  await page.reload()
  await showsOnly('Web Shop')
  await editor.goToView('Structure')
  await showsOnly('Web Shop')
  expect(consoleErrors).toEqual([])
})
