import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J137 Share by a link: docs/journeys.md#j137-share-by-a-link
// With a server: the owner gives out a link instead of typing a name. The view link lets whoever
// opens it look while it is on; the invite link makes them a member, with the role it says.

test('J137 A view link lets anybody signed in look, an invite link makes them a member', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there are no accounts: the app shares by a link (J19).')
  await page.request.patch('/api/me', { data: { name: 'Ada' } })
  const benAccount = await newAccount('Ben')
  const cleoAccount = await newAccount('Cleo')
  const danAccount = await newAccount('Dan')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const workspace = new URL(page.url()).pathname.split('/')[2]!

  // Ada turns the view link on, and makes an invite link that makes editors.
  const viewLink = await editor.makeLink('View')
  const inviteLink = await editor.makeLink('Invite', 'Editor')
  expect(viewLink).toMatch(/\/join\/[\w-]{40,}$/)
  expect(inviteLink).toMatch(/\/join\/[\w-]{40,}$/)
  expect(inviteLink).not.toBe(viewLink)
  await page.keyboard.press('Escape')

  // Ben opens the view link: the workspace, to look at only. He is no member.
  const ben = await browserOf(benAccount)
  await ben.page.goto(viewLink)
  await expect(ben.page).toHaveURL(new RegExp(`/w/${workspace}$`))
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(ben.editor.toolbar).toContainText('View only')
  await expect(ben.page.getByRole('button', { name: 'Add shape' })).toHaveCount(0)

  // Cleo opens the invite link: a member and an editor, at once.
  const cleo = await browserOf(cleoAccount)
  await cleo.page.goto(inviteLink)
  await expect(cleo.page).toHaveURL(new RegExp(`/w/${workspace}$`))
  await cleo.editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  await editor.fileMenu(['Share'])
  const members = editor.shareDialog.getByRole('list', { name: 'Members' }).getByRole('listitem')
  await expect(members).toHaveCount(2)
  await expect(members.filter({ hasText: 'Cleo' }).getByRole('combobox', { name: 'Role of Cleo' })).toHaveValue('editor')

  // Ada turns the view link off: Ben is shown out, and the link leads nowhere.
  const viewGroup = editor.shareDialog.getByRole('group', { name: 'View link' })
  const busy = await editor.recordAttribute(viewGroup, 'aria-busy')
  await viewGroup.getByRole('button', { name: 'Turn off view link' }).click()
  await expect(viewGroup.getByRole('textbox', { name: 'View link' })).toHaveCount(0)
  expect(await busy()).toEqual(['true', 'false'])
  await expect(ben.editor.errors.filter({ hasText: 'You are no member of this workspace any more.' })).toBeVisible()
  await ben.page.goto(viewLink)
  await expect(ben.editor.errors.filter({ hasText: 'This link does not work any more.' })).toBeVisible()
  await expect(new Home(ben.page).heading).toHaveText('Home')

  // A new invite link: the old one leads nowhere, Cleo stays a member.
  await editor.shareDialog.getByRole('button', { name: 'New invite link' }).click()
  await expect(editor.shareDialog.getByRole('textbox', { name: 'Invite link' })).not.toHaveValue(inviteLink)
  const dan = await browserOf(danAccount)
  await dan.page.goto(inviteLink)
  await expect(dan.editor.errors.filter({ hasText: 'This link does not work any more.' })).toBeVisible()
  await expect(members).toHaveCount(2)

  // The links that were turned off: the server refused them on purpose.
  expect(consoleErrors.filter((said) => !said.includes('404'))).toEqual([])
})

test('J137 Somebody signed out signs in first, then the link takes them in', async ({ page, browserOf, newAccount, server, editor }) => {
  test.skip(!server, 'Without a server there are no accounts: the app shares by a link (J19).')
  await editor.open()
  const workspace = new URL(page.url()).pathname.split('/')[2]!
  const inviteLink = await editor.makeLink('Invite', 'Viewer')
  await page.keyboard.press('Escape')

  const benAccount = await newAccount('Ben')
  const ben = await browserOf(benAccount)
  await ben.context.clearCookies()
  await ben.page.goto(inviteLink)
  await expect(ben.page).toHaveURL(/\/login\?next=/)
  await ben.page.getByLabel('E-mail', { exact: true }).fill(benAccount.email)
  await ben.page.getByLabel('Password', { exact: true }).fill(benAccount.password)
  await ben.page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(ben.page).toHaveURL(new RegExp(`/w/${workspace}$`))
  await expect(ben.editor.toolbar).toContainText('View only')
})
