import { test, expect } from './fixtures.ts'

// What the app kept in a browser before it had a server: one card, "Online Shop", and the
// change that made it.
const KEPT = {
  'workspace.v1':
    '{"model":{"objects":[{"id":"OnlineShop","kind":"softwareSystem","name":"Online Shop"}],"connections":[]},"views":[{"id":"landscape","positions":{"OnlineShop":{"x":40,"y":40}},"connections":[]}]}',
  'history.v1':
    '{"base":{"model":{"objects":[],"connections":[]},"views":[{"id":"landscape","positions":{},"connections":[]}]},"log":[{"at":"2025-12-24T18:00:00.000Z","event":{"type":"objectAdded","view":"landscape","kind":"softwareSystem","name":"Online Shop"}}],"cursor":1}',
}

// J61 Bring the diagrams of this browser: docs/journeys.md#j61-bring-the-diagrams-of-this-browser
// The app saved under other names before (`ped.`, then `drillplan.`): what a browser kept under
// those is found as well.
for (const prefix of ['drillgram.', 'ped.', 'drillplan.']) {
  test(`J61 The diagrams a browser kept (as ${prefix}) come into a workspace, with their change log`, async ({ editor, page, account, browserOf, consoleErrors }) => {
    await editor.open()
    const bring = page.getByRole('button', { name: 'Bring the diagrams of this browser' })
    // A browser that kept nothing is not offered anything.
    await expect(page.getByRole('button', { name: 'Open the bookshop example' })).toBeVisible()
    await expect(bring).toHaveCount(0)

    await page.evaluate(
      ([kept, name]) => {
        for (const [key, value] of Object.entries(kept)) localStorage.setItem(name + key, value)
      },
      [KEPT, prefix] as const,
    )
    await page.reload()
    await bring.click()
    await expect(editor.element('Online Shop')).toBeVisible()
    await expect(bring).toHaveCount(0)

    // With the change that made it, at the time it was made.
    await editor.openHistory()
    await expect(editor.changes.filter({ hasText: 'Added software system "Online Shop"' })).toHaveCount(1)
    await editor.undo()
    await expect(editor.element('Online Shop')).toHaveCount(0)
    await editor.redo()
    await expect(editor.element('Online Shop')).toBeVisible()

    // It is on the server now: another browser of the user has it.
    const other = await browserOf(account)
    await other.editor.open()
    await expect(other.editor.element('Online Shop')).toBeVisible()

    // Brought once: a new, empty workspace is not offered it again. What the browser kept is
    // still there, under the app's name of today.
    await editor.delete('Online Shop')
    await page.reload()
    await expect(page.getByRole('button', { name: 'Open the bookshop example' })).toBeVisible()
    await expect(bring).toHaveCount(0)
    const keys = await page.evaluate(() => Object.keys(localStorage))
    expect(keys).toEqual(expect.arrayContaining(['drillgram.workspace.v1', 'drillgram.history.v1']))
    expect(keys.filter((key) => !key.startsWith('drillgram.'))).toEqual([])
    expect(consoleErrors).toEqual([])
  })
}

/**
 * A workspace as the app wrote it until 2026-11-25: the Overview called `context`, a C4 level on every
 * view, a System Context view beside the view inside the system, and more than one icon on a card.
 */
const OF_BEFORE = {
  model: {
    objects: [{ id: 'OnlineShop', kind: 'softwareSystem', name: 'Online Shop', icons: ['postgresql', 'redis', 'apachekafka'] }, { id: 'Checkout', kind: 'container', name: 'Checkout', parent: 'OnlineShop' }],
    connections: [],
  },
  views: [
    { id: 'context', level: 'context', positions: { OnlineShop: { x: 40, y: 40 } }, connections: [] },
    { id: 'context-OnlineShop', level: 'context', scope: 'OnlineShop', positions: { OnlineShop: { x: 40, y: 40 } }, connections: [] },
    { id: 'inside-OnlineShop', level: 'container', scope: 'OnlineShop', positions: { Checkout: { x: 40, y: 40 } }, connections: [] },
  ],
}

test('J61 Diagrams that an early version of the app kept come as this version has them', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await page.evaluate((kept) => localStorage.setItem('drillgram.workspace.v1', JSON.stringify(kept)), OF_BEFORE)
  await page.reload()
  await page.getByRole('button', { name: 'Bring the diagrams of this browser' }).click()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.element('Online Shop').getByRole('img')).toHaveCount(1)
  await expect(editor.element('Online Shop').getByRole('img', { name: 'PostgreSQL' })).toBeVisible()
  await editor.waitUntilSaved()
  // It opens again from its log, and what is inside the system came along.
  await page.reload()
  await editor.drillDown('Online Shop')
  await expect(editor.element('Checkout')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J61 A workspace whose log says that such diagrams were brought opens, a sequence diagram with its messages', async ({ editor, page, server, consoleErrors }) => {
  test.skip(!server, 'Its log is written through the API')
  await editor.open()
  // As it was written until 2026-12-02: the view holds the interaction itself.
  const interaction = { lifelines: [{ object: 'OnlineShop' }, { object: 'Bank' }], fragments: [{ id: 'm1', kind: 'sync', from: 'OnlineShop', to: 'Bank', text: 'charge()' }] }
  const objects = ['OnlineShop', 'Bank'].map((id) => ({ id, kind: 'softwareSystem', name: id === 'Bank' ? id : 'Online Shop' }))
  const positions = { OnlineShop: { x: 40, y: 40 }, Bank: { x: 440, y: 40 } }
  const workspace = { model: { objects, connections: [] }, views: [{ id: 'landscape', positions, connections: [] }, { id: 'view-1', name: 'Pay', positions, connections: [], interaction }] }
  const log = `/api/workspaces/${new URL(page.url()).pathname.split('/')[2]!}/log`
  const { head } = (await (await page.request.get(log)).json()) as { head: number }
  const brought = { id: '9b2f0a52-6a3e-4d5f-9a53-000000000061', type: 'change', at: '2026-12-02T12:00:00.000Z', event: { type: 'workspaceBrought', workspace } }
  expect((await page.request.post(log, { data: { after: head, entries: [brought] } })).ok()).toBe(true)

  await page.reload()
  await expect(editor.element('Online Shop')).toBeVisible()
  await page.getByRole('tab', { name: 'Pay' }).click()
  await expect(editor.interactionMessages).toHaveText(['charge()'])
  await editor.addElement('Person', 'Customer')
  await editor.waitUntilSaved()
  expect(consoleErrors).toEqual([])
})
