import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'
import { device } from './support/device.ts'

// J132 A home for one's workspaces: docs/journeys.md#j132-a-home-for-ones-workspaces
test('J132 Home lists the workspaces opened last, the starred ones, all of them and those a search finds', async ({ page, editor, server, consoleErrors }) => {
  const home = new Home(page)
  await home.open()
  // On a phone the sidebar folds to a button; elsewhere it stands beside the page.
  if (device() === 'phone') {
    await expect(home.sidebar).toHaveCount(0)
    await expect(home.menu).toBeVisible()
  } else {
    await expect(home.sidebar).toBeVisible()
    await expect(home.menu).toBeHidden()
    // Spaces are the server's (J133): without one nobody else could reach them.
    await expect(page.getByRole('button', { name: 'New space' })).toHaveCount(server ? 1 : 0)
    await expect(home.spaces).toHaveCount(0)
  }
  // Something new to start from: a blank workspace, the examples; and the courses (J159).
  await expect(home.start.getByRole('button', { name: 'Blank workspace' })).toBeVisible()
  await expect(home.start.getByRole('button', { name: /Bookshop/ })).toBeVisible()
  await expect(home.course('The C4 model')).toBeVisible()
  // The workspace a new user starts with, never opened yet: it says what it is for (J164).
  await expect(home.row(home.recent, 'My workspace')).toContainText('Ready for your first diagram')

  // Two new workspaces: each is open in the editor at once, whose top bar leads back home.
  for (const name of ['Harbour map', 'Tram network']) {
    await home.newWorkspace(name)
    await expect(editor.canvas).toBeVisible()
    await page.getByRole('link', { name: 'Home' }).click()
    await expect(home.heading).toHaveText('Home')
  }
  await expect.poll(() => home.names(home.recent)).toEqual(['Tram network', 'Harbour map', 'My workspace'])

  // The one opened last comes first.
  await home.recent.getByRole('link', { name: 'Harbour map', exact: true }).click()
  await expect(editor.workspace).toContainText('Harbour map')
  await expect(page).toHaveURL(/\/w\/[^/]+$/)
  await page.getByRole('link', { name: 'Home' }).click()
  await expect.poll(() => home.names(home.recent)).toEqual(['Harbour map', 'Tram network', 'My workspace'])
  await expect(home.row(home.recent, 'Harbour map')).toContainText('Opened just now')
  if (server) await expect(home.row(home.recent, 'Harbour map')).toContainText('Owner: You')
  else await expect(home.row(home.recent, 'Harbour map')).not.toContainText('Owner')

  // A star: pressed at once, busy while it is kept, and the workspace is a favourite.
  const star = home.star(home.recent, 'Tram network')
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  const busy = await editor.recordAttribute(star, 'aria-busy')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(busy).toEqual(['true', 'false'])
  await home.go('Favourites')
  await expect.poll(() => home.names(home.list('Favourites'))).toEqual(['Tram network'])

  // Browse: every workspace, sorted as asked, as a grid or a list, which the browser keeps.
  await home.go('Browse')
  const all = home.list('All workspaces')
  await expect.poll(() => home.names(all)).toEqual(['Harbour map', 'Tram network', 'My workspace'])
  await page.getByLabel('Sort by').selectOption('Name')
  await expect.poll(() => home.names(all)).toEqual(['Harbour map', 'My workspace', 'Tram network'])
  await page.getByLabel('Sort by').selectOption('Created')
  await expect.poll(() => home.names(all)).toEqual(['Tram network', 'Harbour map', 'My workspace'])
  const grid = page.getByRole('button', { name: 'Grid', exact: true })
  await expect(grid).toHaveAttribute('aria-pressed', 'false')
  await grid.click()
  await expect(grid).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Grid', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => home.names(all)).toHaveLength(3)
  // The owner filter is the server's alone: there is nobody else without one.
  await expect(page.getByLabel('Owner')).toHaveCount(server ? 1 : 0)

  // Search finds a workspace by part of its name, as one types.
  await home.go('Search')
  await expect(home.search).toBeFocused()
  await home.search.pressSequentially('tram')
  await expect.poll(() => home.names(home.results)).toEqual(['Tram network'])
  await home.search.fill('zzz')
  await expect(page.getByRole('status').filter({ hasText: 'No workspace has "zzz" in its name.' })).toBeVisible()

  // Home's own field finds them too.
  await home.go('Home')
  await home.search.fill('harb')
  await expect.poll(() => home.names(home.results)).toEqual(['Harbour map'])
  await home.results.getByRole('link', { name: 'Harbour map' }).click()
  await expect(editor.workspace).toContainText('Harbour map')
  expect(consoleErrors).toEqual([])
})

