import { test, expect } from './fixtures.ts'

// J127 The form of a new box asks in C4's order: docs/journeys.md#j127-the-form-of-a-new-box-asks-in-c4s-order

test('J127 Title, description, technology: Tab goes through them as C4 writes a box, the shape waits under Style', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.pickShape('Container')
  const form = page.getByRole('form', { name: 'New container' })

  // Each field says its name over it, not only while it is empty.
  for (const name of ['Title', 'Description', 'Technology']) await expect(form.getByText(name, { exact: true })).toBeVisible()
  // The shape waits under "Style"; the description's buttons wait for the cursor.
  await expect(form.getByRole('button', { name: 'Style', exact: true })).toHaveAttribute('aria-expanded', 'false')
  await expect(form.getByRole('combobox', { name: 'Shape' })).toHaveCount(0)
  await expect(form.getByRole('button', { name: 'Bold' })).toBeHidden()

  await page.keyboard.type('API')
  await page.keyboard.press('Tab')
  await expect(form.getByRole('textbox', { name: 'Description' })).toBeFocused()
  await expect(form.getByRole('button', { name: 'Bold' })).toBeVisible()
  await page.keyboard.type('Serves the shop')
  await page.keyboard.press('Tab')
  await expect(form.getByRole('textbox', { name: 'Technology' })).toBeFocused()
  await expect(form.getByRole('button', { name: 'Bold' })).toBeHidden()
  await page.keyboard.type('Go')
  await page.keyboard.press('Enter')

  const api = editor.element('API')
  await expect(api).toContainText('Serves the shop')
  await expect(api).toContainText('Go')
  await expect(api.getByTestId('card-shape')).toHaveCount(0)

  // Under "Style": the shape.
  await editor.openEditForm('API')
  const edit = page.getByRole('form', { name: 'Edit container' })
  await edit.getByRole('button', { name: 'Style', exact: true }).click()
  await expect(edit.getByRole('combobox', { name: 'Shape' })).toHaveValue('')
  await edit.getByRole('button', { name: 'Cancel' }).click()
  expect(consoleErrors).toEqual([])
})

test('J127 Escape closes the form wherever the cursor is, and a line drawn closes it: one form at a time', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Container', 'API')
  await editor.addElement('Container', 'Web')
  const before = await editor.element('API').boundingBox()

  await editor.pickShape('Software System')
  const form = page.getByRole('form', { name: 'New software system' })
  await page.keyboard.type('Shop')
  const inForm = () => form.evaluate((f) => f.contains(document.activeElement))
  for (let tabs = 0; tabs < 30 && (await inForm()); tabs++) await page.keyboard.press('Tab')
  expect(await inForm()).toBe(false)
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)
  await expect(editor.element('Shop')).toHaveCount(0)
  // The view went back to where it was.
  await expect(async () => expect(await editor.element('API').boundingBox()).toEqual(before)).toPass()

  await editor.pickShape('Container')
  await page.keyboard.type('Cache')
  // The form lies over no card: the view moves up until they are clear of it.
  const newForm = page.getByRole('form', { name: 'New container' })
  for (const name of ['API', 'Web']) {
    await expect(async () => {
      const [card, over] = [await editor.element(name).boundingBox(), await newForm.boundingBox()]
      expect(card!.y + card!.height).toBeLessThanOrEqual(over!.y)
    }).toPass()
  }
  await editor.element('API').getByTestId('connection-handle').dragTo(editor.element('Web'))
  const label = page.getByRole('textbox', { name: 'Relationship label' })
  await expect(label).toBeFocused()
  await expect(page.getByRole('form', { name: 'New container' })).toHaveCount(0)
  // The line's fields say their names over them too.
  const lineForm = page.locator('form').filter({ has: label })
  await expect(lineForm.getByText('Label', { exact: true })).toBeVisible()
  await expect(lineForm.getByText('Technology', { exact: true })).toBeVisible()
  await label.fill('Calls')
  await label.press('Enter')
  await expect(editor.relationship('Calls')).toBeVisible()
  await expect(editor.element('Cache')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
