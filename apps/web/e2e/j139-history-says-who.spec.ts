import { test, expect } from './fixtures.ts'

// J139 The history says who: docs/journeys.md#j139-the-history-says-who
// With a server, each change in the history names the account that made it (#87), as the
// server has it: a browser cannot make itself somebody else.

test('J139 The history names the member who made each change', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there are no accounts: the history names nobody.')
  await page.request.patch('/api/me', { data: { name: 'Ada' } })
  const benAccount = await newAccount('Ben')
  await editor.open()
  await expect(editor.canvas).toBeVisible()
  const workspace = new URL(page.url()).pathname.split('/')[2]!
  await editor.addMember(benAccount.email, 'Editor')
  await page.keyboard.press('Escape')

  // Ada's change names her at once, before the server has it.
  await editor.addElement('Software System', 'Online Shop')
  await editor.openHistory()
  await expect(editor.changes).toHaveText([/^Added software system "Online Shop"\s*by Ada(?![A-Za-z])/])

  // Ben opens the workspace and adds a card: both histories name each of them.
  const ben = await browserOf(benAccount)
  await ben.page.goto(`/w/${workspace}`)
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await ben.editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  const expected = [/^Added software system "Online Shop"\s*by Ada(?![A-Za-z])/, /^Added person "Customer"\s*by Ben(?![A-Za-z])/]
  await expect(editor.changes).toHaveText(expected)
  await ben.editor.openHistory()
  await expect(ben.editor.changes).toHaveText(expected)

  // A screen reader hears who; the eye sees the name under the change.
  await expect(editor.changes.last().getByText('by Ben', { exact: true })).toBeVisible()

  // After a reload the names come from the server's log.
  await page.reload()
  await expect(editor.element('Customer')).toBeVisible()
  await editor.openHistory()
  await expect(editor.changes).toHaveText(expected)
  await expect(editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
