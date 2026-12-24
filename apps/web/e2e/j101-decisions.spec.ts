import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'
import { VIEWERS } from './support/viewer.ts'

// J101 Record an architecture decision next to the boxes it is about:
// docs/journeys.md#j101-record-an-architecture-decision-next-to-the-boxes-it-is-about

/** "Online Shop" with the containers "API" and "Database", "API" reading from "Database" (SQL). Ends inside "Online Shop". */
async function shop(editor: DiagramEditor) {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.drillDown('Online Shop')
  await editor.addElement('Container', 'API')
  await editor.addElement('Container', 'Database')
  await editor.connect('API', 'Database', 'Reads from', 'SQL')
}

/** Select "API" and "Database", open "Decisions" and add ADR-001 "Use PostgreSQL for orders" with its three sections. Ends with it open. */
async function firstDecision(editor: DiagramEditor) {
  await editor.element('API').click()
  await editor.selectAlso('Database')
  await editor.openDecisions()
  await editor.newDecision('Use PostgreSQL for orders', {
    context: 'Orders need transactions.',
    decision: 'We use **PostgreSQL**.',
    consequences: 'We run a database server.',
  })
}

/** ADR-001 accepted, then superseded by ADR-002 "Use a managed database", which is about "Database". Ends with the list of all decisions. */
async function superseded(editor: DiagramEditor) {
  await firstDecision(editor)
  const panel = editor.decisionsPanel
  await editor.decision.getByRole('combobox', { name: 'Status' }).selectOption('accepted')
  await panel.getByRole('button', { name: 'All decisions' }).click()
  await editor.clickCanvas()
  await editor.newDecision('Use a managed database')
  await editor.decision.getByRole('combobox', { name: 'Link a box' }).selectOption({ label: 'Database' })
  await editor.openDecision('ADR-001')
  await editor.decision.getByRole('combobox', { name: 'Status' }).selectOption('superseded')
  await editor.decision.getByRole('combobox', { name: 'Superseded by' }).selectOption({ label: 'ADR-002: Use a managed database' })
  await panel.getByRole('button', { name: 'All decisions' }).click()
  await expect(editor.decisions).toHaveText([/ADR-001.*Superseded by ADR-002/, /ADR-002.*Use a managed database/])
}

test('J101 A new decision is about the cards that are selected, proposed, dated today, and its boxes show it', async ({ editor, consoleErrors }) => {
  await shop(editor)
  const panel = editor.decisionsPanel

  // A new decision is about the cards that are selected, proposed, dated today.
  await editor.element('API').click()
  await editor.selectAlso('Database')
  await editor.openDecisions()
  await expect(panel).toContainText('No decisions yet')
  await panel.getByRole('button', { name: 'New decision' }).click()
  await expect(panel.getByRole('form', { name: 'Decision' })).toContainText('About: API, Database')
  await panel.getByRole('button', { name: 'Cancel' }).click()
  await editor.newDecision('Use PostgreSQL for orders', {
    context: 'Orders need transactions.',
    decision: 'We use **PostgreSQL**.',
    consequences: 'We run a database server.',
  })
  const first = editor.decision
  await expect(first.getByRole('combobox', { name: 'Status' })).toHaveValue('proposed')
  await expect(first).toContainText('2026-01-01')
  for (const section of ['Context', 'Decision', 'Consequences']) await expect(first.getByRole('heading', { name: section, exact: true })).toBeVisible()
  // Markdown, as on a card.
  await expect(first.locator('strong')).toHaveText('PostgreSQL')
  await expect(first.getByRole('list', { name: 'About' }).getByRole('listitem')).toHaveText([/^API/, /^Database/])

  // Each box shows it on its card, and the key says what the badge is.
  await expect(editor.decisionBadge('API')).toHaveText('1 decision')
  await expect(editor.decisionBadge('Database')).toHaveText('1 decision')
  await expect(editor.key).toContainText('Decisions about the box')
  expect(consoleErrors).toEqual([])
})

