import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'
import { Home } from './pages/home.ts'
import { device } from './support/device.ts'

// J164 Home for coming back: docs/journeys.md#j164-home-for-coming-back
// A first visit sees what to start from. Once there is work of one's own, Recent comes first and
// the examples fold to a row; the arrows move by rows; an example says what it is in full.

const top = async (region: Locator) => (await region.boundingBox())!.y

test("J164 A first visit starts from the tiles; once there is work of one's own, Recent comes first and the rest folds", async ({ page, editor, consoleErrors }) => {
  const phone = device() === 'phone'
  if (!phone) await page.setViewportSize({ width: 1280, height: 800 })
  const home = new Home(page)
  await home.open()
  const [recent, start, courses] = [page.getByRole('region', { name: 'Recent' }), home.start, home.courses]

  // The workspace the app made for a new user says what it is for, and Recent comes after the tiles.
  await expect.poll(() => home.names(home.recent)).toEqual(['My workspace'])
  await expect(home.row(home.recent, 'My workspace')).toContainText('Ready for your first diagram')
  expect(await top(start)).toBeLessThan(await top(recent))

  // Every example, each with what it is in full, not cut off.
  const tiles = start.getByRole('button')
  await expect(tiles).toHaveCount(8)
  if (!phone) {
    await expect(start.getByRole('button', { name: /Bookshop/ })).toContainText('An online bookshop, in every C4 diagram')
    for (const about of await start.locator('[data-about]').all()) {
      expect(await about.evaluate((line) => line.scrollHeight <= line.clientHeight + 1)).toBe(true)
    }
  }

  // The arrows go by tiles and by rows.
  const boxes = await Promise.all((await tiles.all()).map((tile) => tile.boundingBox()))
  const columns = boxes.filter((box) => Math.abs(box!.y - boxes[0]!.y) < 1).length
  expect(columns).toBeGreaterThan(1)
  await tiles.first().focus()
  await page.keyboard.press('ArrowDown')
  await expect(tiles.nth(columns)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(tiles.first()).toBeFocused()

  // Work of one's own: Recent first, then the examples folded to a row, then the courses.
  await start.getByRole('button', { name: /Blank workspace/ }).click()
  await expect(editor.workspace).toContainText('Untitled')
  await page.getByRole('link', { name: 'Home' }).click()
  await expect(home.heading).toHaveText('Home')
  await expect.poll(() => home.names(home.recent)).toEqual(['Untitled', 'My workspace'])
  expect(await top(recent)).toBeLessThan(await top(start))
  expect(await top(start)).toBeLessThan(await top(courses))
  await expect(tiles).toHaveCount(5)
  const all = start.getByRole('button', { name: /All examples/ })
  await expect(all).toContainText('7 examples')
  await all.click()
  await expect(tiles).toHaveCount(8)
  await expect(start.getByRole('button', { name: /Analytics pipeline/ })).toBeVisible()
  expect(consoleErrors).toEqual([])
})
