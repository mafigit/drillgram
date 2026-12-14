import { test, expect } from './fixtures.ts'

// J170 A theme kept on Home: docs/journeys.md#j170-a-theme-kept-on-home
test('J170 Home is drawn in the theme chosen, after a reload too', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const light = await ground()
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Dark', exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  const dark = await ground()
  expect(dark).not.toBe(light)

  // Home, opened anew: no header there to put the theme on the page.
  await page.goto('/')
  await expect(page.getByRole('list', { name: 'Recent', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('list', { name: 'Recent', exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect.poll(ground).toBe(dark)
  expect(consoleErrors).toEqual([])
})
