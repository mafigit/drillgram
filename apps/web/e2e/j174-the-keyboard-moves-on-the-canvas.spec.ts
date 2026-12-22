import { test, expect } from './fixtures.ts'
import type { Page } from '@playwright/test'

// J174 The keyboard moves on the canvas: docs/journeys.md#j174-the-keyboard-moves-on-the-canvas
// The critique of 2026-12-14 (F8): 45 stops of Tab before "Add shape", no arrow keys, and Tab from
// a selected card did not reach the bar over it.

/** What has the keyboard's focus on the canvas: a card's name, a line's name, or null. */
const onCanvas = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement?.closest('.vue-flow__node, .vue-flow__edge')
    return at ? { what: at.matches('.vue-flow__node') ? 'card' : 'line', name: at.getAttribute('aria-label') ?? '' } : null
  })

/** Where a card stands on the screen, its middle. */
const middleOf = async (page: Page, name: string) => {
  const box = (await page.getByRole('application', { name: 'Diagram canvas' }).getByRole('group', { name, exact: true }).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

test.describe('with a keyboard', () => {
  test.beforeEach(({ hasTouch }) => {
    test.skip(hasTouch, 'The keyboard\'s journey: a touch screen has none at hand')
  })

  test('J174 The cards are one stop of Tab, the arrow keys go from card to card, and the lines are the next stop', async ({ editor, page, consoleErrors }) => {
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.element('Web Shop')).toBeVisible()

    // From the top bar to "Add shape": the cards are one stop, the lines one more, where every
    // card and every line was one (45 stops).
    await page.getByRole('banner').getByRole('button', { name: 'Account', exact: true }).focus()
    const addShape = page.getByRole('toolbar', { name: 'Diagram tools' }).getByRole('button', { name: 'Add shape' })
    const seen: string[] = []
    for (let press = 0; press < 40 && !(await addShape.evaluate((button) => button === document.activeElement)); press++) {
      await page.keyboard.press('Tab')
      const at = await onCanvas(page)
      if (at) seen.push(at.what)
    }
    await expect(addShape).toBeFocused()
    expect(seen.filter((what) => what === 'card')).toHaveLength(1)
    expect(seen.filter((what) => what === 'line')).toHaveLength(1)

    // The arrow keys go to the nearest card that way; the one they leave is no stop of Tab any more.
    // A screen reader is told so, not that they move the card.
    await expect(editor.element('Customer')).toHaveAccessibleDescription(/arrow keys go to the next card that way/)
    await editor.element('Customer').focus()
    const from = await middleOf(page, 'Customer')
    await page.keyboard.press('ArrowDown')
    const below = (await onCanvas(page))!
    expect(below.what).toBe('card')
    expect(below.name).not.toBe('Customer')
    expect((await middleOf(page, below.name)).y).toBeGreaterThan(from.y)
    await expect(editor.element(below.name)).toHaveAttribute('tabindex', '0')
    await expect(editor.element('Customer')).toHaveAttribute('tabindex', '-1')
    await page.keyboard.press('ArrowUp')
    expect((await onCanvas(page))?.name).toBe('Customer')
    await page.keyboard.press('ArrowRight')
    const right = (await onCanvas(page))!
    expect(right.what).toBe('card')
    expect((await middleOf(page, right.name)).x).toBeGreaterThan(from.x)
    // Not moved by them: the arrow keys go, they do not push.
    expect(await middleOf(page, 'Customer')).toEqual(from)

    // Tab leaves the cards for the lines, Shift+Tab comes back to the card that was left.
    await editor.tabTo(page.locator('.vue-flow__edge:focus'), { presses: 4 })
    const firstLine = (await onCanvas(page))!
    await page.keyboard.press('ArrowDown')
    const nextLine = (await onCanvas(page))!
    expect(nextLine.what).toBe('line')
    expect(nextLine.name).not.toBe(firstLine.name)
    await page.keyboard.press('ArrowUp')
    expect((await onCanvas(page))?.name).toBe(firstLine.name)
    // Tab from a line leaves the canvas; Shift+Tab comes back to that line, then to the card.
    await page.keyboard.press('Tab')
    expect(await onCanvas(page)).toBeNull()
    await page.keyboard.press('Shift+Tab')
    expect((await onCanvas(page))?.name).toBe(firstLine.name)
    await editor.tabTo(page.locator('.vue-flow__node:focus'), { back: true, presses: 4 })
    expect((await onCanvas(page))?.name).toBe(right.name)
    expect(consoleErrors).toEqual([])
  })

  test('J174 Shift and an arrow key move the card with the focus, as a drag does: kept, and undone at once', async ({ editor, page, consoleErrors }) => {
    await editor.open()
    await editor.addElement('Software System', 'Online Shop')
    await editor.clickCanvas()
    const card = editor.element('Online Shop')
    await card.focus()
    const before = (await card.boundingBox())!
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('Shift+ArrowDown')
    await expect.poll(async () => (await card.boundingBox())!.x).toBeGreaterThan(before.x + 5)
    await expect.poll(async () => (await card.boundingBox())!.y).toBeGreaterThan(before.y + 5)
    await expect(card).toBeFocused()
    const moved = (await card.boundingBox())!

    // Kept: a reload shows it where it was moved.
    await page.reload()
    await expect(editor.element('Online Shop')).toBeVisible()
    await expect.poll(async () => (await editor.element('Online Shop').boundingBox())!.x).toBeCloseTo(moved.x, 0)
    // Each press one change: two undos and it is back.
    await editor.undo()
    await editor.undo()
    await expect.poll(async () => (await editor.element('Online Shop').boundingBox())!.x).toBeCloseTo(before.x, 0)
    await expect.poll(async () => (await editor.element('Online Shop').boundingBox())!.y).toBeCloseTo(before.y, 0)
    expect(consoleErrors).toEqual([])
  })

  test('J174 Shift and an arrow key move a part of the opened box and the card beside its frame together', async ({ editor, page, consoleErrors }) => {
    await editor.open()
    await editor.addElement('Software System', 'Online Shop')
    await editor.addElement('Software System', 'Bank')
    await editor.drillDown('Online Shop')
    await editor.addElement('Container', 'Web App')
    await editor.addExisting('Bank')
    // The bank beside the frame, as near on its left as it lands.
    const [frame, bank] = [(await editor.boundary.boundingBox())!, (await editor.element('Bank').boundingBox())!]
    await editor.move('Bank', { x: frame.x - bank.width * 0.9 - bank.x, y: frame.y + frame.height / 2 - (bank.y + bank.height / 2) })
    const places = async () => Promise.all(['Bank', 'Web App'].map(async (name) => (await editor.element(name).boundingBox())!))
    const before = await places()
    const gap = (await editor.boundary.boundingBox())!.x - (before[0]!.x + before[0]!.width)
    expect(gap).toBeGreaterThan(0)
    expect(gap).toBeLessThan(before[0]!.width)

    // To the right both go a step: the frame makes room by going too.
    await editor.element('Bank').click()
    await editor.element('Web App').click({ modifiers: ['Shift'] })
    await page.keyboard.press('Shift+ArrowRight')
    await expect.poll(async () => (await places())[1]!.x).toBeGreaterThan(before[1]!.x + 5)
    const after = await places()
    expect(after[0]!.x - before[0]!.x).toBeCloseTo(after[1]!.x - before[1]!.x, 0)
    expect(after[0]!.y).toBeCloseTo(before[0]!.y, 0)
    expect(consoleErrors).toEqual([])
  })

  test('J174 Far out, Tab goes from a selected card into the bar over it, the arrow keys along it, and on to the lines', async ({ editor, page, consoleErrors }) => {
    await editor.open()
    await page.getByRole('button', { name: 'Open the bookshop example' }).click()
    await expect(editor.element('Web Shop')).toBeVisible()
    await editor.fitToScreen()
    await expect(editor.canvas.locator('.vue-flow.is-far')).toHaveCount(1)

    // Selected from the keyboard: Space, as on any card.
    await editor.element('Web Shop').focus()
    await page.keyboard.press('Space')
    const bar = page.getByRole('toolbar', { name: 'Selected card' })
    await expect(bar).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(bar.getByRole('button', { name: 'Open' })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(bar.getByRole('button', { name: 'Edit' })).toBeFocused()
    // The bar is one stop: Tab goes on to the lines, Shift+Tab back to where it was in the bar.
    await page.keyboard.press('Tab')
    expect((await onCanvas(page))?.what).toBe('line')
    await page.keyboard.press('Shift+Tab')
    await expect(bar.getByRole('button', { name: 'Edit' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(editor.element('Web Shop')).toBeFocused()
    // Enter on the bar's button does what a press does.
    await page.keyboard.press('Tab')
    await page.keyboard.press('ArrowLeft')
    await expect(bar.getByRole('button', { name: 'Open' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(editor.title).toHaveText('Web Shop')
    expect(consoleErrors).toEqual([])
  })
})
