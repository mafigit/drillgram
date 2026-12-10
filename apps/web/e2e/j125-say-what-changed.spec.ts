import { test, expect } from './fixtures.ts'

// J125 Undo, redo and Arrange say what they changed:
// docs/journeys.md#j125-undo-redo-and-arrange-say-what-they-changed
test('J125 Undo, redo and Arrange say what they changed, and the note goes by itself', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Shops in')
  const note = editor.changeNote

  // In the history's own words; the keyboard stays on the button that was pressed.
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  await undo.focus()
  await page.keyboard.press('Enter')
  await expect(note).toHaveText('Undid: Connected "Customer" to "Online Shop": Shops in')
  await expect(editor.relationships).toHaveCount(0)
  await expect(undo).toBeFocused()
  await editor.redo()
  await expect(note).toHaveText('Redid: Connected "Customer" to "Online Shop": Shops in')
  await expect(editor.relationship('Shops in')).toHaveCount(1)

  // Neutral, as any tool over the canvas: no colour of its own.
  const look = await note.evaluate((el) => {
    const chip = el.closest('[data-change-note]')!
    const style = getComputedStyle(chip)
    return { background: style.backgroundColor, colour: getComputedStyle(el).color }
  })
  for (const value of [look.background, look.colour]) {
    const [, chroma] = value.match(/oklch\([\d.]+ ([\d.]+)/) ?? [undefined, '0']
    expect(Number(chroma)).toBeLessThan(0.02)
  }

  // Arrange says how many cards it moved, and offers to take it back.
  const before = await editor.element('Customer').boundingBox()
  await editor.arrange()
  await expect(note).toHaveText('Arranged 2 cards')
  await editor.changeNoteUndo.click()
  await expect(note).toHaveText('Undid: Arranged the diagram')
  await expect.poll(async () => (await editor.element('Customer').boundingBox())?.x).toBeCloseTo(before!.x, 0)

  // It goes by itself.
  await page.clock.fastForward(6000)
  await expect(editor.changeNoteChip).toBeHidden()
  expect(consoleErrors).toEqual([])
})

// A press never ends in nothing (docs/agents/design.md): an Arrange that moves no card says so.
test('J125 Arrange says so when every card is already in place', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Shops in')
  await editor.arrange()
  await expect(editor.changeNote).toHaveText('Arranged 2 cards')
  await page.clock.fastForward(6000)
  await expect(editor.changeNoteChip).toBeHidden()

  const placed = await editor.element('Customer').boundingBox()
  await editor.arrange()
  await expect(editor.arrangeButton).toHaveAttribute('aria-busy', 'false')
  await expect(editor.changeNote).toHaveText('Already arranged: every card is in place')
  // Nothing to take back.
  await expect(editor.changeNoteUndo).toHaveCount(0)
  expect((await editor.element('Customer').boundingBox())?.x).toBeCloseTo(placed!.x, 0)
  expect(consoleErrors).toEqual([])
})
