import { test, expect } from './fixtures.ts'

// J178 Menus with a place for each thing: docs/journeys.md#j178-menus-with-a-place-for-each-thing
test('J178 "More" keeps the themes and the colour preview in "Display", which says the theme in use', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')

  // "More" is a short list: what the page does, "Display" and the site. No theme among them.
  await editor.moreButton.click()
  const more = page.getByRole('menu')
  await expect(more.getByRole('menuitemradio')).toHaveCount(0)
  const display = more.getByRole('menuitem', { name: /^Display/ })
  await expect(display).toContainText('Light')
  const entries = more.locator(':scope > [role^="menuitem"]')
  expect(await entries.count()).toBeLessThanOrEqual(7)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  // "Display": six themes and five ways to see the colours, each a group of its own.
  const sub = await editor.display()
  await expect(sub.getByRole('group', { name: 'Theme' }).getByRole('menuitemradio')).toHaveCount(6)
  await expect(sub.getByRole('group', { name: 'Colour vision' }).getByRole('menuitemradio')).toHaveCount(5)
  await expect(sub.getByRole('menuitemradio', { name: 'Light', exact: true })).toHaveAttribute('aria-checked', 'true')
  // Escape closes it all, as any menu.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  // A theme chosen there applies at once, and "Display" says it.
  await editor.chooseDisplay('Dark')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await editor.moreButton.click()
  await expect(page.getByRole('menuitem', { name: /^Display/ })).toContainText('Dark')
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})

test('J178 A workspace file is saved and opened in the workspace menu alone, not in "File" as well', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')

  // The workspace menu: where workspaces are made, opened and removed, a file of one too.
  await editor.workspace.click()
  await expect(page.getByRole('menuitem', { name: 'Import workspace' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Export workspace' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  // "File": what goes into and out of this workspace's diagrams, no workspace file a second time.
  await editor.fileMenu(['Import'])
  const imports = page.getByRole('menu').last()
  await expect(imports.getByRole('menuitem', { name: /^Examples/ })).toBeVisible()
  await expect(imports.getByRole('menuitem', { name: /^Workspace file/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await editor.fileMenu(['Export'])
  const exports = page.getByRole('menu').last()
  await expect(exports.getByRole('menuitem', { name: /^PNG/ })).toBeVisible()
  await expect(exports.getByRole('menuitem', { name: /^Workspace file/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})
