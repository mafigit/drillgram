import { test, expect } from './fixtures.ts'
import type { Locator } from '@playwright/test'
import { Home } from './pages/home.ts'
import { device } from './support/device.ts'

// J167 A lesson on a phone shows what it names: docs/journeys.md#j167-a-lesson-on-a-phone-shows-what-it-names
// Played on the phone project: a finger's targets on Home, a clue that leaves the bar it names in
// sight, a handle that says what it does both ways, the card "Do it for me" adds in sight, and a
// closed lesson that is one press away for as long as it is closed.

const COURSE = 'How courses work'
const box = async (locator: Locator) => (await locator.boundingBox())!

test('J167 On a phone the targets take a finger, a clue leaves its bar in sight, and a closed lesson stays one press away', async ({ page, editor, consoleErrors }) => {
  test.skip(device() !== 'phone', "A phone's journey")
  const home = new Home(page)
  await home.open()

  // A finger's targets: 44 px.
  const start = home.course(COURSE).getByRole('button', { name: `Start ${COURSE}` })
  for (const target of [home.menu, start]) expect((await box(target)).height).toBeGreaterThanOrEqual(44)
  await start.tap()
  await expect(editor.lessonStep).toHaveText('Add the platform')

  // A clue shows where the sheet rests: the bar at the foot of the canvas it names stays in sight.
  const bar = page.getByRole('toolbar', { name: 'Diagram tools' })
  await editor.lesson.getByRole('button', { name: 'Clue' }).tap()
  await expect(editor.lesson.getByRole('list', { name: 'Clues for this step' })).toContainText('Add shape is in the bar at the foot of the canvas')
  await expect(editor.lesson.getByRole('button', { name: 'Show the whole step' })).toHaveAttribute('aria-expanded', 'false')
  await expect(bar).toBeInViewport()
  expect((await box(bar)).y + (await box(bar)).height).toBeLessThanOrEqual((await box(editor.lesson)).y + 1)

  // The handle says what it does, pulled up too.
  await editor.lesson.getByRole('button', { name: 'Show the whole step' }).tap()
  const less = editor.lesson.getByRole('button', { name: 'Show less' })
  await expect(less).toHaveAttribute('aria-expanded', 'true')
  await less.tap()

  // "Do it for me": the card it adds is in sight, above the sheet.
  await editor.lessonPress('Do it for me')
  const card = editor.element('Ride Platform')
  await expect(card).toBeInViewport({ ratio: 1 })
  expect((await box(card)).y + (await box(card)).height).toBeLessThanOrEqual((await box(editor.lesson)).y + 1)

  // Closed: the note leaves the tabs free, and the way back stays after the note has gone: to the
  // first step not done.
  await editor.lesson.getByRole('button', { name: 'Close the lesson' }).tap()
  const note = page.getByRole('status').filter({ hasText: 'Lesson closed. Your place is kept.' })
  await expect(note).toBeVisible()
  const tabs = page.getByRole('tablist').first()
  const [n, t] = [await box(note), await box(tabs)]
  expect(n.y >= t.y + t.height || n.y + n.height <= t.y).toBe(true)
  await page.reload()
  await expect(note).toHaveCount(0)
  await page.getByRole('button', { name: 'Resume lesson' }).tap()
  await expect(editor.lessonStep).toHaveText('What kind of box?')
  expect(consoleErrors).toEqual([])
})
