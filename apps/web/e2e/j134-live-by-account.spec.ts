import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J134 Work together by account: docs/journeys.md#j134-work-together-by-account
// With a server, working together is by account (#86): who opens a workspace they are a member
// of is in it with everybody else who has it open. No link, no name to type, no host.

// What the browsers said to each other is kept of a journey that fails, or whose direct way was silent (support/said.ts).
test.use({ keepsWhatWasSaid: true })

test('J134 Members who open a workspace are in it together, as their accounts', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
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
  // Ben's browser writes his change to the server's log itself, as his; Cleo may have it from him before the server does.
  const benId = ((await (await ben.page.request.get('/api/me')).json()) as { id: string }).id
  let log!: { head: number; entries: { by: string; entry: unknown }[] }
  const whoAdded = async () => {
    log = (await (await ben.page.request.get(`/api/workspaces/${workspace}/log`)).json()) as typeof log
    return log.entries.filter((kept) => JSON.stringify(kept.entry).includes('"Customer"')).map((kept) => kept.by)
  }
  await expect.poll(whoAdded).toEqual([benId])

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

test('J134 Who selects a card shows the others whose selection it is, in their colour', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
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

test('J134 Two changes made at the same moment are both kept, however late the word on them comes', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there are no accounts: the app shares by a link (J19).')
  // The room's word on what the log kept comes late to Ada, as on a slow network: held back here
  // until the journey lets it go. What Ben's browser says itself is not.
  const held: (() => void)[] = []
  let holding = false
  await page.routeWebSocket(/\/api\/workspaces\/[^/]+\/live$/, (socket) => {
    socket.connectToServer().onMessage((message) => {
      if (holding && (JSON.parse(message.toString()) as { type?: string }).type === 'kept') held.push(() => socket.send(message))
      else socket.send(message)
    })
  })
  const benAccount = await newAccount('Ben')
  await editor.open()
  await expect(editor.canvas).toBeVisible()
  const workspace = new URL(page.url()).pathname.split('/')[2]!
  await editor.addMember(benAccount.email, 'Editor')
  await page.keyboard.press('Escape')
  await editor.addElement('Software System', 'Web Shop')
  await editor.waitUntilSaved()
  const ben = await browserOf(benAccount)
  await ben.page.goto(`/w/${workspace}`)
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)
  // The two browsers have found their way to each other: Ada sees what Ben selects.
  await ben.editor.element('Web Shop').click()
  await expect(editor.selectionOf('Ben')).toHaveAccessibleName('Selected by Ben: Web Shop', { timeout: 15_000 })
  await ben.page.keyboard.press('Escape')

  // Ben's request is slow: it reaches the server just before Ada's.
  const log = `**/api/workspaces/${workspace}/log*`
  let sendBens = () => {}
  const bensMay = new Promise<void>((resolve) => (sendBens = resolve))
  let bensHead = (_: number) => {}
  const bensKept = new Promise<number>((resolve) => (bensHead = resolve))
  await ben.page.route(log, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await bensMay
    const response = await route.fetch()
    bensHead(((await response.json()) as { head: number }).head)
    await route.fulfill({ response })
  })
  const refused: number[] = []
  await page.route(log, async (route) => {
    if (route.request().method() === 'POST') {
      sendBens()
      await bensKept
      const response = await route.fetch()
      if (!response.ok()) refused.push(response.status())
      return route.fulfill({ response })
    }
    const response = await route.fetch()
    // Ada's change was refused, for Ben's came first: while she reads what the log has, the room's word on it comes.
    if (refused.length === 1 && holding) {
      holding = false
      for (const say of held.splice(0)) say()
      const head = await bensKept
      await expect.poll(() => page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { after?: number }).after, `drillgram.outbox.${workspace}`)).toBe(head)
    }
    await route.fulfill({ response })
  })
  holding = true

  // Ada sees Ben's card at once, from his browser, and adds one of her own.
  await ben.editor.addElement('Software System', 'Billing')
  await expect(editor.element('Billing')).toBeVisible()
  await editor.addElement('Software System', 'Mail')
  await expect(ben.editor.element('Mail')).toBeVisible()
  await editor.waitUntilSaved()
  await ben.editor.waitUntilSaved()
  expect(refused).toEqual([409])
  for (const who of [editor, ben.editor]) {
    await expect(who.element('Billing')).toHaveCount(1)
    await expect(who.element('Mail')).toHaveCount(1)
    await expect(who.errors).toHaveCount(0)
  }
  // On the server too.
  await page.unroute(log)
  await page.reload()
  await expect(editor.element('Billing')).toHaveCount(1)
  await expect(editor.element('Mail')).toHaveCount(1)
  // The refused request is in the browser's console; nothing else is.
  expect(consoleErrors.filter((text) => !text.includes('409'))).toEqual([])
})

