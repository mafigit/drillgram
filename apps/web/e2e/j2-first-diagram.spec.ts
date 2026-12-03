import { test, expect } from './fixtures.ts'

// J2 First diagram: docs/journeys.md#j2-first-diagram
test('J2 First diagram survives a reload', async ({ page, editor }) => {
  await editor.open()

  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')

  await page.reload()

  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.relationship('Places orders in')).toBeVisible()
})

test('J2 A box without a title is not added, and the form says why', async ({ page, editor }) => {
  await editor.open()

  await editor.pickShape('Container')
  await page.getByRole('textbox', { name: 'Technology' }).fill('Node.js')
  await page.getByRole('button', { name: 'Add', exact: true }).click()

  const title = page.getByRole('textbox', { name: 'Title' })
  await expect(title).toBeVisible()
  await expect(title).toHaveAttribute('aria-invalid', 'true')
  await expect(title).toHaveAccessibleDescription('Give it a name.')
  await expect(page.getByRole('textbox', { name: 'Technology' })).toHaveValue('Node.js')
  await expect(title).toBeFocused()

  await title.fill('Shop API')
  await expect(title).not.toHaveAttribute('aria-invalid', 'true')
  await page.keyboard.press('Enter')
  await expect(editor.element('Shop API')).toBeVisible()
  // The keyboard goes on from the new card.
  await expect(editor.element('Shop API')).toBeFocused()
})
