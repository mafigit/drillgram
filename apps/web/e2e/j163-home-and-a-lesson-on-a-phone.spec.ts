import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J163 Home and a lesson on a phone: docs/journeys.md#j163-home-and-a-lesson-on-a-phone
// Played on the phone project: a page heading, the tiles two by two, a lesson sheet that keeps
// its words and its help at rest, and Import's list on the screen.

test('J163 On a phone Home has its heading and its tiles two by two, and the lesson sheet keeps its words and help at rest', async ({ page, editor, consoleErrors }) => {
  test.skip(test.info().project.name !== 'phone', "A phone's journey")
  const home = new Home(page)
  await home.open()
  await expect(page.getByRole('heading', { level: 1, name: 'Drillgram' })).toBeVisible()
  // Two tiles side by side, and nothing scrolls sideways.
  const [blank, bookshop] = [home.start.getByRole('button', { name: /Blank workspace/ }), home.start.getByRole('button', { name: /Bookshop/ })]
  const [a, b] = [(await blank.boundingBox())!, (await bookshop.boundingBox())!]
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1)
  expect(b.x).toBeGreaterThan(a.x + a.width)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // A course from Home: at rest, the sheet shows how the step begins and the help for it.
  await home.course('How courses work').getByRole('button', { name: 'Start How courses work' }).tap()
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await expect(editor.lesson.getByText(/^Bike Share runs one piece of software/)).toBeVisible()
  await expect(editor.lesson.getByRole('button', { name: 'Clue' })).toBeVisible()
  await expect(editor.lesson.getByRole('button', { name: 'Do it for me' })).toBeVisible()
  // The handle says what it does, and a finger takes it: 44 px high.
  const handle = editor.lesson.getByRole('button', { name: 'Show the whole step' })
  await expect(handle).toContainText('Show the whole step')
  expect((await handle.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await handle.tap()
  await expect(handle).toHaveAttribute('aria-expanded', 'true')
  expect(consoleErrors).toEqual([])
})

test("J163 On a phone Import's list stays on the screen", async ({ page, editor, consoleErrors }) => {
  test.skip(test.info().project.name !== 'phone', "A phone's journey")
  await editor.open()
  await editor.fileButton.tap()
  await page.getByRole('menuitem', { name: 'Import' }).tap()
  const list = page.getByRole('menu').last()
  await expect(list.getByRole('menuitem', { name: /XMI/ })).toBeVisible()
  const box = (await list.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(consoleErrors).toEqual([])
})
