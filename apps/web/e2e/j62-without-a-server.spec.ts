import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'
import { Home } from './pages/home.ts'
import { littleRoom } from './support/storageRoom.ts'

// The site works offline through its service worker (blocked in the other journeys,
// playwright.config.ts).
test.use({ serviceWorkers: 'allow' })

// J62 The app without a server: docs/journeys.md#j62-the-app-without-a-server
test('J62 The app opens on a workspace this browser keeps, and nobody signs in', async ({ page, editor, consoleErrors }) => {
  const asked: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) asked.push(request.url())
  })

  await editor.open()
  await expect(editor.workspace).toContainText('My workspace')
  await expect(editor.title).toHaveText('Overview')
  await expect(page.getByRole('button', { name: 'Account' })).toHaveCount(0)
  // Where the account was: the diagrams are in this browser and nowhere else.
  await editor.aboutSite()
  const about = page.getByRole('dialog', { name: 'About this site' })
  await expect(about).toContainText('Kept in this browser')
  await expect(about).toContainText('Export what you want to keep')
  await page.keyboard.press('Escape')

  await editor.addElement('Person', 'Customer')
  await editor.addElement('Software System', 'Online Shop')
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await editor.undo()
  await expect(editor.relationships).toHaveCount(0)

  // The cards, the change log and the place in it are still there.
  await page.reload()
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Online Shop')).toBeVisible()
  await expect(editor.relationships).toHaveCount(0)
  await editor.redo()
  await expect(editor.relationship('Places orders in')).toBeVisible()

  // There is nobody to sign in and there are no users: both addresses lead to the diagrams,
  // Home (J132).
  const home = new Home(page)
  await page.goto('/login')
  await expect(home.recent).toContainText('My workspace')
  await page.goto('/users')
  await expect(home.recent).toContainText('My workspace')

  expect(asked).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('J62 Without a connection the diagrams are there and can be changed', async ({ page, context, editor }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.waitForServiceWorker()

  await context.setOffline(true)
  await page.reload()
  await expect(editor.element('Customer')).toBeVisible()
  await editor.addElement('Software System', 'Billing')
  await page.reload()
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Billing')).toBeVisible()
})

test('J62 A change in a tab that has not seen what another tab did is not kept, and the app says so', async ({ page, context, editor }) => {
  await editor.open()
  await editor.addElement('Software System', 'Online Shop')

  const tab = await context.newPage()
  const other = new DiagramEditor(tab)
  await other.open()
  await expect(other.element('Online Shop')).toBeVisible()
  await other.addElement('Software System', 'Billing')

  await page.bringToFront()
  await editor.addElement('Software System', 'Mail')
  await expect(editor.errors).toContainText('This workspace was changed somewhere else')
  await expect(editor.element('Billing')).toBeVisible()
  await expect(editor.element('Mail')).toHaveCount(0)

  // From there on it works as ever.
  await editor.addElement('Software System', 'Mail')
  await expect(editor.element('Mail')).toBeVisible()
})

test('J62 When the browser has no room left the app says so, keeps what is on screen, and saves it once there is room', async ({ page, editor, baseURL }) => {
  const room = await littleRoom(page, baseURL!)
  await editor.open()
  await editor.addElement('Person', 'Customer')
  await editor.waitUntilSaved()

  await room.useUp()
  const notSaved = editor.errors.filter({ hasText: 'This browser could not write your last' })
  await editor.addElement('Software System', 'Online Shop')
  await expect(notSaved).toContainText('your last change to its storage. It is tried again.')
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Online Shop')).toBeVisible()

  // The page is loaded anew while there is still no room: what was saved is there, and what was not.
  await page.reload()
  await expect(editor.element('Customer')).toBeVisible()
  await expect(editor.element('Online Shop')).toBeVisible()
  await editor.connect('Customer', 'Online Shop', 'Places orders in')
  await expect(editor.relationship('Places orders in')).toBeVisible()
  // Nothing else on the page says that the work is not saved: the card stays, through further changes
  // and for as long as it is so.
  await page.clock.fastForward(60_000)
  await editor.rename('Customer', 'Reader')
  await expect(notSaved).toContainText('your last changes to its storage. They are tried again.')

  // Room again: the page saves by itself, with nothing pressed, and says no more that it could not. It
  // tries at most 15 s apart.
  await room.free()
  await page.clock.fastForward(15_000)
  await editor.waitUntilSaved()
  await expect(notSaved).toHaveCount(0)
  await page.reload()
  await expect(editor.relationship('Places orders in')).toBeVisible()
  await expect(editor.element('Reader')).toHaveCount(1)
  await expect(editor.element('Online Shop')).toHaveCount(1)
  await expect(editor.errors).toHaveCount(0)
})

test('J62 The site says who runs it and what happens to data', async ({ page, context, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Person', 'Customer')

  await editor.aboutSite()
  await page.getByRole('dialog', { name: 'About this site' }).getByRole('link', { name: 'Imprint' }).click()
  await expect(page).toHaveURL(/\/imprint\.html$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Imprint / Impressum')
  await expect(page.getByText('Angaben gemäß § 5 DDG')).toBeVisible()

  await page.getByRole('link', { name: 'Privacy Policy / Datenschutzerklärung' }).click()
  await expect(page).toHaveURL(/\/privacy\.html$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy Policy / Datenschutzerklärung')
  await expect(page.getByRole('heading', { name: 'Datenschutzerklärung', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Imprint / Impressum' }).click()
  await expect(page).toHaveURL(/\/imprint\.html$/)

  await page.getByRole('link', { name: 'Back to Drillgram' }).click()
  // Home (J132), and the workspace from there.
  await new Home(page).recent.getByRole('link', { name: 'My workspace' }).click()
  await expect(editor.element('Customer')).toBeVisible()
  // The way from the app is short: the same link is one press away again.
  await editor.aboutSite()
  await expect(page.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy.html')
  // The libraries the app is built on are credited here.
  await expect(page.getByRole('link', { name: 'Third-party notices' })).toHaveAttribute('href', '/THIRD-PARTY-NOTICES.txt')
  expect(consoleErrors).toEqual([])

  // The service worker answers an address that is no file with the app. These two are files,
  // and they are there without a connection too.
  await editor.waitForServiceWorker()
  // The notices are a file of the site too, not an address the app answers.
  await page.goto('/THIRD-PARTY-NOTICES.txt')
  await expect(page.locator('body')).toContainText('reka-ui')
  await expect(page.locator('body')).not.toContainText('@xyflow/')
  // The layout engine is compiled: the crates in it are named as well.
  await expect(page.locator('body')).toContainText(/serde_json \d+\.\d+\.\d+ \(MIT OR Apache-2\.0\)/)
  await context.setOffline(true)
  await page.goto('/imprint.html')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Imprint / Impressum')
  await page.goto('/privacy.html')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy Policy / Datenschutzerklärung')
})
