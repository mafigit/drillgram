import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J132 Spaces: docs/journeys.md#j132-spaces-a-teams-workspaces-under-one-name
// With a server (#85): a space has a name and members of its own, and each of them may open the
// workspaces in it with their role in the space. The app without a server has no Spaces.

test('J132 A space gives its members its workspaces, with their role in it, until they leave', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there is nobody else: the app has no Spaces.')
  await page.request.patch('/api/me', { data: { name: 'Ada' } })
  const benAccount = await newAccount('Ben')
  const home = new Home(page)
  await home.open()

  // Ada makes the space "Platform": she is its owner, and it is under "Your spaces".
  await home.newSpace('Platform')
  const spaceAddress = page.url()
  await expect(page).toHaveURL(/\/spaces\/[^/]+$/)
  await expect(home.spaces.getByRole('link', { name: 'Platform', exact: true })).toBeVisible()
  await expect(home.members.getByRole('listitem')).toHaveCount(1)
  await expect(home.members.getByRole('listitem').first()).toContainText('Ada')

  // She adds Ben as a viewer, and makes a workspace on the space's page: it is in the space.
  await home.addMember(benAccount.email, 'Viewer')
  await expect(home.members.getByRole('combobox', { name: 'Role of Ben' })).toHaveValue('viewer')
  await page.getByRole('button', { name: 'New workspace in Platform', exact: true }).click()
  const naming = page.getByRole('dialog', { name: 'New workspace' })
  await expect(naming).toContainText('Platform')
  await naming.getByLabel('Title').fill('Checkout')
  await naming.getByRole('button', { name: 'Create' }).click()
  await expect(editor.workspace).toContainText('Checkout')
  const checkout = new URL(page.url()).pathname.split('/')[2]!
  await page.goto(spaceAddress)
  await expect.poll(() => home.names(home.list('Workspaces in Platform'))).toEqual(['Checkout'])

  // Ben sees it on his Home and on the space's page, and opens it: he may only look.
  const ben = await browserOf(benAccount)
  const benHome = new Home(ben.page)
  await benHome.open()
  await expect(benHome.row(benHome.recent, 'Checkout')).toContainText('Owner: Ada')
  await benHome.openSpace('Platform')
  await expect.poll(() => benHome.names(benHome.list('Workspaces in Platform'))).toEqual(['Checkout'])
  await expect(benHome.members.getByRole('listitem')).toHaveCount(2)
  await expect(benHome.members.getByRole('combobox')).toHaveCount(0)
  await expect(ben.page.getByRole('form', { name: 'Add a member' })).toHaveCount(0)
  await benHome.list('Workspaces in Platform').getByRole('link', { name: 'Checkout', exact: true }).click()
  await expect(ben.editor.canvas).toBeVisible()
  await expect(ben.editor.toolbar).toContainText('View only')
  await expect(ben.page.getByRole('button', { name: 'Add shape' })).toHaveCount(0)

  // Ada makes him an editor of the space: he may change the workspace, at once.
  await home.members.getByRole('combobox', { name: 'Role of Ben' }).selectOption('editor')
  await expect(ben.page.getByRole('button', { name: 'Add shape' })).toBeVisible()
  await expect(ben.editor.toolbar).not.toContainText('View only')
  await ben.editor.addElement('Software System', 'Payments')
  await expect(ben.editor.element('Payments')).toBeVisible()
  await expect(ben.editor.errors).toHaveCount(0)

  // Ada moves her own workspace into the space from Browse, which shows and filters the space.
  await home.go('Browse')
  const all = home.list('All workspaces')
  await expect(home.row(all, 'Checkout')).toContainText('Platform')
  await home.moveToSpace(all, 'My workspace', 'Platform')
  await expect(home.row(all, 'My workspace')).toContainText('Platform')
  await page.getByLabel('Space', { exact: true }).selectOption({ label: 'Platform' })
  await expect.poll(() => home.names(all)).toEqual(['Checkout', 'My workspace'])
  await page.getByLabel('Space', { exact: true }).selectOption({ label: 'No space' })
  await expect(all).toHaveCount(0)
  await expect(page.getByText('No workspaces here.')).toBeVisible()

  // Ada takes Ben out of the space: he is shown out of the workspace at once, and for him its
  // address leads nowhere, as for anybody who is no member.
  await page.goto(spaceAddress)
  await home.members.getByRole('button', { name: 'Remove Ben', exact: true }).click()
  await expect(home.members.getByRole('listitem')).toHaveCount(1)
  await expect(ben.editor.errors.filter({ hasText: 'You are no member of this workspace any more.' })).toBeVisible()
  await ben.page.goto(`/w/${checkout}`)
  await expect(ben.editor.errors.filter({ hasText: 'There is no such workspace, or it is not shared with you.' })).toBeVisible()
  await expect(benHome.heading).toHaveText('Home')
  await expect(benHome.row(benHome.recent, 'Checkout')).toHaveCount(0)
  await expect(benHome.spaces.getByRole('link', { name: 'Platform' })).toHaveCount(0)

  // Its owner renames the space, then deletes it: its workspaces stay, in no space.
  await page.getByRole('button', { name: 'Rename space', exact: true }).click()
  const renaming = page.getByRole('dialog', { name: 'Rename the space' })
  await renaming.getByLabel('Name').fill('Platform team')
  await renaming.getByRole('button', { name: 'Rename' }).click()
  await expect(home.heading).toHaveText('Platform team')
  await expect(home.spaces.getByRole('link', { name: 'Platform team', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Delete space', exact: true }).click()
  const deleting = page.getByRole('dialog', { name: 'Delete the space?' })
  await expect(deleting).toContainText('2 workspaces stay')
  await deleting.getByRole('button', { name: 'Delete space' }).click()
  await expect(home.heading).toHaveText('Home')
  await expect(home.spaces.getByRole('link')).toHaveCount(0)
  await home.go('Browse')
  await expect.poll(() => home.names(all)).toEqual(['Checkout', 'My workspace'])
  await expect(home.row(all, 'Checkout')).not.toContainText('Platform')
  expect(consoleErrors).toEqual([])
})
