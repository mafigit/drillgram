import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures.ts'

/** What a control shows on the screen in words: text hidden from sight (kept for its width) is not said. */
const shownWords = (control: Locator) => control.evaluate((element: HTMLElement) => element.innerText.replace(/\s+/g, ' ').trim())

/** The colour a control's text is drawn in. */
const inkOf = (control: Locator) => control.evaluate((element: HTMLElement) => getComputedStyle(element).color)

/** Px between a control's sign and its word, side by side. */
const gapInside = (control: Locator) =>
  control.evaluate((element: HTMLElement) => {
    const sign = element.querySelector('svg')!.getBoundingClientRect()
    const word = [...element.querySelectorAll('span')].find((span) => span.innerText.trim() !== '')!.getBoundingClientRect()
    return word.left - sign.right
  })

// J154 One bar for a selected card, and a record that says its name: docs/journeys.md#j154-one-bar-for-a-selected-card-and-a-record-that-says-its-name
test('J154 The header says History, Comments and Decisions as one record; a card far out has one bar; menus are grouped and plain', async ({ editor, page, consoleErrors, hasTouch }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Web Shop')).toBeVisible()

  // The record: its three doors side by side in one group, each saying its name in words.
  const record = page.getByRole('banner').getByRole('group', { name: 'Record' })
  await expect(record.getByRole('button')).toHaveText(['History', 'Comments', 'Decisions'])
  // Arrange's word stands clear of its sign.
  expect(await gapInside(page.getByRole('button', { name: 'Arrange' }))).toBeGreaterThanOrEqual(4)
  // The count of hints shows what its name says, no empty room beside the bulb.
  const hints = page.getByRole('banner').getByRole('button', { name: /hint/i })
  await expect(hints).toBeVisible()
  expect(await shownWords(hints)).toBe(await hints.getAttribute('aria-label'))

  // Nothing selected: Delete waits in the tools, not in red, a gap between it and Group.
  const del = editor.toolbarDelete
  const group = editor.toolbar.getByRole('button', { name: 'Group', exact: true })
  await expect(del).toBeDisabled()
  const [restingInk, groupInk] = [await inkOf(del), await inkOf(group)]
  expect(restingInk).toBe(groupInk)
  const [g, d] = [(await group.boundingBox())!, (await del.boundingBox())!]
  expect(d.x - (g.x + g.width), 'room before Delete').toBeGreaterThanOrEqual(8)

  // A right-click on the canvas offers to add a box in plain words.
  const empty = await editor.canvasPoint(0.97, 0.5)
  await editor.openQuickMenu(empty)
  await expect(editor.quickMenu.getByRole('menuitem').first()).toHaveText(/^Add [a-z]+( [a-z]+)*$/)
  await page.keyboard.press('Escape')

  // Far out, a selected card has one bar: its own chip of tools waits until the pointer is on the
  // card, and the bar's "More" has what the chip had besides.
  await editor.fitToScreen()
  await expect(editor.canvas.locator('.vue-flow.is-far')).toHaveCount(1)
  // A box with parts says so in ink: green was the Infrastructure Node's.
  expect(await inkOf(editor.openButton('Web Shop'))).toBe(await inkOf(page.locator('body')))
  await editor.element('Analytics').click()
  const bar = editor.selectedCardToolbar
  await expect(bar.getByRole('button', { name: 'Edit' })).toBeVisible()
  // With a mouse its own chip waits for the pointer; a finger has no hover to bring it back, so on
  // a touch screen the chip stays (a tap on it fell through to the canvas otherwise).
  await page.mouse.move(5, 450)
  const own = editor.element('Analytics').getByRole('button', { name: 'Colour' })
  if (hasTouch) await expect(own).toBeVisible()
  else await expect(own).toBeHidden()
  await bar.getByRole('button', { name: 'More actions' }).click()
  const menu = page.getByRole('menu')
  await expect(menu.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Colour…' })).toBeVisible()
  // Grouped: what is of this view, what is of the model, the record.
  await expect(menu.getByRole('group')).toHaveCount(3)
  await expect(menu.getByRole('group', { name: 'The record' }).getByRole('menuitem')).toHaveText(['Record decision'])
  // Its colours from there, at a size a pointer finds far out.
  await menu.getByRole('menuitem', { name: 'Colour…' }).click()
  const swatch = page.getByRole('group', { name: 'Colours' }).getByRole('button').first()
  await expect(swatch).toBeVisible()
  expect((await swatch.boundingBox())!.width).toBeGreaterThanOrEqual(16)
  await page.keyboard.press('Escape')

  // A selected card's Delete is red, ready.
  await editor.element('Analytics').click()
  expect(await inkOf(del)).not.toBe(restingInk)

  // The keys say what Ctrl+D does: it duplicates.
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click()
  await expect(page.getByRole('list', { name: 'Keyboard shortcuts' })).toContainText('Duplicate the selection')
  expect(consoleErrors).toEqual([])
})
