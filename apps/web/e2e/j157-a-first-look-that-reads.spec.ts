import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J157 A first look that reads: docs/journeys.md#j157-a-first-look-that-reads
// Home's row of things to start from and its list of workspaces, and the tour's first and last card.

test('J157 Home lines its row up with its heading, shows the row goes on, and calls its list "Recent"', async ({ page, consoleErrors }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  const home = new Home(page)
  await home.open()

  // The row starts where its heading does, unscrolled, and a ring around its first tile is whole.
  const row = home.start.locator('[data-start-row]')
  expect(await row.evaluate((element) => element.scrollLeft)).toBe(0)
  const heading = await home.start.getByRole('heading', { name: 'Start something new' }).boundingBox()
  const first = home.start.getByRole('button', { name: /Blank workspace/ })
  const tile = await first.boundingBox()
  expect(Math.abs(tile!.x - heading!.x)).toBeLessThanOrEqual(0.5)
  await first.focus()
  const ring = await row.evaluate((element) => {
    const tile = element.querySelector('button')!.getBoundingClientRect()
    const own = element.getBoundingClientRect()
    return { roomLeft: tile.left - own.left, roomTop: tile.top - own.top }
  })
  // The focus ring is 3 px wide: the row keeps at least that much room around a tile.
  expect(ring.roomLeft).toBeGreaterThanOrEqual(3)
  expect(ring.roomTop).toBeGreaterThanOrEqual(3)

  // Where the tiles go on past the edge the row fades out there, and not at its start.
  const fade = () => row.evaluate((element) => getComputedStyle(element).maskImage || getComputedStyle(element).webkitMaskImage)
  await expect.poll(fade).toMatch(/gradient/)
  expect(await row.getAttribute('data-fade')).toBe('end')
  await row.evaluate((element) => element.scrollTo({ left: element.scrollWidth }))
  await expect.poll(() => row.getAttribute('data-fade')).toBe('start')

  // The list holds ones never opened too: it is "Recent", not "Recently opened".
  await expect(page.getByRole('heading', { name: 'Recent', exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Recent', exact: true })).toContainText('Not opened yet')
  await expect(page.getByText('Recently opened')).toHaveCount(0)
  expect(consoleErrors).toEqual([])
})

test.describe('the tour', () => {
  test.use({ tour: true })

  test('J157 The tour starts on the box and those around it, not the whole landscape, and ends on a course', async ({ page, editor, consoleErrors }, testInfo) => {
    test.skip(testInfo.project.name === 'phone', 'A phone brings the box near already (J63)')
    await editor.open()
    await editor.tourPress('Start the tour')
    await expect(editor.tourStep).toHaveText('Boxes that open')
    await expect(editor.element('Web Shop')).toBeVisible()

    // The box, the person who uses it and what it uses are in sight; the far end of the landscape is not.
    const zoom = () => page.locator('.vue-flow').first().evaluate((flow) => Number(getComputedStyle(flow).getPropertyValue('--zoom')))
    await expect.poll(zoom).toBeGreaterThan(0.6)
    expect(await zoom()).toBeLessThan(0.9)
    const inSight = (name: string) =>
      editor.element(name).evaluate((card) => {
        const box = card.getBoundingClientRect()
        const canvas = card.closest('.vue-flow')!.getBoundingClientRect()
        return box.right > canvas.left && box.left < canvas.right && box.bottom > canvas.top && box.top < canvas.bottom
      })
    for (const name of ['Customer', 'Web Shop', 'Order Management']) expect(await inSight(name), name).toBe(true)
    expect(await inSight('Shipping Carrier'), 'Shipping Carrier').toBe(false)
    // The step still points at the box and the bar over it.
    await editor.expectTourPointsAt(editor.element('Web Shop'), editor.selectedCardToolbar)

    for (const name of ['Inside the box', 'The way back', 'Add a shape', 'Connect two cards', 'That is the tour']) {
      await editor.tourPress('Next')
      await expect(editor.tourStep).toHaveText(name)
    }
    // The last card says what "Learn" offers: a course.
    await expect(editor.tour.getByRole('button', { name: 'Take a course' })).toBeVisible()
    await expect(editor.tour.getByRole('button', { name: 'Learn', exact: true })).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  })
})
