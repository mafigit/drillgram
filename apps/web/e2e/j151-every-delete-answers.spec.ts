import { test, expect } from './fixtures.ts'

// J151 Every delete answers with the change chip: docs/journeys.md#j151-every-delete-answers-with-the-change-chip

test('J151 Deleting a card, a line, a frame and a view each says so, with an Undo that brings it back', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')
  await editor.addElement('Software System', 'Payments')
  await editor.connect('Shop', 'Payments', 'Pays with')
  const said = (text: string | RegExp) => page.getByRole('status').filter({ hasText: text })

  // A card, with the Delete key: what went with it is said too.
  await editor.delete('Payments')
  await expect(editor.element('Payments')).toHaveCount(0)
  await expect(said('Deleted "Payments" and 1 line')).toBeVisible()
  await editor.changeNoteUndo.click()
  await expect(editor.element('Payments')).toBeVisible()
  await expect(editor.relationship('Pays with')).toHaveCount(1)
  await expect(editor.changeNote).toHaveText(/^Undid: Deleted "Payments"/)

  // A line, chosen, with the toolbar's Delete: it says what it deletes, and does.
  await editor.chooseLine('Pays with')
  await expect(editor.toolbarDelete).toBeEnabled()
  await expect(editor.toolbarDelete).toHaveAttribute('title', 'Delete the line "Shop" to "Payments"')
  await editor.toolbarDelete.click()
  await expect(editor.relationship('Pays with')).toHaveCount(0)
  await expect(said('Deleted the line "Shop" to "Payments"')).toBeVisible()
  await editor.changeNoteUndo.click()
  await expect(editor.relationship('Pays with')).toHaveCount(1)

  // A frame, with its own button: the cards stay.
  await editor.groupCards(['Shop', 'Payments'], 'Cloud')
  await expect(editor.groups).toHaveCount(1)
  await editor.deleteFrame('Cloud')
  await expect(editor.groups).toHaveCount(0)
  await expect(editor.element('Shop')).toBeVisible()
  await expect(said('Deleted the group "Cloud"')).toBeVisible()
  await editor.changeNoteUndo.click()
  await expect(editor.groups).toHaveCount(1)

  // A view, with its tab's button (on a touch screen in the tab's menu): no note of its own in the row.
  await editor.addView('Runtime')
  await expect(editor.views).toHaveText(['Structure', 'Runtime'])
  await editor.deleteView('Runtime')
  await expect(editor.views).toHaveText(['Structure'])
  await expect(said('Deleted the view "Runtime"')).toBeVisible()
  await expect(page.getByText('Undo brings it back')).toHaveCount(0)
  await editor.changeNoteUndo.click()
  await expect(editor.views).toHaveText(['Structure', 'Runtime'])
  await expect(editor.changeNote).toHaveText('Undid: Deleted the view "Runtime"')
  expect(consoleErrors).toEqual([])
})

test('J151 A frame shows its delete button only when pointed at, focused or selected, large enough to hit', async ({ editor, page, consoleErrors, hasTouch }) => {
  await editor.open()
  await editor.fileMenu(['Import', 'Examples'])
  const catalogue = page.getByRole('dialog', { name: 'Examples' })
  await catalogue.getByRole('article', { name: 'Three-tier web app' }).getByRole('button', { name: 'Add Three-tier web app' }).click()
  await expect(editor.group('shop-vpc')).toBeVisible()

  // At rest: no frame shows its ×. The pointer off the canvas: it stayed where "Add" was pressed,
  // which the example can bring a frame under (WebKit, once in six).
  await page.mouse.move(0, 0)
  await expect(page.getByRole('button', { name: /^Delete the group / })).toHaveCount(0)

  // Pointed at (with a finger, its name tapped: its cards are selected), the frame's own shows, 24 px or more (44 for a finger).
  const name = page.getByRole('button', { name: 'Group shop-vpc', exact: true })
  // Into the middle of the canvas: on an upright tablet the diagram does not fit, and the name lies under the key (#78).
  const [canvas, at] = [(await editor.canvas.boundingBox())!, (await name.boundingBox())!]
  await editor.pan({ x: canvas.x + canvas.width / 2 - at.x, y: canvas.y + canvas.height / 2 - at.y })
  if (hasTouch) await name.tap()
  else await name.hover()
  const remove = editor.frameDelete('shop-vpc')
  await expect(remove).toBeVisible()
  await expect(page.getByRole('button', { name: /^Delete the group / })).toHaveCount(1)
  const box = (await remove.boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(hasTouch ? 44 : 24)

  // The keyboard on the frame's name shows it too.
  if (!hasTouch) {
    await editor.clickCanvas()
    await page.mouse.move(0, 0)
    await expect(remove).toHaveCount(0)
    await name.focus()
    await expect(remove).toBeVisible()
  }
  // On an upright tablet the frame is wider than the canvas: its × is a drag away, and stays while its cards are selected.
  const corner = (await remove.boundingBox())!
  if (corner.x + corner.width > canvas.x + canvas.width) await editor.pan({ x: canvas.x + canvas.width / 2 - corner.x, y: 0 })
  await remove.click()
  await expect(editor.group('shop-vpc')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Deleted the group "shop-vpc"' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})
