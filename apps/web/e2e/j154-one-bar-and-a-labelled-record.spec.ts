import type { Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor } from './pages/editor.ts'
import { PAINTED } from './support/asked.ts'
import { TODAYS_CANVAS } from './support/canvas.ts'
import { cardAt, largeDiagram } from './support/largeDiagram.ts'
import { holdEngine } from './support/lateEngine.ts'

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
test('J154 The header says History, Comments and Decisions as one record; a card far out has one bar; menus are grouped and plain', async ({ editor, page, consoleErrors }) => {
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

  // Far out, a selected card has one bar: its own chip of tools waits (J169), and the bar's "More"
  // has what the chip had besides.
  await editor.fitToScreen()
  await editor.expectFarOut()
  // A box with parts says so in ink: green was the Infrastructure Node's.
  expect(await editor.openSignInk('Web Shop')).toBe(await inkOf(page.locator('body')))
  await editor.element('Analytics').click()
  const bar = editor.selectedCardToolbar
  await expect(bar.getByRole('button', { name: 'Edit' })).toBeVisible()
  // Its own chip waits, the pointer on the card or not, on a touch screen too (J169).
  await expect(editor.element('Analytics').getByRole('button', { name: 'Colour' })).toBeHidden()
  await page.mouse.move(5, 450)
  await expect(editor.element('Analytics').getByRole('button', { name: 'Colour' })).toBeHidden()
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

/** 54 cards in rows, on a workspace of their own, far out: more lines than a canvas draws in one go (canvas/inPieces.ts). */
async function openManyLines(page: Page, editor: DiagramEditor): Promise<void> {
  const { name, workspace } = JSON.parse(largeDiagram(6, 9, { around: true })) as { name: string; workspace: { views: { connections: string[] }[] } }
  await editor.open()
  const from = page.url()
  await editor.importWorkspace(name, [{ id: 'brought', type: 'change', at: '2026-11-27T09:00:00.000Z', event: { type: 'workspaceBrought', workspace } }])
  await page.waitForURL((now) => now.href !== from && /\/w\/[\w-]+$/.test(now.pathname))
  await expect(editor.relationships).toHaveCount(workspace.views[0]!.connections.length)
  await editor.fitToScreen()
  await editor.expectFarOut()
}
/** One in the middle, in sight on any screen: a line to each side, and one around its neighbour. */
const MIDDLE = cardAt(3, 5)

test('J154 The bar over a card comes once all lines are drawn where they were laid, however many, and the canvas is busy until then', async ({ editor, page, consoleErrors }) => {
  const letGo = await holdEngine(page)
  await openManyLines(page, editor)
  /** How every line runs, as the canvas has it. */
  const lines = () => editor.canvas.evaluate((canvas, path) => [...canvas.querySelectorAll(path)].map((line) => line.getAttribute('d')).join(), TODAYS_CANVAS.path)
  // How they run at the moment the canvas is no longer busy, and in the first frame with the bar.
  await editor.canvas.evaluate((canvas, path) => {
    const seen: { done?: string; bar?: string } = {}
    ;(window as unknown as { seen: typeof seen }).seen = seen
    const lines = () => [...canvas.querySelectorAll(path)].map((line) => line.getAttribute('d')).join()
    new MutationObserver(() => canvas.getAttribute('aria-busy') === 'false' && (seen.done ??= lines())).observe(canvas, { attributes: true, attributeFilter: ['aria-busy'] })
    const note = () => {
      if (document.querySelector('[role="toolbar"][aria-label="Selected card"]')?.checkVisibility({ visibilityProperty: true })) seen.bar ??= lines()
      else requestAnimationFrame(note)
    }
    requestAnimationFrame(note)
  }, TODAYS_CANVAS.path)

  const straight = await lines()
  await editor.element(MIDDLE).click()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'true')
  await expect(editor.selectedCardToolbar).toBeHidden()
  letGo()
  await expect(editor.selectedCardToolbar).toBeVisible()
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  const [laid, seen] = [await lines(), await page.evaluate(() => (window as unknown as { seen: { done?: string; bar?: string } }).seen)]
  expect(laid).not.toBe(straight)
  // The canvas that paints says so a moment before it has painted them (#105): the bar there is right all the same.
  if (!PAINTED) expect.soft(seen.done === laid, 'As the canvas is no longer busy every line runs as it was laid').toBe(true)
  expect.soft(seen.bar === laid, 'As the bar shows every line runs as it was laid').toBe(true)
  expect(consoleErrors).toEqual([])
})

test('J154 The lines of a card light up with it, however many others fade', async ({ editor, page, consoleErrors }) => {
  await openManyLines(page, editor)
  await expect(editor.canvas).toHaveAttribute('aria-busy', 'false')
  // How many are lit in the first frame in which the card is selected.
  await editor.canvas.evaluate((canvas, selected) => {
    const note = () => {
      if (canvas.querySelector(selected)) (window as unknown as { lit: number }).lit = canvas.querySelectorAll('[data-testid=connection-flow]').length
      else requestAnimationFrame(note)
    }
    requestAnimationFrame(note)
  }, `${TODAYS_CANVAS.card}.${TODAYS_CANVAS.selected}`)
  await editor.element(MIDDLE).click()
  await expect(editor.selectedCardToolbar).toBeVisible()
  await expect(editor.canvas.getByTestId('connection-flow')).toHaveCount(3)
  expect(await page.evaluate(() => (window as unknown as { lit: number }).lit)).toBe(3)
  expect(consoleErrors).toEqual([])
})
