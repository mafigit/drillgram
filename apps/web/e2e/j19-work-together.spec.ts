import type { BrowserContext, Page, Route } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { Account } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { Home } from './pages/home.ts'

// J19 Work together on one diagram: docs/journeys.md#j19-work-together-on-one-diagram
// Two browsers that find each other through the site and then talk directly. Without a server
// the one who shares gives a link, and whoever opens it says a name. With a server it is by
// account (J134, #86): the members who have a workspace open are in it together, and an old
// link leads to the start.
const somebodyElse = (server: boolean, account: Account, newAccount: () => Promise<Account>) => (server ? newAccount() : Promise.resolve(account))
// Once on GitHub one heard nothing back: what they said to each other is kept where a test fails.
test.use({ keepsWhatWasSaid: true })
const BY_ACCOUNT = 'With a server, working together is by account: the tests "With a server" below, and J134.'

type Watched = { connections: RTCDataChannel[]; direct: () => RTCDataChannel[] }
/** Before the app starts: the page remembers the direct connections it makes, for those below. */
const watchConnections = () => {
  const watched = window as unknown as Watched
  watched.connections = []
  // Two browsers that find no direct way talk through the server: whoever cuts the direct one then cuts nothing.
  watched.direct = () => {
    const states = watched.connections.map((channel) => channel.readyState)
    if (states.length === 0 || states.some((state) => state !== 'open')) throw new Error(`The two do not talk directly: ${states.join(', ') || 'no connection'}.`)
    return watched.connections
  }
  const make = RTCPeerConnection.prototype.createDataChannel
  RTCPeerConnection.prototype.createDataChannel = function (...of) {
    const channel = make.apply(this, of)
    watched.connections.push(channel)
    return channel
  }
}
/** What the page says from now on arrives nowhere, and nobody tells it: a network that is gone. */
const silenceConnections = () => {
  for (const channel of (window as unknown as Watched).direct()) channel.send = () => {}
}
/** What the others say from now on is not heard: a network that is gone one way. */
const deafenConnections = () => {
  for (const channel of (window as unknown as Watched).direct()) channel.onmessage = null
}
/** The direct connections end under the app, without a goodbye of its own. */
const breakConnections = () => {
  for (const channel of (window as unknown as Watched).direct().splice(0)) channel.close()
}

