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
