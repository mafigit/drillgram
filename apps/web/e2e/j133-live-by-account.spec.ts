import { test, expect } from './fixtures.ts'

// J133 Work together by account: docs/journeys.md#j133-work-together-by-account
// With a server, working together is by account (#86): who opens a workspace they are a member
// of is in it with everybody else who has it open. No link, no name to type, no host.

test('J133 Members who open a workspace are in it together, as their accounts', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there are no accounts: the app shares by a link (J19).')
  await page.request.patch('/api/me', { data: { name: 'Ada' } })
  const benAccount = await newAccount('Ben')
  const cleoAccount = await newAccount('Cleo')
  await editor.open()
  await expect(editor.canvas).toBeVisible()
  const workspace = new URL(page.url()).pathname.split('/')[2]!

  // "Share" is the workspace's members: Ada gives Ben and Cleo a role, and there is no link.
  await editor.addMember(benAccount.email, 'Editor')
  await editor.addMember(cleoAccount.email, 'Viewer')
  const members = editor.shareDialog.getByRole('list', { name: 'Members' }).getByRole('listitem')
  await expect(members).toHaveCount(3)
  await expect(members.filter({ hasText: 'Ben' })).toContainText(benAccount.email)
  await expect(members.filter({ hasText: 'Ben' }).getByRole('combobox', { name: 'Role of Ben' })).toHaveValue('editor')
  await expect(members.filter({ hasText: 'Cleo' }).getByRole('combobox', { name: 'Role of Cleo' })).toHaveValue('viewer')
  await expect(editor.shareDialog.getByRole('textbox', { name: 'Share link' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Ben and Cleo open the workspace: nobody is asked a name, nobody starts anything.
  const ben = await browserOf(benAccount)
  const cleo = await browserOf(cleoAccount)
  await ben.page.goto(`/w/${workspace}`)
  await cleo.page.goto(`/w/${workspace}`)
  for (const someone of [ben, cleo]) {
    await expect(someone.editor.canvas).toBeVisible()
    await expect(someone.page.getByRole('textbox', { name: 'Your name' })).toHaveCount(0)
  }

  // Each sees the other two, by the names of their accounts.
  for (const [who, people] of [
    [editor, ['Ada (you)', 'Ben', 'Cleo']],
    [ben.editor, ['Ada', 'Ben (you)', 'Cleo']],
    [cleo.editor, ['Ada', 'Ben', 'Cleo (you)']],
  ] as const) {
    await expect(who.people).toHaveCount(3)
    for (const name of people) await expect(who.page.getByRole('list', { name: 'People here' }).getByRole('listitem', { name, exact: true })).toBeVisible()
  }
  // The page says once that the others see one's name and can see one's IP address.
  const notice = page.getByRole('status').filter({ hasText: 'IP address' })
  await expect(notice).toBeVisible()
  await notice.getByRole('button', { name: 'Got it' }).click()
  await expect(notice).toHaveCount(0)

  // Ada adds a card: Ben and Cleo see it. Ben renames it: Ada and Cleo see that.
  await editor.addElement('Software System', 'Online Shop')
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(cleo.editor.element('Online Shop')).toBeVisible()
  await ben.editor.rename('Online Shop', 'Web Shop')
  await expect(editor.element('Web Shop')).toBeVisible()
  await expect(cleo.editor.element('Web Shop')).toBeVisible()
  await expect(editor.errors).toHaveCount(0)
  await expect(ben.editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])

  // Ada closes her tab: there is no host, Ben and Cleo go on.
  await page.close()
  await expect(ben.editor.people).toHaveCount(2)
  await expect(cleo.editor.people).toHaveCount(2)
  await ben.editor.addElement('Person', 'Customer')
  await expect(cleo.editor.element('Customer')).toBeVisible()
  // Ben's browser wrote his change to the server's log itself, as his.
  const benId = ((await (await ben.page.request.get('/api/me')).json()) as { id: string }).id
  const log = (await (await ben.page.request.get(`/api/workspaces/${workspace}/log`)).json()) as { head: number; entries: { by: string; entry: unknown }[] }
  expect(log.entries.filter((kept) => JSON.stringify(kept.entry).includes('"Customer"')).map((kept) => kept.by)).toEqual([benId])

  // Cleo only looks: her editor has no tools to change, and the server refuses her writes.
  await expect(cleo.editor.toolbar).toContainText('View only')
  await expect(cleo.page.getByRole('button', { name: 'Add shape' })).toHaveCount(0)
  await expect(cleo.page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  const forged = await cleo.page.request.post(`/api/workspaces/${workspace}/log`, {
    data: { after: log.head, entries: [{ id: 'forged', type: 'change', at: '2026-01-01T00:00:00.000Z', event: { type: 'viewRenamed', view: 'overview', name: 'Hers' } }] },
  })
  expect(forged.status()).toBe(403)
  await expect(ben.editor.errors).toHaveCount(0)
})

test('J133 Who selects a card shows the others whose selection it is, in their colour', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there are no accounts: the app shares by a link (J19).')
  await page.request.patch('/api/me', { data: { name: 'Ada' } })
  const benAccount = await newAccount('Ben')
  const cleoAccount = await newAccount('Cleo')
  await editor.open()
  await expect(editor.canvas).toBeVisible()
  const workspace = new URL(page.url()).pathname.split('/')[2]!
  await editor.addMember(benAccount.email, 'Editor')
  await editor.addMember(cleoAccount.email, 'Viewer')
  await page.keyboard.press('Escape')
  await editor.addElement('Software System', 'Web Shop')
  await editor.addElement('Software System', 'Billing')
  await page.keyboard.press('Escape')

  const ben = await browserOf(benAccount)
  const cleo = await browserOf(cleoAccount)
  await editor.waitUntilSaved()
  const head = async () => ((await (await page.request.get(`/api/workspaces/${workspace}/log`)).json()) as { head: number }).head
  const before = await head()
  await ben.page.goto(`/w/${workspace}`)
  await cleo.page.goto(`/w/${workspace}`)
  await expect(editor.people).toHaveCount(3)
  await expect(ben.editor.element('Billing')).toBeVisible()
  await expect(cleo.editor.element('Billing')).toBeVisible()

  /** Whether a mark lies over a card: its middle inside the mark. */
  const over = async (mark: ReturnType<typeof editor.selectionOf>, card: string, on = editor) => {
    const [box, at] = [await mark.boundingBox(), await on.element(card).boundingBox()]
    if (!box || !at) return false
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2]
    return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
  }

  // Ben selects "Web Shop": Ada and Cleo see it marked as his, with his name, in his colour.
  await ben.editor.element('Web Shop').click()
  const bens = editor.selectionOf('Ben')
  await expect(bens).toHaveAccessibleName('Selected by Ben: Web Shop', { timeout: 15_000 })
  await expect(bens).toContainText('Ben')
  await expect.poll(() => over(bens, 'Web Shop')).toBe(true)
  await expect(cleo.editor.selectionOf('Ben')).toHaveAccessibleName('Selected by Ben: Web Shop', { timeout: 15_000 })
  const colour = (locator: ReturnType<typeof editor.selectionOf>) => locator.evaluate((element) => getComputedStyle(element).getPropertyValue('--colour').trim())
  const benDot = page.getByRole('list', { name: 'People here' }).getByRole('listitem', { name: 'Ben', exact: true })
  expect(await colour(bens)).toBe(await colour(benDot))
  // Nobody sees their own selection twice.
  await expect(ben.editor.selectionOf('Ben')).toHaveCount(0)

  // It moves with his selection, and goes when he selects nothing.
  await ben.editor.element('Billing').click()
  await expect(bens).toHaveAccessibleName('Selected by Ben: Billing')
  await expect.poll(() => over(bens, 'Billing')).toBe(true)
  await ben.page.keyboard.press('Escape')
  await expect(bens).toHaveCount(0)

  // Selecting is not changing: a viewer's selection is shown too.
  await cleo.editor.element('Web Shop').click()
  await expect(editor.selectionOf('Cleo')).toHaveAccessibleName('Selected by Cleo: Web Shop', { timeout: 15_000 })
  await expect(ben.editor.selectionOf('Cleo')).toHaveAccessibleName('Selected by Cleo: Web Shop', { timeout: 15_000 })

  // Ben selects again and leaves: his mark goes with him.
  await ben.editor.element('Billing').click()
  await expect(bens).toHaveAccessibleName('Selected by Ben: Billing')
  await ben.page.close()
  await expect(bens).toHaveCount(0)
  await expect(editor.selectionOf('Cleo')).toHaveCount(1)
  // A selection is nobody's change: the log has nothing new.
  expect(await head()).toBe(before)
  expect(consoleErrors).toEqual([])
})
