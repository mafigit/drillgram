import { test, expect } from './fixtures.ts'

// J179 A map that reads: docs/journeys.md#j179-a-map-that-reads
test('J179 The key draws each kind of line long enough to tell it apart, and its words start in one place', async ({ page, editor, consoleErrors }) => {
  test.skip(page.viewportSize()!.width < 640, 'A phone has its own test below')
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.cards).toHaveCount(22)
  await expect(editor.key).toBeVisible()

  // A sample as long as a short line: a line one level down shows its long dash, its short one and
  // the long one again, not one dash that reads as the plain line above it.
  const plain = editor.keyEntry('Relationship').getByTestId('key-sign').locator('svg')
  const lifted = editor.keyEntry('Relationship of their parts, one level down').getByTestId('key-sign').locator('svg')
  for (const sample of [plain, lifted]) expect((await sample.boundingBox())!.width).toBeGreaterThanOrEqual(28)
  const line = lifted.locator('path').first()
  const [length, period] = await line.evaluate((path) => [
    (path as SVGPathElement).getTotalLength(),
    (path.getAttribute('stroke-dasharray') ?? '').split(/[\s,]+/).map(Number).reduce((sum, dash) => sum + dash, 0),
  ])
  expect(length, 'the dashes of a line one level down, whole and begun again').toBeGreaterThan(period)

  // The words of every entry, a line's and a card's, start in one place.
  const starts = await editor.key.getByTestId('key-words').evaluateAll((words) => words.map((word) => Math.round(word.getBoundingClientRect().left)))
  expect(new Set(starts).size, `where the words start: ${starts.join(', ')}`).toBe(1)
  expect(consoleErrors).toEqual([])
})

test('J179 On a phone a long name breaks in even halves with a hyphen, not with three letters left over', async ({ page, editor, consoleErrors }) => {
  test.skip(page.viewportSize()!.width >= 640, 'Far out on a phone only')
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).tap()
  await expect(editor.cards).toHaveCount(22)
  const name = editor.element('Recommendations').locator('[data-card-name]')
  await expect(name).toBeVisible()
  // Its lines, as wide as each is drawn: two, of about the same width, and the first ends in a hyphen.
  const lines = await name.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const rows = new Map<number, number>()
    for (const rect of range.getClientRects()) if (rect.width > 0) rows.set(Math.round(rect.top), (rows.get(Math.round(rect.top)) ?? 0) + rect.width)
    return [...rows.values()]
  })
  expect(lines.length, 'Recommendations on two lines').toBe(2)
  expect(Math.min(...lines) / Math.max(...lines), `the widths of its lines: ${lines.map(Math.round).join(', ')}`).toBeGreaterThanOrEqual(0.5)
  expect(await name.textContent()).toContain('­')
  expect(await editor.namesWithStrandedLetters()).toEqual([])
  expect(consoleErrors).toEqual([])
})
