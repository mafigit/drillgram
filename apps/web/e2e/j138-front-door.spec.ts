import { test as base, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'
import { frontDoor } from './support/frontDoor.ts'
import type { FrontDoor } from './support/frontDoor.ts'

// J138 Signed in again at the front door: docs/journeys.md#j138-signed-in-again-at-the-front-door
const test = base.extend<{ door: FrontDoor }>({
  door: async ({ baseURL }, use) => {
    const door = await frontDoor(baseURL!)
    await use(door)
    await door.close()
  },
})

// The app's copy in the browser is its service worker: reliable only in Chromium (spike #1).
test.skip(({ browserName }) => browserName !== 'chromium', 'Service-worker journeys run in Chromium only')
test.skip(({ server }) => !server, 'A front door that signs in stands in front of a server')
test.use({ serviceWorkers: 'allow' })

/**
 * What the browser notes while the front door sends the app's requests to its sign-in: the
 * room of the workspace (a WebSocket, J134) that it does not let through. Nothing else.
 */
const doorClosed = (text: string) => /WebSocket connection to '.*\/signal\/.*' failed/.test(text)

test('J138 A link opens the workspace when the front door signed out, and the app says when its sign-in ran out', async ({ page, editor, door, consoleErrors }) => {
  const home = new Home(page)

  // 1. Through the front door, which signs in at its SSO first.
  await page.goto(`${door.url}/`)
  await expect(home.heading).toHaveText('Home')
  expect(door.signIns).toBe(1)
  await home.recent.getByRole('link').first().click()
  await page.waitForURL(/\/w\/[^/]+/)
  await expect(editor.title).toHaveText('Overview')
  const link = page.url()
  // The browser keeps its copy of the app, which answers this page from now on.
  await editor.waitForServiceWorker()
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  await expect(editor.title).toHaveText('Overview')

  // 2. The front door's sign-in runs out; the link to the workspace passes it, and signs in again.
  door.end()
  await page.goto(link)
  await expect(editor.title).toHaveText('Overview')
  await expect(page.getByText('The server does not answer')).toHaveCount(0)
  expect(door.signIns).toBe(2)

  // 3. It runs out while the workspace is open: a change says so, and is kept for the next sign-in.
  door.end()
  await editor.addElement('Software System', 'Online Shop')
  await expect(page.getByRole('alert').filter({ hasText: 'Your sign-in has run out' })).toContainText('kept in this browser')
  await expect(page.getByRole('alert').filter({ hasText: 'The server does not answer' })).toHaveCount(0)
  await page.reload()
  await expect(editor.element('Online Shop')).toBeVisible()
  expect(door.signIns).toBe(3)
  // Written to the server: another load shows it from there.
  await page.reload()
  await expect(editor.element('Online Shop')).toBeVisible()

  // 4. It runs out again: Home says so, and signs in again at a press.
  door.end()
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page.getByRole('heading', { name: 'Your sign-in has run out' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign in again' }).click()
  await expect(home.heading).toHaveText('Home')
  await expect(home.recent.getByRole('link').first()).toBeVisible()
  expect(door.signIns).toBe(4)

  expect(consoleErrors.filter((text) => !doorClosed(text))).toEqual([])
})

test('J138 While changes wait for the sign-in a card says so, with the way to sign in, until they are written', async ({ page, editor, door }) => {
  const home = new Home(page)
  const noAnswer = editor.errors.filter({ hasText: 'The server does not answer' })
  const signedOut = editor.errors.filter({ hasText: 'Your sign-in has run out' })
  await page.goto(`${door.url}/`)
  await home.recent.getByRole('link').first().click()
  await expect(editor.title).toHaveText('Overview')

  // An outage first, which another word follows: the server is back, and the front door signed out meanwhile.
  door.silence(true)
  await editor.addElement('Software System', 'Online Shop')
  await expect(noAnswer).toContainText('Your change is kept in this browser')
  await editor.addElement('Software System', 'Billing')
  await expect(noAnswer).toContainText('Your changes are kept in this browser')
  door.end()
  door.silence(false)
  await page.clock.fastForward(15_000)
  await expect(signedOut).toContainText('your changes are kept in this browser')
  await expect(noAnswer).toHaveCount(0)
  // The other way round: an outage while the sign-in is over, and its end.
  door.silence(true)
  await page.clock.fastForward(15_000)
  await expect(noAnswer).toHaveCount(1)
  await expect(signedOut).toHaveCount(0)
  door.silence(false)
  await page.clock.fastForward(15_000)
  await expect(signedOut).toHaveCount(1)
  await expect(noAnswer).toHaveCount(0)

  // Nothing else on the page says that the work is not saved.
  await page.clock.fastForward(60_000)
  await editor.addElement('Software System', 'Mail')
  await expect(signedOut).toHaveCount(1)
  await expect(signedOut.getByRole('button', { name: 'Sign in again' })).toBeVisible()

  // Signed in again in another tab: this one writes what waits by itself, and says no more.
  const tab = await page.context().newPage()
  await tab.goto(`${door.url}/`)
  await expect(new Home(tab).heading).toHaveText('Home')
  await tab.close()
  await page.clock.fastForward(15_000)
  await editor.waitUntilSaved()
  await expect(editor.errors).toHaveCount(0)

  // Or by the card itself, after another change and long after it came.
  door.end()
  const signIns = door.signIns
  await editor.addElement('Person', 'Customer')
  await expect(signedOut).toContainText('your change is kept in this browser')
  await editor.addElement('Person', 'Clerk')
  await expect(editor.element('Clerk')).toBeVisible()
  await page.clock.fastForward(60_000)
  await signedOut.getByRole('button', { name: 'Sign in again' }).click()
  await expect.poll(() => door.signIns).toBe(signIns + 1)
  await expect(editor.element('Customer')).toBeVisible()
  await editor.waitUntilSaved()
  await expect(editor.errors).toHaveCount(0)
  await page.reload()
  for (const name of ['Online Shop', 'Billing', 'Mail', 'Customer', 'Clerk']) await expect(editor.element(name)).toHaveCount(1)
})
