import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J177 Words that say what they do: docs/journeys.md#j177-words-that-say-what-they-do
test("J177 A card's menu says what each entry does, and offers what fits the card", async ({ page, editor, consoleErrors }) => {
  test.skip(page.viewportSize()!.width < 640, 'A phone has its own test below')
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.cards).toHaveCount(22)

  // A system with containers: its System Context said as a verb, and a Compose file to compare.
  await editor.openCardMenu('Web Shop')
  await expect(page.getByRole('menuitem', { name: 'Open System Context view', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Compare with Docker Compose' })).toBeVisible()
  await page.keyboard.press('Escape')
  // One without containers has nothing to compare: no Compose there.
  await editor.openCardMenu('Card Processor')
  await expect(page.getByRole('menuitem', { name: 'Open System Context view', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Compare with Docker Compose' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Open System Context view', exact: true }).click()
  await expect(editor.heading).toContainText('System Context')
  expect(consoleErrors).toEqual([])
})

test.describe('a browser the tour was never shown to', () => {
  test.use({ tour: true })

  test('J177 The welcome offers the short course by how long it takes', async ({ page, consoleErrors }) => {
    const home = new Home(page)
    await home.open()
    const welcome = page.getByRole('region', { name: 'Welcome' })
    await expect(welcome.getByRole('button', { name: 'Start the 3-minute course', exact: true })).toBeVisible()
    await expect(welcome).not.toContainText('Start How courses work')
    expect(consoleErrors).toEqual([])
  })
})

test("J177 A phone's bars say their buttons in words, its header's buttons are a finger wide, the key gives the diagram back", async ({ page, editor, consoleErrors }) => {
  test.skip(page.viewportSize()!.width >= 640, 'A phone')
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Customer')).toBeVisible()

  // Each button of the tools and of the controls has a word under its sign.
  const buttons = page.locator('#diagram-tools button:visible, [data-canvas-controls] button:visible')
  expect(await buttons.count()).toBeGreaterThan(8)
  for (const button of await buttons.all()) {
    const name = await button.getAttribute('aria-label') ?? (await button.textContent())
    const word = button.locator('.tool-word')
    await expect(word, name ?? '').toBeVisible()
    const [sign, said] = [(await button.locator('svg').first().boundingBox())!, (await word.boundingBox())!]
    expect(said.y, `${name}: the word under its sign`).toBeGreaterThanOrEqual(sign.y + sign.height - 0.5)
  }
  // The tools still keep to the screen.
  const toolbar = (await editor.toolbar.boundingBox())!
  expect(toolbar.x).toBeGreaterThanOrEqual(0)
  expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  // The row of the header's buttons: 44 px wide as well as high, and the header keeps to the screen.
  for (const button of await page.locator('[data-header-actions] button:visible').all()) {
    const box = (await button.boundingBox())!
    expect(box.width, (await button.getAttribute('aria-label')) ?? '').toBeGreaterThanOrEqual(44)
  }
  expect(await page.locator('header').evaluate((header) => header.scrollWidth <= header.clientWidth)).toBe(true)

  // The key unfolded covers cards: a touch of the diagram folds it again.
  const fold = editor.keyPanel.getByRole('button', { name: 'Key', exact: true })
  if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.tap()
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await editor.element('Customer').tap()
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  // The selected card's bar says how many of its line labels wait, in words: not a number and an arrow.
  const lines = page.getByRole('toolbar', { name: 'Selected card' }).getByRole('button', { name: /line labels?$/ })
  const shown = await lines.evaluate((button) => {
    const copy = button.cloneNode(true) as HTMLElement
    copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove())
    return copy.textContent!.replace(/\s+/g, ' ').trim()
  })
  expect(shown).toMatch(/^\d+ labels?$/)
  expect(consoleErrors).toEqual([])
})
