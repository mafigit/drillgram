import { test, expect } from './fixtures.ts'
import type { Locator, Page } from '@playwright/test'

// J158 Small screens keep their room: docs/journeys.md#j158-small-screens-keep-their-room
// The audit of 2026-12-13: at 320 px the tool bar ran 17 px off the screen and Delete was cut; on a
// low screen the key's toggle was 16 px high and the minimap took a quarter of the canvas.

/** Whether the whole of a thing lies on the screen. */
async function onScreen(page: Page, thing: Locator): Promise<boolean> {
  const box = await thing.boundingBox()
  const { width, height } = page.viewportSize()!
  return !!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 0.5 && box.y + box.height <= height + 0.5
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

// The key as a browser that never touched it shows it this narrow: folded. Unfolded on a phone it
// stands over the zoom's row and covers a good part of so small a canvas (J173).
test.describe('the key folded', () => {
test.use({ keyOpened: false })
test('J158 At 320 px wide the tool bars keep to the screen and nothing scrolls sideways', async ({ page, editor, hasTouch, consoleErrors }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await editor.open()
  const example = page.getByRole('button', { name: 'Open the bookshop example' })
  await (hasTouch ? example.tap() : example.click())
  await expect(editor.element('Web Shop')).toBeVisible()

  // The tool bar, all its buttons on the screen, Delete too; still a fingertip's 24 px each.
  const tools = page.getByRole('toolbar', { name: 'Diagram tools' })
  expect(await sideways(page)).toBeLessThanOrEqual(0)
  expect(await onScreen(page, tools)).toBe(true)
  for (const button of await tools.getByRole('button').all()) {
    expect(await onScreen(page, button), await button.getAttribute('aria-label') ?? '').toBe(true)
    expect((await button.boundingBox())!.width).toBeGreaterThanOrEqual(24)
  }
  await expect(tools.getByRole('button', { name: 'Delete' })).toBeInViewport({ ratio: 1 })

  // A card selected: its bar, which takes the tool bar's row on a phone, keeps to the screen too.
  await (hasTouch ? editor.element('Customer').tap() : editor.element('Customer').click())
  const bar = page.getByRole('toolbar', { name: 'Selected card' })
  await expect(bar).toBeVisible()
  expect(await onScreen(page, bar)).toBe(true)
  expect(await sideways(page)).toBeLessThanOrEqual(0)
  expect(consoleErrors).toEqual([])
})
})

test('J158 On a low screen the key folds behind a toggle a finger can take, and the minimap gives the canvas its room', async ({ page, editor, hasTouch, consoleErrors }) => {
  // A phone held sideways, or a laptop at 200 % zoom: under 500 px high.
  await page.setViewportSize({ width: 844, height: 390 })
  await editor.open()
  const example = page.getByRole('button', { name: 'Open the bookshop example' })
  await (hasTouch ? example.tap() : example.click())
  await expect(editor.element('Web Shop')).toBeVisible()

  const toggle = page.getByRole('region', { name: 'Key' }).getByRole('button', { name: 'Key' })
  await expect(toggle).toBeVisible()
  const box = (await toggle.boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(24)
  expect(box.width).toBeGreaterThanOrEqual(24)
  // It takes the press: open or folded as it was last left (kept in the browser), a press turns it over.
  const was = await toggle.getAttribute('aria-expanded')
  await (hasTouch ? toggle.tap() : toggle.click())
  await expect(toggle).toHaveAttribute('aria-expanded', was === 'true' ? 'false' : 'true')
  // The minimap, a quarter of a canvas this low, waits for a taller screen.
  await expect(page.getByLabel('Minimap')).toBeHidden()

  // As soon as the screen is 500 px high, where the diagram still does not fit, it is back.
  await page.setViewportSize({ width: 900, height: 560 })
  await expect(page.getByLabel('Minimap')).toBeVisible()
  expect(consoleErrors).toEqual([])
})
