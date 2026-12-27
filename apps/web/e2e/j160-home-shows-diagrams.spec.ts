import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J160 Home shows diagrams: docs/journeys.md#j160-home-shows-diagrams
// What the app is, in its own words and pictures: the tagline, the examples as the diagrams they
// are, the workspaces opened in this browser as their Overview, and the tiles one Tab stop.

test('J160 Home says what the app is, and shows the examples and the workspaces as diagrams', async ({ page, consoleErrors }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const home = new Home(page)
  await home.open()

  // The tagline is on Home, and its headings stay at the size of the app's chrome.
  await expect(page.getByText('Architecture diagrams you can drill into.')).toBeVisible()
  expect(await home.heading.evaluate((element) => getComputedStyle(element).fontSize)).toBe('16px')

  // Every tile to start from is in sight: none waits past the edge of a row that scrolls sideways.
  const tiles = home.start.getByRole('button')
  for (const tile of await tiles.all()) await expect(tile).toBeInViewport({ ratio: 1 })
  // An example shows its diagram and says what it is.
  const bookshop = home.start.getByRole('button', { name: /Bookshop/ })
  await expect(bookshop.getByRole('img', { name: 'Bookshop: its Overview' })).toBeVisible()
  await expect(bookshop).toContainText('An online bookshop, in every C4 diagram')

  // The tiles are one stop of the keyboard: the arrows go from tile to tile, Tab goes on past them.
  const blank = home.start.getByRole('button', { name: /Blank workspace/ })
  await blank.focus()
  await page.keyboard.press('ArrowRight')
  await expect(bookshop).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(blank).toBeFocused()
  await page.keyboard.press('Tab')
  expect(await home.start.evaluate((region) => region.contains(document.activeElement))).toBe(false)
  await page.keyboard.press('Shift+Tab')
  await expect(blank).toBeFocused()

  // A workspace opened in this browser shows its Overview on Home; one never opened, the canvas alone.
  await bookshop.click()
  await expect(page.getByRole('button', { name: /^Workspace: / })).toContainText('Bookshop')
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(home.heading).toHaveText('Home')
  await expect(home.row(home.recent, 'Bookshop').getByRole('img', { name: 'Bookshop: its Overview' })).toBeVisible()
  await expect(home.row(home.recent, 'My workspace').getByRole('img')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test.describe('a browser the tour was never shown to', () => {
  test.use({ tour: true })

  test('J160 A first visit is welcomed on Home with the tour and the short course, until it is put away', async ({ page, editor }) => {
    const home = new Home(page)
    await home.open()
    const welcome = page.getByRole('region', { name: 'Welcome' })
    // What to do first (J166): the tagline is the sidebar's.
    await expect(welcome).toContainText('New here?')
    await expect(welcome.getByRole('button', { name: 'Start the 3-minute course' })).toBeVisible()
    // Put away, it stays away.
    await welcome.getByRole('button', { name: 'Not now' }).click()
    await expect(welcome).toHaveCount(0)
    await page.reload()
    // The welcome comes with the workspaces, once they are read: with them there, it is not on its way.
    await expect(home.row(home.recent, 'My workspace')).toBeVisible()
    await expect(welcome).toHaveCount(0)
  })

  test('J160 "Take the tour" on Home starts the tour', async ({ page, editor }) => {
    const home = new Home(page)
    await home.open()
    await page.getByRole('region', { name: 'Welcome' }).getByRole('button', { name: 'Take the tour' }).click()
    await expect(editor.tour).toBeVisible()
  })
})

test('J160 A browser that has seen the tour is not welcomed again', async ({ page }) => {
  const home = new Home(page)
  await home.open()
  // Where the welcome comes, it comes with the workspaces, once they are read.
  await expect(home.row(home.recent, 'My workspace')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Welcome' })).toHaveCount(0)
})
