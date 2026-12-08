import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import type { DiagramEditor as Editor } from './pages/editor.ts'

// J130 Far out, the lines say what they mean: docs/journeys.md#j130-far-out-the-lines-say-what-they-mean

/** The zoom the canvas is at. */
const zoomOf = (page: Page) => page.evaluate(() => Number(document.querySelector<HTMLElement>('.vue-flow')?.style.getPropertyValue('--zoom')))

/**
 * Load the bookshop example and show it whole: "Fit to screen", on a phone as it comes in. The
 * journey is about labels drawn larger far out, between 0.3 (further out they would be larger
 * than the cards' names, and wait) and 0.7 (nearer they are drawn at their own size): it says so
 * where a fit takes the view elsewhere.
 */
async function exampleFar(editor: Editor, page: Page, hasTouch: boolean): Promise<number> {
  await editor.open()
  const example = page.getByRole('button', { name: 'Open the bookshop example' })
  await (hasTouch ? example.tap() : example.click())
  await expect(editor.element('Web Shop')).toBeVisible()
  if (test.info().project.name !== 'phone') await editor.fitToScreen()
  await expect(editor.canvas.locator('.vue-flow.is-far-labels')).toHaveCount(1)
  return zoomOf(page)
}

/** What is wrong with the labels shown, in words: cut, on a name, a label or a badge of a box with parts, off their line, small or saying the technology far out. */
async function labelsWrong(editor: Editor, words: boolean): Promise<string[]> {
  const shown = await editor.shownLineLabels()
  const onBadges = await editor.canvas.evaluate((canvas) => {
    const badges = [...canvas.querySelectorAll('[data-testid="has-parts"]')].flatMap((dot) => {
      const box = dot.closest('button')?.getBoundingClientRect()
      return box && box.width > 0 ? [{ box, of: dot.closest('.vue-flow__node')?.getAttribute('aria-label') ?? '' }] : []
    })
    return [...canvas.querySelectorAll('[data-testid="relationship"] .vue-flow__edge-textbg')].flatMap((ground) => {
      const a = ground.getBoundingClientRect()
      if (a.width === 0) return []
      const says = ground.parentElement?.querySelector('.vue-flow__edge-text')?.textContent?.trim() ?? ''
      return badges.filter(({ box: b }) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2).map(({ of }) => `"${says}" lies under the badge of "${of}"`)
    })
  })
  return [
    ...(await editor.lineLabelClashes()),
    ...onBadges,
    ...shown.flatMap(({ line, says, px, off }) => [
      ...(off > 4 ? [`"${says}" stands ${off} px off its line`] : []),
      ...(px < 9.95 ? [`"${says}" is ${px} px`] : []),
      ...(words && says !== line.replace(/\s*\[[^\]]*\]$/, '') ? [`"${line}" says "${says}"`] : []),
    ]),
  ]
}

/**
 * Whatever shows is right (inside the canvas, on no name and no other label, at its line, its
 * words only), and between 0.3 and 0.7 the lines say what they mean: more than a third of them.
 */
async function saysWhatItCan(editor: Editor, page: Page, view: string, zoom: number) {
  await expect.poll(() => labelsWrong(editor, true), `${view} at ${zoom}`).toEqual([])
  if (zoom < 0.3 || zoom >= 0.7) return
  const lines = await editor.canvas.getByTestId('relationship').count()
  await expect.poll(async () => (await editor.shownLineLabels()).length * 3, `${view} at ${zoom}: the labels shown, times 3, of ${lines} lines`).toBeGreaterThan(lines)
  await page.screenshot({ path: test.info().outputPath(`${view}.png`) })
}

test.describe('J130 far labels', () => {
  test.use({ keyOpened: false })
  for (const screen of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }, undefined]) {
    const at = screen ? `at ${screen.width}x${screen.height}` : 'on a touch screen'
    test(`J130 Far out ${at}, the lines say their words where they have room`, async ({ editor, page, hasTouch, consoleErrors }) => {
      test.skip(screen ? hasTouch : !hasTouch, screen ? 'The screen sizes are a desktop\'s' : 'A touch screen\'s own size')
      if (screen) await page.setViewportSize(screen)
      await saysWhatItCan(editor, page, 'Overview', await exampleFar(editor, page, hasTouch))
      const open = editor.openButton('Web Shop')
      await (hasTouch ? open.tap() : open.click())
      await expect(editor.title).toHaveText('Web Shop')
      await expect(editor.element('Shop API')).toBeVisible()
      if (test.info().project.name !== 'phone') await editor.fitToScreen()
      await expect(editor.canvas.locator('.vue-flow.is-far-labels')).toHaveCount(1)
      await saysWhatItCan(editor, page, 'Web Shop', await zoomOf(page))
      expect(consoleErrors).toEqual([])
    })
  }
})

test('J130 Far out, deleting a card leaves the other labels as they were, each at its line', async ({ editor, page, hasTouch, consoleErrors }) => {
  test.skip(hasTouch, 'A laptop\'s screen')
  await page.setViewportSize({ width: 1440, height: 900 })
  const zoom = await exampleFar(editor, page, hasTouch)
  expect(zoom, 'The fit at 1440x900 draws far labels larger').toBeGreaterThanOrEqual(0.3)
  await expect.poll(() => labelsWrong(editor, true)).toEqual([])
  const shown = async () => (await editor.shownLineLabels()).map((label) => label.line).sort()
  // As they stand once the lines are routed and the fonts are in: the same twice running.
  let last = ''
  await expect.poll(async () => last === (last = JSON.stringify(await shown()))).toBe(true)
  const before = JSON.parse(last) as string[]
  const its = (await editor.canvas.getByTestId('relationship').evaluateAll((lines) => lines.map((line) => line.getAttribute('aria-label') ?? '')))
    .filter((name) => /^Ad Network to |^.* to Ad Network:/.test(name))
    .map((name) => name.replace(/^.*?: /, ''))
  expect(its.length).toBeGreaterThan(0)

  await editor.delete('Ad Network')
  await expect(editor.element('Ad Network')).toHaveCount(0)
  // The pointer off the canvas: it points at no line.
  await page.mouse.move(0, 0)
  await expect.poll(shown).toEqual(before.filter((line) => !its.includes(line)))
  await expect.poll(() => labelsWrong(editor, true)).toEqual([])
  expect(consoleErrors).toEqual([])
})

test('J130 Far out, a line pointed at says its whole label beside it, on no name', async ({ editor, page, hasTouch, consoleErrors }) => {
  test.skip(hasTouch, 'A mouse points')
  await page.setViewportSize({ width: 1440, height: 900 })
  const zoom = await exampleFar(editor, page, hasTouch)
  expect(zoom, 'The fit at 1440x900 is far out').toBeLessThan(0.7)
  await editor.pointAtLine('Gets tax amounts from [HTTPS/JSON]')
  await expect
    .poll(async () => (await editor.shownLineLabels()).find((label) => label.line === 'Gets tax amounts from [HTTPS/JSON]')?.says)
    .toBe('Gets tax amounts from [HTTPS/JSON]')
  await expect.poll(() => labelsWrong(editor, false)).toEqual([])
  expect(consoleErrors).toEqual([])
})
