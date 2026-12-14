import { test, expect } from './fixtures.ts'

/** The boxes of the labels of the selected card's lines, as they are drawn: those its selection brought out. */
const ownLabels = (page: import('@playwright/test').Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.edge-label.is-lit .vue-flow__edge-textwrapper')]
      .map((label) => label.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0)
      .map((box) => ({ x: box.x, y: box.y, width: box.width, height: box.height })),
  )

type Box = { x: number; y: number; width: number; height: number }
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

// J169 One set of actions for a selected card, and a key that folds on a desktop: docs/journeys.md#j169-one-set-of-actions-for-a-selected-card-and-a-key-that-folds-on-a-desktop
test('J169 Far out a selected card has one set of actions, clear of its lines\' labels, Delete among them; the key folds on a desktop', async ({ editor, page, consoleErrors }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()
  await editor.fitToScreen()
  await expect(editor.canvas.locator('.vue-flow.is-far')).toHaveCount(1)

  // Selected, the pointer still on it: the bar over it, the card's own chip waiting.
  await editor.element('Web Shop').click()
  const bar = editor.selectedCardToolbar
  await expect(bar.getByRole('button', { name: 'Edit' })).toBeVisible()
  await expect(editor.element('Web Shop').getByRole('button', { name: 'Edit' })).toBeHidden()
  await expect(editor.element('Web Shop').getByRole('button', { name: 'More actions' })).toBeHidden()

  // The bar lies over none of the labels the card's selection brought out.
  await expect.poll(async () => (await ownLabels(page)).length).toBeGreaterThan(0)
  await expect
    .poll(async () => {
      const placed = (await bar.boundingBox())!
      return (await ownLabels(page)).filter((label) => overlap(placed, label)).length
    })
    .toBe(0)

  // Its "More actions" deletes the card, as every other way to act on it does; undo brings it back.
  await bar.getByRole('button', { name: 'More actions' }).click()
  const thisCard = page.getByRole('menu').getByRole('group', { name: 'This card' }).getByRole('menuitem')
  await expect(thisCard.last()).toHaveText('Delete')
  await thisCard.last().click()
  // A box with parts and views asks first, as the toolbar's Delete does (J88).
  await page.getByRole('dialog', { name: 'Delete "Web Shop"?' }).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(editor.element('Web Shop')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(editor.element('Web Shop')).toBeVisible()

  // The key folds into its name on a desktop too, and stays so.
  const fold = editor.keyPanel.getByRole('button', { name: 'Key', exact: true })
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await expect(editor.key).toBeVisible()
  await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await expect(editor.key).toHaveCount(0)
  await page.reload()
  await expect(editor.element('Web Shop')).toBeVisible()
  await expect(editor.keyPanel.getByRole('button', { name: 'Key', exact: true })).toHaveAttribute('aria-expanded', 'false')
  await expect(editor.key).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})
