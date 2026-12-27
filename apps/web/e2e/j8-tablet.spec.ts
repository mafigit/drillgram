import { test, expect } from './fixtures.ts'

// J8 Tablet: docs/journeys.md#j8-tablet
// Touch gestures need a touch device: runs on the tablet project only.
test.skip(({ hasTouch }) => !hasTouch, 'Touch journey runs on the tablet project only')

test('J8 First System Context diagram with touch gestures', async ({ page, editor, consoleErrors }) => {
  await editor.open()

  await expect(await editor.tapToAdd('Person', 'Customer')).toBeVisible()
  const shop = await editor.tapToAdd('Software System', 'Online Shop')
  await expect(shop).toBeVisible()
  await editor.dragToConnect('Customer', 'Online Shop')
  const label = page.getByRole('textbox', { name: 'Relationship label' })
  await expect(label).toBeFocused()
  await label.fill('Places orders in')
  await label.press('Enter')
  // The line is there and its form gone, before two fingers go down where that stood.
  await expect(editor.relationship('Places orders in')).toBeVisible()
  await expect(label).toHaveCount(0)

  // The page draws the zoom with its next frame, whenever that is.
  const width = async () => (await shop.boundingBox())?.width ?? 0
  const before = await width()
  expect(before).toBeGreaterThan(0)
  await editor.pinch(2)
  await expect.poll(width).toBeGreaterThan(before * 1.5)

  await page.reload()

  await expect(editor.element('Customer')).toBeVisible()
  await expect(shop).toBeVisible()
  await expect(editor.relationship('Places orders in')).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('J8 A tap selects a card and offers what can be done with it; a double tap writes on it', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
  await expect(editor.element('Web Shop')).toBeVisible()
  // The tap is the card's, not that of the buttons it shows once selected: the box stays shut, its form too.
  await editor.element('Web Shop').tap()
  await editor.expectSelected(editor.element('Web Shop'))
  await expect(editor.element('Customer')).toBeVisible()
  const form = page.getByRole('form', { name: 'Edit software system' })
  await expect(form).toHaveCount(0)
  // Fitted far out: the bar over the card has its buttons, large enough for a finger.
  await page.getByRole('toolbar', { name: 'Selected card' }).getByRole('button', { name: 'Edit' }).tap()
  await expect(form).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)

  await editor.doubleTap('Analytics')
  await expect(editor.writingOn(editor.element('Analytics')).getByRole('textbox')).toBeFocused()
  expect(consoleErrors).toEqual([])
})

test('J8 A double tap on a slow tablet still writes on the card: the second tap counts from when the page answered the first', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
  await expect(editor.element('Analytics')).toBeVisible()
  // A slow tablet: the first tap keeps the page busy for 600 ms, longer than a double tap's half second.
  await editor.doubleTap('Analytics', { busy: 600 })
  await expect(editor.writingOn(editor.element('Analytics')).getByRole('textbox')).toBeFocused()
  expect(consoleErrors).toEqual([])
})

test('J8 A tap on a card, a press elsewhere, then a tap on the card again is no double tap', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await editor.addElement('Software System', 'Shop')
  // As quick as a test goes (J113 opened a box so): the card, its own More actions, the card again.
  await editor.element('Shop').tap()
  await editor.element('Shop').getByRole('button', { name: 'More actions' }).tap()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await editor.element('Shop').tap()
  await editor.expectSelected(editor.element('Shop'))
  await expect(editor.writingOn(editor.element('Shop')).getByRole('textbox')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test('J8 Zoomed far out, the bar over a card holds its More actions: Move into… and Change kind… are a finger away', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
  await expect(editor.element('Web Shop')).toBeVisible()
  await editor.element('Web Shop').tap()
  const bar = page.getByRole('toolbar', { name: 'Selected card' })
  const more = bar.getByRole('button', { name: 'More actions' })
  await expect(more).toBeVisible()
  // A finger's size (40 px), as the bar's other buttons are, not a few px of the card's own far out.
  for (const button of await bar.getByRole('button').all()) {
    const size = await button.boundingBox()
    expect(Math.min(size?.width ?? 0, size?.height ?? 0)).toBeGreaterThanOrEqual(40)
  }
  await more.tap()
  const menu = page.getByRole('menu')
  for (const action of ['Move into…', 'Change kind…', 'Where used']) {
    const item = menu.getByRole('menuitem', { name: action, exact: true })
    await expect(item).toBeVisible()
    expect((await item.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40)
  }
  await menu.getByRole('menuitem', { name: 'Move into…', exact: true }).tap()
  await expect(page.getByRole('dialog', { name: 'Move "Web Shop" into' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await more.tap()
  await menu.getByRole('menuitem', { name: 'Change kind…', exact: true }).tap()
  await expect(page.getByRole('dialog', { name: 'Change the kind of "Web Shop"' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(consoleErrors).toEqual([])
})

test('J8 While a new line\'s form is open, the bar over the card it starts from waits: it covered the form', async ({ page, editor, consoleErrors }) => {
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
  await editor.element('Web Shop').tap()
  const bar = page.getByRole('toolbar', { name: 'Selected card' })
  await bar.getByRole('button', { name: 'Connect to…' }).tap()
  const picker = page.getByRole('dialog', { name: 'Connect "Web Shop" to' })
  await picker.getByRole('textbox', { name: 'Find a card' }).fill('Analytics')
  await picker.getByRole('textbox', { name: 'Find a card' }).press('Enter')
  const label = page.getByRole('textbox', { name: 'Relationship label' })
  await expect(label).toBeFocused()
  await expect(bar).toHaveCount(0)
  await label.fill('Reports sales to')
  await label.press('Enter')
  await expect(editor.relationship('Reports sales to')).toHaveCount(1)
  expect(consoleErrors).toEqual([])
})

test.describe('J8 The key on a tablet', () => {
  test.use({ keyOpened: false })

  test('J8 The key starts folded on a tablet in portrait, and stays as it was left', async ({ page, editor }) => {
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
    await expect(editor.element('Web Shop')).toBeVisible()
    const fold = page.getByRole('button', { name: 'Key', exact: true })
    await expect(fold).toHaveAttribute('aria-expanded', 'false')
    await expect(editor.key).toHaveCount(0)
    await fold.tap()
    await expect(editor.key).toBeVisible()
    await page.reload()
    await expect(editor.key).toBeVisible()
  })
})