test('J101 A decision is accepted, then superseded by a second one, listed with its status', async ({ editor, consoleErrors }) => {
  await shop(editor)
  await firstDecision(editor)
  const panel = editor.decisionsPanel
  const first = editor.decision

  // Accepted; then superseded by a second one.
  await first.getByRole('combobox', { name: 'Status' }).selectOption('accepted')
  await panel.getByRole('button', { name: 'All decisions' }).click()
  await editor.clickCanvas()
  await editor.newDecision('Use a managed database')
  await expect(editor.decision.getByRole('list', { name: 'About' })).toHaveCount(0)
  await editor.decision.getByRole('combobox', { name: 'Link a box' }).selectOption({ label: 'Database' })
  await expect(editor.decision.getByRole('list', { name: 'About' }).getByRole('listitem')).toHaveText([/^Database/])
  await expect(editor.decisionBadge('Database')).toHaveText('2 decisions')
  await expect(editor.decisionBadge('API')).toHaveText('1 decision')
  // The badge, the marker of hints (J87, "API" has no technology) and "Open" share the top left
  // of a card, selected with its buttons too: none lies over another, each takes a press. C4's
  // hints are said on a view drawn in C4 (J128).
  await editor.setNotation('C4 diagram')
  await editor.element('API').click()
  const marks = {
    badge: editor.decisionBadge('API'),
    hint: editor.element('API').getByRole('button', { name: /^(Hint|\d+ hints): / }),
    open: editor.element('API').getByRole('button', { name: 'Open' }),
    edit: editor.element('API').getByRole('button', { name: 'Edit' }),
  }
  for (const [name, mark] of Object.entries(marks)) {
    const others = Object.fromEntries(Object.entries(marks).filter(([other]) => other !== name))
    expect(await editor.outOfSight([mark], others), name).toEqual([])
    expect(await editor.reachable(mark), name).toBe(true)
  }

  await editor.openDecision('ADR-001')
  await editor.decision.getByRole('combobox', { name: 'Status' }).selectOption('superseded')
  await editor.decision.getByRole('combobox', { name: 'Superseded by' }).selectOption({ label: 'ADR-002: Use a managed database' })
  await editor.decision.getByRole('button', { name: 'Superseded by ADR-002' }).click()
  await expect(editor.decision.getByRole('heading', { name: 'ADR-002: Use a managed database' })).toBeVisible()
  await expect(editor.decision.getByRole('button', { name: 'Supersedes ADR-001' })).toBeVisible()

  // The list, with number, title and status.
  await panel.getByRole('button', { name: 'All decisions' }).click()
  await expect(editor.decisions).toHaveText([/ADR-001.*Use PostgreSQL for orders.*Superseded by ADR-002/, /ADR-002.*Use a managed database.*Proposed/])
  expect(consoleErrors).toEqual([])
})

test('J101 A badge opens the decisions of its box, filtered by status, and a box of a decision opens where it stands', async ({ editor, consoleErrors }) => {
  await shop(editor)
  await superseded(editor)
  const panel = editor.decisionsPanel
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).toHaveCount(0)

  // The badge opens the decisions of its box alone; filtered by status.
  await editor.decisionBadge('Database').click()
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('About Database')
  await expect(editor.decisions).toHaveCount(2)
  await panel.getByRole('combobox', { name: 'Filter by status' }).selectOption('superseded')
  await expect(editor.decisions).toHaveText([/ADR-001/])
  await panel.getByRole('combobox', { name: 'Filter by status' }).selectOption('')
  await editor.decisionBadge('API').click()
  await expect(panel).toContainText('About API')
  await expect(editor.decisions).toHaveText([/ADR-001/])
  await panel.getByRole('button', { name: 'All boxes' }).click()
  await expect(editor.decisions).toHaveCount(2)

  // From a decision, its box opens where it stands, selected.
  await editor.backTo('Overview')
  await editor.openDecision('ADR-001')
  await editor.decision.getByRole('list', { name: 'About' }).getByRole('button', { name: 'API', exact: true }).click()
  await expect(editor.title).toHaveText('Online Shop')
  await editor.expectSelected(editor.element('API'))
  expect(consoleErrors).toEqual([])
})