test('J134 A change of somebody who may only look by now is taken back and said so, though the network fails in between', async ({ page, editor, browserOf, newAccount, server }) => {
  test.skip(!server, 'Without a server there are no accounts: the app shares by a link (J19).')
  const benAccount = await newAccount('Ben')
  await editor.open()
  await expect(editor.canvas).toBeVisible()
  const workspace = new URL(page.url()).pathname.split('/')[2]!
  await editor.addElement('Software System', 'Web Shop')
  await editor.addMember(benAccount.email, 'Editor')
  const ben = await browserOf(benAccount)
  // The room's word on his role comes late to Ben.
  const held: (() => void)[] = []
  let holding = true
  await ben.page.routeWebSocket(/\/api\/workspaces\/[^/]+\/live$/, (socket) => {
    socket.connectToServer().onMessage((message) => {
      if (holding && (JSON.parse(message.toString()) as { type?: string }).type === 'role') held.push(() => socket.send(message))
      else socket.send(message)
    })
  })
  await ben.page.goto(`/w/${workspace}`)
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)
  await editor.shareDialog.getByRole('combobox', { name: 'Role of Ben' }).selectOption('viewer')
  await expect.poll(() => held.length).toBeGreaterThan(0)

  // His next change is refused, and the network fails as his browser reads the log to take it back.
  let failed = 0
  await ben.page.route(`**/api/workspaces/${workspace}/log*`, (route) => (route.request().method() === 'GET' && failed++ === 0 ? route.abort() : route.continue()))
  await ben.editor.addElement('Software System', 'Mail')
  await expect(ben.editor.errors.filter({ hasText: '1 of your changes was taken back' })).toContainText('Mail')
  expect(failed).toBeGreaterThan(1)
  await expect(ben.editor.element('Mail')).toHaveCount(0)
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  // Nothing waits any more, and once the word comes his editor has no tools to change anything.
  await ben.editor.waitUntilSaved()
  holding = false
  for (const say of held.splice(0)) say()
  await expect(ben.editor.toolbar).toContainText('View only')
  await expect(ben.editor.element('Mail')).toHaveCount(0)
})

test('J134 What the others did while the way to the room was lost shows once it is found again', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there are no accounts: the app shares by a link (J19).')
  // The server starts anew, as with a new version of it: Ada's way into the room is closed, and
  // the next is let through only when the journey says so.
  let close = () => {}
  let entered = 0
  let open = () => {}
  let mayEnter = Promise.resolve()
  await page.routeWebSocket(/\/api\/workspaces\/[^/]+\/live$/, async (socket) => {
    await mayEnter
    entered++
    const room = socket.connectToServer()
    // The room's side goes after the page's, once all the page said is passed on: the other way round
    // a word of the app would go into a way already closing, which the browser writes to the console.
    socket.onClose(() => void room.close())
    close = () => void socket.close({ code: 1001 })
  })
  const benAccount = await newAccount('Ben')
  await editor.open()
  await expect(editor.canvas).toBeVisible()
  const workspace = new URL(page.url()).pathname.split('/')[2]!
  await editor.addMember(benAccount.email, 'Editor')
  await page.keyboard.press('Escape')
  await editor.addElement('Software System', 'Web Shop')
  await editor.waitUntilSaved()
  const ben = await browserOf(benAccount)
  await ben.page.goto(`/w/${workspace}`)
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)

  mayEnter = new Promise((resolve) => (open = resolve))
  close()
  await expect(ben.editor.people).toHaveCount(1)
  await ben.editor.addElement('Software System', 'Billing')
  await ben.editor.waitUntilSaved()
  await expect(editor.element('Billing')).toHaveCount(0)
  open()
  // Nobody does anything more: being in the room again is enough.
  await expect(editor.element('Billing')).toBeVisible()
  await expect(ben.editor.people).toHaveCount(2)
  expect(entered).toBe(2)
  expect(consoleErrors).toEqual([])
})

