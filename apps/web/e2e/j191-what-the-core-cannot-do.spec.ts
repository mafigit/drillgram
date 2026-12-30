import type { BrowserContext, Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'

// J191 What the core cannot do: docs/journeys.md#j191-what-the-core-cannot-do

// Its guest once heard nothing back, as one of J19's did: what the two said is kept beside a failed test's trace.
test.use({ keepsWhatWasSaid: true })

/** What the page notes of it itself, and the browser of an answer that a test held back or refused. */
const onPurpose = (text: string) => /^(The core (broke|cannot read the log|did not make a change):|Failed to load resource)/.test(text)
/** A change that a later version may write and this one's core does not know. */
const LATER = { id: '9b2f0a52-6a3e-4d5f-9a53-000000000191', type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectKindChanged', object: 'OnlineShop', kind: 'container', icon: { set: 'later', name: 'shop' } } }
const UNREADABLE = 'This workspace holds a change that this version of Drillgram cannot read. Nothing of it was touched. Try again to load the page anew.'
const BROKE = 'Something in Drillgram broke, so it stopped here. What you did is kept, perhaps without your last change. Try again to go on.'

/** The address of the open workspace's log. */
const logOf = (page: Page) => `/api/workspaces/${new URL(page.url()).pathname.split('/')[2]!}/log`

/**
 * Makes the core of a browser break over a name, as a mistake in it would (a trap of WebAssembly),
 * and refuse a change over another, whose name reaches it as a number.
 */
async function coreFailsOver(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    // The core comes compiled, the layout engine as its file: that one is left as it is.
    const whole = WebAssembly.instantiate.bind(WebAssembly) as (source: WebAssembly.Module) => Promise<WebAssembly.Instance>
    const failing = async (source: WebAssembly.Module) => {
      const instance = await whole(source)
      if (!(source instanceof WebAssembly.Module)) return instance
      const core = instance.exports as { memory: WebAssembly.Memory } & Record<'log_give' | 'log_try' | 'log_opened', (pointer: number, length: number) => bigint>
      // A change that is made, one that is only tried first (where a new box is to go), a view opened.
      const over = (ask: 'log_give' | 'log_try' | 'log_opened') => (pointer: number, length: number) => {
        const input = new Uint8Array(core.memory.buffer, pointer, length)
        const text = new TextDecoder().decode(input)
        if (text.includes('"name":"Break it"') || text.includes('"inside-FallApart"')) throw new WebAssembly.RuntimeError('unreachable')
        input.set(new TextEncoder().encode(text.replace('"name":"Refuse it"', '"name":5'.padEnd('"name":"Refuse it"'.length))))
        return core[ask](pointer, length)
      }
      return { exports: { ...core, log_give: over('log_give'), log_try: over('log_try'), log_opened: over('log_opened') } }
    }
    Object.assign(WebAssembly, { instantiate: failing })
  })
}

async function expectStopped(editor: DiagramEditor, title: string, says: string): Promise<void> {
  await expect(editor.errors).toHaveCount(1)
  await expect(editor.errors).toContainText(says)
  await expect(editor.page.getByRole('heading', { name: title })).toBeVisible()
  await expect(editor.canvas).toHaveCount(0)
}