test('J101 A decision is edited, undone and redone as any change, a deleted number is never given again, and all is kept', async ({ page, editor, consoleErrors }) => {
  await shop(editor)
  await superseded(editor)
  const panel = editor.decisionsPanel

  // Edited; the history says it; undo and redo.
  await editor.openDecision('ADR-002')
  await editor.decision.getByRole('button', { name: 'Edit' }).click()
  await panel.getByRole('form', { name: 'Decision' }).getByRole('textbox', { name: 'Title' }).fill('Use a managed PostgreSQL')
  await panel.getByRole('form', { name: 'Decision' }).getByRole('button', { name: 'Save' }).click()
  await expect(editor.decision.getByRole('heading', { name: 'ADR-002: Use a managed PostgreSQL' })).toBeVisible()
  await editor.openHistory()
  await expect(editor.changes.filter({ hasText: 'Added the decision ADR-001 "Use PostgreSQL for orders"' })).toHaveCount(1)
  await expect(editor.changes.filter({ hasText: 'Linked ADR-002 to "Database"' })).toHaveCount(1)
  await expect(editor.changes.filter({ hasText: 'Marked ADR-001 superseded by ADR-002' })).toHaveCount(1)
  await expect(editor.changes.last()).toContainText('Changed ADR-002')
  await editor.openHistory()
  await editor.undo()
  await editor.openDecisions()
  await expect(editor.decisions).toHaveText([/ADR-001/, /ADR-002.*Use a managed database/])
  await editor.redo()
  await expect(editor.decisions).toHaveText([/ADR-001/, /ADR-002.*Use a managed PostgreSQL/])

  // A decision deleted is gone from the list and the badges.
  await editor.clickCanvas()
  await editor.element('API').click()
  await editor.newDecision('Try a cache')
  await expect(editor.decisionBadge('API')).toHaveText('2 decisions')
  await editor.decision.getByRole('button', { name: 'Delete' }).click()
  await expect(editor.decisions).toHaveCount(2)
  await expect(editor.decisionBadge('API')).toHaveText('1 decision')
  // Its number is never given again, as Nygard numbers ADRs: the next one is ADR-004.
  await editor.newDecision('Try a queue')
  await expect(editor.decision.getByRole('heading', { name: 'ADR-004: Try a queue' })).toBeVisible()
  await editor.decision.getByRole('button', { name: 'Delete' }).click()
  await expect(editor.decisions).toHaveCount(2)

  // All is there after a reload, even with changes still on their way: they go again after it,
  // and the server takes what it holds already and the rest without a word (J60).
  await page.reload()
  await expect(editor.decisionBadge('Database')).toHaveText('2 decisions')
  await editor.openDecisions()
  await expect(editor.decisions).toHaveText([/ADR-001.*Superseded by ADR-002/, /ADR-002.*Use a managed PostgreSQL/])
  expect(consoleErrors).toEqual([])
})

test('J101 The decisions export as one Markdown document, and locked they show and open but nothing changes', async ({ page, editor, consoleErrors }, testInfo) => {
  await shop(editor)
  await superseded(editor)
  const panel = editor.decisionsPanel

  // One Markdown document with every decision.
  const saving = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'Export as Markdown' }).click()
  const download = await saving
  expect(download.suggestedFilename()).toBe('decisions.md')
  const file = testInfo.outputPath('decisions.md')
  await download.saveAs(file)
  const text = await readFile(file, 'utf8')
  expect(text).toContain('## ADR-001: Use PostgreSQL for orders')
  expect(text).toContain('- Status: Superseded by ADR-002')
  expect(text).toContain('- Date: 2026-01-01')
  expect(text).toContain('- About: API (Container), Database (Container)')
  expect(text).toContain('### Context\n\nOrders need transactions.')
  expect(text).toContain('## ADR-002: Use a managed database')

  // Locked: everything shows and opens, nothing changes.
  await editor.toggleLock()
  await expect(panel.getByRole('button', { name: 'New decision' })).toHaveCount(0)
  await editor.openDecision('ADR-001')
  await expect(editor.decision).toContainText('Superseded by ADR-002')
  for (const name of ['Edit', 'Delete']) await expect(editor.decision.getByRole('button', { name })).toHaveCount(0)
  for (const name of ['Status', 'Link a box']) await expect(editor.decision.getByRole('combobox', { name })).toHaveCount(0)
  await expect(editor.decision.getByRole('button', { name: /^Unlink/ })).toHaveCount(0)
  await editor.decisionBadge('API').click()
  await expect(editor.decisions).toHaveText([/ADR-001/])
  expect(consoleErrors).toEqual([])
})

