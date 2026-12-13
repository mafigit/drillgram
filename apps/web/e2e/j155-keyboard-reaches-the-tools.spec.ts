import { test, expect } from './fixtures.ts'

// J155 The keyboard reaches the tools: docs/journeys.md#j155-the-keyboard-reaches-the-tools
test('J155 A skip link leads past the cards to the tools; the page has a main part, its heading reads as written, the search ring is whole', async ({ editor, page, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()

  // A main part a screen reader goes to, and the view's heading as it is written.
  await expect(page.getByRole('main')).toHaveCount(1)
  await expect(page.getByRole('main').getByRole('application', { name: 'Diagram canvas' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2 })).toHaveAccessibleName('System Landscape View: Overview')

  // From the header's last control, Tab comes to a link that skips the cards; it shows, and leads to the tools.
  await page.getByRole('banner').getByRole('button', { name: 'Account', exact: true }).focus()
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to the diagram tools' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('toolbar', { name: 'Diagram tools' }).locator(':focus')).toHaveCount(1)

  // The search field's ring stands inside the popover's edge, around the field and its icon.
  await page.keyboard.press('Control+k')
  const field = page.getByRole('combobox', { name: 'Search' })
  await expect(field).toBeFocused()
  const ring = await field.evaluate((input) => {
    const around = input.parentElement!
    return { own: getComputedStyle(input).outlineStyle, offset: parseFloat(getComputedStyle(around).outlineOffset), width: parseFloat(getComputedStyle(around).outlineWidth) }
  })
  expect(ring.own).toBe('none')
  expect(ring.width).toBe(2)
  expect(ring.offset).toBeLessThanOrEqual(-2)
  expect(consoleErrors).toEqual([])
})
