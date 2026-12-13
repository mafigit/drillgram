import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J165 Workspaces said and undone: docs/journeys.md#j165-workspaces-said-and-undone
// "New workspace" does what "Blank workspace" does; a copy says that it was made and shows the
// diagram it has; a delete is undone with one press while its note stands.

test('J165 New workspace opens at once, a copy is said and shows its diagram, and a delete can be undone', async ({ page, editor, consoleErrors }) => {
  const home = new Home(page)
  await home.open()

  // "New workspace" in the sidebar asks for nothing, as "Blank workspace" does.
  await home.sidebarShown()
  await page.getByRole('button', { name: 'New workspace', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(editor.workspace).toContainText('Untitled')
  await editor.addElement('Person', 'Rider')
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(home.row(home.recent, 'Untitled').getByRole('img', { name: 'Untitled: its Overview' })).toBeVisible()

  // A copy: said, and drawn as the diagram it has.
  await (await home.rowMenu(home.recent, 'Untitled')).getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Copied as "Untitled (copy)".' })).toBeVisible()
  await expect(home.row(home.recent, 'Untitled (copy)').getByRole('img', { name: 'Untitled (copy): its Overview' })).toBeVisible()

  // Delete: asked, gone at once, and back with Undo while its note stands, after a reload too.
  const remove = async () => {
    await (await home.rowMenu(home.recent, 'Untitled (copy)')).getByRole('menuitem', { name: 'Delete' }).click()
    const asking = page.getByRole('dialog', { name: 'Delete the workspace?' })
    await expect(asking).not.toContainText('cannot be undone')
    await asking.getByRole('button', { name: 'Delete workspace' }).click()
    await expect.poll(() => home.names(home.recent)).not.toContain('Untitled (copy)')
  }
  const deleted = page.getByRole('status').filter({ hasText: 'Deleted "Untitled (copy)".' })
  await remove()
  await deleted.getByRole('button', { name: 'Undo' }).click()
  await expect(deleted).toHaveCount(0)
  await expect.poll(() => home.names(home.recent)).toContain('Untitled (copy)')
  await page.reload()
  await expect.poll(() => home.names(home.recent)).toContain('Untitled (copy)')

  // Not undone, it goes for good when its note goes.
  await remove()
  await expect(deleted).toBeVisible()
  await expect(deleted).toHaveCount(0, { timeout: 15_000 })
  await page.reload()
  await expect.poll(() => home.names(home.recent)).toEqual(['Untitled', 'My workspace'])
  expect(consoleErrors).toEqual([])
})