test('J132 The editor\'s workspace menu stars the open workspace, and a list that loads says so', async ({ page, editor, server, consoleErrors }) => {
  const home = new Home(page)
  await editor.open()
  await editor.workspace.click()
  const favourite = page.getByRole('menuitemcheckbox', { name: 'Favourite' })
  await expect(favourite).toHaveAttribute('aria-checked', 'false')
  await favourite.click()
  await editor.workspace.click()
  await expect(favourite).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: 'Home' }).click()
  await expect(home.star(home.recent, 'My workspace')).toHaveAttribute('aria-pressed', 'true')
  await home.go('Favourites')
  await expect.poll(() => home.names(home.list('Favourites'))).toEqual(['My workspace'])
  // Taken back on the row: the favourites are empty, and say how one gets there.
  await home.star(home.list('Favourites'), 'My workspace').click()
  await expect(page.getByText('Star a workspace to find it here.')).toBeVisible()

  if (server) {
    // The list waits for the server: it says it loads, and then shows what came.
    let answer: () => void = () => {}
    const held = new Promise<void>((resolve) => (answer = resolve))
    await page.route('**/api/workspaces', async (route) => {
      await held
      await route.fallback()
    })
    await page.goto('/browse')
    const all = home.list('All workspaces')
    await expect(page.getByRole('status').filter({ hasText: 'Loading your workspaces' })).toBeVisible()
    await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'true')
    answer()
    await expect.poll(() => home.names(all)).toEqual(['My workspace'])
    await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
  }
  expect(consoleErrors).toEqual([])
})

test('J132 Another user sees their own workspaces, and who owns one shared with them', async ({ page, newAccount, browserOf, server }) => {
  test.skip(!server, 'Without a server there is nobody else')
  const home = new Home(page)
  await home.open()
  await home.newWorkspace('Harbour map')
  const harbour = new URL(page.url()).pathname.split('/').at(-1)!

  const ben = await newAccount('Ben Okafor')
  const his = await browserOf(ben)
  const theirs = new Home(his.page)
  await theirs.open()
  await expect.poll(() => theirs.names(theirs.recent)).toEqual(['My workspace'])
  await theirs.go('Browse')
  await expect.poll(() => theirs.names(theirs.list('All workspaces'))).toEqual(['My workspace'])

  // Shared with him (the app has no button for it yet; the server can): he sees it, and whose it is.
  expect((await page.request.post(`/api/workspaces/${harbour}/members`, { data: { email: ben.email, role: 'viewer' } })).status()).toBe(201)
  await his.page.reload()
  const all = theirs.list('All workspaces')
  await his.page.getByLabel('Sort by').selectOption('Name')
  await expect.poll(() => theirs.names(all)).toEqual(['Harbour map', 'My workspace'])
  await expect(theirs.row(all, 'Harbour map')).toContainText('Owner: Test User')
  await expect(theirs.row(all, 'My workspace')).toContainText('Owner: You')
  await his.page.getByLabel('Owner').selectOption('You')
  await expect.poll(() => theirs.names(all)).toEqual(['My workspace'])
  await his.page.getByLabel('Owner').selectOption('Test User')
  await expect.poll(() => theirs.names(all)).toEqual(['Harbour map'])

  // His opening it is his: hers stays as it was.
  await theirs.row(all, 'Harbour map').getByRole('link').click()
  await expect(his.editor.workspace).toContainText('Harbour map')
  await home.open()
  await expect.poll(() => home.names(home.recent)).toEqual(['Harbour map', 'My workspace'])
  await expect(home.row(home.recent, 'My workspace')).toContainText('Ready for your first diagram')
})

test.describe('a browser the tour was never shown to', () => {
  test.use({ tour: true })

  test('J132 A new user lands on Home and is in their first workspace with one press, where the tour welcomes them', async ({ page, editor }) => {
    const home = new Home(page)
    await home.open()
    await expect(editor.tour).toHaveCount(0)
    await home.recent.getByRole('link', { name: 'My workspace' }).click()
    await expect(editor.tour).toBeVisible()
    await expect(editor.workspace).toContainText('My workspace')
  })
})
