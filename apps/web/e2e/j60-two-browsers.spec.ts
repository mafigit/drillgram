import { test, expect } from './fixtures.ts'

// J60 The same workspace in two browsers: docs/journeys.md#j60-the-same-workspace-in-two-browsers
test('J60 What is drawn in one browser is there in another, with its change log', async ({ editor, page, account, browserOf }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await editor.undo()
  await expect(editor.relationships).toHaveCount(0)

  // Another device of the same user: the diagram as it is here, the undone step still to redo.
  const other = await browserOf(account)
  await other.editor.open()
  await expect(other.editor.element('Customer')).toBeVisible()
  await expect(other.editor.element('Online Shop')).toBeVisible()
  await expect(other.editor.relationships).toHaveCount(0)
  await other.editor.redo()
  await expect(other.editor.relationship('Places orders in')).toBeVisible()

  // And back in the first one, after a reload.
  await page.reload()
  await expect(editor.relationship('Places orders in')).toBeVisible()
})

test('J60 A change made on a workspace that has moved on elsewhere is not kept, and the app says so', async ({ editor, account, browserOf, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')

  const other = await browserOf(account)
  await other.editor.open()
  await expect(other.editor.element('Online Shop')).toBeVisible()
  await other.editor.addElement('Software System', 'Billing')

  // This browser has not seen "Billing". Its next change comes too late: the workspace is
  // shown as it is on the server, and a card says what happened.
  await editor.addElement('Software System', 'Mail')
  await expect(editor.errors).toContainText('This workspace was changed somewhere else')
  await expect(editor.element('Billing')).toBeVisible()
  await expect(editor.element('Mail')).toHaveCount(0)

  // From there on it works as ever.
  await editor.addElement('Software System', 'Mail')
  await expect(editor.element('Mail')).toBeVisible()
  await other.page.reload()
  await expect(other.editor.element('Mail')).toBeVisible()
  await expect(other.editor.element('Billing')).toBeVisible()
  // The refused request is in the browser's console; nothing else is.
  expect(consoleErrors.filter((text) => !text.includes('409'))).toEqual([])
})

test.describe(() => {
  // Requests through the app's service worker are out of Playwright's hands in WebKit: after
  // the reload this test would see none of them.
  test.use({ serviceWorkers: 'block' })

  test('J60 A change whose answer was lost in a reload is sent again, taken without a word and kept once', async ({ editor, page, consoleErrors }) => {
    await editor.open()
    await editor.addElement('Software System', 'Online Shop')
    await editor.waitUntilSaved()

    // The page reloads while the next change is on its way, and the server gets that request
    // only after the new page read the log. A browser may send it on as the page goes, outside
    // Playwright's hands (WebKit does), so the request is played: the page before is answered
    // here, the change waits in its outbox as an unanswered one does, and the server gets the
    // request when the new page sends the change again, a moment before that.
    const log = '**/api/workspaces/*/log'
    const lost: { url: string; body: string }[] = []
    let reloaded = false
    let firstArrived: number | undefined
    await page.route(log, async (route) => {
      const request = route.request()
      if (request.method() !== 'POST') return route.continue()
      if (!reloaded) {
        lost.push({ url: request.url(), body: request.postData() ?? '' })
        const { after, entries } = JSON.parse(request.postData() ?? '') as { after: number; entries: unknown[] }
        return route.fulfill({ json: { head: after + entries.length } })
      }
      if (firstArrived === undefined) firstArrived = (await route.fetch()).status()
      await route.continue()
    })
    await editor.addElement('Software System', 'Billing')
    await editor.waitUntilSaved()
    expect(lost).toHaveLength(1)
    const workspace = new URL(lost[0]!.url).pathname.split('/')[3]
    await page.evaluate(([key, body]) => localStorage.setItem(key!, body!), [`drillgram.outbox.${workspace}`, lost[0]!.body])
    reloaded = true
    await page.reload()
    await expect(editor.element('Billing')).toBeVisible()
    await editor.waitUntilSaved()
    expect(firstArrived).toBe(200)
    await page.unroute(log)

    // Once on the server, and the next change goes on from there.
    await editor.addElement('Software System', 'Mail')
    await editor.waitUntilSaved()
    await page.reload()
    await expect(editor.element('Online Shop')).toHaveCount(1)
    await expect(editor.element('Billing')).toHaveCount(1)
    await expect(editor.element('Mail')).toHaveCount(1)
    await expect(editor.errors).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  })

  test('J60 Changes made behind one whose answer was lost in a reload are sent with it again, taken without a word and kept once', async ({ editor, page, consoleErrors }) => {
    await editor.open()
    await editor.addElement('Software System', 'Online Shop')
    await editor.waitUntilSaved()

    // "Billing" is on its way and "Mail" waits behind it when the page reloads; the server
    // gets "Billing" only after the new page read the log, a moment before that page sends
    // both again. As above, the requests are played: the page before is answered here, its
    // outbox is made what it is while a change is on its way and another waits behind it,
    // and the request of "Billing" reaches the server just before the new page's.
    const log = '**/api/workspaces/*/log'
    const lost: { url: string; body: string }[] = []
    let reloaded = false
    let firstArrived: number | undefined
    await page.route(log, async (route) => {
      const request = route.request()
      if (request.method() !== 'POST') return route.continue()
      if (!reloaded) {
        lost.push({ url: request.url(), body: request.postData() ?? '' })
        const { after, entries } = JSON.parse(request.postData() ?? '') as { after: number; entries: unknown[] }
        return route.fulfill({ json: { head: after + entries.length } })
      }
      if (firstArrived !== undefined) return route.continue()
      await route.fetch({ postData: lost[0]!.body })
      const response = await route.fetch()
      firstArrived = response.status()
      await route.fulfill({ response })
    })
    await editor.addElement('Software System', 'Billing')
    await editor.waitUntilSaved()
    await editor.addElement('Software System', 'Mail')
    await editor.waitUntilSaved()
    expect(lost).toHaveLength(2)
    const [billing, mail] = lost.map(({ body }) => JSON.parse(body) as { after: number; entries: unknown[] })
    const workspace = new URL(lost[0]!.url).pathname.split('/')[3]
    const outbox = JSON.stringify({ after: billing!.after, entries: [...billing!.entries, ...mail!.entries] })
    await page.evaluate(([key, body]) => localStorage.setItem(key!, body!), [`drillgram.outbox.${workspace}`, outbox])
    reloaded = true
    await page.reload()
    await expect(editor.element('Mail')).toBeVisible()
    await editor.waitUntilSaved()
    expect(firstArrived).toBe(200)
    await page.unroute(log)

    // Each once on the server, and the next change goes on from there.
    await editor.addElement('Software System', 'Payments')
    await editor.waitUntilSaved()
    await page.reload()
    for (const name of ['Online Shop', 'Billing', 'Mail', 'Payments']) await expect(editor.element(name)).toHaveCount(1)
    await expect(editor.errors).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  })
})