test('J191 A workspace with a change of a later version is not opened, and is left as it is', async ({ page, editor, consoleErrors, server }) => {
  test.skip(!server, 'Its log is written through the API')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  const log = logOf(page)
  const { head } = (await (await page.request.get(log)).json()) as { head: number }
  expect((await page.request.post(log, { data: { after: head, entries: [LATER] } })).ok()).toBe(true)
  const before = await (await page.request.get(log)).text()

  await page.reload()
  await expectStopped(editor, 'This workspace needs a newer Drillgram', UNREADABLE)
  // Still so: it says it again.
  const anew = page.waitForRequest((request) => request.isNavigationRequest() && request.frame() === page.mainFrame())
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  await anew
  await expectStopped(editor, 'This workspace needs a newer Drillgram', UNREADABLE)
  expect(await (await page.request.get(log)).text()).toBe(before)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J191 A change of a later version that arrives while the workspace is open closes the editor, and what was not written waits', async ({ page, editor, consoleErrors, server }) => {
  test.skip(!server, 'Its log is written through the API')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  const log = logOf(page)
  const { head } = (await (await page.request.get(log)).json()) as { head: number }
  // The next change is on its way when the other one reaches the server.
  let pass: () => void = () => {}
  const passed = new Promise<void>((resolve) => (pass = resolve))
  await page.route(`**${log}`, async (route) => {
    if (route.request().method() === 'POST') await passed
    await route.fallback()
  })
  await editor.addElement('Person', 'Customer')
  expect((await page.request.post(log, { data: { after: head, entries: [LATER] } })).ok()).toBe(true)
  pass()
  await expectStopped(editor, 'This workspace needs a newer Drillgram', UNREADABLE)
  const outbox = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('drillgram.outbox.')).map(([, value]) => value as string))
  expect(outbox).toHaveLength(1)
  expect(outbox[0]).toContain('"Customer"')
  expect(((await (await page.request.get(log)).json()) as { head: number }).head).toBe(head + 1)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J191 A workspace with a change of a later version gives nothing to a landscape, and the others do', async ({ page, editor, consoleErrors, server }) => {
  test.skip(!server, 'Its log is written through the API')
  await editor.open()
  await editor.newWorkspace('Payments team')
  await editor.addElement('Person', 'Customer')
  await editor.newWorkspace('Core team')
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  const log = logOf(page)
  await editor.newWorkspace('Everything')
  const { head } = (await (await page.request.get(log)).json()) as { head: number }
  expect((await page.request.post(log, { data: { after: head, entries: [LATER] } })).ok()).toBe(true)

  await editor.openGather()
  for (const name of ['Payments team', 'Core team']) await editor.gatherDialog.getByRole('checkbox', { name }).check()
  await editor.gatherDialog.getByRole('button', { name: 'Gather', exact: true }).click()
  await expect(editor.element('Customer')).toContainText('from Payments team')
  await expect(editor.cards).toHaveCount(1)
  // The others' boxes are there, and the card that says so stands beside them.
  await editor.waitUntilSaved()
  await expect(editor.errors).toContainText(['Core team holds a change that this version of Drillgram cannot read. What came from it stays as it was.'])
  expect(consoleErrors).toEqual([])
})

test('J191 A core that breaks closes the editor, and "Try again" has what was done before', async ({ page, context, editor, consoleErrors, server }) => {
  await coreFailsOver(context)
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  // With a server, one change is still on its way then: it waits in the browser.
  if (server) await page.route(`**${logOf(page)}`, (route) => (route.request().method() === 'POST' ? undefined : route.fallback()))
  await editor.addElement('Person', 'Customer')
  await editor.rename('Online Shop', 'Break it').catch(() => {})
  await expectStopped(editor, 'Drillgram had to stop', BROKE)

  if (server) await page.unroute(`**${logOf(page)}`)
  // With no page load: a new core takes up what waits.
  let loaded = 0
  page.on('request', (request) => {
    if (request.isNavigationRequest()) loaded++
  })
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  await expect(editor.element('Customer')).toBeVisible()
  expect(loaded).toBe(0)
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.errors).toHaveCount(0)
  await editor.waitUntilSaved()
  await editor.rename('Online Shop', 'Web Shop')
  await editor.waitUntilSaved()
  await page.reload()
  await expect(editor.element('Web Shop')).toBeVisible()
  await expect(editor.element('Customer')).toHaveCount(1)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J191 A core that breaks over a box about to be added, asked where it goes, closes the editor as well', async ({ context, editor, consoleErrors }) => {
  await coreFailsOver(context)
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.waitUntilSaved()
  await editor.addElement('Person', 'Break it').catch(() => {})
  await expectStopped(editor, 'Drillgram had to stop', BROKE)
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.element('Break it')).toHaveCount(0)
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J191 A core that breaks over a view it is to open closes the editor as well', async ({ page, context, editor, consoleErrors }) => {
  await coreFailsOver(context)
  await editor.open()
  await editor.addElement('Software System', 'Fall Apart')
  await editor.waitUntilSaved()
  const overview = page.url()
  await editor.drillDown('Fall Apart').catch(() => {})
  await expectStopped(editor, 'Drillgram had to stop', BROKE)
  await page.goto(overview)
  await expect(editor.element('Fall Apart')).toBeVisible()
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J191 A guest whose core breaks leaves the session, and joins it again', async ({ editor, browserOf, account, server }) => {
  test.skip(server, 'With a server, working together is by account (J134)')
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const link = await editor.share('Ada')
  const ben = await browserOf(account)
  await coreFailsOver(ben.context)
  await ben.page.goto(link)
  // As every journey joins: the way to Ada can take longer than the 5 s of an `expect` (docs/agents/testing.md).
  await ben.editor.join('Ben')
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)
  // It breaks at a press of Enter, and that press joins nobody.
  await ben.editor.rename('Online Shop', 'Break it').catch(() => {})
  await expect(ben.editor.errors).toContainText([BROKE])
  await expect(ben.page.getByRole('heading', { name: 'Drillgram had to stop' })).toBeVisible()
  await expect(ben.editor.canvas).toHaveCount(0)
  await expect(editor.people).toHaveCount(1)
  await expect(editor.element('Online Shop')).toBeVisible()

  await ben.editor.errors.getByRole('button', { name: 'Try again' }).click()
  // It joins by itself, and has as long for it as at a press of "Join" (`pressJoin`).
  await expect(ben.editor.element('Online Shop')).toBeVisible({ timeout: 15_000 })
  await expect(editor.people).toHaveCount(2)
  await expect(ben.editor.errors).toHaveCount(0)
})