for (const { canvas, url: viewerURL, parts } of VIEWERS) {
  test(`J101 The viewer shows the decisions and their badges, read-only, on ${canvas}`, async ({ page, editor, consoleErrors }, testInfo) => {
    await shop(editor)
    await editor.element('Database').click()
    await editor.openDecisions()
    await editor.newDecision('Use PostgreSQL for orders', { decision: 'We use PostgreSQL.' })

    const download = await editor.exportAs('Viewer')
    const file = testInfo.outputPath('online-shop.json')
    await download.saveAs(file)
    const text = await readFile(file, 'utf8')
    await page.route(`${viewerURL}/diagrams/online-shop.json`, (route) => route.fulfill({ contentType: 'application/json', body: text }))
    const viewer = new DiagramEditor(page, parts)
    await page.goto(`${viewerURL}/viewer.html?src=diagrams/online-shop.json`)
    await expect(viewer.element('Database')).toBeVisible()

    await expect(viewer.decisionBadge('Database')).toHaveText('1 decision')
    await viewer.decisionBadge('Database').click()
    await expect(viewer.decisions).toHaveText([/ADR-001.*Use PostgreSQL for orders.*Proposed/])
    await expect(viewer.decisionsPanel.getByRole('button', { name: 'New decision' })).toHaveCount(0)
    await viewer.openDecision('ADR-001')
    await expect(viewer.decision).toContainText('We use PostgreSQL.')
    for (const name of ['Edit', 'Delete']) await expect(viewer.decision.getByRole('button', { name })).toHaveCount(0)
    await expect(viewer.decision.getByRole('combobox')).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  })
}

test('J101 A decision is recorded from its card, and "Decisions" stands beside History and Comments', async ({ page, editor, consoleErrors }) => {
  await shop(editor)
  const panel = editor.decisionsPanel
  const form = panel.getByRole('form', { name: 'Decision' })
  // From the card's "More actions": the form opens, about that box.
  await editor.cardAction('API', 'Record decision')
  await expect(form).toContainText('About: API')
  await form.getByRole('textbox', { name: 'Title' }).fill('Use REST')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(editor.decision.getByRole('heading', { name: 'ADR-001: Use REST' })).toBeVisible()
  await expect(editor.decisionBadge('API')).toHaveText('1 decision')
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).toHaveCount(0)

  // In the header, with History and Comments (narrow, in "More"): all decisions; again, it closes them.
  await editor.toggleDecisions()
  await expect(editor.decisions).toHaveText([/ADR-001.*Use REST/])
  const header = page.getByRole('button', { name: 'Decisions', exact: true })
  if (await header.isVisible()) await expect(header).toHaveAttribute('aria-pressed', 'true')
  await editor.toggleDecisions()
  await expect(panel).toHaveCount(0)

  // Zoomed far out, from the bar over the selected card.
  await editor.backTo('Overview')
  await editor.delete('Online Shop')
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await editor.element('Web Shop').click()
  // Its "More actions" holds it, as the card's own does.
  await editor.selectedCardButton('More actions').click()
  await page.getByRole('menuitem', { name: 'Record decision', exact: true }).click()
  await expect(form).toContainText('About: Web Shop')
  expect(consoleErrors).toEqual([])
})