test('J19 Two people change one diagram together and see each other', async ({ page, editor, browserOf, account, newAccount, server, consoleErrors }) => {
  test.skip(server, BY_ACCOUNT)
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  // Nobody is here but Ada: no list of people before she shares.
  await expect(editor.people).toHaveCount(0)
  const link = await editor.share('Ada')
  expect(new URL(link).pathname).toMatch(/^\/s\/[\w-]{22}$/)
  await expect(editor.people).toHaveCount(1)

  // Ben opens the link in a browser of his own: first who he is, nothing of the diagram yet.
  const ben = await browserOf(await somebodyElse(server, account, newAccount))
  await ben.page.goto(link)
  await expect(ben.page.getByRole('heading', { name: 'Join a shared workspace' })).toBeVisible()
  await expect(ben.editor.canvas).toHaveCount(0)
  await ben.editor.join('Ben')
  await expect(ben.editor.element('Online Shop')).toBeVisible()

  // Each sees that the other is there.
  await expect(editor.people).toHaveCount(2)
  await expect(editor.page.getByRole('listitem', { name: 'Ada (you)' })).toBeVisible()
  await expect(editor.page.getByRole('listitem', { name: 'Ben', exact: true })).toBeVisible()
  await expect(ben.page.getByRole('listitem', { name: 'Ada', exact: true })).toBeVisible()
  await expect(ben.page.getByRole('listitem', { name: 'Ben (you)' })).toBeVisible()

  // Each sees what the other does, without a reload.
  await ben.editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  await editor.rename('Online Shop', 'Web Shop')
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  await expect(ben.editor.element('Online Shop')).toHaveCount(0)
  // One after the other is no conflict: nobody is told that a change was not kept.
  await expect(editor.errors).toHaveCount(0)
  await expect(ben.editor.errors).toHaveCount(0)

  // Ben's pointer, with his name, where he points: on the same card for Ada, wherever that
  // card is on her screen.
  const his = (await ben.editor.element('Customer').boundingBox())!
  await ben.page.mouse.move(his.x + his.width / 2, his.y + his.height / 2, { steps: 4 })
  const pointer = editor.pointerOf('Ben')
  await expect(pointer).toContainText('Ben')
  await expect
    .poll(async () => {
      const [tip, card] = [(await pointer.boundingBox())!, (await editor.element('Customer').boundingBox())!]
      return tip.x >= card.x && tip.x <= card.x + card.width && tip.y >= card.y && tip.y <= card.y + card.height
    })
    .toBe(true)
  // Nobody sees a second pointer of their own.
  await expect(ben.editor.pointerOf('Ben')).toHaveCount(0)

  // Ben opens the box: his address stays the session's, and his pointer is on another
  // diagram than Ada's now.
  await ben.editor.drillDown('Web Shop')
  await expect(ben.page).toHaveURL(/\/s\/[\w-]{22}\/view\/inside-/)
  await expect(ben.editor.title).toHaveText('Web Shop')
  await ben.page.mouse.move(his.x + 40, his.y + 40, { steps: 4 })
  await expect(pointer).toHaveCount(0)
  await ben.editor.addElement('Container', 'Web App')
  await editor.drillDown('Web Shop')
  await expect(editor.element('Web App')).toBeVisible()
  // On the same diagram again, Ben's pointer is there as soon as it is back on the canvas (he
  // had it on the toolbar to add the card).
  await expect(pointer).toHaveCount(0)
  await ben.page.mouse.move(his.x + 60, his.y + 60, { steps: 4 })
  await expect(pointer).toBeVisible()

  // To empty the workspace is for the one who shares it.
  await ben.editor.fileButton.click()
  await expect(ben.page.getByRole('menuitem', { name: 'Clear workspace' })).toBeDisabled()
  await ben.page.keyboard.press('Escape')
  await editor.fileButton.click()
  await expect(page.getByRole('menuitem', { name: 'Clear workspace' })).toBeEnabled()
  await page.keyboard.press('Escape')

  // Ada stops sharing: Ben is told, and the workspace stays hers, with what they did.
  await editor.fileMenu(['Share'])
  await editor.shareDialog.getByRole('button', { name: 'Stop sharing' }).click()
  await expect(ben.page.getByRole('heading', { name: 'This session is over' })).toBeVisible()
  await expect(ben.editor.canvas).toHaveCount(0)
  await expect(editor.people).toHaveCount(0)
  await page.reload()
  await expect(editor.element('Web App')).toBeVisible()
  await editor.backTo('Overview')
  await expect(editor.element('Customer')).toBeVisible()

  // The link is of that session: nobody is there any more.
  await ben.page.getByRole('button', { name: 'Try again' }).click()
  await expect(ben.page.getByRole('heading', { name: 'Nobody is sharing here right now' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J19 A guest who leaves is gone for the others, and the name is asked only once', async ({ page, editor, browserOf, account, newAccount, server }) => {
  test.skip(server, BY_ACCOUNT)
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const link = await editor.share('Ada')

  const ben = await browserOf(await somebodyElse(server, account, newAccount))
  await ben.page.goto(link)
  await ben.editor.join('Ben')
  await expect(editor.people).toHaveCount(2)
  const there = (await ben.editor.element('Online Shop').boundingBox())!
  await ben.page.mouse.move(there.x + 10, there.y + 10, { steps: 3 })
  await expect(editor.pointerOf('Ben')).toBeVisible()

  // Ben leaves: back at his own diagrams (Home, J132), and Ada sees neither him nor his pointer.
  await ben.editor.fileMenu(['Share'])
  await ben.editor.shareDialog.getByRole('button', { name: 'Leave' }).click()
  await expect(ben.page.getByRole('list', { name: 'Recent', exact: true })).toContainText('My workspace')
  await expect(ben.editor.element('Online Shop')).toHaveCount(0)
  await expect(editor.people).toHaveCount(1)
  await expect(editor.pointerOf('Ben')).toHaveCount(0)

  // He comes again: the browser knows his name, and a second guest joins beside him.
  await ben.page.goto(link)
  await expect(ben.page.getByRole('textbox', { name: 'Your name' })).toHaveValue('Ben')
  await ben.editor.pressJoin()
  const cleo = await browserOf(await somebodyElse(server, account, newAccount))
  await cleo.page.goto(link)
  await cleo.editor.join('Cleo')
  await expect(editor.people).toHaveCount(3)
  await expect(cleo.editor.people).toHaveCount(3)

  // What one guest does, the other guest sees too.
  await cleo.editor.addElement('Person', 'Customer')
  await expect(ben.editor.element('Customer')).toBeVisible()
  await expect(editor.element('Customer')).toBeVisible()

  // Ada closes the workspace by going to another one: the session ends for both.
  await editor.workspace.click()
  await page.getByRole('menuitem', { name: 'New workspace' }).click()
  await page.getByRole('dialog', { name: 'New workspace' }).getByLabel('Name').fill('Another')
  await page.getByRole('dialog', { name: 'New workspace' }).getByRole('button', { name: 'Create' }).click()
  await expect(ben.page.getByRole('heading', { name: 'This session is over' })).toBeVisible()
  await expect(cleo.page.getByRole('heading', { name: 'This session is over' })).toBeVisible()
})

test('J19 Two browsers that find no direct way work together through the site, which reads nothing of it', async ({ page, editor, browserOf, account, newAccount, server, consoleErrors }) => {
  test.skip(server, BY_ACCOUNT)
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const link = await editor.share('Ada')
  // The link carries the key of the session after its "#", the part no server is sent.
  expect(new URL(link).hash).toMatch(/^#[\w-]{22}$/)

  // Ben's browser connects to no other one directly: as behind a strict firewall, or with
  // WebRTC switched off, which this is.
  const noDirectWay = () => {
    ;(window as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection = undefined
  }
  const ben = await browserOf(await somebodyElse(server, account, newAccount))
  await ben.context.addInitScript(noDirectWay)
  // Everything that passes between his browser and the site's meeting point.
  const passed: string[] = []
  ben.page.on('websocket', (socket) => {
    socket.on('framesent', (frame) => passed.push(String(frame.payload)))
    socket.on('framereceived', (frame) => passed.push(String(frame.payload)))
  })
  await ben.page.goto(link)
  await ben.editor.join('Ben')
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)
  await expect(ben.editor.people).toHaveCount(2)

  // As with a direct way: each sees what the other does, and Ada sees where Ben points.
  await ben.editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  await editor.rename('Online Shop', 'Web Shop')
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  const his = (await ben.editor.element('Customer').boundingBox())!
  await ben.page.mouse.move(his.x + his.width / 2, his.y + his.height / 2, { steps: 6 })
  await expect(editor.pointerOf('Ben')).toBeVisible()
  await expect(editor.errors).toHaveCount(0)
  await expect(ben.editor.errors).toHaveCount(0)

  // It went through the site, and the site could read none of it.
  expect(passed.filter((frame) => frame.includes('"relay"')).length).toBeGreaterThan(3)
  for (const frame of passed) {
    for (const said of ['Online Shop', 'Web Shop', 'Customer', 'softwareSystem']) expect(frame).not.toContain(said)
  }

  // An address inside the session keeps its key: a reload there joins again, the same way.
  await ben.editor.drillDown('Web Shop')
  await expect(ben.page).toHaveURL(/\/view\/inside-[^#]+#[\w-]{22}$/)
  await ben.page.reload()
  await ben.editor.pressJoin()
  await expect(ben.editor.title).toHaveText('Web Shop')
  await expect(editor.people).toHaveCount(2)

  // A link without its key is no way in for a browser that needs the site to pass things on.
  const dana = await browserOf(await somebodyElse(server, account, newAccount))
  await dana.context.addInitScript(noDirectWay)
  await dana.page.goto(link.replace(/#.*$/, ''))
  await dana.editor.join('Dana')
  await expect(dana.page.getByRole('heading', { name: 'No way to the other browser' })).toBeVisible()
  await expect(editor.people).toHaveCount(2)

  // Ada stops sharing: Ben is told through the site, too.
  await editor.fileMenu(['Share'])
  await editor.shareDialog.getByRole('button', { name: 'Stop sharing' }).click()
  await expect(ben.page.getByRole('heading', { name: 'This session is over' })).toBeVisible()
  await expect(ben.page.getByRole('status').filter({ hasText: 'stopped sharing' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J19 A guest who is not answered on the direct way comes in through the site, as one person', async ({ page, editor, browserOf, account, server, consoleErrors }) => {
  test.skip(server, BY_ACCOUNT)
  // The first thing Ada's browser says to Ben's never arrives, though their connection is open. It was seen
  // twice that one heard nothing back, and why is not known (docs/agents/testing.md): here it is made.
  await page.addInitScript(() => {
    const send = RTCDataChannel.prototype.send
    let lost = false
    RTCDataChannel.prototype.send = function (this: RTCDataChannel, words: never) {
      if (lost) return send.call(this, words)
      lost = true
    }
  })
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const link = await editor.share('Ada')
  const ben = await browserOf(account)
  const [relayed, warned]: [string[], string[]] = [[], []]
  ben.page.on('websocket', (socket) => socket.on('framesent', ({ payload }) => String(payload).includes('"relay"') && relayed.push(String(payload))))
  ben.page.on('console', (message) => message.type() === 'warning' && warned.push(message.text()))
  await ben.page.goto(link)
  await ben.editor.join('Ben')
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)
  await expect(ben.editor.people).toHaveCount(2)

  // Each sees what the other does.
  await ben.editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  await editor.rename('Online Shop', 'Web Shop')
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  await expect(editor.errors).toHaveCount(0)
  await expect(ben.editor.errors).toHaveCount(0)
  expect(relayed.length).toBeGreaterThan(0)
  expect(warned).toContain('The direct connection to the one who shares opened, and no answer came over it within 3 seconds. Trying the meeting point instead.')

  // He leaves, and is gone for Ada once.
  await ben.page.close()
  await expect(editor.people).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

test('J19 When the connection breaks both are told, what was done stays, and the guest comes back by the same link', async ({ page, editor, browserOf, account, newAccount, server }) => {
  test.skip(server, BY_ACCOUNT)
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const link = await editor.share('Ada')
  const ben = await browserOf(await somebodyElse(server, account, newAccount))
  await ben.context.addInitScript(watchConnections)
  await ben.page.goto(link)
  await ben.editor.join('Ben')
  await ben.editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.people).toHaveCount(2)

  await ben.page.evaluate(breakConnections)
  // Ben is told that it is the connection, not that Ada stopped; for Ada he is gone.
  await expect(ben.page.getByRole('heading', { name: 'This session is over' })).toBeVisible()
  await expect(ben.page.getByRole('status').filter({ hasText: 'The connection to the one who shares is gone' })).toBeVisible()
  await expect(editor.people).toHaveCount(1)

  // Ada works on, still sharing. Ben comes back: what both did is there, once, for both.
  await expect(editor.element('Customer')).toBeVisible()
  await editor.addElement('Software System', 'Billing')
  await ben.page.getByRole('button', { name: 'Try again' }).click()
  for (const name of ['Online Shop', 'Customer', 'Billing']) await expect(ben.editor.element(name)).toHaveCount(1)
  await expect(editor.people).toHaveCount(2)
  await ben.editor.addElement('Software System', 'Mail')
  await expect(editor.element('Mail')).toBeVisible()
})

/** Ada shares "Online Shop" and Ben is in it; his page can be cut off (the three above). */
async function sharedWithBen({ editor, browserOf, account }: { editor: DiagramEditor; browserOf: (account: Account) => Promise<{ page: Page; editor: DiagramEditor; context: BrowserContext }>; account: Account }) {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const link = await editor.share('Ada')
  const ben = await browserOf(account)
  await ben.context.addInitScript(watchConnections)
  await ben.page.goto(link)
  await ben.editor.join('Ben')
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)
  return ben
}
/** What the page of a session that is over says did not reach the others. */
const notReached = (page: Page) => page.getByRole('list', { name: 'Changes that did not reach them' }).getByRole('listitem')

test('J19 What a guest did as the connection broke is counted and named, and "Try again" passes all of it on, once', async ({ page, editor, browserOf, account, server }) => {
  test.skip(server, BY_ACCOUNT)
  const ben = await sharedWithBen({ editor, browserOf, account })

  // The network goes, one way first, which no browser knows at once: Ada has "Billing", and Ben does
  // not hear that she does. Then nothing gets through, and he works on for a moment.
  await ben.page.evaluate(deafenConnections)
  await ben.editor.addElement('Software System', 'Billing')
  await expect(editor.element('Billing')).toBeVisible()
  await ben.page.evaluate(silenceConnections)
  await ben.editor.addElement('Person', 'Customer')
  await ben.editor.rename('Customer', 'Reader')
  await ben.page.evaluate(breakConnections)
  await expect(ben.page.getByRole('heading', { name: 'This session is over' })).toBeVisible()
  await expect(editor.people).toHaveCount(1)
  await expect(ben.page.getByRole('main')).toContainText('As far as this browser knows, 3 of your changes did not reach them')
  await expect(notReached(ben.page)).toHaveText([/Billing/, /Customer/, /Reader/])
  // Of a guest nothing is kept in his browser: not of this either.
  expect(await ben.page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('drillgram.outbox.')))).toEqual([])

  await ben.page.getByRole('button', { name: 'Try again' }).click()
  for (const both of [ben.editor, editor]) {
    for (const name of ['Online Shop', 'Billing', 'Reader']) await expect(both.element(name)).toHaveCount(1)
    await expect(both.element('Customer')).toHaveCount(0)
  }
  await expect(ben.editor.errors).toHaveCount(0)
  // It is in Ada's workspace, and what comes next goes on from it.
  await ben.editor.addElement('Software System', 'Mail')
  await expect(editor.element('Mail')).toBeVisible()
  await editor.waitUntilSaved()
  await page.reload()
  for (const name of ['Online Shop', 'Billing', 'Reader', 'Mail']) await expect(editor.element(name)).toHaveCount(1)
})

test('J19 Where the one who shares went on meanwhile, their workspace counts, and the guest is told of each change that was not kept', async ({ editor, browserOf, account, server }) => {
  test.skip(server, BY_ACCOUNT)
  const ben = await sharedWithBen({ editor, browserOf, account })
  await ben.page.evaluate(silenceConnections)
  await ben.editor.addElement('Person', 'Customer')
  await ben.editor.addElement('Software System', 'Billing')
  await ben.page.evaluate(breakConnections)
  await expect(notReached(ben.page)).toHaveCount(2)
  await editor.addElement('Software System', 'Mail')

  await ben.page.getByRole('button', { name: 'Try again' }).click()
  await expect(ben.editor.element('Mail')).toBeVisible()
  await expect(ben.editor.element('Customer')).toHaveCount(0)
  await expect(ben.editor.errors).toContainText('2 of your changes were not kept')
  await expect(ben.editor.errors).toContainText('Customer')
  await expect(ben.editor.errors).toContainText('Billing')
  // He can read it and make them again: it does not go with the next change.
  await ben.editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  await expect(ben.editor.errors).toContainText('Billing')
  await expect(editor.element('Billing')).toHaveCount(0)
})

test('J19 Who comes back under another name passes on nothing of what the one before did', async ({ editor, browserOf, account, server }) => {
  test.skip(server, BY_ACCOUNT)
  const ben = await sharedWithBen({ editor, browserOf, account })
  await ben.page.evaluate(silenceConnections)
  await ben.editor.addElement('Person', 'Customer')
  await ben.page.evaluate(breakConnections)
  await expect(ben.page.getByRole('main')).toContainText('"Try again" as Ben passes it on')

  await ben.page.getByRole('textbox', { name: 'Your name' }).fill('Cleo')
  await ben.page.getByRole('button', { name: 'Try again' }).click()
  await expect(editor.page.getByRole('listitem', { name: 'Cleo', exact: true })).toBeVisible()
  await expect(ben.editor.errors).toContainText('1 change Ben made was not passed on')
  await expect(ben.editor.errors).toContainText('Customer')
  // What Cleo does goes to Ada, and it is all that does.
  await ben.editor.addElement('Software System', 'Mail')
  await expect(editor.element('Mail')).toBeVisible()
  await expect(editor.element('Customer')).toHaveCount(0)
  await expect(ben.editor.element('Customer')).toHaveCount(0)
})

test('J19 Where there is no way back the guest is told what did not reach the others, and to make it again', async ({ page, editor, browserOf, account, server }) => {
  test.skip(server, BY_ACCOUNT)
  const ben = await sharedWithBen({ editor, browserOf, account })
  await ben.page.evaluate(silenceConnections)
  await ben.editor.addElement('Person', 'Customer')
  await editor.fileMenu(['Share'])
  await editor.shareDialog.getByRole('button', { name: 'Stop sharing' }).click()
  await expect(ben.page.getByRole('status').filter({ hasText: 'stopped sharing' })).toBeVisible()
  await expect(ben.page.getByRole('main')).not.toContainText('everything you did together')
  for (const heading of ['This session is over', 'Nobody is sharing here right now']) {
    await expect(ben.page.getByRole('heading', { name: heading })).toBeVisible()
    await expect(notReached(ben.page)).toHaveText([/Customer/])
    await expect(ben.page.getByRole('main')).toContainText('1 of your changes did not reach them')
    await expect(ben.page.getByRole('main')).toContainText('Ask for a new link and make it again there')
    await expect(ben.page.getByRole('main')).not.toContainText('passes it on')
    if (heading === 'This session is over') await ben.page.getByRole('button', { name: 'Try again' }).click()
  }
  await page.keyboard.press('Escape')
  await expect(editor.element('Customer')).toHaveCount(0)
})

/** What shares a workspace under a link and what joins one: no part of the page a workspace opens with. */
const SHARING = /\/assets\/sharing-[^/]+\.js$/
const NOT_LOADED = 'A part of Drillgram did not load. Check the connection, then try again.'
/** What the browser notes when a file does not come. */
const onPurpose = (text: string) => text.startsWith('Failed to load resource') || /module script failed|due to access control checks/i.test(text)
/** The part is on its way until it is told to fail, and comes for who asks after `asItIs`. */
async function sharingWaits(page: Page) {
  let asked = 0
  let answer: ((route: Route) => Promise<void>) | undefined
  let fail: () => void = () => {}
  const failed = new Promise<void>((resolve) => (fail = resolve))
  answer = (route) => failed.then(() => route.abort('internetdisconnected'))
  await page.route(SHARING, async (route) => {
    asked++
    await (answer ? answer(route) : route.fallback())
  })
  return { asked: () => asked, fail, asItIs: () => (answer = undefined) }
}

test('J19 What shares comes with the press on "Start sharing", which shows so at once; where it does not come a card says so, and "Try again" shares all there is by then', async ({ page, editor, browserOf, account, server, consoleErrors }) => {
  test.skip(server, BY_ACCOUNT)
  const part = await sharingWaits(page)
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  await editor.fileMenu(['Share'])
  const form = page.getByRole('form', { name: 'Share' })
  await form.getByRole('textbox', { name: 'Your name' }).fill('Ada')
  expect(part.asked()).toBe(0)
  await form.getByRole('button', { name: 'Start sharing' }).click()
  await expect(form).toHaveAttribute('aria-busy', 'true')
  await expect(form.getByRole('button', { name: 'Start sharing' })).toBeDisabled()
  await expect.poll(part.asked).toBeGreaterThan(0)
  await expect(editor.errors).toHaveCount(0)
  // She goes on meanwhile.
  await page.keyboard.press('Escape')
  await editor.addElement('Person', 'Customer')

  part.fail()
  await expect(editor.errors).toContainText([NOT_LOADED])
  await expect(editor.people).toHaveCount(0)
  part.asItIs()
  await editor.errors.getByRole('button', { name: 'Try again' }).click()
  const link = await editor.shareLink()
  await expect(editor.errors).toHaveCount(0)
  await expect(editor.people).toHaveCount(1)
  await page.keyboard.press('Escape')

  const ben = await browserOf(account)
  await ben.page.goto(link)
  await ben.editor.join('Ben')
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(ben.editor.element('Customer')).toBeVisible()
  expect(consoleErrors.filter((text) => !onPurpose(text))).toEqual([])
})

test('J19 A link opened on a line that drops shows that it joins, keeps the name where the part for it does not come, and "Try again" joins', async ({ editor, browserOf, account, server }) => {
  test.skip(server, BY_ACCOUNT)
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')
  const link = await editor.share('Ada')

  const ben = await browserOf(account)
  const part = await sharingWaits(ben.page)
  await ben.page.goto(link)
  const form = ben.page.getByRole('form', { name: 'Join' })
  await form.getByRole('textbox', { name: 'Your name' }).fill('Ben')
  await form.getByRole('button', { name: 'Join' }).click()
  await expect(form).toHaveAttribute('aria-busy', 'true')
  // It was asked for before he had typed his name.
  expect(part.asked()).toBeGreaterThan(0)
  await expect(ben.editor.errors).toHaveCount(0)

  part.fail()
  await expect(ben.editor.errors).toContainText([NOT_LOADED])
  await expect(form).toHaveAttribute('aria-busy', 'false')
  await expect(form.getByRole('textbox', { name: 'Your name' })).toHaveValue('Ben')
  await expect(editor.people).toHaveCount(1)
  part.asItIs()
  await ben.editor.errors.getByRole('button', { name: 'Try again' }).click()
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(ben.editor.errors).toHaveCount(0)
  await expect(editor.people).toHaveCount(2)
})

test('J19 A link that nobody shares says so', async ({ page, editor, server, consoleErrors }) => {
  test.skip(server, BY_ACCOUNT)
  await page.goto(`/s/${'a'.repeat(22)}`)
  await editor.join('Ben')
  await expect(page.getByRole('heading', { name: 'Nobody is sharing here right now' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled()
  // The way back to what is his.
  await page.getByRole('link', { name: 'To my own diagrams' }).click()
  // Home (J132), with his own workspace.
  await expect(page.getByRole('list', { name: 'Recent', exact: true })).toContainText('My workspace')
  expect(consoleErrors).toEqual([])
})

/** With a server: Ada's workspace, shared with a user of its own as an editor; gives its id. */
async function withMember(editor: DiagramEditor, member: Account): Promise<string> {
  await editor.open()
  await expect(editor.canvas).toBeVisible()
  const workspace = new URL(editor.page.url()).pathname.split('/')[2]!
  await editor.addMember(member.email, 'Editor')
  await editor.page.keyboard.press('Escape')
  return workspace
}

test('J19 With a server, who opens the workspace works in it with the others and sees where they point', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server, the tests above: a link and a name.')
  await page.request.patch('/api/me', { data: { name: 'Ada' } })
  const benAccount = await newAccount('Ben')
  const workspace = await withMember(editor, benAccount)
  await editor.addElement('Software System', 'Online Shop')

  // Ben opens the workspace: he is in it with Ada at once, as himself.
  const ben = await browserOf(benAccount)
  await ben.page.goto(`/w/${workspace}`)
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)
  await expect(page.getByRole('listitem', { name: 'Ada (you)' })).toBeVisible()
  await expect(page.getByRole('listitem', { name: 'Ben', exact: true })).toBeVisible()
  await expect(ben.page.getByRole('listitem', { name: 'Ben (you)' })).toBeVisible()

  // Each sees what the other does, without a reload, and nobody is told of a conflict.
  await ben.editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  await editor.rename('Online Shop', 'Web Shop')
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  await expect(editor.errors).toHaveCount(0)
  await expect(ben.editor.errors).toHaveCount(0)

  // Ben's pointer, with his name, on the same card for Ada: directly, or through the server
  // after the 3 seconds a direct way is looked for (WebKit in the check finds none).
  const his = (await ben.editor.element('Customer').boundingBox())!
  const pointer = editor.pointerOf('Ben')
  await expect(async () => {
    await ben.page.mouse.move(his.x + his.width / 2 + Math.random() * 4, his.y + his.height / 2, { steps: 2 })
    await expect(pointer).toContainText('Ben', { timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  await expect
    .poll(async () => {
      const [tip, card] = [(await pointer.boundingBox())!, (await editor.element('Customer').boundingBox())!]
      return tip.x >= card.x && tip.x <= card.x + card.width && tip.y >= card.y && tip.y <= card.y + card.height
    })
    .toBe(true)
  await expect(ben.editor.pointerOf('Ben')).toHaveCount(0)

  // Ben opens the box: his address is the workspace's, and his pointer is on another diagram.
  await ben.editor.drillDown('Web Shop')
  await expect(ben.page).toHaveURL(new RegExp(`/w/${workspace}/view/inside-`))
  await ben.page.mouse.move(his.x + 40, his.y + 40, { steps: 4 })
  await expect(pointer).toHaveCount(0)
  await ben.editor.addElement('Container', 'Web App')
  await editor.drillDown('Web Shop')
  await expect(editor.element('Web App')).toBeVisible()
  await ben.page.mouse.move(his.x + 60, his.y + 60, { steps: 4 })
  await expect(pointer).toBeVisible()

  // To empty the workspace is for its owner.
  await ben.editor.fileButton.click()
  await expect(ben.page.getByRole('menuitem', { name: 'Clear workspace' })).toBeDisabled()
  await ben.page.keyboard.press('Escape')
  await editor.fileButton.click()
  await expect(page.getByRole('menuitem', { name: 'Clear workspace' })).toBeEnabled()
  await page.keyboard.press('Escape')

  // Ben closes the workspace: Ada sees neither him nor his pointer, and goes on.
  await ben.page.close()
  await expect(editor.people).toHaveCount(1)
  await expect(pointer).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J19 With a server, a browser without a direct way works with the others through the server', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server, the tests above: through the Worker, encrypted.')
  await page.request.patch('/api/me', { data: { name: 'Ada' } })
  const benAccount = await newAccount('Ben')
  const workspace = await withMember(editor, benAccount)
  await editor.addElement('Software System', 'Online Shop')

  // Ben's browser connects to no other one directly, as behind a strict firewall.
  const ben = await browserOf(benAccount)
  await ben.context.addInitScript(() => {
    ;(window as unknown as { RTCPeerConnection?: unknown }).RTCPeerConnection = undefined
  })
  const passed: string[] = []
  ben.page.on('websocket', (socket) => socket.on('framesent', (frame) => passed.push(String(frame.payload))))
  await ben.page.goto(`/w/${workspace}`)
  await expect(ben.editor.element('Online Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)

  await ben.editor.addElement('Person', 'Customer')
  await expect(editor.element('Customer')).toBeVisible()
  await editor.rename('Online Shop', 'Web Shop')
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  const his = (await ben.editor.element('Customer').boundingBox())!
  await ben.page.mouse.move(his.x + his.width / 2, his.y + his.height / 2, { steps: 6 })
  await expect(editor.pointerOf('Ben')).toBeVisible()
  // It went through the server's room.
  expect(passed.filter((frame) => frame.includes('"relay"')).length).toBeGreaterThan(0)
  await expect(editor.errors).toHaveCount(0)
  await expect(ben.editor.errors).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J19 With a server, an old share link leads Home', async ({ page, server, consoleErrors }) => {
  test.skip(!server, 'Without a server a link is how people work together.')
  await page.goto(`/s/${'a'.repeat(22)}`)
  await expect(page).not.toHaveURL(/\/s\//)
  await expect(page.getByRole('heading', { name: 'Join a shared workspace' })).toHaveCount(0)
  await expect(new Home(page).heading).toHaveText('Home')
  expect(consoleErrors).toEqual([])
})
