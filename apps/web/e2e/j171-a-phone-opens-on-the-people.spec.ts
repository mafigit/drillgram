import { test, expect } from './fixtures.ts'

// J171 A phone opens on the diagram's people: docs/journeys.md#j171-a-phone-opens-on-the-diagrams-people
test('J171 On a phone the bookshop opens with its cards under the title, the people in sight', async ({ editor, page, consoleErrors }) => {
  test.skip(page.viewportSize()!.width >= 640, 'A phone')
  // A phone as tall as most are now (390 by 844, the app from the home screen): the canvas has
  // room below for the rows a fit that cuts no card puts there.
  await page.setViewportSize({ width: 390, height: 844 })
  await editor.open()
  await page.getByRole('button', { name: 'Open the bookshop example' }).click()
  await expect(editor.element('Customer')).toBeVisible()

  // The fit has settled: the view does not move any more.
  const transform = () => page.evaluate(() => document.querySelector<HTMLElement>('.vue-flow__viewport')!.style.transform)
  let before = ''
  await expect.poll(async () => {
    const now = await transform()
    const same = now === before
    before = now
    return same
  }, { intervals: [300] }).toBe(true)

  // The first card stands near the top of the canvas: an eighth of it at most under the title's
  // room, where the canvas opened on its top half empty.
  const canvas = (await editor.canvas.boundingBox())!
  const top = await page.evaluate((box) => {
    const tops = [...document.querySelectorAll('.vue-flow__node')]
      .map((node) => node.getBoundingClientRect())
      .filter((card) => card.bottom > box.y && card.top < box.y + box.height && card.right > box.x && card.left < box.x + box.width)
      .map((card) => card.top)
    return Math.min(...tops)
  }, canvas)
  expect(top - canvas.y).toBeLessThan(56 + canvas.height / 8)
  await expect(editor.element('Customer')).toBeInViewport({ ratio: 1 })
  await expect(editor.element('Support Agent')).toBeInViewport({ ratio: 1 })
  expect(consoleErrors).toEqual([])
})
