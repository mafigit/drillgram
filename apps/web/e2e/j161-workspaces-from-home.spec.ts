import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J161 Workspaces from Home: docs/journeys.md#j161-workspaces-from-home
// A blank workspace without a question first, and a row's menu: rename, duplicate, delete.

test('J161 A blank workspace opens at once, and a row of Home renames, duplicates and deletes its workspace', async ({ page, editor, consoleErrors }) => {
  const home = new Home(page)
  await home.open()

  // "Blank workspace" asks for nothing: the canvas is open at once, the workspace "Untitled".
  await home.start.getByRole('button', { name: /Blank workspace/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(editor.canvas).toBeVisible()
  await expect(editor.workspace).toContainText('Untitled')
  await page.getByRole('link', { name: 'Home' }).click()
  await home.start.getByRole('button', { name: /Blank workspace/ }).click()
  await expect(editor.workspace).toContainText('Untitled 2')
  await page.getByRole('link', { name: 'Home' }).click()
  await expect.poll(() => home.names(home.recent)).toEqual(['Untitled 2', 'Untitled', 'My workspace'])

  // Rename: the field says what it is for.
  await (await home.rowMenu(home.recent, 'Untitled 2')).getByRole('menuitem', { name: 'Rename' }).click()
  const naming = page.getByRole('dialog', { name: 'Rename the workspace' })
  await expect(naming.getByText('Name', { exact: true })).toBeVisible()
  await naming.getByLabel('Name').fill('Harbour map')
  await naming.getByRole('button', { name: 'Rename' }).click()
  await expect(naming).toHaveCount(0)
  await expect.poll(() => home.names(home.recent)).toContain('Harbour map')

  // Duplicate: a copy beside it, with its diagrams.
  await (await home.rowMenu(home.recent, 'Harbour map')).getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect.poll(() => home.names(home.recent)).toContain('Harbour map (copy)')

  // Delete: asked first, then gone.
  await (await home.rowMenu(home.recent, 'Harbour map (copy)')).getByRole('menuitem', { name: 'Delete' }).click()
  const asking = page.getByRole('dialog', { name: 'Delete the workspace?' })
  await expect(asking).toContainText('"Harbour map (copy)" goes')
  await asking.getByRole('button', { name: 'Delete workspace' }).click()
  await expect(asking).toHaveCount(0)
  await expect.poll(() => home.names(home.recent)).not.toContain('Harbour map (copy)')
  expect(consoleErrors).toEqual([])
})

test('J161 "New workspace" in the editor names it in a field labelled Name', async ({ page, editor }) => {
  // Home's sidebar makes one at once, as Blank does (J165); the editor's workspace menu asks its name.
  await editor.open()
  await editor.workspace.click()
  await page.getByRole('menuitem', { name: 'New workspace' }).click()
  const naming = page.getByRole('dialog', { name: 'New workspace' })
  await expect(naming.getByText('Name', { exact: true })).toBeVisible()
  await expect(naming.getByLabel('Name')).toBeFocused()
})

test("J161 Deleting a course's workspace says that the place in the course goes with it", async ({ page, editor, consoleErrors }) => {
  const home = new Home(page)
  await home.open()
  await home.course('How courses work').getByRole('button', { name: 'Start How courses work' }).click()
  await expect(editor.lesson).toBeVisible()
  // In the editor's workspace menu.
  await editor.workspace.click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  const asking = page.getByRole('dialog', { name: 'Delete the workspace?' })
  await expect(asking).toContainText('Your place in "How courses work" goes with it.')
  await asking.getByRole('button', { name: 'Cancel' }).click()
  // And on Home.
  await page.getByRole('link', { name: 'Home' }).click()
  await (await home.rowMenu(home.recent, 'How courses work')).getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.getByRole('dialog', { name: 'Delete the workspace?' })).toContainText('Your place in "How courses work" goes with it.')
  // A workspace of no course says nothing of courses.
  await page.getByRole('dialog', { name: 'Delete the workspace?' }).getByRole('button', { name: 'Cancel' }).click()
  await (await home.rowMenu(home.recent, 'My workspace')).getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.getByRole('dialog', { name: 'Delete the workspace?' })).not.toContainText('Your place')
  expect(consoleErrors).toEqual([])
})