test('J191 A workspace of this browser that the core does not take is offered still', async ({ page, context, editor, consoleErrors }) => {
  await coreFailsOver(context)
  await editor.open()
  await page.evaluate(() => {
    const added = (kind: string, name: string, x: number) => ({ at: '2025-12-24T18:00:00.000Z', event: { type: 'objectAdded', view: 'landscape', kind, name, at: { x, y: 40 } } })
    const none = { model: { objects: [], connections: [] }, views: [{ id: 'landscape', positions: {}, connections: [] }] }
    const objects = [{ id: 'OnlineShop', kind: 'softwareSystem', name: 'Online Shop' }, { id: 'Refuseit', kind: 'person', name: 'Refuse it' }]
    const workspace = { model: { objects, connections: [] }, views: [{ id: 'landscape', positions: { OnlineShop: { x: 40, y: 40 }, Refuseit: { x: 440, y: 40 } }, connections: [] }] }
    localStorage.setItem('drillgram.workspace.v1', JSON.stringify(workspace))
    localStorage.setItem('drillgram.history.v1', JSON.stringify({ base: none, log: [added('softwareSystem', 'Online Shop', 40), added('person', 'Refuse it', 440)], cursor: 2 }))
  })
  await page.reload()
  const bring = page.getByRole('button', { name: 'Bring the diagrams of this browser' })
  await bring.click()
  await expect(editor.errors).toContainText(['Drillgram could not make this change. Everything is as it was.'])
  // Not half of it either.
  await expect(editor.element('Online Shop')).toHaveCount(0)
  await expect(bring).toBeVisible()
  await page.reload()
  await expect(bring).toBeVisible()
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test.describe('where the core refuses what the model takes', () => {
  test.use({ coreRefuses: true })

  test('J191 A change that the core does not make is said on a card, and all is as it was', async ({ page, context, editor, consoleErrors }) => {
    await coreFailsOver(context)
    await editor.open()
    await editor.addElement('Software System', 'Online Shop')
    await editor.rename('Online Shop', 'Refuse it').catch(() => {})
    await expect(editor.errors).toContainText(['Drillgram could not make this change. Everything is as it was.'])
    await expect(editor.element('Online Shop')).toBeVisible()
    // One that is only asked where it would go, before it is made, too.
    await page.keyboard.press('Escape')
    await editor.errors.getByRole('button', { name: 'Close' }).click()
    await expect(editor.errors).toHaveCount(0)
    await editor.addElement('Person', 'Refuse it').catch(() => {})
    await expect(editor.errors).toContainText(['Drillgram could not make this change. Everything is as it was.'])
    await expect(editor.element('Refuse it')).toHaveCount(0)
    // The editor goes on.
    await page.keyboard.press('Escape')
    await editor.addElement('Person', 'Customer')
    await editor.waitUntilSaved()
    await page.reload()
    await expect(editor.element('Customer')).toBeVisible()
    await expect(editor.element('Online Shop')).toBeVisible()
    expect(consoleErrors.filter((text) => !onPurpose(text) && !text.startsWith('drillgram core differs:'))).toEqual([])
  })
  test('J191 A change that the core does not make leaves the word that earlier ones wait to be written', async ({ page, context, editor, server }) => {
    test.skip(!server, 'Without a server, the storage would have to be full: J62.')
    await coreFailsOver(context)
    await editor.open()
    await editor.addElement('Software System', 'Online Shop')
    await editor.waitUntilSaved()
    await page.route('**/api/workspaces/*/log', (route) => (route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue()))
    const waits = editor.errors.filter({ hasText: 'The server does not answer. Your change is kept in this browser' })
    await editor.addElement('Person', 'Customer')
    await expect(waits).toHaveCount(1)
    await editor.rename('Online Shop', 'Refuse it').catch(() => {})
    await expect(editor.errors.filter({ hasText: 'Drillgram could not make this change.' })).toHaveCount(1)
    await expect(waits).toHaveCount(1)
  })
})
