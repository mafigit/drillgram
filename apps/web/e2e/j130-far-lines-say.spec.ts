import type { Page } from '@playwright/test'
import { test, expect } from './fixtures.ts'
import { DiagramEditor } from './pages/editor.ts'
import { VIEWERS } from './support/viewer.ts'
import { device } from './support/device.ts'

// J130 Far out, the lines say what they mean: docs/journeys.md#j130-far-out-the-lines-say-what-they-mean

/**
 * Load the bookshop example and show it whole: "Fit to screen", on a phone as it comes in. The
 * journey is about labels drawn larger far out, between 0.3 (further out they would be larger
 * than the cards' names, and wait) and 0.7 (nearer they are drawn at their own size): it says so
 * where a fit takes the view elsewhere.
 */
async function exampleFar(editor: DiagramEditor, page: Page, hasTouch: boolean): Promise<number> {
  await editor.open()
  const example = page.getByRole('button', { name: 'Open the bookshop example' })
  await (hasTouch ? example.tap() : example.click())
  await expect(editor.element('Web Shop')).toBeVisible()
  if (device() !== 'phone') await editor.fitToScreen()
  await editor.expectFarLabels()
  return editor.zoom()
}

/** What is wrong with the labels shown, in words: cut, on a name, a label, a badge of a box with parts or under a panel, off their line, small or saying the technology far out. */
async function labelsWrong(editor: DiagramEditor, words: boolean): Promise<string[]> {
  const shown = await editor.shownLineLabels()
  const onBadges = await editor.labelsUnderBadgesAndPanels()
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
 * words only), and between 0.3 and 0.7 the lines say what they mean: more than a third of them,
 * or some where a fit shows only a part of the diagram (#78).
 */
async function saysWhatItCan(editor: DiagramEditor, page: Page, view: string, zoom: number) {
  await expect.poll(() => labelsWrong(editor, true), `${view} at ${zoom}`).toEqual([])
  if (zoom < 0.3 || zoom >= 0.7) return
  // Where a fit shows a part of the diagram (#78), some of the lines in it say what they mean, as
  // the panels over it and its edges leave them room; where it shows the whole, more than a third.
  if (await page.getByRole('status').filter({ hasText: 'does not fit this screen' }).isVisible()) {
    await expect.poll(async () => (await editor.shownLineLabels()).length, `${view} at ${zoom}: the labels shown in the part a fit shows`).toBeGreaterThan(0)
  } else {
    const lines = await editor.canvas.getByTestId('relationship').count()
    await expect.poll(async () => (await editor.shownLineLabels()).length * 3, `${view} at ${zoom}: the labels shown, times 3, of ${lines} lines`).toBeGreaterThan(lines)
  }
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
      if (device() !== 'phone') await editor.fitToScreen()
      await editor.expectFarLabels()
      await saysWhatItCan(editor, page, 'Web Shop', await editor.zoom())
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

// The canvas that paints a view's picture (#105), in the viewer, beside Vue Flow's: the same labels,
// placed once for each step of the zoom.
for (const { canvas, url, parts, painted } of VIEWERS) {
  for (const screen of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }, undefined]) {
    const at = screen ? `at ${screen.width}x${screen.height}` : 'on a touch screen'
    test(`J130 Far out in the viewer ${at}, the lines say their words where they have room, on ${canvas}`, async ({ editor, page, hasTouch, consoleErrors }, testInfo) => {
      test.skip(screen ? hasTouch : !hasTouch, screen ? 'The screen sizes are a desktop\'s' : 'A touch screen\'s own size')
      test.skip(device() === 'phone', 'The editor has no room for its menus there: what is shown is the viewer\'s, as on a tablet')
      await editor.open()
      const example = page.getByRole('button', { name: 'Open the bookshop example' })
      await (hasTouch ? example.tap() : example.click())
      await expect(editor.element('Web Shop')).toBeVisible()
      const file = testInfo.outputPath('bookshop.json')
      await (await editor.exportAs('Viewer')).saveAs(file)
      if (screen) await page.setViewportSize(screen)
      await page.route(`${url}/bookshop.json`, (route) => route.fulfill({ contentType: 'application/json', path: file }))
      await page.goto(`${url}/viewer.html?src=bookshop.json`)
      const viewer = new DiagramEditor(page, parts)
      await expect(viewer.element('Web Shop')).toBeVisible()
      await viewer.fitToScreen()
      await viewer.expectFarLabels()
      await saysWhatItCan(viewer, page, 'Overview', await viewer.zoom())
      await expect.poll(() => viewer.drawnNamesUnder(12)).toEqual([])

      if (painted) {
        // They stay where they are while a hand moves the view; one at its edge is cut as a card is.
        const drawn = page.getByTestId('painting')
        const before = await drawn.locator('[data-part=label]').evaluateAll((all) => all.map((one) => one.outerHTML))
        expect(before.length).toBeGreaterThan(10)
        const camera = await viewer.camera()
        const area = (await viewer.canvas.boundingBox())!
        if (!hasTouch) {
          await page.mouse.move(area.x + area.width - 30, area.y + area.height / 2)
          await page.mouse.down()
          await page.mouse.move(area.x + area.width - 90, area.y + area.height / 2 + 30, { steps: 5 })
          await page.mouse.up()
          expect(await viewer.camera()).not.toBe(camera)
          expect(await drawn.locator('[data-part=label]').evaluateAll((all) => all.map((one) => one.outerHTML))).toEqual(before)
          await viewer.fitToScreen()
        }
      }
      if (painted) {
        // A label is its line's to press where it is painted, far out too.
        const label = page.getByTestId('painting').locator('[data-piece^="line:"]').filter({ hasText: 'Picks and packs orders with' })
        const line = viewer.canvas.getByLabel('Warehouse Worker to Warehouse: Picks and packs orders with')
        const place = (await label.locator('rect[data-part=label]').boundingBox())!
        const middle = [place.x + place.width / 2, place.y + place.height / 2] as const
        await (hasTouch ? page.touchscreen.tap(...middle) : page.mouse.click(...middle))
        await viewer.expectSelected(line)
        await page.keyboard.press('Escape')
        await viewer.expectSelected(line, false)
      }
      // A line whose label waits says it, chosen with the keyboard: all of it, its technology too. Not on
      // Vue Flow, whose lines hear no key (J192).
      const said = (await viewer.shownLineLabels()).map(({ line }) => line)
      const waits = viewer.canvas.getByTestId('relationship')
      const names = await waits.evaluateAll((all) => all.map((one) => one.getAttribute('aria-label') ?? ''))
      const quiet = names.find((name) => name.includes(': ') && !said.includes(name.slice(name.indexOf(': ') + 2)))
      if (painted && quiet && !hasTouch) {
        await viewer.canvas.getByRole('group', { name: quiet, exact: true }).or(viewer.canvas.getByLabel(quiet, { exact: true })).first().focus()
        await page.keyboard.press('Enter')
        await expect.poll(async () => (await viewer.shownLineLabels()).filter(({ line, px }) => line === quiet.slice(quiet.indexOf(': ') + 2) && px >= 10.9).length).toBe(1)
        await page.keyboard.press('Escape')
      }

      const open = viewer.openButton('Web Shop')
      await (hasTouch ? open.tap() : open.click())
      await expect(viewer.title).toHaveText('Web Shop')
      await expect(viewer.element('Shop API')).toBeVisible()
      await viewer.fitToScreen()
      await saysWhatItCan(viewer, page, 'Web Shop', await viewer.zoom())
      await expect.poll(() => viewer.drawnNamesUnder(12)).toEqual([])
      expect(consoleErrors).toEqual([])
    })
  }
}
