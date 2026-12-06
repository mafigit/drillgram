import { test, expect } from './fixtures.ts'

// J129 The top bar names its buttons: docs/journeys.md#j129-the-top-bar-names-its-buttons
test('J129 The top bar names what it can, and keeps what is used less in "More"', async ({ page, editor, consoleErrors, hasTouch, server }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')

  // One menu for the lock, the themes, the colour preview and, without a server, the site.
  await editor.moreButton.click()
  const menu = page.getByRole('menu')
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Lock' })).toHaveAttribute('aria-checked', 'false')
  await expect(menu.getByRole('group', { name: 'Theme' }).getByRole('menuitemradio')).toHaveCount(6)
  await expect(menu.getByRole('menuitem', { name: 'About this site' })).toHaveCount(server ? 0 : 1)
  await page.keyboard.press('Escape')
  for (const name of ['Lock', 'Theme', 'About this site']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  const tools = page.getByRole('toolbar', { name: 'Diagram tools' })
  await editor.toggleLock()
  await expect(tools).toContainText('Locked')
  await editor.toggleLock()
  await expect(tools).not.toContainText('Locked')

  // Wide, "Arrange" says its name.
  if (!hasTouch) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(editor.arrangeButton.getByText('Arrange')).toBeVisible()
    await page.setViewportSize({ width: 820, height: 1180 })
  }
  // A tablet in portrait: the workspace's name is still read, not only a sign.
  const name = editor.workspace.getByText('My workspace')
  await expect(name).toBeVisible()
  expect((await name.boundingBox())!.width).toBeGreaterThan(40)
  // "Decisions" is in "More" there.
  await expect(page.getByRole('button', { name: 'Decisions', exact: true })).toHaveCount(0)
  await editor.moreButton.click()
  await page.getByRole('menuitem', { name: 'Decisions' }).click()
  await expect(editor.decisionsPanel).toBeVisible()
  // Nothing of the page lies beyond its right edge.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(consoleErrors).toEqual([])
})
