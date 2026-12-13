import { test, expect } from './fixtures.ts'

// J156 A phone keeps its room for the diagram: docs/journeys.md#j156-a-phone-keeps-its-room-for-the-diagram
test('J156 On a phone "does not fit" is not said again on a diagram the user moved, until Fit is pressed; the title row is solid', async ({ editor, page, consoleErrors }) => {
  test.skip(test.info().project.name !== 'phone', 'A phone\'s journey')
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
  await expect(editor.element('Web Shop')).toBeVisible()

  // The whole does not fit: said as it opens; a pan of the user's own takes it away.
  const notAll = page.getByRole('status').filter({ hasText: 'The whole diagram does not fit this screen' })
  await expect(notAll).toBeVisible()
  await editor.fingerPan({ x: -60, y: -40 })
  await expect(notAll).toBeHidden()
  // Another view and back: the camera fits this diagram again, and the note is no news here.
  await editor.views.filter({ hasText: 'Deployment' }).tap()
  await editor.views.filter({ hasText: 'Structure' }).tap()
  await expect(editor.element('Web Shop')).toBeVisible()
  await expect(notAll).toBeHidden()
  // Fit pressed: it is said again, the answer to the press.
  await page.getByRole('button', { name: 'Fit to screen' }).tap()
  await expect(notAll).toBeVisible()

  // The title row lies over the cards panned under it on paper of its own, nothing printing through.
  const ground = await page.locator('.view-title-panel').evaluate((row) => getComputedStyle(row).backgroundColor)
  expect(ground).not.toMatch(/\/ 0\.\d+\)|, 0\.\d+\)$/)
  expect(consoleErrors).toEqual([])
})
