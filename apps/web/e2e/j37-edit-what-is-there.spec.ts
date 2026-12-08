import { test, expect } from './fixtures.ts'

// J37 Edit what is there: docs/journeys.md#j37-edit-what-is-there
test('J37 A card gets other details, a connector another label, and a connector is deleted', async ({ editor, consoleErrors }) => {
  await editor.open()
  const shop = await editor.addElement('Software System', 'Online Shop')
  await editor.addElement('Software System', 'Billing')
  await editor.connect('Online Shop', 'Billing', 'Pays')

  // The card's form opens with what the card says now.
  await editor.openEditForm('Online Shop')
  const form = editor.page.getByRole('form', { name: 'Edit software system' })
  await expect(form.getByRole('textbox', { name: 'Title' })).toHaveValue('Online Shop')
  await form.getByRole('textbox', { name: 'Title' }).fill('Web Shop')
  await form.getByRole('textbox', { name: 'Description' }).fill('Sells books to customers')
  await form.getByRole('checkbox', { name: 'External' }).check()
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toHaveCount(0)
  const edited = editor.element('Web Shop')
  await expect(edited).toContainText('Sells books to customers')
  await expect(edited).toContainText('External')
  // One change: undo brings the old card back whole.
  await editor.undo()
  await expect(shop).toBeVisible()
  await expect(shop).not.toContainText('External')
  await editor.redo()
  await expect(edited).toBeVisible()

  // A double-click on a connector opens its label, as it is, to be changed.
  await editor.relabel('Pays', 'Charges', 'HTTPS')
  await expect(editor.relationship('Charges [HTTPS]')).toHaveCount(1)
  await expect(editor.relationship('Pays')).toHaveCount(0)

  // The same fields have the button that deletes it.
  await editor.deleteRelationship('Charges [HTTPS]')
  await expect(editor.relationships).toHaveCount(0)
  await expect(edited).toBeVisible()
  await editor.undo()
  await expect(editor.relationship('Charges [HTTPS]')).toHaveCount(1)

  // From the keyboard: the cards come first, then the lines, each named by its ends and its
  // label; Enter opens its form, Escape gives the focus back to it, Delete deletes it.
  const line = editor.line('Web Shop to Billing: Charges [HTTPS]')
  const onCanvas = () => editor.page.evaluate(() => document.activeElement?.closest('.vue-flow__node, .vue-flow__edge')?.getAttribute('aria-label') ?? null)
  await editor.clickCanvas()
  await editor.element('Web Shop').focus()
  await editor.page.keyboard.press('Shift+Tab')
  expect(await onCanvas()).toBeNull()
  // From the last card (or the marker of its hints, a stop of its own) on to the line, and back.
  await editor.element('Billing').focus()
  await editor.tabTo(line, { presses: 2 })
  await editor.page.keyboard.press('Shift+Tab')
  expect(await onCanvas()).toBe('Billing')
  await editor.page.keyboard.press('Tab')
  await expect(line).toBeFocused()
  await expect(line).toHaveCSS('outline-style', 'solid')
  await editor.page.keyboard.press('Enter')
  const label = editor.page.getByRole('textbox', { name: 'Relationship label' })
  await expect(label).toBeFocused()
  await expect(label).toHaveValue('Charges')
  await editor.page.keyboard.press('Escape')
  await expect(label).toHaveCount(0)
  await expect(line).toBeFocused()
  // The last line is the canvas's last stop: Tab leaves it, Shift+Tab comes back.
  await editor.page.keyboard.press('Tab')
  expect(await onCanvas()).toBeNull()
  await editor.page.keyboard.press('Shift+Tab')
  await expect(line).toBeFocused()
  await editor.page.keyboard.press('Delete')
  await expect(editor.relationships).toHaveCount(0)
  await expect(edited).toBeVisible()
  await editor.undo()
  await expect(editor.relationship('Charges [HTTPS]')).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

// The form of a card on a low screen (#80): it stays inside the canvas, its fields scroll and
// Save and Cancel stay in sight under them; it lies over no toolbar, and the bar over the card it
// edits goes while it is open (it lay over the form, "Connect to…" cut in half). The bar comes
// back beside the card when the form closes (#73, J123). Far out, where the bar is, whatever zoom
// opening the box gives.
test.describe('J37 the form of a card keeps Save in sight', () => {
  test.use({ keyOpened: false })
  for (const screen of [{ width: 1280, height: 560 }, { width: 1280, height: 650 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 1194, height: 834 }]) {
    test(`J37 At ${screen.width}x${screen.height} the form of a card lies inside the canvas, over no toolbar, with Save in sight`, async ({ editor, page, hasTouch, consoleErrors }) => {
      // A tablet held sideways is the touch screen's; the others are a laptop's.
      test.skip(hasTouch !== (screen.width === 1194), hasTouch ? 'A laptop\'s screen' : 'A tablet\'s screen')
      const press = (thing: ReturnType<typeof page.getByRole>) => (hasTouch ? thing.tap() : thing.click())
      await page.setViewportSize(screen)
      await editor.open()
      await press(page.getByRole('button', { name: 'Open the bookshop example' }))
      await expect(editor.element('Web Shop')).toBeVisible()
      await press(editor.openButton('Web Shop'))
      await expect(editor.title).toHaveText('Web Shop')
      const far = editor.canvas.locator('.vue-flow.is-far')
      for (let i = 0; i < 10 && (await far.count()) === 0; i++) await press(page.getByRole('button', { name: 'Zoom out' }))
      await expect(far).toHaveCount(1)
      await press(editor.element('Shop API'))
      const bar = page.getByRole('toolbar', { name: 'Selected card' })
      await press(bar.getByRole('button', { name: 'Edit', exact: true }))

      const form = page.getByRole('form', { name: 'Edit container' })
      await expect(form).toBeVisible()
      await expect(bar).toBeHidden()
      const save = form.getByRole('button', { name: 'Save' })
      expect(await editor.onScreen(save), 'Save on the screen').toBe(true)
      expect(await editor.reachable(save), 'Save takes a press').toBe(true)
      expect(await editor.reachable(form.getByRole('button', { name: 'Cancel' })), 'Cancel takes a press').toBe(true)
      expect(await editor.apart(form, page.getByRole('toolbar', { name: 'Diagram tools' })), 'the form clear of the toolbar').toBe(true)
      const [box, canvas] = [(await form.boundingBox())!, (await editor.canvas.boundingBox())!]
      expect(box.y, 'the form below the top of the canvas').toBeGreaterThanOrEqual(canvas.y)
      expect(box.y + box.height, 'the form above the bottom of the canvas').toBeLessThanOrEqual(canvas.y + canvas.height)
      // Its style unfolded makes it higher than a low screen has room for: its fields scroll under
      // Save and Cancel, which stay in sight, and it still lies over no toolbar.
      await press(form.getByRole('button', { name: 'Style' }))
      const last = form.getByRole('combobox').last()
      await expect(last).toBeVisible()
      await last.scrollIntoViewIfNeeded()
      expect(await editor.reachable(last), 'its last field takes a press').toBe(true)
      expect(await editor.onScreen(save), 'Save still on the screen').toBe(true)
      expect(await editor.reachable(save), 'Save still takes a press').toBe(true)
      const tools = page.getByRole('toolbar', { name: 'Diagram tools' })
      expect(await editor.apart(form, tools), 'the form still clear of the toolbar').toBe(true)
      expect(await editor.apart(save, tools), 'Save clear of the toolbar').toBe(true)
      const [saved, held] = [(await save.boundingBox())!, (await form.boundingBox())!]
      expect(saved.y + saved.height, 'Save inside the form, not pushed out of it').toBeLessThanOrEqual(held.y + held.height)

      // Cancel: the bar is back, beside the card or naming it.
      await press(form.getByRole('button', { name: 'Cancel' }))
      await expect(form).toHaveCount(0)
      await expect(bar).toBeVisible()
      await expect
        .poll(async () => {
          const placed = await editor.selectedCardBar('Shop API')
          if (!placed) return 'not placed'
          return placed.gap <= 24 || placed.first.startsWith('Shop API') ? 'beside it or naming it' : `${placed.gap} px off, its first line "${placed.first}"`
        })
        .toBe('beside it or naming it')
      expect(consoleErrors).toEqual([])
    })
  }
})
