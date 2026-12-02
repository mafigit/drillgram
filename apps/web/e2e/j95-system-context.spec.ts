import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'

// J95 A System Context diagram of one software system:
// docs/journeys.md#j95-a-system-context-diagram-of-one-software-system
test('J95 A System Context view shows one system and what is directly connected to it, and stays in sync', async ({ editor, consoleErrors, browserName }) => {
  test.slow(browserName === 'webkit', 'A model built by hand, its context view opened and changed: more than 30 seconds in WebKit on a CI runner.')
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Internet Banking')
  await editor.addElement('Software System', 'Core Banking')
  await editor.addElement('Software System', 'Email Service')
  await editor.addElement('Software System', 'ATM')
  await editor.addElement('Software System', 'Fraud Check')
  await editor.connect('Customer', 'Internet Banking', 'Views balances using')
  await editor.connect('Internet Banking', 'Core Banking', 'Gets accounts from')
  await editor.connect('ATM', 'Core Banking', 'Makes transactions using')

  // A part of the system is connected to the email service.
  await editor.drillDown('Internet Banking')
  await editor.addElement('Container', 'API')
  await editor.addExisting('Email Service')
  await editor.connect('API', 'Email Service', 'Sends email using')
  await editor.backTo('Overview')

  await editor.contextView('Internet Banking')
  // Its tab is called after the box; the title says the type, as the book does (J93).
  const context = 'Internet Banking: System Context'
  const titled = 'System Context View: Internet Banking'
  const check = async () => {
    await expect(editor.heading).toHaveText(titled)
    await expect(editor.title).toHaveText('Internet Banking')
    await expect(editor.views.filter({ hasText: context })).toHaveAttribute('aria-selected', 'true')
    for (const name of ['Internet Banking', 'Customer', 'Core Banking', 'Email Service']) await expect(editor.element(name)).toBeVisible()
    await expect(editor.element('ATM')).toHaveCount(0)
    await expect(editor.element('Fraud Check')).toHaveCount(0)
    await expect(editor.element('API')).toHaveCount(0)
    await expect(editor.relationships).toHaveCount(3)
    await expect(editor.relationship('Sends email using')).toBeVisible()
    await expect(editor.relationships.filter({ hasText: 'Sends email using' })).toHaveAccessibleName('Internet Banking to Email Service: Sends email using')
  }
  await check()

  // A new connection elsewhere brings its neighbour; deleted, the card goes again.
  await editor.backTo('Overview')
  await editor.connect('Internet Banking', 'Fraud Check', 'Checks payments with')
  await editor.views.filter({ hasText: context }).click()
  await expect(editor.element('Fraud Check')).toBeVisible()
  await editor.backTo('Overview')
  await editor.deleteRelationship('Checks payments with')
  await editor.views.filter({ hasText: context }).click()
  await expect(editor.element('Fraud Check')).toHaveCount(0)

  // One context view per box: a second press opens it.
  await editor.backTo('Overview')
  await expect(editor.views).toHaveCount(2)
  await editor.contextView('Internet Banking')
  await expect(editor.views).toHaveCount(2)
  await check()

  // A neighbour is left off it, not shown for brevity (J94): Delete offers it, the view never
  // brings it back, and its note shows it again.
  await editor.delete('Core Banking')
  await editor.page.getByRole('dialog', { name: 'Leave "Core Banking" off this view?' }).getByRole('button', { name: 'Leave off' }).click()
  await expect(editor.element('Core Banking')).toHaveCount(0)
  await expect(editor.brevityNote).toHaveText(/Not shown for brevity:\s*Core Banking/)
  await editor.backTo('Overview')
  await expect(editor.element('Core Banking')).toBeVisible()
  await editor.views.filter({ hasText: context }).click()
  await expect(editor.element('Core Banking')).toHaveCount(0)
  await editor.brevityNote.getByRole('button', { name: 'Show Core Banking again' }).click()
  await expect(editor.element('Core Banking')).toBeVisible()
  await expect(editor.brevityNote).toHaveCount(0)

  // Its name says what it is and is not changed.
  await editor.views.filter({ hasText: context }).dblclick()
  await expect(editor.page.getByRole('textbox', { name: 'View title' })).toHaveCount(0)

  const svg = await readFile(await (await editor.exportAs('SVG')).path(), 'utf8')
  expect(svg).toContain(`<title>${titled}</title>`)
  expect(svg).toContain('Email Service')
  expect(svg).not.toContain('ATM')
  const mermaid = await readFile(await (await editor.exportAs('Mermaid')).path(), 'utf8')
  expect(mermaid).toMatch(/^C4Context\n/)
  expect(mermaid).toContain(`title ${titled}`)
  expect(mermaid).toContain('Rel(InternetBanking, EmailService, "Sends email using")')
  expect(mermaid).not.toContain('ATM')
  const d2 = await readFile(await (await editor.exportAs('D2')).path(), 'utf8')
  expect(d2).toContain(`"${titled}"`)
  expect(d2).not.toContain('ATM')

  await editor.page.reload()
  await check()
  expect(consoleErrors).toEqual([])
})