test('J134 A role changed while the way to the room was lost is taken up once it is found again', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there are no accounts: the app shares by a link (J19).')
  const benAccount = await newAccount('Ben')
  await editor.open()
  await expect(editor.canvas).toBeVisible()
  const workspace = new URL(page.url()).pathname.split('/')[2]!
  await editor.addElement('Software System', 'Web Shop')
  await editor.waitUntilSaved()
  await editor.addMember(benAccount.email, 'Editor')
  const ben = await browserOf(benAccount)
  // Ben's way into the room is closed, and the next is let through only when the journey says so.
  let close = () => {}
  let open = () => {}
  let mayEnter = Promise.resolve()
  await ben.page.routeWebSocket(/\/api\/workspaces\/[^/]+\/live$/, async (socket) => {
    await mayEnter
    const room = socket.connectToServer()
    socket.onClose(() => void room.close())
    close = () => void socket.close({ code: 1001 })
  })
  await ben.page.goto(`/w/${workspace}`)
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  await expect(ben.editor.people).toHaveCount(2)
  const role = editor.shareDialog.getByRole('combobox', { name: 'Role of Ben' })
  for (const [now, shown] of [['viewer', true], ['editor', false]] as const) {
    mayEnter = new Promise((resolve) => (open = resolve))
    close()
    await expect(editor.people).toHaveCount(1)
    await role.selectOption(now)
    await expect(role).toHaveValue(now)
    open()
    await expect(ben.editor.people).toHaveCount(2)
    // Nobody tells Ben but the room as he is in it again: his editor is the one of his new role.
    if (shown) await expect(ben.editor.toolbar).toContainText('View only')
    else await expect(ben.editor.toolbar).not.toContainText('View only')
    await expect(ben.editor.element('Web Shop')).toBeVisible()
  }
  await ben.editor.addElement('Software System', 'Mail')
  await expect(editor.element('Mail')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J134 Somebody taken out of the workspace while the way to the room was lost is shown out once it is found again', async ({ page, editor, browserOf, newAccount, server, consoleErrors }) => {
  test.skip(!server, 'Without a server there are no accounts: the app shares by a link (J19).')
  const benAccount = await newAccount('Ben')
  await editor.open()
  await expect(editor.canvas).toBeVisible()
  const workspace = new URL(page.url()).pathname.split('/')[2]!
  await editor.addElement('Software System', 'Web Shop')
  await editor.waitUntilSaved()
  await editor.addMember(benAccount.email, 'Editor')
  const ben = await browserOf(benAccount)
  let close = () => {}
  let open = () => {}
  let mayEnter = Promise.resolve()
  let tried = 0
  await ben.page.routeWebSocket(/\/api\/workspaces\/[^/]+\/live$/, async (socket) => {
    await mayEnter
    tried++
    const room = socket.connectToServer()
    close = () => {
      void room.close()
      void socket.close({ code: 1001 })
    }
  })
  await ben.page.goto(`/w/${workspace}`)
  await expect(ben.editor.element('Web Shop')).toBeVisible()
  await expect(editor.people).toHaveCount(2)
  mayEnter = new Promise((resolve) => (open = resolve))
  close()
  await expect(editor.people).toHaveCount(1)
  await editor.shareDialog.getByRole('button', { name: 'Remove Ben', exact: true }).click()
  await expect(editor.shareDialog.getByRole('button', { name: 'Remove Ben', exact: true })).toHaveCount(0)
  // Ben does nothing: he is told as his browser is at the door again, once.
  open()
  await expect(ben.editor.errors.filter({ hasText: 'You are no member of this workspace any more.' })).toBeVisible()
  await expect(new Home(ben.page).heading).toHaveText('Home')
  expect(tried).toBe(2)
  await expect(editor.people).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})
