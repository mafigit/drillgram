import { test, expect } from './fixtures.ts'

// J99 A landscape gathered from the workspaces of its teams: docs/journeys.md#j99-a-landscape-gathered-from-the-workspaces-of-its-teams
test('J99 A landscape gathered from the workspaces of its teams, and updated from them', async ({ editor, page, consoleErrors, browserName }) => {
  test.slow(browserName === 'webkit', 'Three workspaces built by hand and gathered twice: near 30 seconds in WebKit on a CI runner.')
  await editor.open()
  // With no other workspace yet, Gather says what it needs and offers to make one.
  await editor.openGather()
  await expect(editor.gatherDialog).toContainText('There is no other workspace to gather from yet')
  await editor.gatherDialog.getByRole('button', { name: 'New workspace' }).click()
  await expect(editor.gatherDialog).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'New workspace' })).toBeVisible()
  await page.keyboard.press('Escape')

  // Each team keeps its own workspace.
  await editor.newWorkspace('Payments team')
  await editor.addElement('Person', 'Customer', { description: 'A customer of the bank' })
  await editor.addElement('Software System', 'Internet Banking')
  await editor.addElement('Software System', 'Core Banking System', { external: true })
  await editor.connect('Customer', 'Internet Banking', 'Uses')
  await editor.connect('Internet Banking', 'Core Banking System', 'Gets accounts from')
  await editor.newWorkspace('Core team')
  await editor.addElement('Software System', 'Core Banking System', { description: 'Keeps the accounts' })
  await editor.addElement('Person', 'Back-office staff')
  await editor.connect('Back-office staff', 'Core Banking System', 'Investigates problems in')

  // The landscape gathers them: the same system of two teams is one box.
  await editor.newWorkspace('Bank landscape')
  await editor.openGather()
  await expect(editor.gatherDialog.getByRole('checkbox')).toHaveCount(3)
  await expect(editor.gatherDialog.getByRole('checkbox', { name: 'Bank landscape' })).toHaveCount(0)
  for (const name of ['Payments team', 'Core team']) await editor.gatherDialog.getByRole('checkbox', { name }).check()
  // It reads the workspaces, then brings them in: the button says so at once.
  const gather = editor.gatherDialog.getByRole('button', { name: 'Gather', exact: true })
  const busy = await editor.recordAttribute(gather, 'aria-busy')
  await gather.click()
  await expect(editor.gatherDialog).toHaveCount(0)
  await expect.poll(busy).toContain('true')
  for (const name of ['Customer', 'Internet Banking', 'Core Banking System', 'Back-office staff']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.cards).toHaveCount(4)
  await expect(editor.element('Customer')).toContainText('from Payments team')
  await expect(editor.element('Core Banking System')).toContainText('from Payments team and Core team')
  await expect(editor.element('Core Banking System')).toContainText('Keeps the accounts')
  await expect(editor.relationship('Uses')).toBeVisible()
  await expect(editor.relationship('Investigates problems in')).toBeVisible()
  await expect(editor.key).toContainText('From another workspace')

  // Its name and description are the team's: the form says where to change them.
  await editor.openEditForm('Customer')
  const form = page.getByRole('form', { name: 'Edit person' })
  await expect(form.getByRole('textbox', { name: 'Title' })).toHaveAttribute('readonly', '')
  await expect(form).toContainText('From Payments team: change its name and description there')
  await page.keyboard.press('Escape')

  // The team renames a system and adds one; the landscape takes it in on an update.
  await editor.openWorkspace('Payments team')
  await editor.rename('Internet Banking', 'Online Banking')
  await editor.addElement('Software System', 'ATM')
  await editor.openWorkspace('Bank landscape')
  await editor.openGather()
  await expect(editor.gatherDialog.getByRole('list', { name: 'Sources' })).toContainText('Payments team')
  await editor.gatherDialog.getByRole('button', { name: 'Update from sources' }).click()
  await expect(editor.gatherDialog).toHaveCount(0)
  await expect(editor.element('Online Banking')).toBeVisible()
  await expect(editor.element('ATM')).toContainText('from Payments team')
  await expect(editor.element('Internet Banking')).toHaveCount(0)

  // One step of the history, undone at once.
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Gathered from "Payments team" and "Core team": 4 added' })).toHaveCount(1)
  await expect(editor.changes.filter({ hasText: 'Updated from 2 workspaces: 1 added, 1 changed' })).toHaveCount(1)
  await editor.openHistory()
  await editor.undo()
  await expect(editor.element('Internet Banking')).toBeVisible()
  await expect(editor.element('ATM')).toHaveCount(0)
  await editor.redo()
  await page.reload()
  await expect(editor.element('Online Banking')).toBeVisible()
  await expect(editor.element('ATM')).toContainText('from Payments team')
  expect(consoleErrors).toEqual([])
})
