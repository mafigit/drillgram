import { test, expect } from './fixtures.ts'

// J99 A landscape gathered from the workspaces of its teams: docs/journeys.md#j99-a-landscape-gathered-from-the-workspaces-of-its-teams
test('J99 A landscape gathered from the workspaces of its teams, and updated from them', async ({ editor, page, consoleErrors }) => {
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
  await editor.addElement('Person', 'Customer', { description: 'A rider' })
  await editor.addElement('Software System', 'Ride Platform')
  await editor.addElement('Software System', 'Fleet Registry', { external: true })
  await editor.connect('Customer', 'Ride Platform', 'Uses')
  await editor.connect('Ride Platform', 'Fleet Registry', 'Gets bikes from')
  await editor.newWorkspace('Core team')
  await editor.addElement('Software System', 'Fleet Registry', { description: 'Keeps the bikes' })
  await editor.addElement('Person', 'Back-office staff')
  await editor.connect('Back-office staff', 'Fleet Registry', 'Investigates problems in')

  // The landscape gathers them: the same system of two teams is one box.
  await editor.newWorkspace('Bike Share landscape')
  await editor.openGather()
  await expect(editor.gatherDialog.getByRole('checkbox')).toHaveCount(3)
  await expect(editor.gatherDialog.getByRole('checkbox', { name: 'Bike Share landscape' })).toHaveCount(0)
  for (const name of ['Payments team', 'Core team']) await editor.gatherDialog.getByRole('checkbox', { name }).check()
  // It reads the workspaces, then brings them in: the button says so at once.
  const gather = editor.gatherDialog.getByRole('button', { name: 'Gather', exact: true })
  const busy = await editor.recordAttribute(gather, 'aria-busy')
  await gather.click()
  await expect(editor.gatherDialog).toHaveCount(0)
  await expect.poll(busy).toContain('true')
  for (const name of ['Customer', 'Ride Platform', 'Fleet Registry', 'Back-office staff']) await expect(editor.element(name)).toBeVisible()
  await expect(editor.cards).toHaveCount(4)
  await expect(editor.element('Customer')).toContainText('from Payments team')
  await expect(editor.element('Fleet Registry')).toContainText('from Payments team and Core team')
  await expect(editor.element('Fleet Registry')).toContainText('Keeps the bikes')
  // The gathered lines are drawn. Far out a line's label waits, on a touch screen too, and a
  // horizontal line without it has no height to be seen by (#72): each line is pressed where it is
  // on top, and then says what it is.
  for (const label of ['Uses', 'Investigates problems in']) {
    await editor.chooseLine(label)
    await expect(editor.relationship(label).getByText(label)).toBeVisible()
  }
  await expect(editor.key).toContainText('From another workspace')

  // Its name and description are the team's: the form says where to change them.
  await editor.openEditForm('Customer')
  const form = page.getByRole('form', { name: 'Edit person' })
  await expect(form.getByRole('textbox', { name: 'Title' })).toHaveAttribute('readonly', '')
  await expect(form).toContainText('From Payments team: change its name and description there')
  await page.keyboard.press('Escape')

  // The team renames a system and adds one; the landscape takes it in on an update.
  await editor.openWorkspace('Payments team')
  await editor.rename('Ride Platform', 'Bike Rentals')
  await editor.addElement('Software System', 'Docking Station')
  await editor.openWorkspace('Bike Share landscape')
  await editor.openGather()
  await expect(editor.gatherDialog.getByRole('list', { name: 'Sources' })).toContainText('Payments team')
  await editor.gatherDialog.getByRole('button', { name: 'Update from sources' }).click()
  await expect(editor.gatherDialog).toHaveCount(0)
  await expect(editor.element('Bike Rentals')).toBeVisible()
  await expect(editor.element('Docking Station')).toContainText('from Payments team')
  await expect(editor.element('Ride Platform')).toHaveCount(0)

  // One step of the history, undone at once.
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Gathered from "Payments team" and "Core team": 4 added' })).toHaveCount(1)
  await expect(editor.changes.filter({ hasText: 'Updated from 2 workspaces: 1 added, 1 changed' })).toHaveCount(1)
  await editor.openHistory()
  await editor.undo()
  await expect(editor.element('Ride Platform')).toBeVisible()
  await expect(editor.element('Docking Station')).toHaveCount(0)
  await editor.redo()
  await page.reload()
  await expect(editor.element('Bike Rentals')).toBeVisible()
  await expect(editor.element('Docking Station')).toContainText('from Payments team')
  expect(consoleErrors).toEqual([])
})

test('J99 A workspace that cannot be read is said on a card, which stays beside what the others gave', async ({ editor, page, consoleErrors, server }) => {
  test.skip(!server, 'It is deleted through the API')
  await editor.open()
  await editor.newWorkspace('Payments team')
  await editor.addElement('Person', 'Customer')
  await editor.newWorkspace('Core team')
  await editor.waitUntilSaved()
  const gone = new URL(page.url()).pathname.split('/')[2]!
  await editor.newWorkspace('Bike Share landscape')
  await editor.openGather()
  for (const name of ['Payments team', 'Core team']) await editor.gatherDialog.getByRole('checkbox', { name }).check()
  expect((await page.request.delete(`/api/workspaces/${gone}`)).ok()).toBe(true)
  await editor.gatherDialog.getByRole('button', { name: 'Gather', exact: true }).click()
  await expect(editor.element('Customer')).toContainText('from Payments team')
  await editor.waitUntilSaved()
  await expect(editor.errors).toContainText(['Core team could not be read: it is gone, or no longer shared with you. What came from it stays as it was.'])
  await expect(editor.cards).toHaveCount(1)
  expect(consoleErrors.filter((text) => !text.startsWith('Failed to load resource'))).toEqual([])
})

test('J99 Where a card came from stays whole under its name, however long its text is', async ({ editor, consoleErrors }) => {
  await editor.open()
  await editor.newWorkspace('Payments team')
  await editor.addElement('Software System', 'Ride Platform')
  await editor.addElement('Software System', 'Fleet Registry', { description: 'Keeps the bikes. '.repeat(40) })
  await editor.newWorkspace('Bike Share landscape')
  await editor.openGather()
  await editor.gatherDialog.getByRole('checkbox', { name: 'Payments team' }).check()
  await editor.gatherDialog.getByRole('button', { name: 'Gather', exact: true }).click()
  const heightOn = async (name: string) => (await editor.element(name).getByTestId('card-source').boundingBox())!.height
  await expect(editor.element('Fleet Registry').getByTestId('card-source')).toHaveText('from Payments team')
  // The card is too small for its text: that gives way, not the line.
  expect(await editor.element('Fleet Registry').locator('.card-text').evaluate((said) => said.scrollHeight > said.clientHeight)).toBe(true)
  expect(await heightOn('Fleet Registry')).toBeCloseTo(await heightOn('Ride Platform'), 0)
  expect(consoleErrors).toEqual([])
})
