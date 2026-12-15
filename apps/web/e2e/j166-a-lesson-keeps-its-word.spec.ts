import { test, expect } from './fixtures.ts'
import { Home } from './pages/home.ts'

// J166 A lesson keeps its word: docs/journeys.md#j166-a-lesson-keeps-its-word
// What the welcome and the lesson say is what they then do: "Not now" keeps the tour away, a
// quiz asks before it is passed as a step with checks does, staying is the button to press, a
// notation hint waits until the course teaches it, and the end of a course stays the end.

const COURSE = 'How courses work'

test.describe('a browser the tour was never shown to', () => {
  test.use({ tour: true })

  test('J166 The welcome says what to do first, and "Not now" keeps the tour away too', async ({ page, editor }) => {
    const home = new Home(page)
    await home.open()
    const welcome = page.getByRole('region', { name: 'Welcome' })
    // Not the tagline again, which the sidebar has: what to do first, and the short course.
    await expect(welcome).not.toContainText('Architecture diagrams you can drill into.')
    await expect(welcome.getByRole('button', { name: 'Take the tour' })).toBeVisible()
    await expect(welcome.getByRole('button', { name: 'Start the 3-minute course' })).toBeVisible()
    await welcome.getByRole('button', { name: 'Not now' }).click()
    await expect(welcome).toHaveCount(0)

    // An empty workspace of this browser: no tour over it.
    await home.start.getByRole('button', { name: /Blank workspace/ }).click()
    await expect(editor.workspace).toContainText('Untitled')
    await expect(page.getByRole('button', { name: 'Add your first box' })).toBeVisible()
    await expect(editor.tour).toHaveCount(0)
    expect(await page.evaluate(() => window.localStorage.getItem('drillgram.tour'))).not.toBeNull()
  })
})

test('J166 A quiz asks before it is passed, Stay is the button to press, hints wait to be taught, and the end stays the end', async ({ page, editor, consoleErrors }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const home = new Home(page)
  await editor.open()
  await editor.startTutorial(COURSE)
  const hints = page.getByRole('button', { name: /^\d+ hints?$/ })

  // The first step: its help is dimmed once every check is done.
  await expect(editor.lessonStep).toHaveText('Add the platform')
  await editor.lessonPress('Do it for me')
  await expect(editor.lessonCheck('Say what Ride Platform does')).toContainText('Done')
  await expect(editor.lesson.getByRole('button', { name: 'Clue' })).toBeDisabled()
  await expect(editor.lesson.getByRole('button', { name: 'Do it for me' })).toBeDisabled()

  // Folded, the rail says in words what its numbers are.
  await editor.lesson.getByRole('button', { name: 'Fold the lesson' }).click()
  await expect(editor.lesson.getByText('Step 1 of 2 · 2 of 2 checks')).toBeVisible()
  await editor.lesson.getByRole('button', { name: 'Open the lesson' }).click()

  // A quiz not answered right asks first, as a step with checks open does; Stay is the main button.
  await editor.lessonPress('Next')
  await expect(editor.lessonStep).toHaveText('What kind of box?')
  await editor.lessonPress('Next')
  const gate = editor.lesson.getByRole('group', { name: 'Continue anyway?' })
  await expect(gate).toContainText('not answered right yet')
  await expect(gate.getByRole('button', { name: 'Stay' })).toHaveAttribute('data-variant', 'default')
  await gate.getByRole('button', { name: 'Stay' }).click()
  await expect(editor.lessonStep).toHaveText('What kind of box?')
  // No notation hint before the course teaches them: the Rider has no description from the start.
  await expect(hints).toHaveCount(0)
  await expect(page.getByTestId('key-hint')).toHaveCount(0)
  await editor.lesson.getByRole('radio', { name: 'It delivers something to its users, and one team owns it' }).check()
  await editor.lessonPress('Check answer')
  await editor.lessonPress('Next')

  // The step that teaches them: now they show.
  await expect(editor.lessonStep).toHaveText('Mend the line')
  await expect(hints).toBeVisible()
  for (const step of ['Mend the line', 'Sort the boxes']) {
    await expect(editor.lessonStep).toHaveText(step)
    await editor.lessonPress('Next')
    await editor.lessonPress('Continue anyway')
  }
  // A question answered on the canvas says how once, under its button.
  await expect(editor.lessonStep).toHaveText('Find the person')
  await editor.lessonPress('Pick on the canvas')
  await expect(page.getByText('Escape stops picking.')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await editor.lessonPress('Next')
  await editor.lessonPress('Continue anyway')
  await expect(editor.lessonStep).toHaveText('A ride in order')
  await editor.lessonPress('Next')
  await editor.lessonPress('Continue anyway')

  // Back into the workspace before: asked, and Stay is the main button there too.
  await expect(editor.lessonWhere).toHaveText('Module 3 of 3 · A diagram of your own · Step 1 of 1')
  await editor.lessonPress('Back')
  const back = editor.lesson.getByRole('group', { name: 'Back to the module before' })
  await expect(back.getByRole('button', { name: 'Stay' })).toHaveAttribute('data-variant', 'default')
  await back.getByRole('button', { name: 'Stay' }).click()

  // The end: one main button, the footer's Close and Review gone.
  await editor.lessonPress('Finish')
  await editor.lessonPress('Continue anyway')
  const end = editor.lesson.getByRole('heading', { level: 2, name: 'You reached the end' })
  await expect(end).toBeVisible()
  await expect(editor.lesson.locator('[data-variant="default"]')).toHaveCount(1)
  await expect(editor.lesson.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0)
  await expect(editor.lesson.getByRole('button', { name: 'Review the course' })).toBeVisible()

  // Closed and opened again, the end is still the end.
  await editor.lesson.getByRole('button', { name: 'Close the lesson' }).click()
  await page.getByRole('button', { name: 'Resume lesson' }).click()
  await expect(end).toBeVisible()

  // The courses and Home say the same of it: the steps done of all.
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Courses' }).click()
  await expect(editor.tutorials.getByRole('article', { name: COURSE })).toContainText('2 of 7 steps done')
  await expect(editor.tutorials.getByRole('article', { name: COURSE }).getByRole('progressbar', { name: `Progress in ${COURSE}` })).toBeVisible()
  await page.keyboard.press('Escape')
  await editor.lesson.getByRole('link', { name: 'Home' }).click()
  await expect(home.course(COURSE)).toContainText('2 of 7 steps done')
  await expect(home.course(COURSE)).not.toContainText('Module')
  expect(consoleErrors).toEqual([])
})
