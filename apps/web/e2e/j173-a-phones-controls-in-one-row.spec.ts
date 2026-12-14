import { test, expect } from './fixtures.ts'

// J173 A phone's controls in one row, a finger's size: docs/journeys.md#j173-a-phones-controls-in-one-row-a-fingers-size
test('J173 On a phone the views, the hints and the zoom are one bar; the tools and controls are a finger\'s size', async ({ editor, page, consoleErrors }) => {
  test.skip(page.viewportSize()!.width >= 640, 'A phone')
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Customer')).toBeVisible()

  // One bar: "Model views" and the zoom have the same bar around them.
  const views = page.getByRole('button', { name: 'Model views' })
  const zoomIn = page.getByRole('button', { name: 'Zoom in' })
  const barOf = (button: typeof views) => button.locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]')
  const [a, b] = [(await barOf(views).boundingBox())!, (await barOf(zoomIn).boundingBox())!]
  expect(a).toEqual(b)

  // A finger's size: the controls 44 px each way, the tools and the header's buttons 44 px high.
  const sizes = (selector: string) =>
    page.locator(selector).evaluateAll((buttons) =>
      buttons.filter((button) => (button as HTMLElement).checkVisibility()).map((button) => ({ name: button.getAttribute('aria-label') ?? button.textContent?.trim(), ...button.getBoundingClientRect().toJSON() })),
    )
  for (const button of await sizes('[data-canvas-controls] button')) {
    expect(button.width, button.name).toBeGreaterThanOrEqual(44)
    expect(button.height, button.name).toBeGreaterThanOrEqual(44)
  }
  const tools = await sizes('#diagram-tools > button, #diagram-tools > * > button')
  expect(tools.length).toBeGreaterThan(5)
  for (const button of tools) expect(button.height, button.name).toBeGreaterThanOrEqual(44)
  for (const button of await sizes('header button')) expect(button.height, button.name).toBeGreaterThanOrEqual(44)
  // The toolbar keeps to the screen.
  const toolbar = (await editor.toolbar.boundingBox())!
  expect(toolbar.x).toBeGreaterThanOrEqual(0)
  expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(page.viewportSize()!.width)

  // The key unfolded stands over the bar, clear of it.
  const fold = editor.keyPanel.getByRole('button', { name: 'Key', exact: true })
  if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.tap()
  await expect(editor.key).toBeVisible()
  const key = (await editor.keyPanel.boundingBox())!
  const bar = (await barOf(zoomIn).boundingBox())!
  expect(key.y + key.height).toBeLessThanOrEqual(bar.y)
  expect(consoleErrors).toEqual([])
})
